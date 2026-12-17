// Trade history: shared by the desktop app (SQLite) and the Joshim bot (squad JSON).
// Everything here is pure so it can be unit tested and run in either process.

export type TradeKind = 'SELL' | 'BUY' | 'SWAP';
export type TradeSource = 'manual' | 'ee-log' | 'discord';

export interface TradeLine {
  name: string;
  quantity: number;
  /** Platinum attributed to this line (sale price for SELL, cost for BUY). */
  plat: number;
}

export interface TradeRecord {
  id: string;
  at: string; // ISO
  kind: TradeKind;
  partner?: string;
  /** Net platinum received (+) or paid (−). */
  plat: number;
  items: TradeLine[];
  source: TradeSource;
  /** Stable key for de-duplicating auto-imported trades. */
  sourceKey?: string;
  member?: string; // group trades: who made it
}

export interface ItemTradeStat {
  name: string;
  soldCount: number;
  soldQty: number;
  earned: number;
  avgPrice: number;
  boughtQty: number;
  spent: number;
  lastSoldAt?: string;
}

export interface FarmTarget extends ItemTradeStat {
  score: number;
  reason: string;
  /** Prime parts roll up to their set so farming advice targets the relic/set. */
  setName?: string;
}

export interface TradeStats {
  trades: number;
  sales: number;
  purchases: number;
  earned: number;
  spent: number;
  net: number;
  avgSale: number;
  bestSale?: { name: string; plat: number; at: string };
  weekly: { weekStart: string; earned: number; spent: number }[];
  topItems: ItemTradeStat[];
  topPartners: { name: string; trades: number; plat: number }[];
}

export interface GroupMemberStats {
  member: string;
  stats: TradeStats;
}

export interface GroupTradeStats {
  available: boolean;
  reason?: string;
  members: GroupMemberStats[];
  totals: TradeStats;
  farmTargets: FarmTarget[];
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

const PLAT_RE = /^(?:(\d[\d,]*)\s*x?\s*platinum|platinum\s*x?\s*(\d[\d,]*))$/i;

function parseLine(raw: string): { name: string; quantity: number; plat?: number } | null {
  const line = raw.replace(/[​\r]/g, '').trim().replace(/[,.]$/, '');
  if (!line) return null;
  const plat = line.match(PLAT_RE);
  if (plat) return { name: 'Platinum', quantity: 1, plat: Number((plat[1] || plat[2]).replace(/,/g, '')) };
  const qtyAfter = line.match(/^(.*?)\s*[x×]\s*(\d+)$/i);
  if (qtyAfter) return { name: qtyAfter[1].trim(), quantity: Number(qtyAfter[2]) };
  const qtyBefore = line.match(/^(\d+)\s*[x×]\s+(.*)$/i);
  if (qtyBefore) return { name: qtyBefore[2].trim(), quantity: Number(qtyBefore[1]) };
  return { name: line, quantity: 1 };
}

/** Split platinum over item lines by quantity. */
function attribute(lines: { name: string; quantity: number }[], plat: number): TradeLine[] {
  const units = lines.reduce((n, l) => n + l.quantity, 0) || 1;
  return lines.map(l => ({ name: l.name, quantity: l.quantity, plat: Math.round((plat * l.quantity) / units) }));
}

function buildTrade(offered: string[], received: string[], partner: string | undefined, at: string, sourceKey: string): TradeRecord | null {
  const give = offered.map(parseLine).filter((l): l is NonNullable<typeof l> => Boolean(l));
  const get = received.map(parseLine).filter((l): l is NonNullable<typeof l> => Boolean(l));
  const platOut = give.filter(l => l.plat !== undefined).reduce((n, l) => n + (l.plat || 0), 0);
  const platIn = get.filter(l => l.plat !== undefined).reduce((n, l) => n + (l.plat || 0), 0);
  const itemsOut = give.filter(l => l.plat === undefined);
  const itemsIn = get.filter(l => l.plat === undefined);
  if (!itemsOut.length && !itemsIn.length) return null;

  let kind: TradeKind;
  let items: TradeLine[];
  if (itemsOut.length && !itemsIn.length) {
    kind = 'SELL';
    items = attribute(itemsOut, platIn);
  } else if (itemsIn.length && !itemsOut.length) {
    kind = 'BUY';
    items = attribute(itemsIn, platOut);
  } else {
    kind = 'SWAP';
    items = [...attribute(itemsOut, platIn), ...attribute(itemsIn, 0)];
  }
  return { id: `ee_${sourceKey}`, at, kind, partner, plat: platIn - platOut, items, source: 'ee-log', sourceKey };
}

/**
 * Reads completed player trades from Warframe's local EE.log.
 *
 * The confirm dialog is logged as
 *   `Dialog.lua: Dialog::CreateOkCancel(description=Are you sure you want to accept this trade?`
 * followed by untimestamped continuation lines listing what you offer and
 * what you "will receive from <name> the following:". A trade only counts
 * once a later dialog says "The trade was successful"; a failed/cancelled
 * trade drops the pending one.
 *
 * `logStartIso` anchors the log's seconds-since-launch timestamps to a date;
 * `fileKey` makes sourceKeys unique across game sessions.
 */
export function parseEeLogTrades(text: string, logStartIso: string, fileKey: string): TradeRecord[] {
  const trades: TradeRecord[] = [];
  const startMs = new Date(logStartIso).getTime();
  // Warframe writes CRLF. Splitting on \n alone leaves a trailing \r, which
  // `.` will not match, so every timestamped line would fail to parse.
  const rawLines = text.split(/\r?\n/);

  // Re-join each timestamped entry with its continuation lines.
  const entries: { t: number; body: string }[] = [];
  for (const raw of rawLines) {
    const m = raw.match(/^(\d+\.\d+)\s+(.*)$/);
    if (m) entries.push({ t: Number(m[1]), body: m[2] });
    else if (entries.length) entries[entries.length - 1].body += `\n${raw}`;
  }

  let pending: { t: number; offered: string[]; received: string[]; partner?: string } | null = null;

  for (const { t, body } of entries) {
    if (!body.includes('Dialog::Create')) continue;
    const desc = body.match(/description=([\s\S]*?)(?:,\s*title=|\)\s*$|$)/)?.[1] ?? '';

    if (/accept this trade/i.test(desc)) {
      const lines = desc.split('\n').map(s => s.trim()).filter(Boolean);
      const offerIdx = lines.findIndex(l => /you are offering/i.test(l));
      const recvIdx = lines.findIndex(l => /will receive from/i.test(l));
      if (offerIdx === -1 || recvIdx === -1) continue;
      const partner = lines[recvIdx].match(/receive from\s+(.+?)\s+the following/i)?.[1]?.replace(/[^\w\-.]+$/, '');
      const strip = (l: string) => l.replace(/^[-•*]\s*/, '');
      pending = {
        t,
        offered: lines.slice(offerIdx + 1, recvIdx).map(strip).filter(l => !/^and$/i.test(l)),
        received: lines.slice(recvIdx + 1).map(strip),
        partner
      };
    } else if (/trade was successful/i.test(desc) && pending) {
      const at = new Date(startMs + pending.t * 1000).toISOString();
      const trade = buildTrade(pending.offered, pending.received, pending.partner, at, `${fileKey}:${pending.t}`);
      if (trade) trades.push(trade);
      pending = null;
    } else if (/trade (?:failed|was cancelled|cancel)/i.test(desc)) {
      pending = null;
    }
  }
  return trades;
}

/**
 * Quick log from chat: "sold hydroid prime systems 25p", "sold 3x wyrm prime carapace 45",
 * "bought nyx prime neuroptics x2 30p to Tenno123". Returns null when it isn't a trade line.
 */
export function parseTradeMessage(text: string): { kind: 'SELL' | 'BUY'; name: string; quantity: number; plat: number; partner?: string } | null {
  const m = text.trim().match(/^(sold|bought|wts done|wtb done)\s+(.+?)\s+(\d[\d,]*)\s*(?:p|pl|plat|platinum)?(?:\s+(?:to|from)\s+(\S+))?$/i);
  if (!m) return null;
  const kind = /^sold|wts/i.test(m[1]) ? 'SELL' : 'BUY';
  const line = parseLine(m[2]);
  if (!line || line.plat !== undefined) return null;
  return { kind, name: line.name, quantity: line.quantity, plat: Number(m[3].replace(/,/g, '')), partner: m[4] };
}

// ---------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------

function weekStart(iso: string): string {
  const d = new Date(iso);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

export function computeTradeStats(trades: TradeRecord[], weeks = 8, now = new Date()): TradeStats {
  const byItem = new Map<string, ItemTradeStat>();
  const partners = new Map<string, { name: string; trades: number; plat: number }>();
  let earned = 0;
  let spent = 0;
  let sales = 0;
  let purchases = 0;
  let bestSale: TradeStats['bestSale'];

  const item = (name: string) => {
    let s = byItem.get(name.toLowerCase());
    if (!s) {
      s = { name, soldCount: 0, soldQty: 0, earned: 0, avgPrice: 0, boughtQty: 0, spent: 0 };
      byItem.set(name.toLowerCase(), s);
    }
    return s;
  };

  for (const t of trades) {
    if (t.plat > 0) earned += t.plat;
    if (t.plat < 0) spent += -t.plat;
    if (t.kind === 'SELL') sales++;
    if (t.kind === 'BUY') purchases++;
    if (t.kind === 'SELL' && (!bestSale || t.plat > bestSale.plat)) {
      bestSale = { name: t.items.map(i => i.name).join(', '), plat: t.plat, at: t.at };
    }
    for (const line of t.items) {
      const s = item(line.name);
      if (t.kind === 'SELL' || (t.kind === 'SWAP' && line.plat > 0)) {
        s.soldCount++;
        s.soldQty += line.quantity;
        s.earned += line.plat;
        if (!s.lastSoldAt || t.at > s.lastSoldAt) s.lastSoldAt = t.at;
      } else if (t.kind === 'BUY') {
        s.boughtQty += line.quantity;
        s.spent += line.plat;
      }
    }
    if (t.partner) {
      const p = partners.get(t.partner.toLowerCase()) || { name: t.partner, trades: 0, plat: 0 };
      p.trades++;
      p.plat += t.plat;
      partners.set(t.partner.toLowerCase(), p);
    }
  }

  for (const s of byItem.values()) s.avgPrice = s.soldQty ? Math.round(s.earned / s.soldQty) : 0;

  const weekly: TradeStats['weekly'] = [];
  const thisWeek = new Date(weekStart(now.toISOString()));
  for (let i = weeks - 1; i >= 0; i--) {
    const d = new Date(thisWeek);
    d.setUTCDate(d.getUTCDate() - i * 7);
    weekly.push({ weekStart: d.toISOString().slice(0, 10), earned: 0, spent: 0 });
  }
  for (const t of trades) {
    const w = weekly.find(x => x.weekStart === weekStart(t.at));
    if (!w) continue;
    if (t.plat > 0) w.earned += t.plat;
    else w.spent += -t.plat;
  }

  return {
    trades: trades.length,
    sales,
    purchases,
    earned,
    spent,
    net: earned - spent,
    avgSale: sales ? Math.round(earned / sales) : 0,
    bestSale,
    weekly,
    topItems: [...byItem.values()].filter(s => s.soldQty > 0).sort((a, b) => b.earned - a.earned).slice(0, 12),
    topPartners: [...partners.values()].sort((a, b) => b.trades - a.trades).slice(0, 5)
  };
}

/**
 * What is worth farming: items that sell *repeatedly* for good plat, recently.
 * score = earned × repeat bonus × recency, so a part sold ten times at 15p
 * beats a one-off 80p sale, and stale demand fades out over ~two months.
 */
export function rankFarmTargets(
  trades: TradeRecord[],
  setOf: (name: string) => string | undefined,
  now = new Date(),
  limit = 8
): FarmTarget[] {
  const all = new Map<string, FarmTarget>();
  const sales = trades.filter(t => t.kind === 'SELL' || t.kind === 'SWAP');

  for (const t of sales) {
    for (const line of t.items) {
      if (line.plat <= 0) continue;
      const setName = setOf(line.name);
      const key = (setName ?? line.name).toLowerCase();
      const cur = all.get(key) ?? {
        name: setName ?? line.name, setName, soldCount: 0, soldQty: 0, earned: 0, avgPrice: 0,
        boughtQty: 0, spent: 0, score: 0, reason: ''
      };
      cur.soldCount++;
      cur.soldQty += line.quantity;
      cur.earned += line.plat;
      if (!cur.lastSoldAt || t.at > cur.lastSoldAt) cur.lastSoldAt = t.at;
      all.set(key, cur);
    }
  }

  for (const f of all.values()) {
    f.avgPrice = f.soldQty ? Math.round(f.earned / f.soldQty) : 0;
    const ageDays = f.lastSoldAt ? (now.getTime() - new Date(f.lastSoldAt).getTime()) / 86_400_000 : 999;
    const recency = Math.exp(-ageDays / 60);
    const repeat = 1 + Math.log2(f.soldCount);
    f.score = Math.round(f.earned * repeat * recency);
    f.reason = `${f.soldCount} sale${f.soldCount === 1 ? '' : 's'} · avg ${f.avgPrice}p · last ${ageDays < 1 ? 'today' : `${Math.round(ageDays)}d ago`}`;
  }
  return [...all.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

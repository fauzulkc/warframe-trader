// The advisor: joins the account snapshot, live market prices and the curated
// meta tables into the nine questions worth asking about a Warframe account.
//
// Every number here traces back to one of three places — the vault (what you
// own), the price roll-up (what the market pays), or meta.ts (judgement). Where
// a figure is an estimate the wording says so, and anything unpriced lands in
// `caveats` rather than being quietly treated as worthless.
import type { AdvisorReport, Advice, AlecaVault, Confidence, FocusGroup, RelicInsight, VaultPart } from '../../shared/aleca';
import AMP_PARTS from '../data/amp-parts.json';
import { describeActivity, type ActivitySince } from '../../shared/session_log';
import {
  rankUpCost,
  affordableRank,
  isAntique,
  arcaneProgress,
  arcaneCopiesForRank,
  ARCANE_MAX_RANK
} from '../../shared/mod_cost';
import type { PriceIndex } from './prices';
import { reference } from './reference';
import { resolveMarketSlug } from '../market/market_slugs';
import {
  AMP_META,
  ARCANE_META,
  FOCUS_META,
  ESSENTIAL_MODS,
  FRAME_META,
  ISLAND_LABELS,
  KNOWLEDGE_AS_OF,
  WEAPON_META,
  type EssentialMod,
  type Island
} from './meta';

/**
 * Drop chances by rarity at each refinement, as a fraction of one drop.
 * A relic table is 3 common + 2 uncommon + 1 rare, so each column sums to 1:
 *   Intact   3×25.33 + 2×11 + 1×2  = 100%
 *   Radiant  3×16.67 + 2×20 + 1×10 = 100%
 */
const CHANCE = {
  intact: { Common: 0.2533, Uncommon: 0.11, Rare: 0.02 },
  exceptional: { Common: 0.2333, Uncommon: 0.13, Rare: 0.04 },
  flawless: { Common: 0.2, Uncommon: 0.17, Rare: 0.06 },
  radiant: { Common: 0.1667, Uncommon: 0.2, Rare: 0.1 }
} as const;

/**
 * Listing a part is not free: you sit in trade chat, you answer, you meet.
 * A sale is therefore treated as worth this much less than its sticker price
 * when weighed against melting it. Nothing is melted *because* of this alone —
 * it only decides close calls.
 */
const LISTING_FRICTION_PLAT = 4;
/** Below this many trades a day, assume a listing may simply never fill. */
const MIN_TRADES_PER_DAY = 3;

/**
 * Buying parts to melt only makes sense above the rate ducats are already
 * worth, and only where you can actually fill a bulk order — a brilliant rate
 * on a part with four sellers is not a plan.
 */
const MIN_FLIP_DUCATS_PER_PLAT = 9;
const MIN_FLIP_SELLERS = 50;
const MIN_FLIP_TRADES_PER_DAY = 10;
/**
 * Refining to Radiant costs 100 Void Traces. Spend them where the extra plat
 * a run clears these bars, and nowhere else: traces cap at 1500 and come back
 * at a handful per run.
 */
const RADSHARE_WORTH_PLAT = 5;
const RADIANT_SOLO_WORTH_PLAT = 3;

/** How many rows each focus group shows, and how deep a relic stack must be to earn a place. */
const FOCUS_GROUP_SIZE = 5;
const FOCUS_RELIC_STACK_PLAT = 50;

/** How many to list for the best rate, then for the most ducats per trade. */
const FLIP_BY_RATE = 12;
const FLIP_BY_DENSITY = 8;
/** Warframe carries six items per trade, whatever the two players agree. */
const TRADE_SLOT_ITEMS = 6;
/** At or above this, a part is worth the trade chat time. */
const SELL_FLOOR_PLAT = 6;
/** Ducats per plat at Baro's usual rates — the opportunity cost of ducating. */
const ROUGH_DUCATS_PER_PLAT = 8;

type Refinement = keyof typeof CHANCE;

function rarityChance(rarity: string, refinement: Refinement): number {
  const table = CHANCE[refinement];
  if (rarity === 'Rare') return table.Rare;
  if (rarity === 'Uncommon') return table.Uncommon;
  return table.Common;
}

/**
 * One draw from a relic, as value/probability pairs. Probabilities are scaled to
 * sum to 1 so a table that is not the usual 3/2/1 split (a data oddity, or a
 * relic reworked by DE) still yields a coherent expectation rather than a
 * silently low one.
 */
function draw(rewards: { plat: number; rarity: string }[], refinement: Refinement): { value: number; p: number }[] {
  const raw = rewards.map(r => ({ value: r.plat, p: rarityChance(r.rarity, refinement) }));
  const total = raw.reduce((n, r) => n + r.p, 0);
  if (total <= 0) return raw;
  return raw.map(r => ({ value: r.value, p: r.p / total }));
}

/**
 * Value of taking the best of `players` independent drops from one reward table.
 * This is what a radshare is actually worth, as opposed to the solo average.
 */
export function bestOfNValue(rewards: { value: number; p: number }[], players: number): number {
  // Sort worst to best, then P(best drawn value is exactly v_i) = F(i)^n - F(i-1)^n.
  const sorted = [...rewards].sort((a, b) => a.value - b.value);
  let cumulative = 0;
  let prevPow = 0;
  let expected = 0;
  for (const r of sorted) {
    cumulative += r.p;
    const pow = Math.pow(Math.min(cumulative, 1), players);
    expected += r.value * (pow - prevPow);
    prevPow = pow;
  }
  return expected;
}

function round(n: number, dp = 1): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

function confidenceFromDemand(demand: number, priced: boolean): Confidence {
  if (!priced) return 'low';
  if (demand >= 20) return 'high';
  if (demand >= 5) return 'medium';
  return 'low';
}

// ---------------------------------------------------------------------------
// Q1 — why people want each relic, and what a run of it is worth
// ---------------------------------------------------------------------------

function relicInsights(vault: AlecaVault, prices: PriceIndex): RelicInsight[] {
  const ref = reference();
  const out: RelicInsight[] = [];
  for (const relic of vault.relics) {
    const table = ref.relicTable(relic.uniqueName);
    if (!table) continue;
    const rewards = table.rewards.map(rw => {
      // Forma and other non-tradeables price at zero rather than being dropped,
      // because their share of the table is exactly why a relic can be bad.
      const plat = prices.worth(rw.name);
      return { ...rw, plat, demand: prices.demand(rw.name) };
    });

    const intactDraw = draw(rewards, 'intact');
    const radiantDraw = draw(rewards, 'radiant');
    const expectedPlat = intactDraw.reduce((n, r) => n + r.value * r.p, 0);
    const expectedPlatRadiant = radiantDraw.reduce((n, r) => n + r.value * r.p, 0);
    const expectedPlatRadshare = bestOfNValue(radiantDraw, 4);
    const expectedDucats = draw(
      rewards.map(r => ({ plat: r.ducats, rarity: r.rarity })),
      'intact'
    ).reduce((n, r) => n + r.value * r.p, 0);

    // What makes people run it: the reward with the most plat actually moving.
    const driver = [...rewards].sort((a, b) => b.plat * Math.max(b.demand, 1) - a.plat * Math.max(a.demand, 1))[0];

    out.push({
      relic: relic.name,
      tier: relic.tier,
      owned: relic.total,
      vaulted: relic.vaulted,
      expectedPlat: round(expectedPlat),
      expectedPlatRadiant: round(expectedPlatRadiant),
      expectedPlatRadshare: round(expectedPlatRadshare),
      expectedDucats: round(expectedDucats),
      driver: driver && driver.plat > 0 ? { name: driver.name, plat: driver.plat, demand: driver.demand, rarity: driver.rarity, chance: driver.chance } : undefined,
      rewards: rewards.sort((a, b) => b.plat - a.plat),
      stackPlat: round(expectedPlatRadshare * relic.total)
    });
  }
  return out.sort((a, b) => b.stackPlat - a.stackPlat);
}

// ---------------------------------------------------------------------------
// Q5 / Q6 — which relics to crack, which to chase next
// ---------------------------------------------------------------------------

function relicsToRun(insights: RelicInsight[]): Advice[] {
  return insights
    .filter(i => i.owned > 0 && i.expectedPlatRadshare > 0)
    .slice(0, 25)
    .map(i => {
      // Three plays, and the trace bill decides between them. Refining to
      // Radiant costs 100 Void Traces; the radshare figure is only reachable
      // by paying it, so quoting that number next to "keep your traces" would
      // be advice contradicting itself. Name the play, then price that play.
      const soloGain = i.expectedPlatRadiant - i.expectedPlat;
      const shareGain = i.expectedPlatRadshare - i.expectedPlat;
      const play: 'radshare' | 'radiant' | 'intact' =
        shareGain >= RADSHARE_WORTH_PLAT ? 'radshare' : soloGain >= RADIANT_SOLO_WORTH_PLAT ? 'radiant' : 'intact';
      const expected =
        play === 'radshare' ? i.expectedPlatRadshare : play === 'radiant' ? i.expectedPlatRadiant : i.expectedPlat;
      const action =
        play === 'radshare'
          ? `Radiant it, run a 4-player share — ${round(expected)}p a run for 100 traces`
          : play === 'radiant'
            ? `Radiant it even solo — ${round(expected)}p a run for 100 traces`
            : `Run Intact and keep your traces — ${round(expected)}p a run`;
      const driver = i.driver;
      return {
        id: `run:${i.relic}`,
        subject: `${i.relic} ×${i.owned}`,
        action,
        because: driver
          ? `${driver.rarity} drop ${driver.name} is worth ${driver.plat}p with ${driver.demand} trades a day. ` +
            `Solo Intact averages ${i.expectedPlat}p, Radiant ${i.expectedPlatRadiant}p, best-of-four ${i.expectedPlatRadshare}p. ` +
            `The stack is worth about ${i.stackPlat}p run out${i.vaulted ? ', and it is vaulted so the stack will not refill' : ''}.`
          : `Nothing in this table trades for much; it is ${i.expectedDucats} ducats a run as fodder.`,
        score: i.stackPlat,
        plat: round(expected),
        ducats: i.expectedDucats,
        confidence: confidenceFromDemand(driver?.demand ?? 0, Boolean(driver)),
        tags: [i.tier, ...(i.vaulted ? ['vaulted'] : []), play]
      } satisfies Advice;
    });
}

function relicsToFocus(insights: RelicInsight[]): Advice[] {
  // Worth chasing = high value per run and still dropping, so the stack can grow.
  const candidates = insights.filter(i => i.expectedPlatRadshare > 0);
  const farmable = candidates
    .filter(i => !i.vaulted)
    .map(i => ({
      insight: i,
      // Thin stacks of valuable farmable relics are where effort converts to plat.
      score: i.expectedPlatRadshare * (i.owned < 10 ? 2 : i.owned < 25 ? 1.3 : 1)
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map(({ insight: i, score }) => ({
      id: `focus:${i.relic}`,
      subject: i.relic,
      action: `Farm more — ${round(i.expectedPlatRadshare)}p a run and still dropping`,
      because:
        `You hold ${i.owned}. ${i.driver ? `${i.driver.name} at ${i.driver.plat}p carries the table.` : ''} ` +
        `Still in rotation, so this is the stack to grow before it vaults.`,
      score,
      plat: round(i.expectedPlatRadshare),
      confidence: confidenceFromDemand(i.driver?.demand ?? 0, Boolean(i.driver)),
      tags: [i.tier, 'farmable']
    } satisfies Advice));

  const vaultedRich = candidates
    .filter(i => i.vaulted && i.owned > 0)
    .sort((a, b) => b.stackPlat - a.stackPlat)
    .slice(0, 8)
    .map(i => ({
      id: `focus-vaulted:${i.relic}`,
      subject: i.relic,
      action: `Finite stack — spend it deliberately (${round(i.expectedPlatRadshare)}p a run)`,
      because:
        `Vaulted: your ${i.owned} copies are all you will get without buying more. ` +
        `${i.driver ? `${i.driver.name} at ${i.driver.plat}p is what buyers want from it.` : ''} ` +
        `Whole stack ≈ ${i.stackPlat}p, or sell the relics themselves if the parts are cheap.`,
      score: i.stackPlat,
      plat: round(i.expectedPlatRadshare),
      confidence: confidenceFromDemand(i.driver?.demand ?? 0, Boolean(i.driver)),
      tags: [i.tier, 'vaulted']
    } satisfies Advice));

  // Two different questions, so they are not interleaved: what to go and farm
  // comes first, then the finite stacks that need spending rather than chasing.
  return [...farmable, ...vaultedRich];
}

// ---------------------------------------------------------------------------
// Q4 — what to keep for ducats, and what to sell instead
// ---------------------------------------------------------------------------

interface PartCall {
  part: VaultPart;
  plat: number;
  demand: number;
  /** Copies to keep so an unbuilt set stays completable. */
  keep: number;
}

function partCalls(vault: AlecaVault, prices: PriceIndex): PartCall[] {
  const ownedGear = new Set(vault.gear.map(g => g.name.toLowerCase()));
  return vault.parts.map(part => {
    const setBuilt = part.setName ? ownedGear.has(part.setName.toLowerCase()) : false;
    return {
      part,
      plat: prices.worth(part.name),
      demand: prices.demand(part.name),
      // If the set is not built yet, one copy of each part has a job to do.
      keep: setBuilt ? 0 : 1
    };
  });
}

/**
 * Is a copy worth more melted than sold?
 *
 * The honest comparison is ducats-in-plat against what the sale would really
 * net, not a flat price floor: 15 ducats is about 2p, so melting a part that
 * sells for 10p throws money away however cheap 10p looks. A thin market, or
 * a price low enough that listing is not worth the trouble, pushes the other
 * way — that is what the friction and demand terms are for.
 */
function meltBeatsSelling(c: PartCall): boolean {
  if (c.part.ducats <= 0) return false;
  const ducatPlat = c.part.ducats / ROUGH_DUCATS_PER_PLAT;
  const sellable = c.demand >= MIN_TRADES_PER_DAY ? Math.max(c.plat - LISTING_FRICTION_PLAT, 0) : 0;
  return ducatPlat >= sellable;
}

function keepForDucats(calls: PartCall[]): Advice[] {
  return calls
    .filter(meltBeatsSelling)
    .map(c => {
      const spare = Math.max(c.part.count - c.keep, 0);
      const ducats = spare * c.part.ducats;
      const platForgone = round(spare * c.plat);
      const ducatPlat = round(c.part.ducats / ROUGH_DUCATS_PER_PLAT);
      return {
        id: `ducat:${c.part.uniqueName}`,
        subject: `${c.part.name} ×${c.part.count}`,
        action: spare > 0 ? `Ducat ${spare} → ${ducats} ducats` : `Keep your only copy (set not built)`,
        because:
          `${c.part.ducats} ducats each is worth about ${ducatPlat}p at Baro's rates, against ${c.plat || 0}p a copy on the market` +
          `${c.demand ? ` with ${c.demand} trades a day` : ' with barely any trades'} — ` +
          `${ducats} ducats instead of ${platForgone}p and the trade-chat time to get it.` +
          (c.keep ? ` One copy held back: you have not built ${c.part.setName}.` : ''),
        score: ducats,
        plat: platForgone,
        ducats,
        confidence: c.plat > 0 ? 'high' : 'medium',
        tags: [c.part.vaulted ? 'vaulted' : 'available', 'ducats']
      } satisfies Advice;
    })
    .filter(a => (a.ducats ?? 0) > 0)
    .sort((a, b) => (b.ducats ?? 0) - (a.ducats ?? 0));
}

/**
 * Prime parts worth buying purely to melt.
 *
 * Ducats have one price — Baro's stock — and prime parts have another, so the
 * gap between them is arbitrage. The rate that matters is ducats per platinum
 * spent, measured against what parts actually trade for: the cheapest listing
 * is one optimist and flatters the maths.
 *
 * Two scarcities pull in different directions. Plat buys the parts, but trades
 * move them, and a trade carries only six items — so a 100-ducat part at 8p is
 * a worse rate than a 45-ducat part at 3p and yet fills a trade slot with twice
 * the ducats. Both numbers are reported; which one binds is the player's call.
 */
function ducatFlips(vault: AlecaVault, prices: PriceIndex): Advice[] {
  const owned = new Map(vault.parts.map(p => [p.name.toLowerCase(), p.count]));
  const rows = reference()
    .ducatParts()
    .map(part => {
      const point = prices.get(part.name);
      const ducats = part.ducats ?? 0;
      // What people pay, not what the keenest seller asks.
      const cost = point?.closedMedian || prices.cost(part.name);
      return {
        part,
        ducats,
        cost,
        perPlat: cost > 0 ? ducats / cost : 0,
        sellers: point?.sellOrders ?? 0,
        volume: point?.closedVolume ?? 0
      };
    })
    .filter(r => r.cost > 0 && r.perPlat >= MIN_FLIP_DUCATS_PER_PLAT && r.sellers >= MIN_FLIP_SELLERS && r.volume >= MIN_FLIP_TRADES_PER_DAY)
    .sort((a, b) => b.perPlat - a.perPlat || b.ducats - a.ducats);

  // Two answers to two different shortages, kept apart rather than cross-sorted:
  // the cheapest ducats for the plat, then the most ducats you can push through
  // a trade. Sorting one list by both would bury whichever you came for — the
  // cheap tier is all 45-ducat parts and would fill the list on its own.
  const cheapest = rows.slice(0, FLIP_BY_RATE);
  const taken = new Set(cheapest.map(r => r.part.name));
  const densest = rows
    .filter(r => !taken.has(r.part.name))
    .sort((a, b) => b.ducats - a.ducats || b.perPlat - a.perPlat)
    .slice(0, FLIP_BY_DENSITY);

  return [...cheapest, ...densest].map(r => {
    const bestRate = cheapest.includes(r);
    const perTrade = r.ducats * TRADE_SLOT_ITEMS;
    const held = owned.get(r.part.name.toLowerCase()) ?? 0;
    return {
      id: `flip:${r.part.name}`,
      subject: r.part.name,
      action: `Buy at ~${round(r.cost)}p → ${r.ducats} ducats · ${round(r.perPlat)} per plat`,
      because:
        `${r.volume} trades a day across ${r.sellers} sellers, so a bulk order fills. ` +
        `A full trade of six is ${perTrade} ducats for about ${round(r.cost * TRADE_SLOT_ITEMS)}p.` +
        (held ? ` You already hold ${held}.` : '') +
        (r.part.vaulted ? ' Vaulted, so this price will not get better.' : ' Unvaulted, which is why it is cheap — the rate goes when it vaults.'),
      score: r.perPlat,
      plat: round(r.cost),
      ducats: r.ducats,
      confidence: confidenceFromDemand(r.volume, true),
      tags: [
        r.part.vaulted ? 'vaulted' : 'available',
        'ducats',
        'buy',
        bestRate ? 'best-rate' : 'most-per-trade',
        ...(held ? ['owned'] : [])
      ]
    } satisfies Advice;
  });
}

function sellForPlat(calls: PartCall[]): Advice[] {
  return calls
    // Complementary to the ducat list: anything not worth melting, and worth
    // enough to be worth typing a WTS line for, belongs here. A 10p part in a
    // stack of seven is 60p — too much to leave out just because one copy is cheap.
    .filter(c => !meltBeatsSelling(c) && c.plat >= SELL_FLOOR_PLAT)
    .map(c => {
      const spare = Math.max(c.part.count - c.keep, 0);
      const total = round(spare * c.plat);
      return {
        id: `sell:${c.part.uniqueName}`,
        subject: `${c.part.name} ×${c.part.count}`,
        action: spare > 0 ? `List ${spare} at ~${c.plat}p → ${total}p` : `Keep your only copy (set not built)`,
        because:
          `${c.plat}p each with ${c.demand} trades a day. ` +
          `At ${c.part.ducats} ducats it is worth ${round(c.part.ducats / ROUGH_DUCATS_PER_PLAT)}p as fodder, so selling wins by ${round(c.plat - c.part.ducats / ROUGH_DUCATS_PER_PLAT)}p a copy.` +
          (c.part.vaulted ? ' Vaulted, so the price has room to climb.' : ''),
        score: total,
        plat: total,
        ducats: c.part.ducats,
        confidence: confidenceFromDemand(c.demand, true),
        tags: [c.part.vaulted ? 'vaulted' : 'available', 'sell']
      } satisfies Advice;
    })
    .filter(a => (a.plat ?? 0) > 0)
    .sort((a, b) => (b.plat ?? 0) - (a.plat ?? 0));
}

// ---------------------------------------------------------------------------
// Q3 — mods the builds are missing, and whether to buy or farm them
// ---------------------------------------------------------------------------

function missingMods(vault: AlecaVault, prices: PriceIndex): Advice[] {
  const owned = new Map(vault.mods.map(m => [m.name.toLowerCase(), m]));
  // Owning the upgrade clears the gap for the base mod.
  const have = (name: string) => owned.has(name.toLowerCase());
  const out: Advice[] = [];

  for (const mod of ESSENTIAL_MODS) {
    if (have(mod.name)) continue;
    if (mod.supersededBy && have(mod.supersededBy)) continue;
    // Tradeability is read off the market, not guessed: if warframe.market has no
    // listing for it, plat is not an option however much you want it.
    // Tradeability is read off the market item list, not guessed: several Baro
    // mods and every Umbral/Sacrificial mod cannot be traded at any price.
    const tradeable = prices.has(mod.name) || Boolean(resolveMarketSlug(mod.name));
    const cost = tradeable ? prices.cost(mod.name) : 0;
    const buyBeatsFarm = tradeable && (mod.source === 'baro' || mod.farmPain >= 3) && cost > 0;
    // Importance first, then cheapness: a 5-importance mod at 10p outranks a 3 at 150p.
    const score = mod.importance * 100 - Math.min(cost, 300) / 3 + (mod.source === 'baro' ? 20 : 0);

    const route = !tradeable
      ? mod.source === 'baro'
        ? 'Wait for Baro — untradeable, so ducats and credits are the only price'
        : mod.source === 'login'
          ? 'Login reward — nothing to do but keep logging in'
          : `Earn it — untradeable, ${mod.source} is the only route`
      : buyBeatsFarm
        ? `Buy at ~${cost}p`
        : `Farm it (${mod.source}) or buy at ~${cost}p`;

    out.push({
      id: `mod:${mod.name}`,
      subject: mod.name,
      action: route,
      because:
        `${mod.why} Wanted by ${mod.slots.join(', ')} builds. ` +
        (tradeable
          ? mod.source === 'baro'
            ? `Void Trader exclusive, so the market is the shortcut; ~${cost}p now.`
            : `Source is ${mod.source} (grind ${mod.farmPain}/5); ~${cost}p on the market.`
          : `warframe.market does not list it, so it cannot be bought for plat — source is ${mod.source}.`),
      score,
      plat: cost || undefined,
      confidence: tradeable ? 'high' : 'medium',
      tags: [...mod.slots, mod.source, `importance-${mod.importance}`, ...(buyBeatsFarm ? ['buy'] : ['farm'])]
    });
  }

  // Mods owned but still unranked are a quieter kind of gap. Telling you to
  // max one without checking the bill is how you get advice you cannot act on:
  // the last rank of a rare 10 costs 1.48M credits, which is a lot of Index.
  // Each is judged against the whole wallet, not a running remainder. A
  // remainder would depend on which of the others you did first, and the list
  // is sorted by score rather than that order — so the figures would contradict
  // each other. "Short by this much if you do only this one" always holds; the
  // section blurb says they compete for the same pool.
  for (const mod of ESSENTIAL_MODS) {
    const held = owned.get(mod.name.toLowerCase());
    if (!held || mod.importance < 4) continue;
    const max = held.maxRank ?? 0;
    const at = held.bestRank ?? 0;
    if (!max || at >= max) continue;

    const antique = isAntique(held.uniqueName);
    const full = rankUpCost(held.rarity, at, max, antique);
    const reach = affordableRank(held.rarity, at, max, vault.endo, vault.credits, antique);
    const afford = reach >= max;
    const partial = reach > at;

    const bill = `${full.endo.toLocaleString()} endo and ${full.credits.toLocaleString()} credits`;
    const short = [
      full.endo > vault.endo ? `${(full.endo - vault.endo).toLocaleString()} endo` : null,
      full.credits > vault.credits ? `${(full.credits - vault.credits).toLocaleString()} credits` : null
    ].filter(Boolean);

    const action = afford
      ? `Rank it up — at ${at}/${max}, and you can afford it (${bill})`
      : partial
        ? `Rank it to ${reach}/${max} now — the full ${max} needs ${bill}, ${short.join(' and ')} more than you hold`
        : `Can't afford it yet — at ${at}/${max}, needs ${bill}, ${short.join(' and ')} short`;

    out.push({
      id: `rank:${mod.name}`,
      subject: mod.name,
      action,
      because: `You own it but it is not maxed, so the build is only getting part of it. ${mod.why}${
        afford ? '' : ' Credits are the usual wall here — the Index pays better than any mission for this.'
      }`,
      // What you cannot pay for is not the next thing to do, however good it is.
      score: mod.importance * 40 + (afford ? 60 : partial ? 10 : 0),
      confidence: 'high',
      tags: [...mod.slots, 'endo', 'rank-up', afford ? 'affordable' : 'over-budget']
    });
  }

  return out.sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------
// Arcanes — the same question as missing mods, in a different currency
// ---------------------------------------------------------------------------

/**
 * Arcanes you are missing, or holding at a rank that is not doing the job.
 *
 * Endo buys nothing here: an arcane ranks up by eating duplicate copies of
 * itself, 21 of them for rank 5. So the advice is a count, not a bill, and the
 * only route is the one that drops it. Nothing in this section can be bought
 * with the credits the mod section is competing for.
 */
function arcaneGaps(vault: AlecaVault, prices: PriceIndex): Advice[] {
  const owned = new Map(vault.mods.map(m => [m.name.toLowerCase(), m]));
  const out: Advice[] = [];
  const toMax = arcaneCopiesForRank(ARCANE_MAX_RANK);

  for (const arcane of ARCANE_META) {
    const held = owned.get(arcane.name.toLowerCase());
    // The drop table's own wording, so it matches what the player will search.
    const where = arcane.bestSource ? `drops from ${arcane.bestSource}` : 'no drop table on record';
    const plat = prices.cost(arcane.name) || undefined;

    if (!held) {
      out.push({
        id: `arcane-missing:${arcane.name}`,
        subject: arcane.name,
        action: plat ? `Don't own it — ${where}, or ~${plat}p a copy` : `Don't own it — it ${where}`,
        because: `${arcane.effect ?? ''} Reaching rank ${ARCANE_MAX_RANK} takes ${toMax} copies, so this is a long farm rather than one drop.`.trim(),
        score: arcane.importance * 30,
        plat,
        confidence: 'medium',
        tags: [arcane.slot, 'arcane', 'missing']
      });
      continue;
    }

    const at = held.bestRank ?? 0;
    if (at >= ARCANE_MAX_RANK) continue;

    const p = arcaneProgress(at, held.count);
    const canFuse = p.reachable > at;
    // Spares you are already holding are free rank; copies you still need are not.
    const action = canFuse
      ? `Fuse what you hold — ${held.count} copies makes rank ${p.reachable}/${ARCANE_MAX_RANK}, up from ${at}`
      : `At rank ${at}/${ARCANE_MAX_RANK} — ${p.toMax} more copies for rank ${ARCANE_MAX_RANK}${plat ? ` (~${plat}p each)` : ''}`;

    out.push({
      id: `arcane-rank:${arcane.name}`,
      subject: arcane.name,
      action,
      because: `At rank ${ARCANE_MAX_RANK}: ${arcane.effect ?? 'unknown'}${
        arcane.effectAtZero ? ` Right now, at rank ${at}: ${arcane.effectAtZero}` : ''
      } You hold ${held.count} ${held.count === 1 ? 'copy' : 'copies'}, worth ${p.effective} of the ${toMax} a rank ${ARCANE_MAX_RANK} needs. Arcanes rank by fusing duplicates, so endo and credits do nothing here — it ${where}.`,
      // Fusing costs nothing and is one click, so it leads.
      score: arcane.importance * 30 + (canFuse ? 200 : 0),
      plat,
      confidence: 'high',
      tags: [arcane.slot, 'arcane', canFuse ? 'fuse-now' : 'needs-copies']
    });
  }

  return out.sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------
// Operator: amps and focus schools
// ---------------------------------------------------------------------------

/**
 * How good an amp is, roughly, for "is this one better" comparisons.
 *
 * Not a plain digit sum: the scaffold and brace decide far more than the prism
 * does, so they are weighted accordingly. A 127 beats a 223 on this scale,
 * which is right — the 7 brace is worth more than two prism steps.
 */
const AMP_SLOT_WEIGHT = [1, 1.5, 1.5];
const ampScore = (digits: string): number =>
  [...digits].reduce((n, c, i) => n + (Number.isNaN(Number(c)) ? 0 : Number(c) * (AMP_SLOT_WEIGHT[i] ?? 1)), 0);

/** Which vendor sells each digit, from the generated part data. */
const AMP_VENDOR_BY_DIGIT = new Map(
  (AMP_PARTS as { digit: number; vendor?: string; syndicate?: string }[])
    .filter(p => p.vendor && p.syndicate)
    .map(p => [p.digit, { vendor: p.vendor!, syndicate: p.syndicate! }])
);

/**
 * The vendors one amp sends you to, with the digits each one owes.
 *
 * Three digits often come from two or three different syndicates, and the
 * blocker is usually one of them rather than the amp as a whole.
 */
function ampVendors(digits: string): { vendor: string; syndicate: string; digits: string[] }[] {
  const byVendor = new Map<string, { vendor: string; syndicate: string; digits: string[] }>();
  for (const c of digits) {
    const v = AMP_VENDOR_BY_DIGIT.get(Number(c));
    if (!v) continue;
    const entry = byVendor.get(v.syndicate) ?? { ...v, digits: [] };
    if (!entry.digits.includes(c)) entry.digits.push(c);
    byVendor.set(v.syndicate, entry);
  }
  return [...byVendor.values()];
}

/**
 * What the operator is shooting with, against what it could be.
 *
 * An amp has no name in the snapshot, only three parts, so the advice is in
 * the digit notation players use. The gap that matters is almost always the
 * scaffold and brace: those are Holdfasts parts, and an account that never
 * went to the Zariman is stuck with Cetus numbers however long it has played.
 */
function ampAdvice(vault: AlecaVault): Advice[] {
  const out: Advice[] = [];
  // The Mote amp is the tutorial one; owning it says nothing.
  const real = vault.amps.filter(a => a.name !== '000');
  const best = real[0];
  const bestScore = best ? ampScore(best.name) : 0;

  if (best) {
    out.push({
      id: `amp-best:${best.name}`,
      subject: `Amp ${best.name}`,
      action: `Your best amp — ${[best.prism, best.scaffold, best.brace].filter(Boolean).join(', ')}`,
      because: `${real.length === 1 ? 'The only amp you have built' : `Best of the ${real.length} amps you have built`}. An amp is prism, scaffold and brace, written as three digits; yours is ${best.name}.`,
      score: 400 + bestScore,
      confidence: 'high',
      tags: ['amp', 'owned']
    });
  }

  for (const amp of AMP_META) {
    if (best && best.name === amp.digits) continue;
    const better = ampScore(amp.digits) > bestScore;
    if (!better) continue;

    // Which vendors this amp sends you to, and whether you can pay them.
    const vendors = ampVendors(amp.digits);
    const blocked = vendors.filter(v => (vault.standing[v.syndicate] ?? 0) <= 0);
    const ready = vendors.filter(v => (vault.standing[v.syndicate] ?? 0) > 0);
    const where = vendors
      .map(v => {
        const held = vault.standing[v.syndicate] ?? 0;
        return `${v.digits.join(' and ')} from ${v.vendor} — ${
          held > 0 ? `${held.toLocaleString()} standing banked` : 'no standing banked, and not joined'
        }`;
      })
      .join('; ');

    out.push({
      id: `amp-build:${amp.digits}`,
      subject: `Amp ${amp.digits}`,
      action: blocked.length
        ? `Earn standing first — ${blocked.map(v => v.vendor).join(' and ')}`
        : best
          ? `Build it — a straight upgrade on your ${best.name}, and the standing is already banked`
          : `Build it — you have no amp beyond the tutorial Mote, and the standing is already banked`,
      because: `Tier ${amp.tier}/5, ${amp.role}. ${amp.why} Parts: ${where}.`,
      // Something you can pay for today beats something you cannot.
      score: 500 + amp.tier * 20 + (blocked.length ? 0 : 150) + ready.length * 5,
      confidence: 'medium',
      tags: ['amp', 'build', `tier-${amp.tier}`, blocked.length ? 'needs-standing' : 'can-afford']
    });
  }

  return out.sort((a, b) => b.score - a.score);
}

/**
 * Focus schools: what is open, what is equipped, and what is untouched.
 *
 * A school with XP but no nodes has been fed passively and never spent — the
 * XP sits there doing nothing until the tree is opened, which is the single
 * most common thing to find on an account that has played for years.
 */
function focusAdvice(vault: AlecaVault): Advice[] {
  const out: Advice[] = [];
  const held = new Map(vault.focus.schools.map(s => [s.name.toLowerCase(), s]));

  for (const school of FOCUS_META) {
    const mine = held.get(school.name.toLowerCase());
    const active = vault.focus.active === school.name;
    const xp = mine?.xp ?? 0;
    const nodes = mine?.nodes ?? 0;

    let action: string;
    let bonus = 0;
    if (!mine || !nodes) {
      action = xp
        ? `Unopened — ${xp.toLocaleString()} focus already poured in and nothing unlocked`
        : 'Unopened — no nodes and no focus in it';
      // An unopened school of real importance is the biggest gap here.
      bonus = 300;
    } else if (active) {
      action = `Equipped — ${nodes} nodes unlocked, ${mine.rankedNodes} of them ranked up`;
    } else {
      action = `Open — ${nodes} nodes unlocked, ${mine.rankedNodes} ranked, ${xp.toLocaleString()} focus in it`;
    }

    out.push({
      id: `focus:${school.name}`,
      subject: school.name,
      action,
      because: `${school.role}. ${school.why}${active ? ' This is the school you have equipped.' : ''}`,
      score: school.importance * 50 + bonus + (active ? 10 : 0),
      confidence: 'high',
      tags: ['focus', active ? 'equipped' : nodes ? 'open' : 'unopened', `importance-${school.importance}`]
    });
  }

  return out.sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------
// Q7 / Q8 — the weapons you own, and the ones worth buying
// ---------------------------------------------------------------------------

/** Does the account own this meta entry, as the base item or its Prime? */
function ownsNamed(vault: AlecaVault, name: string): { owned: boolean; entry?: AlecaVault['gear'][number]; prime?: AlecaVault['gear'][number] } {
  const lower = name.toLowerCase();
  const entry = vault.gear.find(g => g.name.toLowerCase() === lower);
  const prime = vault.gear.find(g => g.name.toLowerCase() === `${lower} prime`);
  return { owned: Boolean(entry || prime), entry, prime };
}

/**
 * An Incarnon Genesis adapter sitting unused in the inventory.
 *
 * The adapter is named after the base weapon and covers the whole family, so
 * "Lex Incarnon Genesis" is what installs on Lex Prime. Without this lookup the
 * advisor reads only the meta table and tells you to go and farm the Circuit
 * for something already in your resources.
 */
function heldGenesis(resources: Map<string, number>, weaponName: string): number {
  const base = weaponName.replace(/ prime$/i, '').toLowerCase();
  return resources.get(`${base} incarnon genesis`) ?? 0;
}

function bestOwnedWeapons(vault: AlecaVault, prices: PriceIndex, resources: Map<string, number>): Advice[] {
  const out: Advice[] = [];
  for (const weapon of WEAPON_META) {
    const { owned, entry, prime } = ownsNamed(vault, weapon.name);
    if (!owned) continue;
    const gear = prime ?? entry!;
    const pct = Math.min(100, Math.round((gear.xp / gear.xpToMaster) * 100));
    const adapter = weapon.incarnon ? heldGenesis(resources, weapon.name) : 0;
    const notes: string[] = [];
    // The adapter leads: it is free, instant, and the largest single upgrade
    // the weapon will ever get, so it outranks mastery and mod-slot nagging.
    if (adapter) notes.push(`you already hold the ${weapon.name.replace(/ Prime$/i, '')} Incarnon Genesis — install it at Cavalero`);
    if (!gear.mastered) notes.push(`only ${pct}% to mastery — ${(gear.xpToMaster - gear.xp).toLocaleString()} affinity left`);
    if (gear.moddedSlots < 6) notes.push(`${gear.moddedSlots}/8 mod slots filled, so it is not actually built yet`);
    if (weapon.incarnon && !adapter) notes.push('needs an Incarnon Genesis adapter from the Circuit to hit its ceiling');
    out.push({
      id: `own:${gear.name}`,
      subject: gear.name,
      action: `Tier ${weapon.tier}/5 ${weapon.category}${notes.length ? ' — ' + notes[0] : ' — ready to go'}`,
      because: `${weapon.why}${notes.length > 1 ? ' ' + notes.slice(1).join('; ') + '.' : ''}`,
      score: weapon.tier * 100 + (gear.mastered ? 10 : 0) + gear.moddedSlots + (adapter ? 500 : 0),
      plat: prices.worth(gear.name) || undefined,
      confidence: 'medium',
      tags: [
        weapon.category,
        `tier-${weapon.tier}`,
        ...(gear.mastered ? ['mastered'] : ['unmastered']),
        ...(weapon.incarnon ? ['incarnon'] : []),
        ...(adapter ? ['adapter-held'] : [])
      ]
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * Incarnon Genesis adapters you hold but have not installed.
 *
 * Costs nothing but a walk to Cavalero, so it belongs above everything that
 * wants plat or a farm. An adapter for a weapon you do not own is still worth
 * surfacing — the weapon is usually cheap, and the expensive half is done.
 */
function adaptersToInstall(vault: AlecaVault, prices: PriceIndex, resources: Map<string, number>): Advice[] {
  const out: Advice[] = [];
  for (const [key, count] of resources) {
    if (count <= 0 || !key.endsWith(' incarnon genesis')) continue;
    const base = key.slice(0, -' incarnon genesis'.length);
    const pretty = base.replace(/\b\w/g, c => c.toUpperCase());
    const { owned, entry, prime } = ownsNamed(vault, pretty);
    const gear = prime ?? entry;
    const meta = WEAPON_META.find(w => w.name.replace(/ Prime$/i, '').toLowerCase() === base);
    const target = gear?.name ?? pretty;
    const tier = meta ? `Tier ${meta.tier}/5 ${meta.category.toLowerCase()}. ` : '';
    out.push({
      id: `install-adapter:${pretty}`,
      subject: `${pretty} Incarnon Genesis`,
      action: owned
        ? `Install it on ${target} at Cavalero — you own both halves${count > 1 ? ` (${count} held)` : ''}`
        : `You hold the adapter but not the weapon — get ${pretty} and the hard half is done`,
      because: `${tier}${meta?.why ?? 'An Incarnon Genesis adapter is the largest single upgrade a weapon gets.'} ${
        owned
          ? 'Sitting unused in your inventory, so this costs nothing but the walk.'
          : 'The adapter is the scarce half and you already have it — only the weapon is left.'
      }`,
      // Above every farm and every purchase: it is free and already earned.
      score: 2000 + (meta?.tier ?? 3) * 100 + (owned ? 50 : 0),
      plat: owned ? undefined : prices.cost(`${pretty} Prime`) || prices.cost(pretty) || undefined,
      confidence: 'high',
      tags: ['incarnon', 'adapter-held', owned ? 'install-now' : 'needs-weapon']
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * Sets you already hold every part of.
 *
 * Without this, the advisor will cheerfully tell you to buy a 108p weapon that
 * is sitting in your foundry as four blueprints. The vault and the catalog
 * disagree about naming — a relic calls a part "Nyx Prime Systems Blueprint"
 * where the catalog says "Nyx Prime Systems" — so both spellings count.
 */
interface SetGap {
  /** Parts of the set you are short of, by the name the market uses. */
  missing: string[];
  /** How many more of each, keyed by the same name: a recipe may want two. */
  shortBy: Map<string, number>;
  /** Total parts in the set, so "half of it" can be told from "all of it". */
  total: number;
}

/**
 * Every set you hold at least one part of, and what is still missing from it.
 *
 * Quantity matters: Kronen Prime wants two Blades, so holding one Blade is not
 * holding the part. Counting kinds rather than copies says "build it" to
 * someone who cannot.
 */
function setGaps(vault: AlecaVault): Map<string, SetGap> {
  const held = new Map<string, number>();
  for (const part of vault.parts) {
    if (part.count > 0) held.set(part.name.toLowerCase(), (held.get(part.name.toLowerCase()) ?? 0) + part.count);
  }
  // The catalog and the relic tables disagree about a trailing "Blueprint".
  const countOf = (name: string) => held.get(name.toLowerCase()) ?? held.get(`${name} Blueprint`.toLowerCase()) ?? 0;

  const out = new Map<string, SetGap>();
  const setNames = new Set(vault.parts.map(p => p.setName).filter((s): s is string => Boolean(s)));
  for (const setName of setNames) {
    const parts = reference().componentsOf(setName);
    // A one-part "set" is a data artefact, not something you can build.
    if (parts.length < 2) continue;
    const shortBy = new Map<string, number>();
    for (const part of parts) {
      const short = Math.max((part.itemCount ?? 1) - countOf(part.name), 0);
      if (short > 0) shortBy.set(part.name, short);
    }
    out.set(setName.toLowerCase(), { missing: [...shortBy.keys()], shortBy, total: parts.length });
  }
  return out;
}

/**
 * What it costs to finish a set you have started, and whether that beats
 * buying the whole thing. Part names differ between the catalog and the
 * market by a trailing "Blueprint", so both are tried; if any one part has no
 * price the gap cannot be costed and we fall back to the set.
 */
function gapCost(gap: SetGap, prices: PriceIndex): number | null {
  let total = 0;
  for (const [name, short] of gap.shortBy) {
    const each = prices.cost(name) || prices.cost(`${name} Blueprint`);
    if (!each) return null;
    total += each * short;
  }
  return round(total);
}

/** "Kronen Prime Blade ×2" when the recipe wants two more than you have. */
function describeShort(gap: SetGap): string {
  return [...gap.shortBy].map(([name, short]) => (short > 1 ? `${name} ×${short}` : name)).join(' + ');
}

interface AcquirePlan {
  action: string;
  /** What you would actually pay; absent when the parts are already yours. */
  plat?: number;
  tags: string[];
  /** Added to the row's score: free beats cheap beats full price. */
  bonus: number;
}

/**
 * How to get a set you do not own, given what is already in the foundry.
 *
 * Three cases, and only the last is "buy the set": you may hold every part
 * already, or enough of them that the missing pieces cost less than the set
 * does. Returns null when the vault says nothing useful, leaving the caller's
 * normal buy wording in place.
 */
function acquirePlan(
  names: string[],
  setCost: number,
  gaps: Map<string, SetGap>,
  prices: PriceIndex,
  resources: Map<string, number>
): AcquirePlan | null {
  for (const name of names) {
    const gap = gaps.get(name.toLowerCase());
    if (!gap) continue;
    if (!gap.missing.length) {
      // Parts are not the whole recipe: it also wants Orokin Cells and the
      // like, and "build it" is wrong if the foundry would refuse.
      const short = reference()
        .resourcesOf(name)
        .filter(r => (resources.get(r.name.toLowerCase()) ?? 0) < r.count)
        .map(r => `${r.count} ${r.name}`);
      return {
        action: short.length
          ? `All parts in hand, but the recipe also wants ${short.join(' and ')} — short of that`
          : `Build it — you already hold every part${setCost ? `, so this is ${setCost}p you do not have to spend` : ''}`,
        tags: short.length ? ['parts-held'] : ['buildable'],
        bonus: short.length ? 120 : 200
      };
    }
    // Nothing of the set in hand is just a normal purchase.
    if (gap.missing.length >= gap.total) return null;
    const cost = gapCost(gap, prices);
    if (cost === null || (setCost > 0 && cost >= setCost)) return null;
    const held = gap.total - gap.missing.length;
    const list = describeShort(gap);
    return {
      action: `Buy ${gap.missing.length === 1 ? 'just the' : 'the missing'} ${list} — ~${cost}p${setCost ? `, not ${setCost}p for the set` : ''}`,
      plat: cost,
      tags: ['part-buy'],
      // A part of the way there already, and cheaper: worth doing before a full set.
      bonus: 60 + held * 10
    };
  }
  return null;
}

function weaponsToBuy(vault: AlecaVault, prices: PriceIndex, gaps: Map<string, SetGap>, resources: Map<string, number>): Advice[] {
  const out: Advice[] = [];
  for (const weapon of WEAPON_META) {
    if (ownsNamed(vault, weapon.name).owned) continue;
    const setName = `${weapon.name} Prime`;
    // A tradeable prime set is the buyable form; otherwise it has to be earned.
    const buyName = prices.has(weapon.name) ? weapon.name : prices.has(setName) ? setName : null;
    const cost = buyName ? prices.cost(buyName) : 0;
    const buyable = weapon.acquire === 'market' && cost > 0;
    // The foundry may already hold some or all of it, which changes the price.
    const plan = acquirePlan([weapon.name, setName], cost, gaps, prices, resources);
    // Holding the adapter for a weapon you do not own flips the priority: the
    // scarce half is already done, so buying the weapon finishes an Incarnon.
    const adapter = weapon.incarnon ? heldGenesis(resources, weapon.name) : 0;
    out.push({
      id: `buy-weapon:${weapon.name}`,
      subject: weapon.name,
      action:
        plan?.action ??
        (buyable ? `Buy the set at ~${cost}p` : `Earn it — ${weapon.acquire}${cost ? `, or ~${cost}p on the market` : ''}`),
      because: `Tier ${weapon.tier}/5 ${weapon.category.toLowerCase()}. ${weapon.why}${
        adapter ? ` You already hold the ${weapon.name.replace(/ Prime$/i, '')} Incarnon Genesis, so the Circuit farm is done.` : ''
      }`,
      score:
        weapon.tier * 100 -
        Math.min(plan?.plat ?? cost, 400) / 4 +
        (plan?.bonus ?? (buyable ? 30 : 0)) +
        (adapter ? 250 : 0),
      // Not a cost when you are not paying it, so it never enters the budget.
      plat: plan ? plan.plat : cost || undefined,
      confidence: 'medium',
      tags: [
        weapon.category,
        `tier-${weapon.tier}`,
        ...(plan?.tags ?? [weapon.acquire]),
        ...(weapon.incarnon ? ['incarnon'] : []),
        ...(adapter ? ['adapter-held'] : [])
      ]
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------
// Q9 — warframes by the content that needs them
// ---------------------------------------------------------------------------

function framePriorities(vault: AlecaVault, prices: PriceIndex, gaps: Map<string, SetGap>, resources: Map<string, number>): Advice[] {
  const out: Advice[] = [];
  for (const frame of FRAME_META) {
    const { owned, entry, prime } = ownsNamed(vault, frame.name);
    const islands = frame.islands.map(i => ISLAND_LABELS[i as Island]).join(', ');
    const setName = `${frame.name} Prime`;
    const cost = prices.has(setName) ? prices.cost(setName) : prices.has(frame.name) ? prices.cost(frame.name) : 0;
    if (owned) {
      const gear = prime ?? entry!;
      const pct = Math.min(100, Math.round((gear.xp / gear.xpToMaster) * 100));
      const gap = !prime && prices.has(setName);
      out.push({
        id: `frame-own:${frame.name}`,
        subject: gear.name,
        action: gap
          ? `Owned — upgrade to ${setName} (~${cost}p) for the extra stats and mod capacity`
          : `Owned — ${frame.role}${gear.mastered ? '' : `, ${pct}% to mastery`}`,
        because: `${frame.why} Covers: ${islands}.`,
        score: frame.tier * 100 + (gap ? 20 : 0),
        plat: gap ? cost : undefined,
        confidence: 'medium',
        tags: ['owned', `tier-${frame.tier}`, ...frame.islands]
      });
      continue;
    }
    const plan = acquirePlan([frame.name, setName], cost, gaps, prices, resources);
    out.push({
      id: `frame-get:${frame.name}`,
      subject: frame.name,
      action: plan?.action ?? (cost ? `Not owned — set is ~${cost}p` : `Not owned — farm it, no tradeable set`),
      because: `${frame.why} Covers: ${islands}.`,
      score: frame.tier * 120 - Math.min(plan?.plat ?? cost, 400) / 4 + (plan?.bonus ?? 0),
      plat: plan ? plan.plat : cost || undefined,
      confidence: 'medium',
      tags: ['missing', `tier-${frame.tier}`, ...(plan?.tags ?? []), ...frame.islands]
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------
// Q2 — what this much plat should actually buy, right now
// ---------------------------------------------------------------------------

function bestBuys(vault: AlecaVault, prices: PriceIndex, mods: Advice[], weapons: Advice[], frames: Advice[]): Advice[] {
  type Candidate = Advice & { cost: number; value: number };
  const candidates: Candidate[] = [];

  const push = (a: Advice, value: number) => {
    const cost = a.plat ?? 0;
    if (cost <= 0) return;
    candidates.push({ ...a, cost, value });
  };

  // Mods: importance is the value, and they are cheap, so they dominate on ratio.
  for (const m of mods) {
    if (!m.tags?.includes('buy')) continue;
    const importance = Number((m.tags.find(t => t.startsWith('importance-')) ?? 'importance-3').split('-')[1]);
    push(m, importance * 120);
  }
  for (const w of weapons) {
    if (!w.action.startsWith('Buy')) continue;
    const tier = Number((w.tags?.find(t => t.startsWith('tier-')) ?? 'tier-3').split('-')[1]);
    push(w, tier * 90);
  }
  for (const f of frames) {
    if (!f.tags?.includes('missing') || !f.plat) continue;
    const tier = Number((f.tags?.find(t => t.startsWith('tier-')) ?? 'tier-3').split('-')[1]);
    push(f, tier * 110);
  }

  // Greedy by value per plat, stopping at the plat actually on the account:
  // "what should I buy" is only useful inside the budget you have.
  const ranked = [...candidates].sort((a, b) => b.value / b.cost - a.value / a.cost);
  const budget = vault.platinum;
  let spent = 0;
  const out: Advice[] = [];
  for (const c of ranked) {
    const fits = spent + c.cost <= budget;
    if (fits) spent += c.cost;
    out.push({
      ...c,
      action: fits ? `${c.action} — fits your ${budget}p (${budget - spent}p left after)` : `${c.action} — over budget by ${c.cost - (budget - spent)}p`,
      score: c.value / c.cost,
      tags: [...(c.tags ?? []), fits ? 'in-budget' : 'stretch']
    });
    if (out.length >= 30) break;
  }
  return out;
}

// ---------------------------------------------------------------------------

/**
 * What an action is worth, in plat.
 *
 * `plat` on an Advice is not always a gain: on a melt row it is the plat you
 * give up by melting. So the two kinds are valued by what they actually yield
 * — the sale price, or the ducats converted at Baro's usual rate — rather than
 * by reading one field and hoping.
 */
function yieldPlat(a: Advice, kind: 'sell' | 'melt'): number {
  return kind === 'sell' ? (a.plat ?? 0) : (a.ducats ?? 0) / ROUGH_DUCATS_PER_PLAT;
}

/**
 * The short answer to "what should I do next", drawn from the sections rather
 * than computed again. Three groups, because three different resources are
 * being spent and a single ranking across them would be meaningless: what you
 * can turn into plat today, what that plat is best spent on, and where your
 * play time pays best. Each item keeps its own id, so the detail is one click
 * away in the section it came from.
 */
function focusGroups(
  sell: Advice[],
  ducat: Advice[],
  buys: Advice[],
  relics: Advice[],
  buildNow: Advice[],
  adapters: Advice[],
  arcanes: Advice[]
): FocusGroup[] {
  const cashable = [
    ...sell.map(a => ({ a, worth: yieldPlat(a, 'sell') })),
    ...ducat.map(a => ({ a, worth: yieldPlat(a, 'melt') }))
  ]
    .sort((x, y) => y.worth - x.worth)
    .slice(0, FOCUS_GROUP_SIZE);
  const inBudget = buys.filter(a => a.tags?.includes('in-budget')).slice(0, FOCUS_GROUP_SIZE);
  // A relic worth a lot per run but held twice is not where an evening goes.
  const worthRunning = relics
    .filter(a => a.score >= FOCUS_RELIC_STACK_PLAT)
    .sort((a, b) => (b.plat ?? 0) - (a.plat ?? 0))
    .slice(0, FOCUS_GROUP_SIZE);

  const groups: FocusGroup[] = [];
  // Ahead of everything, including the foundry: no timer, no cost, and the
  // biggest upgrade on the weapon.
  const installable = adapters.filter(a => a.tags?.includes('install-now'));
  if (installable.length) {
    groups.push({
      id: 'install',
      title: 'Install these adapters — you already own them',
      why: 'Incarnon Genesis adapters sitting in your inventory, on weapons you already have. A walk to Cavalero, not a Circuit farm.',
      items: installable
    });
  }
  // Spare copies already in the inventory: one click, no currency at all.
  const fusable = arcanes.filter(a => a.tags?.includes('fuse-now'));
  if (fusable.length) {
    groups.push({
      id: 'fuse',
      title: 'Fuse these arcanes — the copies are already yours',
      why: 'Duplicate arcanes sitting unfused. Ranking them costs no endo, no credits and no farm — only the copies you are already holding.',
      items: fusable
    });
  }
  // Then, because it is free: the parts are already bought.
  if (buildNow.length) {
    const saved = buildNow.reduce((n, a) => n + (Number(a.action.match(/so this is ~?([\d.]+)p/)?.[1]) || 0), 0);
    groups.push({
      id: 'build',
      title: 'Build these — you already own the parts',
      why: 'Every piece is in your foundry, so this costs a build timer rather than platinum.',
      worthPlat: saved ? Math.round(saved) : undefined,
      items: buildNow
    });
  }
  if (cashable.length) {
    groups.push({
      id: 'money-in',
      title: 'Turn into plat and ducats',
      why: 'Already yours — selling or melting these costs nothing but the trade. Ducats are counted at Baro\'s usual rate so the two sit on one scale.',
      worthPlat: Math.round(cashable.reduce((n, c) => n + c.worth, 0)),
      items: cashable.map(c => c.a)
    });
  }
  if (inBudget.length) {
    groups.push({
      id: 'money-out',
      title: 'Spend it here first',
      why: 'The most capability per platinum, and all of it inside what you hold.',
      worthPlat: Math.round(inBudget.reduce((n, a) => n + (a.plat ?? 0), 0)),
      items: inBudget
    });
  }
  if (worthRunning.length) {
    groups.push({
      id: 'time-in',
      title: 'Where play time pays',
      why: 'Best plat a run, counting only stacks deep enough to be worth a session.',
      items: worthRunning
    });
  }
  return groups;
}

export function buildReport(vault: AlecaVault, prices: PriceIndex, activity: ActivitySince | null = null): AdvisorReport {
  const insights = relicInsights(vault, prices);
  const calls = partCalls(vault, prices);
  const mods = missingMods(vault, prices);
  const gaps = setGaps(vault);
  const resources = new Map(vault.resources.map(r => [r.name.toLowerCase(), r.count]));
  const adapters = adaptersToInstall(vault, prices, resources);
  const arcanes = arcaneGaps(vault, prices);
  const amps = ampAdvice(vault);
  const focusSchools = focusAdvice(vault);
  const weapons = weaponsToBuy(vault, prices, gaps, resources);
  const frames = framePriorities(vault, prices, gaps, resources);
  const ducatAdvice = keepForDucats(calls);
  const sellAdvice = sellForPlat(calls);
  const flips = ducatFlips(vault, prices);
  const runs = relicsToRun(insights);
  const buys = bestBuys(vault, prices, mods, weapons, frames);

  const caveats: string[] = [
    `Weapon, warframe and mod rankings come from the curated table in electron/aleca/meta.ts, last reviewed ${KNOWLEDGE_AS_OF}. Prices and ownership are live; judgement is not.`,
    `Prices are the ${prices.date} warframe.market roll-up from relics.run (${prices.items} items): daily closed-trade medians, not live listings. Check the item before you trade it.`,
    'Relic values assume you take the best drop available. Solo figures are the plain average; radshare figures assume four Radiant relics of the same kind.'
  ];
  const unpriced = calls.filter(c => c.plat === 0 && c.part.ducats > 0).length;
  if (unpriced) caveats.push(`${unpriced} prime parts had no trades in the roll-up and are treated as ducat fodder only.`);
  if (vault.unresolved.length) caveats.push(`${vault.unresolved.length} inventory entries did not match any known item (stances, precepts and the like) and were skipped.`);
  if (!reference().usedAlecaData) caveats.push("AlecaFrame's item data was not found, so relic drop tables are missing and relic advice is empty.");
  if (activity) {
    caveats.push(
      `Warframe's own log shows ${describeActivity(activity)} AlecaFrame only writes a snapshot when the game syncs with DE, so anything gained in those runs is not counted above yet.`
    );
  }

  const sellableValuePlat = sellAdvice.reduce((n, a) => n + (a.plat ?? 0), 0);
  const ducatBankAvailable = ducatAdvice.reduce((n, a) => n + (a.ducats ?? 0), 0);

  return {
    generatedAt: new Date().toISOString(),
    vaultReadAt: vault.sourceMtime,
    priceDate: prices.date,
    priceItems: prices.items,
    summary: {
      masteryRank: vault.masteryRank,
      platinum: vault.platinum,
      credits: vault.credits,
      endo: vault.endo,
      ducats: vault.ducats,
      relicCount: vault.relics.reduce((n, r) => n + r.total, 0),
      relicTypes: vault.relics.length,
      partCount: vault.parts.reduce((n, p) => n + p.count, 0),
      modCount: vault.mods.reduce((n, m) => n + m.count, 0),
      gearOwned: vault.gear.length,
      gearMastered: vault.gear.filter(g => g.mastered).length,
      sellableValuePlat: Math.round(sellableValuePlat),
      ducatBankAvailable,
      relicBacklogPlat: Math.round(insights.reduce((n, i) => n + i.stackPlat, 0))
    },
    activity,
    focus: focusGroups(
      sellAdvice,
      ducatAdvice,
      buys,
      runs,
      [...weapons, ...frames].filter(a => a.tags?.includes('buildable')),
      adapters,
      arcanes
    ),
    relicDemand: insights,
    bestBuys: buys,
    missingMods: mods,
    keepForDucats: ducatAdvice,
    ducatFlips: flips,
    sellForPlat: sellAdvice,
    relicsToRun: runs,
    relicsToFocus: relicsToFocus(insights),
    bestOwnedWeapons: bestOwnedWeapons(vault, prices, resources),
    adaptersToInstall: adapters,
    arcaneGaps: arcanes,
    ampAdvice: amps,
    focusAdvice: focusSchools,
    weaponsToBuy: weapons,
    framePriorities: frames,
    caveats
  };
}

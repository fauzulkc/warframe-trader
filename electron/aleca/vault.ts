// Normalises one AlecaFrame snapshot into the shapes the advisor works with.
import { readSnapshot, type AlecaSnapshot } from './decrypt';
import { reference, splitRelicPath, relicTier, setNameOf, type Reference } from './reference';
import { alecaUsername } from './paths';
import type { AlecaVault, VaultHoldings, VaultAmp, VaultFocus, VaultGear, VaultMod, VaultPart, VaultRelic } from '../../shared/aleca';
import AMP_PARTS from '../data/amp-parts.json';

/** Inventory buckets that hold gear which grants mastery, and what category to call them. */
const GEAR_BUCKETS: { key: string; category: string; frameLike: boolean }[] = [
  { key: 'Suits', category: 'Warframe', frameLike: true },
  { key: 'LongGuns', category: 'Primary', frameLike: false },
  { key: 'Pistols', category: 'Secondary', frameLike: false },
  { key: 'Melee', category: 'Melee', frameLike: false },
  { key: 'SpecialItems', category: 'Exalted', frameLike: false },
  { key: 'Sentinels', category: 'Companion', frameLike: true },
  { key: 'SentinelWeapons', category: 'Companion Weapon', frameLike: false },
  { key: 'KubrowPets', category: 'Companion', frameLike: true },
  { key: 'SpaceSuits', category: 'Archwing', frameLike: true },
  { key: 'SpaceGuns', category: 'Arch-Gun', frameLike: false },
  { key: 'SpaceMelee', category: 'Arch-Melee', frameLike: false },
  { key: 'OperatorAmps', category: 'Amp', frameLike: false },
  { key: 'DataKnives', category: 'Parazon', frameLike: false },
  { key: 'MechSuits', category: 'Necramech', frameLike: true },
  { key: 'Hoverboards', category: 'K-Drive', frameLike: false },
  { key: 'DrifterMelee', category: 'Drifter Melee', frameLike: false },
  { key: 'CrewShipWeapons', category: 'Railjack', frameLike: false },
  { key: 'Scoops', category: 'Gear', frameLike: false },
  { key: 'Horses', category: 'Gear', frameLike: false }
];

/** Rank-40 weapons need 800k affinity rather than the usual 450k. */
const RANK_40 = /\b(Kuva|Tenet|Coda|Paracesis)\b/;

function xpToMaster(name: string, frameLike: boolean): number {
  if (frameLike) return 900_000;
  if (RANK_40.test(name)) return 800_000;
  return 450_000;
}

/** Mods are tracked twice: stacked unranked copies, and one row per ranked instance. */
function collectMods(inv: Record<string, any>, ref: Reference, unresolved: Set<string>): VaultMod[] {
  const out = new Map<string, VaultMod>();
  const add = (uniqueName: string, count: number, rank?: number) => {
    // Rivens carry a full fingerprint rather than a plain level; they are priced
    // per roll, not per name, so the riven workshop owns them, not this list.
    const res = ref.resolve(uniqueName);
    if (!res) {
      unresolved.add(uniqueName);
      return;
    }
    const prev = out.get(uniqueName);
    if (prev) {
      prev.count += count;
      if (rank !== undefined) prev.bestRank = Math.max(prev.bestRank ?? 0, rank);
      return;
    }
    out.set(uniqueName, {
      name: res.name,
      uniqueName,
      count,
      bestRank: rank,
      maxRank: res.maxRank,
      rarity: res.rarity,
      type: res.type
    });
  };

  for (const row of inv.RawUpgrades ?? []) {
    if (typeof row?.ItemType !== 'string') continue;
    add(row.ItemType, Number(row.ItemCount) || 1);
  }
  for (const row of inv.Upgrades ?? []) {
    if (typeof row?.ItemType !== 'string') continue;
    let rank: number | undefined;
    try {
      const fp = row.UpgradeFingerprint ? JSON.parse(row.UpgradeFingerprint) : null;
      // A riven's fingerprint has rolled stats; a plain mod's has only a level.
      if (fp && Array.isArray(fp.buffs)) continue;
      rank = typeof fp?.lvl === 'number' ? fp.lvl : 0;
    } catch {
      rank = 0;
    }
    add(row.ItemType, 1, rank);
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function collectRelics(inv: Record<string, any>, ref: Reference, unresolved: Set<string>): VaultRelic[] {
  const out = new Map<string, VaultRelic>();
  for (const row of inv.MiscItems ?? []) {
    const type: string = row?.ItemType ?? '';
    const split = splitRelicPath(type);
    if (!split) continue;
    const table = ref.relicTable(split.base);
    const res = ref.resolve(type);
    const name = table?.name ?? res?.name?.replace(/\s+(Intact|Exceptional|Flawless|Radiant)$/, '');
    if (!name) {
      unresolved.add(type);
      continue;
    }
    const entry =
      out.get(split.base) ??
      ({
        name,
        tier: relicTier(name),
        uniqueName: split.base,
        intact: 0,
        exceptional: 0,
        flawless: 0,
        radiant: 0,
        total: 0,
        vaulted: table?.vaulted ?? Boolean(res?.vaulted)
      } satisfies VaultRelic);
    const n = Number(row.ItemCount) || 0;
    entry[split.refinement] += n;
    entry.total += n;
    out.set(split.base, entry);
  }
  return [...out.values()].sort((a, b) => b.total - a.total);
}

/** Prime parts and blueprints: anything with a ducat value sitting in the vault. */
function collectParts(inv: Record<string, any>, ref: Reference): VaultPart[] {
  const out = new Map<string, VaultPart>();
  const consider = (uniqueName: string, count: number) => {
    if (!uniqueName || uniqueName.includes('/Projections/')) return;
    const res = ref.resolve(uniqueName);
    if (!res) return;
    const name = res.name;
    const setName = res.setName ?? setNameOf(name);
    // Only Void-relic loot matters here: it is what trades for plat or ducats.
    const isPrimePart = /\bPrime\b/.test(name) || /\bPrime\b/.test(setName ?? '');
    if (!isPrimePart) return;
    const prev = out.get(uniqueName);
    if (prev) {
      prev.count += count;
      return;
    }
    out.set(uniqueName, {
      name,
      uniqueName,
      slug: res.slug,
      count,
      // Ducat values live on the catalog's component rows, which are named
      // differently from the relic reward; the name lookup bridges the two.
      ducats: res.ducats ?? ref.byDisplayName(name)?.ducats ?? 0,
      setName,
      vaulted: res.vaulted ?? (setName ? ref.isSetVaulted(setName) : false)
    });
  };
  for (const bucket of ['MiscItems', 'Recipes']) {
    for (const row of inv[bucket] ?? []) {
      if (typeof row?.ItemType !== 'string') continue;
      consider(row.ItemType, Number(row.ItemCount) || 0);
    }
  }
  return [...out.values()].filter(p => p.count > 0).sort((a, b) => a.name.localeCompare(b.name));
}

function collectGear(inv: Record<string, any>, ref: Reference, unresolved: Set<string>): VaultGear[] {
  const xpByPath = new Map<string, number>();
  for (const row of inv.XPInfo ?? []) {
    if (typeof row?.ItemType === 'string') xpByPath.set(row.ItemType, Number(row.XP) || 0);
  }
  const out: VaultGear[] = [];
  const seen = new Set<string>();
  for (const bucket of GEAR_BUCKETS) {
    for (const row of inv[bucket.key] ?? []) {
      const type: string = row?.ItemType ?? '';
      if (!type || seen.has(type)) continue;
      seen.add(type);
      const res = ref.resolve(type);
      if (!res) {
        unresolved.add(type);
        continue;
      }
      const xp = xpByPath.get(type) ?? (Number(row.XP) || 0);
      const need = xpToMaster(res.name, bucket.frameLike);
      const configs: any[] = Array.isArray(row.Configs) ? row.Configs : [];
      const first = configs[0]?.Upgrades;
      out.push({
        name: res.name,
        uniqueName: type,
        category: res.category && res.category !== 'Misc' ? bucket.category : bucket.category,
        xp,
        xpToMaster: need,
        mastered: xp >= need,
        isPrime: Boolean(res.isPrime) || /\bPrime\b/.test(res.name),
        masteryReq: res.masteryReq ?? 0,
        moddedSlots: Array.isArray(first) ? first.filter((u: string) => u).length : 0,
        configs: configs.filter(c => c && Object.keys(c).length).length
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function collectResources(inv: Record<string, any>, ref: Reference): { name: string; uniqueName: string; count: number }[] {
  const out: { name: string; uniqueName: string; count: number }[] = [];
  for (const row of inv.MiscItems ?? []) {
    const type: string = row?.ItemType ?? '';
    if (!type.includes('/Items/')) continue;
    const res = ref.resolve(type);
    if (!res) continue;
    out.push({ name: res.name, uniqueName: type, count: Number(row.ItemCount) || 0 });
  }
  return out.sort((a, b) => b.count - a.count);
}

function collectLoadouts(inv: Record<string, any>, ref: Reference): { name: string; slot: string; items: string[] }[] {
  // LoadOutPresets points at inventory ItemIds; map those back to names so a
  // build reads as "Ember Prime / Kuva Bramma / ..." rather than mongo ids.
  const nameById = new Map<string, string>();
  for (const bucket of GEAR_BUCKETS) {
    for (const row of inv[bucket.key] ?? []) {
      const id = row?.ItemId?.$oid;
      const res = row?.ItemType ? ref.resolve(row.ItemType) : undefined;
      if (id && res) nameById.set(id, res.name);
    }
  }
  const out: { name: string; slot: string; items: string[] }[] = [];
  const presets = inv.LoadOutPresets ?? {};
  for (const [slot, list] of Object.entries(presets)) {
    if (!Array.isArray(list)) continue;
    for (const preset of list) {
      const items = ['s', 'p', 'l', 'm', 'h', 'a']
        .map(k => preset?.[k]?.ItemId?.$oid)
        .filter(Boolean)
        .map((id: string) => nameById.get(id))
        .filter((n): n is string => Boolean(n));
      if (!items.length) continue;
      out.push({ name: preset.n || items[0], slot, items });
    }
  }
  return out;
}

// --- operator amps ----------------------------------------------------------

/** Amp parts by the path the snapshot stores, so a part becomes a digit. */
const AMP_PART_BY_PATH = new Map(
  (AMP_PARTS as { uniqueName: string; name: string; slot: string; digit: number }[]).map(p => [p.uniqueName, p])
);

/**
 * Amps as the snapshot keeps them: three ModularParts and no name.
 *
 * The three parts are stored prism, scaffold, brace — but not in that order,
 * so each is placed by its own slot rather than by position. An amp whose
 * parts are all known comes out as the digits players use, "223"; one with an
 * unrecognised part keeps whatever digits were resolved and says so.
 */
function collectAmps(inv: Record<string, any>): VaultAmp[] {
  const out: VaultAmp[] = [];
  for (const entry of inv.OperatorAmps ?? []) {
    const slots: Record<string, { name: string; digit: number } | undefined> = {};
    let unknown = 0;
    for (const path of entry?.ModularParts ?? []) {
      const part = AMP_PART_BY_PATH.get(path);
      if (part) slots[part.slot] = { name: part.name, digit: part.digit };
      else unknown++;
    }
    const order = ['prism', 'scaffold', 'brace'] as const;
    if (!order.some(s => slots[s])) continue;
    out.push({
      name: order.map(s => slots[s]?.digit ?? '?').join(''),
      prism: slots.prism?.name,
      scaffold: slots.scaffold?.name,
      brace: slots.brace?.name,
      digits: order.map(s => slots[s]?.digit ?? null),
      xp: Number(entry?.XP) || 0,
      complete: unknown === 0 && order.every(s => slots[s])
    });
  }
  // Best amp first, by the digits that decide how hard it hits.
  return out.sort((a, b) => Number(b.name.replace(/\D/g, '')) - Number(a.name.replace(/\D/g, '')));
}

// --- focus schools ----------------------------------------------------------

/** The snapshot's internal names for the five schools. */
const FOCUS_SCHOOLS: { key: string; name: string; path: string }[] = [
  { key: 'AP_ATTACK', name: 'Madurai', path: 'Attack' },
  { key: 'AP_DEFENSE', name: 'Vazarin', path: 'Defense' },
  { key: 'AP_TACTIC', name: 'Naramon', path: 'Tactic' },
  { key: 'AP_WARD', name: 'Unairu', path: 'Ward' },
  { key: 'AP_POWER', name: 'Zenurik', path: 'Power' }
];

/**
 * Focus as the account holds it: XP poured into each school, how many nodes
 * are unlocked, and which school is equipped.
 *
 * A school with XP but no nodes has been fed passively and never opened, which
 * is worth saying — the XP is already spent in the sense that it cannot move.
 */
function collectFocus(inv: Record<string, any>): VaultFocus {
  const xp: Record<string, number> = inv.FocusXP ?? {};
  const nodes: Record<string, number> = {};
  const ranked: Record<string, number> = {};
  for (const u of inv.FocusUpgrades ?? []) {
    const m = /\/Focus\/([A-Za-z]+)\//.exec(u?.ItemType ?? '');
    if (!m) continue;
    nodes[m[1]] = (nodes[m[1]] ?? 0) + 1;
    if (Number(u?.Level) > 0) ranked[m[1]] = (ranked[m[1]] ?? 0) + 1;
  }
  const activePath = /\/Focus\/([A-Za-z]+)\//.exec(inv.FocusAbility ?? '')?.[1];
  return {
    active: FOCUS_SCHOOLS.find(s => s.path === activePath)?.name,
    pool: Number(inv.FocusPool) || 0,
    schools: FOCUS_SCHOOLS.map(s => ({
      name: s.name,
      xp: Number(xp[s.key]) || 0,
      nodes: nodes[s.path] ?? 0,
      rankedNodes: ranked[s.path] ?? 0,
      unlocked: (nodes[s.path] ?? 0) > 0
    })).sort((a, b) => b.xp - a.xp)
  };
}

/**
 * Holdings by game path, the shape the foundry planner reads.
 * Counts are summed per path so stacked and split rows agree.
 */
function collectHoldings(inv: Record<string, any>): VaultHoldings {
  const tally = (rows: any[] | undefined, into: Record<string, number>, countOf: (r: any) => number) => {
    for (const row of rows ?? []) {
      const type = row?.ItemType;
      if (typeof type !== 'string') continue;
      into[type] = (into[type] ?? 0) + countOf(row);
    }
  };
  const blueprints: Record<string, number> = {};
  const items: Record<string, number> = {};
  const gear: Record<string, number> = {};
  const xp: Record<string, number> = {};
  tally(inv.Recipes, blueprints, r => Number(r.ItemCount) || 0);
  tally(inv.MiscItems, items, r => Number(r.ItemCount) || 0);
  for (const bucket of GEAR_BUCKETS) tally(inv[bucket.key], gear, () => 1);
  for (const row of inv.XPInfo ?? []) {
    if (typeof row?.ItemType === 'string') xp[row.ItemType] = Number(row.XP) || 0;
  }
  const foundry: VaultHoldings['foundry'] = [];
  for (const row of inv.PendingRecipes ?? []) {
    if (typeof row?.ItemType !== 'string') continue;
    // Mongo-style {$date: {$numberLong: "..."}}; older dumps use a bare number.
    const raw = row.CompletionDate?.$date?.$numberLong ?? row.CompletionDate?.$date ?? row.CompletionDate;
    const ms = Number(raw);
    foundry.push({ blueprint: row.ItemType, readyAt: new Date(Number.isFinite(ms) ? ms : 0).toISOString() });
  }
  return { blueprints, items, gear, xp, foundry };
}

export function buildVault(snapshot: AlecaSnapshot = readSnapshot()): AlecaVault {
  const ref = reference();
  const inv = snapshot.inventory;
  const unresolved = new Set<string>();

  const relics = collectRelics(inv, ref, unresolved);
  const parts = collectParts(inv, ref);
  const mods = collectMods(inv, ref, unresolved);
  const gear = collectGear(inv, ref, unresolved);

  const ducats = Number(
    (inv.MiscItems ?? []).find((r: any) => r?.ItemType === '/Lotus/Types/Items/MiscItems/PrimeBucks')?.ItemCount ?? 0
  );

  // Two different things, and conflating them gives advice you cannot act on.
  // Affiliations is the standing actually banked — what buys a part. The
  // DailyAffiliation* numbers are only today's remaining allowance, which is
  // full for any syndicate you have not played today, including ones you have
  // never joined. This was all called `focus` here for a long time, which is
  // the opposite of what the game means by that word.
  // Only the banked balance is kept: it is the one figure the advice needs.
  // Rank and today's allowance are in the snapshot too, but nothing reads them,
  // and account detail no one uses is account detail not worth carrying.
  const standing: Record<string, number> = {};
  for (const a of inv.Affiliations ?? []) {
    if (a?.Tag) standing[a.Tag] = Number(a.Standing) || 0;
  }

  return {
    readAt: new Date().toISOString(),
    sourceMtime: snapshot.mtime.toISOString(),
    accountName: alecaUsername(),
    masteryRank: Number(inv.PlayerLevel) || 0,
    platinum: Number(inv.PremiumCredits) || 0,
    credits: Number(inv.RegularCredits) || 0,
    endo: Number(inv.FusionPoints) || 0,
    ducats,
    tradesRemaining: Number(inv.TradesRemaining) || 0,
    relics,
    parts,
    mods,
    gear,
    resources: collectResources(inv, ref),
    loadouts: collectLoadouts(inv, ref),
    amps: collectAmps(inv),
    focus: collectFocus(inv),
    standing,
    unresolved: [...unresolved].sort(),
    holdings: collectHoldings(inv)
  };
}

import type { RivenEvaluation, RivenStat } from './types';

/**
 * Riven stat model shared by the main process (OCR parser, bot) and the Workshop UI.
 * Every stat value on a riven is: base × disposition × slot multiplier × (0.9 – 1.1),
 * so given the weapon, the stat and the buff/curse layout we know the exact range a
 * roll can land in — and how good this particular roll is inside it.
 */

export type RivenClass = 'rifle' | 'shotgun' | 'pistol' | 'archgun' | 'melee';
export type StatQuality = 'core' | 'good' | 'filler' | 'junk';
export type CurseRating = 'harmless' | 'minor' | 'harmful';

export interface RivenStatDef {
  key: string;
  label: string;
  /** Short name for chips. */
  short: string;
  unit: '%' | 'm' | 's' | '';
  /** Base value per class at 1.0 disposition; missing = cannot roll on that class. */
  base: Partial<Record<RivenClass, number>>;
  /** Melee wording differs for a few stats ("Attack Speed", "Melee Damage"). */
  meleeLabel?: string;
  /** The beneficial side is shown with a minus sign in game (Weapon Recoil). */
  inverted?: boolean;
  /** Phrases OCR / pasted text uses for this stat, longest are matched first. */
  aliases: string[];
  group: 'damage' | 'element' | 'physical' | 'faction' | 'utility' | 'combo';
}

const G = (rifle: number, shotgun: number, pistol: number, archgun: number | undefined, melee?: number) => {
  const b: Partial<Record<RivenClass, number>> = { rifle, shotgun, pistol };
  if (archgun !== undefined) b.archgun = archgun;
  if (melee !== undefined) b.melee = melee;
  return b;
};
const ALL = (v: number) => ({ rifle: v, shotgun: v, pistol: v, archgun: v, melee: v });
const MELEE = (v: number) => ({ melee: v });

export const RIVEN_STATS: RivenStatDef[] = [
  { key: 'cc', label: 'Critical Chance', short: 'Crit Chance', unit: '%', group: 'damage', base: G(149.99, 90, 149.99, 99.9, 180), aliases: ['critical chance'] },
  { key: 'cd', label: 'Critical Damage', short: 'Crit Damage', unit: '%', group: 'damage', base: G(120, 90, 90, 80.1, 90), aliases: ['critical damage'] },
  { key: 'ms', label: 'Multishot', short: 'Multishot', unit: '%', group: 'damage', base: G(90, 119.7, 119.7, 60.3), aliases: ['multishot', 'multi shot'] },
  { key: 'dmg', label: 'Damage', meleeLabel: 'Melee Damage', short: 'Damage', unit: '%', group: 'damage', base: G(165, 164.7, 219.6, 99.9, 164.7), aliases: ['melee damage', 'base damage', 'damage'] },
  { key: 'fr', label: 'Fire Rate', meleeLabel: 'Attack Speed', short: 'Fire Rate', unit: '%', group: 'damage', base: G(60, 89.1, 74.7, 60.03, 54.9), aliases: ['fire rate', 'attack speed'] },
  { key: 'sc', label: 'Status Chance', short: 'Status', unit: '%', group: 'damage', base: G(90, 90, 90, 60.3, 90), aliases: ['status chance'] },
  { key: 'sd', label: 'Status Duration', short: 'Status Dur.', unit: '%', group: 'utility', base: G(99.99, 99, 99.9, 94.5, 99), aliases: ['status duration'] },
  { key: 'toxin', label: 'Toxin Damage', short: 'Toxin', unit: '%', group: 'element', base: G(90, 90, 90, 119.7, 90), aliases: ['toxin'] },
  { key: 'heat', label: 'Heat Damage', short: 'Heat', unit: '%', group: 'element', base: G(90, 90, 90, 119.7, 90), aliases: ['heat'] },
  { key: 'cold', label: 'Cold Damage', short: 'Cold', unit: '%', group: 'element', base: G(90, 90, 90, 119.7, 90), aliases: ['cold'] },
  { key: 'elec', label: 'Electricity Damage', short: 'Electric', unit: '%', group: 'element', base: G(90, 90, 90, 119.7, 90), aliases: ['electricity', 'electric'] },
  { key: 'slash', label: 'Slash Damage', short: 'Slash', unit: '%', group: 'physical', base: G(119.97, 119.97, 119.97, 90, 119.7), aliases: ['slash'] },
  { key: 'impact', label: 'Impact Damage', short: 'Impact', unit: '%', group: 'physical', base: G(119.97, 119.97, 119.97, 90, 119.7), aliases: ['impact'] },
  { key: 'puncture', label: 'Puncture Damage', short: 'Puncture', unit: '%', group: 'physical', base: G(119.97, 119.97, 119.97, 90, 119.7), aliases: ['puncture'] },
  { key: 'grineer', label: 'Damage to Grineer', short: 'vs Grineer', unit: '%', group: 'faction', base: ALL(45), aliases: ['damage to grineer'] },
  { key: 'corpus', label: 'Damage to Corpus', short: 'vs Corpus', unit: '%', group: 'faction', base: ALL(45), aliases: ['damage to corpus'] },
  { key: 'infested', label: 'Damage to Infested', short: 'vs Infested', unit: '%', group: 'faction', base: ALL(45), aliases: ['damage to infested'] },
  { key: 'mag', label: 'Magazine Capacity', short: 'Magazine', unit: '%', group: 'utility', base: G(50, 50, 50, 60.3), aliases: ['magazine capacity', 'magazine'] },
  { key: 'reload', label: 'Reload Speed', short: 'Reload', unit: '%', group: 'utility', base: G(50, 49.45, 50, 99.9), aliases: ['reload speed', 'reload'] },
  { key: 'ammo', label: 'Ammo Maximum', short: 'Max Ammo', unit: '%', group: 'utility', base: G(49.95, 90, 90, 99.9), aliases: ['ammo maximum', 'max ammo', 'ammo max'] },
  { key: 'pt', label: 'Punch Through', short: 'Punch Thru', unit: 'm', group: 'utility', base: G(2.7, 2.7, 2.7, 2.7), aliases: ['punch through'] },
  { key: 'flight', label: 'Projectile Speed', short: 'Proj. Speed', unit: '%', group: 'utility', base: { rifle: 90, shotgun: 90, pistol: 90 }, aliases: ['projectile flight speed', 'projectile speed', 'flight speed'] },
  { key: 'zoom', label: 'Zoom', short: 'Zoom', unit: '%', group: 'utility', base: { rifle: 59.99, pistol: 80.1, archgun: 59.99 }, aliases: ['zoom'] },
  { key: 'recoil', label: 'Weapon Recoil', short: 'Recoil', unit: '%', inverted: true, group: 'utility', base: G(90, 90, 90, 90), aliases: ['weapon recoil', 'recoil'] },
  { key: 'range', label: 'Range', short: 'Range', unit: 'm', group: 'combo', base: MELEE(1.94), aliases: ['range'] },
  { key: 'ic', label: 'Initial Combo', short: 'Init. Combo', unit: '', group: 'combo', base: MELEE(24.5), aliases: ['initial combo'] },
  { key: 'cdur', label: 'Combo Duration', short: 'Combo Dur.', unit: 's', group: 'combo', base: MELEE(8.1), aliases: ['combo duration'] },
  { key: 'ccc', label: 'Additional Combo Count Chance', short: 'Combo Chance', unit: '%', group: 'combo', base: MELEE(104.85), aliases: ['additional combo count chance', 'chance to gain extra combo count', 'chance to gain combo count', 'combo count chance'] },
  { key: 'hae', label: 'Heavy Attack Efficiency', short: 'Heavy Eff.', unit: '%', group: 'combo', base: MELEE(73.44), aliases: ['heavy attack efficiency'] },
  { key: 'slide', label: 'Critical Chance on Slide Attack', short: 'Slide Crit', unit: '%', group: 'combo', base: MELEE(120), aliases: ['critical chance on slide attack', 'slide attack'] },
  { key: 'finisher', label: 'Finisher Damage', short: 'Finisher', unit: '%', group: 'combo', base: MELEE(119.7), aliases: ['finisher damage'] }
];

export const RIVEN_STAT_BY_KEY = new Map(RIVEN_STATS.map(s => [s.key, s]));

// Longest alias first so "damage to corpus" wins over "damage" and "critical chance on slide attack" over "critical chance".
const ALIASES = RIVEN_STATS
  .flatMap(def => def.aliases.map(alias => ({ alias, def })))
  .sort((a, b) => b.alias.length - a.alias.length);

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

/** Stat named in `raw`, plus the alias that matched. Tolerates OCR typos ("Multichot") and glued icons ("YPuncture"). */
export function matchRivenStatAlias(raw: string): { def: RivenStatDef; alias: string } | null {
  const clean = raw.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  for (const entry of ALIASES) {
    if (clean.includes(entry.alias)) return entry;
  }
  // Same number of words as the alias, at most one edit per 6 letters.
  const words = clean.split(' ');
  let best: { def: RivenStatDef; alias: string; score: number } | null = null;
  for (const entry of ALIASES) {
    if (entry.alias.length < 5) continue;
    const n = entry.alias.split(' ').length;
    for (let i = 0; i + n <= words.length; i++) {
      const window = words.slice(i, i + n).join(' ');
      const dist = editDistance(window, entry.alias);
      if (dist <= Math.floor(entry.alias.length / 6) && (!best || dist / entry.alias.length < best.score)) {
        best = { ...entry, score: dist / entry.alias.length };
      }
    }
  }
  return best && { def: best.def, alias: best.alias };
}

export function matchRivenStat(raw: string): RivenStatDef | null {
  return matchRivenStatAlias(raw)?.def ?? null;
}

export function statLabel(def: RivenStatDef, cls: RivenClass): string {
  return cls === 'melee' && def.meleeLabel ? def.meleeLabel : def.label;
}

export function statsForClass(cls: RivenClass): RivenStatDef[] {
  return RIVEN_STATS.filter(s => s.base[cls] !== undefined);
}

export const RIVEN_CLASS_LABEL: Record<RivenClass, string> = {
  rifle: 'Rifle',
  shotgun: 'Shotgun',
  pistol: 'Pistol',
  archgun: 'Arch-gun',
  melee: 'Melee'
};

/** Riven class from catalog category/type ("Primary"/"Shotgun" → shotgun). */
export function rivenClassFor(category?: string, type?: string): RivenClass | null {
  if (category === 'Primary') return type === 'Shotgun' ? 'shotgun' : 'rifle';
  if (category === 'Secondary') return 'pistol';
  if (category === 'Melee' || category === 'Arch-Melee') return 'melee';
  if (category === 'Arch-Gun') return 'archgun';
  return null;
}

/** Slot multipliers: [buff, curse] by positives count and curse presence. */
function slotMultiplier(positives: number, hasCurse: boolean): { buff: number; curse: number } {
  if (positives <= 2) return hasCurse ? { buff: 1.2375, curse: 0.495 } : { buff: 0.99, curse: 0 };
  return hasCurse ? { buff: 0.9375, curse: 0.75 } : { buff: 0.75, curse: 0 };
}

/** Range a stat can roll in, as absolute magnitudes. null when the stat cannot roll on this class. */
export function statRange(key: string, cls: RivenClass, dispo: number, positives: number, hasCurse: boolean, negative: boolean): [number, number] | null {
  const def = RIVEN_STAT_BY_KEY.get(key);
  const base = def?.base[cls];
  if (base === undefined) return null;
  const m = slotMultiplier(positives, hasCurse);
  const mid = base * dispo * (negative ? m.curse : m.buff);
  return [round1(mid * 0.9), round1(mid * 1.1)];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** How valuable a buff is on this class of weapon. */
export function buffQuality(key: string, cls: RivenClass): StatQuality {
  if (['cc', 'cd', 'dmg'].includes(key)) return 'core';
  if (cls === 'melee') {
    if (['toxin', 'heat', 'cold', 'elec', 'fr', 'range', 'ic', 'sc'].includes(key)) return 'good';
    if (['impact', 'puncture', 'finisher', 'cdur'].includes(key)) return 'junk';
    return 'filler';
  }
  if (key === 'ms') return 'core';
  if (['toxin', 'heat', 'cold', 'elec', 'fr', 'sc'].includes(key)) return 'good';
  if (['impact', 'puncture', 'zoom', 'ammo', 'recoil', 'flight'].includes(key)) return 'junk';
  return 'filler';
}

/** How much a curse hurts on this class of weapon. */
export function curseRating(key: string, cls: RivenClass): CurseRating {
  if (['cc', 'cd', 'dmg', 'ms'].includes(key)) return 'harmful';
  const harmless = cls === 'melee'
    ? ['impact', 'puncture', 'grineer', 'corpus', 'infested', 'sd', 'finisher', 'slide', 'cdur']
    : ['impact', 'puncture', 'grineer', 'corpus', 'infested', 'sd', 'zoom', 'ammo', 'recoil', 'flight', 'pt'];
  return harmless.includes(key) ? 'harmless' : 'minor';
}

export const QUALITY_TIER: Record<StatQuality, RivenStat['tier']> = { core: 'S', good: 'A', filler: 'B', junk: 'Junk' };

/** Weapons whose rivens sell above their disposition suggests (meta / Incarnon picks). */
export const RIVEN_DEMAND: Record<string, 'S' | 'A' | 'B'> = {
  torid: 'S', 'dual toxocyst': 'S', latron: 'S', burston: 'S', furis: 'S', lex: 'S', 'ceramic dagger': 'S',
  magistar: 'S', miter: 'S', hate: 'S', boar: 'S', glaive: 'S', kronen: 'A', rubico: 'A', soma: 'A',
  phenmor: 'A', felarx: 'A', laetum: 'A', nikana: 'A', ignis: 'B', amprex: 'B'
};

export function demandTierFor(weaponName: string): 'S' | 'A' | 'B' | undefined {
  const base = weaponName.toLowerCase().replace(/\s+(prime|vandal|wraith|prisma)$/, '').replace(/^(kuva|tenet|coda|mk1-|dex|telos|vaykor|sancti|rakta|secura|synoid|carmine|mara|prisma)\s+/, '');
  return RIVEN_DEMAND[base];
}

export interface RivenWeapon {
  name: string;
  /** Name rivens are titled with (variants share the base weapon's riven). */
  rivenFamily: string;
  rivenClass: RivenClass;
  dispo: number;
  /** Disposition before DE's flattening update; older screenshots were rolled against this. */
  retiredDispo?: number;
  category: string;
  type?: string;
  imageName?: string;
  masteryReq?: number;
}

export interface DERivenPrice {
  avg: number;
  min: number;
  max: number;
  pop: number;
}

export interface RivenInput {
  weaponName: string;
  rivenClass: RivenClass;
  dispo: number;
  rivenTitle?: string;
  positives: { key: string; value?: number }[];
  negative?: { key: string; value?: number } | null;
  rerolls: number;
  masteryRank: number;
  polarity: string;
  market?: { rerolled?: DERivenPrice | null; unrolled?: DERivenPrice | null };
}

const QUALITY_POINTS: Record<StatQuality, number> = { core: 28, good: 18, filler: 8, junk: 2 };
const CURSE_POINTS: Record<CurseRating, number> = { harmless: 12, minor: -6, harmful: -30 };

function describeStat(key: string, value: number | undefined, input: RivenInput, negative: boolean): RivenStat {
  const def = RIVEN_STAT_BY_KEY.get(key);
  const label = def ? statLabel(def, input.rivenClass) : key;
  const positives = input.positives.length;
  const range = statRange(key, input.rivenClass, input.dispo, positives, Boolean(input.negative), negative);
  const unit = def?.unit ?? '%';
  const v = value ?? (range ? round1((range[0] + range[1]) / 2) : 0);
  const quality = range && value !== undefined && range[1] > range[0]
    ? (Math.abs(value) - range[0]) / (range[1] - range[0])
    : undefined;
  // Recoil reads backwards in game: a buff is "-x%", a curse "+x%".
  const shownSign = (negative !== Boolean(def?.inverted)) ? '-' : '+';
  const valueText = unit === '%' ? `${Math.abs(v)}%` : `${Math.abs(v)}${unit}`;
  const stat: RivenStat = {
    key,
    stat: label,
    statName: key,
    value: negative ? -Math.abs(v) : Math.abs(v),
    isNegative: negative,
    tier: negative ? 'Curse' : QUALITY_TIER[buffQuality(key, input.rivenClass)],
    label: `${shownSign}${valueText} ${label}`,
    range: range ?? undefined,
    rollQuality: quality === undefined ? undefined : Math.max(0, Math.min(1, quality)),
    outOfRange: quality !== undefined && (quality < -0.05 || quality > 1.05),
    unit
  };
  if (negative) {
    const rating = curseRating(key, input.rivenClass);
    stat.isHarmless = rating === 'harmless';
    stat.curseMultiplierBoost = rating === 'harmless';
    stat.curseRating = rating;
    stat.tier = rating === 'harmless' ? 'Harmless' : 'Curse';
  }
  return stat;
}

export function gradeRiven(input: RivenInput): RivenEvaluation {
  const positiveStats = input.positives.map(p => describeStat(p.key, p.value, input, false));
  const negativeStat = input.negative ? describeStat(input.negative.key, input.negative.value, input, true) : undefined;
  const keys = new Set(input.positives.map(p => p.key));

  let score = 10;
  for (const s of positiveStats) {
    const q = buffQuality(s.key!, input.rivenClass);
    score += QUALITY_POINTS[q];
    // A high roll inside its range is worth a little more on stats people build around.
    if (s.rollQuality !== undefined && !s.outOfRange && (q === 'core' || q === 'good')) score += (s.rollQuality - 0.5) * 8;
  }
  if (keys.has('cc') && keys.has('cd')) score += 8;
  if (negativeStat) score += CURSE_POINTS[negativeStat.curseRating!];
  score = Math.round(Math.max(5, Math.min(100, score)));

  let rollGrade: RivenEvaluation['rollGrade'];
  let verdict: RivenEvaluation['verdict'];
  if (score >= 90) [rollGrade, verdict] = ['S+', 'KEEP_AND_SELL'];
  else if (score >= 80) [rollGrade, verdict] = ['S', 'KEEP_AND_SELL'];
  else if (score >= 68) [rollGrade, verdict] = ['A', 'USE_IN_BUILD'];
  else if (score >= 52) [rollGrade, verdict] = ['B', input.rerolls > 10 ? 'KEEP_AND_SELL' : 'REROLL'];
  else if (score >= 40) [rollGrade, verdict] = ['C', 'REROLL'];
  else [rollGrade, verdict] = ['Trash', 'REROLL'];

  const demand = demandTierFor(input.weaponName);
  const { estimatedPlat, marketSource } = priceRiven(score, rollGrade, input, demand);

  const names = positiveStats.map(p => p.stat).join(' + ');
  let explanation: string;
  if (!positiveStats.length) {
    explanation = 'Pick the riven\'s stats to grade it.';
  } else if (rollGrade === 'S+' || rollGrade === 'S') {
    explanation = `God roll: ${names}${negativeStat?.isHarmless ? `, and the ${negativeStat.stat} curse costs nothing while boosting every buff.` : '.'}`;
  } else if (rollGrade === 'A') {
    explanation = `Strong build riven for ${input.weaponName} (${names}). Worth using; sells to players who main it.`;
  } else if (negativeStat?.curseRating === 'harmful') {
    explanation = `The ${negativeStat.stat} curse cripples the weapon. Reroll with Kuva.`;
  } else if (rollGrade === 'B') {
    explanation = `Playable but missing a core stat (Crit, Damage or Multishot). ${input.rerolls > 10 ? 'Heavily rerolled — sell as is.' : 'Reroll to fish for crit.'}`;
  } else {
    explanation = `Low synergy for ${input.weaponName} (${names}). Reroll with Kuva.`;
  }
  if (input.rerolls === 0 && rollGrade !== 'S+' && rollGrade !== 'S') {
    explanation += ' Unrolled rivens on wanted weapons sell to rollers — consider selling it unrolled.';
  }

  return {
    id: `riven_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    weaponName: input.weaponName,
    weaponSlug: input.weaponName.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    rivenTitle: input.rivenTitle || 'Riven',
    rivenClass: input.rivenClass,
    disposition: input.dispo,
    incarnonTier: demand,
    masteryRank: input.masteryRank,
    rerolls: input.rerolls,
    polarity: input.polarity,
    positiveStats,
    negativeStat,
    rollGrade,
    score,
    verdict,
    estimatedPlat,
    marketSource,
    explanation
  };
}

function priceRiven(score: number, grade: RivenEvaluation['rollGrade'], input: RivenInput, demand?: 'S' | 'A' | 'B') {
  const de = input.rerolls === 0 ? input.market?.unrolled ?? input.market?.rerolled : input.market?.rerolled;
  if (de && de.avg > 0) {
    // DE's weekly trade averages are across all rolls; scale by how good this one is.
    const factor = score >= 90 ? 2.4 : score >= 80 ? 1.6 : score >= 68 ? 1.0 : score >= 52 ? 0.7 : 0.4;
    const avg = Math.round(Math.min(de.max || Infinity, de.avg * factor));
    let min = Math.round(Math.max(de.min || 0, avg * 0.75));
    if (input.rerolls === 0 && input.market?.unrolled) min = Math.max(min, Math.round(input.market.unrolled.avg));
    const max = Math.round(Math.max(avg, Math.min(de.max || avg * 1.4, avg * 1.4)));
    return { estimatedPlat: { min: Math.min(min, avg), avg, max }, marketSource: 'de' as const };
  }
  let basePrice = demand === 'S' ? 120 : demand === 'A' ? 75 : input.dispo <= 0.8 ? 65 : 50;
  let min = Math.round(basePrice * (score / 70));
  const avg = Math.round(min * 1.35);
  const max = Math.round(avg * (grade === 'S+' ? 2.5 : grade === 'S' ? 1.8 : 1.3));
  if (input.rerolls === 0) min = Math.max(min, basePrice);
  return { estimatedPlat: { min, avg, max }, marketSource: 'estimate' as const };
}

export interface CalibratedValues {
  positives: { key: string; value: number }[];
  negative: { key: string; value: number } | null;
  /** Card showed rank-0 values; scaled ×9 to max rank. */
  unranked: boolean;
  /** Values fit the retired disposition; rescaled from it to today's. */
  rescaledFrom?: number;
}

/**
 * Brings read values to what the riven shows today at max rank. Riven stats scale (rank + 1) / 9,
 * so an unranked card reads ~1/9 of its range; a screenshot from before the disposition update
 * fits the retired disposition's ranges instead of today's.
 */
export function calibrateRivenValues(
  weapon: Pick<RivenWeapon, 'rivenClass' | 'dispo' | 'retiredDispo'>,
  positives: { key: string; value: number }[],
  negative: { key: string; value: number } | null
): CalibratedValues {
  const hasCurse = Boolean(negative);
  const all = [...positives.map(p => ({ ...p, neg: false })), ...(negative ? [{ ...negative, neg: true }] : [])];
  const ranged = (dispo: number) => all
    .map(s => ({ s, range: statRange(s.key, weapon.rivenClass, dispo, positives.length, hasCurse, s.neg) }))
    .filter((x): x is { s: (typeof all)[number]; range: [number, number] } => Boolean(x.range));
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const scaleAll = (f: number) => all.forEach(s => { s.value = Math.round(s.value * f * 10) / 10; });

  let unranked = false;
  let rescaledFrom: number | undefined;
  const now = ranged(weapon.dispo);
  if (now.length) {
    // Rank 0 sits near 1/9 of mid even across a wide disposition spread; max rank never does.
    if (median(now.map(x => x.s.value / ((x.range[0] + x.range[1]) / 2))) < 0.25) {
      unranked = true;
      scaleAll(9);
    }
    const fits = (xs: { s: { value: number }; range: [number, number] }[]) =>
      xs.every(x => x.s.value >= x.range[0] * 0.98 && x.s.value <= x.range[1] * 1.02);
    const old = weapon.retiredDispo ? ranged(weapon.retiredDispo) : [];
    if (weapon.retiredDispo && !fits(ranged(weapon.dispo)) && old.length && fits(old)) {
      rescaledFrom = weapon.retiredDispo;
      scaleAll(weapon.dispo / weapon.retiredDispo);
    }
  }
  const strip = ({ key, value }: { key: string; value: number }) => ({ key, value });
  return {
    positives: all.filter(s => !s.neg).map(strip),
    negative: negative ? strip(all.find(s => s.neg)!) : null,
    unranked,
    rescaledFrom
  };
}

/** Dots shown in game for a disposition value (1–5). */
export function dispoDots(dispo: number): number {
  if (dispo < 0.7) return 1;
  if (dispo < 0.9) return 2;
  if (dispo <= 1.1) return 3;
  if (dispo <= 1.3) return 4;
  return 5;
}

export const RIVEN_POLARITIES = ['Madurai', 'Vazarin', 'Naramon'] as const;

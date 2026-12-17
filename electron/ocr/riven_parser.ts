import type { RivenEvaluation, RivenStat } from '@shared/types';
import {
  matchRivenStat,
  matchRivenStatAlias,
  RIVEN_STAT_BY_KEY,
  rivenClassFor,
  gradeRiven,
  curseRating,
  buffQuality,
  statLabel,
  QUALITY_TIER,
  calibrateRivenValues,
  type RivenClass,
  type RivenWeapon,
  type DERivenPrice
} from '@shared/riven';
import { catalog, type CatalogItem } from './catalog';
import { similarity } from './fuzzy';
import rivenDispoData from '../data/riven_dispo.json';

// Current disposition + riven family per weapon (scripts/build-riven-dispo.mjs). DE's own export
// only carries placeholder values, so the catalog's omegaAttenuation is the last resort.
const RIVEN_DISPO = rivenDispoData as Record<string, { d: number; f?: string; r?: number }>;
const HAS_DISPO_DATA = Object.keys(RIVEN_DISPO).length > 0;

const WEAPON_CATEGORIES = new Set(['Primary', 'Secondary', 'Melee', 'Arch-Gun', 'Arch-Melee']);

function isRivenWeapon(item: CatalogItem | undefined): item is CatalogItem {
  return Boolean(item && WEAPON_CATEGORIES.has(item.category) && rivenClassFor(item.category, item.type));
}

const VARIANT = /^(?:kuva|tenet|coda|prisma|mk1-|dex|telos|vaykor|sancti|rakta|secura|synoid|carmine|mara)?\s*(.+?)(?:\s+(?:prime|vandal|wraith|prisma))?$/i;

/** Weapon a riven can be rolled for, with its class and disposition. */
export function resolveRivenWeapon(name: string): RivenWeapon | null {
  const item = catalog.findExact(name);
  if (!isRivenWeapon(item)) return null;
  const wiki = RIVEN_DISPO[item.name];
  const family = wiki?.f ?? item.name.match(VARIANT)?.[1];
  const familyItem = family ? catalog.findExact(family) : undefined;
  return {
    name: item.name,
    rivenFamily: isRivenWeapon(familyItem) ? familyItem.name : item.name,
    rivenClass: rivenClassFor(item.category, item.type)!,
    dispo: wiki?.d ?? item.omegaAttenuation ?? 1,
    retiredDispo: wiki?.r,
    category: item.category,
    type: item.type,
    imageName: item.imageName,
    masteryReq: item.masteryReq
  };
}

let weaponList: RivenWeapon[] | null = null;

/** Every weapon that can carry a riven, for the Workshop's weapon picker. */
export function listRivenWeapons(): RivenWeapon[] {
  if (weaponList) return weaponList;
  const seen = new Set<string>();
  weaponList = catalog.getAllItems()
    .filter(i => isRivenWeapon(i) && (HAS_DISPO_DATA ? Boolean(RIVEN_DISPO[i.name]) : Boolean(i.omegaAttenuation)))
    .map(i => resolveRivenWeapon(i.name)!)
    .filter(w => w && !seen.has(w.name) && (seen.add(w.name), true))
    .sort((a, b) => a.name.localeCompare(b.name));
  return weaponList;
}

export interface ParsedRiven extends Partial<RivenEvaluation> {
  /** Lines the parser could not place, shown so the user can spot misreads. */
  unreadLines?: string[];
  /** The MR row was read (otherwise MR/rerolls are defaults). */
  mrFound?: boolean;
  /** Card showed rank-0 values; they were scaled ×9 to max rank. */
  unranked?: boolean;
  /** Values matched the weapon's pre-update disposition and were rescaled to today's. */
  rescaledFrom?: number;
}

const toTitle = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

let weaponNames: Map<string, CatalogItem> | null = null;

/** Lower-case name → catalog item, riven-capable weapons only (so "Dread" never hits a skin or mod). */
function rivenWeaponIndex(): Map<string, CatalogItem> {
  if (weaponNames) return weaponNames;
  weaponNames = new Map();
  for (const w of listRivenWeapons()) {
    const item = catalog.findExact(w.name);
    if (item) weaponNames.set(w.name.toLowerCase(), item);
  }
  return weaponNames;
}

/**
 * "Phage Satiata" / "Mutalist Quanta Insi-cronidex" → weapon + title. A riven title is the
 * weapon name followed by exactly one (possibly hyphenated) word; OCR typos in the weapon
 * name are tolerated for names of 5+ letters.
 */
export function matchRivenTitle(line: string): { weapon: CatalogItem; title: string } | null {
  const tokens = line.replace(/[^A-Za-z\s-]/g, ' ').replace(/-\s+/g, '-').trim().split(/\s+/).filter(Boolean);
  if (tokens.length < 2 || tokens.length > 5) return null;
  const index = rivenWeaponIndex();
  const nameTokens = tokens.slice(0, -1);
  const title = tokens[tokens.length - 1];
  if (title.length < 4 || !/^[A-Z]/.test(title)) return null;
  const name = nameTokens.join(' ').toLowerCase();
  const exact = index.get(name);
  if (exact) return { weapon: exact, title };
  if (name.length < 5) return null;
  let best: { item: CatalogItem; score: number } | null = null;
  for (const [key, item] of index) {
    if (Math.abs(key.length - name.length) > 2) continue;
    const score = similarity(key, name);
    if (score >= 0.85 && (!best || score > best.score)) best = { item, score };
  }
  return best ? { weapon: best.item, title } : null;
}

const STAT_LINE = /^([+\-–—])?\s*(\d+(?:[.,]\d+)?)\s*(%|m|s)?\s*(.+)$/i;
// Faction stats print as multipliers: "x1.45 Damage to Corpus" (buff) or "x0.67 Damage to Grineer" (curse).
const FACTION_LINE = /^[^\w]*[x×*+]?\s*(\d)\s*[.,]\s*(\d+)\s*(damage to .+)$/i;

export function parseRivenText(rawText: string): ParsedRiven {
  const rawLines = rawText.split('\n').map(l => l.trim()).filter(Boolean);

  // Normalize wrapped lines: "Dokrahm Vexi-\nhexacron", "-24.5% Damage to\nCorpus", "-45.4% Magazine\nCapacity"
  const lines: string[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    let curr = rawLines[i];
    const next = rawLines[i + 1];
    if (next !== undefined && curr.endsWith('-')) {
      curr = curr + next;
      i++;
    } else if (next !== undefined && /\b(?:to|for|on)$/i.test(curr)) {
      curr = curr + ' ' + next;
      i++;
    } else if (next !== undefined && STAT_LINE.test(curr) && /^[A-Za-z]{3,}\)?$/.test(next)) {
      const alone = matchRivenStatAlias(curr);
      const joined = matchRivenStatAlias(`${curr} ${next}`);
      if (joined && (!alone || joined.alias.length > alone.alias.length)) {
        curr = `${curr} ${next}`;
        i++;
      }
    }
    lines.push(curr);
  }

  let weapon: CatalogItem | null = null;
  let rivenTitle = 'Riven Mod';
  let rerolls = 0;
  let masteryRank = 8;
  let mrFound = false;
  let polarity = 'Madurai';
  const raw: { key: string; value: number; negative: boolean; rawText: string }[] = [];
  const unreadLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const faction = line.match(FACTION_LINE);
    if (faction) {
      const def = matchRivenStat(faction[3]);
      const mult = parseFloat(`${faction[1]}.${faction[2]}`);
      if (def && def.group === 'faction' && mult > 0 && mult < 2) {
        raw.push({ key: def.key, value: Math.round(Math.abs(mult - 1) * 1000) / 10, negative: mult < 1, rawText: line });
        continue;
      }
    }

    // "+142.3% Critical Chance", "-34.5% Zoom", "+2.7 Punch Through", "+8.1s Combo Duration"
    const statMatch = line.match(STAT_LINE);
    if (statMatch && (statMatch[1] || statMatch[3])) {
      const def = matchRivenStat(statMatch[4].replace(/\(x\d+[^)]*\)?/i, ''));
      if (def) {
        const minus = Boolean(statMatch[1]) && statMatch[1] !== '+';
        // Recoil reads backwards: "-90% Weapon Recoil" is the buff.
        const negative = def.inverted ? !minus : minus;
        raw.push({ key: def.key, value: parseFloat(statMatch[2].replace(',', '.')), negative, rawText: line });
        continue;
      }
    }

    const rerollMatch =
      line.match(/(\d+)\s*Rerolls?/i) ||
      line.match(/Rerolls?:\s*(\d+)/i) ||
      line.match(/^(?:rolls?|[🗘🔄oOcCdD@©])\s*:?\s*(\d+)$/i);
    if (rerollMatch && rerolls === 0) {
      rerolls = parseInt(rerollMatch[1], 10);
      continue;
    }

    // Bottom row: "MR 14", a lock icon when you can't equip it ("MR 🔒 15" → "MR 6 15"),
    // then the reroll icon + count, either on the same line or the next.
    const mr = line.match(/(?:\bMR(?![a-np-z])|Mastery(?:\s+Rank)?)(.*)$/i);
    if (mr) {
      const nums = (mr[1].match(/\d+/g) ?? []).map(n => parseInt(n, 10));
      const at = nums.findIndex(n => n >= 8 && n <= 16);
      if (at >= 0) {
        masteryRank = nums[at];
        mrFound = true;
        if (nums[at + 1] !== undefined && rerolls === 0) rerolls = nums[at + 1];
        else if (rerolls === 0 && /^\D{0,2}\d{1,3}$/.test(lines[i + 1] ?? '')) {
          rerolls = parseInt(lines[i + 1].replace(/\D/g, ''), 10);
          i++;
        }
        continue;
      }
    }

    // A bare count under the stats is the reroll counter; its ↻ icon often reads as a leading 0 ("026").
    const bare = line.match(/^[0oO@©↻]?\s*(\d{1,3})$/);
    if (bare && raw.length && rerolls === 0) {
      rerolls = parseInt(bare[1], 10);
      continue;
    }

    const polMatch = line.match(/(madurai|vazarin|naramon)/i);
    if (polMatch) polarity = toTitle(polMatch[1]);

    if (!weapon) {
      const found = matchRivenTitle(line);
      if (found) {
        weapon = found.weapon;
        rivenTitle = found.title;
        continue;
      }
    }

    if (bare && parseInt(bare[1], 10) === rerolls) continue; // counter read twice (card + MR strip)
    if (/\d/.test(line) || line.length > 3) unreadLines.push(line);
  }

  const cls: RivenClass = (weapon && rivenClassFor(weapon.category, weapon.type)) || 'rifle';
  // A riven has at most 3 buffs and 1 curse; OCR of a full screen can pick up extra stat-like lines.
  const buffs = raw.filter(r => !r.negative).slice(0, 3);
  const curse = raw.find(r => r.negative);

  const resolved = weapon ? resolveRivenWeapon(weapon.name) : null;
  let unranked = false;
  let rescaledFrom: number | undefined;
  if (resolved && buffs.length) {
    const cal = calibrateRivenValues(resolved, buffs, curse ?? null);
    buffs.forEach((b, i) => { b.value = cal.positives[i].value; });
    if (curse && cal.negative) curse.value = cal.negative.value;
    ({ unranked, rescaledFrom } = cal);
  }

  const toStat = (r: (typeof raw)[number]): RivenStat => {
    const def = RIVEN_STAT_BY_KEY.get(r.key);
    const label = def ? statLabel(def, cls) : r.key;
    const rating = r.negative ? curseRating(r.key, cls) : undefined;
    return {
      key: r.key,
      stat: label,
      statName: r.key,
      value: r.negative ? -r.value : r.value,
      isNegative: r.negative,
      tier: r.negative ? (rating === 'harmless' ? 'Harmless' : 'Curse') : QUALITY_TIER[buffQuality(r.key, cls)],
      label: `${r.negative !== Boolean(def?.inverted) ? '-' : '+'}${r.value}${def?.unit ?? '%'} ${label}`,
      rawText: r.rawText,
      isHarmless: r.negative ? rating === 'harmless' : undefined,
      curseMultiplierBoost: r.negative ? rating === 'harmless' : undefined,
      curseRating: rating
    };
  };

  const weaponName = weapon?.name ?? 'Unknown Weapon';
  return {
    weaponName,
    weaponSlug: weaponName.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    rivenTitle,
    rivenClass: cls,
    disposition: resolved?.dispo,
    rerolls,
    masteryRank,
    polarity,
    positiveStats: buffs.map(toStat),
    negativeStat: curse ? toStat(curse) : undefined,
    unreadLines,
    mrFound,
    unranked,
    rescaledFrom
  };
}

export function evaluateRiven(
  parsed: Partial<RivenEvaluation>,
  market?: { rerolled?: DERivenPrice | null; unrolled?: DERivenPrice | null }
): RivenEvaluation {
  const weaponName = parsed.weaponName || 'Unknown Weapon';
  const resolved = resolveRivenWeapon(weaponName);
  const evaluation = gradeRiven({
    weaponName,
    rivenClass: resolved?.rivenClass ?? parsed.rivenClass ?? 'rifle',
    dispo: parsed.disposition ?? resolved?.dispo ?? 1,
    rivenTitle: parsed.rivenTitle,
    positives: (parsed.positiveStats || []).map(s => ({ key: s.key ?? s.stat, value: Math.abs(s.value) })),
    negative: parsed.negativeStat ? { key: parsed.negativeStat.key ?? parsed.negativeStat.stat, value: Math.abs(parsed.negativeStat.value) } : null,
    rerolls: parsed.rerolls || 0,
    masteryRank: parsed.masteryRank || 8,
    polarity: parsed.polarity || 'Madurai',
    market
  });
  return evaluation;
}

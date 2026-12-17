// Types for the AlecaFrame vault bridge and the advisor built on top of it.
// AlecaFrame keeps the full account inventory in %LOCALAPPDATA%\AlecaFrame\lastData.dat,
// refreshed every time the game syncs. These types describe what we read out of it
// and the advice we compute from it.
import type { ActivitySince } from './session_log';

export type { ActivitySince, MissionRun, SessionLog } from './session_log';

/** A relic, with how many Intact/Exceptional/Flawless/Radiant copies are held. */
export interface VaultRelic {
  /** Relic identity without refinement, e.g. "Lith V5". */
  name: string;
  tier: 'Lith' | 'Meso' | 'Neo' | 'Axi' | 'Requiem' | 'Other';
  /** Base (Intact) uniqueName, the key into the drop table. */
  uniqueName: string;
  intact: number;
  exceptional: number;
  flawless: number;
  radiant: number;
  total: number;
  vaulted: boolean;
}

/** One reward slot on a relic. */
export interface RelicReward {
  name: string;
  uniqueName: string;
  /** warframe.market url_name, when the part is tradeable. */
  slug?: string;
  rarity: 'Common' | 'Uncommon' | 'Rare' | string;
  /** Drop chance at the refinement the table was read at (percent). */
  chance: number;
  ducats: number;
}

/** A prime part / blueprint sitting in the inventory, i.e. ducat or plat fodder. */
export interface VaultPart {
  name: string;
  uniqueName: string;
  slug?: string;
  count: number;
  ducats: number;
  /** Set this part belongs to, e.g. "Akstiletto Prime". */
  setName?: string;
  vaulted: boolean;
}

/** One operator amp, named by the digits players use: prism, scaffold, brace. */
export interface VaultAmp {
  /** The three digits, e.g. "223". A "?" marks a part we could not name. */
  name: string;
  prism?: string;
  scaffold?: string;
  brace?: string;
  /** Each digit on its own, null where the part was not recognised. */
  digits: (number | null)[];
  xp: number;
  /** False when a part could not be matched, so the digits are incomplete. */
  complete: boolean;
}

/** One focus school as the account holds it. */
export interface VaultFocusSchool {
  name: string;
  xp: number;
  /** Nodes unlocked in this school's tree. */
  nodes: number;
  /** Of those, how many are ranked above the first level. */
  rankedNodes: number;
  unlocked: boolean;
}

/** Focus across all five schools, highest XP first. */
export interface VaultFocus {
  /** The equipped school, when one is set. */
  active?: string;
  pool: number;
  schools: VaultFocusSchool[];
}

/** A mod held in the inventory (stacked unranked copies plus ranked instances). */
export interface VaultMod {
  name: string;
  uniqueName: string;
  /** Total copies held across stacks and instances. */
  count: number;
  /** Highest rank held, undefined when only unranked copies exist. */
  bestRank?: number;
  maxRank?: number;
  rarity?: string;
  type?: string;
}

/** A weapon or warframe the account owns, with its mastery progress. */
export interface VaultGear {
  name: string;
  uniqueName: string;
  /** 'Warframe' | 'Primary' | 'Secondary' | 'Melee' | 'Sentinel' | ... */
  category: string;
  xp: number;
  /** XP needed to max: 900k for warframes/companions, 450k for weapons. */
  xpToMaster: number;
  mastered: boolean;
  isPrime: boolean;
  masteryReq: number;
  /** Number of mod slots filled on config A, a rough "is it actually built" signal. */
  moddedSlots: number;
  configs: number;
}

/** Everything we pull out of one AlecaFrame snapshot. */
export interface AlecaVault {
  /** When AlecaFrame last wrote the snapshot. */
  readAt: string;
  sourceMtime: string;
  accountName?: string;
  masteryRank: number;
  platinum: number;
  credits: number;
  endo: number;
  ducats: number;
  tradesRemaining: number;
  relics: VaultRelic[];
  parts: VaultPart[];
  mods: VaultMod[];
  gear: VaultGear[];
  /** Resources and other stackables, by display name. */
  resources: { name: string; uniqueName: string; count: number }[];
  /** Loadout presets, i.e. the builds actually in use. */
  loadouts: { name: string; slot: string; items: string[] }[];
  /** Syndicate / faction standing caps hit today, for the "what to do now" nudges. */
  /** Operator amps, best first. */
  amps: VaultAmp[];
  /** Focus schools: XP, nodes unlocked, and which one is equipped. */
  focus: VaultFocus;
  /**
   * Standing actually banked, by syndicate tag (e.g. "QuillsSyndicate").
   * This is what buys a part. A syndicate never joined is absent entirely.
   */
  standing: Record<string, number>;

  /** Items that resolved to no known name, for diagnostics. */
  unresolved: string[];

  /**
   * Raw holdings by game path, for the foundry planner. Optional so a report
   * written before the planner existed still loads.
   */
  holdings?: VaultHoldings;
}

/** What the account holds, keyed by the game's item paths (the keys recipes use). */
export interface VaultHoldings {
  /** Unbuilt blueprints (the Recipes bucket). */
  blueprints: Record<string, number>;
  /** Built parts, resources and other stackables (the MiscItems bucket). */
  items: Record<string, number>;
  /** Copies of each weapon, frame or companion owned, which some recipes consume. */
  gear: Record<string, number>;
  /** Affinity ever earned on each item, including ones since sold. */
  xp: Record<string, number>;
  /** What is building in the foundry right now. */
  foundry: { blueprint: string; readyAt: string }[];
}

export type Confidence = 'high' | 'medium' | 'low';

/** One line of advice, shared shape across every section so the UI can render uniformly. */
export interface Advice {
  /** Stable key for dedupe and "hide this" settings. */
  id: string;
  /** Item or subject the advice is about. */
  subject: string;
  /** The headline recommendation. */
  action: string;
  /** Why, in plain words, with the numbers that drove it. */
  because: string;
  /** Sort weight: higher first. */
  score: number;
  /** Plat figure attached to the line, when there is one. */
  plat?: number;
  ducats?: number;
  slug?: string;
  confidence: Confidence;
  tags?: string[];
}

/** Relic value breakdown: what a run of this relic is worth and what people want from it. */
export interface RelicInsight {
  relic: string;
  tier: string;
  owned: number;
  vaulted: boolean;
  /** Expected plat from one Intact run, picking the best reward each time. */
  expectedPlat: number;
  /** Expected plat when run Radiant solo. */
  expectedPlatRadiant: number;
  /** Expected plat from a 4-player Radiant share, where you take the best of four drops. */
  expectedPlatRadshare: number;
  /** Expected ducats from one run, taking whatever drops. */
  expectedDucats: number;
  /** The reward that makes people run it, with its price and 24h demand. */
  driver?: { name: string; plat: number; demand: number; rarity: string; chance: number };
  rewards: (RelicReward & { plat: number; demand: number })[];
  /** Total plat the stack is worth if every copy were run. */
  stackPlat: number;
}

/** The complete advisor output, one object the UI renders. */
/**
 * One band of the cross-section answer to "what should I do next".
 *
 * The nine questions are not on one scale: 60p of parts to sell, a 20p frame
 * to buy and a 24p-a-run relic are three different kinds of thing. Ranking
 * them in a single list would only surface the biggest number, so they are
 * grouped by the resource each one spends. Inside a group, the numbers compare.
 */
export interface FocusGroup {
  id: 'install' | 'fuse' | 'build' | 'money-in' | 'money-out' | 'time-in';
  title: string;
  /** What this group is, and why these ones are at the top of it. */
  why: string;
  /** Plat, or plat-equivalent, the whole group is worth. Absent where that would be meaningless. */
  worthPlat?: number;
  items: Advice[];
}

export interface AdvisorReport {
  generatedAt: string;
  vaultReadAt: string;
  priceDate: string;
  priceItems: number;
  summary: {
    masteryRank: number;
    platinum: number;
    credits: number;
    endo: number;
    ducats: number;
    relicCount: number;
    relicTypes: number;
    partCount: number;
    modCount: number;
    gearOwned: number;
    gearMastered: number;
    /** Plat the sellable backlog is worth at current medians. */
    sellableValuePlat: number;
    /** Ducats sitting in prime parts not worth selling. */
    ducatBankAvailable: number;
    /** Expected plat if every relic in the vault were run. */
    relicBacklogPlat: number;
  };
  /**
   * What the game has done since the snapshot was written, read from EE.log.
   * Present only when the log is ahead of AlecaFrame — i.e. when these numbers
   * are known to be behind. Null or absent means the snapshot is current.
   */
  activity?: ActivitySince | null;
  /** The few things worth doing next, drawn from the sections below. */
  focus: FocusGroup[];
  relicDemand: RelicInsight[];
  bestBuys: Advice[];
  missingMods: Advice[];
  keepForDucats: Advice[];
  /** Prime parts cheap enough on the market to buy purely to melt for ducats. */
  ducatFlips: Advice[];
  sellForPlat: Advice[];
  relicsToRun: Advice[];
  relicsToFocus: Advice[];
  bestOwnedWeapons: Advice[];
  /** Incarnon Genesis adapters held in the inventory but never installed. */
  adaptersToInstall: Advice[];
  /** Arcanes missing or under-ranked. Ranked with copies, never endo. */
  arcaneGaps: Advice[];
  /** The operator's amp, and the amps worth building instead. */
  ampAdvice: Advice[];
  /** Focus schools: open, equipped, or sitting untouched. */
  focusAdvice: Advice[];
  weaponsToBuy: Advice[];
  framePriorities: Advice[];
  /** Anything the engine could not price or name, so the numbers stay honest. */
  caveats: string[];
}

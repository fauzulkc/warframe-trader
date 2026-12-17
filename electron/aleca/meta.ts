// Curated game knowledge: which mods builds actually need, which weapons and
// warframes are worth owning, and what each endgame island asks for.
//
// Everything else in this folder is derived from the account snapshot or live
// market data. This file is the one place where judgement lives, so it is kept
// separate, flat and easy to edit: bump KNOWLEDGE_AS_OF and change a row when
// the meta moves. Nothing here is fetched, so the advisor never goes stale
// silently — the report prints this date next to every ranking that uses it.
//
// `name` must match the in-game item name exactly: it is the join key for both
// inventory ownership and warframe.market pricing.

// Previously reviewed against Update 44.1 "The Icebind" (2026-10-28) and its
// hotfixes up to 44.1.4, which covered: Update 42 (Follie), Update 43 (Sirius &
// Orion, Styanax Prime, five new Incarnon Genesis), Update 44 (Narin, Citrine
// Prime, Banshee rework, Riven Dispositions removed, Ammo Efficiency capped at
// 75%) and Update 44.1 (The Icebind).
//
// Reviewed against Update 45 "Warframe: Tau" (2026-12-09) and its hotfixes up
// to 45.0.3 (2026-12-15). What that update changed here:
//   - Brysko, and his signature Vondar / Rain & Shine / Dabormu, are in the
//     tables below. Two of Tau's regions are playable — Fornax and Perita —
//     and both are islands now; Natahgasa is a vendor, not a region.
//   - Kullervo Prime Access brought Rauta Prime and Vitrica Prime.
//   - Tau Damage became moddable (the seven Sensate mods) and combines with
//     Impact, Puncture and Slash into Bind, Marrow and Rend. Every IPS mod was
//     buffed at the same time, which turns a family of long-dead mods into a
//     real modding axis. See the note above the melee block for why almost
//     none of them are listed as essential yet.
//   - Prime Legends permanently unvaulted ten old Prime sets, and Lavos,
//     Cedo and Dual Zoren Prime went into the Vault. See PRIME_LEGENDS.
// Tiers for a week-old weapon or frame are a first read, not a settled meta:
// where that is the case the row says so rather than guessing a number.
export const KNOWLEDGE_AS_OF = '2026-12';

/**
 * Sets that Update 45 took permanently out of the Prime Vault ("Prime Legends").
 *
 * This list exists because @wfcd/items — where catalog.json gets its `vaulted`
 * flag — still marks all ten as vaulted, and probably will until upstream
 * models a third state. Believing it would make the advisor tell you a Mag
 * Prime relic stack "will not refill" when its relics now drop in Perita every
 * run, and would steer relic farming away from the one place it is easiest.
 *
 * Their relics are the new ones in PRIME_LEGENDS_RELICS, from the Perita
 * mission drop tables or Cleaving Glaive standing at Catulast. The old relics
 * for these sets stay vaulted, and correctly so — they were not reopened.
 *
 * Names are the set names, matching catalog.json: the weapons are listed too,
 * because a set being unvaulted is what decides whether a part price holds.
 */
export const PRIME_LEGENDS: string[] = [
  // Warframes
  'Ash Prime', 'Ember Prime', 'Frost Prime', 'Loki Prime', 'Mag Prime',
  'Mesa Prime', 'Nova Prime', 'Nyx Prime', 'Rhino Prime', 'Volt Prime',
  // Primaries
  'Boar Prime', 'Boltor Prime', 'Latron Prime', 'Soma Prime', 'Vectis Prime',
  // Secondaries
  'Akbronco Prime', 'Akjagara Prime', 'Bronco Prime', 'Hikou Prime', 'Sicarus Prime', 'Vasto Prime',
  // Melee
  'Ankyros Prime', 'Bo Prime', 'Dakra Prime', 'Glaive Prime', 'Reaper Prime', 'Redeemer Prime', 'Scindo Prime',
  // Companions and Archwing
  'Wyrm Prime', 'Carrier Prime', 'Odonata Prime'
];

export const PRIME_LEGENDS_SET = new Set(PRIME_LEGENDS.map(n => n.toLowerCase()));

/**
 * The relics Update 45 created for the Prime Legends sets.
 *
 * Same upstream problem, one layer down: these relics were introduced by the
 * same update that made them farmable, and @wfcd/items marks every one of them
 * vaulted. Base names only — refinement variants share the identity.
 */
export const PRIME_LEGENDS_RELICS: string[] = [
  'Axi A27', 'Axi B13', 'Axi F6', 'Axi N26', 'Axi S22',
  'Lith G16', 'Lith M11', 'Lith M12', 'Lith N27', 'Lith O8', 'Lith V20',
  'Meso S24', 'Meso B14', 'Meso C16', 'Meso E9', 'Meso S23', 'Meso V19',
  'Neo A26', 'Neo D11', 'Neo L9', 'Neo R7', 'Neo R8'
];

export const PRIME_LEGENDS_RELIC_SET = new Set(PRIME_LEGENDS_RELICS.map(n => n.toLowerCase()));

/**
 * Sets vaulted on 2026-12-09 for Kullervo Prime Access.
 *
 * Kept only as a dated note: @wfcd/items already marks these vaulted, so
 * nothing reads this. It is here so the next review can tell at a glance which
 * way each set moved, which the catalog's single boolean cannot say.
 */
export const VAULTED_IN_UPDATE_45: string[] = ['Lavos Prime', 'Cedo Prime', 'Dual Zoren Prime'];

/**
 * The sets in Prime Access right now, so their relics are the most farmable in
 * the game — the opposite of vaulted.
 *
 * Needed because both data sources mark a brand-new Prime Access relic as
 * vaulted until someone curates it: all twelve Kullervo Prime Access relics
 * (Axi A24/K13/K14, Lith A14/R6, Meso S16/V18/V20/V21, Neo A17/C12/R6) read as
 * vaulted a week after release, which had the advisor telling you a Rauta
 * Prime part's "price will not get better" when a Prime Access part's price
 * only falls while the access period runs.
 *
 * THIS LIST EXPIRES. It is right only for the Prime Access current at
 * KNOWLEDGE_AS_OF; when the next one ships, replace it, because leaving a
 * vaulted set here would claim its relics still drop. Being out of date here
 * is worse than being empty — an empty list just defers to the sources.
 */
export const CURRENT_PRIME_ACCESS: string[] = ['Kullervo Prime', 'Rauta Prime', 'Vitrica Prime'];

export const CURRENT_PRIME_ACCESS_SET = new Set(CURRENT_PRIME_ACCESS.map(n => n.toLowerCase()));

/** Where a mod comes from, which decides whether buying beats farming. */
import ARCANE_DATA from '../data/arcanes.json';

export type ModSource =
  | 'baro' // Void Trader only: he has to bring it, and not every visit does
  | 'login' // login-milestone reward: no farm and no trade, only time
  | 'nightwave' // time-gated behind an intermission/season
  | 'syndicate' // bought with standing, cheap if you already rank the syndicate
  | 'drop' // enemy or mission drop
  | 'bounty' // open-world / Zariman / Deimos bounty rotation
  | 'arbitration' // Arbitration vitus essence store
  | 'shop' // in-game credit or standing shop, trivially obtained
  | 'quest'; // one-off from a quest or boss

export interface EssentialMod {
  name: string;
  /** Which builds want it. */
  slots: ('warframe' | 'rifle' | 'shotgun' | 'pistol' | 'melee' | 'companion' | 'archgun')[];
  /** 5 = nearly every build, 3 = common, 1 = niche but strong. */
  importance: 1 | 2 | 3 | 4 | 5;
  source: ModSource;
  /** 5 = brutal RNG or long grind, 1 = handed to you. */
  farmPain: 1 | 2 | 3 | 4 | 5;
  why: string;
  /** A mod that supersedes this one, so owning the better one clears the gap. */
  supersededBy?: string;
}

/**
 * The mods that decide whether a build works. Deliberately not exhaustive:
 * these are the ones whose absence is a hole, which is what "what am I missing"
 * means in practice.
 */
export const ESSENTIAL_MODS: EssentialMod[] = [
  // --- Warframe core ---
  { name: 'Vitality', slots: ['warframe'], importance: 5, source: 'drop', farmPain: 1, why: 'Baseline health; every frame that is not pure shield-gating runs it.', supersededBy: 'Umbral Vitality' },
  { name: 'Umbral Vitality', slots: ['warframe'], importance: 4, source: 'quest', farmPain: 2, why: 'Umbral set bonus turns health, armour and ability strength into one package.' },
  { name: 'Umbral Intensify', slots: ['warframe'], importance: 4, source: 'quest', farmPain: 2, why: 'Strength plus the Umbral bonus; the backbone of most damage-ability builds.' },
  { name: 'Umbral Fiber', slots: ['warframe'], importance: 3, source: 'quest', farmPain: 2, why: 'Completes the Umbral set for armour-scaling frames.' },
  { name: 'Adaptation', slots: ['warframe'], importance: 5, source: 'drop', farmPain: 3, why: 'Stacking 90% damage resistance; the single biggest survivability mod in Steel Path.' },
  { name: 'Rolling Guard', slots: ['warframe'], importance: 5, source: 'arbitration', farmPain: 3, why: 'Clears status and gives invulnerability on roll — the universal panic button.' },
  { name: 'Primed Flow', slots: ['warframe'], importance: 4, source: 'baro', farmPain: 5, why: 'Energy pool for every caster; Baro-only so plat is the only route.' },
  { name: 'Primed Continuity', slots: ['warframe'], importance: 4, source: 'baro', farmPain: 5, why: 'Duration for buff and crowd-control frames; Baro-only.' },
  { name: 'Primed Sure Footed', slots: ['warframe'], importance: 3, source: 'login', farmPain: 5, why: 'Full knockdown immunity. A login-milestone reward, so neither farming nor plat gets it — only days played.' },
  { name: 'Stretch', slots: ['warframe'], importance: 4, source: 'drop', farmPain: 1, why: 'Ability range; most crowd-control builds are range-first.' },
  { name: 'Augur Reach', slots: ['warframe'], importance: 3, source: 'syndicate', farmPain: 2, why: 'Range plus the Augur set bonus that refills shields when you cast.' },
  { name: 'Augur Secrets', slots: ['warframe'], importance: 3, source: 'syndicate', farmPain: 2, why: 'Strength plus Augur shield refund; the shield-gate enabler.' },
  { name: 'Augur Message', slots: ['warframe'], importance: 2, source: 'syndicate', farmPain: 2, why: 'Duration leg of the Augur set.' },
  { name: 'Brief Respite', slots: ['warframe'], importance: 3, source: 'syndicate', farmPain: 2, why: 'Refills the whole shield bar on cast — the cleanest shield-gating aura.' },
  { name: 'Catalyzing Shields', slots: ['warframe'], importance: 3, source: 'baro', farmPain: 5, why: 'Shrinks the shield pool so gating re-arms instantly. Baro-only.' },
  { name: 'Transient Fortitude', slots: ['warframe'], importance: 4, source: 'drop', farmPain: 3, why: 'Biggest strength mod; the duration penalty is usually acceptable.' },
  { name: 'Blind Rage', slots: ['warframe'], importance: 3, source: 'drop', farmPain: 4, why: 'Corrupted strength mod for nuke frames.' },
  { name: 'Overextended', slots: ['warframe'], importance: 3, source: 'drop', farmPain: 4, why: 'Huge range for crowd control; pairs with strength mods.' },
  { name: 'Narrow Minded', slots: ['warframe'], importance: 3, source: 'drop', farmPain: 4, why: 'Duration for toggle and buff frames.' },
  { name: 'Fleeting Expertise', slots: ['warframe'], importance: 3, source: 'drop', farmPain: 4, why: 'Efficiency so spam builds are not energy-starved.' },
  { name: 'Streamline', slots: ['warframe'], importance: 3, source: 'drop', farmPain: 1, why: 'Efficiency without a duration penalty.' },
  { name: 'Natural Talent', slots: ['warframe'], importance: 3, source: 'drop', farmPain: 3, why: 'Cast speed; turns slow-animation frames into usable ones.' },
  { name: 'Constitution', slots: ['warframe'], importance: 3, source: 'drop', farmPain: 2, why: 'Duration plus faster knockdown recovery.' },
  { name: 'Equilibrium', slots: ['warframe'], importance: 3, source: 'drop', farmPain: 3, why: 'Turns health orbs into energy; the sustain engine for Nidus/Inaros-style builds.' },
  { name: 'Molt Augmented', slots: ['warframe'], importance: 3, source: 'bounty', farmPain: 3, why: 'Stacking ability strength; one of the strongest free-slot mods in the game.' },
  { name: 'Molt Efficiency', slots: ['warframe'], importance: 2, source: 'bounty', farmPain: 3, why: 'Stacking efficiency for the same slot cost.' },
  { name: 'Archon Vitality', slots: ['warframe'], importance: 3, source: 'quest', farmPain: 4, why: 'Umbral-style health with heat procs; Archon Hunt reward.' },
  { name: 'Archon Stretch', slots: ['warframe'], importance: 3, source: 'quest', farmPain: 4, why: 'Range with energy regen on electric procs.' },
  { name: 'Precision Intensify', slots: ['warframe'], importance: 2, source: 'drop', farmPain: 3, why: 'Massive strength for one ability — the Helminth-subsume staple.' },
  { name: 'Archon Continuity', slots: ['warframe'], importance: 3, source: 'quest', farmPain: 4, why: 'Spreads toxin, heat and cold procs from abilities to nearby enemies; feeds Condition Overload builds. Archon Hunt reward.' },

  // --- Aura slot ---
  // The aura is a whole slot with its own economy, and an empty one is a real
  // hole: most of these also add mod capacity rather than spending it.
  { name: 'Corrosive Projection', slots: ['warframe'], importance: 4, source: 'drop', farmPain: 3, why: 'Squad-wide armour reduction that stacks to a full strip with four copies; the classic Steel Path aura.' },
  { name: 'Power Donation', slots: ['warframe'], importance: 3, source: 'arbitration', farmPain: 2, why: 'Gives the rest of the squad ability strength; the support-frame aura of choice.' },
  { name: 'Growing Power', slots: ['warframe'], importance: 3, source: 'bounty', farmPain: 3, why: 'Ability strength after a status proc — the cheapest way to hit a strength breakpoint.' },
  { name: 'Steel Charge', slots: ['warframe'], importance: 2, source: 'shop', farmPain: 1, why: 'Largest capacity bonus of any aura, so melee builds run it even when the damage is irrelevant.' },
  { name: 'Elemental Focus', slots: ['warframe'], importance: 2, source: 'drop', farmPain: 3, why: 'Squad-wide +12% status chance, new in Tau; the only aura that helps a status build directly.' },

  // --- Primary ---
  { name: 'Serration', slots: ['rifle'], importance: 5, source: 'drop', farmPain: 1, why: 'Base rifle damage; nothing else fills the slot.' },
  { name: 'Split Chamber', slots: ['rifle'], importance: 4, source: 'drop', farmPain: 3, why: 'Multishot; doubles output on most rifles.', supersededBy: 'Galvanized Chamber' },
  { name: 'Galvanized Chamber', slots: ['rifle'], importance: 5, source: 'arbitration', farmPain: 2, why: 'Steel Path multishot that stacks on kill; strictly better than Split Chamber once stacked.' },
  { name: 'Galvanized Aptitude', slots: ['rifle'], importance: 5, source: 'arbitration', farmPain: 2, why: 'Status damage scaling; the core of every status rifle build.' },
  { name: 'Galvanized Scope', slots: ['rifle'], importance: 4, source: 'arbitration', farmPain: 2, why: 'Crit chance on headshot kills, for crit rifles.' },
  { name: 'Point Strike', slots: ['rifle'], importance: 4, source: 'drop', farmPain: 1, why: 'Rifle crit chance.' },
  { name: 'Vital Sense', slots: ['rifle'], importance: 4, source: 'drop', farmPain: 1, why: 'Rifle crit damage.' },
  { name: 'Hunter Munitions', slots: ['rifle'], importance: 5, source: 'drop', farmPain: 4, why: 'Converts crits into slash procs — how crit rifles kill armoured Steel Path enemies.' },
  { name: 'Primed Cryo Rounds', slots: ['rifle'], importance: 3, source: 'baro', farmPain: 5, why: 'Cold element at Baro values; feeds viral and corrosive blends.' },
  { name: 'Primed Shred', slots: ['rifle'], importance: 3, source: 'baro', farmPain: 5, why: 'Fire rate plus punch-through; Baro-only.' },
  { name: 'Vigilante Armaments', slots: ['rifle'], importance: 3, source: 'syndicate', farmPain: 2, why: 'Multishot plus the Vigilante set crit-tier bonus.' },
  { name: 'Bladed Rounds', slots: ['rifle'], importance: 3, source: 'arbitration', farmPain: 3, why: 'Crit damage on kill; conditional but huge.' },
  { name: 'Hammer Shot', slots: ['rifle'], importance: 3, source: 'drop', farmPain: 3, why: 'Crit damage plus status chance in one slot.' },
  { name: 'Primed Point Blank', slots: ['shotgun'], importance: 5, source: 'baro', farmPain: 5, why: 'Base shotgun damage at Baro values.' },
  { name: "Hell's Chamber", slots: ['shotgun'], importance: 4, source: 'drop', farmPain: 2, why: 'Shotgun multishot.', supersededBy: 'Galvanized Hell' },
  { name: 'Galvanized Hell', slots: ['shotgun'], importance: 5, source: 'arbitration', farmPain: 2, why: 'Stacking shotgun multishot; replaces Hell\'s Chamber.' },
  { name: 'Galvanized Savvy', slots: ['shotgun'], importance: 5, source: 'arbitration', farmPain: 2, why: 'Status damage scaling for shotguns.' },
  { name: 'Primed Ravage', slots: ['shotgun'], importance: 3, source: 'baro', farmPain: 5, why: 'Shotgun crit damage; Baro-only.' },
  { name: 'Vicious Spread', slots: ['shotgun'], importance: 3, source: 'drop', farmPain: 3, why: 'Damage for a spread penalty; fine on anything hitscan-ish.' },

  // --- Secondary ---
  { name: 'Hornet Strike', slots: ['pistol'], importance: 5, source: 'drop', farmPain: 1, why: 'Base secondary damage.', supersededBy: 'Kinbound Hornet Strike' },
  // Update 45 granted both Kinbound mods by inbox to anyone who has finished
  // Jade Shadows: Constellations, so they cost nothing and are strict upgrades:
  // same numbers as the mods they replace, plus x1.33 against Sentients and an
  // Umbral polarity (which is also why Umbra Forma now fits secondaries).
  { name: 'Kinbound Hornet Strike', slots: ['pistol'], importance: 5, source: 'quest', farmPain: 1, why: 'Hornet Strike\'s +220% damage plus a Sentient multiplier and an Umbral polarity; free from the Constellations inbox.' },
  { name: 'Kinbound Gunslinger', slots: ['pistol'], importance: 3, source: 'quest', farmPain: 1, why: 'Gunslinger\'s +132% fire rate with the same Sentient bonus and Umbral polarity; free from the same inbox.' },
  { name: 'Barrel Diffusion', slots: ['pistol'], importance: 4, source: 'drop', farmPain: 3, why: 'Secondary multishot.', supersededBy: 'Galvanized Diffusion' },
  { name: 'Galvanized Diffusion', slots: ['pistol'], importance: 5, source: 'arbitration', farmPain: 2, why: 'Stacking secondary multishot.' },
  { name: 'Galvanized Shot', slots: ['pistol'], importance: 5, source: 'arbitration', farmPain: 2, why: 'Status damage scaling for secondaries.' },
  { name: 'Galvanized Crosshairs', slots: ['pistol'], importance: 4, source: 'arbitration', farmPain: 2, why: 'Crit chance on headshot kills.' },
  { name: 'Lethal Torrent', slots: ['pistol'], importance: 4, source: 'drop', farmPain: 3, why: 'Multishot and fire rate in one slot.' },
  { name: 'Primed Target Cracker', slots: ['pistol'], importance: 3, source: 'baro', farmPain: 5, why: 'Secondary crit damage; Baro-only.' },
  { name: 'Primed Pistol Gambit', slots: ['pistol'], importance: 4, source: 'baro', farmPain: 5, why: 'Secondary crit chance; Baro-only.' },
  { name: 'Primed Heated Charge', slots: ['pistol'], importance: 3, source: 'baro', farmPain: 5, why: 'Heat element at Baro values.' },
  { name: 'Augur Pact', slots: ['pistol'], importance: 2, source: 'syndicate', farmPain: 2, why: 'Damage plus an Augur set leg for shield-gate builds.' },

  // --- Melee ---
  //
  // On the Tau Damage and IPS mods (Update 45), and why almost none are here:
  // the seven Sensate mods add Tau Damage, whose status gives +10% status
  // chance vulnerability per stack to 100% at ten, and pairing one with an IPS
  // mod makes Bind (Tau+Impact), Marrow (Tau+Puncture) or Rend (Tau+Slash).
  // Every IPS mod was buffed alongside it — +90% became +150%, Primed Heavy
  // Trauma +165% became +275%, and the +120% mods gained a second stat — and
  // riven IPS bonuses were multiplied by 1.5. That is a genuinely new modding
  // axis rather than a tweak. It is still deliberately not in this table: the
  // mods drop from Fornax Drowners only, nothing is yet a hole in a build the
  // way Condition Overload is, and a week of play is not enough to say which of
  // forty-odd buffed mods a build now wants. Revisit at the next review; if a
  // Bind or Marrow build becomes standard, Sensate Strike and the Primed
  // Impact/Puncture mods are the first rows to add.
  { name: 'Primed Pressure Point', slots: ['melee'], importance: 5, source: 'baro', farmPain: 5, why: 'Base melee damage; Baro-only and non-negotiable.' },
  { name: 'Sacrificial Pressure', slots: ['melee'], importance: 3, source: 'quest', farmPain: 2, why: 'Melee damage plus Sacrificial set bonus against Sentients.' },
  { name: 'Sacrificial Steel', slots: ['melee'], importance: 4, source: 'quest', farmPain: 2, why: 'Melee crit chance; the Sacrificial half of a crit melee build.' },
  { name: 'Condition Overload', slots: ['melee'], importance: 5, source: 'drop', farmPain: 4, why: 'Damage per status type on the target; the strongest melee scaling in the game.' },
  { name: 'Blood Rush', slots: ['melee'], importance: 5, source: 'drop', farmPain: 4, why: 'Crit chance scaling with combo; the other half of melee scaling.' },
  { name: 'Weeping Wounds', slots: ['melee'], importance: 4, source: 'drop', farmPain: 4, why: 'Status chance scaling with combo; feeds Condition Overload.' },
  { name: 'Primed Fury', slots: ['melee'], importance: 3, source: 'baro', farmPain: 5, why: 'Melee attack speed; Baro-only.' },
  { name: 'Berserker Fury', slots: ['melee'], importance: 3, source: 'drop', farmPain: 3, why: 'Attack speed that scales with combo.' },
  { name: 'Primed Reach', slots: ['melee'], importance: 4, source: 'baro', farmPain: 5, why: 'Melee range; the quality-of-life mod that changes how melee feels. Baro-only.' },
  { name: 'Organ Shatter', slots: ['melee'], importance: 3, source: 'drop', farmPain: 1, why: 'Melee crit damage.' },
  { name: 'True Steel', slots: ['melee'], importance: 3, source: 'drop', farmPain: 1, why: 'Melee crit chance.' },
  { name: 'Gladiator Might', slots: ['melee'], importance: 3, source: 'bounty', farmPain: 3, why: 'Crit damage plus the Gladiator set bonus that boosts melee crit with combo.' },
  { name: 'Gladiator Vice', slots: ['melee'], importance: 2, source: 'bounty', farmPain: 3, why: 'Attack speed leg of the Gladiator set.' },
  { name: 'Corrupt Charge', slots: ['melee'], importance: 2, source: 'drop', farmPain: 4, why: 'Starts heavy attacks at full charge; heavy-attack builds need it.' },

  // --- Companion ---
  { name: 'Primed Animal Instinct', slots: ['companion'], importance: 3, source: 'baro', farmPain: 5, why: 'Loot and enemy radar; the single most-used companion mod.' },
  { name: 'Fetch', slots: ['companion'], importance: 5, source: 'syndicate', farmPain: 2, why: 'Vacuum for beast companions — picking up loot should never be manual.' },
  { name: 'Vacuum', slots: ['companion'], importance: 5, source: 'shop', farmPain: 1, why: 'Vacuum for sentinels.' },
  { name: 'Medi-Pet Kit', slots: ['companion'], importance: 3, source: 'syndicate', farmPain: 2, why: 'Keeps a beast companion alive so its buffs stay up.' },
  { name: 'Pack Leader', slots: ['companion'], importance: 3, source: 'drop', farmPain: 2, why: 'Heals the companion off your melee hits.' },
  { name: 'Synth Deconstruct', slots: ['companion'], importance: 3, source: 'syndicate', farmPain: 2, why: 'Drops health orbs off companion kills — pairs with Equilibrium for infinite energy.' },
  { name: 'Synth Fiber', slots: ['companion'], importance: 2, source: 'syndicate', farmPain: 2, why: 'Other half of the Synth set; health orbs overcap your health.' }
];

// ---------------------------------------------------------------------------
// Arcanes
// ---------------------------------------------------------------------------

/** One arcane as electron/data/arcanes.json describes it, built from @wfcd/items. */
interface ArcaneFacts {
  name: string;
  uniqueName: string;
  slot: string;
  rarity?: string;
  maxRank: number;
  effect?: string;
  effectAtZero?: string;
  drops?: { location: string; chance: number }[];
}

/**
 * How much an arcane matters. This is the only hand-written part: what each one
 * does, how far it ranks and where it drops all come from the generated data,
 * so they cannot drift out of date the way a typed-out table does.
 *
 * 5 = the default pick for that slot, 3 = situational but strong. An arcane
 * missing from this map is one the advisor stays quiet about.
 */
const ARCANE_IMPORTANCE: Record<string, 1 | 2 | 3 | 4 | 5> = {
  'Primary Merciless': 5,
  'Primary Deadhead': 4,
  'Primary Frostbite': 4,
  'Primary Blight': 3,
  'Primary Dexterity': 3,
  'Secondary Merciless': 5,
  'Secondary Deadhead': 4,
  'Secondary Encumber': 4,
  'Secondary Dexterity': 3,
  'Secondary Outburst': 3,
  'Melee Influence': 5,
  'Melee Exposure': 4,
  'Melee Duplicate': 4,
  'Melee Crescendo': 4,
  'Arcane Energize': 5,
  'Arcane Guardian': 4,
  'Arcane Grace': 4,
  'Arcane Avenger': 3
};

export interface ArcaneMeta extends ArcaneFacts {
  slot: 'primary' | 'secondary' | 'melee' | 'warframe';
  importance: 1 | 2 | 3 | 4 | 5;
  /** Where it drops most often, as the drop table words it. */
  bestSource?: string;
}

/**
 * Arcanes worth a slot: the curated shortlist, filled in from the generated
 * data. An arcane at rank 0 is not a small loss — most of them multiply several
 * times over between rank 0 and rank 5 — which is why an unranked one is worth
 * surfacing at all.
 */
export const ARCANE_META: ArcaneMeta[] = (ARCANE_DATA as ArcaneFacts[])
  .filter(a => a.name in ARCANE_IMPORTANCE)
  .map(a => ({
    ...a,
    slot: a.slot as ArcaneMeta['slot'],
    importance: ARCANE_IMPORTANCE[a.name],
    bestSource: a.drops?.[0]?.location
  }));

export const ARCANE_BY_NAME = new Map(ARCANE_META.map(a => [a.name.toLowerCase(), a]));

/** Names in the curated map that the data no longer has, so a rename is loud. */
export const ARCANES_NOT_IN_DATA = Object.keys(ARCANE_IMPORTANCE).filter(
  name => !ARCANE_META.some(a => a.name === name)
);

// ---------------------------------------------------------------------------
// Operator amps and focus schools
// ---------------------------------------------------------------------------

export interface AmpMeta {
  /** Prism-scaffold-brace, the way players write it. */
  digits: string;
  tier: 1 | 2 | 3 | 4 | 5;
  role: string;
  why: string;
}

/**
 * Amps worth building, in the digit notation.
 *
 * The scaffold and brace carry most of an amp: the 7 scaffold is what nearly
 * every modern build uses, and the 7 brace has the fastest energy return. Both
 * come from the Holdfasts on the Zariman, which is why a player with only
 * Cetus parts is capped well below what their operator could do.
 */
export const AMP_META: AmpMeta[] = [
  { digits: '177', tier: 5, role: 'Eidolons and single targets', why: 'Raplak Prism is a precise single-target beam on the 7 scaffold and brace; the amp the Eidolon guides name.' },
  { digits: '777', tier: 5, role: 'General purpose', why: 'Rahn Prism on the same 7 scaffold and brace; the all-round pick for Steel Path and Zariman content.' }
];

export interface FocusSchoolMeta {
  name: string;
  role: string;
  /** 5 = almost everyone wants it open, 3 = strong for specific content. */
  importance: 1 | 2 | 3 | 4 | 5;
  why: string;
}

/** The five schools, and what each is actually for. */
export const FOCUS_META: FocusSchoolMeta[] = [
  { name: 'Zenurik', role: 'Energy economy', importance: 5, why: 'Energy on demand for every caster frame; the default school most builds assume.' },
  { name: 'Unairu', role: 'Armour and shield strip', importance: 5, why: 'Caustic Strike strips armour outright, which is what makes Steel Path and Eidolon shields tractable without a specific frame.' },
  { name: 'Madurai', role: 'Operator and amp damage', importance: 4, why: 'Void damage multipliers; the school Eidolon hunting is built on, and the one that makes an amp hit hard.' },
  { name: 'Naramon', role: 'Melee combo and stealth', importance: 3, why: 'Holds melee combo between fights and adds stealth utility; strong on heavy-attack builds.' },
  { name: 'Vazarin', role: 'Healing and defence', importance: 3, why: 'Instant revives and damage immunity on dash; the survivability school for defence and rescue content.' }
];

export const FOCUS_BY_NAME = new Map(FOCUS_META.map(f => [f.name.toLowerCase(), f]));

export type Island =
  | 'steel-path'
  | '1999'
  | 'zariman'
  | 'duviri'
  | 'netracells'
  | 'icebind'
  | 'archon-hunt'
  | 'circuit'
  | 'eidolon'
  | 'railjack'
  | 'survival-endurance'
  | 'index-profit'
  // Update 45: the two playable Tau regions. Separate islands rather than one
  // "Tau", because they ask for different things — Fornax is a Sentient city
  // with its own syndicate and arcanes, Perita is where the Prime Legends
  // relics drop. Natahgasa is a vendor you unlock at Fornax Alliance rank 5,
  // not a region, so it is not an island.
  | 'fornax'
  | 'perita';

export const ISLAND_LABELS: Record<Island, string> = {
  'steel-path': 'Steel Path',
  '1999': 'Höllvania / 1999',
  zariman: 'Zariman',
  duviri: 'Duviri',
  netracells: 'Netracells & Deep Archimedea',
  icebind: 'The Icebind (Yuvan Peak)',
  'archon-hunt': 'Archon Hunts',
  circuit: 'The Circuit',
  eidolon: 'Eidolon hunts',
  railjack: 'Railjack',
  'survival-endurance': 'Endurance survival / defence',
  'index-profit': 'Index & credit farming',
  fornax: 'Tau: Fornax',
  perita: 'Tau: Perita'
};

export interface FrameMeta {
  name: string;
  /** Base frame name; the Prime shares the role. */
  role: string;
  /** 5 = defines the content, 3 = strong pick, 1 = works. */
  tier: 1 | 2 | 3 | 4 | 5;
  islands: Island[];
  why: string;
}

/** Frames worth owning, and the content each one answers. */
export const FRAME_META: FrameMeta[] = [
  { name: 'Revenant', role: 'Immortal objective holder', tier: 5, islands: ['steel-path', 'netracells', 'survival-endurance', '1999'], why: 'Mesmer Skin is near-unkillable with no build investment; the default answer for any mission you must not die in.' },
  { name: 'Wisp', role: 'Buffer / support', tier: 5, islands: ['steel-path', 'eidolon', 'netracells', 'archon-hunt'], why: 'Motes buff the whole squad and Breach Surge nukes; wanted in every group.' },
  { name: 'Dante', role: 'Overguard support + nuke', tier: 5, islands: ['steel-path', 'netracells', '1999', 'survival-endurance'], why: 'Squad-wide Overguard plus a scaling nuke; the strongest all-round frame of the current meta.' },
  { name: 'Styanax', role: 'Overguard + energy support', tier: 4, islands: ['steel-path', 'survival-endurance'], why: 'Overguard and squad energy on a free frame; huge value for the effort.' },
  { name: 'Octavia', role: 'Invisible nuke', tier: 5, islands: ['survival-endurance', 'steel-path', 'netracells'], why: 'Permanent invisibility and damage that scales with enemy level; the endurance-run frame.' },
  { name: 'Nekros', role: 'Loot multiplier', tier: 5, islands: ['steel-path', 'survival-endurance'], why: 'Desecrate doubles drops; the frame you bring to any farm.' },
  { name: 'Khora', role: 'Loot + crowd control', tier: 5, islands: ['steel-path', 'survival-endurance', 'netracells'], why: 'Strangledome holds a whole room and Pilfering Strangledome multiplies loot.' },
  { name: 'Mesa', role: 'Room-clear DPS', tier: 4, islands: ['steel-path', 'index-profit'], why: 'Peacemaker deletes everything in line of sight; the Index standard.' },
  { name: 'Saryn', role: 'Map-wide damage', tier: 4, islands: ['steel-path', 'survival-endurance'], why: 'Spores spread damage across the whole tileset; best-in-class for open defence and survival.' },
  { name: 'Nova', role: 'Slow + damage amp', tier: 4, islands: ['steel-path', 'survival-endurance', 'eidolon'], why: 'Molecular Prime slows everything and doubles incoming damage.' },
  { name: 'Limbo', role: 'Objective lockdown', tier: 3, islands: ['steel-path', 'netracells'], why: 'Rift makes defence and excavation objectives untouchable.' },
  { name: 'Protea', role: 'Self-sufficient DPS + rewind', tier: 4, islands: ['steel-path', 'duviri', 'netracells', '1999'], why: 'Temporal Anchor is a free undo button; Granum Void and solo content become forgiving.' },
  { name: 'Kullervo', role: 'Melee DPS', tier: 5, islands: ['duviri', 'steel-path', 'circuit', '1999'], why: 'Overguard plus enormous melee crit; the Duviri and melee-build answer.' },
  { name: 'Qorvex', role: 'Armour strip', tier: 3, islands: ['steel-path', 'netracells'], why: 'Reliable radiation armour strip without needing a specific subsume.' },
  { name: 'Grendel', role: 'Viral support / Helminth source', tier: 3, islands: ['steel-path', 'archon-hunt'], why: 'The Helminth source for Nourish, the most-subsumed ability in the game.' },
  { name: 'Voruna', role: 'Single-target melee killer', tier: 4, islands: ['archon-hunt', 'steel-path', 'eidolon'], why: 'Huge single-target burst; built for Archons and bosses.' },
  { name: 'Gauss', role: 'Speed + heat nuke', tier: 4, islands: ['steel-path', 'circuit', 'survival-endurance'], why: 'Battery keeps him immune to status while Thermal Sunder clears rooms.' },
  { name: 'Gyre', role: 'Electric crit nuke', tier: 4, islands: ['steel-path', 'netracells'], why: 'Scales with crit rather than strength, so she keeps killing at high levels.' },
  { name: 'Citrine', role: 'Healer / crit support', tier: 3, islands: ['steel-path', 'netracells', 'survival-endurance'], why: 'Passive squad healing and crit buffs; very forgiving in long missions.' },
  { name: 'Xaku', role: 'Full armour strip', tier: 4, islands: ['steel-path', 'netracells', 'archon-hunt'], why: 'The Lost strips armour squad-wide and gives heavy evasion.' },
  { name: 'Hildryn', role: 'Shield tank', tier: 3, islands: ['eidolon', 'steel-path'], why: 'Runs on shields rather than energy; immune to the usual energy-drain problems.' },
  { name: 'Harrow', role: 'Crit + energy support', tier: 4, islands: ['eidolon', 'steel-path', 'archon-hunt'], why: 'Covenant turns damage taken into squad crit chance; an Eidolon staple.' },
  { name: 'Trinity', role: 'Healer / energy battery', tier: 3, islands: ['eidolon', 'index-profit'], why: 'Blessing and Energy Vampire keep a squad running indefinitely.' },
  { name: 'Volt', role: 'Speed + shield', tier: 4, islands: ['eidolon', 'steel-path', 'circuit'], why: 'Speed for mobility, Electric Shield for Eidolon damage amplification.' },
  { name: 'Rhino', role: 'Beginner tank + buff', tier: 3, islands: ['steel-path', 'circuit'], why: 'Iron Skin and Roar; the simplest way to survive early Steel Path.' },
  { name: 'Inaros', role: 'Health tank', tier: 2, islands: ['steel-path'], why: 'Enormous health pool, but outclassed by Overguard frames.' },
  { name: 'Nidus', role: 'Scaling tank + DPS', tier: 4, islands: ['steel-path', 'survival-endurance', 'netracells'], why: 'Stacks make him tankier and stronger the longer the run goes.' },
  { name: 'Baruuk', role: 'Damage immunity + DPS', tier: 4, islands: ['steel-path', 'netracells', '1999'], why: 'Desert Wind ignores armour and Serene Storm gives near-total damage reduction.' },
  { name: 'Yareli', role: 'Mobile crit secondary', tier: 3, islands: ['steel-path', '1999'], why: 'Merulina is damage reduction on a vehicle; strong with Steel Path secondaries.' },
  { name: 'Jade', role: 'Support nuke', tier: 3, islands: ['steel-path', '1999'], why: 'Energy and damage buffs with vertical mobility.' },
  { name: 'Cyte-09', role: 'Sniper assassin', tier: 4, islands: ['1999', 'steel-path', 'archon-hunt'], why: 'Built around sniper headshots; one of the strongest single-target options in Höllvania.' },
  { name: 'Temple', role: 'Buff / performance support', tier: 3, islands: ['1999', 'steel-path'], why: '1999-era support frame with squad-wide damage buffs.' },
  { name: 'Oraxia', role: 'Area control', tier: 3, islands: ['1999', 'steel-path'], why: 'Newer frame built around sustained area damage in Höllvania content.' },
  { name: 'Lavos', role: 'Status blender, no energy', tier: 4, islands: ['steel-path', 'netracells', 'duviri'], why: 'Cooldowns instead of energy, so energy drain and nullifiers barely matter.' },
  { name: 'Hydroid', role: 'Loot + corrosive', tier: 3, islands: ['steel-path', 'survival-endurance'], why: 'Reworked kit strips armour and multiplies loot. Update 44 swapped his shields and armour, so he now tanks through armour and scales with Umbral/Arcane Guardian instead of shield gating.' },
  { name: 'Zephyr', role: 'Air control', tier: 2, islands: ['steel-path'], why: 'Turbulence blocks ranged fire; a cheap answer to Grineer gunfire.' },
  { name: 'Ivara', role: 'Stealth specialist', tier: 3, islands: ['steel-path', 'zariman'], why: 'Prowl invisibility and loot-stealing; the spy and Zariman caches frame.' },
  { name: 'Loki', role: 'Spy / stealth', tier: 2, islands: ['steel-path'], why: 'Cheapest reliable invisibility for spy vaults.' },
  { name: 'Titania', role: 'Archwing-speed clear', tier: 4, islands: ['steel-path', 'circuit', 'duviri'], why: 'Razorwing makes her tiny, fast and hard to hit; excellent for open maps and Duviri.' },
  { name: 'Mirage', role: 'Damage multiplier', tier: 3, islands: ['steel-path', 'eidolon'], why: 'Hall of Mirrors multiplies weapon damage; Eclipse is the most-subsumed damage buff.' },
  { name: 'Garuda', role: 'Self-sustaining melee DPS', tier: 3, islands: ['steel-path', 'duviri'], why: 'Blood Altar heals and Seeking Talons strips; strong solo.' },
  { name: 'Caliban', role: 'Armour strip + Overguard', tier: 3, islands: ['steel-path', 'netracells'], why: 'Reworked into a reliable armour-strip and Overguard frame.' },
  { name: 'Sevagoth', role: 'Shadow DPS', tier: 3, islands: ['steel-path', 'railjack'], why: 'Shadow form is a second health bar with heavy damage.' },

  // --- Added in the 2026-11 review: frames released since the last pass ---
  { name: 'Narin', role: 'Cold armour + shield strip', tier: 4, islands: ['icebind', 'steel-path', 'netracells', 'archon-hunt'], why: 'Nurinarim strips armour and shields outright and detonates frozen enemies; the newest frame and built for the Icebind.' },
  { name: 'Sirius & Orion', role: 'Support and DPS in one slot', tier: 4, islands: ['steel-path', 'netracells', 'survival-endurance'], why: 'Two frames sharing a slot: Sirius heals and buffs, Orion strips armour and shields. Covers two squad jobs without a loadout swap.' },
  { name: 'Follie', role: 'Crowd control + strip', tier: 3, islands: ['steel-path', '1999', 'duviri'], why: 'Plein Air floats enemies off the ground stripping armour and shields, then drops them for fall damage; ink slows everything she touches.' },
  { name: 'Nokko', role: 'Strength + energy support', tier: 4, islands: ['steel-path', 'survival-endurance', 'netracells'], why: 'Brightbonnet pulses squad ability strength and energy while his mushrooms sleep and spread viral; a set-and-forget support.' },
  { name: 'Uriel', role: 'Heat DPS with minions', tier: 4, islands: ['steel-path', 'archon-hunt', 'netracells'], why: 'Brimstone is a sustained heat domain and Demonium applies damage vulnerability; needs The Old Peace finished.' },

  // --- Added in the 2026-11 review: long-standing frames the table had missed ---
  { name: 'Wukong', role: 'Self-sufficient tank + twin', tier: 4, islands: ['steel-path', 'survival-endurance', 'circuit'], why: 'Defy is periodic invulnerability with an armour buff, and the Celestial Twin fights for you; the forgiving solo pick.' },
  { name: 'Gara', role: 'Damage reduction + lockdown', tier: 4, islands: ['steel-path', 'netracells', 'survival-endurance'], why: 'Splinter Storm is huge scaling damage reduction for the squad and Mass Vitrify walls off an objective.' },
  { name: 'Nezha', role: 'Tank + ally support', tier: 3, islands: ['steel-path', 'circuit'], why: 'Warding Halo soaks damage like Iron Skin while Spears of the Dead and Blazing Chakram keep it topped up.' },
  { name: 'Banshee', role: 'Armour strip + damage amp', tier: 3, islands: ['steel-path', 'netracells', 'eidolon'], why: 'Reworked in Update 44: Sonic Boom now strips up to 100% armour one-handed, and Sonar still multiplies weapon damage on marked spots.' },
  { name: 'Frost', role: 'Objective tank', tier: 3, islands: ['icebind', 'steel-path'], why: 'Snow Globe is the simplest objective shield in the game, and the new Cold Front augment carries it with you.' },

  // --- Added in the 2026-12 review: Update 45 "Warframe: Tau" ---
  { name: 'Brysko', role: 'Exalted revolver DPS with a hound', tier: 4, islands: ['fornax', 'perita', 'steel-path'], why: 'Exalted revolver that spawns damaging cores on kills, a self-revive passive through his hound Laika, and Takedown, which gathers a room and shares damage between everything in it — buffed in 45.0.3 so that sharing is no longer mitigated twice by armour. Tier is a first read on a frame a week old; the kit is complete rather than conditional, which is what the 4 reflects. His blueprint comes from the Tau quest, so there is nothing to buy.' }
];

export interface WeaponMeta {
  name: string;
  category: 'Primary' | 'Secondary' | 'Melee';
  /** 5 = top of the meta, 3 = solidly good, 1 = fine. */
  tier: 1 | 2 | 3 | 4 | 5;
  /** How you get it: 'market' means a tradeable prime/riven-friendly set. */
  acquire: 'market' | 'farm' | 'shop' | 'incarnon' | 'event';
  why: string;
  /** Needs an Incarnon Genesis adapter from the Circuit/Duviri to reach its tier. */
  incarnon?: boolean;
}

/**
 * Weapons worth owning. Mastery fodder is deliberately out of scope.
 *
 * Update 44.1 removed Riven Dispositions: every weapon's riven now rolls on the
 * single old-1.2 multiplier. A weapon is therefore no longer a bad riven host
 * for being popular, and tiers here are about the weapon alone.
 */
export const WEAPON_META: WeaponMeta[] = [
  // Primary
  { name: 'Torid', category: 'Primary', tier: 5, acquire: 'incarnon', incarnon: true, why: 'Incarnon Torid is the benchmark primary: viral status plus enormous sustained damage.' },
  { name: 'Phenmor', category: 'Primary', tier: 5, acquire: 'farm', why: 'Incarnon rifle from the New War; still one of the best all-round primaries.' },
  { name: 'Felarx', category: 'Primary', tier: 4, acquire: 'farm', why: 'Incarnon shotgun with huge burst; excellent in Steel Path.' },
  { name: 'Laetum', category: 'Secondary', tier: 5, acquire: 'farm', why: 'Incarnon secondary that out-damages most primaries.' },
  { name: 'Kuva Zarr', category: 'Primary', tier: 5, acquire: 'farm', why: 'Barrage mode clears entire rooms; the crowd-clear king.' },
  { name: 'Kuva Bramma', category: 'Primary', tier: 4, acquire: 'farm', why: 'Still the strongest bow for area damage after its nerfs.' },
  { name: 'Kuva Nukor', category: 'Secondary', tier: 5, acquire: 'farm', why: 'Status chance so high it primes anything instantly; the universal support secondary.' },
  { name: 'Tenet Arca Plasmor', category: 'Primary', tier: 4, acquire: 'farm', why: 'Wide projectile that staggers and kills through crowds.' },
  { name: 'Tenet Envoy', category: 'Primary', tier: 4, acquire: 'farm', why: 'Guided rockets with very high single-target damage.' },
  { name: 'Bubonico', category: 'Primary', tier: 4, acquire: 'market', why: 'Arm-cannon with a strong alt-fire; one of the best non-Incarnon primaries.' },
  { name: 'Phantasma Prime', category: 'Primary', tier: 4, acquire: 'market', why: 'Beam shotgun with very high status; easy to build and trade for.' },
  { name: 'Rubico Prime', category: 'Primary', tier: 4, acquire: 'market', why: 'The Eidolon sniper; essential if you hunt Teralysts.' },
  { name: 'Soma Prime', category: 'Primary', tier: 3, acquire: 'market', incarnon: true, why: 'Cheap prime set and a good Incarnon path.' },
  { name: 'Latron Prime', category: 'Primary', tier: 4, acquire: 'market', incarnon: true, why: 'Incarnon Latron is a precision powerhouse; the prime set is cheap.' },
  { name: 'Braton Prime', category: 'Primary', tier: 3, acquire: 'market', incarnon: true, why: 'Very cheap set with a strong Incarnon form.' },
  { name: 'Burston Prime', category: 'Primary', tier: 4, acquire: 'market', incarnon: true, why: 'One of the best Incarnon rifles and a cheap set to buy.' },
  { name: 'Boar Prime', category: 'Primary', tier: 4, acquire: 'market', incarnon: true, why: 'Incarnon shotgun that trivialises Steel Path crowds.' },
  { name: 'Strun Prime', category: 'Primary', tier: 4, acquire: 'market', incarnon: true, why: 'Incarnon Strun is a top-tier shotgun.' },
  { name: 'Acceltra Prime', category: 'Primary', tier: 4, acquire: 'market', why: 'Self-safe rockets with high fire rate; strong and easy to use.' },
  { name: 'Ocucor', category: 'Secondary', tier: 3, acquire: 'shop', why: 'Cheap beam secondary with excellent status; a great early status primer.' },
  // Sporelacer and Catchmoon are kitgun chambers, so they are not in
  // catalog.json (the build script keeps whole weapons). The names are right;
  // they simply will not join inventory ownership or a market price.
  { name: 'Sporelacer', category: 'Secondary', tier: 4, acquire: 'farm', why: 'Kitgun chamber with enormous damage; needs Fortuna standing rather than plat.' },
  { name: 'Catchmoon', category: 'Secondary', tier: 3, acquire: 'farm', why: 'Short-range kitgun that deletes anything in front of it.' },
  { name: 'Epitaph', category: 'Secondary', tier: 4, acquire: 'farm', why: 'Charged shots prime cold and slash; excellent utility sidearm.' },
  { name: 'Lex Prime', category: 'Secondary', tier: 4, acquire: 'market', incarnon: true, why: 'Incarnon Lex is a top single-target secondary and the set is cheap.' },
  // Corrected in the 2026-12 review: there is no "Angstrum Prime". The primed
  // variant is Prisma Angstrum, so the old row could never join inventory or a
  // market price — the one thing `name` exists to do.
  { name: 'Prisma Angstrum', category: 'Secondary', tier: 3, acquire: 'market', why: 'Pocket rocket launcher; good burst for the price. A Baro item, so plat is the route.' },
  { name: 'Knell Prime', category: 'Secondary', tier: 3, acquire: 'market', why: 'Headshot-reward pistol with huge crit.' },
  { name: 'Secura Dual Cestra', category: 'Secondary', tier: 2, acquire: 'shop', why: 'Syndicate secondary, mostly for the radial proc.' },

  // Melee
  { name: 'Praedos', category: 'Melee', tier: 5, acquire: 'farm', why: 'Incarnon tonfas with built-in parkour speed; the best general-purpose melee.' },
  { name: 'Innodem', category: 'Melee', tier: 4, acquire: 'farm', why: 'Incarnon dagger with huge crit and a free Energize-style buff.' },
  { name: 'Dual Ichor', category: 'Melee', tier: 5, acquire: 'incarnon', incarnon: true, why: 'Incarnon Dual Ichor is one of the strongest melee weapons in the game.' },
  { name: 'Ceramic Dagger', category: 'Melee', tier: 4, acquire: 'incarnon', incarnon: true, why: 'Cheap weapon, outstanding Incarnon form with combo-duration utility.' },
  { name: 'Nikana Prime', category: 'Melee', tier: 5, acquire: 'market', incarnon: true, why: 'Incarnon Nikana Prime is a top melee pick and the set is widely traded.' },
  { name: 'Glaive Prime', category: 'Melee', tier: 5, acquire: 'market', why: 'Heavy-attack throw builds delete bosses; still a must-own.' },
  { name: 'Kronen Prime', category: 'Melee', tier: 5, acquire: 'market', why: 'Fast tonfas with excellent crit and range; the most consistently recommended melee of the current meta and cheap to buy.' },
  { name: 'Gram Prime', category: 'Melee', tier: 4, acquire: 'market', why: 'Heavy-attack slam build; enormous raw damage.' },
  { name: 'Orthos Prime', category: 'Melee', tier: 3, acquire: 'market', incarnon: true, why: 'Cheap set with an Incarnon upgrade and huge reach.' },
  { name: 'Dakra Prime', category: 'Melee', tier: 3, acquire: 'market', incarnon: true, why: 'Cheap prime with a strong Incarnon form.' },
  { name: 'Reaper Prime', category: 'Melee', tier: 3, acquire: 'market', incarnon: true, why: 'Cheap set, Incarnon scythe that hits very hard.' },
  { name: 'Tenet Exec', category: 'Melee', tier: 4, acquire: 'farm', why: 'Heavy-attack machete with a built-in dash; strong and mobile.' },
  { name: 'Kuva Shildeg', category: 'Melee', tier: 3, acquire: 'farm', why: 'Hammer with a strong heavy attack and slam.' },
  { name: 'Paracesis', category: 'Melee', tier: 3, acquire: 'farm', why: 'Ranks to 40 for extra mastery and shreds Sentients.' },
  { name: 'Xoris', category: 'Melee', tier: 3, acquire: 'farm', why: 'Infinite combo on throw; the Granum Void and spin-build tool.' },

  // --- Added in the 2026-11 review ---
  // Free and cheap picks the table had missed.
  { name: 'Nataruk', category: 'Primary', tier: 4, acquire: 'farm', why: 'Free from The New War and needs no mods to clear Steel Path; the best primary to lean on before Incarnon adapters exist.' },
  { name: 'Dual Toxocyst', category: 'Secondary', tier: 4, acquire: 'incarnon', incarnon: true, why: 'Incarnon Dual Toxocyst is the strongest full-auto secondary; the base weapon is a cheap clan-dojo build.' },
  // Incarnon Genesis adapters added in Update 43 (Circuit rotation).
  { name: 'Vectis Prime', category: 'Primary', tier: 4, acquire: 'market', incarnon: true, why: 'Incarnon "Lone Enforcer" was buffed again in Update 43; a sniper that doubles as an Eidolon option, and the set is cheap.' },
  { name: 'Destreza Prime', category: 'Melee', tier: 4, acquire: 'market', incarnon: true, why: 'Update 43 gave Destreza an Incarnon form; fast crit rapier and one of the cheaper prime sets.' },
  { name: 'Ballistica Prime', category: 'Secondary', tier: 3, acquire: 'market', incarnon: true, why: 'Incarnon crossbow with strong headshot scaling; the set trades low.' },
  { name: 'Obex', category: 'Melee', tier: 3, acquire: 'shop', incarnon: true, why: 'Free sparring weapon with an Incarnon form from Update 43; nothing to buy.' },
  // Update 43 and 44 Prime Access weapons.
  { name: 'Afentis Prime', category: 'Primary', tier: 3, acquire: 'market', why: 'Styanax Prime Access speargun; solid but not a reason to spend ahead of the Incarnon picks.' },
  { name: 'Athodai Prime', category: 'Secondary', tier: 3, acquire: 'market', why: 'Overdrive triggers on weakpoint kills since 43.5; a comfortable crit sidearm.' },
  { name: 'Steflos Prime', category: 'Primary', tier: 4, acquire: 'market', why: "Citrine Prime's signature shotgun with longer reach than the base Steflos; currently in Prime Access, so the set is cheap." },
  { name: 'Corufell Prime', category: 'Melee', tier: 3, acquire: 'market', why: 'Faster transformation for quicker heavy attacks, but players rate it close to the base Corufell — buy for mastery, not power.' },
  // Narin's signature weapons (Update 44).
  { name: 'Nunchasa', category: 'Melee', tier: 3, acquire: 'farm', why: "Narin's signature melee; cold damage that feeds her vulnerability window, built rather than bought." },
  { name: 'Aksondol', category: 'Secondary', tier: 3, acquire: 'farm', why: "Narin's pistols; cold status priming for her vulnerability window." },

  // --- Added in the 2026-12 review: Update 45 "Warframe: Tau" ---
  // Tiers on these five are a first read a week after release, not a settled
  // meta. None of them displaces an Incarnon pick on what is known so far, so
  // none is rated above 4, and the reasoning is in each row rather than the
  // number alone.
  { name: 'Vondar', category: 'Primary', tier: 3, acquire: 'farm', why: "Brysko's Sentient shotgun: primary fire builds charges, then alt-fire releases guided projectiles that pierce one target repeatedly — a single-target burst on a shotgun chassis. Built, not bought." },
  { name: 'Rain & Shine', category: 'Melee', tier: 3, acquire: 'farm', why: "Brysko's fists: +150% finisher damage and a 20% chance for neutral combos to open enemies to finishers when three or more are near. Strong on a finisher build, ordinary otherwise." },
  { name: 'Dabormu', category: 'Melee', tier: 3, acquire: 'farm', why: 'Tonfas whose slide attacks throw orbs that knock down and apply heavy Tau status; the easiest way to put Tau status on a crowd without the Sensate mods.' },
  { name: 'Rauta Prime', category: 'Primary', tier: 4, acquire: 'market', why: "Kullervo Prime Access shotgun: much higher status chance and magazine than the base Rauta, and every pellet that hits builds melee combo — +7s combo duration in Kullervo's hands. A melee build's primer; currently in Prime Access, so the set is cheap." },
  { name: 'Vitrica Prime', category: 'Melee', tier: 4, acquire: 'market', why: 'Heavy blade with an innate 10s combo duration, an aim-glide attack that glasses enemies for 7s and a slam that shatters them. In Prime Access, so cheap, and the combo duration alone saves a mod slot on a heavy-attack build.' }
];

export const MOD_BY_NAME = new Map(ESSENTIAL_MODS.map(m => [m.name.toLowerCase(), m]));
export const FRAME_BY_NAME = new Map(FRAME_META.map(f => [f.name.toLowerCase(), f]));
export const WEAPON_BY_NAME = new Map(WEAPON_META.map(w => [w.name.toLowerCase(), w]));

/** Sources where plat is the only route, or so time-gated that it effectively is. */
export const BUY_ONLY_SOURCES: ModSource[] = ['baro'];
/** Sources where farming is a real grind, so a low plat price is usually the better trade. */
export const PAINFUL_SOURCES: ModSource[] = ['baro', 'arbitration', 'bounty', 'drop'];

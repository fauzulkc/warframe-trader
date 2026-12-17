// Shared types across Electron Main, Preload, and React UI

export interface InventoryItem {
  id: string;
  name: string;
  slug: string;
  category: string;
  quantity: number;
  rank?: number;
  isMastered: boolean;
  requiredMR: number;
  ducatValue?: number;
  platPrice?: number;
  isVaulted?: boolean;
  isTradeable?: boolean;
  rarity?: string;
  shortId?: string;
  sourceScreenshot?: string;
  updatedAt?: string;
  /** When the screenshot that last set this row was taken; older scans don't overwrite it. */
  seenAt?: string;
}

/** What one screenshot changed in the vault. */
/** A screenshot already read, found again by the hash of its pixels. */
export interface ProcessedScreen {
  hash: string;
  /** When it was first read. */
  at: string;
  /** When the screenshot was taken (what its merge was dated). */
  seenAt: string;
  sourceFile: string;
  /** The sync it made; undoing that sync forgets the screenshot. */
  ledgerId?: string;
  result: { items: InventoryItem[]; notes: string; layoutType?: string; riven?: RivenEvaluation };
}

export interface MergeSummary {
  added: string[];
  updated: string[];
  unchanged: string[];
  /** Skipped because a newer screenshot already set them. */
  olderSkipped: string[];
  /** Ledger entry that can undo this scan (only when something changed). */
  ledgerId?: string;
}

/** Where a synced screenshot came from. */
export type SyncSource = 'paste' | 'drop' | 'files' | 'folder' | 'rescan' | 'hotkey' | 'discord';

/** One item a scan read, with the price it was answered with. */
export interface ScanHistoryItem {
  name: string;
  quantity: number;
  rank?: number;
  /** Lowest online sell; 0 when unknown or untradeable. */
  plat: number;
  /** Highest online buy, when live prices were fetched. */
  buy?: number;
  ducats?: number;
  tradeable: boolean;
}

/** Every screenshot read (changed the vault or not) and what it was worth at the time. */
export interface ScanHistoryEntry {
  id: string;
  at: string;
  source: SyncSource;
  sourceFile: string;
  screen?: string;
  items: ScanHistoryItem[];
  /** Sum of plat × quantity over tradeable items. */
  totalPlat: number;
  /** 'live' = fetched from warframe.market for this scan; 'cached' = last known price. */
  prices: 'live' | 'cached';
  pricedAt?: string;
  riven?: { weapon: string; grade: string; avg: number };
}

/** One item a sync changed: the row before (null when it was new) and the row it wrote. */
export interface SyncChange {
  label: string;
  before: InventoryItem | null;
  after: InventoryItem;
}

/** One screenshot's changes to the vault, kept so it can be undone. */
export interface SyncLedgerEntry {
  id: string;
  at: string;
  source: SyncSource;
  sourceFile: string;
  added: number;
  updated: number;
  changes: SyncChange[];
}

export interface SyncRevertResult {
  reverted: number;
  /** Changed again by a later sync, so left as they are. */
  keptNewer: string[];
}

export interface PrimeComponent {
  name: string;
  slug: string;
  quantityNeeded: number;
  owned: number;
  ducats: number;
  isGoldRare: boolean;
  isMastered: boolean;
  have?: number;
  need?: number;
  platPrice?: number;
}

export interface LeftoverComponent {
  name: string;
  slug: string;
  quantity: number;
  ducats: number;
  platPrice: number;
}

export interface PrimeSet {
  name: string;
  slug: string;
  category: string;
  components: PrimeComponent[];
  isComplete: boolean;
  completeSetMarketPrice: number;
  isVaulted: boolean;
  isMastered: boolean;
  /**
   * Your own copy of the item: 'mastered' (rank 30 at some point), 'owned'
   * (built, still levelling) or 'none' (never built — its parts are your only
   * way to master it, so a complete set is kept rather than sold).
   */
  mastery?: 'mastered' | 'owned' | 'none';
  leftoverComponents: LeftoverComponent[];
  completeCount?: number;
  marketPrice?: number;
  totalPlatValue?: number;
  missingComponents?: PrimeComponent[];
  wtsText?: string;
}

export interface BaroMeltRecommendation {
  name: string;
  slug: string;
  totalOwned: number;
  meltQuantity: number;
  keepQuantity: number;
  ducatValue: number;
  totalDucats: number;
  platValue: number;
  ducatPerPlatRatio: number;
  reason: string;
  isSafeToMelt: boolean;
}

export interface LoosePlatSaleRecommendation {
  name: string;
  slug: string;
  totalOwned: number;
  sellQuantity: number;
  keepQuantity: number;
  platPriceEach: number;
  totalPlat: number;
  isGoldRare: boolean;
  reason: string;
  wtsText: string;
}

export interface TradeableSpecialWeapon {
  name: string;
  rank: number;
  isTradeable: boolean;
  marketPrice: number;
  warning: string;
}

export interface RelicSynergyDrop {
  relicName: string;
  quantity: number;
  dropsPartName: string;
  rarity: 'Common' | 'Uncommon' | 'Rare';
}

export interface RelicSetSynergy {
  targetSetName: string;
  setMarketPrice: number;
  ownedBlueprintsInFoundry: string[];
  relicsOwnedThatDropMissingParts: RelicSynergyDrop[];
  actionPlan: string;
  targetName?: string;
  targetSlug?: string;
  missingPartName?: string;
  missingRarity?: string;
  matchingRelics?: any[];
  strategy?: string;
}

export interface SidecarCronStatus {
  isRunning: boolean;
  lastPollTime: string | null;
  nextPollCountdownSeconds: number;
  activeRequestsInFlight: number;
  totalMarketItemsCached: number;
  statusBadge: 'ONLINE' | 'POLLING' | 'PAUSED' | 'RATE_LIMITED' | 'OFFLINE';
  recentLogs: { timestamp: string; message: string; type: 'info' | 'warn' | 'alert' | 'success' }[];
}

export interface NotificationAlert {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'trade' | 'alert' | 'baro' | 'system' | 'PRICE_SURGE' | 'SCREENSHOT_PARSED' | string;
  targetSlug?: string;
  timestamp: string;
  isRead?: boolean;
  read?: boolean;
  at?: string;
  body?: string;
  kind?: string;
}

export interface AppSettings {
  screenshotFolders: string[];
  pollIntervalMinutes: number;
  /**
   * How often to re-check AlecaFrame's snapshot, in seconds; 0 turns the sweep
   * off and relies on file-change events alone. The file watcher usually
   * notices first — this is what catches a change it missed.
   */
  vaultSyncIntervalSeconds: number;
  playerMasteryRank: number;
  audioCuesEnabled: boolean;
  minimizeToTray: boolean;
  autoOrganizeInventory: boolean;
  /** In-app screenshot hotkey (Electron accelerator, e.g. "Ctrl+Shift+F12"). */
  captureEnabled: boolean;
  captureHotkey: string;
  /** Capture just the Warframe window, or the whole screen. */
  captureTarget: 'warframe' | 'screen';
  /** Where the app saves its own screenshots. */
  captureFolder: string;
  /** Setup guide: finished or dismissed, plus the steps the user chose to skip. */
  onboardingCompleted: boolean;
  onboardingSkipped: string[];
}

/** What the setup guide can detect on its own. Inventory counts only include screenshot-imported items. */
export interface SetupStatus {
  hasScreenshotFolder: boolean;
  captureEnabled: boolean;
  eeLogFound: boolean;
  priceSyncRunning: boolean;
  masteryRankSet: boolean;
  primeParts: number;
  blueprints: number;
  relics: number;
  mods: number;
  gear: number;
  rivens: number;
}

export interface RivenStat {
  stat: string;
  value: number;
  isNegative: boolean;
  tier: 'S' | 'A' | 'B' | 'C' | 'Junk' | 'Curse' | 'Harmless';
  label: string;
  isHarmless?: boolean;
  curseMultiplierBoost?: boolean;
  rawText?: string;
  statName?: string;
  impactDescription?: string;
  /** Riven stat key from shared/riven.ts (cc, cd, ms…). */
  key?: string;
  /** Magnitude range this stat can roll in for the weapon + slot layout. */
  range?: [number, number];
  /** 0 = lowest possible roll, 1 = highest. */
  rollQuality?: number;
  /** Value falls outside the range (disposition changed or a misread). */
  outOfRange?: boolean;
  unit?: string;
  curseRating?: 'harmless' | 'minor' | 'harmful';
}

export interface RivenEvaluation {
  id?: string;
  weaponName: string;
  weaponSlug: string;
  rivenTitle: string;
  disposition: number;
  rivenClass?: 'rifle' | 'shotgun' | 'pistol' | 'archgun' | 'melee';
  /** 'de' = scaled from Digital Extremes' weekly trade stats; 'estimate' = heuristic. */
  marketSource?: 'de' | 'estimate';
  incarnonTier?: 'S' | 'A' | 'B';
  masteryRank: number;
  rerolls: number;
  polarity: string;
  positiveStats: RivenStat[];
  negativeStat?: RivenStat;
  rollGrade: 'S+' | 'S' | 'A' | 'B' | 'C' | 'Trash';
  score: number;
  verdict: 'KEEP_AND_SELL' | 'USE_IN_BUILD' | 'REROLL';
  estimatedPlat: { min: number; avg: number; max: number };
  explanation: string;
  screenshotUri?: string;
  rerollCount?: number;
  masteryRequirement?: number;
  grade?: string;
  recommendation?: string;
  harmlessCurseBonusApplied?: boolean;
  negativeStats?: RivenStat[];
  marketValuation?: any;
  reasoning?: string;
}

export interface ModLoadoutItem {
  name: string;
  polarity: string;
  drain?: number;
  capacityDrain?: number;
  rank?: number;
  maxRank?: number;
  isOwned: boolean;
  dpsImpact?: string;
  statDescription?: string;
  marketPrice?: number;
  substituteIfMissing?: string;
  slug?: string;
}

export interface ArsenalBuildRecommendation {
  weaponOrFrameName: string;
  targetName?: string;
  category: string;
  archetype?: string;
  userMasteryRank: number;
  playerMR?: number;
  requiredMR: number;
  isMastered: boolean;
  bestEquippedNow: {
    title: string;
    description: string;
    mods: ModLoadoutItem[];
    totalDrain: number;
    capacityLimit: number;
    hasCatalyst: boolean;
    formaCount: number;
    computedStats: {
      abilityStrength?: string;
      abilityDuration?: string;
      abilityEfficiency?: string;
      abilityRange?: string;
      criticalChance?: string;
      criticalMultiplier?: string;
      statusChance?: string;
      elementalCombos?: string[];
      [key: string]: any;
    };
  };
  onlineMetaBenchmark: {
    title: string;
    tier: string;
    source: string;
    mods: ModLoadoutItem[];
    missingMods: {
      name: string;
      slug: string;
      estimatedPlatCost: number;
      dpsImpact: string;
    }[];
    totalPlatToComplete: number;
  };
  ownedModsSlots?: ModLoadoutItem[];
  benchmarkMetaSlots?: ModLoadoutItem[];
  ownedModCount?: number;
  missingMods?: any[];
  totalPlatToCompleteMeta?: number;
  buildNotes?: string[];
}

// Aliases and Compatibility
export type Settings = AppSettings;
export type Alert = NotificationAlert;
export type CronStatus = SidecarCronStatus;

export interface CatalogItem {
  id: string;
  slug: string;
  name: string;
  tags: string[];
  ducats: number;
  thumb?: string;
  vaulted?: boolean;
  masteryReq?: number;
  setSlug?: string;
  baseName?: string;
  category?: string;
}

export interface OwnedItem {
  slug: string;
  name: string;
  quantity: number;
  updatedAt: string;
  source: 'capture' | 'manual';
}

export interface Price {
  slug: string;
  sell: number | null;
  buy: number | null;
  median48h: number | null;
  median7d: number | null;
  median30d: number | null;
  volume48h: number;
  updatedAt: string;
}

export type Action = 'SELL_SET' | 'SELL' | 'DUCATS' | 'HOLD' | 'KEEP' | 'COMPLETE_SET' | 'NO_PRICE';

export interface ItemAdvice {
  slug: string;
  name: string;
  owned: number;
  keep: number;
  spare: number;
  action: Action;
  plat: number | null;
  ducats: number;
  totalPlat: number;
  totalDucats: number;
  reason: string;
  trend: 'up' | 'down' | 'flat' | null;
  vaulted: boolean;
}

export interface SetStatus {
  setSlug: string;
  name: string;
  parts: { slug: string; name: string; need: number; have: number }[];
  completeCount: number;
  missing: { slug: string; name: string; need: number; price: number | null }[];
  setPrice: number | null;
  partsValue: number | null;
  mastered: boolean;
}

export interface Summary {
  sellablePlat: number;
  ducatsAvailable: number;
  completeSets: number;
  itemsTracked: number;
  pricedItems: number;
}

export interface AdviceBundle {
  items: ItemAdvice[];
  sets: SetStatus[];
  summary: Summary;
  generatedAt: string;
}

export interface CaptureDetection {
  slug: string;
  name: string;
  quantity: number;
  confidence: number;
  raw: string;
}

export interface Capture {
  id: string;
  file: string;
  at: string;
  status: 'processing' | 'review' | 'applied' | 'empty' | 'error';
  method: 'ocr' | 'ai';
  detections: CaptureDetection[];
  error?: string;
}

export interface RivenStatLine {
  raw: string;
  label: string;
  value: number;
  negative: boolean;
  quality: 'core' | 'good' | 'filler' | 'harmless' | 'harmful';
}

export interface RivenResult {
  weapon: string;
  weaponSlug: string | null;
  disposition: number | null;
  rerolls: number;
  stats: RivenStatLine[];
  score: number;
  grade: 'God' | 'Strong' | 'Usable' | 'Weak' | 'Trash';
  verdict: 'SELL' | 'USE' | 'REROLL' | 'SELL_UNROLLED';
  reason: string;
  market: {
    rerolledAvg: number | null;
    rerolledMin: number | null;
    rerolledMax: number | null;
    unrolledAvg: number | null;
    liveLowest: number | null;
  };
}

export interface BuildSlot {
  mod: string;
  slug: string | null;
  owned: boolean;
  role: string;
  price: number | null;
  substitute?: string;
}

export interface BuildPlan {
  target: string;
  archetype: string;
  slots: BuildSlot[];
  ownedCount: number;
  missingCost: number;
  note: string;
}

export interface AppState {
  owned: OwnedItem[];
  mastered: string[];
  advice: AdviceBundle;
  captures: Capture[];
  cron: CronStatus;
  alerts: Alert[];
  settings: Settings;
  catalogReady: boolean;
  catalogSize: number;
}

export interface DetectedScreenshotFolder {
  path: string;
  source: string;
  exists: boolean;
}

/** What the local-only pipeline is running on, for the Settings/System panel. */
export interface SystemStatus {
  ocrEngine: string;
  ocrModelPath: string | null;
  ocrModelReady: boolean;
  catalogItems: number;
  primeSets: number;
  watchedFolders: string[];
  detectedFolders: DetectedScreenshotFolder[];
  dataDir: string;
  appVersion: string;
}

/** Catalog entry for Explore / search, with image names for cdn.warframestat.us. */
export interface BrowseItem {
  name: string;
  slug: string;
  category: string;
  imageName?: string;
  partImageName?: string;
  setName?: string;
  ducats?: number;
  vaulted: boolean;
  tradable: boolean;
  masteryReq?: number;
  /** Mods/arcanes: highest rank; trades and prices are per rank. */
  maxRank?: number;
}

export interface ItemDetails {
  item: BrowseItem;
  owned: number;
  cachedPrice: number;
  priceSlug: string;
  drops: { location: string; rarity: string; chance: number }[];
  components?: { name: string; owned: number; needed: number; ducats: number }[];
}

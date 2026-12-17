import { create } from 'zustand';
import type {
  InventoryItem,
  PrimeSet,
  LoosePlatSaleRecommendation,
  BaroMeltRecommendation,
  TradeableSpecialWeapon,
  RelicSetSynergy,
  SidecarCronStatus,
  NotificationAlert,
  AppSettings,
  SetupStatus,
  SystemStatus,
  DetectedScreenshotFolder,
  BrowseItem,
  ItemDetails,
  SyncLedgerEntry,
  ScanHistoryEntry,
  SyncRevertResult,
  SyncSource
} from '@shared/types';
import type { TradeRecord, TradeStats, FarmTarget, GroupTradeStats } from '@shared/trades';
import type { PriceInsight, PriceWatcher, WatchReport, WatchSide } from '@shared/pricing';
import type { RivenInput, RivenWeapon, DERivenPrice } from '@shared/riven';
import type { RivenEvaluation } from '@shared/types';
import type { AdvisorReport, AlecaVault } from '@shared/aleca';
import type { AiChatPrefs, AiProviderId, AiProviderInfo, ChatMessage, ChatPageContext, ChatStreamEvent, ChatThread } from '@shared/ai_chat';
import { rankLabel } from '../../electron/ocr/mod_rank';

/** Store key for a price insight: lower-case name, plus "#r<rank>" for ranked mods. */
export const insightKeyOf = (name: string, rank?: number) => `${name.toLowerCase()}${rank === undefined ? '' : `#r${rank}`}`;

/** Result of reading a riven from the clipboard, a dropped image or pasted text. */
export interface RivenReadResponse {
  success: boolean;
  message?: string;
  source?: 'image' | 'text';
  text?: string;
  filePath?: string;
  parsed?: Partial<RivenEvaluation> & { unreadLines?: string[]; mrFound?: boolean; unranked?: boolean; rescaledFrom?: number };
  /** Other riven cards on the same screenshot ("Phage Toxi-zetitron"). */
  others?: string[];
}

export interface AddWatcherInput {
  name: string;
  side: WatchSide;
  target: number;
  marginPct?: number;
  rank?: number;
}

export interface LogTradeInput {
  kind: 'SELL' | 'BUY';
  name: string;
  quantity: number;
  plat: number;
  partner?: string;
  adjustInventory?: boolean;
}

type IngestResponse = { success: boolean; message?: string; result?: any; filePath?: string };

export type UpdateStatus = {
  stage: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'none' | 'error' | 'unsupported';
  version?: string;
  percent?: number;
  notes?: string;
  error?: string;
};

// Declare global window.electronAPI
declare global {
  interface Window {
    electronAPI?: {
      getUpdateStatus: () => Promise<UpdateStatus>;
      checkForUpdate: () => Promise<UpdateStatus>;
      installUpdate: () => Promise<void>;
      onUpdateStatus: (cb: (status: UpdateStatus) => void) => () => void;
      getInventory: () => Promise<InventoryItem[]>;
      upsertItem: (item: InventoryItem) => Promise<boolean>;
      deleteItem: (id: string) => Promise<boolean>;
      clearInventory: () => Promise<number>;
      getCompleteSets: () => Promise<PrimeSet[]>;
      getMasteryHeldSets?: () => Promise<PrimeSet[]>;
      getLooseSales: () => Promise<LoosePlatSaleRecommendation[]>;
      getBaroKiosk: () => Promise<{ items: BaroMeltRecommendation[]; totalGuaranteedDucats: number }>;
      getSpecialWeapons: () => Promise<TradeableSpecialWeapon[]>;
      getRelicSynergies: () => Promise<RelicSetSynergy[]>;
      getBuildRecommendation: (targetName: string, userMR: number) => Promise<any>;
      evaluateRivenText: (text: string) => Promise<any>;
      getRivenWeapons: () => Promise<RivenWeapon[]>;
      getRivenMarket: (weaponName: string) => Promise<{ rerolled: DERivenPrice | null; unrolled: DERivenPrice | null }>;
      gradeRiven: (input: RivenInput) => Promise<RivenEvaluation>;
      parseRivenClipboard: () => Promise<RivenReadResponse>;
      parseRivenImage: (base64: string) => Promise<RivenReadResponse>;
      parseRivenText: (text: string) => Promise<RivenReadResponse>;
      parseScreenshotFile: (filePath: string, source?: SyncSource) => Promise<any>;
      parseClipboardImage: () => Promise<IngestResponse>;
      parseScreenshotBuffer: (base64Data: string, source?: SyncSource) => Promise<IngestResponse>;
      getSyncLedger: () => Promise<SyncLedgerEntry[]>;
      getScanHistory: () => Promise<ScanHistoryEntry[]>;
      deleteScanHistory: (id: string) => Promise<boolean>;
      revertSync: (id: string) => Promise<SyncRevertResult>;
      selectScreenshotDialog: () => Promise<{ success: boolean; count?: number; results: any[] }>;
      ingestRecentScreenshots: (limit?: number) => Promise<{ success: boolean; count: number; scanned: number; results: any[] }>;
      getPathForFile: (file: File) => string;
      getPriceInsight: (name: string, opts?: { force?: boolean; rank?: number }) => Promise<PriceInsight | null>;
      listWatchers: () => Promise<PriceWatcher[]>;
      addWatcher: (input: AddWatcherInput) => Promise<PriceWatcher>;
      updateWatcher: (id: string, patch: Partial<Pick<PriceWatcher, 'target' | 'marginPct' | 'enabled' | 'side' | 'rank'>>) => Promise<PriceWatcher | null>;
      removeWatcher: (id: string) => Promise<boolean>;
      runWatchReportNow: () => Promise<WatchReport>;
      getWatchReports: () => Promise<WatchReport[]>;
      onWatchReport: (cb: (report: WatchReport) => void) => () => void;
      getTrades: () => Promise<TradeRecord[]>;
      logTrade: (input: LogTradeInput) => Promise<TradeRecord>;
      deleteTrade: (id: string) => Promise<boolean>;
      importEeLog: () => Promise<{ added: number; logPath: string | null }>;
      getTradeStats: () => Promise<{ stats: TradeStats; farmTargets: FarmTarget[] }>;
      getGroupStats: () => Promise<GroupTradeStats>;
      onTradesUpdated: (cb: (added: TradeRecord[]) => void) => () => void;
      getBrowseIndex: () => Promise<BrowseItem[]>;
      getItemDetails: (name: string) => Promise<ItemDetails | null>;
      captureNow: () => Promise<{ success: boolean; result?: any; summary?: string; message?: string }>;
      getCaptureStatus: () => Promise<{ error: string | null }>;
      pauseCaptureHotkey: () => Promise<void>;
      resumeCaptureHotkey: () => Promise<string | null>;
      getSystemStatus: () => Promise<SystemStatus>;
      detectScreenshotFolders: () => Promise<DetectedScreenshotFolder[]>;
      pickFolder: () => Promise<string | null>;
      openPath: (target: string) => Promise<boolean>;
      getCronStatus: () => Promise<SidecarCronStatus>;
      forceMarketSync: () => Promise<SidecarCronStatus>;
      syncAllLivePrices: () => Promise<{ success: boolean; count: number }>;
      syncItemPrice: (slug: string, rank?: number) => Promise<any>;
      toggleCron: (start: boolean) => Promise<SidecarCronStatus>;
      getAlerts: () => Promise<NotificationAlert[]>;
      getSettings: () => Promise<AppSettings>;
      saveSettings: (settings: Partial<AppSettings>) => Promise<AppSettings>;
      getSetupStatus: () => Promise<SetupStatus>;
      onCronStatus: (cb: (status: SidecarCronStatus) => void) => () => void;
      onScreenshotParsed: (cb: (result: any) => void) => () => void;
      onScanPriced: (cb: (entry: ScanHistoryEntry) => void) => () => void;
      onNavigateTo: (cb: (view: string) => void) => () => void;
      getAlecaStatus: () => Promise<AlecaStatus>;
      getAlecaReport: () => Promise<VaultUpdatePayload | null>;
      refreshAlecaReport: () => Promise<VaultUpdatePayload | null>;
      onAlecaVaultUpdated: (cb: (update: VaultUpdatePayload) => void) => () => void;
      aiProviders: (force?: boolean) => Promise<AiProviderInfo[]>;
      aiGetPrefs: () => Promise<AiChatPrefs>;
      aiSavePrefs: (patch: Partial<AiChatPrefs>) => Promise<AiChatPrefs>;
      aiListThreads: () => Promise<ChatThread[]>;
      aiGetMessages: (threadId: string) => Promise<ChatMessage[]>;
      aiDeleteThread: (threadId: string) => Promise<boolean>;
      aiSend: (input: { threadId?: string; text: string; provider?: AiProviderId; model?: string; page?: ChatPageContext | null }) => Promise<{ thread: ChatThread; message: ChatMessage }>;
      aiCancel: (threadId: string) => Promise<boolean>;
      aiOpenWorkspace: () => Promise<string>;
      onAiChatEvent: (cb: (event: ChatStreamEvent) => void) => () => void;
    };
  }
}

/** Health of the AlecaFrame bridge, as the main process sees it. */
export interface AlecaStatus {
  installed: boolean;
  hasSnapshot: boolean;
  hasItemData: boolean;
  watching: boolean;
  /** The one-minute interval sweep is running, so a missed file event self-heals. */
  polling?: boolean;
  pollEveryMs?: number;
  /** True while waiting for AlecaFrame to write its first snapshot. */
  waitingForAleca?: boolean;
  lastSyncAt?: string;
  root: string;
  snapshotMtime?: string;
  lastReadAt?: string;
  lastSnapshotAt?: string;
  priceDate?: string;
  problem?: string;
  error?: string | null;
}

export interface VaultChangePayload {
  kind: 'relic' | 'part' | 'mod' | 'gear' | 'currency';
  name: string;
  from: number;
  to: number;
  delta: number;
}

export interface VaultUpdatePayload {
  vault: AlecaVault;
  report: AdvisorReport;
  changes: VaultChangePayload[];
  /** 'log' means only Warframe's own log moved: the snapshot has not caught up yet. */
  trigger: 'watch' | 'manual' | 'startup' | 'log' | 'poll';
}

export type TabId =
  | 'dashboard'
  | 'trades'
  | 'explore'
  | 'inventory'
  | 'history'
  | 'platinum-sales'
  | 'baro-kiosk'
  | 'mastery-vault'
  | 'planner'
  | 'riven-workshop'
  | 'arsenal-build'
  | 'advisor'
  | 'chat'
  | 'settings';

export const TAB_IDS: TabId[] = [
  'dashboard', 'advisor', 'trades', 'explore', 'inventory', 'history', 'platinum-sales', 'baro-kiosk',
  'mastery-vault', 'planner', 'riven-workshop', 'arsenal-build', 'chat', 'settings'
];

export type TradeKind = 'WTS' | 'WTB';
export type PaletteMode = 'all' | 'sell' | 'buy';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error' | 'progress';
  title: string;
  detail?: string;
}

export type ChatPanelMode = 'closed' | 'side' | 'full';

function readChatPanel(): ChatPanelMode {
  try {
    const v = localStorage.getItem('wt.chatPanel');
    return v === 'side' || v === 'full' ? v : 'closed';
  } catch {
    return 'closed';
  }
}

interface AppStore {
  activeTab: TabId;
  setActiveTab: (tab: TabId) => void;
  /** The AI chat panel: hidden, docked beside the page, or covering it. */
  chatPanel: ChatPanelMode;
  setChatPanel: (mode: ChatPanelMode) => void;
  toggleChat: () => void;

  inventory: InventoryItem[];
  completeSets: PrimeSet[];
  /** Complete sets not offered for sale: you have never built the item, so they are your way to master it. */
  heldSets: PrimeSet[];
  looseSales: LoosePlatSaleRecommendation[];
  baroKiosk: { items: BaroMeltRecommendation[]; totalGuaranteedDucats: number };
  specialWeapons: TradeableSpecialWeapon[];
  relicSynergies: RelicSetSynergy[];
  cronStatus: SidecarCronStatus;
  alerts: NotificationAlert[];
  settings: AppSettings;
  systemStatus: SystemStatus | null;
  hasLoaded: boolean;
  isLoading: boolean;
  isIngesting: boolean;
  isSidecarDrawerOpen: boolean;
  isPaletteOpen: boolean;
  isSetupGuideOpen: boolean;
  paletteMode: PaletteMode;
  browseIndex: BrowseItem[];
  browseByName: Map<string, BrowseItem>;
  openItemName: string | null;
  /** A question waiting for the AI chat to pick up (e.g. "Ask AI" on an item). */
  chatDraft: string | null;
  askAi: (question: string) => void;
  takeChatDraft: () => string | null;
  trades: TradeRecord[];
  syncLedger: SyncLedgerEntry[];
  scanHistory: ScanHistoryEntry[];
  tradeStats: TradeStats | null;
  farmTargets: FarmTarget[];
  groupStats: GroupTradeStats | null;
  watchers: PriceWatcher[];
  watchReports: WatchReport[];
  /** Price insights by lower-case item name, fetched on demand. */
  insights: Record<string, PriceInsight | null>;
  selectedBuildItem: string;
  toasts: Toast[];

  /** Latest AlecaFrame vault + advisor output, refreshed whenever the game syncs. */
  aleca: VaultUpdatePayload | null;
  alecaStatus: AlecaStatus | null;
  isAlecaLoading: boolean;

  // Actions
  fetchAllData: () => Promise<void>;
  fetchSystemStatus: () => Promise<void>;
  fetchAleca: () => Promise<void>;
  refreshAleca: () => Promise<void>;
  setAleca: (update: VaultUpdatePayload) => void;
  setSelectedBuildItem: (item: string) => void;
  /** Stores the player's mastery rank on its own, so other unsaved settings can't drop it. */
  savePlayerMR: (mr: number) => Promise<void>;
  toggleSidecarDrawer: () => void;
  setPaletteOpen: (open: boolean, mode?: PaletteMode) => void;
  setSetupGuideOpen: (open: boolean) => void;
  fetchBrowseIndex: () => Promise<void>;
  openItem: (name: string | null) => void;
  /** Price for a trade message: inventory price, else the local market cache via details. */
  /** 
ank labels mods/arcanes in the message (R0 / R7 / max rank). */
  copyTrade: (kind: TradeKind, name: string, quantity?: number, price?: number, rank?: number) => Promise<void>;
  setOwnedQuantity: (name: string, quantity: number) => Promise<void>;
  fetchTrades: () => Promise<void>;
  fetchSyncLedger: () => Promise<void>;
  fetchScanHistory: () => Promise<void>;
  deleteScanHistory: (id: string) => Promise<void>;
  revertSync: (id: string) => Promise<void>;
  fetchGroupStats: () => Promise<void>;
  fetchWatchers: () => Promise<void>;
  fetchInsight: (name: string, force?: boolean, rank?: number) => Promise<PriceInsight | null>;
  addWatcher: (input: AddWatcherInput) => Promise<void>;
  updateWatcher: (id: string, patch: Partial<Pick<PriceWatcher, 'target' | 'marginPct' | 'enabled' | 'side' | 'rank'>>) => Promise<void>;
  removeWatcher: (id: string) => Promise<void>;
  runWatchReportNow: () => Promise<void>;
  logTrade: (input: LogTradeInput) => Promise<void>;
  deleteTrade: (id: string) => Promise<void>;
  setCronStatus: (status: SidecarCronStatus) => void;
  syncMarketNow: () => Promise<void>;
  syncAllLivePrices: () => Promise<{ success: boolean; count: number }>;
  syncItemPrice: (slug: string, rank?: number) => Promise<any>;
  deleteItem: (id: string) => Promise<void>;
  clearInventory: () => Promise<void>;

  pushToast: (toast: Omit<Toast, 'id'>, ttlMs?: number) => number;
  updateToast: (id: number, patch: Partial<Omit<Toast, 'id'>>, ttlMs?: number) => void;
  dismissToast: (id: number) => void;

  /** Run a screenshot ingestion with one progress toast and a refresh after. */
  runIngest: (label: string, task: () => Promise<{ count: number; detail?: string } | null>) => Promise<void>;
  ingestClipboard: () => Promise<void>;
  ingestBrowse: () => Promise<void>;
  ingestRecent: (limit?: number) => Promise<void>;
  ingestFiles: (files: File[], source?: SyncSource) => Promise<void>;
}

let toastSeq = 0;
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();

const itemsIn = (res: any): number => res?.result?.items?.length ?? res?.items?.length ?? 0;

/** "3 new · 5 updated · 2 kept from a newer screenshot · 1 already imported" from one or more parse results. */
export function describeMerges(results: any[]): string | undefined {
  const t = { added: 0, updated: 0, unchanged: 0, olderSkipped: 0, repeats: 0 };
  let any = false;
  for (const r of results) {
    if (r?.result?.duplicateOf ?? r?.duplicateOf) { any = true; t.repeats++; continue; }
    const m = r?.result?.merge ?? r?.merge;
    if (!m) continue;
    any = true;
    t.added += m.added.length; t.updated += m.updated.length; t.unchanged += m.unchanged.length; t.olderSkipped += m.olderSkipped.length;
  }
  if (!any) return undefined;
  return [t.added && `${t.added} new`, t.updated && `${t.updated} updated`, t.unchanged && `${t.unchanged} unchanged`, t.olderSkipped && `${t.olderSkipped} kept from a newer screenshot`, t.repeats && `${t.repeats} already imported`]
    .filter(Boolean).join(' · ') || undefined;
}

export const useStore = create<AppStore>((set, get) => ({
  activeTab: 'dashboard',
  // 'chat' is not a page: it opens the chat panel beside the current one. Going to a page from the
  // full-view chat shrinks it back to the side so the page shows.
  setActiveTab: (tab) => {
    const panel = get().chatPanel;
    if (tab === 'chat') get().setChatPanel(panel === 'closed' ? 'side' : panel);
    else {
      set({ activeTab: tab });
      if (panel === 'full') get().setChatPanel('side');
    }
  },

  chatPanel: readChatPanel(),
  setChatPanel: (chatPanel) => {
    try {
      localStorage.setItem('wt.chatPanel', chatPanel);
    } catch {}
    set({ chatPanel });
  },
  toggleChat: () => get().setChatPanel(get().chatPanel === 'closed' ? 'side' : 'closed'),

  inventory: [],
  completeSets: [],
  heldSets: [],
  looseSales: [],
  baroKiosk: { items: [], totalGuaranteedDucats: 0 },
  specialWeapons: [],
  relicSynergies: [],
  alerts: [],
  systemStatus: null,
  aleca: null,
  alecaStatus: null,
  isAlecaLoading: false,
  hasLoaded: false,
  isLoading: false,
  isIngesting: false,
  isSidecarDrawerOpen: false,
  isPaletteOpen: false,
  isSetupGuideOpen: false,
  paletteMode: 'all',
  browseIndex: [],
  browseByName: new Map(),
  openItemName: null,
  chatDraft: null,
  askAi: (question) => {
    set({ chatDraft: question, openItemName: null });
    if (get().chatPanel === 'closed') get().setChatPanel('side');
  },
  takeChatDraft: () => {
    const d = get().chatDraft;
    if (d) set({ chatDraft: null });
    return d;
  },
  trades: [],
  syncLedger: [],
  scanHistory: [],
  tradeStats: null,
  farmTargets: [],
  groupStats: null,
  watchers: [],
  watchReports: [],
  insights: {},
  selectedBuildItem: 'Soma Prime',
  toasts: [],

  cronStatus: {
    isRunning: true,
    lastPollTime: null,
    nextPollCountdownSeconds: 600,
    activeRequestsInFlight: 0,
    totalMarketItemsCached: 0,
    statusBadge: 'ONLINE',
    recentLogs: []
  },

  settings: {
    screenshotFolders: [],
    pollIntervalMinutes: 10,
    vaultSyncIntervalSeconds: 60,
    playerMasteryRank: 16,
    audioCuesEnabled: true,
    minimizeToTray: true,
    autoOrganizeInventory: true,
    captureEnabled: true,
    captureHotkey: 'Ctrl+Shift+F12',
    captureTarget: 'warframe',
    captureFolder: '',
    onboardingCompleted: true,
    onboardingSkipped: []
  },

  setSelectedBuildItem: (selectedBuildItem) => set({ selectedBuildItem }),
  savePlayerMR: async (mr) => {
    const api = window.electronAPI;
    if (!api) return;
    try {
      set({ settings: await api.saveSettings({ playerMasteryRank: mr }) });
    } catch (err) {
      console.error('Failed to save mastery rank:', err);
      get().pushToast({ kind: 'error', title: 'Could not save mastery rank' });
    }
  },
  toggleSidecarDrawer: () => set(state => ({ isSidecarDrawerOpen: !state.isSidecarDrawerOpen })),
  setPaletteOpen: (isPaletteOpen, paletteMode = 'all') => set({ isPaletteOpen, paletteMode }),
  setSetupGuideOpen: (isSetupGuideOpen) => set({ isSetupGuideOpen }),

  fetchBrowseIndex: async () => {
    if (!window.electronAPI || get().browseIndex.length) return;
    try {
      const browseIndex = await window.electronAPI.getBrowseIndex();
      set({ browseIndex, browseByName: new Map(browseIndex.map(b => [b.name.toLowerCase(), b])) });
    } catch (err) {
      console.error('Failed to load catalog index:', err);
    }
  },

  openItem: (openItemName) => set({ openItemName }),

  fetchTrades: async () => {
    const api = window.electronAPI;
    if (!api) return;
    try {
      const [trades, { stats, farmTargets }] = await Promise.all([api.getTrades(), api.getTradeStats()]);
      set({ trades, tradeStats: stats, farmTargets });
    } catch (err) {
      console.error('Failed to load trades:', err);
    }
  },

  fetchScanHistory: async () => {
    if (!window.electronAPI?.getScanHistory) return;
    try {
      set({ scanHistory: await window.electronAPI.getScanHistory() });
    } catch (err) {
      console.error('Failed to load scan history:', err);
    }
  },

  deleteScanHistory: async (id) => {
    set({ scanHistory: get().scanHistory.filter(e => e.id !== id) });
    await window.electronAPI?.deleteScanHistory(id);
  },

  fetchSyncLedger: async () => {
    if (!window.electronAPI) return;
    try {
      set({ syncLedger: await window.electronAPI.getSyncLedger() });
    } catch (err) {
      console.error('Failed to load sync history:', err);
    }
  },

  revertSync: async (id) => {
    if (!window.electronAPI) return;
    const res = await window.electronAPI.revertSync(id);
    get().pushToast({
      kind: res.keptNewer.length ? 'info' : 'success',
      title: `Sync removed · ${res.reverted} item${res.reverted === 1 ? '' : 's'} undone`,
      detail: res.keptNewer.length ? `Kept ${res.keptNewer.length} changed by a later sync: ${res.keptNewer.slice(0, 3).join(', ')}${res.keptNewer.length > 3 ? '…' : ''}` : undefined
    });
    await get().fetchAllData();
  },

  fetchGroupStats: async () => {
    if (!window.electronAPI) return;
    try {
      set({ groupStats: await window.electronAPI.getGroupStats() });
    } catch (err) {
      console.error('Failed to load squad stats:', err);
    }
  },

  fetchWatchers: async () => {
    const api = window.electronAPI;
    if (!api) return;
    try {
      const [watchers, watchReports] = await Promise.all([api.listWatchers(), api.getWatchReports()]);
      set({ watchers, watchReports });
    } catch (err) {
      console.error('Failed to load watchers:', err);
    }
  },

  fetchInsight: async (name, force = false, rank) => {
    const api = window.electronAPI;
    if (!api) return null;
    const key = insightKeyOf(name, rank);
    try {
      const insight = await api.getPriceInsight(name, { force, rank });
      set(state => ({ insights: { ...state.insights, [key]: insight } }));
      return insight;
    } catch (err) {
      console.error(`Failed to price ${name}:`, err);
      return null;
    }
  },

  addWatcher: async (input) => {
    if (!window.electronAPI) return;
    const w = await window.electronAPI.addWatcher(input);
    get().pushToast({
      kind: 'success',
      title: `Watching ${w.name}`,
      detail: `Hourly check: ${w.side === 'SELL' ? 'sell at' : 'buy at'} ${w.target}p (±${w.marginPct}%)`
    });
    await get().fetchWatchers();
  },

  updateWatcher: async (id, patch) => {
    if (!window.electronAPI) return;
    // Optimistic: taps on the stepper feel instant.
    set(state => ({ watchers: state.watchers.map(w => (w.id === id ? { ...w, ...patch } : w)) }));
    const saved = await window.electronAPI.updateWatcher(id, patch);
    // A rank change re-prices the watcher; show its fresh market view.
    if (saved && 'rank' in patch) set(state => ({ watchers: state.watchers.map(w => (w.id === id ? saved : w)) }));
  },

  removeWatcher: async (id) => {
    if (!window.electronAPI) return;
    await window.electronAPI.removeWatcher(id);
    await get().fetchWatchers();
  },

  runWatchReportNow: async () => {
    const api = window.electronAPI;
    if (!api) return;
    const toast = get().pushToast({ kind: 'progress', title: 'Checking watched prices…', detail: 'Rate-limited, about 1 second per item.' }, 0);
    try {
      const report = await api.runWatchReportNow();
      await get().fetchWatchers();
      get().updateToast(toast, {
        kind: report.hits.length ? 'success' : 'info',
        title: report.hits.length ? `${report.hits.length} of ${report.checked} in range` : `Checked ${report.checked}, none in range yet`,
        detail: undefined
      });
    } catch (err: any) {
      get().updateToast(toast, { kind: 'error', title: 'Price check failed', detail: err?.message }, 5000);
    }
  },

  logTrade: async (input) => {
    if (!window.electronAPI) return;
    const t = await window.electronAPI.logTrade(input);
    get().pushToast({
      kind: 'success',
      title: `${input.kind === 'SELL' ? 'Sale' : 'Purchase'} logged`,
      detail: `${input.quantity > 1 ? `${input.quantity}× ` : ''}${t.items[0]?.name} · ${input.kind === 'SELL' ? '+' : '−'}${Math.abs(t.plat)}p`
    });
    await Promise.all([get().fetchTrades(), get().fetchAllData()]);
  },

  deleteTrade: async (id) => {
    if (!window.electronAPI) return;
    await window.electronAPI.deleteTrade(id);
    await get().fetchTrades();
  },

  copyTrade: async (kind, name, quantity = 1, price, rank) => {
    let each = price;
    if (each === undefined) {
      const owned = get().inventory.find(i => i.name.toLowerCase() === name.toLowerCase());
      each = owned?.platPrice || 0;
      if (!each && window.electronAPI) {
        each = (await window.electronAPI.getItemDetails(name))?.cachedPrice || 0;
      }
    }
    const qty = quantity > 1 ? ` x${quantity}` : '';
    const priceText = each ? ` ${Math.round(each)}p${quantity > 1 ? ' each' : ''}` : '';
    // Mods/arcanes trade per rank: "WTS [Primed Continuity] max rank 150p", "WTB [Serration] R0 10p"
    const maxRank = get().browseByName.get(name.toLowerCase())?.maxRank;
    const label = rank !== undefined || maxRank ? rankLabel(rank ?? 0, maxRank) : '';
    const rankText = label ? ` ${label === 'max' ? 'max rank' : label}` : '';
    const text = `${kind} [${name}]${rankText}${qty}${priceText}`;
    try {
      await navigator.clipboard.writeText(text);
      get().pushToast({ kind: 'success', title: `Copied ${kind === 'WTS' ? 'sell' : 'buy'} message`, detail: `${text} — paste it in trade chat` });
    } catch {
      get().pushToast({ kind: 'error', title: 'Clipboard unavailable', detail: text }, 6000);
    }
  },

  setOwnedQuantity: async (name, quantity) => {
    const api = window.electronAPI;
    if (!api) return;
    const lower = name.toLowerCase();
    const existing = get().inventory.find(i => [lower, `${lower} blueprint`].includes(i.name.toLowerCase()));
    const q = Math.max(0, Math.round(quantity));
    if (existing && q === 0) {
      await api.deleteItem(existing.id);
    } else if (existing) {
      await api.upsertItem({ ...existing, quantity: q, updatedAt: new Date().toISOString() });
    } else if (q > 0) {
      const b = get().browseByName.get(lower);
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      await api.upsertItem({
        id: `inv_${slug}`, name, slug, category: (b?.setName ? (get().browseByName.get(b.setName.toLowerCase())?.category ?? 'Warframes') : b?.category ?? 'Misc') as any,
        quantity: q, isMastered: false, requiredMR: b?.masteryReq || 0, ducatValue: b?.ducats || 0, platPrice: 0,
        isVaulted: Boolean(b?.vaulted), isTradeable: b?.tradable !== false, rarity: 'Common', sourceScreenshot: 'Manual', updatedAt: new Date().toISOString()
      });
    }
    await get().fetchAllData();
  },
  setCronStatus: (cronStatus) => set({ cronStatus }),

  fetchAllData: async () => {
    const api = window.electronAPI;
    if (!api) {
      console.warn('Running outside Electron environment or preload not ready.');
      set({ hasLoaded: true });
      return;
    }
    set({ isLoading: true });
    try {
      const [inv, sets, loose, baro, weapons, synergies, cron, alerts, sett] = await Promise.all([
        api.getInventory(),
        api.getCompleteSets(),
        api.getLooseSales(),
        api.getBaroKiosk(),
        api.getSpecialWeapons(),
        api.getRelicSynergies(),
        api.getCronStatus(),
        api.getAlerts(),
        api.getSettings()
      ]);
      get().fetchSyncLedger();
      get().fetchScanHistory();
      api.getMasteryHeldSets?.().then(heldSets => set({ heldSets: heldSets || [] })).catch(() => undefined);

      set({
        inventory: inv || [],
        completeSets: sets || [],
        looseSales: loose || [],
        baroKiosk: baro || { items: [], totalGuaranteedDucats: 0 },
        specialWeapons: weapons || [],
        relicSynergies: synergies || [],
        cronStatus: cron || get().cronStatus,
        alerts: alerts || [],
        settings: sett || get().settings
      });
    } catch (err) {
      console.error('Error fetching data from Electron:', err);
    } finally {
      set({ isLoading: false, hasLoaded: true });
    }
  },

  fetchSystemStatus: async () => {
    if (!window.electronAPI) return;
    try {
      set({ systemStatus: await window.electronAPI.getSystemStatus() });
    } catch (err) {
      console.error('Failed to read system status:', err);
    }
  },

  setAleca: (aleca) => set({ aleca, isAlecaLoading: false }),

  fetchAleca: async () => {
    const api = window.electronAPI;
    if (!api?.getAlecaReport) return;
    set({ isAlecaLoading: true });
    try {
      const [aleca, alecaStatus] = await Promise.all([api.getAlecaReport(), api.getAlecaStatus()]);
      set({ aleca: aleca ?? get().aleca, alecaStatus });
    } catch (err) {
      console.error('Failed to read the AlecaFrame vault:', err);
    } finally {
      set({ isAlecaLoading: false });
    }
  },

  refreshAleca: async () => {
    const api = window.electronAPI;
    if (!api?.refreshAlecaReport) return;
    set({ isAlecaLoading: true });
    try {
      const aleca = await api.refreshAlecaReport();
      const alecaStatus = await api.getAlecaStatus();
      set({ aleca: aleca ?? get().aleca, alecaStatus });
      get().pushToast({
        kind: aleca ? 'success' : 'error',
        title: aleca ? 'Vault re-read from AlecaFrame' : 'Could not read the AlecaFrame snapshot',
        detail: aleca ? `${aleca.report.summary.relicCount} relics · ${aleca.report.summary.platinum}p · prices ${aleca.report.priceDate}` : alecaStatus?.error ?? alecaStatus?.problem
      });
    } catch (err) {
      console.error('Failed to refresh the AlecaFrame vault:', err);
    } finally {
      set({ isAlecaLoading: false });
    }
  },

  syncMarketNow: async () => {
    if (!window.electronAPI) return;
    try {
      const updatedStatus = await window.electronAPI.forceMarketSync();
      set({ cronStatus: updatedStatus });
      await get().fetchAllData();
    } catch (err) {
      console.error('Failed to sync market:', err);
    }
  },

  syncAllLivePrices: async () => {
    if (!window.electronAPI) return { success: false, count: 0 };
    const { pushToast, updateToast } = get();
    const id = pushToast({ kind: 'progress', title: 'Syncing prices from warframe.market…', detail: 'Rate-limited to stay under the API limit.' }, 0);
    set({ isLoading: true });
    try {
      const res = await window.electronAPI.syncAllLivePrices();
      await get().fetchAllData();
      updateToast(id, { kind: 'success', title: `Updated ${res.count} prices`, detail: undefined }, 3500);
      return res;
    } catch (err: any) {
      updateToast(id, { kind: 'error', title: 'Price sync failed', detail: err?.message }, 5000);
      return { success: false, count: 0 };
    } finally {
      set({ isLoading: false });
    }
  },

  syncItemPrice: async (slug: string, rank?: number) => {
    if (!window.electronAPI) return null;
    try {
      const orders = await window.electronAPI.syncItemPrice(slug, rank);
      await get().fetchAllData();
      return orders;
    } catch (err) {
      console.error(`Failed to refresh live price for ${slug}:`, err);
      return null;
    }
  },

  deleteItem: async (id: string) => {
    if (!window.electronAPI) return;
    await window.electronAPI.deleteItem(id);
    await get().fetchAllData();
  },

  clearInventory: async () => {
    if (!window.electronAPI) return;
    const count = await window.electronAPI.clearInventory();
    await get().fetchAllData();
    get().pushToast({ kind: 'success', title: 'Inventory cleared', detail: `${count} items removed` });
  },

  pushToast: (toast, ttlMs = 3500) => {
    const id = ++toastSeq;
    set(state => ({ toasts: [...state.toasts.slice(-3), { ...toast, id }] }));
    if (ttlMs > 0) toastTimers.set(id, setTimeout(() => get().dismissToast(id), ttlMs));
    return id;
  },

  updateToast: (id, patch, ttlMs = 3500) => {
    set(state => ({ toasts: state.toasts.map(t => (t.id === id ? { ...t, ...patch } : t)) }));
    clearTimeout(toastTimers.get(id));
    if (ttlMs > 0) toastTimers.set(id, setTimeout(() => get().dismissToast(id), ttlMs));
  },

  dismissToast: (id) => {
    clearTimeout(toastTimers.get(id));
    toastTimers.delete(id);
    set(state => ({ toasts: state.toasts.filter(t => t.id !== id) }));
  },

  runIngest: async (label, task) => {
    if (get().isIngesting) return;
    const { pushToast, updateToast } = get();
    const id = pushToast({ kind: 'progress', title: label, detail: 'Reading on this PC with the bundled OCR model.' }, 0);
    set({ isIngesting: true });
    try {
      const outcome = await task();
      if (!outcome) {
        get().dismissToast(id);
        return;
      }
      await get().fetchAllData();
      updateToast(id, {
        kind: outcome.count > 0 ? 'success' : 'info',
        title: outcome.count > 0 ? `Detected ${outcome.count} item${outcome.count === 1 ? '' : 's'}` : 'No tradeable items recognised',
        detail: outcome.detail
      });
    } catch (err: any) {
      updateToast(id, { kind: 'error', title: 'Screenshot import failed', detail: err?.message }, 6000);
    } finally {
      set({ isIngesting: false });
    }
  },

  ingestClipboard: () => get().runIngest('Reading clipboard image…', async () => {
    const res = await window.electronAPI!.parseClipboardImage();
    if (!res?.success) throw new Error(res?.message || 'No image on the clipboard.');
    return { count: itemsIn(res), detail: describeMerges([res]) ?? res.result?.notes };
  }),

  ingestBrowse: () => get().runIngest('Parsing selected screenshots…', async () => {
    const res = await window.electronAPI!.selectScreenshotDialog();
    if (!res?.success) return null;
    const count = res.results.reduce((n: number, r: any) => n + itemsIn(r), 0);
    return { count, detail: describeMerges(res.results) ?? `${res.count} screenshot${res.count === 1 ? '' : 's'} processed` };
  }),

  ingestRecent: (limit = 25) => get().runIngest(`Re-scanning the ${limit} newest screenshots…`, async () => {
    const res = await window.electronAPI!.ingestRecentScreenshots(limit);
    const count = res.results.reduce((n: number, r: any) => n + itemsIn(r), 0);
    return { count, detail: res.scanned ? (describeMerges(res.results) ?? `${res.count} of ${res.scanned} screenshots parsed`) : 'No screenshots found in the watched folders' };
  }),

  ingestFiles: (files, source = 'drop') => get().runIngest(`Parsing ${files.length} ${source === 'paste' ? 'pasted' : 'dropped'} image${files.length === 1 ? '' : 's'}…`, async () => {
    const api = window.electronAPI!;
    let count = 0;
    for (const file of files) {
      const filePath = api.getPathForFile(file);
      if (filePath) {
        count += itemsIn(await api.parseScreenshotFile(filePath, source));
      } else {
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        });
        count += itemsIn(await api.parseScreenshotBuffer(base64, source));
      }
    }
    return { count, detail: `${files.length} image${files.length === 1 ? '' : 's'} processed` };
  })
}));

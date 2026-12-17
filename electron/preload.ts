import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { InventoryItem, AppSettings, RivenEvaluation } from '@shared/types';

contextBridge.exposeInMainWorld('electronAPI', {
  // Inventory
  getInventory: () => ipcRenderer.invoke('get-inventory'),
  upsertItem: (item: InventoryItem) => ipcRenderer.invoke('upsert-item', item),
  deleteItem: (id: string) => ipcRenderer.invoke('delete-item', id),
  clearInventory: () => ipcRenderer.invoke('clear-inventory'),

  // Advisory & Sets
  getCompleteSets: () => ipcRenderer.invoke('get-complete-sets'),
  getMasteryHeldSets: () => ipcRenderer.invoke('get-mastery-held-sets'),
  getLooseSales: () => ipcRenderer.invoke('get-loose-sales'),
  getBaroKiosk: () => ipcRenderer.invoke('get-baro-kiosk'),
  getSpecialWeapons: () => ipcRenderer.invoke('get-special-weapons'),
  getRelicSynergies: () => ipcRenderer.invoke('get-relic-synergies'),

  // Build Crafter
  getBuildRecommendation: (targetName: string, userMR: number) =>
    ipcRenderer.invoke('get-build-recommendation', targetName, userMR),

  // Riven
  evaluateRivenText: (text: string) => ipcRenderer.invoke('evaluate-riven-text', text),
  getRivenWeapons: () => ipcRenderer.invoke('get-riven-weapons'),
  getRivenMarket: (weaponName: string) => ipcRenderer.invoke('get-riven-market', weaponName),
  gradeRiven: (input: unknown) => ipcRenderer.invoke('grade-riven', input),
  parseRivenClipboard: () => ipcRenderer.invoke('parse-riven-clipboard'),
  parseRivenImage: (base64: string) => ipcRenderer.invoke('parse-riven-image', base64),
  parseRivenText: (text: string) => ipcRenderer.invoke('parse-riven-text', text),

  // Screenshot Ingestion & Clipboard
  parseScreenshotFile: (filePath: string, source?: string) => ipcRenderer.invoke('parse-screenshot-file', filePath, source),
  parseClipboardImage: () => ipcRenderer.invoke('parse-clipboard-image'),
  parseScreenshotBuffer: (base64Data: string, source?: string) => ipcRenderer.invoke('parse-screenshot-buffer', base64Data, source),
  selectScreenshotDialog: () => ipcRenderer.invoke('select-screenshot-dialog'),
  ingestRecentScreenshots: (limit?: number) => ipcRenderer.invoke('ingest-recent-screenshots', limit),
  getSyncLedger: () => ipcRenderer.invoke('get-sync-ledger'),
  getScanHistory: () => ipcRenderer.invoke('get-scan-history'),
  deleteScanHistory: (id: string) => ipcRenderer.invoke('delete-scan-history', id),
  revertSync: (id: string) => ipcRenderer.invoke('revert-sync', id),
  // Electron 32+ no longer exposes File.path; resolve dropped files here instead.
  getPathForFile: (file: File) => webUtils.getPathForFile(file),

  // Trades
  getTrades: () => ipcRenderer.invoke('get-trades'),
  logTrade: (input: unknown) => ipcRenderer.invoke('log-trade', input),
  deleteTrade: (id: string) => ipcRenderer.invoke('delete-trade', id),
  importEeLog: () => ipcRenderer.invoke('import-ee-log'),
  getTradeStats: () => ipcRenderer.invoke('get-trade-stats'),
  getGroupStats: () => ipcRenderer.invoke('get-group-stats'),
  onTradesUpdated: (callback: (added: unknown[]) => void) => {
    const handler = (_: any, added: unknown[]) => callback(added);
    ipcRenderer.on('trades-updated', handler);
    return () => ipcRenderer.removeListener('trades-updated', handler);
  },

  // Price insight & watchers
  getPriceInsight: (name: string, opts?: { force?: boolean; rank?: number }) => ipcRenderer.invoke('get-price-insight', name, opts),
  listWatchers: () => ipcRenderer.invoke('list-watchers'),
  addWatcher: (input: unknown) => ipcRenderer.invoke('add-watcher', input),
  updateWatcher: (id: string, patch: unknown) => ipcRenderer.invoke('update-watcher', id, patch),
  removeWatcher: (id: string) => ipcRenderer.invoke('remove-watcher', id),
  runWatchReportNow: () => ipcRenderer.invoke('run-watch-report-now'),
  getWatchReports: () => ipcRenderer.invoke('get-watch-reports'),
  onWatchReport: (callback: (report: unknown) => void) => {
    const handler = (_: any, report: unknown) => callback(report);
    ipcRenderer.on('watch-report', handler);
    return () => ipcRenderer.removeListener('watch-report', handler);
  },

  // Auto-update
  getUpdateStatus: () => ipcRenderer.invoke('get-update-status'),
  checkForUpdate: () => ipcRenderer.invoke('check-for-update'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  onUpdateStatus: (callback: (status: unknown) => void) => {
    const handler = (_: any, status: unknown) => callback(status);
    ipcRenderer.on('update-status', handler);
    return () => ipcRenderer.removeListener('update-status', handler);
  },

  // Explore & search
  getBrowseIndex: () => ipcRenderer.invoke('get-browse-index'),
  getItemDetails: (name: string) => ipcRenderer.invoke('get-item-details', name),

  // Screenshot hotkey
  captureNow: () => ipcRenderer.invoke('capture-now'),
  getCaptureStatus: () => ipcRenderer.invoke('get-capture-status'),
  pauseCaptureHotkey: () => ipcRenderer.invoke('pause-capture-hotkey'),
  resumeCaptureHotkey: () => ipcRenderer.invoke('resume-capture-hotkey'),

  // AlecaFrame vault advisor
  getAlecaStatus: () => ipcRenderer.invoke('aleca-status'),
  getAlecaReport: () => ipcRenderer.invoke('aleca-get-report'),
  refreshAlecaReport: () => ipcRenderer.invoke('aleca-refresh'),
  onAlecaVaultUpdated: (callback: (update: unknown) => void) => {
    const handler = (_: any, update: unknown) => callback(update);
    ipcRenderer.on('aleca-vault-updated', handler);
    return () => ipcRenderer.removeListener('aleca-vault-updated', handler);
  },

  // AI chat (local CLIs)
  aiProviders: (force?: boolean) => ipcRenderer.invoke('ai-providers', force),
  aiGetPrefs: () => ipcRenderer.invoke('ai-get-prefs'),
  aiSavePrefs: (patch: unknown) => ipcRenderer.invoke('ai-save-prefs', patch),
  aiListThreads: () => ipcRenderer.invoke('ai-list-threads'),
  aiGetMessages: (threadId: string) => ipcRenderer.invoke('ai-get-messages', threadId),
  aiDeleteThread: (threadId: string) => ipcRenderer.invoke('ai-delete-thread', threadId),
  aiSend: (input: unknown) => ipcRenderer.invoke('ai-send', input),
  aiCancel: (threadId: string) => ipcRenderer.invoke('ai-cancel', threadId),
  aiOpenWorkspace: () => ipcRenderer.invoke('ai-open-workspace'),
  onAiChatEvent: (callback: (event: unknown) => void) => {
    const handler = (_: any, event: unknown) => callback(event);
    ipcRenderer.on('ai-chat-event', handler);
    return () => ipcRenderer.removeListener('ai-chat-event', handler);
  },

  // Local system
  getSystemStatus: () => ipcRenderer.invoke('get-system-status'),
  detectScreenshotFolders: () => ipcRenderer.invoke('detect-screenshot-folders'),
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  openPath: (target: string) => ipcRenderer.invoke('open-path', target),

  // Sidecar & Market
  getCronStatus: () => ipcRenderer.invoke('get-cron-status'),
  forceMarketSync: () => ipcRenderer.invoke('force-market-sync'),
  syncAllLivePrices: () => ipcRenderer.invoke('sync-all-live-prices'),
  syncItemPrice: (slug: string, rank?: number) => ipcRenderer.invoke('sync-item-price', slug, rank),
  toggleCron: (start: boolean) => ipcRenderer.invoke('toggle-cron', start),

  // Alerts & Settings
  getAlerts: () => ipcRenderer.invoke('get-alerts'),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings: Partial<AppSettings>) => ipcRenderer.invoke('save-settings', settings),
  getSetupStatus: () => ipcRenderer.invoke('get-setup-status'),

  // Event Listeners
  onCronStatus: (callback: (status: any) => void) => {
    const handler = (_: any, status: any) => callback(status);
    ipcRenderer.on('cron-status-update', handler);
    return () => ipcRenderer.removeListener('cron-status-update', handler);
  },

  onScreenshotParsed: (callback: (result: any) => void) => {
    const handler = (_: any, result: any) => callback(result);
    ipcRenderer.on('screenshot-parsed', handler);
    return () => ipcRenderer.removeListener('screenshot-parsed', handler);
  },

  onScanPriced: (callback: (entry: any) => void) => {
    const handler = (_: any, entry: any) => callback(entry);
    ipcRenderer.on('scan-priced', handler);
    return () => ipcRenderer.removeListener('scan-priced', handler);
  },

  onNavigateTo: (callback: (view: string) => void) => {
    const handler = (_: any, view: string) => callback(view);
    ipcRenderer.on('navigate-to', handler);
    return () => ipcRenderer.removeListener('navigate-to', handler);
  }
});

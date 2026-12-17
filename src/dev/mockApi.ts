// Browser-only stand-in for the Electron preload API (`vite --mode ui`).
// Lets the renderer be previewed and styled without launching Electron.
import type { AppSettings, BrowseItem, InventoryItem, PrimeSet, SetupStatus, SidecarCronStatus, SystemStatus, SyncLedgerEntry, ScanHistoryEntry } from '@shared/types';
import catalog from '../../electron/data/catalog.json';
import rivenDispo from '../../electron/data/riven_dispo.json';
import { computeTradeStats, rankFarmTargets, type TradeRecord } from '@shared/trades';
import { gradeRiven, rivenClassFor, type RivenWeapon } from '@shared/riven';
import { computePriceInsight, watcherHit, type PriceInsight, type PriceWatcher, type WatchHit, type WatchReport } from '@shared/pricing';

const DAY = 86_400_000;
const mk = (kind: 'SELL' | 'BUY', name: string, plat: number, daysAgo: number, partner: string, qty = 1, source: TradeRecord['source'] = 'ee-log'): TradeRecord => ({
  id: `m_${name}_${daysAgo}_${plat}`, at: new Date(Date.now() - daysAgo * DAY).toISOString(), kind, partner,
  plat: kind === 'SELL' ? plat : -plat, items: [{ name, quantity: qty, plat }], source
});
const mkSync = (id: string, minsAgo: number, source: SyncLedgerEntry['source'], file: string, items: [string, number, number | null][]): SyncLedgerEntry => {
  const changes = items.map(([name, qty, before]) => {
    const after = { id: `inv_${name}`, name, slug: name, category: 'Misc', quantity: qty, isMastered: false, requiredMR: 0 };
    return { label: name, before: before === null ? null : { ...after, quantity: before }, after };
  });
  return { id, at: new Date(Date.now() - minsAgo * 60000).toISOString(), source, sourceFile: file, changes, added: changes.filter(c => !c.before).length, updated: changes.filter(c => c.before).length };
};
const dispoByName = rivenDispo as Record<string, { d: number; f?: string; r?: number }>;
const rivenWeapons: RivenWeapon[] = (catalog as any[])
  .filter(i => dispoByName[i.name] && rivenClassFor(i.category, i.type))
  .map(i => ({ name: i.name, rivenFamily: dispoByName[i.name].f ?? i.name, rivenClass: rivenClassFor(i.category, i.type)!, dispo: dispoByName[i.name].d, retiredDispo: dispoByName[i.name].r, category: i.category, type: i.type, imageName: i.imageName, masteryReq: i.masteryReq }))
  .sort((a, b) => a.name.localeCompare(b.name));
const mockRivenRead = {
  success: true, source: 'image' as const, text: 'Torid Crita-visican\n+182.4% Critical Chance\n+151.0% Critical Damage\n-41.2% Zoom\nMR 14\n8 Rerolls',
  parsed: {
    weaponName: 'Torid', rivenTitle: 'Crita-visican', masteryRank: 14, rerolls: 8, polarity: 'Madurai',
    positiveStats: [{ key: 'cc', stat: 'Critical Chance', value: 182.4, isNegative: false, tier: 'S' as const, label: '' }, { key: 'cd', stat: 'Critical Damage', value: 151, isNegative: false, tier: 'S' as const, label: '' }],
    negativeStat: { key: 'zoom', stat: 'Zoom', value: -41.2, isNegative: true, tier: 'Harmless' as const, label: '' },
    unreadLines: [], mrFound: true, rescaledFrom: 1.3
  },
  others: ['Torid Toxi-critatis']
};
const scanHistory: ScanHistoryEntry[] = [
  { id: 'scan_1', at: new Date(Date.now() - 2 * 60000).toISOString(), source: 'hotkey', sourceFile: 'C:\\Users\\tenno\\Pictures\\Warframe Trader\\capture_1.png', screen: 'INVENTORY', prices: 'live', pricedAt: new Date(Date.now() - 2 * 60000).toISOString(), totalPlat: 168,
    items: [{ name: 'Nyx Prime Neuroptics Blueprint', quantity: 2, plat: 25, buy: 21, tradeable: true }, { name: 'Wyrm Prime Carapace', quantity: 7, plat: 17, buy: 14, tradeable: true }, { name: 'Forma Blueprint', quantity: 3, plat: 0, tradeable: false }] },
  { id: 'scan_2', at: new Date(Date.now() - 95 * 60000).toISOString(), source: 'folder', sourceFile: 'C:\\Users\\tenno\\Pictures\\Warframe0002.jpg', prices: 'cached', totalPlat: 0, items: [], riven: { weapon: 'Rubico', grade: 'A', avg: 340 } }
];

const syncLedger: SyncLedgerEntry[] = [
  mkSync('s1', 3, 'paste', 'C:\\captures\\clipboard_1.png', [['Hydroid Prime Systems Blueprint', 3, 1], ['Mirage Prime Blueprint', 1, null]]),
  mkSync('s2', 48, 'folder', 'C:\\Pictures\\Warframe\\Warframe0042.png', [['Lith G1 Relic', 7, 4], ['Neo N8 Relic', 2, null], ['Axi A2 Relic', 5, 5], ['Meso B3 Relic', 1, null]]),
  mkSync('s3', 300, 'hotkey', 'C:\\Pictures\\Warframe Trader\\capture_1.png', [['Wyrm Prime Carapace', 2, null]])
];

const trades: TradeRecord[] = [
  mk('SELL', 'Hydroid Prime Systems Blueprint', 32, 0.1, 'Kuva_Kid'), mk('SELL', 'Wyrm Prime Carapace', 34, 0.5, 'Tenno42', 2),
  mk('SELL', 'Nyx Prime Neuroptics Blueprint', 25, 2, 'Lotus_Fan'), mk('BUY', 'Limbo Prime Systems Blueprint', 12, 3, 'Ordis', 1, 'manual'),
  mk('SELL', 'Hydroid Prime Systems Blueprint', 30, 6, 'Vor'), mk('SELL', 'Venka Prime Blades', 10, 9, 'Teshin'),
  mk('SELL', 'Hydroid Prime Systems Blueprint', 28, 13, 'Simaris'), mk('SELL', 'Wyrm Prime Carapace', 17, 15, 'Darvo'),
  mk('BUY', 'Rubico Prime Stock', 8, 18, 'Clem', 1, 'manual'), mk('SELL', 'Nyx Prime Neuroptics Blueprint', 22, 24, 'Maroo'),
  mk('SELL', 'Hydroid Prime Chassis Blueprint', 9, 31, 'Kahl'), mk('SELL', 'Rubico Prime Set', 48, 38, 'Baro', 1, 'discord'),
  mk('SELL', 'Wyrm Prime Carapace', 16, 44, 'Konzu')
];
const setOfMock = (n: string) => /^(Hydroid|Nyx|Wyrm|Rubico) Prime/.exec(n)?.[0];

const browse: BrowseItem[] = (catalog as any[]).flatMap(i => {
  const base: BrowseItem = { name: i.name, slug: i.name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), category: i.category, imageName: i.imageName, ducats: i.ducats, vaulted: !!i.vaulted, tradable: i.tradable !== false, masteryReq: i.masteryReq, maxRank: i.maxRank };
  const parts: BrowseItem[] = (i.components || []).filter((c: any) => c.name !== 'Orokin Cell').map((c: any) => {
    const name = `${i.name} ${c.name}`;
    return { name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), category: 'Prime Parts', imageName: i.imageName, partImageName: c.imageName, setName: i.name, ducats: c.ducats, vaulted: !!i.vaulted, tradable: true };
  });
  return [base, ...parts];
});

const now = new Date().toISOString();

const part = (name: string, qty: number, ducats: number, plat: number, mastered = true): InventoryItem => ({
  id: `inv_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
  name,
  slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
  category: 'Warframes',
  quantity: qty,
  isMastered: mastered,
  requiredMR: 5,
  ducatValue: ducats,
  platPrice: plat,
  isVaulted: true,
  isTradeable: true,
  rarity: ducats === 100 ? 'Rare' : ducats === 45 ? 'Uncommon' : 'Common',
  updatedAt: now
});

const inventory: InventoryItem[] = [
  part('Hydroid Prime Blueprint', 1, 45, 6),
  part('Hydroid Prime Chassis Blueprint', 1, 15, 4),
  part('Hydroid Prime Neuroptics Blueprint', 4, 45, 9),
  part('Hydroid Prime Systems Blueprint', 1, 100, 32),
  part('Nyx Prime Neuroptics Blueprint', 2, 100, 25),
  part('Limbo Prime Blueprint', 5, 45, 5, false),
  part('Wyrm Prime Carapace', 7, 15, 17),
  part('Venka Prime Blades', 5, 45, 10, false),
  { ...part('Neo N8 Relic', 49, 0, 0), category: 'Relics', rarity: 'Relic' }
];

const sets: PrimeSet[] = [
  {
    name: 'Hydroid Prime', slug: 'hydroid_prime', category: 'Warframes', isComplete: true, completeSetMarketPrice: 85,
    isVaulted: true, isMastered: false, leftoverComponents: [],
    components: ['Blueprint', 'Chassis', 'Neuroptics', 'Systems'].map(c => ({
      name: `Hydroid Prime ${c}`, slug: `hydroid_prime_${c.toLowerCase()}`, quantityNeeded: 1, owned: c === 'Neuroptics' ? 4 : 1,
      ducats: 45, isGoldRare: c === 'Systems', isMastered: false
    }))
  }
];

const cron: SidecarCronStatus = {
  isRunning: true, lastPollTime: now, nextPollCountdownSeconds: 412, activeRequestsInFlight: 0, totalMarketItemsCached: 41,
  statusBadge: 'ONLINE',
  recentLogs: [{ timestamp: now, message: 'Live market scan complete. Updated 18 items with latest prices.', type: 'success' }]
};

const system: SystemStatus = {
  ocrEngine: 'Tesseract 5 LSTM (bundled, offline)',
  ocrModelPath: 'resources\\tessdata\\eng.traineddata',
  ocrModelReady: true,
  catalogItems: 7354,
  primeSets: 164,
  watchedFolders: ['C:\\Users\\tenno\\Pictures\\Screenshots', 'C:\\Users\\tenno\\Videos\\Captures'],
  detectedFolders: [
    { path: 'C:\\Users\\tenno\\Pictures\\Screenshots', source: 'Windows Screenshots (Win+PrtSc)', exists: true },
    { path: 'C:\\Users\\tenno\\Pictures\\Warframe', source: 'Warframe in-game (F6)', exists: false },
    { path: 'C:\\Users\\tenno\\Videos\\Captures', source: 'Xbox Game Bar (Win+Alt+PrtSc)', exists: true },
    { path: 'C:\\Program Files (x86)\\Steam\\userdata\\1\\760\\remote\\230410\\screenshots', source: 'Steam (F12)', exists: true }
  ],
  dataDir: 'C:\\Users\\tenno\\AppData\\Roaming\\warframe-trader\\data',
  appVersion: '1.1.0'
};

const mockSettings: AppSettings = { screenshotFolders: system.watchedFolders, pollIntervalMinutes: 10, vaultSyncIntervalSeconds: 60, playerMasteryRank: 16, audioCuesEnabled: true, minimizeToTray: true, autoOrganizeInventory: true, captureEnabled: true, captureHotkey: 'Ctrl+Shift+F12', captureTarget: 'warframe', captureFolder: 'C:\\Users\\tenno\\Pictures\\Warframe Trader', onboardingCompleted: false, onboardingSkipped: [] };
// Setup guide state; edit window.__mockSetup in devtools to watch steps tick.
const mockSetup: SetupStatus = { hasScreenshotFolder: true, captureEnabled: true, eeLogFound: true, priceSyncRunning: false, masteryRankSet: false, primeParts: 6, blueprints: 0, relics: 0, mods: 0, gear: 0, rivens: 0 };
(window as any).__mockSetup = mockSetup;

const delay = <T,>(v: T, ms = 250) => new Promise<T>(r => setTimeout(() => r(v), ms));
const noop = () => () => {};

// Price insights: a deterministic fake market per item, run through the real pricing maths.
const hashOf = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
function mockInsight(name: string): PriceInsight {
  const h = hashOf(name.toLowerCase());
  const base = 8 + (h % 60);
  const drift = ((h >>> 4) % 21) - 10; // −10..+10 % over the day
  const hourly = Array.from({ length: 46 }, (_, i) => ({
    datetime: new Date(Date.now() - (i + 1) * 3_600_000).toISOString(),
    volume: 1 + ((h >>> (i % 8)) % 4),
    median: Math.max(1, Math.round(base * (1 + (i < 24 ? drift : 0) / 100) + ((i * 7 + h) % 5) - 2))
  }));
  const orders = [
    { type: 'sell' as const, platinum: Math.round(base * 1.04), user: { status: 'ingame' } },
    { type: 'sell' as const, platinum: Math.round(base * 1.2), user: { status: 'online' } },
    { type: 'buy' as const, platinum: Math.round(base * 0.75), user: { status: 'online' } }
  ];
  return computePriceInsight({ slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), hourly, orders });
}
const watchers: PriceWatcher[] = [
  { id: 'w1', name: 'Hydroid Prime Systems Blueprint', slug: 'hydroid_prime_systems_blueprint', side: 'SELL', target: 30, marginPct: 10, enabled: true, createdAt: new Date().toISOString() },
  { id: 'w2', name: 'Wyrm Prime Carapace', slug: 'wyrm_prime_carapace', side: 'SELL', target: 45, marginPct: 5, enabled: true, createdAt: new Date().toISOString() },
  { id: 'w3', name: 'Nyx Prime Neuroptics Blueprint', slug: 'nyx_prime_neuroptics_blueprint', side: 'BUY', target: 20, marginPct: 10, enabled: true, createdAt: new Date().toISOString() }
].map(w => ({ ...w, lastInsight: mockInsight(w.name), lastCheckedAt: new Date().toISOString() })) as PriceWatcher[];
const watchReports: WatchReport[] = [];
const runMockReport = (): WatchReport => {
  const hits = watchers.map(w => watcherHit(w, (w.lastInsight = mockInsight(w.name)))).filter((x): x is WatchHit => Boolean(x));
  const report = { id: `r${Date.now()}`, at: new Date().toISOString(), checked: watchers.length, hits };
  watchReports.unshift(report);
  return report;
};
runMockReport();

/**
 * Vite serves the project root in dev, so the report `npm run advise` writes is
 * reachable from the browser preview. Lets the advisor view be developed against
 * real numbers without starting Electron.
 */
async function loadReportFromDisk() {
  try {
    const res = await fetch('/reports/vault-advisor.json');
    if (!res.ok) return null;
    const { vault, report } = await res.json();
    if (!vault || !report) return null;
    // The real report only carries `activity` when Warframe's log is ahead of
    // the snapshot. In the browser there is no log, so stand one in to keep
    // the "already behind" banner developable.
    report.activity ??= {
      since: vault.sourceMtime,
      logUpTo: new Date().toISOString(),
      missions: 2,
      fissures: 1,
      steelPath: 1,
      inMission: true,
      recent: [
        { id: 'mock:2', startedAt: new Date().toISOString(), node: 'SolNode129', displayName: 'ANI', missionType: 'MT_SURVIVAL', outcome: 'unfinished', isHub: false, steelPath: true, fissure: true, voidStorm: false, nightmare: false, sortie: false, bounty: false, squad: [] },
        { id: 'mock:1', startedAt: new Date().toISOString(), node: 'SolNode195', displayName: 'HYDRON', missionType: 'MT_DEFENSE', outcome: 'success', isHub: false, steelPath: false, fissure: false, voidStorm: false, nightmare: false, sortie: false, bounty: false, squad: [] }
      ]
    };
    return { vault, report, changes: [], trigger: 'manual' as const };
  } catch {
    return null;
  }
}

export function installMockApi() {
  window.electronAPI = {
    // Auto-update: the browser preview has no updater, so it reports as unsupported.
    getUpdateStatus: () => delay({ stage: 'unsupported' as const }),
    checkForUpdate: () => delay({ stage: 'unsupported' as const }),
    installUpdate: () => delay(undefined as void),
    onUpdateStatus: () => () => {},
    getInventory: () => delay(inventory),
    upsertItem: () => delay(true),
    deleteItem: () => delay(true),
    clearInventory: () => delay(inventory.splice(0).length),
    getCompleteSets: () => delay(sets),
    getLooseSales: () => delay([
      { name: 'Nyx Prime Neuroptics Blueprint', slug: 'nyx_prime_neuroptics_blueprint', totalOwned: 2, sellQuantity: 2, keepQuantity: 0, platPriceEach: 25, totalPlat: 50, isGoldRare: true, reason: 'Already mastered.', wtsText: 'WTS [Nyx Prime Neuroptics Blueprint] 25p each' },
      { name: 'Wyrm Prime Carapace', slug: 'wyrm_prime_carapace', totalOwned: 7, sellQuantity: 7, keepQuantity: 0, platPriceEach: 17, totalPlat: 119, isGoldRare: false, reason: 'Already mastered.', wtsText: 'WTS [Wyrm Prime Carapace] 17p each' }
    ] as any),
    getBaroKiosk: () => delay({
      totalGuaranteedDucats: 360,
      items: [
        { name: 'Hydroid Prime Neuroptics Blueprint', slug: 'hn', totalOwned: 4, meltQuantity: 3, keepQuantity: 0, ducatValue: 45, totalDucats: 135, platValue: 9, ducatPerPlatRatio: 5, reason: '', isSafeToMelt: true },
        { name: 'Limbo Prime Blueprint', slug: 'lb', totalOwned: 5, meltQuantity: 4, keepQuantity: 1, ducatValue: 45, totalDucats: 180, platValue: 5, ducatPerPlatRatio: 9, reason: '', isSafeToMelt: true },
        { name: 'Venka Prime Blades', slug: 'vb', totalOwned: 5, meltQuantity: 3, keepQuantity: 2, ducatValue: 15, totalDucats: 45, platValue: 10, ducatPerPlatRatio: 1.5, reason: '', isSafeToMelt: true }
      ]
    }),
    getSpecialWeapons: () => delay([{ name: 'Supra Vandal [0]', rank: 0, isTradeable: true, marketPrice: 70, warning: '' }]),
    getRelicSynergies: () => delay([]),
    getBuildRecommendation: () => delay(null),
    evaluateRivenText: () => delay(null),
    getRivenWeapons: () => delay(rivenWeapons),
    getRivenMarket: (name: string) => delay(/torid|rubico|kuva bramma/i.test(name) ? { rerolled: { avg: 140, min: 40, max: 900, pop: 30 }, unrolled: { avg: 90, min: 50, max: 300, pop: 12 } } : { rerolled: null, unrolled: null }),
    gradeRiven: (input: any) => Promise.resolve(gradeRiven(input)),
    parseRivenClipboard: () => delay(mockRivenRead, 700),
    parseRivenImage: () => delay(mockRivenRead, 700),
    parseRivenText: () => delay(mockRivenRead),
    parseScreenshotFile: () => delay({ items: inventory.slice(0, 3) }, 900),
    parseClipboardImage: () => delay({ success: true, result: { items: inventory.slice(0, 2), notes: 'Mock parse' } }, 900),
    parseScreenshotBuffer: () => delay({ success: true, result: { items: inventory.slice(0, 2) } }, 900),
    selectScreenshotDialog: () => delay({ success: false, results: [] }),
    ingestRecentScreenshots: () => delay({ success: true, count: 3, scanned: 3, results: [{ items: inventory.slice(0, 4) }] }, 1200),
    getPathForFile: () => '',
    getSyncLedger: () => delay(syncLedger.map(e => ({ ...e }))),
    getScanHistory: () => delay(scanHistory.map(e => ({ ...e }))),
    deleteScanHistory: id => { scanHistory.splice(scanHistory.findIndex(e => e.id === id), 1); return delay(true); },
    revertSync: (id: string) => {
      const e = syncLedger.find(x => x.id === id);
      syncLedger.splice(syncLedger.indexOf(e!), 1);
      return delay({ reverted: e?.changes.length ?? 0, keptNewer: [] });
    },
    // Ranked mods: a different (and pricier at max) fake market per rank.
    getPriceInsight: (name: string, opts?: { rank?: number }) => delay(opts?.rank ? mockInsight(`${name} rank ${opts.rank}`) : mockInsight(name), 500),
    listWatchers: () => delay(watchers.map(w => ({ ...w }))),
    addWatcher: (input: any) => {
      const w: PriceWatcher = {
        id: `w${Date.now()}`, name: input.name, slug: input.name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), side: input.side,
        target: input.target, marginPct: input.marginPct ?? 5, enabled: true, createdAt: new Date().toISOString(),
        lastInsight: mockInsight(input.name), lastCheckedAt: new Date().toISOString()
      };
      watchers.unshift(w);
      return delay(w, 500);
    },
    updateWatcher: (id: string, patch: any) => {
      const w = watchers.find(x => x.id === id);
      if (w) Object.assign(w, patch);
      return delay(w ?? null);
    },
    removeWatcher: (id: string) => {
      watchers.splice(watchers.findIndex(w => w.id === id), 1);
      return delay(true);
    },
    runWatchReportNow: () => delay(runMockReport(), 1200),
    getWatchReports: () => delay([...watchReports]),
    onWatchReport: noop,
    getTrades: () => delay([...trades]),
    logTrade: (input: any) => {
      const t = mk(input.kind, input.name, input.plat, 0, input.partner, input.quantity, 'manual');
      trades.unshift(t);
      return delay(t);
    },
    deleteTrade: (id: string) => { trades.splice(trades.findIndex(t => t.id === id), 1); return delay(true); },
    importEeLog: () => delay({ added: 0, logPath: 'C:\\Users\\tenno\\AppData\\Local\\Warframe\\EE.log' }),
    getTradeStats: () => delay({ stats: computeTradeStats(trades), farmTargets: rankFarmTargets(trades, setOfMock) }),
    getGroupStats: () => {
      const squad = [
        { member: 'Fauzul', trades },
        { member: 'Joshim', trades: [mk('SELL', 'Hydroid Prime Systems Blueprint', 30, 1, 'X'), mk('SELL', 'Mirage Prime Systems Blueprint', 40, 4, 'Y'), mk('SELL', 'Hydroid Prime Neuroptics Blueprint', 12, 5, 'Z')] },
        { member: 'Lotus', trades: [mk('SELL', 'Wyrm Prime Carapace', 18, 2, 'Q'), mk('BUY', 'Neo N8 Relic', 5, 3, 'R')] }
      ];
      const all = squad.flatMap(s => s.trades);
      return delay({ available: true, members: squad.map(s => ({ member: s.member, stats: computeTradeStats(s.trades) })).sort((a, b) => b.stats.net - a.stats.net), totals: computeTradeStats(all), farmTargets: rankFarmTargets(all, setOfMock) });
    },
    onTradesUpdated: noop,
    getBrowseIndex: () => delay(browse),
    getItemDetails: name => {
      const item = browse.find(b => b.name.toLowerCase() === name.toLowerCase());
      if (!item) return delay(null);
      const owned = inventory.filter(i => [name.toLowerCase(), `${name.toLowerCase()} blueprint`].includes(i.name.toLowerCase())).reduce((n, i) => n + i.quantity, 0);
      return delay({ item, owned, cachedPrice: inventory.find(i => i.name.startsWith(name))?.platPrice || 12, priceSlug: item.slug, drops: [{ location: 'Neo N8 Relic', rarity: 'Rare', chance: 0.02 }, { location: 'Axi H1 Relic', rarity: 'Uncommon', chance: 0.11 }] });
    },
    captureNow: () => delay({ success: true, summary: '2 new · 4 updated · 1 kept from a newer screenshot', result: { items: inventory.slice(0, 6) } }, 900),
    getCaptureStatus: () => delay({ error: null }),
    pauseCaptureHotkey: () => delay(undefined),
    resumeCaptureHotkey: () => delay(null),
    getSystemStatus: () => delay(system),
    detectScreenshotFolders: () => delay(system.detectedFolders, 600),
    pickFolder: () => delay(null),
    openPath: () => delay(true),
    getCronStatus: () => delay(cron),
    forceMarketSync: () => delay(cron),
    syncAllLivePrices: () => delay({ success: true, count: 18 }, 1500),
    syncItemPrice: () => delay(null),
    toggleCron: () => delay(cron),
    getAlerts: () => delay([
      { id: 'a1', title: 'Screenshot Parsed: 7 items', message: 'Detected: Zylok (x1), Acrid (x1), Gammacor (x1), Hystrix (x1)...', type: 'SCREENSHOT_PARSED', timestamp: new Date(Date.now() - 4 * 60000).toISOString() },
      { id: 'a2', title: 'Market Price Surge Alert', message: 'Wyrm Prime Carapace surged to 17p (+31%)!', type: 'PRICE_SURGE', timestamp: new Date(Date.now() - 52 * 60000).toISOString() }
    ]),
    getSettings: () => delay({ ...mockSettings }),
    saveSettings: s => { Object.assign(mockSettings, s); return delay({ ...mockSettings }); },
    getSetupStatus: () => delay({ ...(window as any).__mockSetup as SetupStatus }),
    onCronStatus: noop,
    onScreenshotParsed: noop,
    onScanPriced: noop,
    onNavigateTo: noop,
    // The browser preview cannot read AlecaFrame. It does pick up the last
    // report `npm run advise` wrote, so the advisor can be worked on in the
    // browser against real output; failing that it shows its empty state.
    getAlecaStatus: () =>
      delay({
        installed: false,
        hasSnapshot: false,
        hasItemData: false,
        watching: false,
        root: '(browser preview — reading reports/vault-advisor.json)',
        problem: 'The browser preview cannot read AlecaFrame directly. Run `npm run advise`, or open the desktop app, to see your live vault.'
      }),
    getAlecaReport: loadReportFromDisk,
    refreshAlecaReport: loadReportFromDisk,
    onAlecaVaultUpdated: noop,
    ...mockAiChat()
  };
}

/* AI chat: a canned streaming reply so the view can be designed in the browser. */
function mockAiChat() {
  const threads: any[] = [];
  const messages: any[] = [];
  let listener: ((e: any) => void) | null = null;
  let prefs: any = { provider: 'claude', models: { claude: '', cursor: '', agy: 'gemini-4-neon-medium' }, wslDistro: 'Ubuntu-26.04' };
  const reply = [
    'You have **312p** of sellable backlog. The quickest wins:',
    '',
    '| Item | Owned | Median | Do |',
    '|---|---|---|---|',
    '| Nyx Prime Neuroptics Blueprint | 2 | 25p | sell both |',
    '| Wyrm Prime Carapace | 7 | 17p | sell 5, keep 2 for ducats |',
    '',
    'Prices are cached medians from today.',
    '',
    '```wt-action',
    '{"type":"watch","name":"Nyx Prime Neuroptics Blueprint","side":"SELL","target":28}',
    '{"type":"open","name":"Wyrm Prime Carapace"}',
    '```'
  ].join('\n');
  return {
    aiProviders: () => delay([
      { id: 'claude', label: 'Claude Code', available: true, version: '2.1.317', models: [] },
      { id: 'cursor', label: 'Cursor Agent', available: true, version: '2026.12', models: [] },
      { id: 'agy', label: 'Antigravity', available: false, problem: 'agy not found in WSL (Ubuntu-26.04).', models: [] }
    ] as any),
    aiGetPrefs: () => delay(prefs),
    aiSavePrefs: (patch: any) => delay((prefs = { ...prefs, ...patch, models: { ...prefs.models, ...(patch.models ?? {}) } })),
    aiListThreads: () => delay(threads),
    aiGetMessages: (id: string) => delay(messages.filter(m => m.threadId === id)),
    aiDeleteThread: () => delay(true),
    aiCancel: () => delay(true),
    aiOpenWorkspace: () => delay(''),
    onAiChatEvent: (cb: (e: any) => void) => {
      listener = cb;
      return () => (listener = null);
    },
    aiSend: async (input: any) => {
      const now = new Date().toISOString();
      let thread = threads.find(t => t.id === input.threadId);
      if (!thread) threads.unshift((thread = { id: 't' + Date.now(), title: input.text.slice(0, 40), createdAt: now, updatedAt: now }));
      const message: any = { id: 'm' + Date.now(), threadId: thread.id, role: 'user', content: input.text, createdAt: now };
      messages.push(message);
      setTimeout(async () => {
        listener?.({ threadId: thread.id, kind: 'start', provider: input.provider });
        listener?.({ threadId: thread.id, kind: 'activity', label: 'Reading vault_parts.jsonl' });
        for (const chunk of reply.match(/[\s\S]{1,40}/g) ?? []) {
          await new Promise(r => setTimeout(r, 40));
          listener?.({ threadId: thread.id, kind: 'text', text: chunk });
        }
        const done = { id: 'a' + Date.now(), threadId: thread.id, role: 'assistant', content: reply, provider: input.provider, model: input.model, createdAt: new Date().toISOString(), durationMs: 2400 };
        messages.push(done);
        listener?.({ threadId: thread.id, kind: 'done', message: done, thread });
      }, 200);
      return { thread, message };
    }
  };
}

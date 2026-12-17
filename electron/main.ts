import { app, BrowserWindow, ipcMain, dialog, clipboard, shell } from 'electron';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
  initDatabase,
  getAllInventory,
  upsertInventoryItem,
  replaceInventory,
  migrateToAlecaInventory,
  deleteInventoryItem,
  clearInventory,
  getSettings,
  getSetupCounts,
  saveSettings,
  getAlerts,
  getDataDir,
  flushDatabase,
  insertTrade,
  getTrades,
  deleteTrade,
  getSyncLedger,
  getScanHistory,
  deleteScanHistory
} from './db/database';
import { revertSync, lockInventoryToAleca } from './inventory/merge';
import { vaultToInventory } from './aleca/inventory_sync';
import { trayManager, iconPath } from './tray';
import { initAutoUpdates, checkForUpdates, installUpdate, getUpdateStatus } from './updater';
import { relayScanToJoshim, relayTradeToJoshim, fetchSquadTrades, fetchDiscordInbox, ackDiscordInbox } from './discord/relay';
import { eeLogTradeWatcher } from './trades/ee_log_watcher';
import { getPriceInsight } from './market/insights';
import { marketRank } from './market/item_rank';
import { refreshScanPrices, describeValue } from './market/scan_prices';
import { watchScheduler, listWatchers, addWatcher, updateWatcher, removeWatcher, listReports, attachInsight, type AddWatcherInput } from './market/watchers';
import { computeTradeStats, rankFarmTargets, type TradeRecord, type GroupTradeStats } from '@shared/trades';
import { screenshotWatcher } from './watcher';
import { alecaWatcher } from './aleca/watcher';
import { checkAleca } from './aleca/paths';
import { sidecarCron } from './market/cron';
import { marketClient } from './market/client';
import { tradeAdvisor } from './market/trade_advisor';
import { catalog } from './ocr/catalog';
import { parseScreenshot } from './ocr/parser';
import { getOcrModelPath, recognizeText, terminateOcr } from './ocr/ocr_engine';
import { parseRivenText, evaluateRiven, listRivenWeapons, resolveRivenWeapon } from './ocr/riven_parser';
import { readRivenImage } from './ocr/riven_ocr';
import { deRivenService } from './market/de_rivens';
import { gradeRiven, type RivenInput } from '@shared/riven';
import { buildSolver } from './build/solver';
import { detectScreenshotFolderCandidates, setKnownFolders } from './system/screenshot_folders';
import { captureNow, registerCaptureHotkey, unregisterCaptureHotkey } from './system/capture';
import { ChatService } from './ai/chat';
import { detectProviders } from './ai/providers';
import * as chatStore from './ai/store';
import type { VaultSnapshot } from './ai/context';
import type { AiChatPrefs, AiProviderId, ChatPageContext } from '@shared/ai_chat';
import type { ParseResult } from './ocr/parser';
import type { InventoryItem, SetupStatus, SystemStatus, SyncSource } from '@shared/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.bmp', '.webp'];

let mainWindow: BrowserWindow | null = null;

async function createWindow() {
  // Keep in sync with the top bar height in src/components/TopBar.tsx (h-14 = 56px).
  const TITLE_BAR_HEIGHT = 56;
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#06070a',
    title: 'Warframe Trader',
    icon: iconPath('app.png'),
    show: !process.argv.includes('--hidden'), // started with Windows: wait in the tray
    autoHideMenuBar: true,
    // Seamless title bar: no native strip. Windows still draws its own minimise/maximise/close
    // over the top-right of the page (so snap layouts, edge resize and Alt+Space keep working),
    // tinted to match the app; the top bar's empty space drags the window (-webkit-app-region).
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#aab1c3', height: TITLE_BAR_HEIGHT },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });

  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    console.error('[WebContents Fail]', code, desc, url);
  });
  // In dev, echo renderer errors to the terminal running `npm run dev`.
  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.webContents.on('console-message', (_e, level, message, line, source) => {
      if (level >= 3) console.error('[renderer]', message, `(${source}:${line})`);
    });
  }

  // The renderer only ever shows bundled pages; open external links in the OS browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (process.env.VITE_DEV_SERVER_URL && url.startsWith(process.env.VITE_DEV_SERVER_URL)) return;
    event.preventDefault();
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  trayManager.init(mainWindow);

  // Close to tray behavior
  mainWindow.on('close', (event) => {
    const settings = getSettings();
    if (settings.minimizeToTray && !(app as any).isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/**
 * `Warframe Trader.exe --selftest-ocr <image> [--out result.json]` parses one
 * image with the packaged OCR pipeline (nothing is saved) and exits. Used to
 * verify a build works fully offline.
 */
async function runOcrSelfTest(imagePath: string): Promise<void> {
  const outIdx = process.argv.indexOf('--out');
  const outFile = outIdx > -1 ? process.argv[outIdx + 1] : undefined;
  let payload: any;
  try {
    const started = Date.now();
    // Call the engine directly so worker failures surface instead of the parser's silent fallback
    const rawText = await recognizeText(path.resolve(imagePath));
    const result = await parseScreenshot(path.resolve(imagePath), { persist: false });
    payload = {
      ok: rawText.length > 0,
      ms: Date.now() - started,
      model: getOcrModelPath(),
      catalogItems: catalog.getItemCount(),
      ocrChars: rawText.length,
      items: result.items.map(i => `${i.name} x${i.quantity}`),
      notes: result.notes
    };
  } catch (err: any) {
    payload = { ok: false, error: String(err?.stack || err) };
  }
  const text = JSON.stringify(payload, null, 2);
  if (outFile) fs.writeFileSync(outFile, text);
  console.log(text);
  await terminateOcr();
  app.exit(payload.ok ? 0 : 1);
}

// Windows groups the taskbar button and notifications under this id, so they show the app's own icon.
app.setAppUserModelId('com.warframetrader.companion');

app.whenReady().then(async () => {
  setKnownFolders({ pictures: app.getPath('pictures'), videos: app.getPath('videos') });
  await initDatabase();
  // AlecaFrame is the only inventory source: clean out screenshot-made data once
  // (after a backup), and never let a screenshot write to the inventory again.
  const migrated = migrateToAlecaInventory();
  if (migrated) console.log(`[Aleca] Inventory now AlecaFrame-only. Backup: ${migrated.backup}. Removed: ${JSON.stringify(migrated.removed)}`);
  lockInventoryToAleca(true);

  const selfTestIdx = process.argv.indexOf('--selftest-ocr');
  if (selfTestIdx > -1) {
    await runOcrSelfTest(process.argv[selfTestIdx + 1]);
    return;
  }

  // `--selftest-capture <folder>`: take one whole-screen capture with the hotkey's code path and exit.
  const captureTestIdx = process.argv.indexOf('--selftest-capture');
  if (captureTestIdx > -1) {
    const folder = process.argv[captureTestIdx + 1];
    try {
      const file = await captureNow({ enabled: true, hotkey: '', target: 'screen', folder });
      fs.writeFileSync(path.join(folder, 'selftest.json'), JSON.stringify({ ok: true, file, bytes: fs.statSync(file).size }));
      app.exit(0);
    } catch (err: any) {
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, 'selftest.json'), JSON.stringify({ ok: false, error: String(err?.stack ?? err) }));
      app.exit(1);
    }
    return;
  }

  setupIpcHandlers();
  await createWindow();

  // Screenshot folders are no longer watched: AlecaFrame is the inventory source.
  screenshotWatcher.onScreenshotParsed(announceScan);

  applyCaptureSettings();

  initAutoUpdates(() => mainWindow);


  sidecarCron.start();
  sidecarCron.subscribe((status) => {
    mainWindow?.webContents.send('cron-status-update', status);
  });

  // Completed in-game trades from Warframe's local EE.log
  eeLogTradeWatcher.onTrades((added) => {
    for (const t of added) {
      applyTradeToInventory(t);
      relayTradeToJoshim(t);
    }
    mainWindow?.webContents.send('trades-updated', added);
    const net = added.reduce((n, t) => n + t.plat, 0);
    trayManager.notify('Trade recorded', `${added.length} trade${added.length === 1 ? '' : 's'} · ${net >= 0 ? '+' : ''}${net}p`, 'trades');
  });
  eeLogTradeWatcher.start();

  // AlecaFrame rewrites its inventory snapshot every time the game syncs, so
  // watching that one file keeps the vault advisor current while you play.
  alecaWatcher.onUpdate((update) => {
    // Every sync rebuilds the inventory from the vault, before the window hears about it.
    try {
      const n = replaceInventory(vaultToInventory(update.vault, {
        find: name => catalog.findExact(name),
        price: (slug, name, rank) => marketClient.getCachedLowestSell(slug, marketRank(name, rank)) || 0
      }));
      console.log(`[Aleca] Inventory rebuilt from AlecaFrame: ${n} rows.`);
    } catch (err) {
      console.error('[Aleca] Could not rebuild the inventory:', err);
    }
    mainWindow?.webContents.send('aleca-vault-updated', update);
    // A poll-triggered sync is the same event as a watch one; only the way we
    // noticed differs, so it should notify just the same.
    if ((update.trigger === 'watch' || update.trigger === 'poll') && update.changes.length) {
      const top = update.changes.filter(c => c.kind !== 'currency').slice(0, 3);
      const line = top.map(c => `${c.delta > 0 ? '+' : ''}${c.delta} ${c.name}`).join(' · ');
      trayManager.notify(
        'Vault updated',
        line || `${update.report.summary.relicCount} relics · ${update.report.summary.platinum}p`,
        'inventory'
      );
    }
  });
  alecaWatcher.setSyncInterval(getSettings().vaultSyncIntervalSeconds);
  alecaWatcher.start();

  // Hourly price-watch report (first run ~2 min after launch)
  watchScheduler.onReport((report) => {
    mainWindow?.webContents.send('watch-report', report);
    trayManager.setAlertCount(report.hits.length);
    const first = report.hits[0];
    trayManager.notify(
      `Price watch: ${report.hits.length} item${report.hits.length === 1 ? '' : 's'} in range`,
      first ? `${first.name} ${first.side === 'SELL' ? 'sells' : 'buys'} at ${first.price}p (target ${first.target}p)` : '',
      'trades'
    );
  });
  watchScheduler.start();
});

app.on('before-quit', () => {
  (app as any).isQuitting = true;
  chatService.cancelAll();
  sidecarCron.stop();
  screenshotWatcher.stop();
  eeLogTradeWatcher.stop();
  unregisterCaptureHotkey();
  watchScheduler.stop();
  flushDatabase();
  terminateOcr();
});

app.on('window-all-closed', () => {
  const settings = getSettings();
  if (!settings.minimizeToTray) {
    app.quit();
  }
});

function writeCapture(prefix: string, data: Buffer): string {
  const capturesDir = path.join(app.getPath('userData'), 'captures');
  fs.mkdirSync(capturesDir, { recursive: true });
  const file = path.join(capturesDir, `${prefix}_${Date.now()}.png`);
  fs.writeFileSync(file, data);
  return file;
}

function listRecentScreenshots(folders: string[], limit: number): string[] {
  const files: { file: string; mtime: number }[] = [];
  for (const folder of folders) {
    try {
      for (const name of fs.readdirSync(folder)) {
        if (!IMAGE_EXTENSIONS.includes(path.extname(name).toLowerCase())) continue;
        const file = path.join(folder, name);
        const stat = fs.statSync(file);
        if (stat.isFile()) files.push({ file, mtime: stat.mtimeMs });
      }
    } catch {
      // folder vanished or unreadable
    }
  }
  return files.sort((a, b) => b.mtime - a.mtime).slice(0, limit).map(f => f.file);
}

/** Sold items leave the vault, bought items join it, so stock stays honest without re-scanning. */
function applyTradeToInventory(trade: TradeRecord) {
  const inventory = getAllInventory();
  // Date the rows a trade changes, so a screenshot taken before it can't undo it.
  const seenAt = (row: InventoryItem) => (row.seenAt && row.seenAt > trade.at ? row.seenAt : trade.at);
  trade.items.forEach((line, idx) => {
    const isOutgoing = trade.kind === 'SELL' || (trade.kind === 'SWAP' && line.plat > 0);
    const isIncoming = trade.kind === 'BUY' || (trade.kind === 'SWAP' && !isOutgoing);
    const lower = line.name.toLowerCase();
    const owned = inventory.find(i => [lower, `${lower} blueprint`].includes(i.name.toLowerCase()) || i.name.toLowerCase() === lower.replace(/\s+blueprint$/, ''));
    if (isOutgoing && owned) {
      const left = owned.quantity - line.quantity;
      if (left <= 0) deleteInventoryItem(owned.id);
      else upsertInventoryItem({ ...owned, quantity: left, seenAt: seenAt(owned), updatedAt: new Date().toISOString() });
    } else if (isIncoming) {
      if (owned) {
        upsertInventoryItem({ ...owned, quantity: owned.quantity + line.quantity, seenAt: seenAt(owned), updatedAt: new Date().toISOString() });
      } else {
        const cat = catalog.findExact(line.name);
        const slug = lower.replace(/[^a-z0-9]+/g, '_');
        upsertInventoryItem({
          id: `inv_${slug}`, name: cat?.name ?? line.name, slug, category: (cat?.category as any) || 'Misc',
          quantity: line.quantity, isMastered: false, requiredMR: cat?.masteryReq || 0, ducatValue: cat?.ducats || 0,
          platPrice: line.quantity ? Math.round(line.plat / line.quantity) : 0, isVaulted: Boolean(cat?.vaulted),
          isTradeable: true, rarity: 'Common', sourceScreenshot: `Trade ${trade.id}#${idx}`, seenAt: trade.at, updatedAt: new Date().toISOString()
        });
      }
    }
  });
}

/** Parts roll up to their Prime set for farming advice. */
const setOf = (name: string) =>
  /\s+set$/i.test(name)
    ? name.replace(/\s+set$/i, '')
    : catalog.findExact(name)?.setName ?? catalog.findExact(name.replace(/\s+blueprint$/i, ''))?.setName;

/** One line describing what a scan changed, e.g. "3 new · 5 updated · 2 older (skipped)". */
function describeMerge(result: ParseResult): string {
  if (result.duplicateOf) return `Already imported ${result.duplicateOf.at.slice(0, 10)} — nothing changed`;
  const m = result.merge;
  if (!m) return `${result.items.length} items read`;
  const parts = [
    m.added.length && `${m.added.length} new`,
    m.updated.length && `${m.updated.length} updated`,
    m.unchanged.length && `${m.unchanged.length} unchanged`,
    m.olderSkipped.length && `${m.olderSkipped.length} kept from a newer screenshot`
  ].filter(Boolean);
  return parts.join(' · ') || 'No items recognised';
}

function announceScan(result: ParseResult, notify = true) {
  mainWindow?.webContents.send('screenshot-parsed', result);
  if (notify) trayManager.notify('Screenshot read', `${describeMerge(result)} — ${path.basename(result.sourceFile)}`, 'inventory');
  relayScanToJoshim(result);
}

/** Pull screenshots you dropped in Discord from the local bot and merge them here (not relayed back). */
let discordPulling = false;
async function pullDiscordScreenshots() {
  if (discordPulling) return;
  discordPulling = true;
  try {
    const files = await fetchDiscordInbox();
    if (!files?.length) return;
    const done: string[] = [];
    for (const { file, at } of files) {
      try {
        // Keep our own copy: the bot deletes its file once acknowledged.
        const local = writeCapture('discord', fs.readFileSync(file));
        const result = await parseScreenshot(local, { source: 'discord', seenAt: at });
        mainWindow?.webContents.send('screenshot-parsed', result);
        done.push(file);
      } catch (err) {
        console.warn(`[Discord inbox] Failed reading ${file}:`, err);
        done.push(file);
      }
    }
    await ackDiscordInbox(done);
    trayManager.notify('Discord screenshots synced', `${done.length} screenshot${done.length === 1 ? '' : 's'} from Discord`, 'inventory');
  } finally {
    discordPulling = false;
  }
}

let captureError: string | null = null;

/** (Re)register the capture hotkey from saved settings. */
function applyCaptureSettings(): string | null {
  const s = getSettings();
  const config = { enabled: s.captureEnabled, hotkey: s.captureHotkey, target: s.captureTarget, folder: s.captureFolder };
  captureError = registerCaptureHotkey(config, () => {
    captureAndRead().catch(err => trayManager.notify('Screenshot failed', String(err?.message ?? err)));
  });
  return captureError;
}

async function captureAndRead(): Promise<ParseResult> {
  const s = getSettings();
  const file = await captureNow({ enabled: true, hotkey: s.captureHotkey, target: s.captureTarget, folder: s.captureFolder }, mainWindow);
  const result = await parseScreenshot(file, { source: 'hotkey' });
  // Show what was read at once, then answer with current market prices (not the cache).
  announceScan(result, false);
  if (result.history) {
    const priced = await refreshScanPrices(result, result.history);
    result.history = priced;
    mainWindow?.webContents.send('scan-priced', priced);
    const label = priced.prices === 'live' ? 'live prices' : 'cached prices (offline)';
    trayManager.notify(`Screenshot read — ${label}`, `${describeValue(priced)}
${describeMerge(result)}`, 'history');
  } else {
    trayManager.notify('Screenshot read', describeMerge(result), 'inventory');
  }
  return result;
}

function getSystemStatus(): SystemStatus {
  const modelPath = getOcrModelPath();
  return {
    ocrEngine: 'Tesseract 5 LSTM (bundled, offline)',
    ocrModelPath: modelPath,
    ocrModelReady: Boolean(modelPath),
    catalogItems: catalog.getItemCount(),
    primeSets: catalog.getPrimeSets().length,
    watchedFolders: screenshotWatcher.getWatchedFolders(),
    detectedFolders: detectScreenshotFolderCandidates(true),
    dataDir: getDataDir(),
    appVersion: app.getVersion()
  };
}

/** Fresh copy of everything the AI chat may read, taken just before each message. */
async function gatherVaultSnapshot(): Promise<VaultSnapshot> {
  const trades = getTrades();
  let aleca: VaultSnapshot['aleca'] = null;
  try {
    const cur = alecaWatcher.current ?? (await alecaWatcher.refresh('manual'));
    if (cur) aleca = { vault: cur.vault, report: cur.report };
  } catch {
    aleca = null;
  }
  return {
    generatedAt: new Date().toISOString(),
    masteryRankSetting: getSettings().playerMasteryRank,
    inventory: getAllInventory(),
    trades,
    tradeStats: computeTradeStats(trades),
    farmTargets: rankFarmTargets(trades, setOf),
    watchers: listWatchers(),
    watchReports: listReports(),
    alerts: getAlerts(),
    scanHistory: getScanHistory(),
    aleca
  };
}

const chatService = new ChatService({
  workspaceDir: () => path.join(path.dirname(getDataDir()), 'ai-chat'),
  gather: gatherVaultSnapshot,
  emit: event => mainWindow?.webContents.send('ai-chat-event', event)
});

function setupIpcHandlers() {
  // AI chat through the CLIs signed in on this PC
  ipcMain.handle('ai-providers', (_, force?: boolean) => detectProviders(chatStore.getPrefs(), Boolean(force)));
  ipcMain.handle('ai-get-prefs', () => chatStore.getPrefs());
  ipcMain.handle('ai-save-prefs', (_, patch: Partial<AiChatPrefs>) => chatStore.savePrefs(patch));
  ipcMain.handle('ai-list-threads', () => chatStore.listThreads());
  ipcMain.handle('ai-get-messages', (_, threadId: string) => chatStore.listMessages(threadId));
  ipcMain.handle('ai-delete-thread', (_, threadId: string) => {
    chatService.cancel(threadId);
    chatStore.deleteThread(threadId);
    return true;
  });
  ipcMain.handle('ai-send', (_, input: { threadId?: string; text: string; provider?: AiProviderId; model?: string; page?: ChatPageContext | null }) => chatService.send(input));
  ipcMain.handle('ai-cancel', (_, threadId: string) => chatService.cancel(threadId));
  ipcMain.handle('ai-open-workspace', () => shell.openPath(path.join(path.dirname(getDataDir()), 'ai-chat')));

  // Inventory
  ipcMain.handle('get-inventory', () => getAllInventory());

  ipcMain.handle('upsert-item', (_, item) => {
    upsertInventoryItem(item);
    return true;
  });

  ipcMain.handle('delete-item', (_, id) => {
    deleteInventoryItem(id);
    return true;
  });

  ipcMain.handle('clear-inventory', () => clearInventory());

  // Trading & Sets
  ipcMain.handle('get-complete-sets', () => tradeAdvisor.getCompleteSetsToSell(getAllInventory()));
  ipcMain.handle('get-mastery-held-sets', () => tradeAdvisor.getSetsKeptForMastery(getAllInventory()));
  ipcMain.handle('get-loose-sales', () => tradeAdvisor.getLooseHighValuePartsToSell(getAllInventory()));
  ipcMain.handle('get-baro-kiosk', () => tradeAdvisor.getBaroKioskChecklist(getAllInventory()));
  ipcMain.handle('get-special-weapons', () => tradeAdvisor.getSpecialTradeableWeapons(getAllInventory()));
  ipcMain.handle('get-relic-synergies', () => catalog.findRelicSynergies(getAllInventory()));

  // Build Solver
  ipcMain.handle('get-build-recommendation', (_, targetName: string, userMR: number) => {
    return buildSolver.solveBuild(targetName, getAllInventory(), userMR);
  });

  // Riven Evaluation
  ipcMain.handle('evaluate-riven-text', (_, text: string) => evaluateRiven(parseRivenText(text)));

  // Riven Workshop: weapon picker, live grading with DE trade stats, and riven-only clipboard OCR
  const rivenMarket = (weaponName: string) => {
    const family = resolveRivenWeapon(weaponName)?.rivenFamily ?? weaponName;
    try {
      if (!deRivenService.getStatsForWeapon(family)) deRivenService.loadFromDatabase();
    } catch { /* no cache yet */ }
    return { rerolled: deRivenService.getStatsForWeapon(family, true), unrolled: deRivenService.getStatsForWeapon(family, false) };
  };
  ipcMain.handle('get-riven-weapons', () => listRivenWeapons());
  ipcMain.handle('get-riven-market', (_, weaponName: string) => rivenMarket(weaponName));
  ipcMain.handle('grade-riven', (_, input: RivenInput) => gradeRiven({ ...input, market: rivenMarket(input.weaponName) }));

  const readRiven = async (filePath: string) => {
    const { text, parsed, others } = await readRivenImage(filePath);
    return { text, parsed, others: others.map(o => `${o.weaponName} ${o.rivenTitle}`) };
  };
  ipcMain.handle('parse-riven-clipboard', async () => {
    const img = clipboard.readImage();
    if (!img.isEmpty()) {
      const filePath = writeCapture('riven', img.toPNG());
      return { success: true, source: 'image', filePath, ...(await readRiven(filePath)) };
    }
    const text = clipboard.readText();
    if (text.trim()) return { success: true, source: 'text', text, parsed: parseRivenText(text) };
    return { success: false, message: 'Clipboard is empty. Copy a Riven screenshot (Win+Shift+S) or its stats text.' };
  });
  ipcMain.handle('parse-riven-image', async (_, base64Data: string) => {
    if (!base64Data) return { success: false, message: 'Empty image.' };
    const filePath = writeCapture('riven', Buffer.from(base64Data, 'base64'));
    return { success: true, source: 'image', filePath, ...(await readRiven(filePath)) };
  });
  ipcMain.handle('parse-riven-text', (_, text: string) => ({ success: true, source: 'text', text, parsed: parseRivenText(text) }));

  // Screenshot ingestion — all parsing runs locally
  ipcMain.handle('parse-screenshot-file', async (_, filePath: string, source: SyncSource = 'drop') => parseScreenshot(filePath, { source }));

  ipcMain.handle('parse-clipboard-image', async () => {
    const img = clipboard.readImage();
    if (img.isEmpty()) {
      return { success: false, message: 'No image on the clipboard. Copy or take a screenshot first.' };
    }
    const tempFile = writeCapture('clipboard', img.toPNG());
    const result = await parseScreenshot(tempFile, { source: 'paste' });
    return { success: true, result, filePath: tempFile };
  });

  ipcMain.handle('parse-screenshot-buffer', async (_, base64Data: string, source: SyncSource = 'paste') => {
    if (!base64Data) {
      return { success: false, message: 'Empty image buffer received.' };
    }
    const tempFile = writeCapture('paste', Buffer.from(base64Data, 'base64'));
    const result = await parseScreenshot(tempFile, { source });
    return { success: true, result, filePath: tempFile };
  });

  ipcMain.handle('select-screenshot-dialog', async () => {
    if (!mainWindow) return { success: false, results: [] };
    const watched = screenshotWatcher.getWatchedFolders();
    const dialogRes = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Warframe screenshots to ingest',
      defaultPath: watched[0] ?? app.getPath('pictures'),
      filters: [{ name: 'Images', extensions: IMAGE_EXTENSIONS.map(e => e.slice(1)) }],
      properties: ['openFile', 'multiSelections']
    });

    if (dialogRes.canceled || !dialogRes.filePaths.length) {
      return { success: false, results: [] };
    }

    const results = [];
    for (const fp of dialogRes.filePaths) {
      results.push(await parseScreenshot(fp, { source: 'files' }));
    }
    return { success: true, count: results.length, results };
  });

  // Re-scan the newest screenshots already sitting in the watched folders
  ipcMain.handle('ingest-recent-screenshots', async (_, limit = 25) => {
    const files = listRecentScreenshots(screenshotWatcher.getWatchedFolders(), Math.max(1, Math.min(100, limit)));
    const results = [];
    for (const f of files) {
      try {
        results.push(await parseScreenshot(f, { source: 'rescan' }));
      } catch (err) {
        console.warn(`Failed parsing screenshot ${f}:`, err);
      }
    }
    return { success: true, count: results.length, scanned: files.length, results };
  });

  // Sync ledger: every screenshot that changed the vault; removing an entry undoes it
  ipcMain.handle('get-sync-ledger', () => getSyncLedger());
  ipcMain.handle('get-scan-history', () => getScanHistory());
  ipcMain.handle('delete-scan-history', (_, id: string) => {
    deleteScanHistory(id);
    return true;
  });
  ipcMain.handle('revert-sync', (_, id: string) => revertSync(id));

  // Trade history & stats (local SQLite; group stats from the local Joshim bot)
  ipcMain.handle('get-trades', () => getTrades());

  ipcMain.handle('log-trade', (_, input: { kind: 'SELL' | 'BUY'; name: string; quantity: number; plat: number; partner?: string; adjustInventory?: boolean }) => {
    const name = catalog.findExact(input.name)?.name ?? input.name;
    const quantity = Math.max(1, Math.round(input.quantity || 1));
    const plat = Math.max(0, Math.round(input.plat || 0));
    const trade: TradeRecord = {
      id: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      at: new Date().toISOString(),
      kind: input.kind,
      partner: input.partner?.trim() || undefined,
      plat: input.kind === 'SELL' ? plat : -plat,
      items: [{ name, quantity, plat }],
      source: 'manual'
    };
    insertTrade(trade);
    if (input.adjustInventory !== false) applyTradeToInventory(trade);
    relayTradeToJoshim(trade);
    return trade;
  });

  ipcMain.handle('delete-trade', (_, id: string) => {
    deleteTrade(id);
    return true;
  });

  ipcMain.handle('import-ee-log', () => ({ added: eeLogTradeWatcher.scan().length, logPath: eeLogTradeWatcher.getLogPath() }));

  ipcMain.handle('get-trade-stats', () => {
    const trades = getTrades();
    return { stats: computeTradeStats(trades), farmTargets: rankFarmTargets(trades, setOf) };
  });

  ipcMain.handle('get-group-stats', async (): Promise<GroupTradeStats> => {
    const squad = await fetchSquadTrades();
    if (!squad) {
      return {
        available: false,
        reason: 'Start the Joshim bot (npm run bot) on this PC to see squad stats.',
        members: [],
        totals: computeTradeStats([]),
        farmTargets: []
      };
    }
    const all = squad.flatMap(m => m.trades);
    return {
      available: true,
      members: squad
        .map(m => ({ member: m.member, stats: computeTradeStats(m.trades) }))
        .sort((a, b) => b.stats.net - a.stats.net),
      totals: computeTradeStats(all),
      farmTargets: rankFarmTargets(all, setOf)
    };
  });

  // Price insight (24h median, trend, suggested prices) and price watchers
  ipcMain.handle('get-price-insight', (_, name: string, opts?: { force?: boolean; rank?: number }) => getPriceInsight(name, opts));
  ipcMain.handle('list-watchers', () => listWatchers());
  ipcMain.handle('add-watcher', async (_, input: AddWatcherInput) => {
    const w = addWatcher(input);
    // Price it straight away so the card isn't empty until the next hourly run.
    const insight = await getPriceInsight(w.name, { rank: w.rank });
    return (insight && attachInsight(w.id, insight)) || w;
  });
  ipcMain.handle('update-watcher', async (_, id: string, patch) => {
    const w = updateWatcher(id, patch);
    // A different rank is a different market: re-price it now.
    if (w && patch && 'rank' in patch) {
      const insight = await getPriceInsight(w.name, { rank: w.rank });
      return (insight && attachInsight(w.id, insight)) || w;
    }
    return w;
  });
  ipcMain.handle('remove-watcher', (_, id: string) => {
    removeWatcher(id);
    return true;
  });
  ipcMain.handle('run-watch-report-now', () => watchScheduler.run());
  ipcMain.handle('get-watch-reports', () => listReports());

  // Explore & search (bundled catalog + local price cache)
  ipcMain.handle('get-browse-index', () => catalog.getBrowseIndex());

  // Auto-update (GitHub Releases feed; see build.publish in package.json)
  ipcMain.handle('get-update-status', () => getUpdateStatus());
  ipcMain.handle('check-for-update', () => checkForUpdates());
  ipcMain.handle('install-update', () => installUpdate());
  ipcMain.handle('get-item-details', (_, name: string) =>
    catalog.getItemDetails(name, getAllInventory(), slug => marketClient.getCachedLowestSell(slug))
  );

  // Local system discovery
  ipcMain.handle('get-system-status', () => getSystemStatus());
  ipcMain.handle('detect-screenshot-folders', () => detectScreenshotFolderCandidates(true));

  ipcMain.handle('pick-folder', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose a screenshot folder to watch',
      defaultPath: app.getPath('pictures'),
      properties: ['openDirectory']
    });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });

  ipcMain.handle('open-path', (_, target: string) => {
    if (typeof target === 'string' && fs.existsSync(target)) shell.openPath(target);
    return true;
  });

  // Sidecar & CRON
  ipcMain.handle('get-cron-status', () => sidecarCron.getStatus());

  ipcMain.handle('force-market-sync', async () => {
    await sidecarCron.triggerPoll();
    return sidecarCron.getStatus();
  });

  // Explicit, user-triggered price refresh for every tradeable item
  ipcMain.handle('sync-all-live-prices', async () => {
    const tradeable = getAllInventory().filter(i => i.isTradeable && i.slug);
    let updated = 0;
    for (const item of tradeable) {
      const orders = await marketClient.getItemOrders(item.slug, true, marketRank(item.name, item.rank));
      if (orders && orders.lowestSellPrice > 0) {
        upsertInventoryItem({ ...item, platPrice: orders.lowestSellPrice, updatedAt: new Date().toISOString() });
        updated++;
      }
    }
    const primeSets = catalog.evaluatePrimeSets(getAllInventory()).filter(s => s.isComplete);
    for (const set of primeSets) {
      await marketClient.getItemOrders(`${set.slug}_set`, true);
    }
    return { success: true, count: updated };
  });

  ipcMain.handle('sync-item-price', async (_, slug: string, rank?: number) => {
    const r = marketRank(slug, rank);
    const orders = await marketClient.getItemOrders(slug, true, r);
    if (orders && orders.lowestSellPrice > 0) {
      const item = getAllInventory().find(i => i.slug === slug && (r === undefined || (i.rank ?? 0) === r));
      if (item) {
        upsertInventoryItem({ ...item, platPrice: orders.lowestSellPrice, updatedAt: new Date().toISOString() });
      }
    }
    return orders;
  });

  ipcMain.handle('toggle-cron', (_, start: boolean) => {
    if (start) sidecarCron.start();
    else sidecarCron.stop();
    return sidecarCron.getStatus();
  });

  // Alerts & Settings
  ipcMain.handle('get-alerts', () => getAlerts());
  ipcMain.handle('get-settings', () => getSettings());

  ipcMain.handle('save-settings', (_, newSettings) => {
    saveSettings(newSettings);
    if (newSettings.screenshotFolders) {
      screenshotWatcher.updateWatchedFolders(newSettings.screenshotFolders);
    }
    if (['captureEnabled', 'captureHotkey', 'captureTarget', 'captureFolder'].some(k => k in newSettings)) {
      applyCaptureSettings();
    }
    if ('vaultSyncIntervalSeconds' in newSettings) {
      alecaWatcher.setSyncInterval(newSettings.vaultSyncIntervalSeconds);
    }
    return getSettings();
  });

  ipcMain.handle('get-setup-status', (): SetupStatus => {
    const settings = getSettings();
    const logPath = eeLogTradeWatcher.getLogPath();
    return {
      hasScreenshotFolder: settings.screenshotFolders.length > 0,
      captureEnabled: settings.captureEnabled && !captureError,
      eeLogFound: Boolean(logPath && fs.existsSync(logPath)),
      priceSyncRunning: sidecarCron.getStatus().isRunning,
      ...getSetupCounts()
    };
  });

  // AlecaFrame vault advisor
  ipcMain.handle('aleca-status', () => alecaWatcher.status);
  ipcMain.handle('aleca-get-report', async () => alecaWatcher.current ?? (await alecaWatcher.refresh('manual')));
  ipcMain.handle('aleca-refresh', async () => alecaWatcher.refresh('manual'));
  ipcMain.handle('aleca-check', () => checkAleca());

  // Screenshot hotkey
  ipcMain.handle('get-capture-status', () => ({ error: captureError }));
  ipcMain.handle('capture-now', async () => {
    try {
      const result = await captureAndRead();
      return { success: true, result, summary: describeMerge(result) };
    } catch (err: any) {
      return { success: false, message: String(err?.message ?? err) };
    }
  });
  // While the user records a new combination, the old one must not fire.
  ipcMain.handle('pause-capture-hotkey', () => unregisterCaptureHotkey());
  ipcMain.handle('resume-capture-hotkey', () => applyCaptureSettings());
}

import initSqlJs, { Database as SqlJsDatabase } from 'sql.js';
import fs from 'fs';
import path from 'path';
import { detectScreenshotFolders, picturesFolder } from '../system/screenshot_folders';
import type { InventoryItem, AppSettings, NotificationAlert, SyncLedgerEntry, ScanHistoryEntry, ProcessedScreen } from '@shared/types';
import type { TradeRecord } from '@shared/trades';

let dbInstance: SqlJsDatabase | null = null;
let dbPath: string = '';

function resolveDataDir(override?: string): string {
  if (override) {
    fs.mkdirSync(override, { recursive: true });
    return override;
  }
  try {
    const appData = process.env.APPDATA || (
      process.platform === 'darwin'
        ? path.join(process.env.HOME || '', 'Library', 'Application Support')
        : path.join(process.env.HOME || '', '.config')
    );
    const targetDir = path.join(appData, 'warframe-trader', 'data');
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    return targetDir;
  } catch {
    const fallback = path.join(process.cwd(), 'data');
    if (!fs.existsSync(fallback)) {
      fs.mkdirSync(fallback, { recursive: true });
    }
    return fallback;
  }
}

export interface InitDatabaseOptions {
  /** Store the vault somewhere other than the desktop app's AppData folder. */
  dataDir?: string;
}

export async function initDatabase(options: InitDatabaseOptions = {}): Promise<SqlJsDatabase> {
  if (dbInstance) return dbInstance;

  const SQL = await initSqlJs();
  const dataDir = resolveDataDir(options.dataDir);
  dbPath = path.join(dataDir, 'vault.sqlite');

  if (fs.existsSync(dbPath)) {
    try {
      const fileBuffer = fs.readFileSync(dbPath);
      dbInstance = new SQL.Database(fileBuffer);
    } catch {
      dbInstance = new SQL.Database();
    }
  } else {
    dbInstance = new SQL.Database();
  }

  // Create tables if not exist
  dbInstance.run(`
    CREATE TABLE IF NOT EXISTS inventory (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      rank INTEGER DEFAULT NULL,
      is_mastered INTEGER NOT NULL DEFAULT 0,
      required_mr INTEGER NOT NULL DEFAULT 0,
      ducat_value INTEGER DEFAULT 0,
      plat_price REAL DEFAULT 0,
      is_vaulted INTEGER DEFAULT 0,
      is_tradeable INTEGER DEFAULT 1,
      rarity TEXT DEFAULT 'Common',
      source_screenshot TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mastery_vault (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      category TEXT NOT NULL,
      reserved_copies INTEGER NOT NULL DEFAULT 1,
      is_crafted INTEGER DEFAULT 0,
      components_held TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS market_cache (
      slug TEXT PRIMARY KEY,
      lowest_sell REAL DEFAULT 0,
      highest_buy REAL DEFAULT 0,
      median_48h REAL DEFAULT 0,
      volume_48h INTEGER DEFAULT 0,
      ducat_ratio REAL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS de_rivens_cache (
      compatibility TEXT,
      rerolled INTEGER,
      avg_plat REAL,
      min_plat REAL,
      max_plat REAL,
      stddev REAL,
      pop REAL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (compatibility, rerolled)
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL,
      target_slug TEXT,
      timestamp TEXT NOT NULL,
      is_read INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS trades (
      id TEXT PRIMARY KEY,
      at TEXT NOT NULL,
      kind TEXT NOT NULL,
      partner TEXT,
      plat INTEGER NOT NULL DEFAULT 0,
      items TEXT NOT NULL,
      source TEXT NOT NULL,
      source_key TEXT UNIQUE
    );
    CREATE INDEX IF NOT EXISTS idx_trades_at ON trades(at);

    CREATE TABLE IF NOT EXISTS sync_ledger (
      id TEXT PRIMARY KEY,
      at TEXT NOT NULL,
      source TEXT NOT NULL,
      source_file TEXT NOT NULL,
      changes TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sync_ledger_at ON sync_ledger(at);

    CREATE TABLE IF NOT EXISTS scan_history (
      id TEXT PRIMARY KEY,
      at TEXT NOT NULL,
      entry TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_scan_history_at ON scan_history(at);

    CREATE TABLE IF NOT EXISTS processed_screens (
      hash TEXT PRIMARY KEY,
      at TEXT NOT NULL,
      seen_at TEXT NOT NULL,
      source_file TEXT NOT NULL,
      ledger_id TEXT,
      result TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_processed_screens_ledger ON processed_screens(ledger_id);
  `);

  // Migration: when the screenshot that last set each row was taken (older scans never overwrite newer ones).
  const invCols = dbInstance.exec('PRAGMA table_info(inventory)');
  if (invCols.length && !invCols[0].values.some(r => r[1] === 'seen_at')) {
    dbInstance.run('ALTER TABLE inventory ADD COLUMN seen_at TEXT');
  }

  flushDatabase();
  return dbInstance;
}

let persistTimer: NodeJS.Timeout | null = null;

/**
 * sql.js keeps the whole database in memory and exporting it rewrites the
 * entire file, so coalesce bursts of writes (e.g. one per parsed item).
 */
export function persistDatabase(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(flushDatabase, 250);
}

export function flushDatabase(): void {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (!dbInstance || !dbPath) return;
  try {
    const data = dbInstance.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(dbPath, buffer);
  } catch (err) {
    console.error('Failed to persist SQLite database to disk:', err);
  }
}

export function getDataDir(): string {
  return dbPath ? path.dirname(dbPath) : resolveDataDir();
}

export function countMarketCache(): number {
  if (!dbInstance) return 0;
  const res = dbInstance.exec('SELECT count(*) FROM market_cache');
  return res.length ? Number(res[0].values[0][0]) : 0;
}

export function getDatabase(): SqlJsDatabase {
  if (!dbInstance) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return dbInstance;
}

// Helper methods for Inventory
export function getAllInventory(): InventoryItem[] {
  const db = getDatabase();
  const res = db.exec('SELECT * FROM inventory ORDER BY name ASC');
  if (!res.length || !res[0].values) return [];
  
  const cols = res[0].columns;
  return res[0].values.map(row => {
    const item: any = {};
    cols.forEach((col, idx) => {
      item[col] = row[idx];
    });
    return {
      id: item.id,
      name: item.name,
      slug: item.slug,
      category: item.category,
      quantity: Number(item.quantity),
      rank: item.rank !== null ? Number(item.rank) : undefined,
      isMastered: Boolean(item.is_mastered),
      requiredMR: Number(item.required_mr),
      ducatValue: Number(item.ducat_value || 0),
      platPrice: Number(item.plat_price || 0),
      isVaulted: Boolean(item.is_vaulted),
      isTradeable: Boolean(item.is_tradeable),
      rarity: item.rarity,
      sourceScreenshot: item.source_screenshot,
      updatedAt: item.updated_at,
      seenAt: item.seen_at || undefined,
    };
  });
}

export function upsertInventoryItem(item: InventoryItem): void {
  const db = getDatabase();
  const slug = item.slug || item.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const itemId = item.id || `inv_${slug}${item.rank !== undefined ? `_${item.rank}` : ''}`;
  const category = item.category || 'Primary';
  const quantity = typeof item.quantity === 'number' ? item.quantity : 1;
  const rank = typeof item.rank === 'number' ? item.rank : null;
  const isMastered = item.isMastered ? 1 : 0;
  const requiredMR = typeof item.requiredMR === 'number' ? item.requiredMR : 0;
  const ducatValue = typeof item.ducatValue === 'number' ? item.ducatValue : 0;
  const platPrice = typeof item.platPrice === 'number' ? item.platPrice : 0;
  const isVaulted = item.isVaulted ? 1 : 0;
  const isTradeable = item.isTradeable !== false ? 1 : 0;
  const rarity = item.rarity || 'Common';
  const sourceScreenshot = item.sourceScreenshot || null;
  const updatedAt = item.updatedAt || new Date().toISOString();
  const seenAt = item.seenAt || null;

  db.run(`
    INSERT INTO inventory (id, name, slug, category, quantity, rank, is_mastered, required_mr, ducat_value, plat_price, is_vaulted, is_tradeable, rarity, source_screenshot, updated_at, seen_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      quantity = excluded.quantity,
      rank = excluded.rank,
      is_mastered = CASE WHEN excluded.is_mastered = 1 THEN 1 ELSE inventory.is_mastered END,
      ducat_value = excluded.ducat_value,
      plat_price = excluded.plat_price,
      source_screenshot = COALESCE(excluded.source_screenshot, inventory.source_screenshot),
      seen_at = COALESCE(excluded.seen_at, inventory.seen_at),
      updated_at = excluded.updated_at;
  `, [
    itemId,
    item.name,
    slug,
    category,
    quantity,
    rank,
    isMastered,
    requiredMR,
    ducatValue,
    platPrice,
    isVaulted,
    isTradeable,
    rarity,
    sourceScreenshot,
    updatedAt,
    seenAt
  ]);
  persistDatabase();
}

export function deleteInventoryItem(id: string): void {
  const db = getDatabase();
  db.run('DELETE FROM inventory WHERE id = ?', [id]);
  persistDatabase();
}

/**
 * Replace the whole inventory with these rows in one go (AlecaFrame is the
 * only source, so each sync is the complete picture). Returns the row count.
 */
export function replaceInventory(items: InventoryItem[]): number {
  const db = getDatabase();
  db.run('BEGIN');
  try {
    db.run('DELETE FROM inventory');
    for (const item of items) upsertInventoryItem(item);
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
  persistDatabase();
  return items.length;
}

/**
 * One-time switch from screenshot-read inventory to AlecaFrame only: back the
 * database up next to itself, then drop everything the screenshot reader made
 * (inventory, its sync history, scan history, processed-screenshot list,
 * mastery reservations). Trades, price watches, chats and settings stay.
 * Returns the backup path, or null when the switch was already done.
 */
export function migrateToAlecaInventory(): { backup: string; removed: Record<string, number> } | null {
  const db = getDatabase();
  const flag = db.exec("SELECT value FROM settings WHERE key = 'inventorySource'");
  if (flag.length && String(flag[0].values[0][0]) === 'aleca') return null;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(path.dirname(dbPath), `vault.backup-before-aleca-only-${stamp}.sqlite`);
  // Back up exactly what is in memory now, before a single row goes.
  fs.writeFileSync(backup, Buffer.from(db.export()));

  const removed: Record<string, number> = {};
  for (const table of ['inventory', 'sync_ledger', 'scan_history', 'processed_screens', 'mastery_vault']) {
    const res = db.exec(`SELECT count(*) FROM ${table}`);
    removed[table] = res.length ? Number(res[0].values[0][0]) : 0;
    db.run(`DELETE FROM ${table}`);
  }
  db.run("INSERT INTO settings (key, value) VALUES ('inventorySource', 'aleca') ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  flushDatabase();
  return { backup, removed };
}

/** Wipe every inventory item plus the sync history (its reverts would no longer make sense). */
export function clearInventory(): number {
  const db = getDatabase();
  const res = db.exec('SELECT count(*) FROM inventory');
  const count = res.length ? Number(res[0].values[0][0]) : 0;
  db.run('DELETE FROM inventory');
  db.run('DELETE FROM sync_ledger');
  db.run('DELETE FROM processed_screens');
  flushDatabase();
  return count;
}

export { detectScreenshotFolders };

// Settings Helpers

export const DEFAULT_CAPTURE_HOTKEY = 'Ctrl+Shift+F12';

/** Where the app's own captures go: Pictures\\Warframe Trader (the Windows Pictures folder, OneDrive-aware). */
function defaultCaptureFolder(): string {
  return path.join(picturesFolder(), 'Warframe Trader');
}
export function getSettings(): AppSettings {
  const db = getDatabase();
  const res = db.exec('SELECT key, value FROM settings');
  const detectedFolders = detectScreenshotFolders();
  const defaults: AppSettings = {
    screenshotFolders: detectedFolders,
    pollIntervalMinutes: 10,
    vaultSyncIntervalSeconds: 60,
    playerMasteryRank: 16,
    audioCuesEnabled: true,
    minimizeToTray: true,
    autoOrganizeInventory: true,
    captureEnabled: true,
    captureHotkey: DEFAULT_CAPTURE_HOTKEY,
    captureTarget: 'warframe',
    captureFolder: defaultCaptureFolder(),
    onboardingCompleted: false,
    onboardingSkipped: []
  };

  if (!res.length || !res[0].values) return defaults;

  const dict: Record<string, string> = {};
  res[0].values.forEach(row => {
    dict[String(row[0])] = String(row[1]);
  });

  return {
    screenshotFolders: dict.screenshotFolders ? JSON.parse(dict.screenshotFolders) : defaults.screenshotFolders,
    pollIntervalMinutes: dict.pollIntervalMinutes ? Number(dict.pollIntervalMinutes) : defaults.pollIntervalMinutes,
    // '0' is a real choice here (sweep off), so only an absent key takes the default.
    vaultSyncIntervalSeconds:
      dict.vaultSyncIntervalSeconds === undefined ? defaults.vaultSyncIntervalSeconds : Number(dict.vaultSyncIntervalSeconds) || 0,
    playerMasteryRank: dict.playerMasteryRank ? Number(dict.playerMasteryRank) : defaults.playerMasteryRank,
    audioCuesEnabled: dict.audioCuesEnabled !== 'false',
    minimizeToTray: dict.minimizeToTray !== 'false',
    autoOrganizeInventory: dict.autoOrganizeInventory !== 'false',
    captureEnabled: dict.captureEnabled !== 'false',
    captureHotkey: dict.captureHotkey ?? defaults.captureHotkey,
    captureTarget: dict.captureTarget === 'screen' ? 'screen' : 'warframe',
    captureFolder: dict.captureFolder || defaults.captureFolder,
    onboardingCompleted: dict.onboardingCompleted === 'true',
    onboardingSkipped: dict.onboardingSkipped ? JSON.parse(dict.onboardingSkipped) : []
  };
}

/** Screenshot-imported inventory counted per setup-guide step (manually added items have no source_screenshot). */
export function getSetupCounts() {
  const db = getDatabase();
  const res = db.exec(`
    SELECT
      SUM(CASE WHEN category = 'Prime Parts' OR (name LIKE '%Prime%' AND category NOT IN ('Relics', 'Mods', 'Arcanes', 'Riven')) THEN 1 ELSE 0 END),
      SUM(CASE WHEN name LIKE '%Blueprint%' THEN 1 ELSE 0 END),
      SUM(CASE WHEN category = 'Relics' THEN 1 ELSE 0 END),
      SUM(CASE WHEN category IN ('Mods', 'Arcanes') THEN 1 ELSE 0 END),
      SUM(CASE WHEN category IN ('Warframes', 'Primary', 'Secondary', 'Melee', 'Sentinels') AND name NOT LIKE '%Blueprint%' THEN 1 ELSE 0 END),
      SUM(CASE WHEN category = 'Riven' THEN 1 ELSE 0 END)
    FROM inventory WHERE source_screenshot IS NOT NULL AND source_screenshot != ''`);
  const row = res[0]?.values[0] ?? [];
  const n = (i: number) => Number(row[i] ?? 0);
  const mr = db.exec("SELECT 1 FROM settings WHERE key = 'playerMasteryRank'");
  return {
    primeParts: n(0), blueprints: n(1), relics: n(2), mods: n(3), gear: n(4), rivens: n(5),
    masteryRankSet: Boolean(mr.length && mr[0].values.length)
  };
}

export function saveSettings(settings: Partial<AppSettings>): void {
  const db = getDatabase();
  Object.entries(settings).forEach(([k, v]) => {
    const valStr = typeof v === 'object' ? JSON.stringify(v) : String(v);
    db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [k, valStr]);
  });
  persistDatabase();
}

// Alerts Helpers
export function getAlerts(): NotificationAlert[] {
  const db = getDatabase();
  const res = db.exec('SELECT * FROM alerts ORDER BY timestamp DESC LIMIT 50');
  if (!res.length || !res[0].values) return [];
  const cols = res[0].columns;
  return res[0].values.map(row => {
    const a: any = {};
    cols.forEach((col, idx) => { a[col] = row[idx]; });
    return {
      id: a.id,
      title: a.title,
      message: a.message,
      type: a.type,
      targetSlug: a.target_slug,
      timestamp: a.timestamp,
      isRead: Boolean(a.is_read)
    };
  });
}

export function insertAlert(alert: NotificationAlert): void {
  const db = getDatabase();
  db.run(
    'INSERT OR REPLACE INTO alerts (id, title, message, type, target_slug, timestamp, is_read) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [alert.id, alert.title, alert.message, alert.type, alert.targetSlug || null, alert.timestamp, alert.isRead ? 1 : 0]
  );
  persistDatabase();
}

// Trade history helpers

/** Returns false when a trade with the same source_key was already stored. */
export function insertTrade(trade: TradeRecord): boolean {
  const db = getDatabase();
  if (trade.sourceKey) {
    const dup = db.exec('SELECT 1 FROM trades WHERE source_key = ?', [trade.sourceKey]);
    if (dup.length && dup[0].values.length) return false;
  }
  db.run(
    'INSERT OR REPLACE INTO trades (id, at, kind, partner, plat, items, source, source_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [trade.id, trade.at, trade.kind, trade.partner || null, Math.round(trade.plat), JSON.stringify(trade.items), trade.source, trade.sourceKey || null]
  );
  persistDatabase();
  return true;
}

export function getTrades(limit = 5000): TradeRecord[] {
  const db = getDatabase();
  const res = db.exec("SELECT id, at, kind, partner, plat, items, source, source_key FROM trades WHERE kind != 'DELETED' ORDER BY at DESC LIMIT ?", [limit]);
  if (!res.length) return [];
  return res[0].values.map(([id, at, kind, partner, plat, items, source, sourceKey]) => ({
    id: String(id),
    at: String(at),
    kind: kind as TradeRecord['kind'],
    partner: partner ? String(partner) : undefined,
    plat: Number(plat),
    items: JSON.parse(String(items)),
    source: source as TradeRecord['source'],
    sourceKey: sourceKey ? String(sourceKey) : undefined
  }));
}

export function deleteTrade(id: string): void {
  // Auto-imported trades keep a tombstone so the next EE.log scan doesn't bring them back.
  getDatabase().run("UPDATE trades SET kind = 'DELETED' WHERE id = ? AND source_key IS NOT NULL", [id]);
  getDatabase().run('DELETE FROM trades WHERE id = ? AND source_key IS NULL', [id]);
  persistDatabase();
}

// Sync ledger: every screenshot that changed the vault, with each row's before/after so it can be undone.

export function insertSyncEntry(entry: SyncLedgerEntry): void {
  getDatabase().run(
    'INSERT INTO sync_ledger (id, at, source, source_file, changes) VALUES (?, ?, ?, ?, ?)',
    [entry.id, entry.at, entry.source, entry.sourceFile, JSON.stringify(entry.changes)]
  );
  // Keep the newest 500.
  getDatabase().run('DELETE FROM sync_ledger WHERE id NOT IN (SELECT id FROM sync_ledger ORDER BY at DESC LIMIT 500)');
  persistDatabase();
}

export function getSyncLedger(limit = 200): SyncLedgerEntry[] {
  const res = getDatabase().exec('SELECT id, at, source, source_file, changes FROM sync_ledger ORDER BY at DESC LIMIT ?', [limit]);
  if (!res.length) return [];
  return res[0].values.map(([id, at, source, sourceFile, changes]) => {
    const list = JSON.parse(String(changes)) as SyncLedgerEntry['changes'];
    return {
      id: String(id),
      at: String(at),
      source: source as SyncLedgerEntry['source'],
      sourceFile: String(sourceFile),
      added: list.filter(c => !c.before).length,
      updated: list.filter(c => c.before).length,
      changes: list
    };
  });
}

// Scan history: every screenshot read and its prices, re-saved when live prices arrive.

export function saveScanHistory(entry: ScanHistoryEntry): void {
  const db = getDatabase();
  db.run(
    'INSERT INTO scan_history (id, at, entry) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET entry = excluded.entry',
    [entry.id, entry.at, JSON.stringify(entry)]
  );
  // Keep the newest 500.
  db.run('DELETE FROM scan_history WHERE id NOT IN (SELECT id FROM scan_history ORDER BY at DESC LIMIT 500)');
  persistDatabase();
}

export function getScanHistory(limit = 200): ScanHistoryEntry[] {
  const res = getDatabase().exec('SELECT entry FROM scan_history ORDER BY at DESC LIMIT ?', [limit]);
  if (!res.length) return [];
  return res[0].values.map(([entry]) => JSON.parse(String(entry)) as ScanHistoryEntry);
}

export function deleteScanHistory(id: string): void {
  getDatabase().run('DELETE FROM scan_history WHERE id = ?', [id]);
  persistDatabase();
}

export function deleteSyncEntry(id: string): void {
  getDatabase().run('DELETE FROM sync_ledger WHERE id = ?', [id]);
  persistDatabase();
}

// Processed screens: every image already read, keyed by a hash of its pixels, so the same picture is never read twice.

export function getProcessedScreen(hash: string): ProcessedScreen | undefined {
  const res = getDatabase().exec('SELECT hash, at, seen_at, source_file, ledger_id, result FROM processed_screens WHERE hash = ?', [hash]);
  if (!res.length) return undefined;
  const [h, at, seenAt, sourceFile, ledgerId, result] = res[0].values[0];
  return {
    hash: String(h), at: String(at), seenAt: String(seenAt), sourceFile: String(sourceFile),
    ledgerId: ledgerId ? String(ledgerId) : undefined, result: JSON.parse(String(result))
  };
}

export function saveProcessedScreen(entry: ProcessedScreen): void {
  const db = getDatabase();
  db.run(
    'INSERT OR REPLACE INTO processed_screens (hash, at, seen_at, source_file, ledger_id, result) VALUES (?, ?, ?, ?, ?, ?)',
    [entry.hash, entry.at, entry.seenAt, entry.sourceFile, entry.ledgerId ?? null, JSON.stringify(entry.result)]
  );
  // Keep the newest 2000.
  db.run('DELETE FROM processed_screens WHERE hash NOT IN (SELECT hash FROM processed_screens ORDER BY at DESC LIMIT 2000)');
  persistDatabase();
}

/** An undone sync forgets its screenshot, so importing it again reads it again. */
export function forgetProcessedScreensForLedger(ledgerId: string): void {
  getDatabase().run('DELETE FROM processed_screens WHERE ledger_id = ?', [ledgerId]);
  persistDatabase();
}

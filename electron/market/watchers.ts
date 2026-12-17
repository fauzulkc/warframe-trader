import { getDatabase, persistDatabase, insertAlert } from '../db/database';
import { getPriceInsight, toItemSlug } from './insights';
import { marketRank } from './item_rank';
import { watcherHit, type PriceInsight, type PriceWatcher, type WatchReport, type WatchSide } from '@shared/pricing';

const HOUR = 60 * 60 * 1000;
const FIRST_RUN_DELAY = 2 * 60 * 1000;

let ready = false;
function ensureTables() {
  if (ready) return;
  getDatabase().run(`
    CREATE TABLE IF NOT EXISTS price_watchers (
      id TEXT PRIMARY KEY,
      json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS watch_reports (
      id TEXT PRIMARY KEY,
      at TEXT NOT NULL,
      json TEXT NOT NULL
    );
  `);
  ready = true;
}

function rows<T>(sql: string, params: any[] = []): T[] {
  ensureTables();
  const res = getDatabase().exec(sql, params);
  if (!res.length) return [];
  return res[0].values.map(v => JSON.parse(String(v[0])) as T);
}

function save(w: PriceWatcher) {
  ensureTables();
  getDatabase().run(
    'INSERT INTO price_watchers (id, json, created_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json',
    [w.id, JSON.stringify(w), w.createdAt]
  );
  persistDatabase();
}

export function listWatchers(): PriceWatcher[] {
  return rows<PriceWatcher>('SELECT json FROM price_watchers ORDER BY created_at DESC');
}

export interface AddWatcherInput {
  name: string;
  side: WatchSide;
  target: number;
  marginPct?: number;
  rank?: number;
}

export function addWatcher(input: AddWatcherInput): PriceWatcher {
  const slug = toItemSlug(input.name);
  const rank = marketRank(input.name, input.rank);
  // One watcher per item + side + rank: re-adding updates the target instead.
  const existing = listWatchers().find(w => w.slug === slug && w.side === input.side && w.rank === rank);
  const watcher: PriceWatcher = {
    ...(existing ?? { id: `watch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, createdAt: new Date().toISOString() }),
    name: input.name,
    slug,
    rank,
    side: input.side,
    target: Math.max(1, Math.round(input.target)),
    marginPct: Math.max(0, Math.min(50, input.marginPct ?? existing?.marginPct ?? 5)),
    enabled: true
  } as PriceWatcher;
  save(watcher);
  return watcher;
}

export function updateWatcher(id: string, patch: Partial<Pick<PriceWatcher, 'target' | 'marginPct' | 'enabled' | 'side' | 'rank'>>): PriceWatcher | null {
  const w = listWatchers().find(x => x.id === id);
  if (!w) return null;
  const next: PriceWatcher = {
    ...w,
    ...patch,
    target: patch.target !== undefined ? Math.max(1, Math.round(patch.target)) : w.target,
    marginPct: patch.marginPct !== undefined ? Math.max(0, Math.min(50, patch.marginPct)) : w.marginPct
  };
  save(next);
  return next;
}

/** Store the latest market view on a watcher (shown on its card). */
export function attachInsight(id: string, insight: PriceInsight): PriceWatcher | null {
  const w = listWatchers().find(x => x.id === id);
  if (!w) return null;
  const next = { ...w, lastInsight: insight, lastCheckedAt: insight.updatedAt };
  save(next);
  return next;
}

export function removeWatcher(id: string): void {
  ensureTables();
  getDatabase().run('DELETE FROM price_watchers WHERE id = ?', [id]);
  persistDatabase();
}

export function listReports(limit = 24): WatchReport[] {
  return rows<WatchReport>('SELECT json FROM watch_reports ORDER BY at DESC LIMIT ?', [limit]);
}

type ReportListener = (report: WatchReport) => void;

class WatchScheduler {
  private timer: NodeJS.Timeout | null = null;
  private firstRun: NodeJS.Timeout | null = null;
  private running: Promise<WatchReport> | null = null;
  private listeners = new Set<ReportListener>();

  public start() {
    this.stop();
    this.firstRun = setTimeout(() => this.run(), FIRST_RUN_DELAY);
    this.timer = setInterval(() => this.run(), HOUR);
  }

  public stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.firstRun) clearTimeout(this.firstRun);
    this.timer = this.firstRun = null;
  }

  public onReport(cb: ReportListener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /**
   * Re-price every enabled watcher with fresh market data, then store a report.
   * Listeners (tray, renderer) only hear about it when something is in range.
   */
  public run(): Promise<WatchReport> {
    if (this.running) return this.running;
    this.running = (async () => {
      const watchers = listWatchers().filter(w => w.enabled);
      const hits = [];
      for (const w of watchers) {
        const insight = await getPriceInsight(w.name, { force: true, rank: w.rank });
        if (!insight) continue;
        attachInsight(w.id, insight);
        const hit = watcherHit(w, insight);
        if (hit) hits.push(hit);
      }
      const report: WatchReport = { id: `report_${Date.now()}`, at: new Date().toISOString(), checked: watchers.length, hits };
      ensureTables();
      const db = getDatabase();
      db.run('INSERT INTO watch_reports (id, at, json) VALUES (?, ?, ?)', [report.id, report.at, JSON.stringify(report)]);
      // Keep two days of hourly reports.
      db.run("DELETE FROM watch_reports WHERE at < ?", [new Date(Date.now() - 48 * HOUR).toISOString()]);
      persistDatabase();

      if (hits.length) {
        insertAlert({
          id: `alert_watch_${Date.now()}`,
          title: `Price watch: ${hits.length} item${hits.length === 1 ? '' : 's'} in range`,
          message: hits.slice(0, 4).map(h => `${h.name} ${h.side === 'SELL' ? 'sells' : 'buys'} at ${h.price}p (target ${h.target}p)`).join(', '),
          type: 'PRICE_SURGE',
          timestamp: report.at,
          isRead: false
        });
        this.listeners.forEach(l => l(report));
      }
      return report;
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }
}

export const watchScheduler = new WatchScheduler();

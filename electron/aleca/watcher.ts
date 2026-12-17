// Keeps the advisor current while the game is running.
//
// AlecaFrame rewrites lastData.dat every time Warframe syncs inventory — after a
// mission, a trade, cracking relics, buying from Baro. Watching that one file is
// therefore the cheapest possible "the account changed" signal: no polling the
// game, no screenshots, no API calls.
import chokidar, { type FSWatcher } from 'chokidar';
import fs from 'fs';
import { lastDataPath, checkAleca } from './paths';
import { readSnapshot } from './decrypt';
import { buildVault } from './vault';
import { loadPrices } from './prices';
import { buildReport } from './advisor';
import { activitySinceSnapshot, eeLogPath } from './game_log';
import type { AdvisorReport, AlecaVault } from '../../shared/aleca';

export interface VaultUpdate {
  vault: AlecaVault;
  report: AdvisorReport;
  /** What moved since the last snapshot this process saw. */
  changes: VaultChange[];
  /**
   * 'watch' when the snapshot changed under us, 'manual' when something asked,
   * 'poll' when the interval sweep noticed a snapshot the file watcher missed,
   * 'log' when only the game log moved — the account may have changed but
   * AlecaFrame has not written it yet.
   */
  trigger: 'watch' | 'manual' | 'startup' | 'log' | 'poll';
}

export interface VaultChange {
  kind: 'relic' | 'part' | 'mod' | 'gear' | 'currency';
  name: string;
  from: number;
  to: number;
  delta: number;
}

type Listener = (update: VaultUpdate) => void;

/** AlecaFrame writes the file in one go; wait for it to settle before reading. */
const SETTLE_MS = 1_500;
/** Two syncs in quick succession are common; collapse them. */
const DEBOUNCE_MS = 2_500;
/** EE.log is appended to constantly during a mission; only look every so often. */
const LOG_DEBOUNCE_MS = 15_000;
/**
 * How often to check the snapshot's timestamp regardless of file events.
 *
 * File watching alone is not enough to be sure we are current. AlecaFrame
 * replaces lastData.dat rather than writing in place, and a watch on a single
 * path can stop firing when the file beneath it is swapped — more so on a
 * network or synced folder. Stat'ing one file a minute costs nothing and turns
 * a silent stall into a one-minute delay.
 *
 * Configurable through setSyncInterval; this is the default.
 */
const DEFAULT_POLL_MS = 60_000;
/**
 * Floor on the configured interval. The sweep itself is one fs.stat, but a
 * sweep that finds a new snapshot decrypts and re-prices the whole account —
 * a second or two of work. Ten seconds keeps that well under 20% of a core.
 */
const MIN_POLL_MS = 10_000;
/** Ceiling, so a mistyped value cannot quietly turn auto-sync off. */
const MAX_POLL_MS = 3_600_000;
/**
 * AlecaFrame may not be running when the trader launches. Rather than give up
 * until the next restart, look again on this interval until the snapshot
 * appears, then start watching it for real.
 */
const WAIT_FOR_ALECA_MS = 30_000;

function countMap(vault: AlecaVault): Map<string, { kind: VaultChange['kind']; count: number }> {
  const m = new Map<string, { kind: VaultChange['kind']; count: number }>();
  for (const r of vault.relics) m.set(`relic:${r.name}`, { kind: 'relic', count: r.total });
  for (const p of vault.parts) m.set(`part:${p.name}`, { kind: 'part', count: p.count });
  for (const mod of vault.mods) m.set(`mod:${mod.name}`, { kind: 'mod', count: mod.count });
  for (const g of vault.gear) m.set(`gear:${g.name}`, { kind: 'gear', count: 1 });
  m.set('currency:Platinum', { kind: 'currency', count: vault.platinum });
  m.set('currency:Ducats', { kind: 'currency', count: vault.ducats });
  m.set('currency:Endo', { kind: 'currency', count: vault.endo });
  m.set('currency:Credits', { kind: 'currency', count: vault.credits });
  return m;
}

function diff(before: AlecaVault | null, after: AlecaVault): VaultChange[] {
  if (!before) return [];
  const a = countMap(before);
  const b = countMap(after);
  const out: VaultChange[] = [];
  for (const [key, now] of b) {
    const was = a.get(key)?.count ?? 0;
    if (was !== now.count) out.push({ kind: now.kind, name: key.split(':').slice(1).join(':'), from: was, to: now.count, delta: now.count - was });
  }
  for (const [key, was] of a) {
    if (!b.has(key)) out.push({ kind: was.kind, name: key.split(':').slice(1).join(':'), from: was.count, to: 0, delta: -was.count });
  }
  // Biggest movements first; currency last so item gains lead the notification.
  return out.sort((x, y) => (x.kind === 'currency' ? 1 : 0) - (y.kind === 'currency' ? 1 : 0) || Math.abs(y.delta) - Math.abs(x.delta));
}

class AlecaVaultWatcher {
  private watcher: FSWatcher | null = null;
  private logWatcher: FSWatcher | null = null;
  private listeners = new Set<Listener>();
  private last: VaultUpdate | null = null;
  private lastVault: AlecaVault | null = null;
  private timer: NodeJS.Timeout | null = null;
  private logTimer: NodeJS.Timeout | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private waitTimer: NodeJS.Timeout | null = null;
  private running = false;
  private lastError: string | null = null;
  /** mtime of the snapshot we last actually read, so the poll can spot a new one. */
  private lastMtimeMs = 0;
  private lastSyncAt: string | null = null;
  /** How often to sweep, or null when the user has turned the sweep off. */
  private pollMs: number | null = DEFAULT_POLL_MS;

  get status() {
    const availability = checkAleca();
    return {
      ...availability,
      watching: Boolean(this.watcher),
      watchingGameLog: Boolean(this.logWatcher),
      /** The interval sweep is running, so a missed file event self-heals. */
      polling: Boolean(this.pollTimer),
      pollEveryMs: this.pollMs ?? undefined,
      /** Set while we are waiting for AlecaFrame to write its first snapshot. */
      waitingForAleca: Boolean(this.waitTimer),
      /** When the vault was last rebuilt, by any trigger. */
      lastSyncAt: this.lastSyncAt ?? undefined,
      lastReadAt: this.last?.vault.readAt,
      lastSnapshotAt: this.last?.vault.sourceMtime,
      priceDate: this.last?.report.priceDate,
      /** Missions the game has run since that snapshot, if any. */
      activity: this.last?.report.activity ?? null,
      error: this.lastError
    };
  }

  get current(): VaultUpdate | null {
    return this.last;
  }

  start(): void {
    if (this.watcher) return;
    const file = lastDataPath();
    if (!fs.existsSync(file)) {
      this.lastError = checkAleca().problem ?? 'AlecaFrame snapshot not found.';
      console.warn(`[Aleca] ${this.lastError} Looking again in ${Math.round(WAIT_FOR_ALECA_MS / 1000)}s.`);
      this.waitForAleca();
      return;
    }
    if (this.waitTimer) {
      clearInterval(this.waitTimer);
      this.waitTimer = null;
    }
    // Watch the file itself: AlecaFrame's folder also churns with relic logs.
    this.watcher = chokidar.watch(file, {
      persistent: true,
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: SETTLE_MS, pollInterval: 250 }
    });
    this.watcher.on('change', () => this.schedule('watch'));
    this.watcher.on('add', () => this.schedule('watch'));
    this.watcher.on('error', err => {
      this.lastError = String(err);
      console.error('[Aleca] Watcher error:', err);
    });
    console.log(`[Aleca] Watching ${file}`);
    this.startGameLog();
    this.startPolling();
    void this.refresh('startup');
  }

  /**
   * Also watch Warframe's own log. It moves while you play, long before
   * AlecaFrame writes a snapshot, so it is the only local signal that the
   * report on screen has fallen behind. Nothing is re-priced here — the log
   * cannot say what you gained, only that something happened.
   */
  private startGameLog(): void {
    const log = eeLogPath();
    if (!log || this.logWatcher) return;
    try {
      // The game rewrites EE.log on launch, so watch the folder, not the file.
      this.logWatcher = chokidar.watch(log, { persistent: true, ignoreInitial: true, awaitWriteFinish: false });
      this.logWatcher.on('all', () => this.scheduleActivity());
      this.logWatcher.on('error', err => console.warn('[Aleca] Game log watcher error:', err));
      console.log(`[Aleca] Watching ${log} for mission activity`);
    } catch (err) {
      console.warn('[Aleca] Could not watch the game log:', err);
    }
  }

  /**
   * The trader may well be open before AlecaFrame is. Keep looking for the
   * snapshot on a slow interval so sync begins by itself once it appears,
   * rather than needing the app restarted in the right order.
   */
  private waitForAleca(): void {
    if (this.waitTimer) return;
    this.waitTimer = setInterval(() => {
      if (fs.existsSync(lastDataPath())) {
        console.log('[Aleca] Snapshot appeared; starting sync.');
        this.start();
      }
    }, WAIT_FOR_ALECA_MS);
  }

  /**
   * Check the snapshot's timestamp on a fixed interval and re-read it if it
   * moved. This is the belt to the file watcher's braces: it makes auto-sync
   * depend on nothing more exotic than fs.stat, so the report cannot sit
   * silently stale because one file event went missing.
   */
  private startPolling(): void {
    if (this.pollTimer || !this.pollMs) return;
    this.pollTimer = setInterval(() => {
      try {
        const mtimeMs = fs.statSync(lastDataPath()).mtimeMs;
        // Snapshot older than or equal to the one we hold: nothing to do.
        if (mtimeMs <= this.lastMtimeMs) return;
        console.log('[Aleca] Interval sweep found a newer snapshot.');
        void this.refresh('poll');
      } catch {
        // The file can vanish while AlecaFrame rewrites it; the next tick looks again.
      }
    }, this.pollMs);
    // Node would otherwise hold the process open on this timer alone.
    this.pollTimer.unref?.();
  }

  /**
   * Set how often the interval sweep runs, in seconds. The sweep cannot be
   * turned off: 0 (or anything falsy) falls back to the default, because a
   * missed file event would otherwise leave the vault silently stale.
   *
   * Safe to call before start() or while running; a running sweep is re-armed
   * on the new interval rather than waiting out the old one.
   */
  setSyncInterval(seconds: number | null | undefined): void {
    // Always on: 0 or a missing value means the default, never "off".
    const next = seconds ? Math.min(Math.max(seconds * 1000, MIN_POLL_MS), MAX_POLL_MS) : DEFAULT_POLL_MS;
    if (next === this.pollMs) return;
    this.pollMs = next;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    // Re-arm whenever we are watching a snapshot — not merely when the sweep
    // happened to be running. Keying off the old timer meant turning the sweep
    // off and back on left it off until the app restarted, which is precisely
    // what someone changing this setting does.
    if (next && this.watcher) this.startPolling();
    console.log(next ? `[Aleca] Auto-sync sweep every ${Math.round(next / 1000)}s.` : '[Aleca] Auto-sync sweep off; file watching only.');
  }

  stop(): void {
    this.watcher?.close();
    this.watcher = null;
    this.logWatcher?.close();
    this.logWatcher = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.logTimer) clearTimeout(this.logTimer);
    this.logTimer = null;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    if (this.waitTimer) clearInterval(this.waitTimer);
    this.waitTimer = null;
  }

  onUpdate(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Re-read the log's mission list and, if it now knows something the report
   * does not, tell the UI. Cheap: no snapshot decrypt, no price lookup.
   */
  private scheduleActivity(): void {
    if (this.logTimer) clearTimeout(this.logTimer);
    this.logTimer = setTimeout(() => {
      this.logTimer = null;
      const current = this.last;
      if (!current) return;
      const activity = activitySinceSnapshot(current.vault.sourceMtime);
      const before = current.report.activity;
      if (before?.missions === activity?.missions && before?.inMission === activity?.inMission) return;
      current.report.activity = activity;
      const update: VaultUpdate = { ...current, changes: [], trigger: 'log' };
      this.last = update;
      for (const listener of this.listeners) {
        try {
          listener(update);
        } catch (err) {
          console.error('[Aleca] Listener failed:', err);
        }
      }
    }, LOG_DEBOUNCE_MS);
  }

  private schedule(trigger: VaultUpdate['trigger']): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.refresh(trigger);
    }, DEBOUNCE_MS);
  }

  /** Re-read the snapshot and rebuild the report. Safe to call at any time. */
  async refresh(trigger: VaultUpdate['trigger'] = 'manual'): Promise<VaultUpdate | null> {
    if (this.running) return this.last;
    this.running = true;
    try {
      const vault = buildVault(readSnapshot());
      // Prices only move daily, so the cached roll-up is reused between syncs.
      const prices = await loadPrices();
      const report = buildReport(vault, prices, activitySinceSnapshot(vault.sourceMtime));
      const changes = diff(this.lastVault, vault);
      this.lastVault = vault;
      this.last = { vault, report, changes, trigger };
      // Remember which snapshot this was, so the poll only fires on a new one.
      this.lastMtimeMs = Date.parse(vault.sourceMtime) || Date.now();
      this.lastSyncAt = new Date().toISOString();
      this.lastError = null;
      for (const listener of this.listeners) {
        try {
          listener(this.last);
        } catch (err) {
          console.error('[Aleca] Listener failed:', err);
        }
      }
      return this.last;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      console.error(`[Aleca] Refresh failed: ${this.lastError}`);
      return this.last;
    } finally {
      this.running = false;
    }
  }
}

export const alecaWatcher = new AlecaVaultWatcher();

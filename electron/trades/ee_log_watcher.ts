import fs from 'fs';
import path from 'path';
import { parseEeLogTrades, type TradeRecord } from '@shared/trades';
import { insertTrade } from '../db/database';

/**
 * Picks up completed in-game trades from Warframe's own log file,
 * %LOCALAPPDATA%\Warframe\EE.log. The game rewrites the log on every launch,
 * so the whole file is re-parsed when it changes; stored trades are
 * de-duplicated by (session, log timestamp).
 */
class EeLogTradeWatcher {
  private watcher: fs.FSWatcher | null = null;
  private debounce: NodeJS.Timeout | null = null;
  private listeners = new Set<(added: TradeRecord[]) => void>();

  public getLogPath(): string | null {
    const base = process.env.LOCALAPPDATA;
    return base ? path.join(base, 'Warframe', 'EE.log') : null;
  }

  public start() {
    const file = this.getLogPath();
    if (!file) return;
    this.scan();
    try {
      // Watch the folder: the game deletes and recreates EE.log on launch.
      this.watcher = fs.watch(path.dirname(file), (_event, name) => {
        if (name && String(name).toLowerCase() !== 'ee.log') return;
        if (this.debounce) clearTimeout(this.debounce);
        this.debounce = setTimeout(() => this.scan(), 1500);
      });
    } catch {
      // Warframe not installed for this user
    }
  }

  public stop() {
    this.watcher?.close();
    this.watcher = null;
    if (this.debounce) clearTimeout(this.debounce);
  }

  public onTrades(cb: (added: TradeRecord[]) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Parse the current log and store any trades not seen before. */
  public scan(): TradeRecord[] {
    const file = this.getLogPath();
    if (!file || !fs.existsSync(file)) return [];
    try {
      const text = fs.readFileSync(file, 'utf8');
      const startIso = this.sessionStart(text, file);
      const fileKey = String(Math.round(new Date(startIso).getTime() / 1000));
      const added = parseEeLogTrades(text, startIso, fileKey).filter(t => insertTrade(t));
      if (added.length) {
        console.log(`[EE.log] Imported ${added.length} completed trade(s).`);
        this.listeners.forEach(l => l(added));
      }
      return added;
    } catch (err) {
      console.warn('[EE.log] Could not read trade log:', err);
      return [];
    }
  }

  /** "Current time: … [UTC: Fri Oct 23 21:22:09 2026]" in the header, else file creation time. */
  private sessionStart(text: string, file: string): string {
    const utc = text.slice(0, 4000).match(/Current time:.*\[UTC:\s*([^\]]+)\]/);
    if (utc) {
      const d = new Date(`${utc[1].trim()} UTC`);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
    return fs.statSync(file).birthtime.toISOString();
  }
}

export const eeLogTradeWatcher = new EeLogTradeWatcher();

import { getDatabase, persistDatabase } from '../db/database';

export interface DERivenTradeStat {
  itemType: string;
  compatibility: string;
  rerolled: boolean;
  avg: number;
  min: number;
  max: number;
  stddev: number;
  pop: number;
}

class DERivenTradeService {
  private url = 'https://www-static.warframe.com/repos/weeklyRivensPC.json';
  private inMemoryCache: Map<string, DERivenTradeStat> = new Map();
  private lastFetchTime = 0;

  public async fetchWeeklyRivens(force = false): Promise<number> {
    const db = getDatabase();
    const now = Date.now();

    // Check if fetched in last 3 days
    if (!force && now - this.lastFetchTime < 3 * 24 * 60 * 60 * 1000) {
      return this.inMemoryCache.size;
    }

    try {
      console.log('[DERivenService] Fetching official weeklyRivensPC.json from Digital Extremes...');
      const res = await fetch(this.url);
      if (!res.ok) {
        throw new Error(`Failed to fetch DE weekly rivens: HTTP ${res.status}`);
      }

      const text = await res.text();
      // Digital Extremes uses unquoted object keys and single quotes (JS literal array)
      const parseFn = new Function('return ' + text);
      const raw = parseFn();
      const entries: DERivenTradeStat[] = Array.isArray(raw) ? raw : [];

      console.log(`[DERivenService] Ingested ${entries.length} riven trade records.`);
      const nowIso = new Date().toISOString();

      entries.forEach(entry => {
        if (!entry.compatibility) return;
        const key = `${entry.compatibility.toLowerCase()}_${entry.rerolled ? 1 : 0}`;
        this.inMemoryCache.set(key, entry);

        db.run(`
          INSERT INTO de_rivens_cache (compatibility, rerolled, avg_plat, min_plat, max_plat, stddev, pop, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(compatibility, rerolled) DO UPDATE SET
            avg_plat = excluded.avg_plat,
            min_plat = excluded.min_plat,
            max_plat = excluded.max_plat,
            stddev = excluded.stddev,
            pop = excluded.pop,
            updated_at = excluded.updated_at;
        `, [
          entry.compatibility,
          entry.rerolled ? 1 : 0,
          entry.avg || 0,
          entry.min || 0,
          entry.max || 0,
          entry.stddev || 0,
          entry.pop || 0,
          nowIso
        ]);
      });

      persistDatabase();
      this.lastFetchTime = now;
      return entries.length;
    } catch (err) {
      console.error('[DERivenService] Error fetching weekly rivens:', err);
      // Fallback: load from database
      this.loadFromDatabase();
      return this.inMemoryCache.size;
    }
  }

  public loadFromDatabase() {
    const db = getDatabase();
    const res = db.exec('SELECT * FROM de_rivens_cache');
    if (!res.length || !res[0].values) return;
    const cols = res[0].columns;
    res[0].values.forEach(row => {
      const rowObj: any = {};
      cols.forEach((col, idx) => { rowObj[col] = row[idx]; });
      const key = `${String(rowObj.compatibility).toLowerCase()}_${rowObj.rerolled}`;
      this.inMemoryCache.set(key, {
        itemType: '',
        compatibility: rowObj.compatibility,
        rerolled: Boolean(rowObj.rerolled),
        avg: Number(rowObj.avg_plat),
        min: Number(rowObj.min_plat),
        max: Number(rowObj.max_plat),
        stddev: Number(rowObj.stddev),
        pop: Number(rowObj.pop)
      });
    });
  }

  public getStatsForWeapon(weaponName: string, isRerolled = true): DERivenTradeStat | null {
    const key = `${weaponName.toLowerCase()}_${isRerolled ? 1 : 0}`;
    return this.inMemoryCache.get(key) || null;
  }
}

export const deRivenService = new DERivenTradeService();

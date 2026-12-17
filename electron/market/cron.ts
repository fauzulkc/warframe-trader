import { getAllInventory, upsertInventoryItem, insertAlert, getSettings, countMarketCache } from '../db/database';
import { marketClient } from './client';
import { marketRank } from './item_rank';
import { catalog } from '../ocr/catalog';
import { deRivenService } from './de_rivens';
import type { SidecarCronStatus } from '@shared/types';

type StatusListener = (status: SidecarCronStatus) => void;

class SidecarCronService {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;
  private isPolling = false;
  private countdown = 600; // 10 minutes default
  private countdownInterval: NodeJS.Timeout | null = null;
  private lastPollTime: string | null = null;
  private listeners: Set<StatusListener> = new Set();
  private recentLogs: { timestamp: string; message: string; type: 'info' | 'warn' | 'alert' | 'success' }[] = [];

  constructor() {}

  public start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.addLog('Sidecar CRON engine started. Tenno market link active.', 'info');

    // Load initial DE riven stats
    deRivenService.fetchWeeklyRivens().catch(console.error);

    // Initial poll
    this.triggerPoll();

    // Start countdown timer
    const settings = getSettings();
    this.countdown = settings.pollIntervalMinutes * 60;

    this.countdownInterval = setInterval(() => {
      if (this.countdown > 0) {
        this.countdown--;
      } else {
        const s = getSettings();
        this.countdown = s.pollIntervalMinutes * 60;
        this.triggerPoll();
      }
      this.notifyListeners();
    }, 1000);
  }

  public stop() {
    this.isRunning = false;
    if (this.countdownInterval) clearInterval(this.countdownInterval);
    this.countdownInterval = null;
    this.addLog('Sidecar CRON paused by user.', 'warn');
    this.notifyListeners();
  }

  public async triggerPoll() {
    if (this.isPolling) return;
    this.isPolling = true;
    this.addLog('Commencing periodic market scan across inventory items...', 'info');
    this.notifyListeners();

    try {
      const inventory = getAllInventory();
      // Select items to refresh per cycle to be respectful of rate limits
      const itemsToScan = inventory
        .filter(i => i.isTradeable && i.slug)
        .slice(0, 20);

      let updatedCount = 0;
      for (const item of itemsToScan) {
        const orders = await marketClient.getItemOrders(item.slug, true, marketRank(item.name, item.rank));
        if (orders && orders.lowestSellPrice > 0) {
          updatedCount++;

          // Check if price jumped significantly
          if (item.platPrice && item.platPrice > 0) {
            const jumpRatio = (orders.lowestSellPrice - item.platPrice) / item.platPrice;
            if (jumpRatio >= 0.20 && orders.lowestSellPrice >= 20) {
              const alertMsg = `${item.name} surged to ${orders.lowestSellPrice}p (+${Math.round(jumpRatio * 100)}%)!`;
              this.addLog(`PRICE SURGE: ${alertMsg}`, 'alert');
              insertAlert({
                id: `alert_${Date.now()}_${item.slug}`,
                title: 'Market Price Surge Alert',
                message: alertMsg,
                type: 'PRICE_SURGE',
                targetSlug: item.slug,
                timestamp: new Date().toISOString(),
                isRead: false
              });
            }
          }

          // Persist live price into inventory item in SQLite
          upsertInventoryItem({
            ...item,
            platPrice: orders.lowestSellPrice,
            updatedAt: new Date().toISOString()
          });
        }
      }

      // Also update complete Prime Sets live prices in market cache
      const primeSets = catalog.evaluatePrimeSets(inventory).filter(s => s.isComplete);
      for (const set of primeSets) {
        const setSlug = `${set.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_set`;
        const setOrders = await marketClient.getItemOrders(setSlug, true);
        if (setOrders && setOrders.lowestSellPrice > 0) {
          this.addLog(`Live Set Price: ${set.name} Set -> ${setOrders.lowestSellPrice}p`, 'info');
        }
      }

      this.lastPollTime = new Date().toISOString();
      this.addLog(`Live market scan complete. Updated ${updatedCount} items with latest prices.`, 'success');
    } catch (err: any) {
      this.addLog(`Market poll encountered an issue: ${err.message}`, 'warn');
    } finally {
      this.isPolling = false;
      this.notifyListeners();
    }
  }

  public subscribe(fn: StatusListener): () => void {
    this.listeners.add(fn);
    fn(this.getStatus());
    return () => this.listeners.delete(fn);
  }

  public getStatus(): SidecarCronStatus {
    return {
      isRunning: this.isRunning,
      lastPollTime: this.lastPollTime,
      nextPollCountdownSeconds: this.countdown,
      activeRequestsInFlight: marketClient.getQueueLength(),
      totalMarketItemsCached: countMarketCache(),
      statusBadge: this.isPolling ? 'POLLING' : this.isRunning ? 'ONLINE' : 'PAUSED',
      recentLogs: this.recentLogs.slice(-12)
    };
  }

  private addLog(message: string, type: 'info' | 'warn' | 'alert' | 'success') {
    const timestamp = new Date().toISOString();
    this.recentLogs.push({ timestamp, message, type });
    if (this.recentLogs.length > 50) this.recentLogs.shift();
  }

  private notifyListeners() {
    const status = this.getStatus();
    this.listeners.forEach(l => l(status));
  }
}

export const sidecarCron = new SidecarCronService();

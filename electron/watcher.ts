import chokidar, { FSWatcher } from 'chokidar';
import fs from 'fs';
import path from 'path';
import { getSettings, detectScreenshotFolders } from './db/database';
import { parseScreenshot, ParseResult } from './ocr/parser';
import { wasCapturedHere } from './system/capture';

type ScreenshotCallback = (result: ParseResult) => void;

class ScreenshotWatcherService {
  private watcher: FSWatcher | null = null;
  private watchedPaths: string[] = [];
  private callbacks: Set<ScreenshotCallback> = new Set();
  private isProcessing = new Set<string>();

  public start() {
    const settings = getSettings();
    this.updateWatchedFolders(settings.screenshotFolders);
  }

  public updateWatchedFolders(folders: string[]) {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }

    // Filter valid existing directories
    let validFolders = (folders || []).filter(f => {
      try {
        return fs.existsSync(f) && fs.statSync(f).isDirectory();
      } catch {
        return false;
      }
    });

    if (validFolders.length === 0) {
      validFolders = detectScreenshotFolders();
    }

    this.watchedPaths = validFolders;
    console.log('[Watcher] Monitoring screenshot folders:', this.watchedPaths);

    if (this.watchedPaths.length === 0) {
      console.warn('[Watcher] No valid screenshot directories found to watch.');
      return;
    }

    this.watcher = chokidar.watch(this.watchedPaths, {
      ignored: /(^|[/\\])\../, // ignore dotfiles
      persistent: true,
      ignoreInitial: true,
      depth: 1,
      awaitWriteFinish: {
        stabilityThreshold: 1000,
        pollInterval: 200
      }
    });

    this.watcher.on('add', (filePath: string) => {
      this.handleNewFile(filePath);
    });

    this.watcher.on('error', (err: any) => {
      console.error('[Watcher] Chokidar watcher error:', err);
    });
  }

  private async handleNewFile(filePath: string) {
    const ext = path.extname(filePath).toLowerCase();
    if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
      return;
    }

    if (this.isProcessing.has(filePath)) return;
    // The capture hotkey already read its own screenshots.
    if (wasCapturedHere(filePath)) return;
    this.isProcessing.add(filePath);

    console.log(`[Watcher] New screenshot detected: ${filePath}`);
    try {
      const result = await parseScreenshot(filePath, { source: 'folder' });
      this.callbacks.forEach(cb => cb(result));
    } catch (err) {
      console.error(`[Watcher] Failed to process screenshot ${filePath}:`, err);
    } finally {
      setTimeout(() => {
        this.isProcessing.delete(filePath);
      }, 5000);
    }
  }

  public onScreenshotParsed(cb: ScreenshotCallback): () => void {
    this.callbacks.add(cb);
    return () => this.callbacks.delete(cb);
  }

  public getWatchedFolders(): string[] {
    return [...this.watchedPaths];
  }

  public stop() {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
  }
}

export const screenshotWatcher = new ScreenshotWatcherService();

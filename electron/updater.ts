// Auto-update against the GitHub Releases feed (see `build.publish` in package.json).
//
// electron-updater is CommonJS, so it is imported as a default and destructured:
// a named ESM import resolves to undefined once Rollup bundles main.ts.
import electronUpdater from 'electron-updater';
import type { BrowserWindow } from 'electron';
import { app } from 'electron';
import { trayManager } from './tray';

const { autoUpdater } = electronUpdater;

/** What the renderer is told; the UI shows the stage and any error verbatim. */
export interface UpdateStatus {
  stage: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'none' | 'error' | 'unsupported';
  version?: string;
  percent?: number;
  notes?: string;
  error?: string;
}

let status: UpdateStatus = { stage: 'idle' };
let getWindow: () => BrowserWindow | null = () => null;

/**
 * Portable builds unpack to a temp folder and the zip has no installer, so
 * electron-updater cannot replace them. electron-builder sets this variable
 * only for the portable target.
 */
const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_DIR);

function publish(next: UpdateStatus) {
  status = next;
  getWindow()?.webContents.send('update-status', status);
}

export function getUpdateStatus(): UpdateStatus {
  return status;
}

/** A manual check from Settings; resolves once the check has been kicked off. */
export async function checkForUpdates(): Promise<UpdateStatus> {
  if (!app.isPackaged || isPortable) return status;
  try {
    await autoUpdater.checkForUpdates();
  } catch (err: any) {
    publish({ stage: 'error', error: String(err?.message ?? err) });
  }
  return status;
}

/** Restart into the downloaded installer. Only meaningful once stage is 'ready'. */
export function installUpdate() {
  if (status.stage !== 'ready') return;
  // isSilent false so the user sees the installer; isForceRunAfter reopens the app.
  autoUpdater.quitAndInstall(false, true);
}

export function initAutoUpdates(windowGetter: () => BrowserWindow | null) {
  getWindow = windowGetter;

  // In dev there is no update feed, and a portable build cannot install one.
  if (!app.isPackaged || isPortable) {
    publish({ stage: 'unsupported' });
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => publish({ stage: 'checking' }));

  autoUpdater.on('update-available', (info) => {
    publish({ stage: 'available', version: info.version });
  });

  autoUpdater.on('update-not-available', () => publish({ stage: 'none' }));

  autoUpdater.on('download-progress', (p) => {
    publish({ stage: 'downloading', version: status.version, percent: Math.round(p.percent) });
  });

  autoUpdater.on('update-downloaded', (info) => {
    const notes = typeof info.releaseNotes === 'string' ? info.releaseNotes : undefined;
    publish({ stage: 'ready', version: info.version, notes });
    trayManager.notify(
      `Update ${info.version} ready`,
      'It installs when you quit, or restart now from Settings.',
      'settings'
    );
  });

  autoUpdater.on('error', (err) => {
    // Offline or GitHub unreachable is routine; surface it without a dialog.
    publish({ stage: 'error', error: String(err?.message ?? err) });
  });

  // First check shortly after launch, then every six hours while the app runs.
  setTimeout(() => void checkForUpdates(), 10_000);
  setInterval(() => void checkForUpdates(), 6 * 60 * 60 * 1000);
}

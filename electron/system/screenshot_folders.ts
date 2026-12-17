import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

/**
 * Discovers where this machine actually saves Warframe screenshots by asking
 * the OS (Windows known-folder registry keys, Steam's install path) instead
 * of assuming a fixed user profile layout. Everything here is local: no
 * network, no hard-coded user names.
 */

export interface DetectedFolder {
  path: string;
  source: string;
  exists: boolean;
}

const WARFRAME_STEAM_APP_ID = '230410';
const SHELL_FOLDERS_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders';
// FOLDERID_Screenshots — set when the user relocates their Screenshots folder.
const SCREENSHOTS_GUID = '{B7BEDE81-DF94-4682-A7D8-57A52620B86F}';

function expandEnv(value: string): string {
  return value.replace(/%([^%]+)%/g, (_, name) => process.env[name] ?? process.env[name.toUpperCase()] ?? `%${name}%`);
}

function regQuery(key: string, valueName?: string): Record<string, string> {
  if (process.platform !== 'win32') return {};
  try {
    const args = ['query', key, ...(valueName ? ['/v', valueName] : [])];
    const out = execFileSync('reg', args, { encoding: 'utf8', timeout: 3000, windowsHide: true });
    const values: Record<string, string> = {};
    for (const line of out.split(/\r?\n/)) {
      const m = line.match(/^\s+(.+?)\s+REG_(?:EXPAND_)?SZ\s+(.*)$/);
      if (m) values[m[1].trim().toUpperCase()] = expandEnv(m[2].trim());
    }
    return values;
  } catch {
    return {};
  }
}

function isDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function steamScreenshotFolders(): string[] {
  const steam = regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath').STEAMPATH;
  if (!steam) return [];
  const userdata = path.join(path.normalize(steam), 'userdata');
  try {
    return fs.readdirSync(userdata)
      .map(id => path.join(userdata, id, '760', 'remote', WARFRAME_STEAM_APP_ID, 'screenshots'))
      .filter(isDir);
  } catch {
    return [];
  }
}

/** Extra known folders supplied by the Electron main process (app.getPath). */
let electronKnownFolders: { pictures?: string; videos?: string } = {};
export function setKnownFolders(folders: { pictures?: string; videos?: string }) {
  electronKnownFolders = folders;
}

/** The user's Pictures folder as Windows reports it (follows OneDrive redirection). */
export function picturesFolder(): string {
  return regQuery(SHELL_FOLDERS_KEY)['MY PICTURES'] || electronKnownFolders.pictures || path.join(os.homedir(), 'Pictures');
}

let cache: { at: number; folders: DetectedFolder[] } | null = null;

export function detectScreenshotFolderCandidates(forceRefresh = false): DetectedFolder[] {
  if (!forceRefresh && cache && Date.now() - cache.at < 60_000) return cache.folders;

  const shell = regQuery(SHELL_FOLDERS_KEY);
  const home = os.homedir();
  const pictures = shell['MY PICTURES'] || electronKnownFolders.pictures || path.join(home, 'Pictures');
  const videos = shell['MY VIDEO'] || electronKnownFolders.videos || path.join(home, 'Videos');

  const candidates: { path: string; source: string }[] = [
    { path: shell[SCREENSHOTS_GUID] || path.join(pictures, 'Screenshots'), source: 'Windows Screenshots (Win+PrtSc)' },
    { path: path.join(pictures, 'Warframe'), source: 'Warframe in-game (F6)' },
    { path: path.join(videos, 'Captures'), source: 'Xbox Game Bar (Win+Alt+PrtSc)' },
    { path: path.join(videos, 'Warframe'), source: 'NVIDIA / AMD overlay' },
    { path: path.join(videos, 'NVIDIA', 'Warframe'), source: 'NVIDIA overlay' },
    ...steamScreenshotFolders().map(p => ({ path: p, source: 'Steam (F12)' }))
  ];

  const seen = new Set<string>();
  const folders = candidates
    .map(c => ({ ...c, path: path.normalize(c.path) }))
    .filter(c => {
      const key = c.path.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(c => ({ ...c, exists: isDir(c.path) }));

  cache = { at: Date.now(), folders };
  return folders;
}

/** Existing screenshot folders on this machine, best first. */
export function detectScreenshotFolders(): string[] {
  const existing = detectScreenshotFolderCandidates().filter(f => f.exists).map(f => f.path);
  if (existing.length > 0) return existing;
  return [detectScreenshotFolderCandidates()[0].path];
}

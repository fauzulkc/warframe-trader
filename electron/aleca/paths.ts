// Where AlecaFrame keeps its data. Everything here is read-only: we never write
// into AlecaFrame's folder, we only read the snapshot it maintains.
import fs from 'fs';
import path from 'path';
import os from 'os';

/** %LOCALAPPDATA%\AlecaFrame — overridable for tests and odd installs. */
export function alecaRoot(): string {
  if (process.env.ALECAFRAME_DIR) return process.env.ALECAFRAME_DIR;
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(local, 'AlecaFrame');
}

/** The encrypted account snapshot, rewritten every time the game syncs inventory. */
export function lastDataPath(): string {
  return path.join(alecaRoot(), 'lastData.dat');
}

/** Session deltas; holds the previous inventory state, i.e. what this session changed. */
export function deltasPath(): string {
  return path.join(alecaRoot(), 'deltas.dat');
}

/** AlecaFrame's cached copy of the game's item data (full names, relic drop tables). */
export function cachedJsonDir(): string {
  return path.join(alecaRoot(), 'cachedData', 'json');
}

export function alecaUsername(): string | undefined {
  try {
    const raw = fs.readFileSync(path.join(alecaRoot(), 'lastUsername.txt'), 'utf-8').trim();
    return raw || undefined;
  } catch {
    return undefined;
  }
}

export interface AlecaAvailability {
  installed: boolean;
  hasSnapshot: boolean;
  hasItemData: boolean;
  snapshotMtime?: string;
  root: string;
  /** What to tell the user when something is missing. */
  problem?: string;
}

export function checkAleca(): AlecaAvailability {
  const root = alecaRoot();
  const snapshot = lastDataPath();
  const out: AlecaAvailability = {
    installed: fs.existsSync(root),
    hasSnapshot: fs.existsSync(snapshot),
    hasItemData: fs.existsSync(path.join(cachedJsonDir(), 'Relics.json')),
    root
  };
  if (out.hasSnapshot) out.snapshotMtime = fs.statSync(snapshot).mtime.toISOString();
  if (!out.installed) out.problem = `No AlecaFrame folder at ${root}. Install AlecaFrame (Overwolf) and run the game once.`;
  else if (!out.hasSnapshot) out.problem = 'AlecaFrame is installed but has never synced an inventory. Launch Warframe with AlecaFrame running.';
  else if (!out.hasItemData) out.problem = 'AlecaFrame has not downloaded its item data yet; relic drop tables will fall back to the bundled catalog.';
  return out;
}

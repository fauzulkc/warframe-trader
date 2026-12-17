// Reads Warframe's own EE.log so the advisor knows how stale it is.
//
// The AlecaFrame snapshot only moves when the game syncs with DE. The game log
// moves continuously, so comparing the two tells us whether the numbers on
// screen are current — and, while a mission is running, that they are not.
// Read-only: the game owns this file, we never write to it.
import fs from 'fs';
import path from 'path';
import { parseEeLogSession, activitySince, type ActivitySince, type SessionLog } from '../../shared/session_log';

export function eeLogPath(): string | null {
  const base = process.env.LOCALAPPDATA;
  return base ? path.join(base, 'Warframe', 'EE.log') : null;
}

/**
 * The log's own UTC header, which anchors its seconds-since-launch timestamps.
 * Falls back to the file's creation time when the header is missing.
 */
function sessionStart(text: string, file: string): string {
  const utc = text.slice(0, 4000).match(/Current time:.*\[UTC:\s*([^\]]+)\]/);
  if (utc) {
    const d = new Date(`${utc[1].trim()} UTC`);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return fs.statSync(file).birthtime.toISOString();
}

/** Parse the current game log, or null when Warframe has never run on this PC. */
export function readGameLog(file = eeLogPath()): SessionLog | null {
  if (!file || !fs.existsSync(file)) return null;
  try {
    const text = fs.readFileSync(file, 'utf8');
    const startIso = sessionStart(text, file);
    // The game recreates EE.log on launch, so the start time identifies the session.
    const fileKey = String(Math.round(new Date(startIso).getTime() / 1000));
    return parseEeLogSession(text, startIso, fileKey);
  } catch (err) {
    console.warn('[Aleca] Could not read the game log:', err);
    return null;
  }
}

/**
 * What the game has done since the snapshot was written. Null when the log is
 * unreadable or has nothing newer, which is the normal state after a sync.
 */
export function activitySinceSnapshot(snapshotIso: string, file = eeLogPath()): ActivitySince | null {
  const log = readGameLog(file);
  return log ? activitySince(log, snapshotIso) : null;
}

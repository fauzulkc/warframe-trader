import fs from 'fs';
import path from 'path';

/**
 * Screenshots a member drops in Discord, waiting for their desktop app to
 * pick them up and merge them into the desktop vault. Only members whose
 * desktop app has checked in get an inbox, so squad mates' images never pile up.
 */
const INBOX_DIR = path.join(process.cwd(), 'data', 'desktop-inbox');

const dirOf = (discordId: string) => path.join(INBOX_DIR, discordId.replace(/[^0-9]/g, ''));

export interface InboxFile {
  file: string;
  /** When the Discord message was sent; the desktop merge treats it as the screenshot time. */
  at: string;
}

export function queueForDesktop(discordId: string, sourceFile: string, sentAt: Date, name: string): void {
  const dir = dirOf(discordId);
  fs.mkdirSync(dir, { recursive: true });
  const safe = name.replace(/[^a-z0-9._-]+/gi, '_').slice(-80);
  fs.copyFileSync(sourceFile, path.join(dir, `${sentAt.getTime()}_${Date.now() % 100000}_${safe}`));
}

export function listInbox(discordId: string): InboxFile[] {
  const dir = dirOf(discordId);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .map(name => ({ file: path.join(dir, name), at: new Date(Number(name.split('_')[0]) || fs.statSync(path.join(dir, name)).mtimeMs).toISOString() }))
    .sort((a, b) => a.at.localeCompare(b.at));
}

/** Delete picked-up files; anything outside this member's inbox is ignored. */
export function ackInbox(discordId: string, files: string[]): number {
  const dir = dirOf(discordId);
  let removed = 0;
  for (const f of files) {
    const resolved = path.resolve(f);
    if (path.dirname(resolved) !== dir || !fs.existsSync(resolved)) continue;
    fs.unlinkSync(resolved);
    removed++;
  }
  return removed;
}

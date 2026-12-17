import { desktopCapturer, globalShortcut, screen, type BrowserWindow } from 'electron';
import fs from 'fs';
import path from 'path';

/**
 * The app's own screenshot hotkey: works while Warframe has focus, saves a
 * PNG to the folder the user picked, and hands the file to the parser.
 */
export interface CaptureConfig {
  enabled: boolean;
  hotkey: string;
  target: 'warframe' | 'screen';
  folder: string;
}

let registered: string | null = null;
/** Files this module already parsed, so the folder watcher doesn't read them again. */
const handled = new Set<string>();

export function wasCapturedHere(filePath: string): boolean {
  return handled.has(path.normalize(filePath).toLowerCase());
}

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Grab the Warframe window (falls back to the screen under the cursor) and save it as PNG. */
export async function captureNow(config: CaptureConfig, ownWindow?: BrowserWindow | null): Promise<string> {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const size = { width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor) };
  const types: ('window' | 'screen')[] = config.target === 'warframe' ? ['window', 'screen'] : ['screen'];
  const sources = await desktopCapturer.getSources({ types, thumbnailSize: size });

  const ownTitle = ownWindow?.getTitle();
  const game = config.target === 'warframe'
    // The game window is titled "Warframe"; skip this app ("Warframe Trader").
    ? sources.find(s => s.id.startsWith('window:') && /^warframe$/i.test(s.name.trim()) && s.name !== ownTitle)
    : undefined;
  const source = game
    ?? sources.find(s => s.id.startsWith('screen:') && s.display_id === String(display.id))
    ?? sources.find(s => s.id.startsWith('screen:'));
  if (!source || source.thumbnail.isEmpty()) throw new Error('Nothing to capture — is the game window minimised?');

  fs.mkdirSync(config.folder, { recursive: true });
  const file = path.join(config.folder, `Warframe ${stamp()}.png`);
  fs.writeFileSync(file, source.thumbnail.toPNG());
  handled.add(path.normalize(file).toLowerCase());
  return file;
}

/**
 * (Re)register the hotkey. Returns an error message when the combination is
 * invalid or another program already owns it, so Settings can say so.
 */
export function registerCaptureHotkey(config: CaptureConfig, onCapture: () => void): string | null {
  if (registered) {
    globalShortcut.unregister(registered);
    registered = null;
  }
  if (!config.enabled || !config.hotkey) return null;
  try {
    const ok = globalShortcut.register(config.hotkey, onCapture);
    if (!ok) return `${config.hotkey} is already used by another program. Pick another combination.`;
    registered = config.hotkey;
    return null;
  } catch {
    return `"${config.hotkey}" isn't a valid key combination.`;
  }
}

export function unregisterCaptureHotkey() {
  if (registered) globalShortcut.unregister(registered);
  registered = null;
}

import os from 'os';
import type { ParseResult } from '../ocr/parser';
import type { TradeRecord } from '@shared/trades';

export async function relayScanToJoshim(result: ParseResult, customUsername?: string) {
  const username = customUsername || os.userInfo().username || 'tenno';

  try {
    const res = await fetch('http://127.0.0.1:4040/api/relay-scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: username.toLowerCase(),
        result
      })
    });

    if (res.ok) {
      const data = await res.json();
      console.log(`[Joshim Relay] Forwarded scan to Discord thread for ${data.member}`);
    } else {
      const err = await res.json().catch(() => ({}));
      console.log('[Joshim Relay] Relay status:', res.status, err);
    }
  } catch (e: any) {
    // If bot isn't currently running, quietly ignore
    // console.log('[Joshim Relay] Bot offline or unreachable');
  }
}

const BRIDGE = 'http://127.0.0.1:4040';

/** Share a completed trade with the local Joshim bot for squad stats (ignored if the bot is offline). */
export async function relayTradeToJoshim(trade: TradeRecord, customUsername?: string) {
  const username = (customUsername || os.userInfo().username || 'tenno').toLowerCase();
  try {
    await fetch(`${BRIDGE}/api/relay-trade`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, trade }),
      signal: AbortSignal.timeout(2000)
    });
  } catch {
    // bot not running
  }
}

/** Every squad member's trades from the local Joshim bot, or null when it isn't running. */
export async function fetchSquadTrades(): Promise<{ member: string; trades: TradeRecord[] }[] | null> {
  try {
    const res = await fetch(`${BRIDGE}/api/squad-trades`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return null;
    return ((await res.json()) as { members: { member: string; trades: TradeRecord[] }[] }).members;
  } catch {
    return null;
  }
}

const ownerName = () => (os.userInfo().username || 'tenno').toLowerCase();

/** Screenshots the owner dropped in Discord, waiting in the local bot's inbox (null when the bot is offline or you aren't registered). */
export async function fetchDiscordInbox(): Promise<{ file: string; at: string }[] | null> {
  try {
    const res = await fetch(`${BRIDGE}/api/desktop-inbox?username=${encodeURIComponent(ownerName())}`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return null;
    return ((await res.json()) as { files: { file: string; at: string }[] }).files;
  } catch {
    return null;
  }
}

export async function ackDiscordInbox(files: string[]): Promise<void> {
  try {
    await fetch(`${BRIDGE}/api/desktop-inbox/ack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: ownerName(), files }),
      signal: AbortSignal.timeout(2000)
    });
  } catch {
    // bot went offline; the files are picked up again next time (merging the same screenshot twice changes nothing)
  }
}

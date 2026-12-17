/**
 * Chat with the AI CLIs already signed in on this PC (Claude Code, Cursor Agent,
 * Antigravity's agy). The app never holds an API key: it runs the CLI headless,
 * read-only, inside a folder holding a fresh snapshot of the vault.
 *
 * Everything here is pure so both processes and the tests can use it.
 */

export type AiProviderId = 'claude' | 'cursor' | 'agy';

export interface AiProviderInfo {
  id: AiProviderId;
  label: string;
  /** Installed and runnable from this app. */
  available: boolean;
  version?: string;
  /** Why it is not available, in words the user can act on. */
  problem?: string;
  /** Model presets offered as chips; '' means the CLI's own default. */
  models: { id: string; label: string }[];
}

export interface AiChatPrefs {
  provider: AiProviderId;
  /** Chosen model per provider ('' = CLI default). */
  models: Record<AiProviderId, string>;
  /** WSL distro that has agy installed. */
  wslDistro: string;
}

export const DEFAULT_AI_PREFS: AiChatPrefs = {
  provider: 'claude',
  models: { claude: '', cursor: '', agy: 'gemini-4-neon-medium' },
  wslDistro: 'Ubuntu-26.04'
};

export const PROVIDER_MODELS: Record<AiProviderId, { id: string; label: string }[]> = {
  claude: [
    { id: '', label: 'Default' },
    { id: 'haiku', label: 'Haiku · fast' },
    { id: 'sonnet', label: 'Sonnet' },
    { id: 'opus', label: 'Opus · deep' }
  ],
  cursor: [
    { id: '', label: 'Auto' },
    { id: 'sonnet-4-thinking', label: 'Sonnet thinking' },
    { id: 'gpt-5', label: 'GPT-5' }
  ],
  agy: [
    { id: 'gemini-4-neon-low', label: 'Neon · fast' },
    { id: 'gemini-4-neon-medium', label: 'Neon' },
    { id: 'gemini-4-hydrogen-high', label: 'Hydrogen · deep' },
    { id: 'claude-sonnet-5-5-medium', label: 'Sonnet via agy' }
  ]
};

export const PROVIDER_LABELS: Record<AiProviderId, string> = {
  claude: 'Claude Code',
  cursor: 'Cursor Agent',
  agy: 'Antigravity'
};

export interface ChatThread {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** Provider whose CLI session `sessionId` belongs to. */
  sessionProvider?: AiProviderId;
  sessionId?: string;
}

export interface ChatMessage {
  id: string;
  threadId: string;
  role: 'user' | 'assistant' | 'error';
  content: string;
  provider?: AiProviderId;
  model?: string;
  createdAt: string;
  durationMs?: number;
}

/** Streamed from the main process while a reply is being written. */
export type ChatStreamEvent =
  | { threadId: string; kind: 'start'; provider: AiProviderId }
  | { threadId: string; kind: 'text'; text: string }
  | { threadId: string; kind: 'activity'; label: string }
  | { threadId: string; kind: 'done'; message: ChatMessage; thread: ChatThread };

/* ------------------------------------------------------------------ */
/* Actions the assistant can propose; the user applies them by click.  */
/* ------------------------------------------------------------------ */

export type ChatAction =
  | { type: 'watch'; name: string; side: 'SELL' | 'BUY'; target: number; rank?: number }
  | { type: 'trade'; kind: 'SELL' | 'BUY'; name: string; quantity: number; plat: number; partner?: string }
  | { type: 'open'; name: string }
  | { type: 'goto'; view: string };

const ACTION_FENCE = /```wt-action[^\n]*\n([\s\S]*?)```/g;

function toAction(raw: any): ChatAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN);
  const side = String(raw.side ?? raw.kind ?? '').toUpperCase();
  switch (raw.type) {
    case 'watch': {
      const target = num(raw.target);
      if (!name || !(target > 0) || (side !== 'SELL' && side !== 'BUY')) return null;
      const rank = num(raw.rank);
      return { type: 'watch', name, side, target: Math.round(target), ...(Number.isFinite(rank) ? { rank } : {}) };
    }
    case 'trade': {
      const plat = num(raw.plat);
      const quantity = Number.isFinite(num(raw.quantity)) ? Math.max(1, Math.round(num(raw.quantity))) : 1;
      if (!name || !(plat >= 0) || (side !== 'SELL' && side !== 'BUY')) return null;
      return { type: 'trade', kind: side, name, quantity, plat: Math.round(plat), ...(raw.partner ? { partner: String(raw.partner) } : {}) };
    }
    case 'open':
      return name ? { type: 'open', name } : null;
    case 'goto':
      return typeof raw.view === 'string' && raw.view ? { type: 'goto', view: raw.view } : null;
    default:
      return null;
  }
}

/**
 * Split a reply into the prose to show and the actions it proposes.
 * A fence may hold one JSON object, a JSON array, or one object per line.
 */
export function extractActions(content: string): { text: string; actions: ChatAction[] } {
  const actions: ChatAction[] = [];
  const text = content.replace(ACTION_FENCE, (_, body: string) => {
    const trimmed = body.trim();
    let parsed: unknown[] = [];
    try {
      const v = JSON.parse(trimmed);
      parsed = Array.isArray(v) ? v : [v];
    } catch {
      parsed = trimmed
        .split('\n')
        .map(l => l.trim())
        .filter(Boolean)
        .map(l => {
          try {
            return JSON.parse(l);
          } catch {
            return null;
          }
        });
    }
    for (const p of parsed) {
      const a = toAction(p);
      if (a) actions.push(a);
    }
    return '';
  });
  return { text: text.replace(/\n{3,}/g, '\n\n').trim(), actions };
}

/* ------------------------------------------------------------------ */
/* CLI stream parsing                                                  */
/* ------------------------------------------------------------------ */

export type CliEvent =
  | { kind: 'session'; id: string }
  | { kind: 'text'; text: string }
  | { kind: 'activity'; label: string }
  | { kind: 'result'; text: string; isError: boolean };

export interface StreamState {
  /** Cursor sends deltas, then repeats the whole message; skip the repeat. */
  sawDelta: boolean;
  /** Claude sends whole text blocks; separate consecutive blocks. */
  blocks: number;
}

export const newStreamState = (): StreamState => ({ sawDelta: false, blocks: 0 });

const base = (p: unknown) => (typeof p === 'string' ? p.split(/[\\/]/).pop() || p : '');

/** Turn a tool call into a short line such as "Reading inventory.json". */
export function describeTool(name: string, input: any): string {
  const n = name.replace(/ToolCall$|_tool$/i, '').toLowerCase();
  const target = base(input?.file_path ?? input?.path ?? input?.target_file ?? '') || input?.pattern || input?.query || input?.glob_pattern || '';
  const verb =
    /read|view|open/.test(n) ? 'Reading' :
    /grep|search|find/.test(n) ? 'Searching' :
    /glob|list|ls/.test(n) ? 'Listing' :
    /web|fetch/.test(n) ? 'Looking up' : 'Using ' + name;
  return target ? `${verb} ${String(target).slice(0, 60)}` : verb;
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((c: any) => c && c.type === 'text' && typeof c.text === 'string')
    .map((c: any) => c.text)
    .join('');
}

/** Parse one stdout line of a CLI in stream-json mode. Non-JSON lines are plain text. */
export function parseCliLine(provider: AiProviderId, line: string, state: StreamState): CliEvent[] {
  const trimmed = line.trim();
  if (!trimmed) return [];
  let obj: any;
  try {
    obj = JSON.parse(trimmed);
  } catch {
    return [{ kind: 'text', text: line + '\n' }];
  }
  if (!obj || typeof obj !== 'object') return [];
  if (typeof obj.event === 'string') return parseAgyEvent(obj);
  const out: CliEvent[] = [];
  const sid = obj.session_id ?? obj.sessionId ?? obj.conversation_id ?? obj.conversationId;
  if ((obj.type === 'system' && obj.subtype === 'init') || (sid && obj.type === 'result')) {
    if (typeof sid === 'string' && sid) out.push({ kind: 'session', id: sid });
  }

  switch (obj.type) {
    case 'assistant': {
      const content = obj.message?.content ?? obj.content;
      const text = textOf(content);
      if (provider === 'cursor' || provider === 'agy') {
        const isDelta = obj.timestamp_ms !== undefined || obj.delta === true || obj.subtype === 'delta';
        if (isDelta) {
          state.sawDelta = true;
          if (text) out.push({ kind: 'text', text });
        } else if (!state.sawDelta && text) {
          out.push({ kind: 'text', text });
        }
      } else if (text) {
        out.push({ kind: 'text', text: (state.blocks++ ? '\n\n' : '') + text });
      }
      if (Array.isArray(content)) {
        for (const c of content) {
          if (c?.type === 'tool_use') out.push({ kind: 'activity', label: describeTool(c.name ?? 'tool', c.input) });
        }
      }
      break;
    }
    case 'text':
    case 'message':
    case 'delta': {
      const text = typeof obj.text === 'string' ? obj.text : typeof obj.delta === 'string' ? obj.delta : textOf(obj.content);
      if (text) {
        state.sawDelta = true;
        out.push({ kind: 'text', text });
      }
      break;
    }
    case 'tool_call': {
      if (obj.subtype === 'started' && obj.tool_call && typeof obj.tool_call === 'object') {
        const [name, call] = Object.entries(obj.tool_call)[0] ?? [];
        if (name) out.push({ kind: 'activity', label: describeTool(name, (call as any)?.args) });
      }
      break;
    }
    case 'thinking':
      if (obj.subtype === 'delta') out.push({ kind: 'activity', label: 'Thinking' });
      break;
    case 'result': {
      const text = typeof obj.result === 'string' ? obj.result : textOf(obj.content);
      out.push({ kind: 'result', text: text ?? '', isError: Boolean(obj.is_error) || obj.subtype === 'error' });
      break;
    }
    case 'error':
      out.push({ kind: 'result', text: String(obj.message ?? obj.error ?? 'The CLI reported an error'), isError: true });
      break;
  }
  return out;
}

/** agy's stream: {event: init | step_update | result}, text in step_update.text_delta. */
function parseAgyEvent(obj: any): CliEvent[] {
  const out: CliEvent[] = [];
  switch (obj.event) {
    case 'init':
      if (typeof obj.conversation_id === 'string') out.push({ kind: 'session', id: obj.conversation_id });
      break;
    case 'step_update': {
      const s = obj.step_update ?? {};
      if (s.step_type === 'agent_response' && typeof s.text_delta === 'string' && s.text_delta) out.push({ kind: 'text', text: s.text_delta });
      else if (s.step_type === 'tool' && s.state === 'ACTIVE') out.push({ kind: 'activity', label: describeTool(s.tool_name ?? s.tool_info?.name ?? 'tool', lowerKeys(s.tool_info?.parameters)) });
      break;
    }
    case 'result': {
      const r = obj.result ?? {};
      if (typeof r.conversation_id === 'string') out.push({ kind: 'session', id: r.conversation_id });
      out.push({ kind: 'result', text: typeof r.response === 'string' ? r.response : '', isError: r.status !== undefined && r.status !== 'SUCCESS' });
      break;
    }
    case 'error':
      out.push({ kind: 'result', text: String(obj.error?.message ?? obj.message ?? 'agy reported an error'), isError: true });
      break;
  }
  return out;
}

/** agy names tool parameters "Path", "Query"; describeTool expects snake/lower case. */
function lowerKeys(o: unknown): Record<string, unknown> {
  if (!o || typeof o !== 'object') return {};
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/[A-Z]/g, (c, i) => (i ? '_' : '') + c.toLowerCase()), v]));
}

/** A thread title from its first question. */
export function titleFrom(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > 48 ? one.slice(0, 46).trimEnd() + '…' : one || 'New chat';
}

/** Strict ids and model names only: they reach a command line. */
export const SAFE_ARG = /^[A-Za-z0-9._:\-\[\]=,]{1,80}$/;

/* ------------------------------------------------------------------ */
/* Page context: what the user is looking at when they ask.            */

export interface ChatPageContext {
  /** App view id, e.g. 'trades'. */
  view: string;
  /** Its label, e.g. 'Trades'. */
  label: string;
  /** Item whose card is open, if any. */
  item?: string;
}

/** Per view: what the page shows and which snapshot files answer questions about it. */
export const VIEW_FOCUS: Record<string, string> = {
  dashboard: 'It shows platinum and ducat totals, complete sets and spare parts. Start from data/account.json, data/advisor_summary.json and data/inventory.jsonl.',
  advisor: 'It is the Vault Advisor: what to sell, crack or keep. Start from data/advisor_summary.json, the data/advisor_*.jsonl files and data/vault_relics.jsonl.',
  trades: 'It lists trade history and trading stats. Start from data/trades.jsonl and data/trade_stats.json.',
  explore: 'It is the item browser with live market prices. Start from data/price_watchers.jsonl, data/inventory.jsonl and data/vault_parts.jsonl.',
  inventory: 'It lists items read from screenshots. Start from data/inventory.jsonl and data/vault_parts.jsonl.',
  history: 'It shows recent screenshot scans and vault syncs. Start from data/scan_history.jsonl.',
  'platinum-sales': 'It lists what can be sold for platinum. Start from data/inventory.jsonl, data/vault_parts.jsonl and the advisor sell sections.',
  'baro-kiosk': "It is about melting duplicates into ducats for Baro Ki'Teer. Start from ducatValue in data/inventory.jsonl, data/vault_parts.jsonl and ducats in data/account.json.",
  'mastery-vault': 'It covers mastery progress and relics. Start from data/vault_gear.jsonl, data/vault_relics.jsonl and data/advisor_relic_demand.jsonl.',
  'riven-workshop': 'It grades rivens and prices them. Start from data/vault_mods.jsonl and data/trades.jsonl.',
  'arsenal-build': 'It plans weapon and warframe builds. Start from data/vault_gear.jsonl, data/vault_mods.jsonl and data/vault_loadouts.jsonl.'
};

/** One bracketed line that tells the assistant where the user is in the app. */
export function pageNote(page?: ChatPageContext | null): string {
  if (!page?.label) return '';
  const label = page.label.replace(/[\r\n\]]/g, ' ').slice(0, 60);
  const item = page.item?.replace(/[\r\n"\]]/g, ' ').slice(0, 80);
  const where = `The user is on the "${label}" page of the app${item ? `, with the item card for "${item}" open` : ''}.`;
  const focus = VIEW_FOCUS[page.view] ?? '';
  return `[${where}${focus ? ' ' + focus : ''} Answer with that in mind unless the question is clearly about something else.]`;
}

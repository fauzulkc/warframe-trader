import crypto from 'crypto';
import { getDatabase, persistDatabase } from '../db/database';
import { DEFAULT_AI_PREFS, type AiChatPrefs, type ChatMessage, type ChatThread } from '@shared/ai_chat';

let ready = false;

/** Chat lives in the same vault.sqlite; tables are created on first use. */
function db() {
  const d = getDatabase();
  if (!ready) {
    d.run(`
      CREATE TABLE IF NOT EXISTS chat_threads (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        session_provider TEXT,
        session_id TEXT
      );
      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        provider TEXT,
        model TEXT,
        created_at TEXT NOT NULL,
        duration_ms INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_chat_messages_thread ON chat_messages(thread_id, created_at);
    `);
    ready = true;
  }
  return d;
}

const rows = (sql: string, params: any[] = []) => {
  const res = db().exec(sql, params);
  return res.length ? res[0].values : [];
};

const toThread = ([id, title, createdAt, updatedAt, sp, sid]: any[]): ChatThread => ({
  id: String(id),
  title: String(title),
  createdAt: String(createdAt),
  updatedAt: String(updatedAt),
  sessionProvider: sp ? (String(sp) as ChatThread['sessionProvider']) : undefined,
  sessionId: sid ? String(sid) : undefined
});

export function listThreads(): ChatThread[] {
  return rows('SELECT id, title, created_at, updated_at, session_provider, session_id FROM chat_threads ORDER BY updated_at DESC LIMIT 200').map(toThread);
}

export function getThread(id: string): ChatThread | null {
  const r = rows('SELECT id, title, created_at, updated_at, session_provider, session_id FROM chat_threads WHERE id = ?', [id]);
  return r.length ? toThread(r[0]) : null;
}

export function createThread(title: string): ChatThread {
  const now = new Date().toISOString();
  const thread: ChatThread = { id: crypto.randomUUID(), title, createdAt: now, updatedAt: now };
  db().run('INSERT INTO chat_threads (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)', [thread.id, title, now, now]);
  persistDatabase();
  return thread;
}

export function updateThread(id: string, patch: Partial<Pick<ChatThread, 'title' | 'sessionProvider' | 'sessionId'>>): ChatThread | null {
  const t = getThread(id);
  if (!t) return null;
  const next = { ...t, ...patch, updatedAt: new Date().toISOString() };
  db().run('UPDATE chat_threads SET title = ?, updated_at = ?, session_provider = ?, session_id = ? WHERE id = ?', [
    next.title,
    next.updatedAt,
    next.sessionProvider ?? null,
    next.sessionId ?? null,
    id
  ]);
  persistDatabase();
  return next;
}

export function deleteThread(id: string): void {
  db().run('DELETE FROM chat_messages WHERE thread_id = ?', [id]);
  db().run('DELETE FROM chat_threads WHERE id = ?', [id]);
  persistDatabase();
}

export function listMessages(threadId: string): ChatMessage[] {
  return rows(
    'SELECT id, thread_id, role, content, provider, model, created_at, duration_ms FROM chat_messages WHERE thread_id = ? ORDER BY created_at ASC',
    [threadId]
  ).map(([id, tid, role, content, provider, model, createdAt, dur]) => ({
    id: String(id),
    threadId: String(tid),
    role: String(role) as ChatMessage['role'],
    content: String(content),
    provider: provider ? (String(provider) as ChatMessage['provider']) : undefined,
    model: model ? String(model) : undefined,
    createdAt: String(createdAt),
    durationMs: dur === null || dur === undefined ? undefined : Number(dur)
  }));
}

export function addMessage(msg: Omit<ChatMessage, 'id' | 'createdAt'>): ChatMessage {
  const full: ChatMessage = { ...msg, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  db().run(
    'INSERT INTO chat_messages (id, thread_id, role, content, provider, model, created_at, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [full.id, full.threadId, full.role, full.content, full.provider ?? null, full.model ?? null, full.createdAt, full.durationMs ?? null]
  );
  persistDatabase();
  return full;
}

export function getPrefs(): AiChatPrefs {
  const r = rows("SELECT value FROM settings WHERE key = 'aiChat'");
  if (!r.length) return structuredClone(DEFAULT_AI_PREFS);
  try {
    const saved = JSON.parse(String(r[0][0]));
    return { ...DEFAULT_AI_PREFS, ...saved, models: { ...DEFAULT_AI_PREFS.models, ...(saved.models ?? {}) } };
  } catch {
    return structuredClone(DEFAULT_AI_PREFS);
  }
}

export function savePrefs(patch: Partial<AiChatPrefs>): AiChatPrefs {
  const cur = getPrefs();
  const next: AiChatPrefs = { ...cur, ...patch, models: { ...cur.models, ...(patch.models ?? {}) } };
  db().run("INSERT INTO settings (key, value) VALUES ('aiChat', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [JSON.stringify(next)]);
  persistDatabase();
  return next;
}

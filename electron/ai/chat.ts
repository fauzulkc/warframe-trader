import fs from 'fs';
import path from 'path';
import { spawn, type ChildProcess } from 'child_process';
import {
  newStreamState,
  parseCliLine,
  titleFrom,
  PROVIDER_LABELS,
  type AiProviderId,
  type ChatMessage,
  type ChatStreamEvent,
  type ChatThread,
  pageNote,
  type ChatPageContext
} from '@shared/ai_chat';
import { buildCommand, detectProviders, killTree } from './providers';
import { sessionPreamble, writeWorkspace, type VaultSnapshot } from './context';
import * as store from './store';

const TURN_TIMEOUT_MS = 6 * 60_000;
/** Past messages replayed when a thread moves to another CLI (which cannot resume the old session). */
const RECAP_MESSAGES = 12;

export interface ChatServiceDeps {
  /** Folder for the chat workspace, e.g. %APPDATA%/warframe-trader/ai-chat. */
  workspaceDir: () => string;
  gather: () => Promise<VaultSnapshot>;
  emit: (event: ChatStreamEvent) => void;
}

export interface SendInput {
  threadId?: string;
  text: string;
  provider?: AiProviderId;
  model?: string;
  /** The page the user is on, so the answer can focus on it. */
  page?: ChatPageContext | null;
}

function recap(messages: ChatMessage[]): string {
  const last = messages.filter(m => m.role !== 'error').slice(-RECAP_MESSAGES);
  if (!last.length) return '';
  return (
    '\n\nEarlier in this conversation (with another assistant):\n' +
    last.map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 1500)}`).join('\n\n')
  );
}

export class ChatService {
  private running = new Map<string, ChildProcess>();

  constructor(private deps: ChatServiceDeps) {}

  isBusy(threadId: string) {
    return this.running.has(threadId);
  }

  cancel(threadId: string): boolean {
    const child = this.running.get(threadId);
    if (!child) return false;
    (child as any).__cancelled = true;
    killTree(child);
    return true;
  }

  cancelAll() {
    for (const id of this.running.keys()) this.cancel(id);
  }

  /** Stores the question, starts the CLI, and resolves once the thread is ready; the reply streams as events. */
  async send(input: SendInput): Promise<{ thread: ChatThread; message: ChatMessage }> {
    const text = input.text.trim();
    if (!text) throw new Error('Empty message');
    const prefs = store.getPrefs();
    const provider = input.provider ?? prefs.provider;
    const model = input.model ?? prefs.models[provider] ?? '';

    let thread = input.threadId ? store.getThread(input.threadId) : null;
    if (!thread) thread = store.createThread(titleFrom(text));
    if (this.running.has(thread.id)) throw new Error('Still answering the last message in this chat.');

    const history = store.listMessages(thread.id);
    const userMsg = store.addMessage({ threadId: thread.id, role: 'user', content: text, provider, model });
    thread = store.updateThread(thread.id, {}) ?? thread;

    void this.run(thread, text, provider, model, history, input.page);
    return { thread, message: userMsg };
  }

  private async run(thread: ChatThread, text: string, provider: AiProviderId, model: string, history: ChatMessage[], page?: ChatPageContext | null) {
    const { emit } = this.deps;
    const started = Date.now();
    emit({ threadId: thread.id, kind: 'start', provider });

    const finish = (role: 'assistant' | 'error', content: string, sessionId?: string) => {
      this.running.delete(thread.id);
      const message = store.addMessage({ threadId: thread.id, role, content, provider, model, durationMs: Date.now() - started });
      const patch = sessionId ? { sessionProvider: provider, sessionId } : {};
      const next = store.updateThread(thread.id, patch) ?? thread;
      emit({ threadId: thread.id, kind: 'done', message, thread: next });
    };

    let prompt: string;
    let cwd: string;
    try {
      const providers = await detectProviders(store.getPrefs());
      const info = providers.find(p => p.id === provider);
      if (!info?.available) {
        finish('error', info?.problem ?? `${PROVIDER_LABELS[provider]} is not available.`);
        return;
      }
      emit({ threadId: thread.id, kind: 'activity', label: 'Reading your vault' });
      cwd = this.deps.workspaceDir();
      fs.mkdirSync(cwd, { recursive: true });
      const { brief } = writeWorkspace(cwd, await this.deps.gather());
      const resumable = thread.sessionProvider === provider && thread.sessionId;
      const where = pageNote(page);
      const question = where ? `${where}\n\n${text}` : text;
      prompt = resumable
        ? `[The files in ./data were refreshed just now (${new Date().toISOString()}). Re-read them if the answer depends on current numbers.]\n${question}`
        : `${sessionPreamble(brief)}${history.length ? recap(history) : ''}\n\n---\n\nQuestion: ${question}`;
    } catch (err: any) {
      finish('error', `Could not prepare the chat: ${err?.message ?? err}`);
      return;
    }

    const sessionId = thread.sessionProvider === provider ? thread.sessionId : undefined;
    const command = buildCommand(provider, { cwd, model, sessionId, prefs: store.getPrefs() });
    const files = { ...(command.files ?? {}), ...(command.promptFile ? { [command.promptFile]: prompt } : {}) };
    for (const [rel, content] of Object.entries(files)) {
      const file = path.join(cwd, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content, 'utf8');
    }

    let child: ChildProcess;
    try {
      child = spawn(command.cmd, command.args, { cwd: command.cwd, windowsHide: true, env: { ...process.env, NO_COLOR: '1' } });
    } catch (err: any) {
      finish('error', `Could not start ${PROVIDER_LABELS[provider]}: ${err?.message ?? err}`);
      return;
    }
    this.running.set(thread.id, child);

    const state = newStreamState();
    let streamed = '';
    /** Text since the last tool call: the answer, without "let me check the files" preambles. */
    let segment = '';
    let result: { text: string; isError: boolean } | null = null;
    let newSession: string | undefined;
    let stderr = '';
    let buf = '';
    let done = false;

    const timer = setTimeout(() => {
      (child as any).__timedOut = true;
      killTree(child);
    }, TURN_TIMEOUT_MS);

    const handleLine = (line: string) => {
      for (const ev of parseCliLine(provider, line, state)) {
        if (ev.kind === 'session') newSession = ev.id;
        else if (ev.kind === 'text') {
          streamed += ev.text;
          segment += ev.text;
          emit({ threadId: thread.id, kind: 'text', text: ev.text });
        } else if (ev.kind === 'activity') {
          if (ev.label !== 'Thinking') segment = '';
          emit({ threadId: thread.id, kind: 'activity', label: ev.label });
        }
        else if (ev.kind === 'result') result = { text: ev.text, isError: ev.isError };
      }
    };

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      buf += chunk;
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        handleLine(buf.slice(0, i).replace(/\r$/, ''));
        buf = buf.slice(i + 1);
      }
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-4000);
    });

    const end = (code: number | null, spawnError?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (buf.trim()) handleLine(buf);
      const r = result as { text: string; isError: boolean } | null;
      if ((child as any).__cancelled) {
        finish('error', streamed.trim() ? `${streamed.trim()}\n\n_(stopped)_` : 'Stopped.', newSession);
      } else if ((child as any).__timedOut) {
        finish('error', `${PROVIDER_LABELS[provider]} took longer than ${TURN_TIMEOUT_MS / 60000} minutes and was stopped.`, newSession);
      } else if (spawnError) {
        finish('error', `Could not start ${PROVIDER_LABELS[provider]}: ${spawnError.message}`);
      } else if (r && !r.isError && (r.text.trim() || streamed.trim())) {
        finish('assistant', segment.trim() || r.text.trim() || streamed.trim(), newSession);
      } else if (!r && code === 0 && streamed.trim()) {
        finish('assistant', streamed.trim(), newSession);
      } else {
        const detail = (r?.text || stderr || streamed).replace(/\0/g, '').trim().slice(-1200);
        // Maybe a session the CLI no longer knows: forget it so the next message starts fresh.
        if (sessionId) store.updateThread(thread.id, { sessionProvider: undefined, sessionId: undefined });
        finish('error', `${PROVIDER_LABELS[provider]} failed${code !== null ? ` (exit ${code})` : ''}.${detail ? `\n\n${detail}` : ''}`);
      }
    };
    child.on('error', err => end(null, err));
    child.on('close', code => end(code));

    if (!command.promptFile) {
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(prompt, 'utf8');
    } else {
      child.stdin?.end();
    }
  }
}

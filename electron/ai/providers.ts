import { spawn, type ChildProcess } from 'child_process';
import { PROVIDER_LABELS, PROVIDER_MODELS, SAFE_ARG, type AiChatPrefs, type AiProviderId, type AiProviderInfo } from '@shared/ai_chat';
import { toWslPath } from './context';

const isWin = process.platform === 'win32';

/** How to start one CLI turn. The prompt always goes in on stdin, never on the command line. */
export interface CliCommand {
  cmd: string;
  args: string[];
  cwd: string;
  /** agy reads its prompt from a file in the workspace; see buildCommand. */
  promptFile?: string;
  /** Files to write into the workspace before starting (relative path → content). */
  files?: Record<string, string>;
}

/** Tools Claude may use: reading and searching the snapshot, nothing else. */
const CLAUDE_READ_TOOLS = 'Read,Grep,Glob';
const CLAUDE_DENIED = 'Bash,Edit,Write,MultiEdit,NotebookEdit,WebFetch,WebSearch,Task,Agent';

export function buildCommand(
  provider: AiProviderId,
  opts: { cwd: string; model?: string; sessionId?: string; prefs: AiChatPrefs }
): CliCommand {
  const model = opts.model && SAFE_ARG.test(opts.model) ? opts.model : '';
  const session = opts.sessionId && SAFE_ARG.test(opts.sessionId) ? opts.sessionId : '';

  switch (provider) {
    case 'claude': {
      const args = [
        '-p',
        '--output-format', 'stream-json',
        '--verbose',
        '--allowedTools', CLAUDE_READ_TOOLS,
        '--disallowedTools', CLAUDE_DENIED,
        // No MCP servers: faster start, and nothing outside the snapshot.
        '--strict-mcp-config'
      ];
      if (model) args.push('--model', model);
      if (session) args.push('--resume', session);
      return { cmd: 'claude', args, cwd: opts.cwd };
    }
    case 'cursor': {
      // `--mode ask` is Cursor's read-only Q&A mode.
      const cli = ['agent', '-p', '--output-format', 'stream-json', '--stream-partial-output', '--mode', 'ask', '--trust'];
      if (model) cli.push('--model', model);
      if (session) cli.push('--resume', session);
      return isWin ? { cmd: 'cmd.exe', args: ['/d', '/s', '/c', ...cli], cwd: opts.cwd } : { cmd: cli[0], args: cli.slice(1), cwd: opts.cwd };
    }
    case 'agy': {
      // agy lives in WSL. wsl.exe mangles quotes in an inline command, so the call goes in a
      // script file in the shared workspace, which also holds the prompt. `--mode plan` keeps it read-only.
      const distro = SAFE_ARG.test(opts.prefs.wslDistro) ? opts.prefs.wslDistro : 'Ubuntu';
      const parts = ['exec agy -p "$(cat .turn/prompt.md)"', '--output-format stream-json', '--mode plan'];
      if (model) parts.push(`--model ${model}`);
      if (session) parts.push(`--conversation ${session}`);
      return {
        cmd: 'wsl.exe',
        args: ['-d', distro, '--cd', toWslPath(opts.cwd), '--', 'bash', '-l', '.turn/run.sh'],
        cwd: opts.cwd,
        promptFile: '.turn/prompt.md',
        files: { '.turn/run.sh': `#!/usr/bin/env bash\n${parts.join(' ')} < /dev/null\n` }
      };
    }
  }
}

/** Run a short command and collect its output (for version checks). */
function probe(cmd: string, args: string[], timeoutMs = 20000): Promise<{ ok: boolean; out: string }> {
  return new Promise(resolve => {
    let out = '';
    let child: ChildProcess;
    try {
      child = spawn(cmd, args, { windowsHide: true });
    } catch (err: any) {
      resolve({ ok: false, out: String(err?.message ?? err) });
      return;
    }
    const timer = setTimeout(() => {
      killTree(child);
      resolve({ ok: false, out: 'timed out' });
    }, timeoutMs);
    child.stdout?.on('data', d => (out += d));
    child.stderr?.on('data', d => (out += d));
    child.on('error', err => {
      clearTimeout(timer);
      resolve({ ok: false, out: String(err.message) });
    });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ ok: code === 0, out: out.replace(/\0/g, '').trim() });
    });
  });
}

const firstLine = (s: string) => s.split(/\r?\n/).find(l => l.trim())?.trim().slice(0, 60);

let cache: { at: number; list: AiProviderInfo[] } | null = null;

export async function detectProviders(prefs: AiChatPrefs, force = false): Promise<AiProviderInfo[]> {
  if (!force && cache && Date.now() - cache.at < 5 * 60_000) return cache.list;
  const distro = SAFE_ARG.test(prefs.wslDistro) ? prefs.wslDistro : 'Ubuntu';
  const [claude, cursor, agy] = await Promise.all([
    probe('claude', ['--version']),
    isWin ? probe('cmd.exe', ['/d', '/s', '/c', 'agent', '--version']) : probe('agent', ['--version']),
    isWin ? probe('wsl.exe', ['-d', distro, '--', 'bash', '-lc', 'agy --version'], 30000) : probe('agy', ['--version'])
  ]);
  const info = (id: AiProviderId, r: { ok: boolean; out: string }, missing: string): AiProviderInfo => ({
    id,
    label: PROVIDER_LABELS[id],
    available: r.ok,
    version: r.ok ? firstLine(r.out) : undefined,
    problem: r.ok ? undefined : /timed out/.test(r.out) ? `${PROVIDER_LABELS[id]} did not answer in time.` : missing,
    models: PROVIDER_MODELS[id]
  });
  const list = [
    info('claude', claude, 'Claude Code CLI not found. Install it and sign in with `claude` once.'),
    info('cursor', cursor, 'Cursor Agent CLI not found. Install it and run `agent login` once.'),
    info('agy', agy, `agy not found in WSL (${distro}). Check the distro name, or install agy there and sign in.`)
  ];
  cache = { at: Date.now(), list };
  return list;
}

/** Stop a CLI and anything it started (cmd.exe and wsl.exe wrap the real process). */
export function killTree(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null) return;
  if (isWin) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }).on('error', () => undefined);
  } else {
    child.kill('SIGTERM');
  }
}

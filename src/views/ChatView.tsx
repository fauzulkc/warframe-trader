import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  BellPlus,
  Check,
  FolderOpen,
  History,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  PanelTop,
  RefreshCw,
  ScrollText,
  Square,
  Trash2,
  Eye,
  X,
  MapPin
} from 'lucide-react';
import { useStore, TAB_IDS, type TabId } from '../store/useStore';
import { ItemThumbnail } from '../components/WarframeIcons';
import { NAV } from '../components/nav';
import { renderMarkdown } from '../lib/markdown';
import {
  extractActions,
  PROVIDER_LABELS,
  PROVIDER_MODELS,
  type AiChatPrefs,
  type AiProviderId,
  type AiProviderInfo,
  type ChatAction,
  type ChatMessage,
  type ChatPageContext,
  type ChatThread
} from '@shared/ai_chat';

const GENERAL_SUGGESTIONS = [
  'What should I sell right now, and for how much?',
  'Which relics are worth cracking first?',
  'How did my trading go over the last two weeks?',
  'What is worth farming for platinum?'
];

/** Questions that fit the page the user is on; general ones fill the rest. */
const PAGE_SUGGESTIONS: Partial<Record<TabId, string[]>> = {
  dashboard: ['What should I sell right now, and for how much?', 'Where is most of my platinum tied up?'],
  advisor: ['Which relics are worth cracking first?', 'Walk me through the top advisor picks'],
  trades: ['How did my trading go over the last two weeks?', 'Who are my best trade partners?'],
  'platinum-sales': ['Which of these should I list first, and at what price?', 'Price my top sellables for trade chat'],
  'baro-kiosk': ['What should I keep for Baro ducats?', 'Which duplicates are better sold than melted?'],
  explore: ['Set price watches for my most valuable sellables', 'What is worth buying cheap right now?'],
  inventory: ['What in my inventory is worth selling?', 'Which duplicates can I get rid of?'],
  'mastery-vault': ['What should I level next for mastery?', 'Which vaulted relics should I keep?'],
  'riven-workshop': ['How have my riven trades gone?'],
  'arsenal-build': ['Which mods do I own but never use in a build?']
};

const PROVIDER_ORDER: AiProviderId[] = ['claude', 'cursor', 'agy'];
const MIN_W = 340;
const MAX_W = 760;

function ago(iso: string): string {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}

function readWidth(): number {
  const n = Number(localStorage.getItem('wt.chatWidth'));
  return n >= MIN_W && n <= MAX_W ? n : 420;
}

interface Live {
  text: string;
  activity: string;
  provider: AiProviderId;
}

/* ------------------------------------------------------------------ */

const ActionCard: React.FC<{ action: ChatAction }> = ({ action }) => {
  const { addWatcher, logTrade, openItem, setActiveTab } = useStore();
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');

  const run = async () => {
    setState('busy');
    try {
      if (action.type === 'watch') await addWatcher({ name: action.name, side: action.side, target: action.target, rank: action.rank });
      else if (action.type === 'trade') await logTrade({ kind: action.kind, name: action.name, quantity: action.quantity, plat: action.plat, partner: action.partner });
      else if (action.type === 'open') openItem(action.name);
      else if (action.type === 'goto' && (TAB_IDS as string[]).includes(action.view)) setActiveTab(action.view as TabId);
      setState(action.type === 'watch' || action.type === 'trade' ? 'done' : 'idle');
    } catch {
      setState('idle');
    }
  };

  const name = 'name' in action ? action.name : undefined;
  const [Icon, title, detail, verb] =
    action.type === 'watch'
      ? [BellPlus, action.name, `Watch to ${action.side === 'SELL' ? 'sell at ≥' : 'buy at ≤'} ${action.target}p${action.rank !== undefined ? ` · rank ${action.rank}` : ''}`, 'Add watch']
      : action.type === 'trade'
        ? [ScrollText, action.name, `Log ${action.kind === 'SELL' ? 'sale' : 'purchase'} · ${action.quantity}× for ${action.plat}p${action.partner ? ` · ${action.partner}` : ''}`, 'Log trade']
        : action.type === 'open'
          ? [Eye, action.name, 'Show item card', 'Open']
          : [PanelTop, `Go to ${action.view}`, 'Open this page', 'Go'];

  return (
    <div className="flex items-center gap-3 p-2.5 pr-3 rounded-xl bg-white/[0.03] border border-white/[0.07]">
      {name ? (
        <ItemThumbnail name={name} size="sm" interactive />
      ) : (
        <div className="w-10 h-10 rounded-lg bg-white/[0.04] flex items-center justify-center">
          <Icon className="w-4 h-4 text-zinc-500" />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="text-[13px] text-white truncate">{title}</div>
        <div className="text-[11.5px] text-zinc-500 flex items-center gap-1.5">
          <Icon className="w-3 h-3 opacity-70" /> {detail}
        </div>
      </div>
      <button onClick={run} disabled={state !== 'idle'} className={state === 'done' ? 'btn-ghost !text-emerald-300' : 'btn-secondary'}>
        {state === 'busy' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : state === 'done' ? <Check className="w-3.5 h-3.5" /> : null}
        {state === 'done' ? 'Done' : verb}
      </button>
    </div>
  );
};

const Bubble: React.FC<{ msg: ChatMessage; itemLink: (n: string) => (() => void) | null }> = ({ msg, itemLink }) => {
  const parsed = useMemo(() => (msg.role === 'assistant' ? extractActions(msg.content) : { text: msg.content, actions: [] }), [msg]);
  if (msg.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[78%] px-4 py-2.5 rounded-2xl rounded-br-md bg-plat/[0.10] border border-plat/20 text-[13.5px] text-zinc-100 whitespace-pre-wrap">{msg.content}</div>
      </div>
    );
  }
  const isError = msg.role === 'error';
  return (
    <div className="max-w-[88%]">
      <div className="flex items-center gap-2 mb-1.5 text-[11px] text-zinc-500">
        <span className="font-semibold text-zinc-400">{msg.provider ? PROVIDER_LABELS[msg.provider] : 'Assistant'}</span>
        {msg.model && <span>{msg.model}</span>}
        {msg.durationMs !== undefined && <span>· {(msg.durationMs / 1000).toFixed(1)}s</span>}
      </div>
      <div className={`text-[13.5px] leading-relaxed ${isError ? 'text-rose-200/90 whitespace-pre-wrap' : 'text-zinc-300'}`}>
        {isError ? parsed.text : renderMarkdown(parsed.text, { itemLink })}
      </div>
      {parsed.actions.length > 0 && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {parsed.actions.map((a, i) => <ActionCard key={i} action={a} />)}
        </div>
      )}
    </div>
  );
};


/* ------------------------------------------------------------------ */

/**
 * The AI chat, docked beside whatever page is open ("side") or covering it ("full").
 * It stays mounted while closed so a running answer keeps streaming in.
 */
export const ChatPanel: React.FC = () => {
  const api = window.electronAPI;
  const { browseByName, openItem, pushToast, setChatPanel } = useStore();
  const mode = useStore(s => s.chatPanel);
  const activeTab = useStore(s => s.activeTab);
  const openItemName = useStore(s => s.openItemName);
  const [providers, setProviders] = useState<AiProviderInfo[] | null>(null);
  const [prefs, setPrefs] = useState<AiChatPrefs | null>(null);
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [live, setLive] = useState<Record<string, Live>>({});
  const [draft, setDraft] = useState('');
  const [detecting, setDetecting] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [usePage, setUsePage] = useState(true);
  const [width, setWidth] = useState(readWidth);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const threadRef = useRef<string | null>(null);
  threadRef.current = threadId;

  const full = mode === 'full';
  const open = mode !== 'closed';

  // The item drawer sits left of the docked panel, so both stay usable together.
  useEffect(() => {
    document.documentElement.style.setProperty('--chat-w', mode === 'side' ? `${width}px` : '0px');
  }, [mode, width]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // A new page or item card puts the page context back on.
  useEffect(() => setUsePage(true), [activeTab, openItemName]);

  const pageLabel = NAV.find(n => n.id === activeTab)?.label;
  const page: ChatPageContext | null =
    usePage && pageLabel && activeTab !== 'settings' ? { view: activeTab, label: pageLabel, item: openItemName ?? undefined } : null;

  const itemLink = useCallback(
    (name: string) => {
      const hit = browseByName.get(name.toLowerCase()) ?? browseByName.get(name.replace(/\s*\(.*\)$/, '').toLowerCase());
      return hit ? () => openItem(hit.name) : null;
    },
    [browseByName, openItem]
  );

  const detect = async (force = false) => {
    if (!api) return;
    setDetecting(true);
    setProviders(await api.aiProviders(force));
    setDetecting(false);
  };

  // Bootstrap: providers, prefs, threads, and the stream of replies.
  useEffect(() => {
    if (!api) return;
    void detect();
    api.aiGetPrefs().then(setPrefs);
    api.aiListThreads().then(setThreads);

    return api.onAiChatEvent(ev => {
      if (ev.kind === 'start') setLive(l => ({ ...l, [ev.threadId]: { text: '', activity: 'Starting', provider: ev.provider } }));
      else if (ev.kind === 'text') setLive(l => (l[ev.threadId] ? { ...l, [ev.threadId]: { ...l[ev.threadId], text: l[ev.threadId].text + ev.text } } : l));
      else if (ev.kind === 'activity') setLive(l => (l[ev.threadId] ? { ...l, [ev.threadId]: { ...l[ev.threadId], activity: ev.label } } : l));
      else if (ev.kind === 'done') {
        setLive(l => {
          const { [ev.threadId]: _, ...rest } = l;
          return rest;
        });
        setThreads(ts => [ev.thread, ...ts.filter(t => t.id !== ev.thread.id)]);
        if (threadRef.current === ev.threadId) setMessages(ms => [...ms, ev.message]);
      }
    });
  }, []);

  // A question handed over from elsewhere ("Ask AI about this"): start a fresh chat with it ready to send.
  const chatDraft = useStore(s => s.chatDraft);
  useEffect(() => {
    const pending = chatDraft && useStore.getState().takeChatDraft();
    if (!pending) return;
    setThreadId(null);
    setShowHistory(false);
    setDraft(pending);
    inputRef.current?.focus();
  }, [chatDraft]);

  useEffect(() => {
    if (!api || !threadId) {
      setMessages([]);
      return;
    }
    api.aiGetMessages(threadId).then(setMessages);
  }, [threadId]);

  const current = threadId ? live[threadId] : undefined;

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, current?.text, current?.activity, mode]);

  const provider = prefs?.provider ?? 'claude';
  const info = providers?.find(p => p.id === provider);
  const model = prefs?.models[provider] ?? '';

  const savePrefs = async (patch: Partial<AiChatPrefs>) => {
    if (!api) return;
    setPrefs(await api.aiSavePrefs(patch));
  };

  const send = async (text = draft) => {
    if (!api || !text.trim() || current) return;
    setDraft('');
    try {
      const { thread, message } = await api.aiSend({ threadId: threadId ?? undefined, text, provider, model, page });
      setThreads(ts => [thread, ...ts.filter(t => t.id !== thread.id)]);
      if (thread.id !== threadId) {
        threadRef.current = thread.id;
        setThreadId(thread.id);
        setMessages([message]);
      } else {
        setMessages(ms => [...ms, message]);
      }
    } catch (err: any) {
      setDraft(text);
      pushToast({ kind: 'error', title: 'Could not send', detail: String(err?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') });
    }
  };

  const stop = () => threadId && api?.aiCancel(threadId);

  const remove = async (id: string) => {
    await api?.aiDeleteThread(id);
    setThreads(ts => ts.filter(t => t.id !== id));
    if (id === threadId) setThreadId(null);
  };

  const pick = (id: string) => {
    setThreadId(id);
    setShowHistory(false);
  };

  const newChat = () => {
    setThreadId(null);
    setDraft('');
    setShowHistory(false);
    inputRef.current?.focus();
  };

  // Autosize the composer.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [draft]);

  // Drag the left edge to resize the docked panel.
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    let next = startW;
    const move = (ev: PointerEvent) => {
      next = Math.min(MAX_W, Math.max(MIN_W, startW + (startX - ev.clientX)));
      setWidth(next);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      localStorage.setItem('wt.chatWidth', String(next));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const suggestions = useMemo(() => {
    const own = openItemName && page?.item
      ? [`Should I sell, keep or buy ${openItemName}?`, `What is ${openItemName} worth right now?`]
      : (page && PAGE_SUGGESTIONS[page.view as TabId]) ?? [];
    return [...own, ...GENERAL_SUGGESTIONS.filter(s => !own.includes(s))].slice(0, full ? 6 : 4);
  }, [openItemName, page?.view, page?.item, full]);

  if (!api) return null;

  const empty = !threadId && !messages.length;
  const title = threads.find(t => t.id === threadId)?.title ?? 'New chat';

  const threadList = (
    <div className="flex-1 overflow-y-auto space-y-0.5">
      {threads.map(t => (
        <div
          key={t.id}
          onClick={() => pick(t.id)}
          className={`group flex items-center gap-2 px-2.5 py-2 rounded-lg cursor-pointer text-[12.5px] transition-colors ${
            t.id === threadId ? 'bg-white/[0.07] text-white' : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
          }`}
        >
          {live[t.id] ? <Loader2 className="w-3 h-3 shrink-0 animate-spin text-plat" /> : null}
          <span className="flex-1 truncate">{t.title}</span>
          <span className="text-[10.5px] text-zinc-600 group-hover:hidden">{ago(t.updatedAt)}</span>
          <button
            onClick={e => {
              e.stopPropagation();
              void remove(t.id);
            }}
            className="hidden group-hover:block text-zinc-600 hover:text-rose-300"
            aria-label="Delete chat"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      {!threads.length && <p className="px-2.5 py-3 text-[12px] text-zinc-600">Chats are saved in your vault on this PC.</p>}
    </div>
  );

  const conversation = (
    <section className="flex-1 min-w-0 flex flex-col min-h-0 relative">
      {/* Title row */}
      <header className="flex items-center gap-1 px-2.5 h-11 border-b border-white/[0.06] shrink-0">
        {!full && (
          <button onClick={() => setShowHistory(h => !h)} className={`icon-btn ${showHistory ? '!text-plat-light' : ''}`} title="Chat history">
            <History className="w-4 h-4" />
          </button>
        )}
        <div className="flex-1 min-w-0 px-1 text-[13px] text-zinc-200 truncate">{title}</div>
        <button onClick={newChat} className="icon-btn" title="New chat">
          <MessageSquarePlus className="w-4 h-4" />
        </button>
        <button onClick={() => detect(true)} className="icon-btn" title="Check the CLIs again">
          <RefreshCw className={`w-3.5 h-3.5 ${detecting ? 'animate-spin' : ''}`} />
        </button>
        <button onClick={() => api.aiOpenWorkspace()} className="icon-btn" title="Open the data snapshot the assistant reads">
          <FolderOpen className="w-3.5 h-3.5" />
        </button>
        <button onClick={() => setChatPanel(full ? 'side' : 'full')} className="icon-btn" title={full ? 'Dock beside the page' : 'Expand to full view'}>
          {full ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>
        <button onClick={() => setChatPanel('closed')} className="icon-btn" title="Close (Ctrl+J)">
          <X className="w-4 h-4" />
        </button>
      </header>

      {/* Provider + model */}
      <div className="px-3 pt-2.5 pb-2 border-b border-white/[0.06] space-y-2 shrink-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          {PROVIDER_ORDER.map(id => {
            const p = providers?.find(x => x.id === id);
            const on = provider === id;
            return (
              <button
                key={id}
                onClick={() => savePrefs({ provider: id })}
                title={p ? (p.available ? p.version : p.problem) : 'Checking…'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] border transition-colors ${
                  on ? 'border-plat/40 bg-plat/[0.08] text-white' : 'border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.16]'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${!p ? 'bg-zinc-600 animate-pulse' : p.available ? 'bg-emerald-400/80' : 'bg-rose-400/70'}`} />
                {PROVIDER_LABELS[id]}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {PROVIDER_MODELS[provider].map(m => (
            <button
              key={m.id || 'default'}
              onClick={() => savePrefs({ models: { ...prefs!.models, [provider]: m.id } })}
              className={`chip !cursor-pointer ${model === m.id ? '!border-plat/40 !text-plat-light' : 'hover:!text-zinc-100'}`}
            >
              {m.label}
            </button>
          ))}
          {provider === 'agy' && prefs && (
            <label className="chip gap-1.5">
              WSL
              <input
                className="bg-transparent outline-none w-[96px] text-zinc-200"
                defaultValue={prefs.wslDistro}
                onBlur={e => e.target.value.trim() && e.target.value !== prefs.wslDistro && savePrefs({ wslDistro: e.target.value.trim() }).then(() => detect(true))}
              />
            </label>
          )}
        </div>
        {info && !info.available && <p className="text-[12px] text-rose-200/80">{info.problem}</p>}
      </div>

      {/* Messages */}
      <div ref={scrollRef} className={`flex-1 overflow-y-auto py-4 space-y-5 ${full ? 'px-6' : 'px-4'}`}>
        {empty && (
          <div className="h-full flex flex-col items-center justify-center text-center">
            <div className={`font-display text-white tracking-wide ${full ? 'text-2xl' : 'text-lg'}`}>Ask about your vault</div>
            <p className="mt-2 text-[12.5px] text-zinc-500 max-w-md">
              Runs {PROVIDER_LABELS[provider]} on this PC, read-only, over a fresh snapshot of your vault, trades and price watches
              {page ? `, focused on ${page.item ?? `the ${page.label} page`}` : ''}.
            </p>
            <div className={`mt-5 flex flex-wrap justify-center gap-2 ${full ? 'max-w-2xl' : ''}`}>
              {suggestions.map(s => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  disabled={!info?.available}
                  className="px-3 py-2 rounded-xl text-[12px] text-zinc-300 bg-white/[0.03] border border-white/[0.07] hover:border-plat/30 hover:text-white transition-colors disabled:opacity-40 text-left"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map(m => (
          <Bubble key={m.id} msg={m} itemLink={itemLink} />
        ))}
        {current && (
          <div className="max-w-[88%]">
            <div className="flex items-center gap-2 mb-1.5 text-[11px] text-zinc-500">
              <span className="font-semibold text-zinc-400">{PROVIDER_LABELS[current.provider]}</span>
              <Loader2 className="w-3 h-3 animate-spin text-plat" />
              <span>{current.activity}</span>
            </div>
            {current.text && <div className="text-[13.5px] leading-relaxed text-zinc-300">{renderMarkdown(extractActions(current.text).text, { itemLink })}</div>}
          </div>
        )}
      </div>

      {/* History overlay (docked mode) */}
      {!full && showHistory && (
        <div className="absolute inset-x-0 top-11 bottom-0 z-10 bg-[#0b0d12]/[0.97] backdrop-blur p-2 flex flex-col animate-fade-in">
          {threadList}
        </div>
      )}

      {/* Composer */}
      <div className="p-3 border-t border-white/[0.06] shrink-0">
        {pageLabel && activeTab !== 'settings' && (
          <div className="mb-2 flex items-center gap-1.5">
            <button
              onClick={() => setUsePage(u => !u)}
              title={usePage ? 'The assistant focuses on this page. Click to ask without it.' : 'Click to focus the assistant on this page'}
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] border transition-colors ${
                usePage ? 'border-plat/25 bg-plat/[0.06] text-plat-light' : 'border-white/[0.07] text-zinc-600 line-through'
              }`}
            >
              <MapPin className="w-3 h-3" />
              {openItemName ? openItemName : `${pageLabel} page`}
            </button>
          </div>
        )}
        <div className="flex items-end gap-2 rounded-2xl bg-black/25 border border-white/[0.08] focus-within:border-plat/30 px-3 py-2">
          <textarea
            ref={inputRef}
            rows={1}
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                if (current) stop();
                else if (showHistory) setShowHistory(false);
              }
            }}
            placeholder={info?.available === false ? `${PROVIDER_LABELS[provider]} is not available` : `Ask ${PROVIDER_LABELS[provider]}…`}
            className="flex-1 resize-none bg-transparent outline-none text-[13.5px] text-zinc-100 placeholder:text-zinc-600 py-1 max-h-[180px]"
          />
          {current ? (
            <button onClick={stop} className="icon-btn !w-8 !h-8" title="Stop (Esc)">
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          ) : (
            <button
              onClick={() => send()}
              disabled={!draft.trim() || info?.available === false}
              className="w-8 h-8 rounded-full flex items-center justify-center bg-plat text-dark-950 disabled:bg-white/[0.06] disabled:text-zinc-600 transition-colors"
              title="Send (Enter)"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          )}
        </div>
        <div className="mt-1.5 px-1 text-[10.5px] text-zinc-600 flex gap-3">
          <span><span className="kbd">Enter</span> send</span>
          <span><span className="kbd">Esc</span> stop</span>
          <span><span className="kbd">Ctrl</span>+<span className="kbd">J</span> hide</span>
          {full && <span className="ml-auto">Read-only: the assistant proposes, you apply</span>}
        </div>
      </div>
    </section>
  );

  return (
    <aside
      className={`relative shrink-0 min-h-0 flex bg-[#0a0c11]/80 ${open ? '' : 'hidden'} ${full ? 'flex-1 min-w-0' : 'border-l border-white/[0.07]'}`}
      style={full ? undefined : { width }}
      aria-label="AI chat"
    >
      {!full && (
        <div
          onPointerDown={startResize}
          className="absolute left-0 inset-y-0 w-1.5 -translate-x-1/2 cursor-col-resize z-20 hover:bg-plat/30 transition-colors"
          title="Drag to resize"
        />
      )}
      {full && (
        <div className="w-[240px] shrink-0 border-r border-white/[0.07] p-2 flex flex-col min-h-0">
          <button onClick={newChat} className="btn-secondary w-full justify-center mb-2">
            <MessageSquarePlus className="w-4 h-4" /> New chat
          </button>
          {threadList}
        </div>
      )}
      {conversation}
    </aside>
  );
};

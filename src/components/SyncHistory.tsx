import React, { useState } from 'react';
import { Clipboard, FolderOpen, Folder, History, Keyboard, MessageCircle, MousePointerClick, ChevronDown, Undo2, ImageIcon, BookText } from 'lucide-react';
import { useStore } from '../store/useStore';
import { ItemThumbnail } from './WarframeIcons';
import type { SyncSource } from '@shared/types';

const SOURCES: Record<SyncSource, { label: string; icon: React.ElementType }> = {
  paste: { label: 'Pasted', icon: Clipboard },
  drop: { label: 'Dropped', icon: MousePointerClick },
  files: { label: 'Picked files', icon: FolderOpen },
  folder: { label: 'Folder', icon: Folder },
  rescan: { label: 'Re-scan', icon: History },
  hotkey: { label: 'Hotkey', icon: Keyboard },
  discord: { label: 'Discord', icon: MessageCircle }
};

function ago(iso: string): string {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(m)) return '';
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return new Date(iso).toLocaleDateString();
}

const fileName = (p: string) => p.split(/[\\/]/).pop() || p;

/** Ledger of screenshot syncs; removing an entry undoes what it changed in the vault. */
export const SyncHistory: React.FC = () => {
  const { syncLedger, revertSync } = useStore();
  const [filter, setFilter] = useState<SyncSource | 'all'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [shown, setShown] = useState(25);

  const present = Object.keys(SOURCES).filter(s => syncLedger.some(e => e.source === s)) as SyncSource[];
  const list = syncLedger.filter(e => filter === 'all' || e.source === filter);

  return (
    <section className="panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <BookText className="w-4 h-4 text-zinc-500" strokeWidth={1.75} />
            Sync history
          </h2>
          <p className="text-xs text-zinc-500">Every screenshot that changed your vault. Remove one to undo it.</p>
        </div>
        {present.length > 1 && (
          <div className="segmented-control">
            {(['all', ...present] as const).map(id => (
              <button key={id} onClick={() => setFilter(id)} className={`segmented-item !text-xs ${filter === id ? 'segmented-item-active' : ''}`}>
                {id === 'all' ? 'All' : SOURCES[id].label}
              </button>
            ))}
          </div>
        )}
      </div>

      {list.length === 0 ? (
        <p className="text-xs text-zinc-500 py-6 text-center">No syncs yet. Paste, drop or capture a screenshot and its changes land here.</p>
      ) : (
        <ul className="divide-y divide-white/[0.05]">
          {list.slice(0, shown).map(e => {
            const src = SOURCES[e.source] ?? SOURCES.paste;
            const Icon = src.icon;
            const expanded = open === e.id;
            return (
              <li key={e.id} className="group py-2">
                <div className="flex items-center gap-3">
                  <button onClick={() => setOpen(expanded ? null : e.id)} className="flex items-center gap-3 min-w-0 flex-1 text-left">
                    <div className="flex -space-x-3 shrink-0">
                      {e.changes.slice(0, 3).map(c => <ItemThumbnail key={c.after.id} name={c.after.name} size="lg" className="ring-2 ring-[#0f121a]" />)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] text-zinc-100 truncate">
                        {e.changes.slice(0, 3).map(c => c.label).join(', ')}
                        {e.changes.length > 3 && <span className="text-zinc-500"> +{e.changes.length - 3}</span>}
                      </p>
                      <p className="text-[11px] text-zinc-500 truncate flex items-center gap-1.5">
                        <span className="chip !py-0 !text-[9.5px]"><Icon className="w-3 h-3" />{src.label}</span>
                        {[e.added && `${e.added} new`, e.updated && `${e.updated} updated`].filter(Boolean).join(' · ')} · {ago(e.at)}
                      </p>
                    </div>
                    <ChevronDown className={`w-3.5 h-3.5 text-zinc-500 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                  </button>
                  {e.sourceFile && (
                    <button onClick={() => window.electronAPI?.openPath(e.sourceFile)} className="icon-btn opacity-0 group-hover:opacity-100" title={`Open ${fileName(e.sourceFile)}`}>
                      <ImageIcon className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {confirming === e.id ? (
                    <span className="flex items-center gap-1 shrink-0">
                      <button onClick={() => { setConfirming(null); revertSync(e.id); }} className="btn-secondary !py-1 !text-xs !border-rose-400/40 !text-rose-200">Undo sync</button>
                      <button onClick={() => setConfirming(null)} className="btn-ghost !py-1 !text-xs">Keep</button>
                    </span>
                  ) : (
                    <button onClick={() => setConfirming(e.id)} className="icon-btn opacity-0 group-hover:opacity-100 hover:!text-rose-300" title="Remove from history and undo its changes">
                      <Undo2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {expanded && (
                  <ul className="mt-2 ml-1 grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {e.changes.map(c => (
                      <li key={c.after.id} className="flex items-center gap-2 px-2 py-1 rounded-lg bg-white/[0.02]">
                        <ItemThumbnail name={c.after.name} size="sm" />
                        <span className="text-[12px] text-zinc-200 truncate flex-1">{c.label}</span>
                        <span className="text-[11px] tabular-numbers shrink-0">
                          {c.before
                            ? <><span className="text-zinc-500">{c.before.quantity}</span> <span className="text-zinc-600">→</span> <span className="text-zinc-100">{c.after.quantity}</span></>
                            : <span className="text-emerald-300">new ×{c.after.quantity}</span>}
                        </span>
                      </li>
                    ))}
                    {e.sourceFile && <li className="sm:col-span-2 text-[10.5px] text-zinc-600 font-mono truncate px-2">{fileName(e.sourceFile)}</li>}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {shown < list.length && (
        <button onClick={() => setShown(s => s + 25)} className="btn-ghost w-full mt-2">Show more ({list.length - shown})</button>
      )}
    </section>
  );
};

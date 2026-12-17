import React, { useState } from 'react';
import { Clipboard, FolderOpen, Folder, History, Keyboard, MessageCircle, MousePointerClick, ChevronDown, ImageIcon, ScanLine, Trash2, Radio } from 'lucide-react';
import { useStore } from '../store/useStore';
import { ItemThumbnail, PlatinumIcon } from './WarframeIcons';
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

/** Every screenshot read and what it was worth then; hotkey scans carry live prices. */
export const ScanHistory: React.FC = () => {
  const { scanHistory, deleteScanHistory } = useStore();
  const [filter, setFilter] = useState<SyncSource | 'all'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(15);

  const present = Object.keys(SOURCES).filter(s => scanHistory.some(e => e.source === s)) as SyncSource[];
  const list = scanHistory.filter(e => filter === 'all' || e.source === filter);

  return (
    <section className="panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <ScanLine className="w-4 h-4 text-zinc-500" strokeWidth={1.75} />
            Scan history
          </h2>
          <p className="text-xs text-zinc-500">Every screenshot read and its price at the time. Hotkey scans fetch live prices.</p>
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
        <p className="text-xs text-zinc-500 py-6 text-center">No scans yet. Press the capture hotkey in game and the answer lands here.</p>
      ) : (
        <ul className="divide-y divide-white/[0.05]">
          {list.slice(0, shown).map(e => {
            const src = SOURCES[e.source] ?? SOURCES.paste;
            const Icon = src.icon;
            const expanded = open === e.id;
            const byValue = [...e.items].sort((a, b) => b.plat * b.quantity - a.plat * a.quantity);
            const title = e.riven ? `${e.riven.weapon} riven · ${e.riven.grade}` : byValue.slice(0, 3).map(i => i.name).join(', ') || 'No items recognised';
            return (
              <li key={e.id} className="group py-2">
                <div className="flex items-center gap-3">
                  <button onClick={() => setOpen(expanded ? null : e.id)} className="flex items-center gap-3 min-w-0 flex-1 text-left">
                    <div className="flex -space-x-3 shrink-0">
                      {byValue.slice(0, 3).map(i => <ItemThumbnail key={`${i.name}_${i.rank ?? ''}`} name={i.name} size="lg" className="ring-2 ring-[#0f121a]" />)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] text-zinc-100 truncate">
                        {title}
                        {!e.riven && e.items.length > 3 && <span className="text-zinc-500"> +{e.items.length - 3}</span>}
                      </p>
                      <p className="text-[11px] text-zinc-500 truncate flex items-center gap-1.5">
                        <span className="chip !py-0 !text-[9.5px]"><Icon className="w-3 h-3" />{src.label}</span>
                        {e.prices === 'live' && <span className="chip !py-0 !text-[9.5px] !text-emerald-300"><Radio className="w-3 h-3" />Live</span>}
                        {!e.riven && `${e.items.length} item${e.items.length === 1 ? '' : 's'} · `}{ago(e.at)}
                      </p>
                    </div>
                    <span className="flex items-center gap-1 text-sm font-semibold text-white tabular-numbers shrink-0">
                      {e.riven ? `~${e.riven.avg}` : e.totalPlat}
                      <PlatinumIcon className="w-3.5 h-3.5" />
                    </span>
                    <ChevronDown className={`w-3.5 h-3.5 text-zinc-500 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                  </button>
                  {e.sourceFile && (
                    <button onClick={() => window.electronAPI?.openPath(e.sourceFile)} className="icon-btn opacity-0 group-hover:opacity-100" title={`Open ${fileName(e.sourceFile)}`}>
                      <ImageIcon className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button onClick={() => deleteScanHistory(e.id)} className="icon-btn opacity-0 group-hover:opacity-100 hover:!text-rose-300" title="Remove from scan history (your vault is not changed)">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                {expanded && (
                  <ul className="mt-2 ml-1 grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {byValue.map(i => (
                      <li key={`${i.name}_${i.rank ?? ''}`} className="flex items-center gap-2 px-2 py-1 rounded-lg bg-white/[0.02]">
                        <ItemThumbnail name={i.name} size="sm" />
                        <span className="text-[12px] text-zinc-200 truncate flex-1">
                          {i.name}{i.rank !== undefined && <span className="text-zinc-500"> R{i.rank}</span>}
                          {i.quantity > 1 && <span className="text-zinc-500"> ×{i.quantity}</span>}
                        </span>
                        <span className="text-[11px] tabular-numbers shrink-0">
                          {!i.tradeable
                            ? <span className="text-zinc-600">untradeable</span>
                            : i.plat > 0
                              ? <><span className="text-zinc-100">{i.plat}p</span>{i.buy ? <span className="text-zinc-500"> / buy {i.buy}p</span> : null}</>
                              : <span className="text-zinc-600">no price</span>}
                        </span>
                      </li>
                    ))}
                    <li className="sm:col-span-2 text-[10.5px] text-zinc-600 font-mono truncate px-2">
                      {e.prices === 'live' && e.pricedAt ? `Prices from warframe.market at ${new Date(e.pricedAt).toLocaleTimeString()} · ` : 'Last known prices · '}
                      {fileName(e.sourceFile)}
                    </li>
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {shown < list.length && (
        <button onClick={() => setShown(s => s + 15)} className="btn-ghost w-full mt-2">Show more ({list.length - shown})</button>
      )}
    </section>
  );
};

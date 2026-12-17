import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Clipboard,
  CornerDownLeft,
  FolderOpen,
  History,
  RefreshCw,
  ListChecks,
  Search,
  Zap,
  type LucideIcon
} from 'lucide-react';
import { useStore, type PaletteMode } from '../store/useStore';
import { NAV } from './nav';
import { ItemThumbnail } from './WarframeIcons';
import { wildScore, wildSearch } from '../lib/search';
import type { BrowseItem } from '@shared/types';

type Row =
  | { kind: 'command'; id: string; label: string; hint: string; icon: LucideIcon; section: string; run: () => void }
  | { kind: 'item'; id: string; item: BrowseItem; owned: number; price: number; section: string };

const MODES: { id: PaletteMode; label: string; hint: string }[] = [
  { id: 'all', label: 'Everything', hint: 'Enter opens details' },
  { id: 'sell', label: 'Sell', hint: 'Enter copies a WTS message' },
  { id: 'buy', label: 'Buy', hint: 'Enter copies a WTB message' }
];

export const CommandPalette: React.FC = () => {
  const store = useStore();
  const { isPaletteOpen, paletteMode, setPaletteOpen, browseIndex, browseByName, inventory, fetchBrowseIndex, openItem, copyTrade, logTrade, pushToast } = store;
  const [mode, setMode] = useState<PaletteMode>('all');
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isPaletteOpen) {
      setMode(paletteMode);
      setQuery('');
      setCursor(0);
      fetchBrowseIndex();
    }
  }, [isPaletteOpen, paletteMode]);

  // Typing "sell " / "buy " switches mode without reaching for the mouse
  useEffect(() => {
    const m = query.match(/^(s|sell|wts|b|buy|wtb)\s+/i);
    if (m) {
      setMode(/^(s|sell|wts)$/i.test(m[1]) ? 'sell' : 'buy');
      setQuery(query.slice(m[0].length));
    }
    setCursor(0);
  }, [query]);

  const owned = useMemo(() => {
    const m = new Map<string, { qty: number; price: number }>();
    for (const i of inventory) {
      const key = i.name.toLowerCase().replace(/\s*\[\d+\]$/, '');
      const cur = m.get(key) || { qty: 0, price: 0 };
      m.set(key, { qty: cur.qty + i.quantity, price: Math.max(cur.price, i.platPrice || 0) });
      m.set(key.replace(/\s+blueprint$/, ''), m.get(key)!);
    }
    return m;
  }, [inventory]);

  const commands = useMemo<Row[]>(() => [
    ...NAV.map(n => ({ kind: 'command' as const, id: `go-${n.id}`, label: n.label, hint: n.hint, icon: n.icon, section: 'Go to', run: () => store.setActiveTab(n.id) })),
    { kind: 'command', id: 'sync-vault', label: 'Sync vault from AlecaFrame', hint: 'Re-read your inventory now', icon: RefreshCw, section: 'Actions', run: () => store.refreshAleca() },
    { kind: 'command', id: 'browse', label: 'Import screenshot files…', hint: 'Pick images from disk', icon: FolderOpen, section: 'Actions', run: () => store.ingestBrowse() },
    { kind: 'command', id: 'recent', label: 'Re-scan newest screenshots', hint: 'Last 25 images in watched folders', icon: History, section: 'Actions', run: () => store.ingestRecent(25) },
    { kind: 'command', id: 'prices', label: 'Sync prices from warframe.market', hint: 'Refresh every tradeable item', icon: RefreshCw, section: 'Actions', run: () => store.syncAllLivePrices() },
    { kind: 'command', id: 'setup', label: 'Open setup guide', hint: 'Checklist for the best trading results', icon: ListChecks, section: 'Actions', run: () => store.setSetupGuideOpen(true) },
    { kind: 'command', id: 'market', label: 'Run market scan now', hint: 'Background price poll', icon: Zap, section: 'Actions', run: () => store.syncMarketNow() }
  ], [store]);

  const rows = useMemo<Row[]>(() => {
    const toRow = (b: BrowseItem, section: string): Row => {
      const o = owned.get(b.name.toLowerCase());
      return { kind: 'item', id: b.slug, item: b, owned: o?.qty || 0, price: o?.price || 0, section };
    };
    const q = query.trim();

    if (mode === 'sell' && !q) {
      // No typing needed: your tradeable stock, most valuable first
      return inventory
        .filter(i => i.isTradeable && i.quantity > 0)
        .sort((a, b) => (b.platPrice || 0) * b.quantity - (a.platPrice || 0) * a.quantity)
        .slice(0, 40)
        .map(i => browseByName.get(i.name.toLowerCase().replace(/\s*\[\d+\]$/, '')) ?? browseByName.get(i.name.toLowerCase().replace(/\s+blueprint$/, '')))
        .filter((b): b is BrowseItem => Boolean(b))
        .map(b => toRow(b, 'Your stock'));
    }

    const tradable = browseIndex.filter(b => mode === 'all' || b.tradable);
    const itemHits = q
      ? wildSearch(tradable, q, b => b.name, 120)
          // owned items float up when scores are close
          .map(b => ({ b, s: wildScore(b.name, q) + (owned.has(b.name.toLowerCase()) ? 30 : 0) }))
          .sort((x, y) => y.s - x.s)
          .slice(0, 40)
          .map(x => x.b)
      : mode === 'buy'
        ? tradable.filter(b => b.category === 'Prime Parts' && !owned.has(b.name.toLowerCase())).slice(0, 30)
        : [];

    const itemRows = itemHits.map(b => toRow(b, mode === 'all' ? 'Items' : mode === 'sell' ? 'Sell' : 'Buy'));
    if (mode !== 'all') return itemRows;

    const cmdRows = q ? commands.filter(c => c.kind === 'command' && wildScore(`${c.label} ${c.hint}`, q) > 0) : commands;
    return [...cmdRows, ...itemRows];
  }, [mode, query, browseIndex, browseByName, inventory, owned, commands]);

  // Keep the active row visible
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${cursor}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  if (!isPaletteOpen) return null;

  const close = () => setPaletteOpen(false);

  const activate = (row: Row | undefined, override?: 'WTS' | 'WTB') => {
    if (!row) return;
    close();
    if (row.kind === 'command') return row.run();
    const kind = override ?? (mode === 'sell' ? 'WTS' : mode === 'buy' ? 'WTB' : null);
    if (kind) copyTrade(kind, row.item.name, kind === 'WTS' && row.owned > 1 ? row.owned : 1, row.price || undefined);
    else openItem(row.item.name);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor(c => Math.min(rows.length - 1, c + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor(c => Math.max(0, c - 1));
    } else if (e.key === 'Enter' && e.shiftKey && mode !== 'all') {
      // Shift+Enter: the deal is done — record it instead of copying a message
      e.preventDefault();
      const row = rows[cursor];
      if (row?.kind !== 'item') return;
      close();
      if (!row.price) {
        pushToast({ kind: 'info', title: 'No price known yet', detail: 'Opened details so you can pick the price.' });
        openItem(row.item.name);
        return;
      }
      logTrade({ kind: mode === 'sell' ? 'SELL' : 'BUY', name: row.item.name, quantity: 1, plat: Math.round(row.price) });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      activate(rows[cursor]);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const idx = MODES.findIndex(m => m.id === mode);
      setMode(MODES[(idx + (e.shiftKey ? MODES.length - 1 : 1)) % MODES.length].id);
      setCursor(0);
    } else if (e.altKey && (e.key === 's' || e.key === 'b')) {
      e.preventDefault();
      const row = rows[cursor];
      if (row?.kind === 'item') activate(row, e.key === 's' ? 'WTS' : 'WTB');
    } else if (e.key === 'Escape') {
      close();
    }
  };

  let lastSection = '';
  const modeInfo = MODES.find(m => m.id === mode)!;

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center pt-[12vh] bg-black/55 backdrop-blur-sm animate-fade-in" onMouseDown={close}>
      <div
        role="dialog"
        aria-label="Command palette"
        className="w-[620px] max-w-[92vw] rounded-2xl border border-white/[0.1] bg-[#0d1017]/95 shadow-elevated overflow-hidden animate-scale-in"
        onMouseDown={e => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="flex items-center gap-3 px-4 h-14 border-b border-white/[0.07]">
          <Search className="w-4 h-4 text-zinc-500" />
          <input
            autoFocus
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={mode === 'all' ? 'Search items, pages, actions — try “hyd neu” or “neo*”' : `Item to ${mode}…`}
            className="flex-1 bg-transparent outline-none text-sm text-white placeholder:text-zinc-500"
          />
          <div className="segmented-control !p-0.5">
            {MODES.map(m => (
              <button
                key={m.id}
                onClick={() => {
                  setMode(m.id);
                  setCursor(0);
                }}
                className={`segmented-item !py-1 !px-2.5 !text-[11.5px] ${mode === m.id ? 'segmented-item-active' : ''}`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div ref={listRef} className="max-h-[56vh] overflow-y-auto p-2">
          {browseIndex.length === 0 && mode !== 'all' && <p className="text-center text-xs text-zinc-500 py-8">Loading catalog…</p>}
          {rows.length === 0 && browseIndex.length > 0 && (
            <p className="text-center text-xs text-zinc-500 py-8">{query ? `Nothing matches “${query}”.` : 'Start typing an item name.'}</p>
          )}
          {rows.map((row, idx) => {
            const header = row.section !== lastSection ? row.section : null;
            lastSection = row.section;
            const active = idx === cursor;
            return (
              <React.Fragment key={`${row.kind}-${row.id}`}>
                {header && <div className="eyebrow px-3 pt-3 pb-1.5 text-zinc-500">{header}</div>}
                <div
                  data-idx={idx}
                  role="option"
                  aria-selected={active}
                  onMouseEnter={() => setCursor(idx)}
                  onClick={() => activate(row)}
                  className={`flex items-center gap-3 px-3 py-2 rounded-xl cursor-pointer transition-colors ${active ? 'bg-white/[0.07]' : ''}`}
                >
                  {row.kind === 'command' ? (
                    <span className="w-9 h-9 rounded-lg flex items-center justify-center border border-white/[0.07] bg-white/[0.03] text-zinc-400">
                      <row.icon className="w-4 h-4" />
                    </span>
                  ) : (
                    <ItemThumbnail name={row.item.name} size="md" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] text-zinc-100 truncate">{row.kind === 'command' ? row.label : row.item.name}</span>
                    <span className="block text-[11px] text-zinc-500 truncate">
                      {row.kind === 'command'
                        ? row.hint
                        : [row.item.category, row.owned ? `you own ${row.owned}` : null, row.price ? `${Math.round(row.price)}p` : null, row.item.ducats ? `${row.item.ducats} ducats` : null]
                            .filter(Boolean)
                            .join(' · ')}
                    </span>
                  </span>
                  {active && row.kind === 'item' && row.item.tradable && (
                    <span className="flex gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                      <button onClick={() => activate(row, 'WTS')} className="btn-ghost !px-2 !py-1" title="Copy sell message (Alt+S)">
                        <ArrowUpFromLine className="w-3.5 h-3.5" /> Sell
                      </button>
                      <button onClick={() => activate(row, 'WTB')} className="btn-ghost !px-2 !py-1" title="Copy buy message (Alt+B)">
                        <ArrowDownToLine className="w-3.5 h-3.5" /> Buy
                      </button>
                    </span>
                  )}
                  {active && <CornerDownLeft className="w-3.5 h-3.5 text-zinc-500 shrink-0" />}
                </div>
              </React.Fragment>
            );
          })}
        </div>

        <div className="flex items-center gap-4 px-4 py-2.5 border-t border-white/[0.07] text-[11px] text-zinc-500">
          <span><span className="kbd">↵</span> {modeInfo.hint}</span>
          {mode !== 'all' && <span><span className="kbd">⇧ ↵</span> log as done</span>}
          <span><span className="kbd">Tab</span> switch mode</span>
          <span><span className="kbd">Alt S</span> / <span className="kbd">Alt B</span> sell / buy</span>
          <span className="ml-auto"><span className="kbd">Esc</span></span>
        </div>
      </div>
    </div>
  );
};

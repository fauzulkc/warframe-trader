import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Search, X } from 'lucide-react';
import { useStore } from '../store/useStore';
import { ItemThumbnail } from '../components/WarframeIcons';
import { wildSearch } from '../lib/search';
import type { BrowseItem } from '@shared/types';

const CATEGORY_ORDER = ['Prime Parts', 'Warframes', 'Primary', 'Secondary', 'Melee', 'Relics', 'Mods', 'Arcanes', 'Sentinels', 'Pets', 'Arch-Gun', 'Arch-Melee', 'Archwing'];
type Toggle = 'owned' | 'tradable' | 'vaulted' | 'prime';
const TOGGLES: { id: Toggle; label: string }[] = [
  { id: 'owned', label: 'I own it' },
  { id: 'tradable', label: 'Tradeable' },
  { id: 'vaulted', label: 'Vaulted' },
  { id: 'prime', label: 'Prime' }
];
type Sort = 'name' | 'ducats' | 'owned';
const PAGE = 60;

export const ExploreView: React.FC = () => {
  const { browseIndex, fetchBrowseIndex, inventory, openItem, copyTrade } = useStore();
  const [category, setCategory] = useState<string>('Prime Parts');
  const [toggles, setToggles] = useState<Set<Toggle>>(new Set(['tradable']));
  const [sort, setSort] = useState<Sort>('name');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchBrowseIndex();
  }, []);

  const ownedByName = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of inventory) {
      const key = i.name.toLowerCase().replace(/\s+blueprint$/, '').replace(/\s*\[\d+\]$/, '');
      m.set(key, (m.get(key) || 0) + i.quantity);
    }
    return m;
  }, [inventory]);
  const ownedOf = (b: BrowseItem) => ownedByName.get(b.name.toLowerCase().replace(/\s+blueprint$/, '')) || 0;

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of browseIndex) counts.set(b.category, (counts.get(b.category) || 0) + 1);
    const known = CATEGORY_ORDER.filter(c => counts.has(c));
    const rest = [...counts.keys()].filter(c => !CATEGORY_ORDER.includes(c)).sort();
    return [...known, ...rest].map(c => ({ id: c, count: counts.get(c)! }));
  }, [browseIndex]);

  const results = useMemo(() => {
    let list = browseIndex.filter(b =>
      (query.trim() || category === 'All' || b.category === category) &&
      (!toggles.has('owned') || ownedOf(b) > 0) &&
      (!toggles.has('tradable') || b.tradable) &&
      (!toggles.has('vaulted') || b.vaulted) &&
      (!toggles.has('prime') || b.name.includes('Prime'))
    );
    if (query.trim()) return wildSearch(list, query, b => b.name, 300);
    if (sort === 'ducats') list = [...list].sort((a, b) => (b.ducats || 0) - (a.ducats || 0));
    if (sort === 'owned') list = [...list].sort((a, b) => ownedOf(b) - ownedOf(a));
    return list;
  }, [browseIndex, category, toggles, sort, query, ownedByName]);

  useEffect(() => setShown(PAGE), [category, toggles, sort, query]);

  // Infinite scroll
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting) setShown(s => s + PAGE);
    }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [results.length]);

  const flip = (t: Toggle) => {
    const next = new Set(toggles);
    next.has(t) ? next.delete(t) : next.add(t);
    setToggles(next);
  };

  return (
    <div className="space-y-5">
      {/* Filters: tap, don't type */}
      <div className="panel p-4 space-y-3">
        <div className="flex items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Optional: wild search, e.g. hyd neu or neo*relic"
              className="input-modern w-full !pl-9"
            />
            {query && (
              <button onClick={() => setQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 icon-btn !w-6 !h-6" aria-label="Clear">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TOGGLES.map(t => (
              <button
                key={t.id}
                onClick={() => flip(t.id)}
                aria-pressed={toggles.has(t.id)}
                className={`chip !py-1 !px-3 !text-[11.5px] transition-colors ${toggles.has(t.id) ? '!bg-white/[0.12] !border-white/25 !text-white' : 'hover:!text-white'}`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="ml-auto segmented-control">
            {(['name', 'ducats', 'owned'] as Sort[]).map(s => (
              <button key={s} onClick={() => setSort(s)} className={`segmented-item !text-xs capitalize ${sort === s ? 'segmented-item-active' : ''}`}>
                {s === 'name' ? 'A–Z' : s}
              </button>
            ))}
          </div>
        </div>

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {[{ id: 'All', count: browseIndex.length }, ...categories].map(c => (
            <button
              key={c.id}
              onClick={() => setCategory(c.id)}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs transition-colors border ${
                category === c.id && !query ? 'bg-white/[0.1] border-white/20 text-white' : 'border-transparent text-zinc-400 hover:text-white hover:bg-white/[0.04]'
              }`}
            >
              {c.id} <span className="text-zinc-500 tabular-numbers">{c.count}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-baseline justify-between px-1">
        <p className="text-xs text-zinc-500">
          {browseIndex.length === 0 ? 'Loading catalog…' : `${results.length.toLocaleString()} item${results.length === 1 ? '' : 's'}${query ? ` matching “${query}”` : ''}`}
        </p>
        <p className="text-[11px] text-zinc-600">Click a card for details · hover for quick buy/sell</p>
      </div>

      {/* Gallery */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
        {results.slice(0, shown).map(b => {
          const owned = ownedOf(b);
          return (
            <div
              key={b.slug}
              role="button"
              tabIndex={0}
              onClick={() => openItem(b.name)}
              onKeyDown={e => e.key === 'Enter' && openItem(b.name)}
              className="group relative glass-card p-3 cursor-pointer hover:-translate-y-0.5"
            >
              <ItemThumbnail name={b.name} size="hero" className="!border-0 !bg-transparent" />
              <p className="mt-2 text-[12.5px] leading-snug text-zinc-100 line-clamp-2 min-h-[2.2em]">{b.name}</p>
              <div className="mt-1.5 flex items-center gap-1.5 text-[10.5px] text-zinc-500">
                {b.ducats ? <span className="tabular-numbers">{b.ducats} d</span> : null}
                {b.vaulted && <span>· vaulted</span>}
                {owned > 0 && <span className="ml-auto px-1.5 rounded bg-white/[0.08] text-zinc-200 tabular-numbers">×{owned}</span>}
              </div>
              {b.tradable && (
                <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button
                    onClick={e => { e.stopPropagation(); copyTrade('WTS', b.name); }}
                    className="icon-btn !w-7 !h-7 bg-black/60 border border-white/10"
                    title="Copy sell message"
                  >
                    <ArrowUpFromLine className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={e => { e.stopPropagation(); copyTrade('WTB', b.name); }}
                    className="icon-btn !w-7 !h-7 bg-black/60 border border-white/10"
                    title="Copy buy message"
                  >
                    <ArrowDownToLine className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {browseIndex.length === 0 && Array.from({ length: 12 }).map((_, i) => <div key={i} className="skeleton aspect-[4/5]" />)}
      </div>
      {shown < results.length && <div ref={sentinel} className="h-10" />}
    </div>
  );
};

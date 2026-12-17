import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  FileScan,
  Minus,
  Plus,
  Search,
  Sprout,
  Trash2,
  Trophy,
  Users,
  BellRing,
  UserRound,
  X
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { ItemThumbnail, PlatinumIcon } from '../components/WarframeIcons';
import { wildSearch } from '../lib/search';
import { computeTradeStats, rankFarmTargets, type FarmTarget, type TradeRecord, type TradeStats } from '@shared/trades';
import { Watchlist } from '../components/Watchlist';

// Validated (dataviz validator, dark surface #0e1118): CVD ΔE 20.5, contrast ≥ 3:1
const EARNED = '#2f8fc4';
const SPENT = '#b07a2e';

type Scope = 'me' | 'squad' | 'watch';
type Period = 7 | 30 | 0;
const PERIODS: { id: Period; label: string }[] = [
  { id: 7, label: '7 days' },
  { id: 30, label: '30 days' },
  { id: 0, label: 'All time' }
];

const fmt = (n: number) => n.toLocaleString();
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}`;

function ago(iso: string): string {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d}d ago` : new Date(iso).toLocaleDateString();
}

const inPeriod = (trades: TradeRecord[], days: Period) =>
  days ? trades.filter(t => Date.now() - new Date(t.at).getTime() <= days * 86_400_000) : trades;

/* ------------------------------------------------------------------ */

const StatTiles: React.FC<{ stats: TradeStats }> = ({ stats }) => (
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
    <div className="panel p-5 col-span-2 lg:col-span-1">
      <div className="eyebrow">Net gain</div>
      <div className={`kpi-value !text-[2.6rem] mt-3 ${stats.net > 0 ? 'text-emerald-300' : stats.net < 0 ? 'text-rose-300' : 'text-white'}`}>
        {signed(stats.net)}
        <span className="text-sm text-zinc-500 font-sans font-normal ml-1.5">plat</span>
      </div>
      <p className="text-[11.5px] text-zinc-500 mt-2">{stats.trades} trade{stats.trades === 1 ? '' : 's'}</p>
    </div>
    <div className="panel p-5">
      <div className="eyebrow flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm" style={{ background: EARNED }} />Earned</div>
      <div className="kpi-value text-white mt-3">{fmt(stats.earned)}</div>
      <p className="text-[11.5px] text-zinc-500 mt-2">{stats.sales} sale{stats.sales === 1 ? '' : 's'} · avg {stats.avgSale}p</p>
    </div>
    <div className="panel p-5">
      <div className="eyebrow flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm" style={{ background: SPENT }} />Spent</div>
      <div className="kpi-value text-white mt-3">{fmt(stats.spent)}</div>
      <p className="text-[11.5px] text-zinc-500 mt-2">{stats.purchases} purchase{stats.purchases === 1 ? '' : 's'}</p>
    </div>
    <div className="panel p-5 min-w-0">
      <div className="eyebrow">Best sale</div>
      {stats.bestSale ? (
        <div className="flex items-center gap-3 mt-2.5">
          <ItemThumbnail name={stats.bestSale.name.split(', ')[0]} size="lg" interactive />
          <div className="min-w-0">
            <div className="kpi-value !text-2xl text-white">{fmt(stats.bestSale.plat)}p</div>
            <p className="text-[11.5px] text-zinc-500 truncate">{stats.bestSale.name}</p>
          </div>
        </div>
      ) : (
        <p className="text-xs text-zinc-500 mt-4">No sales yet</p>
      )}
    </div>
  </div>
);

/** Weekly earned vs spent: grouped bars, one y-axis, hover for exact values. */
const WeeklyChart: React.FC<{ weekly: TradeStats['weekly'] }> = ({ weekly }) => {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...weekly.flatMap(w => [w.earned, w.spent]));
  const ticks = [max, Math.round(max / 2), 0];
  const label = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

  return (
    <section className="panel p-5 flex flex-col">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-white">Weekly platinum</h2>
        <div className="flex items-center gap-3 text-[11px] text-zinc-400">
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: EARNED }} />Earned</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: SPENT }} />Spent</span>
        </div>
      </div>
      <div className="relative flex-1 min-h-[180px] mt-4 flex">
        {/* y-axis */}
        <div className="flex flex-col justify-between pr-2 pb-5 text-[10px] text-zinc-600 tabular-numbers text-right w-9 shrink-0">
          {ticks.map((t, i) => <span key={i}>{fmt(t)}</span>)}
        </div>
        <div className="relative flex-1">
          <div className="absolute inset-x-0 top-0 bottom-5 flex flex-col justify-between pointer-events-none">
            {ticks.map((_, i) => <div key={i} className="border-t border-white/[0.05]" />)}
          </div>
          <div className="absolute inset-x-0 top-0 bottom-5 flex items-end gap-2">
            {weekly.map((w, i) => (
              <div
                key={w.weekStart}
                className="relative flex-1 h-full flex items-end justify-center gap-[2px] cursor-default"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                <div className={`w-[38%] max-w-[18px] rounded-t transition-opacity ${hover !== null && hover !== i ? 'opacity-40' : ''}`} style={{ height: `${(w.earned / max) * 100}%`, background: EARNED, minHeight: w.earned ? 2 : 0 }} />
                <div className={`w-[38%] max-w-[18px] rounded-t transition-opacity ${hover !== null && hover !== i ? 'opacity-40' : ''}`} style={{ height: `${(w.spent / max) * 100}%`, background: SPENT, minHeight: w.spent ? 2 : 0 }} />
                {hover === i && (
                  <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 z-10 px-2.5 py-1.5 rounded-lg bg-[#151925] border border-white/10 shadow-elevated text-[11px] whitespace-nowrap">
                    <div className="text-zinc-400">Week of {label(w.weekStart)}</div>
                    <div className="text-zinc-100 tabular-numbers">Earned {fmt(w.earned)}p</div>
                    <div className="text-zinc-100 tabular-numbers">Spent {fmt(w.spent)}p</div>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="absolute inset-x-0 bottom-0 flex gap-2 text-[10px] text-zinc-600">
            {weekly.map((w, i) => <span key={w.weekStart} className="flex-1 text-center truncate">{i % 2 === weekly.length % 2 ? label(w.weekStart) : ''}</span>)}
          </div>
        </div>
      </div>
    </section>
  );
};

/** Log a trade with taps: pick a picture, tap a quantity, nudge the price. */
const QuickLog: React.FC = () => {
  const { inventory, browseIndex, trades, logTrade } = useStore();
  const [kind, setKind] = useState<'SELL' | 'BUY'>('SELL');
  const [item, setItem] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [price, setPrice] = useState(0);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);

  // Suggestions without typing: valuable stock to sell, things you buy often to buy.
  const picks = useMemo(() => {
    if (kind === 'SELL') {
      return inventory
        .filter(i => i.isTradeable && i.quantity > 0 && i.category !== 'Riven')
        .sort((a, b) => (b.platPrice || 0) - (a.platPrice || 0))
        .slice(0, 12)
        .map(i => ({ name: i.name, hint: i.platPrice ? `${i.platPrice}p` : `×${i.quantity}` }));
    }
    const seen = new Set<string>();
    return trades
      .flatMap(t => (t.kind === 'BUY' ? t.items : []))
      .filter(l => !seen.has(l.name) && seen.add(l.name))
      .slice(0, 12)
      .map(l => ({ name: l.name, hint: `${Math.round(l.plat / Math.max(1, l.quantity))}p` }));
  }, [kind, inventory, trades]);

  const matches = useMemo(() => (query.trim() ? wildSearch(browseIndex.filter(b => b.tradable), query, b => b.name, 6) : []), [query, browseIndex]);

  // Suggested prices: what you last got/paid, and the stored market price.
  const priceHints = useMemo(() => {
    if (!item) return [];
    const lower = item.toLowerCase();
    const last = trades.find(t => t.kind === kind && t.items.some(l => l.name.toLowerCase() === lower));
    const line = last?.items.find(l => l.name.toLowerCase() === lower);
    const lastEach = line ? Math.round(line.plat / Math.max(1, line.quantity)) : 0;
    const market = inventory.find(i => i.name.toLowerCase() === lower)?.platPrice || 0;
    return [
      lastEach ? { label: `Last ${lastEach}p`, value: lastEach } : null,
      market ? { label: `Market ${market}p`, value: market } : null
    ].filter((h): h is { label: string; value: number } => Boolean(h));
  }, [item, kind, trades, inventory]);

  const choose = (name: string) => {
    setItem(name);
    setQuery('');
    setQty(1);
  };

  useEffect(() => {
    setPrice(priceHints[0]?.value ?? 0);
  }, [item, kind]);

  const total = price * qty;
  const save = async () => {
    if (!item || saving) return;
    setSaving(true);
    try {
      await logTrade({ kind, name: item, quantity: qty, plat: total });
      setItem(null);
      setQty(1);
      setPrice(0);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-white">Log a trade</h2>
        <div className="segmented-control">
          {(['SELL', 'BUY'] as const).map(k => (
            <button key={k} onClick={() => { setKind(k); setItem(null); }} className={`segmented-item !text-xs ${kind === k ? 'segmented-item-active' : ''}`}>
              {k === 'SELL' ? 'I sold' : 'I bought'}
            </button>
          ))}
        </div>
      </div>

      {!item ? (
        <>
          {picks.length > 0 && (
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
              {picks.map(p => (
                <button key={p.name} onClick={() => choose(p.name)} className="group flex flex-col items-center gap-1 p-1.5 rounded-xl hover:bg-white/[0.05]" title={p.name}>
                  <ItemThumbnail name={p.name} size="xl" className="!w-full !h-auto aspect-square !min-w-0" />
                  <span className="text-[10.5px] text-zinc-400 group-hover:text-zinc-200 line-clamp-1 w-full text-center">{p.name.replace(' Blueprint', '')}</span>
                  <span className="text-[10px] text-zinc-600 tabular-numbers">{p.hint}</span>
                </button>
              ))}
            </div>
          )}
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Something else? Type a few letters…" className="input-modern w-full !pl-9" />
            {matches.length > 0 && (
              <div className="absolute z-20 left-0 right-0 mt-1 rounded-xl border border-white/10 bg-[#0f121a] shadow-elevated p-1">
                {matches.map(m => (
                  <button key={m.slug} onClick={() => choose(m.name)} className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-white/[0.06] text-left">
                    <ItemThumbnail name={m.name} size="sm" />
                    <span className="text-[12.5px] text-zinc-200 truncate">{m.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-col sm:flex-row gap-4 animate-fade-in">
          <div className="relative shrink-0 self-center">
            <ItemThumbnail name={item} size="xl" className="!w-28 !h-28" />
            <button onClick={() => setItem(null)} className="icon-btn !w-6 !h-6 absolute -top-2 -right-2 bg-[#151925] border border-white/10" aria-label="Pick another item">
              <X className="w-3 h-3" />
            </button>
          </div>
          <div className="flex-1 min-w-0 space-y-3">
            <p className="text-sm font-medium text-white truncate">{item}</p>
            <div>
              <div className="eyebrow mb-1.5">Quantity</div>
              <div className="segmented-control">
                {[1, 2, 3, 4, 5, 10].map(q => (
                  <button key={q} onClick={() => setQty(q)} className={`segmented-item !px-3 ${qty === q ? 'segmented-item-active' : ''}`}>×{q}</button>
                ))}
              </div>
            </div>
            <div>
              <div className="eyebrow mb-1.5">Price each</div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center rounded-[0.625rem] border border-white/10 bg-black/30">
                  <button className="icon-btn" onClick={() => setPrice(p => Math.max(0, p - 5))} aria-label="5 less"><Minus className="w-3.5 h-3.5" /></button>
                  <span className="kpi-value !text-xl text-white w-14 text-center">{price}</span>
                  <button className="icon-btn" onClick={() => setPrice(p => p + 5)} aria-label="5 more"><Plus className="w-3.5 h-3.5" /></button>
                </div>
                {priceHints.map(h => (
                  <button key={h.label} onClick={() => setPrice(h.value)} className={`chip !py-1 !px-2.5 ${price === h.value ? '!text-white !border-white/25' : ''}`}>{h.label}</button>
                ))}
                {[5, 10, 15, 20, 30, 50].map(v => (
                  <button key={v} onClick={() => setPrice(v)} className={`chip !py-1 !px-2 tabular-numbers ${price === v ? '!text-white !border-white/25' : ''}`}>{v}</button>
                ))}
              </div>
            </div>
            <button onClick={save} disabled={saving || total <= 0} className={kind === 'SELL' ? 'btn-gold w-full !py-2.5' : 'btn-secondary w-full !py-2.5'}>
              {kind === 'SELL' ? <ArrowUpFromLine className="w-4 h-4" /> : <ArrowDownToLine className="w-4 h-4" />}
              {kind === 'SELL' ? `Log sale · +${fmt(total)}p` : `Log purchase · −${fmt(total)}p`}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

const FarmTargets: React.FC<{ targets: FarmTarget[]; title: string; empty: string }> = ({ targets, title, empty }) => {
  const { openItem, browseByName } = useStore();
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold text-white flex items-center gap-2">
          <Sprout className="w-4 h-4 text-zinc-500" strokeWidth={1.75} />
          {title}
        </h2>
        <p className="text-xs text-zinc-500">Ranked by repeat sales, platinum earned and how recently they sold — click for drop sources</p>
      </div>
      {targets.length === 0 ? (
        <div className="panel p-6 text-center text-xs text-zinc-500">{empty}</div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
          {targets.map((t, i) => {
            const vaulted = browseByName.get(t.name.toLowerCase())?.vaulted;
            return (
              <button key={t.name} onClick={() => openItem(t.name)} className="glass-card p-3 text-left relative">
                <span className="absolute top-2.5 left-2.5 z-10 text-[10.5px] tabular-numbers text-zinc-400 bg-black/50 rounded-md px-1.5">#{i + 1}</span>
                <ItemThumbnail name={t.name} size="hero" className="!border-0 !bg-transparent" />
                <p className="text-[13px] font-medium text-white mt-2 truncate">{t.name}</p>
                <div className="flex items-baseline gap-1.5 mt-1">
                  <span className="kpi-value !text-lg text-white">{fmt(t.earned)}p</span>
                  <span className="text-[10.5px] text-zinc-500">earned</span>
                </div>
                <p className="text-[11px] text-zinc-500 mt-1 leading-snug">{t.reason}</p>
                {vaulted && <p className="text-[10.5px] text-zinc-400 mt-1.5">Vaulted — crack owned relics or buy parts</p>}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};

const TopSellers: React.FC<{ stats: TradeStats }> = ({ stats }) => {
  const max = Math.max(1, ...stats.topItems.map(i => i.earned));
  return (
    <section className="panel p-5">
      <h2 className="text-base font-semibold text-white mb-3">Best sellers</h2>
      {stats.topItems.length === 0 ? (
        <p className="text-xs text-zinc-500 py-4 text-center">Sales will rank here.</p>
      ) : (
        <ul className="space-y-1.5">
          {stats.topItems.slice(0, 8).map(i => (
            <li key={i.name} className="flex items-center gap-3">
              <ItemThumbnail name={i.name} size="md" interactive />
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="text-[12.5px] text-zinc-200 truncate">{i.name}</span>
                  <span className="ml-auto text-[12.5px] text-white tabular-numbers shrink-0">{fmt(i.earned)}p</span>
                </div>
                <div className="flex items-center gap-2 mt-1">
                  <div className="flex-1 h-1.5 rounded-full bg-white/[0.04] overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${(i.earned / max) * 100}%`, background: EARNED }} />
                  </div>
                  <span className="text-[10.5px] text-zinc-500 tabular-numbers shrink-0 w-24 text-right">{i.soldQty} sold · {i.avgPrice}p</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

const History: React.FC = () => {
  const { trades, deleteTrade } = useStore();
  const [filter, setFilter] = useState<'all' | 'SELL' | 'BUY' | 'auto'>('all');
  const [shown, setShown] = useState(25);
  const list = trades.filter(t => filter === 'all' || (filter === 'auto' ? t.source === 'ee-log' : t.kind === filter));

  return (
    <section className="panel p-5">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 className="text-base font-semibold text-white">History</h2>
        <div className="segmented-control">
          {([['all', 'All'], ['SELL', 'Sold'], ['BUY', 'Bought'], ['auto', 'From game log']] as const).map(([id, label]) => (
            <button key={id} onClick={() => setFilter(id)} className={`segmented-item !text-xs ${filter === id ? 'segmented-item-active' : ''}`}>{label}</button>
          ))}
        </div>
      </div>
      {list.length === 0 ? (
        <p className="text-xs text-zinc-500 py-8 text-center">No trades here yet. Finished in-game trades are picked up from Warframe's log automatically.</p>
      ) : (
        <ul className="divide-y divide-white/[0.05]">
          {list.slice(0, shown).map(t => (
            <li key={t.id} className="group flex items-center gap-3 py-2.5">
              <div className="flex -space-x-3 shrink-0">
                {t.items.slice(0, 3).map(l => <ItemThumbnail key={l.name} name={l.name} size="lg" interactive className="ring-2 ring-[#0f121a]" />)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] text-zinc-100 truncate">
                  {t.items.map(l => `${l.quantity > 1 ? `${l.quantity}× ` : ''}${l.name}`).join(', ')}
                </p>
                <p className="text-[11px] text-zinc-500 truncate">
                  {t.kind === 'SELL' ? 'Sold' : t.kind === 'BUY' ? 'Bought' : 'Swapped'}
                  {t.partner ? ` · ${t.kind === 'BUY' ? 'from' : 'to'} ${t.partner}` : ''} · {ago(t.at)}
                  {t.source === 'ee-log' && <span className="ml-1.5 chip !py-0 !text-[9.5px]">game log</span>}
                  {t.source === 'discord' && <span className="ml-1.5 chip !py-0 !text-[9.5px]">Discord</span>}
                </p>
              </div>
              <span className={`kpi-value !text-lg tabular-numbers shrink-0 ${t.plat > 0 ? 'text-emerald-300' : t.plat < 0 ? 'text-zinc-300' : 'text-zinc-500'}`}>
                {signed(t.plat)}p
              </span>
              <button onClick={() => deleteTrade(t.id)} className="icon-btn opacity-0 group-hover:opacity-100 hover:!text-rose-300" title="Remove from history">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {shown < list.length && (
        <button onClick={() => setShown(s => s + 25)} className="btn-ghost w-full mt-2">Show more ({list.length - shown})</button>
      )}
    </section>
  );
};

const SquadBoard: React.FC = () => {
  const { groupStats, fetchGroupStats } = useStore();
  if (!groupStats) return <div className="skeleton h-40" />;
  if (!groupStats.available) {
    return (
      <div className="panel p-10 text-center space-y-3">
        <Users className="w-7 h-7 mx-auto text-zinc-600" strokeWidth={1.5} />
        <p className="text-sm text-zinc-200">Squad stats need the Joshim bot</p>
        <p className="text-xs text-zinc-500 max-w-md mx-auto">{groupStats.reason} Members log trades by typing <span className="kbd">sold hydroid prime systems 25p</span> in their vault thread; your own trades are shared automatically.</p>
        <button onClick={() => fetchGroupStats()} className="btn-secondary">Try again</button>
      </div>
    );
  }
  const leader = groupStats.members[0];
  return (
    <div className="space-y-6">
      <StatTiles stats={groupStats.totals} />
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <section className="lg:col-span-3 panel p-5">
          <h2 className="text-base font-semibold text-white mb-3 flex items-center gap-2">
            <Trophy className="w-4 h-4 text-zinc-500" strokeWidth={1.75} /> Leaderboard
          </h2>
          <ul className="space-y-1">
            {groupStats.members.map((m, i) => (
              <li key={m.member} className={`flex items-center gap-3 px-2 py-2 rounded-xl ${m === leader ? 'bg-white/[0.04]' : ''}`}>
                <span className="w-6 text-center kpi-value !text-base text-zinc-500">{i + 1}</span>
                <span className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center text-[12px] text-zinc-300">{m.member.charAt(0)}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] text-zinc-100 truncate">{m.member}</p>
                  <p className="text-[11px] text-zinc-500 truncate">
                    {m.stats.trades} trades{m.stats.topItems[0] ? ` · best: ${m.stats.topItems[0].name}` : ''}
                  </p>
                </div>
                <span className={`kpi-value !text-lg ${m.stats.net > 0 ? 'text-emerald-300' : 'text-zinc-300'}`}>{signed(m.stats.net)}p</span>
              </li>
            ))}
          </ul>
        </section>
        <div className="lg:col-span-2">
          <TopSellers stats={groupStats.totals} />
        </div>
      </div>
      <FarmTargets targets={groupStats.farmTargets} title="Squad farm list" empty="When squad members log sales, the most reliable earners show up here." />
    </div>
  );
};

/* ------------------------------------------------------------------ */

export const TradesView: React.FC = () => {
  const { trades, fetchTrades, fetchGroupStats, pushToast } = useStore();
  const [scope, setScope] = useState<Scope>('me');
  const [period, setPeriod] = useState<Period>(30);

  useEffect(() => {
    fetchTrades();
  }, []);

  useEffect(() => {
    if (scope === 'squad') fetchGroupStats();
  }, [scope]);

  const scoped = useMemo(() => inPeriod(trades, period), [trades, period]);
  const stats = useMemo(() => computeTradeStats(scoped), [scoped]);
  const weekly = useMemo(() => computeTradeStats(trades).weekly, [trades]);
  const farm = useMemo(() => {
    const byName = useStore.getState().browseByName;
    return rankFarmTargets(trades, n => {
      const lower = n.toLowerCase();
      if (/\s+set$/.test(lower)) return n.replace(/\s+set$/i, '');
      return byName.get(lower)?.setName ?? byName.get(lower.replace(/\s+blueprint$/, ''))?.setName;
    });
  }, [trades]);

  const scanLog = async () => {
    const res = await window.electronAPI?.importEeLog();
    if (!res) return;
    await fetchTrades();
    pushToast({
      kind: res.added ? 'success' : 'info',
      title: res.added ? `Found ${res.added} new trade${res.added === 1 ? '' : 's'}` : 'No new trades in the game log',
      detail: res.logPath ?? 'Warframe log not found on this PC'
    });
  };

  return (
    <div className="space-y-6 stagger">
      <div className="flex flex-wrap items-center gap-3">
        <div className="segmented-control">
          <button onClick={() => setScope('me')} className={`segmented-item flex items-center gap-1.5 ${scope === 'me' ? 'segmented-item-active' : ''}`}>
            <UserRound className="w-3.5 h-3.5" /> Me
          </button>
          <button onClick={() => setScope('squad')} className={`segmented-item flex items-center gap-1.5 ${scope === 'squad' ? 'segmented-item-active' : ''}`}>
            <Users className="w-3.5 h-3.5" /> Squad
          </button>
          <button onClick={() => setScope('watch')} className={`segmented-item flex items-center gap-1.5 ${scope === 'watch' ? 'segmented-item-active' : ''}`}>
            <BellRing className="w-3.5 h-3.5" /> Watchlist
          </button>
        </div>
        {scope === 'me' && (
          <div className="segmented-control">
            {PERIODS.map(p => (
              <button key={p.id} onClick={() => setPeriod(p.id)} className={`segmented-item !text-xs ${period === p.id ? 'segmented-item-active' : ''}`}>{p.label}</button>
            ))}
          </div>
        )}
        <button onClick={scanLog} className="btn-ghost ml-auto" title="Re-read Warframe's EE.log for finished trades">
          <FileScan className="w-3.5 h-3.5" /> Scan game log
        </button>
      </div>

      {scope === 'watch' ? (
        <Watchlist />
      ) : scope === 'squad' ? (
        <SquadBoard />
      ) : (
        <>
          <StatTiles stats={stats} />
          <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
            <div className="xl:col-span-3"><QuickLog /></div>
            <div className="xl:col-span-2 flex"><div className="flex-1 flex flex-col [&>section]:flex-1"><WeeklyChart weekly={weekly} /></div></div>
          </div>
          <FarmTargets targets={farm} title="Worth farming" empty="Log a few sales and the items that sell again and again for good plat show up here." />
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
            <div className="lg:col-span-3"><History /></div>
            <div className="lg:col-span-2"><TopSellers stats={stats} /></div>
          </div>
        </>
      )}

      <p className="text-[11px] text-zinc-600 flex items-center gap-1.5">
        <PlatinumIcon className="w-3 h-3 opacity-60" />
        Trades are stored on this PC. Finished in-game trades are read from Warframe's own log file.
      </p>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, BellRing, Minus, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { useStore } from '../store/useStore';
import { rankLabel } from '../../electron/ocr/mod_rank';
import { ItemThumbnail } from './WarframeIcons';
import { wildSearch } from '../lib/search';
import { watcherHit, watchPrice, type PriceInsight, type PriceWatcher, type WatchSide } from '@shared/pricing';

const MARGINS = [0, 5, 10, 20];

function ago(iso?: string): string {
  if (!iso) return 'not checked yet';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  return `${Math.round(m / 60)}h ago`;
}

const Trend: React.FC<{ pct: number }> = ({ pct }) =>
  pct === 0 ? (
    <span className="text-zinc-500">flat</span>
  ) : (
    <span className={`inline-flex items-center gap-0.5 ${pct > 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
      {pct > 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
      {Math.abs(pct)}%
    </span>
  );

/** Median + trend + suggestion strip, shared by cards and the item drawer. */
export const InsightStrip: React.FC<{ insight: PriceInsight | null | undefined; loading?: boolean }> = ({ insight, loading }) => {
  if (loading && !insight) return <div className="skeleton h-14" />;
  if (!insight || insight.basis === 'none') {
    return <p className="text-[11.5px] text-zinc-500">No recent trades or online listings on warframe.market.</p>;
  }
  return (
    <div className="grid grid-cols-3 gap-2 text-center">
      <div className="rounded-lg bg-white/[0.03] border border-white/[0.05] py-2">
        <div className="text-[10px] uppercase tracking-wider text-zinc-500">{insight.basis === 'stats' ? '24h median' : 'Listings'}</div>
        <div className="kpi-value !text-lg text-white">{insight.median24h || insight.lowestSell}p</div>
        <div className="text-[10.5px]"><Trend pct={insight.trendPct} /></div>
      </div>
      <div className="rounded-lg bg-white/[0.03] border border-white/[0.05] py-2">
        <div className="text-[10px] uppercase tracking-wider text-zinc-500">Sell at</div>
        <div className="kpi-value !text-lg text-white">{insight.suggestSell}p</div>
        <div className="text-[10.5px] text-zinc-500">{insight.lowestSell ? `low ${insight.lowestSell}p` : 'no sellers'}</div>
      </div>
      <div className="rounded-lg bg-white/[0.03] border border-white/[0.05] py-2">
        <div className="text-[10px] uppercase tracking-wider text-zinc-500">Buy at</div>
        <div className="kpi-value !text-lg text-white">{insight.suggestBuy}p</div>
        <div className="text-[10.5px] text-zinc-500">{insight.highestBuy ? `best ${insight.highestBuy}p` : 'no buyers'}</div>
      </div>
    </div>
  );
};

const WatchCard: React.FC<{ w: PriceWatcher }> = ({ w }) => {
  const { updateWatcher, removeWatcher, openItem, browseByName } = useStore();
  const maxRank = browseByName.get(w.name.toLowerCase())?.maxRank || 0;
  const insight = w.lastInsight;
  const hit = insight ? watcherHit(w, insight) : null;
  const price = insight ? watchPrice(w.side, insight) : 0;
  const suggestion = insight ? (w.side === 'SELL' ? insight.suggestSell : insight.suggestBuy) : 0;
  const setTarget = (t: number) => updateWatcher(w.id, { target: Math.max(1, Math.round(t)) });

  return (
    <div className={`glass-card p-3 flex flex-col gap-3 ${hit?.status === 'reached' ? '!border-emerald-400/40' : hit ? '!border-amber-300/30' : ''} ${w.enabled ? '' : 'opacity-60'}`}>
      <div className="flex items-start gap-3">
        <button onClick={() => openItem(w.name)} title="Details" className="shrink-0">
          <ItemThumbnail name={w.name} size="xl" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-white leading-snug line-clamp-2">{w.name}</p>
          {maxRank > 0 && (
            <div className="flex gap-1 mt-1.5">
              {[0, maxRank].map(r => (
                <button
                  key={r}
                  onClick={() => updateWatcher(w.id, { rank: r })}
                  className={`chip !py-0.5 !px-2 ${(w.rank ?? 0) === r ? '!text-white !border-white/25 !bg-white/[0.08]' : ''}`}
                  title={r ? `Price at max rank (R${maxRank})` : 'Price unranked (R0)'}
                >
                  {rankLabel(r, maxRank) === 'max' ? `Max R${maxRank}` : rankLabel(r, maxRank)}
                </button>
              ))}
            </div>
          )}
          <div className="segmented-control !p-0.5 mt-1.5">
            {(['SELL', 'BUY'] as WatchSide[]).map(s => (
              <button key={s} onClick={() => updateWatcher(w.id, { side: s })} className={`segmented-item !py-0.5 !px-2 !text-[11px] ${w.side === s ? 'segmented-item-active' : ''}`}>
                {s === 'SELL' ? 'Sell at ≥' : 'Buy at ≤'}
              </button>
            ))}
          </div>
          <p className="text-[11px] mt-1.5">
            {hit ? (
              <span className={hit.status === 'reached' ? 'text-emerald-300' : 'text-amber-200'}>
                {hit.status === 'reached' ? 'In range now' : `Within ${hit.gapPct}% of target`} · {price}p
              </span>
            ) : (
              <span className="text-zinc-500">{price ? `Now ${price}p` : 'No price yet'} · checked {ago(w.lastCheckedAt)}</span>
            )}
          </p>
        </div>
        <button onClick={() => removeWatcher(w.id)} className="icon-btn !w-7 !h-7 hover:!text-rose-300 shrink-0" title="Stop watching">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <InsightStrip insight={insight} />

      {/* Target: taps, no typing */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="eyebrow !text-[10px] mr-1">Target</span>
        <div className="flex items-center rounded-[0.625rem] border border-white/10 bg-black/30">
          <button className="icon-btn !w-7 !h-7" onClick={() => setTarget(w.target - 5)} title="−5"><Minus className="w-3 h-3" /></button>
          <button className="icon-btn !w-6 !h-7 !text-[10px]" onClick={() => setTarget(w.target - 1)} title="−1">−1</button>
          <span className="kpi-value !text-lg text-white w-12 text-center">{w.target}</span>
          <button className="icon-btn !w-6 !h-7 !text-[10px]" onClick={() => setTarget(w.target + 1)} title="+1">+1</button>
          <button className="icon-btn !w-7 !h-7" onClick={() => setTarget(w.target + 5)} title="+5"><Plus className="w-3 h-3" /></button>
        </div>
        {suggestion > 0 && suggestion !== w.target && (
          <button onClick={() => setTarget(suggestion)} className="chip !py-1 !px-2">Suggested {suggestion}p</button>
        )}
        {insight?.median24h ? (
          <button onClick={() => setTarget(insight.median24h)} className={`chip !py-1 !px-2 ${w.target === insight.median24h ? '!text-white !border-white/25' : ''}`}>Median {insight.median24h}p</button>
        ) : null}
      </div>
      <div className="flex items-center gap-1.5">
        <span className="eyebrow !text-[10px] mr-1">Alert within</span>
        {MARGINS.map(m => (
          <button key={m} onClick={() => updateWatcher(w.id, { marginPct: m })} className={`chip !py-0.5 !px-2 tabular-numbers ${w.marginPct === m ? '!text-white !border-white/25 !bg-white/[0.08]' : ''}`}>
            {m === 0 ? 'exact' : `${m}%`}
          </button>
        ))}
        <button onClick={() => updateWatcher(w.id, { enabled: !w.enabled })} className="ml-auto text-[11px] text-zinc-500 hover:text-white">
          {w.enabled ? 'Pause' : 'Resume'}
        </button>
      </div>
    </div>
  );
};

/** Pick something to watch with taps: your stock first, search if needed. */
const AddWatch: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { inventory, browseIndex, watchers, addWatcher, fetchInsight } = useStore();
  const [side, setSide] = useState<WatchSide>('SELL');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const watched = new Set(watchers.map(w => `${w.name.toLowerCase()}|${w.side}`));

  const picks = useMemo(() => {
    if (query.trim()) return wildSearch(browseIndex.filter(b => b.tradable), query, b => b.name, 12).map(b => b.name);
    return inventory
      .filter(i => i.isTradeable && i.category !== 'Riven')
      .sort((a, b) => (b.platPrice || 0) * b.quantity - (a.platPrice || 0) * a.quantity)
      .slice(0, 12)
      .map(i => i.name);
  }, [query, inventory, browseIndex]);

  const add = async (name: string) => {
    setBusy(name);
    try {
      // Ranked mods: watch the rank you hold (the main process defaults others to R0).
      const rank = inventory.find(i => i.name === name)?.rank;
      const insight = await fetchInsight(name, false, rank);
      const target = insight ? (side === 'SELL' ? insight.suggestSell : insight.suggestBuy) || insight.median24h : 0;
      await addWatcher({ name, side, target: target || 10, marginPct: 5, rank });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="panel p-4 space-y-3 animate-fade-in">
      <div className="flex items-center gap-3">
        <h3 className="text-sm font-semibold text-white">Watch an item</h3>
        <div className="segmented-control !p-0.5">
          {(['SELL', 'BUY'] as WatchSide[]).map(s => (
            <button key={s} onClick={() => setSide(s)} className={`segmented-item !py-1 !px-2.5 !text-xs ${side === s ? 'segmented-item-active' : ''}`}>
              {s === 'SELL' ? 'I want to sell' : 'I want to buy'}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-zinc-500 hidden md:inline">Target starts at today's suggested price — adjust it on the card.</span>
        <button onClick={onClose} className="icon-btn ml-auto" aria-label="Close"><X className="w-4 h-4" /></button>
      </div>
      <div className="relative">
        <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Your stock is below — or search any item" className="input-modern w-full !pl-9" />
      </div>
      <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 gap-2">
        {picks.map(name => {
          const already = watched.has(`${name.toLowerCase()}|${side}`);
          return (
            <button
              key={name}
              onClick={() => add(name)}
              disabled={Boolean(busy) || already}
              title={already ? 'Already watched' : name}
              className="group relative flex flex-col items-center gap-1 p-1.5 rounded-xl hover:bg-white/[0.05] disabled:opacity-40"
            >
              <ItemThumbnail name={name} size="xl" className="!w-full !h-auto aspect-square !min-w-0" />
              <span className="text-[10.5px] text-zinc-400 group-hover:text-zinc-200 line-clamp-1 w-full text-center">{name.replace(' Blueprint', '')}</span>
              {busy === name && <span className="absolute inset-0 rounded-xl bg-black/50 flex items-center justify-center"><RefreshCw className="w-4 h-4 animate-spin text-zinc-300" /></span>}
            </button>
          );
        })}
      </div>
    </section>
  );
};

export const Watchlist: React.FC = () => {
  const { watchers, watchReports, fetchWatchers, runWatchReportNow, fetchBrowseIndex } = useStore();
  const [adding, setAdding] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    fetchWatchers();
    fetchBrowseIndex();
  }, []);

  const latest = watchReports[0];
  const inRange = watchers.filter(w => w.lastInsight && watcherHit(w, w.lastInsight));
  const sorted = [...inRange, ...watchers.filter(w => !inRange.includes(w))];

  const check = async () => {
    setChecking(true);
    await runWatchReportNow();
    setChecking(false);
  };

  return (
    <div className="space-y-5">
      {/* Latest hourly report */}
      <section className="panel p-5 flex flex-col md:flex-row md:items-center gap-4">
        <BellRing className="w-5 h-5 text-zinc-400 shrink-0" strokeWidth={1.75} />
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-semibold text-white">
            {inRange.length ? `${inRange.length} of ${watchers.length} in range` : watchers.length ? 'Nothing in range yet' : 'No watches yet'}
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Prices are re-checked every hour against the latest 24h market median; you get a Windows notification when one is in range.
            {latest ? ` Last report ${ago(latest.at)}.` : ''}
          </p>
          {inRange.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {inRange.map(w => {
                const h = watcherHit(w, w.lastInsight!)!;
                return (
                  <span key={w.id} className={`chip ${h.status === 'reached' ? '!text-emerald-200 !border-emerald-400/30' : '!text-amber-100 !border-amber-300/25'}`}>
                    {w.side === 'SELL' ? 'Sell' : 'Buy'} {w.name.replace(' Blueprint', '')} · {h.price}p
                  </span>
                );
              })}
            </div>
          )}
        </div>
        <div className="flex gap-2 shrink-0">
          <button onClick={check} disabled={checking || !watchers.length} className="btn-secondary">
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} /> Check now
          </button>
          <button onClick={() => setAdding(a => !a)} className="btn-gold">
            <Plus className="w-4 h-4" /> Watch an item
          </button>
        </div>
      </section>

      {adding && <AddWatch onClose={() => setAdding(false)} />}

      {watchers.length === 0 && !adding ? (
        <div className="panel p-10 text-center space-y-2">
          <BellRing className="w-7 h-7 mx-auto text-zinc-600" strokeWidth={1.5} />
          <p className="text-sm text-zinc-200">Watch prices instead of refreshing warframe.market</p>
          <p className="text-xs text-zinc-500">Pick an item, set the price you want, and get an hourly report when it's close.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3">
          {sorted.map(w => <WatchCard key={w.id} w={w} />)}
        </div>
      )}
    </div>
  );
};

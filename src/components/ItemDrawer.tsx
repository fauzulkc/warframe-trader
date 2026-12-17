import React, { useEffect, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, BellPlus, CheckCheck, MessageSquareText, Minus, Plus, RefreshCw, X } from 'lucide-react';
import { useStore, insightKeyOf } from '../store/useStore';
import { rankLabel } from '../../electron/ocr/mod_rank';
import { ItemThumbnail, PlatinumIcon, DucatIcon } from './WarframeIcons';
import { InsightStrip } from './Watchlist';
import type { ItemDetails } from '@shared/types';

const QTY_PRESETS = [1, 2, 3, 5, 10];

export const ItemDrawer: React.FC = () => {
  const { openItemName, openItem, inventory, copyTrade, setOwnedQuantity, syncItemPrice, logTrade, insights, fetchInsight, addWatcher } = useStore();
  const [insightLoading, setInsightLoading] = useState(false);
  const [details, setDetails] = useState<ItemDetails | null>(null);
  const [tradeQty, setTradeQty] = useState(1);
  const [refreshing, setRefreshing] = useState(false);
  // Mods/arcanes are priced per rank; null = not picked yet (falls back to the rank you hold, else R0).
  const [pickedRank, setPickedRank] = useState<number | null>(null);

  const load = async (name: string) => {
    setDetails((await window.electronAPI?.getItemDetails(name)) ?? null);
  };

  useEffect(() => {
    setDetails(null);
    setTradeQty(1);
    setPickedRank(null);
    if (openItemName) load(openItemName);
  }, [openItemName]);

  // Live market view (24h median, trend, suggested prices); cached for 30 min in the main process.
  // Sets are priced as "<name> Set"; when the catalog can't resolve the name, ask the market for it as typed.
  const insightName = details
    ? (details.priceSlug.endsWith('_set') ? `${details.item.name} Set` : details.item.name)
    : openItemName ?? '';
  const maxRank = details?.item.maxRank || 0;
  const heldRank = maxRank
    ? inventory.find(i => i.name.toLowerCase() === insightName.toLowerCase() && i.rank !== undefined)?.rank
    : undefined;
  const rank = maxRank ? Math.min(maxRank, pickedRank ?? heldRank ?? 0) : undefined;
  useEffect(() => {
    if (!openItemName || details?.item.tradable === false) return;
    setInsightLoading(true);
    fetchInsight(insightName, false, rank).finally(() => setInsightLoading(false));
  }, [insightName, rank]);

  // Owned count changes when the stepper writes to the vault
  useEffect(() => {
    if (openItemName) load(openItemName);
  }, [inventory]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && openItem(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!openItemName) return null;
  const item = details?.item;
  const insight = insights[insightKeyOf(insightName, rank)];
  // The cached price is rank-less, so ranked items rely on the per-rank insight.
  const price = rank === undefined ? details?.cachedPrice || 0 : 0;
  // Messages and logs default to today's suggested price, falling back to the cached price.
  const sellPrice = insight?.suggestSell || price;
  const buyPrice = insight?.suggestBuy || price;

  const refreshPrice = async () => {
    if (!details) return;
    setRefreshing(true);
    await Promise.all([syncItemPrice(details.priceSlug, rank), fetchInsight(insightName, true, rank)]);
    await load(openItemName);
    setRefreshing(false);
  };

  return (
    <div style={{ right: 'var(--chat-w, 0px)' }} className="fixed left-0 bottom-0 top-14 z-[55] flex justify-end bg-black/40 backdrop-blur-[2px] animate-fade-in" onMouseDown={() => openItem(null)}>
      <aside
        role="dialog"
        aria-label={openItemName}
        className="w-[420px] max-w-[92vw] h-full overflow-y-auto bg-[#0c0f16] border-l border-white/[0.08] shadow-elevated animate-fade-up"
        onMouseDown={e => e.stopPropagation()}
      >
        {/* Picture */}
        <div className="relative p-6 pb-4 bg-[radial-gradient(420px_260px_at_50%_30%,rgba(214,178,94,0.10),transparent_70%)]">
          <button onClick={() => openItem(null)} className="icon-btn absolute top-3 right-3" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
          <ItemThumbnail name={openItemName} size="hero" className="max-w-[220px] mx-auto !border-0 !bg-transparent" />
          <h2 className="text-2xl font-semibold text-white text-center mt-3 leading-tight">{openItemName}</h2>
          <div className="flex flex-wrap justify-center gap-1.5 mt-2.5">
            {item && <span className="chip">{item.category}</span>}
            {item?.vaulted && <span className="chip">Vaulted</span>}
            {item?.masteryReq ? <span className="chip">MR {item.masteryReq}</span> : null}
            {item && !item.tradable && <span className="chip">Not tradeable</span>}
          </div>
          <div className="flex justify-center mt-3">
            <button
              onClick={() => useStore.getState().askAi(`${openItemName}: should I sell, keep or buy it? Use my vault, trades and current prices.`)}
              className="text-[11.5px] text-zinc-400 hover:text-zinc-100 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-white/[0.08] hover:border-white/[0.16] transition-colors"
            >
              <MessageSquareText className="w-3.5 h-3.5 opacity-70" /> Ask AI about this
            </button>
          </div>
        </div>

        <div className="px-6 pb-8 space-y-5">
          {/* Value tiles */}
          <div className="grid grid-cols-3 gap-2">
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] text-center">
              <div className="eyebrow !text-[10px]">Price</div>
              <div className="mt-1.5 flex items-center justify-center gap-1 kpi-value !text-xl text-white">
                <PlatinumIcon className="w-4 h-4 opacity-80" />
                {price ? Math.round(price) : '—'}
              </div>
              <button onClick={refreshPrice} disabled={refreshing || !item?.tradable} className="mt-1 text-[10.5px] text-zinc-500 hover:text-zinc-200 inline-flex items-center gap-1 disabled:opacity-40">
                <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} /> refresh
              </button>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] text-center">
              <div className="eyebrow !text-[10px]">Ducats</div>
              <div className="mt-1.5 flex items-center justify-center gap-1 kpi-value !text-xl text-white">
                <DucatIcon className="w-4 h-4 opacity-80" />
                {item?.ducats || '—'}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] text-center">
              <div className="eyebrow !text-[10px]">Owned</div>
              <div className="mt-1 flex items-center justify-center gap-1">
                <button className="icon-btn !w-6 !h-6" onClick={() => setOwnedQuantity(openItemName, (details?.owned || 0) - 1)} disabled={!details?.owned} aria-label="One less">
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="kpi-value !text-xl text-white w-7">{details?.owned ?? '—'}</span>
                <button className="icon-btn !w-6 !h-6" onClick={() => setOwnedQuantity(openItemName, (details?.owned || 0) + 1)} aria-label="One more">
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Market view + watch */}
          {item?.tradable !== false && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="eyebrow">Market today</div>
                {insight && insight.basis !== 'none' && (
                  <span className="text-[10.5px] text-zinc-500">{insight.volume24h} sold in 24h · {insight.confidence} confidence</span>
                )}
              </div>
              {/* Mods trade at R0 or max rank, priced separately */}
              {maxRank > 0 && (
                <div className="segmented-control w-full">
                  {[...new Set([0, ...(heldRank && heldRank < maxRank ? [heldRank] : []), maxRank])].map(r => (
                    <button key={r} onClick={() => setPickedRank(r)} className={`segmented-item flex-1 !text-xs ${rank === r ? 'segmented-item-active' : ''}`}>
                      {rankLabel(r, maxRank) === 'max' ? `Max (R${maxRank})` : rankLabel(r, maxRank)}
                      {heldRank === r ? ' · yours' : ''}
                    </button>
                  ))}
                </div>
              )}
              <InsightStrip insight={insight} loading={insightLoading} />
              {insight && insight.basis !== 'none' && (
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={() => addWatcher({ name: insightName, rank, side: 'SELL', target: Math.max(insight.suggestSell, insight.median24h), marginPct: 5 })} className="btn-ghost !justify-center border border-white/[0.07]" title="Hourly report when you can sell at this price or better">
                    <BellPlus className="w-3.5 h-3.5" /> Watch to sell
                  </button>
                  <button onClick={() => addWatcher({ name: insightName, rank, side: 'BUY', target: insight.suggestBuy, marginPct: 5 })} className="btn-ghost !justify-center border border-white/[0.07]" title="Hourly report when you can buy at this price or cheaper">
                    <BellPlus className="w-3.5 h-3.5" /> Watch to buy
                  </button>
                </div>
              )}
            </section>
          )}

          {/* Trade */}
          {item?.tradable !== false && (
            <section className="space-y-2.5">
              <div className="eyebrow">Trade chat message</div>
              <div className="segmented-control w-full">
                {QTY_PRESETS.map(q => (
                  <button key={q} onClick={() => setTradeQty(q)} className={`segmented-item flex-1 ${tradeQty === q ? 'segmented-item-active' : ''}`}>
                    ×{q}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => copyTrade('WTS', insightName, tradeQty, sellPrice || undefined, rank)} className="btn-gold !py-2.5">
                  <ArrowUpFromLine className="w-4 h-4" /> Copy sell{sellPrice ? ` · ${sellPrice}p` : ''}
                </button>
                <button onClick={() => copyTrade('WTB', insightName, tradeQty, buyPrice || undefined, rank)} className="btn-secondary !py-2.5">
                  <ArrowDownToLine className="w-4 h-4" /> Copy buy{buyPrice ? ` · ${buyPrice}p` : ''}
                </button>
              </div>
              {/* Done the deal? One tap records it (and updates owned count) */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => logTrade({ kind: 'SELL', name: openItemName, quantity: tradeQty, plat: Math.round(sellPrice) * tradeQty })}
                  disabled={!sellPrice}
                  className="btn-ghost !justify-center border border-white/[0.07]"
                  title="Record this sale in your trade history"
                >
                  <CheckCheck className="w-3.5 h-3.5" /> Sold ×{tradeQty} · {Math.round(sellPrice) * tradeQty}p
                </button>
                <button
                  onClick={() => logTrade({ kind: 'BUY', name: openItemName, quantity: tradeQty, plat: Math.round(buyPrice) * tradeQty })}
                  disabled={!buyPrice}
                  className="btn-ghost !justify-center border border-white/[0.07]"
                  title="Record this purchase in your trade history"
                >
                  <CheckCheck className="w-3.5 h-3.5" /> Bought ×{tradeQty}
                </button>
              </div>
            </section>
          )}

          {/* Set parts */}
          {details?.components && details.components.length > 0 && (
            <section className="space-y-2">
              <div className="eyebrow">Set parts</div>
              <div className="grid grid-cols-2 gap-2">
                {details.components.map(c => {
                  const done = c.owned >= c.needed;
                  return (
                    <button
                      key={c.name}
                      onClick={() => openItem(c.name)}
                      className={`flex items-center gap-2.5 p-2 rounded-xl border text-left transition-colors hover:bg-white/[0.05] ${done ? 'border-white/[0.1] bg-white/[0.03]' : 'border-white/[0.05] opacity-70'}`}
                    >
                      <ItemThumbnail name={c.name} size="sm" />
                      <span className="min-w-0">
                        <span className="block text-[12px] text-zinc-200 truncate">{c.name.replace(openItemName, '').trim() || 'Blueprint'}</span>
                        <span className="block text-[10.5px] tabular-numbers text-zinc-500">{c.owned}/{c.needed} owned</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Where it drops */}
          {details && details.drops.length > 0 && (
            <section className="space-y-2">
              <div className="eyebrow">Best sources</div>
              <ul className="rounded-xl border border-white/[0.06] divide-y divide-white/[0.05]">
                {details.drops.map(d => (
                  <li key={d.location} className="flex items-center gap-3 px-3 py-2 text-[12px]">
                    <button onClick={() => openItem(d.location.replace(/\s*\([^)]*\)/, '').replace(/\s+(Intact|Exceptional|Flawless|Radiant)$/, ' Relic'))} className="text-zinc-200 truncate text-left hover:text-white">
                      {d.location}
                    </button>
                    <span className="ml-auto text-zinc-500 shrink-0">{d.rarity}</span>
                    <span className="tabular-numbers text-zinc-400 w-12 text-right shrink-0">{(d.chance * (d.chance <= 1 ? 100 : 1)).toFixed(1)}%</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </aside>
    </div>
  );
};

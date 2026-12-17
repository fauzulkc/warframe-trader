import React, { useState } from 'react';
import { useStore } from '../store/useStore';
import { HeldForMastery } from './DashboardView';
import {
  Coins,
  Copy,
  Check,
  PackageCheck,
  ShieldCheck,
  Search,
  Filter,
  Layers,
  Sparkles,
  ExternalLink,
  Flame,
  ShieldAlert
} from 'lucide-react';
import { ItemThumbnail, PlatinumIcon, DucatIcon } from '../components/WarframeIcons';

export const PlatinumSalesView: React.FC = () => {
  const { completeSets, looseSales, specialWeapons } = useStore();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<'all' | 'sets' | 'loose' | 'weapons'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const totalSetsPlat = completeSets.reduce((sum, s) => sum + (s.completeSetMarketPrice || 0), 0);
  const totalLoosePlat = looseSales.reduce((sum, l) => sum + (l.totalPlat || 0), 0);
  const unrankedWeapons = specialWeapons.filter(w => w.rank === 0);
  const totalWeaponsPlat = unrankedWeapons.reduce((sum, w) => sum + (w.marketPrice || 0), 0);
  const grandTotal = totalSetsPlat + totalLoosePlat + totalWeaponsPlat;

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const copyAllSetsWTS = () => {
    const list = completeSets.map(s => `[${s.name} Set] ${s.completeSetMarketPrice}p`).join(', ');
    copyToClipboard(`WTS ${list}`, 'all-sets');
  };

  // Filter items
  const filteredSets = completeSets.filter(s =>
    s.name.toLowerCase().includes(searchQuery.toLowerCase())
  );
  const filteredLoose = looseSales.filter(l =>
    l.name.toLowerCase().includes(searchQuery.toLowerCase())
  );
  const filteredWeapons = unrankedWeapons.filter(w =>
    w.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6 stagger">
      <HeldForMastery />
      {/* Modern Summary Header */}
      <div className="p-6 rounded-2xl panel flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-lg text-white tracking-tight">Platinum Sales Desk</span>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-plat/10 text-plat border border-plat/20">
              Live Market Rate
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1 max-w-xl">
            Pre-audited liquidation recommendations. All unmastered items have 1 copy (or 2 copies for dual blades) protected in your Mastery Vault.
          </p>
        </div>

        <div className="flex items-center gap-4 self-end md:self-center">
          <div className="text-right">
            <div className="text-2xl font-bold text-white tabular-numbers flex items-center justify-end gap-1.5">
              <PlatinumIcon className="w-5 h-5" />
              <span>~{grandTotal}p</span>
            </div>
            <span className="text-[11px] text-zinc-400">Total Liquid Value</span>
          </div>

          {completeSets.length > 0 && (
            <button
              onClick={copyAllSetsWTS}
              className="btn-primary text-xs py-2 px-3.5 rounded-xl shadow-sm flex items-center gap-2 font-semibold"
            >
              {copiedId === 'all-sets' ? <Check className="w-3.5 h-3.5 text-black" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'all-sets' ? 'Copied WTS Trade Chat!' : 'Copy All Sets WTS'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter and Search Bar (Apple / Google Style) */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
        {/* Segmented Filter Pills */}
        <div className="segmented-control w-full sm:w-auto">
          <button
            onClick={() => setFilterType('all')}
            className={`segmented-item ${filterType === 'all' ? 'segmented-item-active' : ''}`}
          >
            All Items ({completeSets.length + looseSales.length + unrankedWeapons.length})
          </button>
          <button
            onClick={() => setFilterType('sets')}
            className={`segmented-item ${filterType === 'sets' ? 'segmented-item-active' : ''}`}
          >
            Complete Sets ({completeSets.length})
          </button>
          <button
            onClick={() => setFilterType('loose')}
            className={`segmented-item ${filterType === 'loose' ? 'segmented-item-active' : ''}`}
          >
            Loose Vaulted ({looseSales.length})
          </button>
          <button
            onClick={() => setFilterType('weapons')}
            className={`segmented-item ${filterType === 'weapons' ? 'segmented-item-active' : ''}`}
          >
            Special Weapons ({unrankedWeapons.length})
          </button>
        </div>

        {/* Search Input */}
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search items (e.g. Hydroid, Wyrm)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="input-modern w-full pl-9 text-xs"
          />
        </div>
      </div>

      {/* Modern Data Tables */}

      {/* 1. Complete Sets Section */}
      {(filterType === 'all' || filterType === 'sets') && filteredSets.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-2">
              <PackageCheck className="w-4 h-4 text-emerald-400" />
              <span>Complete Assembled Sets (~{totalSetsPlat}p)</span>
            </h3>
            <span className="text-[11px] text-zinc-400">{filteredSets.length} sets ready</span>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 backdrop-blur-xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/[0.02] border-b border-white/[0.06] text-zinc-400 font-medium">
                  <tr>
                    <th className="py-3 px-4">Item Name</th>
                    <th className="py-3 px-4">Components Owned</th>
                    <th className="py-3 px-4">Vault Status</th>
                    <th className="py-3 px-4 text-right">Market Price</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {filteredSets.map((set) => {
                    const wtsText = `WTS [${set.name} Set] ${set.completeSetMarketPrice}p`;
                    const isCopied = copiedId === set.slug;

                    return (
                      <tr key={set.slug} className="hover:bg-white/[0.02] transition-colors">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <ItemThumbnail name={set.name} size="lg" interactive />
                            <div>
                              <span className="font-semibold text-white block">{set.name} Set</span>
                              <span className="text-[11px] text-zinc-400">4-Piece Assembled</span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap gap-1">
                            {set.components.map((c) => (
                              <span
                                key={c.slug}
                                className="px-2 py-0.5 rounded-md bg-white/[0.04] text-[11px] text-zinc-300 border border-white/[0.05]"
                              >
                                {c.name.replace(set.name, '').trim() || 'Main BP'} (x{c.owned})
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded-full bg-plat/10 text-plat border border-plat/20 text-[10px] font-semibold uppercase">
                            Vaulted
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <span className="font-bold text-plat text-sm tabular-numbers inline-flex items-center justify-end gap-1">
                            <PlatinumIcon className="w-3.5 h-3.5" />
                            <span>~{set.completeSetMarketPrice}p</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            onClick={() => copyToClipboard(wtsText, set.slug)}
                            className={`btn-secondary text-xs py-1 px-2.5 rounded-lg inline-flex items-center gap-1.5 ${
                              isCopied ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' : ''
                            }`}
                          >
                            {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{isCopied ? 'Copied' : 'Copy WTS'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. Loose High-Value Parts Section */}
      {(filterType === 'all' || filterType === 'loose') && filteredLoose.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-2">
              <Coins className="w-4 h-4 text-plat" />
              <span>Loose High-Value Parts (~{totalLoosePlat}p)</span>
            </h3>
            <span className="text-[11px] text-zinc-400">{filteredLoose.length} items</span>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 backdrop-blur-xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/[0.02] border-b border-white/[0.06] text-zinc-400 font-medium">
                  <tr>
                    <th className="py-3 px-4">Part Name</th>
                    <th className="py-3 px-4">Qty to Sell</th>
                    <th className="py-3 px-4">Mastery Reserve</th>
                    <th className="py-3 px-4">Strategy & Reason</th>
                    <th className="py-3 px-4 text-right">Price Each</th>
                    <th className="py-3 px-4 text-right">Total Plat</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {filteredLoose.map((item) => {
                    const isCopied = copiedId === item.slug;

                    return (
                      <tr key={item.slug} className="hover:bg-white/[0.02] transition-colors">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <ItemThumbnail name={item.name} size="lg" interactive />
                            <div>
                              <span className="font-semibold text-white block">{item.name}</span>
                              {item.isGoldRare && (
                                <span className="text-[10px] text-amber-400 font-medium flex items-center gap-1 mt-0.5">
                                  <Sparkles className="w-3 h-3" /> Rare Gold (100D)
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-semibold text-plat tabular-numbers">{item.sellQuantity}x</span>
                        </td>
                        <td className="py-3 px-4">
                          <span className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full ${
                            item.keepQuantity > 0
                              ? 'bg-purple-500/10 text-purple-300 border border-purple-500/20'
                              : 'bg-white/[0.04] text-zinc-400'
                          }`}>
                            <ShieldCheck className="w-3 h-3" />
                            {item.keepQuantity > 0 ? `${item.keepQuantity}x Locked` : 'Mastered'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-zinc-300 max-w-xs truncate">
                          {item.reason}
                        </td>
                        <td className="py-3 px-4 text-right font-medium text-zinc-200 tabular-numbers">
                          <span className="inline-flex items-center justify-end gap-1">
                            <PlatinumIcon className="w-3.5 h-3.5" />
                            <span>{item.platPriceEach}p</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-plat text-sm tabular-numbers">
                          <span className="inline-flex items-center justify-end gap-1">
                            <PlatinumIcon className="w-3.5 h-3.5" />
                            <span>~{item.totalPlat}p</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            onClick={() => copyToClipboard(item.wtsText, item.slug)}
                            className={`btn-secondary text-xs py-1 px-2.5 rounded-lg inline-flex items-center gap-1.5 ${
                              isCopied ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' : ''
                            }`}
                          >
                            {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{isCopied ? 'Copied' : 'Copy'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. Special Weapons Section */}
      {(filterType === 'all' || filterType === 'weapons') && filteredWeapons.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400" />
              <span>Special Tradeable Weapons (~{totalWeaponsPlat}p)</span>
            </h3>
            <span className="text-[11px] text-zinc-400">{filteredWeapons.length} unranked</span>
          </div>

          <div className="p-4 rounded-2xl panel space-y-3">
            {filteredWeapons.map((weapon) => {
              const wtsMsg = `WTS [${weapon.name}] ${weapon.marketPrice}p (Unranked [0], 0 XP)`;
              const isCopied = copiedId === weapon.name;

              return (
                <div
                  key={weapon.name}
                  className="p-4 rounded-xl bg-rose-500/5 border border-rose-500/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3">
                    <ItemThumbnail name={weapon.name} size="xl" interactive />
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white text-sm">{weapon.name}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 uppercase">
                          Rank [0] Unranked
                        </span>
                      </div>
                      <p className="text-xs text-rose-300/90 leading-relaxed max-w-xl">
                        {weapon.warning}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                    <span className="text-base font-bold text-white tabular-numbers inline-flex items-center gap-1">
                      <PlatinumIcon className="w-4 h-4" />
                      <span>~{weapon.marketPrice}p</span>
                    </span>
                    <button
                      onClick={() => copyToClipboard(wtsMsg, weapon.name)}
                      className={`btn-secondary text-xs py-1.5 px-3 rounded-lg flex items-center gap-1.5 ${
                        isCopied ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' : ''
                      }`}
                    >
                      {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{isCopied ? 'Copied WTS' : 'Copy WTS'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

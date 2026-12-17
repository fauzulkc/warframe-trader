import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '../store/useStore';
import {
  Package,
  Search,
  Filter,
  RefreshCw,
  Coins,
  Gem,
  ShieldCheck,
  ShieldAlert,
  Lock,
  Copy,
  Check,
  Trash2,
  ExternalLink,
  Clock,
  Sparkles,
  Layers,
  ArrowUpDown,
  TrendingUp,
  CheckCircle2,
  Box
} from 'lucide-react';
import type { InventoryItem } from '@shared/types';
import { ItemThumbnail, PlatinumIcon, DucatIcon } from '../components/WarframeIcons';

export const InventoryView: React.FC = () => {
  const {
    inventory,
    isLoading,
    syncAllLivePrices,
    syncItemPrice,
    deleteItem,
    clearInventory
  } = useStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [filterTradeableOnly, setFilterTradeableOnly] = useState(false);
  const [filterVaultedOnly, setFilterVaultedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'plat-desc' | 'total-desc' | 'qty-desc' | 'ducat-desc' | 'recent' | 'name-asc'>('plat-desc');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [refreshingSlug, setRefreshingSlug] = useState<string | null>(null);
  // Two-click clear: the first click arms it, a second within a few seconds wipes the inventory.
  const [clearArmed, setClearArmed] = useState(false);

  useEffect(() => {
    if (!clearArmed) return;
    const timer = setTimeout(() => setClearArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [clearArmed]);

  const handleClearClick = () => {
    if (!clearArmed) return setClearArmed(true);
    setClearArmed(false);
    clearInventory();
  };

  // Categories list with counts
  const categories = useMemo(() => {
    const counts: Record<string, number> = { all: inventory.length };
    inventory.forEach(item => {
      let cat = item.category || 'Other';
      if (['Primary', 'Secondary', 'Melee'].includes(cat)) cat = 'Weapons';
      counts[cat] = (counts[cat] || 0) + 1;
    });
    return counts;
  }, [inventory]);

  // Aggregate Metrics
  const totalUnits = useMemo(() => inventory.reduce((sum, i) => sum + (i.quantity || 1), 0), [inventory]);
  const totalValuation = useMemo(() => inventory.reduce((sum, i) => sum + ((i.quantity || 1) * (i.platPrice || 0)), 0), [inventory]);
  const totalDucats = useMemo(() => inventory.reduce((sum, i) => sum + ((i.quantity || 1) * (i.ducatValue || 0)), 0), [inventory]);

  // Filtered & Sorted items
  const filteredItems = useMemo(() => {
    return inventory
      .filter(item => {
        // Search query
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const matchesName = item.name.toLowerCase().includes(q);
          const matchesSlug = item.slug.toLowerCase().includes(q);
          const matchesCat = item.category.toLowerCase().includes(q);
          if (!matchesName && !matchesSlug && !matchesCat) return false;
        }

        // Category filter
        if (selectedCategory !== 'all') {
          if (selectedCategory === 'Weapons') {
            if (!['Primary', 'Secondary', 'Melee'].includes(item.category)) return false;
          } else if (item.category !== selectedCategory) {
            return false;
          }
        }

        // Tradeable only
        if (filterTradeableOnly && !item.isTradeable) return false;

        // Vaulted only
        if (filterVaultedOnly && !item.isVaulted) return false;

        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'plat-desc') {
          return (b.platPrice || 0) - (a.platPrice || 0);
        }
        if (sortBy === 'total-desc') {
          return ((b.quantity || 1) * (b.platPrice || 0)) - ((a.quantity || 1) * (a.platPrice || 0));
        }
        if (sortBy === 'qty-desc') {
          return (b.quantity || 1) - (a.quantity || 1);
        }
        if (sortBy === 'ducat-desc') {
          return (b.ducatValue || 0) - (a.ducatValue || 0);
        }
        if (sortBy === 'recent') {
          return new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime();
        }
        return a.name.localeCompare(b.name);
      });
  }, [inventory, searchQuery, selectedCategory, filterTradeableOnly, filterVaultedOnly, sortBy]);

  // Quick single item refresh
  const handleRefreshSingle = async (slug: string) => {
    setRefreshingSlug(slug);
    try {
      await syncItemPrice(slug);
    } finally {
      setRefreshingSlug(null);
    }
  };

  // Copy helper
  const handleCopyWts = (item: InventoryItem) => {
    const text = item.platPrice && item.platPrice > 0
      ? `WTS [${item.name}] ${item.platPrice}p`
      : `[${item.name}]`;
    navigator.clipboard.writeText(text);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  // Human date formatter
  const formatTimeAgo = (iso?: string) => {
    if (!iso) return 'Synced';
    const diffMs = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diffMs / (60 * 1000));
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
  };

  return (
    <div className="space-y-6 stagger">
      {/* 1. Header Overview Banner (Apple macOS / Google Material 3) */}
      <div className="p-6 rounded-2xl panel flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-lg text-white tracking-tight">Synced Inventory & Market Explorer</span>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-plat/10 text-plat border border-plat/20">
              Live Prices
            </span>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              {inventory.length} Items Synced
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1 max-w-xl leading-relaxed">
            Browse all items ingested from screenshots, Windows clipboard, and dossier. Live prices are matched in real time against active online sellers on Warframe.market.
          </p>
        </div>

        {/* Global Action & Aggregate Highlights */}
        <div className="flex flex-wrap items-center gap-4 self-end lg:self-center">
          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-2xl font-bold text-white tabular-numbers flex items-center justify-end gap-1.5">
                <PlatinumIcon className="w-5 h-5" />
                <span>~{totalValuation}p</span>
              </div>
              <span className="text-[11px] text-zinc-400">Inventory Valuation</span>
            </div>
            <div className="h-8 w-px bg-white/[0.08]" />
            <div className="text-right">
              <div className="text-2xl font-bold text-ducat tabular-numbers flex items-center justify-end gap-1.5">
                <DucatIcon className="w-5 h-5" />
                <span>{totalDucats}D</span>
              </div>
              <span className="text-[11px] text-zinc-400">{totalUnits} Total Units</span>
            </div>
          </div>

          <button
            onClick={() => syncAllLivePrices()}
            disabled={isLoading}
            className="btn-primary text-xs py-2.5 px-4 rounded-xl shadow-sm flex items-center gap-2 font-semibold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{isLoading ? 'Scraping Market...' : 'Sync All Live Prices'}</span>
          </button>

          <button
            onClick={handleClearClick}
            disabled={isLoading || inventory.length === 0}
            title="Remove every item from your inventory"
            className={`text-xs py-2.5 px-3 rounded-xl border flex items-center gap-2 font-medium transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
              clearArmed
                ? 'bg-red-500/15 border-red-500/40 text-red-300'
                : 'bg-zinc-900/60 border-white/[0.08] text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{clearArmed ? 'Click again to clear all' : 'Clear Inventory'}</span>
          </button>
        </div>
      </div>

      {/* 2. Filter & Search Controls Bar */}
      <div className="space-y-3">
        <div className="flex flex-col md:flex-row items-center justify-between gap-3">
          {/* Search Box */}
          <div className="relative w-full md:w-96">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={`Search ${inventory.length} items by name, slug, or type...`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 rounded-xl bg-zinc-900/60 border border-white/[0.08] text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-plat/50 transition-all shadow-inner"
            />
          </div>

          {/* Sort Selector & Secondary Toggles */}
          <div className="flex flex-wrap items-center gap-2 self-start md:self-center">
            {/* Sort Dropdown */}
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900/60 border border-white/[0.08] text-xs">
              <ArrowUpDown className="w-3.5 h-3.5 text-zinc-400" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="bg-transparent text-zinc-300 text-xs focus:outline-none cursor-pointer"
              >
                <option value="plat-desc" className="bg-zinc-900">Highest Unit Price (p)</option>
                <option value="total-desc" className="bg-zinc-900">Highest Total Value (Qty x Plat)</option>
                <option value="qty-desc" className="bg-zinc-900">Highest Stockpile Qty</option>
                <option value="ducat-desc" className="bg-zinc-900">Highest Ducat Value</option>
                <option value="recent" className="bg-zinc-900">Recently Updated</option>
                <option value="name-asc" className="bg-zinc-900">Item Name (A-Z)</option>
              </select>
            </div>

            {/* Tradeable Toggle Pill */}
            <button
              onClick={() => setFilterTradeableOnly(!filterTradeableOnly)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
                filterTradeableOnly
                  ? 'bg-plat/15 border-plat/40 text-plat font-semibold'
                  : 'bg-zinc-900/60 border-white/[0.08] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Tradeable Only
            </button>

            {/* Vaulted Toggle Pill */}
            <button
              onClick={() => setFilterVaultedOnly(!filterVaultedOnly)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
                filterVaultedOnly
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 font-semibold'
                  : 'bg-zinc-900/60 border-white/[0.08] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Vaulted Only
            </button>
          </div>
        </div>

        {/* Category Filter Chips (Segmented Pill Strip) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {['all', 'Warframes', 'Weapons', 'Relics', 'Mods', 'Sentinels'].map((catKey) => {
            const count = categories[catKey] || 0;
            const isActive = selectedCategory === catKey;
            const label = catKey === 'all' ? 'All Items' : catKey;

            return (
              <button
                key={catKey}
                onClick={() => setSelectedCategory(catKey)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-all duration-150 flex items-center gap-2 ${
                  isActive
                    ? 'bg-zinc-800 text-white font-semibold border border-white/20 shadow-sm'
                    : 'bg-zinc-900/40 text-zinc-400 hover:text-zinc-200 border border-white/[0.06] hover:bg-zinc-800/50'
                }`}
              >
                <span>{label}</span>
                <span className={`text-[10px] px-1.5 py-px rounded-full font-semibold ${
                  isActive ? 'bg-plat/20 text-plat' : 'bg-white/[0.06] text-zinc-500'
                }`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Pro Data Table (Linear / GitHub / macOS Sequoia style) */}
      <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/60 backdrop-blur-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/[0.08] bg-white/[0.02] text-zinc-400 font-medium">
                <th className="py-3 px-4">Item Name</th>
                <th className="py-3 px-3">Category</th>
                <th className="py-3 px-3 text-center">Owned</th>
                <th className="py-3 px-3 text-right">Live Price</th>
                <th className="py-3 px-3 text-right">Total Plat</th>
                <th className="py-3 px-3 text-right">Ducats</th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="py-3 px-3 text-center">Last Synced</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-zinc-500">
                    <Box className="w-8 h-8 mx-auto text-zinc-600 mb-2 opacity-50" />
                    <p className="text-sm font-medium text-zinc-400">No inventory items matched your criteria</p>
                    <p className="text-xs text-zinc-500 mt-1">Try clearing search filters or ingest new screenshots.</p>
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const isCopied = copiedId === item.id;
                  const isRefreshing = refreshingSlug === item.slug;
                  const totalPlat = (item.quantity || 1) * (item.platPrice || 0);

                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-white/[0.02] transition-colors group"
                    >
                      {/* Name, Real Image & Origin Badge */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <ItemThumbnail name={item.name} category={item.category} size="lg" interactive />
                          <div className="min-w-0">
                            <div className="font-semibold text-white tracking-tight group-hover:text-plat transition-colors truncate">
                              {item.name}
                            </div>
                            <div className="text-[10px] text-zinc-500 flex items-center gap-1.5 mt-0.5 font-mono">
                              <span>{item.slug}</span>
                              {item.sourceScreenshot && (
                                <>
                                  <span>•</span>
                                  <span className="truncate max-w-[130px] text-zinc-400">
                                    {item.sourceScreenshot.split(/[\/\\]/).pop()}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Category */}
                      <td className="py-3 px-3">
                        <span className="text-[11px] px-2 py-0.5 rounded-md bg-white/[0.05] border border-white/[0.06] text-zinc-300 font-medium whitespace-nowrap">
                          {item.category}
                        </span>
                      </td>

                      {/* Quantity */}
                      <td className="py-3 px-3 text-center">
                        <span className={`inline-flex items-center justify-center min-w-[28px] px-1.5 py-0.5 rounded-md text-xs font-bold tabular-numbers ${
                          item.quantity > 5
                            ? 'bg-plat/15 text-plat border border-plat/25'
                            : item.quantity > 1
                            ? 'bg-white/[0.08] text-white'
                            : 'text-zinc-400'
                        }`}>
                          x{item.quantity}
                        </span>
                      </td>

                      {/* Live Market Price Each */}
                      <td className="py-3 px-3 text-right">
                        {item.isTradeable ? (
                          item.platPrice && item.platPrice > 0 ? (
                            <span className="font-semibold text-plat tabular-numbers text-sm inline-flex items-center justify-end gap-1">
                              <PlatinumIcon className="w-3.5 h-3.5" />
                              <span>{item.platPrice}p</span>
                            </span>
                          ) : (
                            <span className="text-[11px] text-zinc-500 italic">
                              Check...
                            </span>
                          )
                        ) : (
                          <span className="text-[10px] uppercase font-semibold text-zinc-500">
                            Untradeable
                          </span>
                        )}
                      </td>

                      {/* Total Plat Value */}
                      <td className="py-3 px-3 text-right">
                        {item.isTradeable && totalPlat > 0 ? (
                          <span className="font-bold text-white tabular-numbers text-sm inline-flex items-center justify-end gap-1">
                            <PlatinumIcon className="w-3.5 h-3.5" />
                            <span>~{totalPlat}p</span>
                          </span>
                        ) : (
                          <span className="text-zinc-500 tabular-numbers">—</span>
                        )}
                      </td>

                      {/* Ducats */}
                      <td className="py-3 px-3 text-right">
                        {item.ducatValue && item.ducatValue > 0 ? (
                          <span className="font-semibold text-ducat tabular-numbers inline-flex items-center justify-end gap-1">
                            <DucatIcon className="w-3.5 h-3.5" />
                            <span>{item.ducatValue}D</span>
                          </span>
                        ) : (
                          <span className="text-zinc-600">—</span>
                        )}
                      </td>

                      {/* Status Badges: Vaulted & Mastery */}
                      <td className="py-3 px-3 text-center">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          {item.isVaulted && (
                            <span className="text-[9px] uppercase font-bold px-1.5 py-px rounded bg-amber-500/10 text-amber-300 border border-amber-500/25">
                              Vaulted
                            </span>
                          )}
                          {item.isMastered ? (
                            <span className="text-[9px] uppercase font-bold px-1.5 py-px rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/25 flex items-center gap-0.5">
                              <CheckCircle2 className="w-2.5 h-2.5" />
                              <span>Mastered</span>
                            </span>
                          ) : (
                            <span className="text-[9px] uppercase font-bold px-1.5 py-px rounded bg-blue-500/10 text-blue-300 border border-blue-500/25 flex items-center gap-0.5" title="1 copy protected in Mastery Vault">
                              <Lock className="w-2.5 h-2.5" />
                              <span>Protect</span>
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Last Synced */}
                      <td className="py-3 px-3 text-center text-zinc-400 text-[11px] tabular-numbers whitespace-nowrap">
                        <span className="flex items-center justify-center gap-1">
                          <Clock className="w-3 h-3 text-zinc-500" />
                          <span>{formatTimeAgo(item.updatedAt)}</span>
                        </span>
                      </td>

                      {/* Action Buttons */}
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {/* Live Re-query Warframe.market for this item */}
                          {item.isTradeable && (
                            <button
                              onClick={() => handleRefreshSingle(item.slug)}
                              disabled={isRefreshing}
                              className="p-1.5 rounded-lg text-zinc-400 hover:text-plat hover:bg-white/[0.06] transition-colors disabled:opacity-40"
                              title="Re-fetch live price from Warframe.market"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-plat' : ''}`} />
                            </button>
                          )}

                          {/* Copy WTS text */}
                          <button
                            onClick={() => handleCopyWts(item)}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
                            title="Copy WTS message to clipboard"
                          >
                            {isCopied ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>

                          {/* Delete Item */}
                          <button
                            onClick={() => deleteItem(item.id)}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                            title="Remove from inventory"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer Summary Bar */}
        <div className="py-3 px-4 border-t border-white/[0.06] bg-white/[0.01] flex flex-col sm:flex-row items-center justify-between text-xs text-zinc-400 gap-2">
          <span>
            Showing <strong className="text-white">{filteredItems.length}</strong> of <strong className="text-white">{inventory.length}</strong> synced items
          </span>
          <span className="text-[11px] text-zinc-500">
            Click the refresh icon on any row to re-check active orders on Warframe.market
          </span>
        </div>
      </div>
    </div>
  );
};

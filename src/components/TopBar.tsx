import React, { useEffect } from 'react';
import { RefreshCw, Search, ArrowUpFromLine, ArrowDownToLine, DatabaseZap } from 'lucide-react';
import { useStore } from '../store/useStore';
import { PlatinumIcon, DucatIcon } from './WarframeIcons';
import { NAV } from './nav';

/** Width Windows' minimise/maximise/close take over the top-right (3 × 46px). */
const WINDOW_CONTROLS_WIDTH = 138;

/**
 * The window's title bar: the native one is hidden (electron/main.ts), so this bar moves the window
 * from its empty space and leaves room on the right for the system buttons drawn over it.
 */
export const TopBar: React.FC<{ scrolled?: boolean }> = ({ scrolled = false }) => {
  const {
    activeTab,
    completeSets,
    looseSales,
    baroKiosk,
    cronStatus,
    isLoading,
    isIngesting,
    toggleSidecarDrawer,
    syncAllLivePrices,
    setPaletteOpen,
    aleca,
    alecaStatus,
    isAlecaLoading,
    fetchAleca,
    refreshAleca
  } = useStore();

  // Load the AlecaFrame vault and its watcher status once, so the sync button knows where it stands.
  useEffect(() => {
    if (!useStore.getState().aleca) void fetchAleca();
  }, []);
  const vaultSyncedAt = aleca?.vault.readAt ?? alecaStatus?.lastSyncAt;
  const vaultOk = Boolean(alecaStatus?.watching);
  const vaultTitle = [
    'Sync vault: re-read your inventory from AlecaFrame now',
    vaultSyncedAt ? `Last synced ${new Date(vaultSyncedAt).toLocaleTimeString()}` : 'Not synced yet',
    vaultOk
      ? `Syncs by itself whenever the game syncs, and checks every ${Math.round((alecaStatus?.pollEveryMs ?? 60_000) / 1000)}s`
      : alecaStatus?.waitingForAleca
        ? 'Waiting for AlecaFrame to write its first snapshot'
        : alecaStatus?.problem ?? alecaStatus?.error ?? ''
  ].filter(Boolean).join('\n');

  const platTotal =
    completeSets.reduce((sum, s) => sum + (s.completeSetMarketPrice || 0), 0) +
    looseSales.reduce((sum, l) => sum + (l.totalPlat || 0), 0);
  const current = NAV.find(n => n.id === activeTab);
  const online = cronStatus.statusBadge === 'ONLINE' || cronStatus.statusBadge === 'POLLING';
  const minutes = Math.floor(cronStatus.nextPollCountdownSeconds / 60);
  const seconds = String(cronStatus.nextPollCountdownSeconds % 60).padStart(2, '0');

  return (
    <header
      className={`app-drag h-14 shrink-0 flex items-center gap-4 pl-6 transition-shadow duration-300 ${scrolled ? 'shadow-[0_10px_30px_-18px_rgba(0,0,0,0.9)]' : ''}`}
      style={{ paddingRight: window.electronAPI ? WINDOW_CONTROLS_WIDTH + 12 : 24 }}
    >
      <div className="min-w-0">
        <h1 className="font-display text-lg font-semibold text-white tracking-wide leading-none">{current?.label}</h1>
        <p className="text-[11.5px] text-zinc-500 mt-1 truncate">{current?.hint}</p>
      </div>

      {/* Command palette trigger */}
      <button
        onClick={() => setPaletteOpen(true)}
        className="ml-6 hidden md:flex items-center gap-2 w-72 min-w-0 shrink px-3 py-2 whitespace-nowrap rounded-xl border border-white/[0.07] bg-black/30 text-zinc-500 text-xs hover:border-white/[0.14] hover:text-zinc-300 transition-colors"
      >
        <Search className="w-3.5 h-3.5" />
        <span className="truncate">Search items, pages, actions…</span>
        <span className="ml-auto kbd">Ctrl K</span>
      </button>

      <div className="ml-auto flex items-center gap-2">
        {/* Wallet chips */}
        <div className="hidden xl:flex items-center gap-1 px-1 py-1 rounded-xl border border-white/[0.06] bg-black/25">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg" title="Complete sets plus spare parts at current prices">
            <PlatinumIcon className="w-4 h-4" />
            <span className="tabular-numbers text-[13px] font-semibold text-plat">{platTotal.toLocaleString()}</span>
            <span className="text-[10.5px] text-zinc-500">plat</span>
          </div>
          <div className="w-px h-5 bg-white/[0.07]" />
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg" title="Ducats from duplicates that are safe to melt">
            <DucatIcon className="w-4 h-4" />
            <span className="tabular-numbers text-[13px] font-semibold text-ducat">{baroKiosk.totalGuaranteedDucats.toLocaleString()}</span>
            <span className="text-[10.5px] text-zinc-500">ducats</span>
          </div>
        </div>

        <div className="flex items-center rounded-[0.625rem] border border-white/[0.08] bg-white/[0.03]">
          <button onClick={() => setPaletteOpen(true, 'sell')} className="icon-btn !w-9 !h-9" title="Sell — copy a WTS message (Ctrl+Shift+S)">
            <ArrowUpFromLine className="w-4 h-4" strokeWidth={1.75} />
          </button>
          <div className="w-px h-5 bg-white/[0.08]" />
          <button onClick={() => setPaletteOpen(true, 'buy')} className="icon-btn !w-9 !h-9" title="Buy — copy a WTB message (Ctrl+Shift+B)">
            <ArrowDownToLine className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>


        <button onClick={() => refreshAleca()} disabled={isAlecaLoading} className="btn-secondary !py-2 relative" title={vaultTitle}>
          <DatabaseZap className={`w-4 h-4 ${isAlecaLoading ? 'animate-pulse' : ''}`} />
          <span className="hidden lg:inline">Sync vault</span>
          {alecaStatus && (
            <span className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-[#0b0d12] ${vaultOk ? 'bg-emerald-400' : 'bg-amber-400'}`} />
          )}
        </button>

        <button
          onClick={() => syncAllLivePrices()}
          disabled={isLoading}
          className="btn-secondary !py-2"
          title="Refresh prices for every tradeable item from warframe.market"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          <span className="hidden lg:inline">Sync prices</span>
        </button>

        <button
          onClick={toggleSidecarDrawer}
          className="flex items-center gap-2 pl-2.5 pr-3 py-2 rounded-[0.625rem] border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] text-xs transition-colors"
          title="Market sync status"
        >
          <span className="relative flex h-2 w-2">
            {online && <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-60 bg-emerald-400" />}
            <span className={`relative inline-flex rounded-full h-2 w-2 ${online ? 'bg-emerald-400' : 'bg-amber-400'}`} />
          </span>
          <span className="tabular-numbers text-zinc-300">
            {cronStatus.statusBadge === 'POLLING' ? 'Syncing' : cronStatus.statusBadge === 'PAUSED' ? 'Paused' : `${minutes}:${seconds}`}
          </span>
        </button>
      </div>
    </header>
  );
};

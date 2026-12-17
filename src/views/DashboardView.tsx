import React, { useState } from 'react';
import { useStore } from '../store/useStore';
import {
  PackageCheck,
  ArrowRight,
  ShieldAlert,
  Sparkles,
  Copy,
  Check,
  Clipboard,
  FolderOpen,
  History,
  Folder,
  Radio,
  Bell,
  ImagePlus,
  TrendingUp,
  ScanLine,
  ArrowUpFromLine,
  ArrowDownToLine,
  Search,
  Compass
} from 'lucide-react';
import { ItemThumbnail, PlatinumIcon, DucatIcon } from '../components/WarframeIcons';

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff)) return '';
  const m = Math.round(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

const shortPath = (p: string) => {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts.length > 3 ? `…\\${parts.slice(-3).join('\\')}` : p;
};

export const DashboardView: React.FC = () => {
  const {
    inventory,
    completeSets,
    looseSales,
    baroKiosk,
    specialWeapons,
    relicSynergies,
    alerts,
    systemStatus,
    isIngesting,
    hasLoaded,
    setActiveTab,
    ingestClipboard,
    ingestBrowse,
    ingestRecent,
    setPaletteOpen,
    openItem
  } = useStore();

  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  const setsPlat = completeSets.reduce((sum, s) => sum + (s.completeSetMarketPrice || 0), 0);
  const loosePlat = looseSales.reduce((sum, l) => sum + (l.totalPlat || 0), 0);
  const unranked = specialWeapons.filter(w => w.rank === 0);
  const watched = systemStatus?.watchedFolders ?? [];

  const copy = (slug: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedSlug(slug);
    setTimeout(() => setCopiedSlug(null), 1600);
  };

  const kpis = [
    {
      label: 'Sellable platinum',
      value: (setsPlat + loosePlat).toLocaleString(),
      unit: 'plat',
      icon: <PlatinumIcon className="w-5 h-5 opacity-80" />,
      glow: 'rgba(92,200,245,0.12)',
      sub: `${setsPlat.toLocaleString()}p in sets · ${loosePlat.toLocaleString()}p in spare parts`,
      tab: 'platinum-sales' as const
    },
    {
      label: 'Safe ducat melt',
      value: baroKiosk.totalGuaranteedDucats.toLocaleString(),
      unit: 'ducats',
      icon: <DucatIcon className="w-5 h-5 opacity-80" />,
      glow: 'rgba(232,176,75,0.12)',
      sub: `${baroKiosk.items.length} duplicate stack${baroKiosk.items.length === 1 ? '' : 's'}, mastery copies kept`,
      tab: 'baro-kiosk' as const
    },
    {
      label: 'Sets ready',
      value: String(completeSets.length),
      unit: completeSets.length === 1 ? 'set' : 'sets',
      icon: <PackageCheck className="w-5 h-5 text-zinc-400" strokeWidth={1.75} />,
      glow: 'rgba(255,255,255,0.05)',
      sub: completeSets.length
        ? completeSets.slice(0, 3).map(s => s.name.replace(' Prime', '')).join(', ') + (completeSets.length > 3 ? ` +${completeSets.length - 3}` : '')
        : 'No complete Prime sets yet',
      tab: 'platinum-sales' as const
    },
    {
      label: 'Relic matches',
      value: String(relicSynergies.length),
      unit: relicSynergies.length === 1 ? 'set' : 'sets',
      icon: <Sparkles className="w-5 h-5 text-zinc-400" strokeWidth={1.75} />,
      glow: 'rgba(255,255,255,0.05)',
      sub: 'Relics you own that drop missing parts',
      tab: 'mastery-vault' as const
    }
  ];

  const quick = [
    { label: 'Sell', keys: 'Ctrl ⇧ S', icon: ArrowUpFromLine, run: () => setPaletteOpen(true, 'sell') },
    { label: 'Buy', keys: 'Ctrl ⇧ B', icon: ArrowDownToLine, run: () => setPaletteOpen(true, 'buy') },
    { label: 'Search', keys: 'Ctrl K', icon: Search, run: () => setPaletteOpen(true) },
    { label: 'Explore', keys: 'Ctrl E', icon: Compass, run: () => setActiveTab('explore') },
    { label: 'Paste screenshot', keys: 'Ctrl V', icon: Clipboard, run: () => ingestClipboard() }
  ];

  return (
    <div className="space-y-6 stagger">
      {/* Do-not-equip warning: the one loud element on the page */}
      {unranked.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-2xl border border-rose-500/30 bg-gradient-to-r from-rose-500/[0.12] to-rose-500/[0.03]">
          <div className="flex items-center gap-3 flex-1">
            <ShieldAlert className="w-5 h-5 text-rose-300 shrink-0" />
            {unranked.map(w => <ItemThumbnail key={w.name} name={w.name} size="lg" interactive />)}
            <div>
              <p className="font-semibold text-sm text-white">Don't equip {unranked.map(w => w.name).join(', ')}</p>
              <p className="text-xs text-zinc-300 mt-0.5">Tradeable only at rank 0 — one mission binds it to your account.</p>
            </div>
          </div>
          <button onClick={() => setActiveTab('platinum-sales')} className="btn-secondary !border-rose-400/40 !text-rose-100 shrink-0">
            Sell instead
            {unranked.some(w => w.marketPrice > 0) && (
              <span className="tabular-numbers text-rose-200">~{Math.max(...unranked.map(w => w.marketPrice))}p</span>
            )}
          </button>
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map(k => (
          <button
            key={k.label}
            onClick={() => setActiveTab(k.tab)}
            className="group relative text-left p-5 rounded-2xl panel overflow-hidden hover:border-white/[0.14] transition-colors"
          >
            <div
              className="absolute -top-20 -right-20 w-48 h-48 rounded-full pointer-events-none opacity-70 group-hover:opacity-100 transition-opacity"
              style={{ background: `radial-gradient(circle, ${k.glow}, transparent 70%)` }}
            />
            <div className="relative flex items-center justify-between">
              <span className="eyebrow">{k.label}</span>
              {k.icon}
            </div>
            <div className="relative mt-4 flex items-baseline gap-2">
              {hasLoaded ? <span className="kpi-value text-white !text-[2.4rem]">{k.value}</span> : <span className="skeleton h-9 w-24" />}
              <span className="text-xs text-zinc-500">{k.unit}</span>
              <ArrowRight className="w-4 h-4 ml-auto text-zinc-600 group-hover:text-zinc-300 group-hover:translate-x-0.5 transition-all" />
            </div>
            <p className="relative text-[11.5px] text-zinc-500 mt-2 truncate">{k.sub}</p>
          </button>
        ))}
      </div>

      {/* Quick shortcuts */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        {quick.map(a => (
          <button key={a.label} onClick={a.run} className="glass-card flex items-center gap-3 px-3.5 py-3 text-left">
            <a.icon className="w-4 h-4 text-zinc-400 shrink-0" strokeWidth={1.75} />
            <span className="text-[12.5px] text-zinc-200 truncate">{a.label}</span>
            <span className="kbd ml-auto shrink-0 hidden lg:inline-flex">{a.keys}</span>
          </button>
        ))}
      </div>

      {/* Sets: big pictures first */}
      <section className="space-y-3">
        <div className="flex items-end justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">Ready to sell</h2>
            <p className="text-xs text-zinc-500">Complete sets — click a picture for details</p>
          </div>
          <button onClick={() => setActiveTab('platinum-sales')} className="btn-ghost">
            Sell desk <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {completeSets.length === 0 ? (
          <div className="panel p-8 text-center">
            <PackageCheck className="w-6 h-6 mx-auto text-zinc-600" strokeWidth={1.5} />
            <p className="text-sm text-zinc-300 mt-2">No complete sets yet</p>
            <p className="text-xs text-zinc-500 mt-1">Import your Foundry or Inventory screens and finished sets appear here.</p>
            <button onClick={() => useStore.getState().setSetupGuideOpen(true)} className="btn-secondary !text-xs mt-3 mx-auto">Open setup guide</button>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
            {completeSets.map(set => {
              const wts = `WTS [${set.name} Set] ${set.completeSetMarketPrice}p`;
              const copied = copiedSlug === set.slug;
              return (
                <div key={set.slug} className="glass-card p-3 flex flex-col">
                  <button onClick={() => openItem(set.name)} className="relative" title="Details">
                    <ItemThumbnail name={set.name} size="hero" className="!border-0 !bg-transparent" />
                    {set.isVaulted && <span className="chip absolute top-1 left-1">Vaulted</span>}
                  </button>
                  <div className="flex items-baseline gap-2 mt-2">
                    <span className="font-semibold text-[14px] text-white truncate">{set.name}</span>
                    <span className="ml-auto text-[15px] font-semibold text-plat tabular-numbers inline-flex items-center gap-1 shrink-0">
                      <PlatinumIcon className="w-3.5 h-3.5 opacity-80" />
                      {set.completeSetMarketPrice}
                    </span>
                  </div>
                  <button
                    onClick={() => copy(set.slug, wts)}
                    className={`btn-secondary !py-1.5 !text-xs mt-2.5 ${copied ? '!border-emerald-500/40 !text-emerald-300' : ''}`}
                    title={wts}
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy WTS'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* Baro fodder */}
        <section className="lg:col-span-3 panel p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-base font-semibold text-white">Baro fodder</h2>
              <p className="text-xs text-zinc-500">Best ducat-per-plat duplicates</p>
            </div>
            <span className="font-semibold text-ducat tabular-numbers inline-flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-zinc-500" />
              <DucatIcon className="w-4 h-4 opacity-80" />
              {baroKiosk.totalGuaranteedDucats.toLocaleString()}
            </span>
          </div>
          {baroKiosk.items.length === 0 ? (
            <p className="text-xs text-zinc-500 py-6 text-center">No spare duplicates to melt.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {baroKiosk.items.slice(0, 6).map(item => (
                <button key={item.slug} onClick={() => openItem(item.name)} className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/[0.04] text-left">
                  <ItemThumbnail name={item.name} size="lg" />
                  <span className="min-w-0">
                    <span className="block text-[12px] text-zinc-200 line-clamp-2 leading-snug">{item.name}</span>
                    <span className="block text-[11px] text-ducat tabular-numbers mt-0.5">+{item.totalDucats} <span className="text-zinc-500">· melt {item.meltQuantity}</span></span>
                  </span>
                </button>
              ))}
            </div>
          )}
          <button onClick={() => setActiveTab('baro-kiosk')} className="btn-ghost mt-2">
            Full checklist <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </section>

        {/* Activity */}
        <section className="lg:col-span-2 panel p-5 flex flex-col min-h-[240px]">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-zinc-500" strokeWidth={1.75} />
              Recent activity
            </h2>
            <span className="text-[11px] text-zinc-500">{inventory.length} items in vault</span>
          </div>
          {alerts.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-zinc-500 gap-2">
              <ImagePlus className="w-6 h-6" strokeWidth={1.5} />
              <p className="text-xs">Imports and price alerts will show up here.</p>
            </div>
          ) : (
            <ul className="space-y-1 overflow-y-auto max-h-64 -mx-2 pr-1">
              {alerts.slice(0, 6).map(a => (
                <li key={a.id} className="flex gap-3 px-2 py-2 rounded-lg hover:bg-white/[0.03]">
                  <span className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${a.type === 'PRICE_SURGE' ? 'bg-emerald-400' : 'bg-zinc-500'}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <p className="text-[12.5px] text-zinc-100 truncate">{a.title}</p>
                      <span className="ml-auto text-[10.5px] text-zinc-500 shrink-0 tabular-numbers">{timeAgo(a.timestamp)}</span>
                    </div>
                    <p className="text-[11.5px] text-zinc-500 truncate">{a.message}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Import */}
      <section className="panel p-5 flex flex-col md:flex-row md:items-center gap-4">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <ScanLine className="w-5 h-5 text-zinc-400 mt-0.5 shrink-0" strokeWidth={1.75} />
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-white">Import screenshots</h2>
            <p className="text-xs text-zinc-500 mt-0.5">Drop images anywhere or press <span className="kbd">Ctrl V</span>. Read on this PC — nothing is uploaded.</p>
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <Radio className={`w-3.5 h-3.5 ${watched.length ? 'text-emerald-400' : 'text-zinc-600'}`} />
              {watched.length === 0 && <span className="text-[11px] text-zinc-500">No screenshot folder found</span>}
              {watched.map(f => (
                <button key={f} onClick={() => window.electronAPI?.openPath(f)} title={`Open ${f}`} className="chip font-mono !font-normal hover:border-white/20 hover:text-white">
                  <Folder className="w-3 h-3 text-zinc-500" />
                  {shortPath(f)}
                </button>
              ))}
              <button onClick={() => setActiveTab('settings')} className="text-[11px] text-zinc-500 hover:text-white ml-1">Manage</button>
              <button onClick={() => setActiveTab('history')} className="text-[11px] text-zinc-500 hover:text-white ml-1">Sync history</button>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button onClick={() => ingestClipboard()} disabled={isIngesting} className="btn-gold">
            <Clipboard className="w-4 h-4" /> Paste
          </button>
          <button onClick={() => ingestBrowse()} disabled={isIngesting} className="btn-secondary">
            <FolderOpen className="w-4 h-4" /> Files…
          </button>
          <button onClick={() => ingestRecent(25)} disabled={isIngesting || watched.length === 0} className="btn-secondary" title="Parse the 25 newest images in your watched folders">
            <History className="w-4 h-4" /> Newest 25
          </button>
        </div>
      </section>
    </div>
  );
};

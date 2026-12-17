import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { useStore, TAB_IDS, describeMerges, type TabId } from './store/useStore';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { SidecarWidget } from './components/SidecarWidget';
import { SetupGuide } from './components/SetupGuide';
import { CommandPalette } from './components/CommandPalette';
import { Toaster } from './components/Toaster';
import { ViewBoundary } from './components/ViewBoundary';
import { NAV } from './components/nav';
import { DashboardView } from './views/DashboardView';
import { InventoryView } from './views/InventoryView';
import { PlatinumSalesView } from './views/PlatinumSalesView';
import { BaroKioskView } from './views/BaroKioskView';
import { MasteryVaultView } from './views/MasteryVaultView';
import { PlannerView } from './views/PlannerView';
import { RivenWorkshopView } from './views/RivenWorkshopView';
import { ArsenalBuildView } from './views/ArsenalBuildView';
import { SettingsView } from './views/SettingsView';
import { ExploreView } from './views/ExploreView';
import { TradesView } from './views/TradesView';
import { AdvisorView } from './views/AdvisorView';
import { ChatPanel } from './views/ChatView';
import { ItemDrawer } from './components/ItemDrawer';
import { SyncHistory } from './components/SyncHistory';
import { ScanHistory } from './components/ScanHistory';

const VIEWS: Record<TabId, React.FC> = {
  dashboard: DashboardView,
  advisor: AdvisorView,
  trades: TradesView,
  explore: ExploreView,
  inventory: InventoryView,
  history: () => <div className="space-y-5"><ScanHistory /><SyncHistory /></div>,
  'platinum-sales': PlatinumSalesView,
  'baro-kiosk': BaroKioskView,
  'mastery-vault': MasteryVaultView,
  planner: PlannerView,
  'riven-workshop': RivenWorkshopView,
  'arsenal-build': ArsenalBuildView,
  // The chat is a panel beside the page (ChatPanel), never a page of its own.
  chat: () => null,
  settings: SettingsView
};

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

export const App: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    chatPanel,
    fetchAllData,
    fetchSystemStatus,
    setCronStatus,
    setPaletteOpen,
    isPaletteOpen,

  } = useStore();
  const [isDragging, setIsDragging] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const dragDepth = useRef(0);
  const mainRef = useRef<HTMLElement>(null);

  // Bootstrapping + IPC subscriptions
  useEffect(() => {
    fetchAllData();
    fetchSystemStatus();
    useStore.getState().fetchBrowseIndex();
    const api = window.electronAPI;
    if (!api) return;

    const unsubNav = api.onNavigateTo(view => {
      if ((TAB_IDS as string[]).includes(view)) setActiveTab(view as TabId);
    });
    const unsubCron = api.onCronStatus(status => setCronStatus(status));
    const unsubParsed = api.onScreenshotParsed(result => {
      fetchAllData();
      const count = result?.items?.length ?? 0;
      useStore.getState().pushToast({
        kind: count ? 'success' : 'info',
        title: count ? `Auto-imported ${count} item${count === 1 ? '' : 's'}` : 'New screenshot had no tradeable items',
        detail: describeMerges([result]) ?? result?.sourceFile?.split(/[\\/]/).pop()
      });
    });

    // Hotkey scans: the answer with current market prices, once they arrive.
    const unsubPriced = api.onScanPriced?.(entry => {
      fetchAllData();
      const top = entry.items.filter(i => i.tradeable && i.plat > 0).sort((a, b) => b.plat - a.plat)[0];
      useStore.getState().pushToast({
        kind: 'success',
        title: entry.riven ? `${entry.riven.weapon} riven ~${entry.riven.avg}p` : `Worth ${entry.totalPlat}p ${entry.prices === 'live' ? '(live)' : '(cached, offline)'}`,
        detail: top ? `${top.name} ${top.plat}p${top.buy ? ` · buyers at ${top.buy}p` : ''}` : undefined
      }, 8000);
    }) ?? (() => undefined);

    const unsubWatch = api.onWatchReport(report => {
      useStore.getState().fetchWatchers();
      const first = report.hits[0];
      useStore.getState().pushToast({
        kind: 'success',
        title: `Price watch: ${report.hits.length} item${report.hits.length === 1 ? '' : 's'} in range`,
        detail: first ? `${first.name} ${first.side === 'SELL' ? 'sells' : 'buys'} at ${first.price}p (target ${first.target}p)` : undefined
      }, 8000);
    });

    // AlecaFrame rewrites its snapshot whenever the game syncs, so the advisor
    // refreshes itself while you play rather than waiting to be asked.
    const unsubAleca = api.onAlecaVaultUpdated?.(update => {
      useStore.getState().setAleca(update);
      // The inventory was just rebuilt from this snapshot: reload every page's data.
      fetchAllData();
      const gains = update.changes.filter(c => c.kind !== 'currency' && c.delta > 0);
      if (update.trigger === 'watch' && gains.length) {
        useStore.getState().pushToast({
          kind: 'success',
          title: `Vault updated · ${gains.length} item${gains.length === 1 ? '' : 's'} changed`,
          detail: gains.slice(0, 3).map(c => `+${c.delta} ${c.name}`).join(' · ')
        });
      }
    }) ?? (() => undefined);

    const unsubTrades = api.onTradesUpdated(added => {
      useStore.getState().fetchTrades();
      fetchAllData();
      const net = added.reduce((n, t) => n + t.plat, 0);
      useStore.getState().pushToast({ kind: 'success', title: `Recorded ${added.length} trade${added.length === 1 ? '' : 's'} from the game`, detail: `Net ${net >= 0 ? '+' : ''}${net}p` });
    });

    return () => {
      unsubAleca();
      unsubTrades();
      unsubWatch();
      unsubNav();
      unsubCron();
      unsubParsed();
      unsubPriced();
    };
  }, []);

  // Scroll to top on navigation
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [activeTab]);

  // Global shortcuts: Ctrl+K palette, Ctrl+Shift+S/B sell/buy, Ctrl+E explore, / search, Ctrl+1..9 / H / J / P pages
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && !e.shiftKey && key === 'k') {
        e.preventDefault();
        setPaletteOpen(!useStore.getState().isPaletteOpen);
        return;
      }
      if (mod && e.shiftKey && (key === 's' || key === 'b')) {
        e.preventDefault();
        setPaletteOpen(true, key === 's' ? 'sell' : 'buy');
        return;
      }
      if (mod && key === 'e') {
        e.preventDefault();
        setActiveTab('explore');
        return;
      }
      if (key === '/' && !mod && !isTyping(e.target) && !useStore.getState().isPaletteOpen) {
        e.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (mod && !e.shiftKey && /^[0-9,hjp]$/i.test(e.key)) {
        const entry = NAV.find(n => n.shortcut.toLowerCase() === e.key.toLowerCase());
        if (entry) {
          e.preventDefault();
          if (entry.id === 'chat') useStore.getState().toggleChat();
          else setActiveTab(entry.id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Ctrl+V anywhere (except while typing) imports a screenshot
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!window.electronAPI || isTyping(e.target) || useStore.getState().isPaletteOpen) return;
      const file = Array.from(e.clipboardData?.items || [])
        .find(i => i.type.startsWith('image/'))
        ?.getAsFile();
      e.preventDefault();
      // Riven Workshop reads the paste as a riven instead of importing inventory.
      if (useStore.getState().activeTab === 'riven-workshop') {
        window.dispatchEvent(new CustomEvent('riven:input', { detail: { file, text: file ? undefined : e.clipboardData?.getData('text') } }));
        return;
      }
      // Screenshots no longer import inventory: AlecaFrame is the only source.
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  // Drag & drop images anywhere in the window
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const onDragEnter = (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    dragDepth.current++;
    setIsDragging(true);
  };
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setIsDragging(false);
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setIsDragging(false);
    const images = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
    if (images.length && useStore.getState().activeTab === 'riven-workshop') {
      window.dispatchEvent(new CustomEvent('riven:input', { detail: { file: images[0] } }));
      return;
    }
    // Elsewhere a dropped screenshot does nothing: AlecaFrame is the only inventory source.
  };

  const View = VIEWS[activeTab];

  return (
    <div
      className="h-full flex isolate text-zinc-100 font-sans selection:bg-plat/30 selection:text-white"
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={e => hasFiles(e) && e.preventDefault()}
      onDrop={onDrop}
    >
      <div className="ambient" aria-hidden="true" />
      <Sidebar />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar scrolled={scrolled} />
        <div className="flex-1 min-h-0 flex">
        <main
          ref={mainRef}
          onScroll={e => setScrolled((e.target as HTMLElement).scrollTop > 4)}
          className={`flex-1 min-w-0 overflow-y-auto ${chatPanel === 'full' ? 'hidden' : ''}`}
        >
          <div key={activeTab} className="max-w-[1320px] mx-auto px-6 lg:px-8 pt-6 pb-20 animate-fade-up">
            <ViewBoundary>
              <View />
            </ViewBoundary>
          </div>
        </main>
        <ChatPanel />
        </div>
      </div>

      <SidecarWidget />
      <ItemDrawer />
      <CommandPalette />
      <SetupGuide />
      <Toaster />

      {isDragging && !isPaletteOpen && activeTab === 'riven-workshop' && (
        <div className="fixed inset-0 z-[80] pointer-events-none flex items-center justify-center bg-[#06070a]/70 backdrop-blur-sm animate-fade-in">
          <div className="flex flex-col items-center gap-3 px-12 py-10 rounded-3xl border-2 border-dashed border-orokin/50 bg-orokin/[0.05]">
            <ImagePlus className="w-10 h-10 text-orokin" />
            <p className="font-display text-xl tracking-wide text-white">{activeTab === 'riven-workshop' ? 'Drop a riven screenshot to grade it' : 'Drop screenshots to import'}</p>
            <p className="text-xs text-zinc-400">Parsed on this PC with the bundled OCR model</p>
          </div>
        </div>
      )}
    </div>
  );
};

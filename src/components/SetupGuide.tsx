import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  DatabaseZap,
  Download,
  FileText,
  Keyboard,
  RefreshCw,
  Shield,
  Trophy,
  X,
  type LucideIcon
} from 'lucide-react';
import type { SetupStatus } from '@shared/types';
import { useStore } from '../store/useStore';

type StepAction = { label: string; icon: LucideIcon; run: () => Promise<void> | void };

interface Step {
  id: string;
  title: string;
  /** In-game menu path or what to do. */
  how: string;
  why: string;
  icon: LucideIcon;
  done: (s: SetupStatus) => boolean;
  /** Count shown once something has been found. */
  count?: (s: SetupStatus) => number;
  actions: StepAction[];
}

export const SetupGuide: React.FC = () => {
  const { isSetupGuideOpen, setSetupGuideOpen, settings, pushToast, setActiveTab, fetchAllData, fetchAleca, refreshAleca, alecaStatus, inventory } = useStore();
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [showOptional, setShowOptional] = useState(false);
  const api = window.electronAPI;
  const skipped = settings.onboardingSkipped ?? [];

  const refresh = useCallback(async () => {
    if (api?.getSetupStatus) setStatus(await api.getSetupStatus());
    fetchAleca();
  }, [api]);

  const save = async (partial: Parameters<NonNullable<typeof api>['saveSettings']>[0]) => {
    if (!api) return;
    useStore.setState({ settings: await api.saveSettings(partial) });
  };

  // First run: open by itself once settings have loaded.
  useEffect(() => {
    if (!settings.onboardingCompleted) setSetupGuideOpen(true);
  }, [settings.onboardingCompleted]);

  // Tick steps live while the guide is open: after a vault sync, trades, or every few seconds.
  useEffect(() => {
    if (!isSetupGuideOpen) return;
    refresh();
    const offVault = api?.onAlecaVaultUpdated?.(() => refresh());
    const offTrades = api?.onTradesUpdated?.(() => refresh());
    const timer = window.setInterval(refresh, 4000);
    return () => { offVault?.(); offTrades?.(); window.clearInterval(timer); };
  }, [isSetupGuideOpen, refresh]);

  if (!isSetupGuideOpen) return null;

  const fromAleca = inventory.length;
  const trading: Step[] = [
    {
      id: 'aleca', title: 'Install AlecaFrame', icon: Download,
      how: 'Install AlecaFrame, sign in, and run it alongside Warframe once. It saves a snapshot of your account on this PC.',
      why: 'That snapshot is where your whole inventory comes from: parts, relics, mods, arcanes and what you have mastered.',
      done: () => Boolean(alecaStatus?.hasSnapshot),
      actions: [
        { label: 'Get AlecaFrame', icon: Download, run: () => { window.open('https://alecaframe.com/', '_blank'); } },
        { label: 'Check again', icon: RefreshCw, run: () => refresh() }
      ]
    },
    {
      id: 'vault', title: 'Sync your vault', icon: DatabaseZap,
      how: 'Reads the AlecaFrame snapshot. After this it syncs by itself every time the game does.',
      why: 'Fills Overview, Inventory, Platinum Sales and Baro Kiosk with your real items.',
      done: () => Boolean(alecaStatus?.lastSyncAt) && fromAleca > 0,
      count: () => fromAleca,
      actions: [{ label: 'Sync vault', icon: DatabaseZap, run: async () => { await refreshAleca(); await fetchAllData(); refresh(); } }]
    },
    {
      id: 'eelog', title: 'Find your trade log', icon: FileText,
      how: 'Launch Warframe once on this PC so EE.log exists in %LOCALAPPDATA%\\Warframe.',
      why: 'Completed trades are logged automatically, with plat and partner.',
      done: s => s.eeLogFound,
      actions: [{ label: 'Scan log', icon: RefreshCw, run: async () => {
        const r = await api?.importEeLog();
        pushToast(r?.logPath ? { kind: 'success', title: `${r.added} new trades`, detail: r.logPath } : { kind: 'error', title: 'EE.log not found' });
        refresh();
      } }]
    },
    {
      id: 'prices', title: 'Turn on price sync', icon: RefreshCw,
      how: `Checks warframe.market every ${settings.pollIntervalMinutes} min. This is the only network call.`,
      why: 'Live prices for everything you own.',
      done: s => s.priceSyncRunning,
      actions: [{ label: 'Start', icon: RefreshCw, run: async () => { await api?.toggleCron(true); refresh(); } }]
    },
    {
      id: 'mastery', title: 'Set your Mastery Rank', icon: Trophy,
      how: 'Profile → Mastery Rank in game, then enter it in Settings.',
      why: 'Arsenal Builds skips mods and weapons you cannot equip yet. Which items you have mastered comes from AlecaFrame.',
      done: s => s.masteryRankSet,
      actions: [{ label: 'Open Settings', icon: Trophy, run: () => { setActiveTab('settings'); setSetupGuideOpen(false); } }]
    }
  ];

  const optional: Step[] = [
    {
      id: 'riven', title: 'Grade a Riven', icon: Shield,
      how: 'Screenshot a Riven with its stats showing, then paste or drop it on Riven Workshop.',
      why: 'AlecaFrame cannot grade rolls, so rivens are the one thing read from screenshots.',
      done: s => s.rivens > 0, count: s => s.rivens,
      actions: [{ label: 'Open Riven Workshop', icon: Shield, run: () => { setActiveTab('riven-workshop'); setSetupGuideOpen(false); } }]
    },
    {
      id: 'hotkey', title: 'Price-check hotkey', icon: Keyboard,
      how: `Press ${settings.captureHotkey || 'Ctrl+Shift+F12'} in game to read the screen (a relic reward choice, say) and show current prices.`,
      why: 'Quick prices without alt-tabbing. It never changes your inventory.',
      done: s => s.captureEnabled,
      actions: [{ label: 'Turn on', icon: Keyboard, run: async () => { await save({ captureEnabled: true }); refresh(); } }]
    }
  ];

  const isDone = (st: Step) => (status ? st.done(status) : false);
  const isSkipped = (st: Step) => skipped.includes(st.id);
  const settled = trading.filter(st => isDone(st) || isSkipped(st)).length;
  const pct = Math.round((settled / trading.length) * 100);
  const nextId = trading.find(st => !isDone(st) && !isSkipped(st))?.id;

  const toggleSkip = (id: string) =>
    save({ onboardingSkipped: skipped.includes(id) ? skipped.filter(x => x !== id) : [...skipped, id] });

  const close = async (finished: boolean) => {
    setSetupGuideOpen(false);
    if (!settings.onboardingCompleted || finished) await save({ onboardingCompleted: true });
    if (finished) fetchAllData();
  };

  const renderStep = (st: Step) => {
    const done = isDone(st);
    const skip = isSkipped(st);
    const Icon = st.icon;
    const n = status && st.count ? st.count(status) : 0;
    return (
      <li key={st.id} className={`rounded-2xl border p-4 flex gap-4 transition-colors ${st.id === nextId ? 'border-plat/40 bg-plat/[0.05]' : 'border-white/[0.06] bg-white/[0.02]'} ${done || skip ? 'opacity-60' : ''}`}>
        <div className={`w-16 h-16 rounded-xl flex items-center justify-center shrink-0 border ${done ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-black/30 border-white/[0.06]'}`}>
          {done ? <Check className="w-7 h-7 text-emerald-400" /> : <Icon className="w-7 h-7 text-zinc-300" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <h4 className="text-[14px] font-semibold text-white flex-1">{st.title}</h4>
            {n > 0 && <span className="chip !text-emerald-300 !border-emerald-500/30">{n} items</span>}
            {!done && (
              <button onClick={() => toggleSkip(st.id)} className="text-[11px] text-zinc-500 hover:text-zinc-300">
                {skip ? 'Undo skip' : 'Skip'}
              </button>
            )}
          </div>
          <p className="text-xs text-zinc-300 mt-1">{st.how}</p>
          <p className="text-[11px] text-zinc-500 mt-0.5">{st.why}</p>
          {!done && !skip && (
            <div className="flex flex-wrap gap-2 mt-3">
              {st.actions.map((a, i) => (
                <button key={a.label} onClick={() => a.run()} className={i === 0 ? 'btn-primary !py-1.5 !text-xs' : 'btn-secondary !py-1.5 !text-xs'}>
                  <a.icon className="w-3.5 h-3.5" /> {a.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="fixed inset-x-0 bottom-0 top-14 z-[70] flex justify-end bg-[#06070a]/60 backdrop-blur-sm animate-fade-in" onClick={() => close(false)}>
      <aside className="panel w-full max-w-[560px] h-full overflow-y-auto rounded-none p-6 space-y-5" onClick={e => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <h2 className="text-lg font-semibold text-white">Setup guide</h2>
            <p className="text-xs text-zinc-400 mt-0.5">Your inventory comes from AlecaFrame. A few steps and everything fills in by itself; they tick off as they happen.</p>
          </div>
          <button onClick={() => close(false)} aria-label="Close setup guide" className="btn-ghost !p-2"><X className="w-4 h-4" /></button>
        </div>

        <div>
          <div className="flex justify-between text-[11px] text-zinc-400 mb-1.5">
            <span>Trading setup</span><span>{settled}/{trading.length}</span>
          </div>
          <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
            <div className="h-full bg-plat transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>

        <ol className="space-y-2.5">{trading.map(renderStep)}</ol>

        <div>
          <button onClick={() => setShowOptional(v => !v)} className="w-full flex items-center gap-2 text-sm text-zinc-300 hover:text-white">
            <ChevronDown className={`w-4 h-4 transition-transform ${showOptional ? '' : '-rotate-90'}`} />
            Extras <span className="text-[11px] text-zinc-500">optional</span>
          </button>
          {showOptional && <ol className="space-y-2.5 mt-3">{optional.map(renderStep)}</ol>}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button onClick={() => close(false)} className="btn-ghost">Later</button>
          <button onClick={() => close(true)} className="btn-primary">{pct === 100 ? 'Done' : 'Finish anyway'}</button>
        </div>
      </aside>
    </div>
  );
};

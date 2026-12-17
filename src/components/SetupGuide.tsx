import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  Clipboard,
  Camera,
  FileText,
  FolderOpen,
  FolderSearch,
  Gem,
  Hammer,
  Keyboard,
  Layers,
  RefreshCw,
  Shield,
  Sparkles,
  Swords,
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
  /** Count shown once something has been imported. */
  count?: (s: SetupStatus) => number;
  actions: StepAction[];
}

export const SetupGuide: React.FC = () => {
  const { isSetupGuideOpen, setSetupGuideOpen, settings, ingestClipboard, ingestBrowse, pushToast, setActiveTab, fetchAllData } = useStore();
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [showOptional, setShowOptional] = useState(false);
  const api = window.electronAPI;
  const skipped = settings.onboardingSkipped ?? [];

  const refresh = useCallback(async () => {
    if (api?.getSetupStatus) setStatus(await api.getSetupStatus());
  }, [api]);

  const save = async (partial: Parameters<NonNullable<typeof api>['saveSettings']>[0]) => {
    if (!api) return;
    useStore.setState({ settings: await api.saveSettings(partial) });
  };

  // First run: open by itself once settings have loaded.
  useEffect(() => {
    if (!settings.onboardingCompleted) setSetupGuideOpen(true);
  }, [settings.onboardingCompleted]);

  // Tick steps live while the guide is open: after imports, trades, or every few seconds.
  useEffect(() => {
    if (!isSetupGuideOpen) return;
    refresh();
    const offShot = api?.onScreenshotParsed?.(() => refresh());
    const offTrades = api?.onTradesUpdated?.(() => refresh());
    const timer = window.setInterval(refresh, 4000);
    return () => { offShot?.(); offTrades?.(); window.clearInterval(timer); };
  }, [isSetupGuideOpen, refresh]);

  if (!isSetupGuideOpen) return null;

  const capture = async () => {
    const r = await api?.captureNow();
    if (r?.success) pushToast({ kind: 'success', title: 'Screenshot read', detail: r.summary });
    else pushToast({ kind: 'error', title: 'Capture failed', detail: r?.message });
    refresh();
  };
  const screenshotActions: StepAction[] = [
    { label: 'Capture', icon: Camera, run: capture },
    { label: 'Paste', icon: Clipboard, run: async () => { await ingestClipboard(); refresh(); } },
    { label: 'Import', icon: FolderOpen, run: async () => { await ingestBrowse(); refresh(); } }
  ];

  const trading: Step[] = [
    {
      id: 'folder', title: 'Watch your screenshot folder', icon: FolderSearch,
      how: 'Point the app at where Warframe saves screenshots (F6 in game).',
      why: 'New screenshots are read the moment they are saved.',
      done: s => s.hasScreenshotFolder,
      actions: [
        { label: 'Detect', icon: FolderSearch, run: async () => {
          const found = (await api?.detectScreenshotFolders())?.filter(d => d.exists).map(d => d.path) ?? [];
          if (!found.length) { pushToast({ kind: 'info', title: 'No folder found', detail: 'Pick it by hand instead.' }); return; }
          await save({ screenshotFolders: [...new Set([...settings.screenshotFolders, ...found])] });
          refresh();
        } },
        { label: 'Pick folder', icon: FolderOpen, run: async () => {
          const picked = await api?.pickFolder();
          if (picked) { await save({ screenshotFolders: [...new Set([...settings.screenshotFolders, picked])] }); refresh(); }
        } }
      ]
    },
    {
      id: 'hotkey', title: 'Turn on the capture hotkey', icon: Keyboard,
      how: `Press ${settings.captureHotkey || 'Ctrl+Shift+F12'} in game to snap and read the Warframe window.`,
      why: 'One key per screen. No alt-tabbing.',
      done: s => s.captureEnabled,
      actions: [{ label: 'Turn on', icon: Keyboard, run: async () => { await save({ captureEnabled: true }); refresh(); } }]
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
      id: 'prime-parts', title: 'Screenshot of Inventory → Prime Parts', icon: Gem,
      how: 'Inventory → Resources → Prime Parts. One shot per page if you scroll.',
      why: 'Your sellable stock: set completion, plat and ducat values.',
      done: s => s.primeParts > 0, count: s => s.primeParts, actions: screenshotActions
    },
    {
      id: 'foundry', title: 'Screenshot of Foundry → Blueprints', icon: Hammer,
      how: 'Foundry → Blueprints and Components tabs.',
      why: 'Catches prime blueprints sitting in the Foundry instead of your inventory.',
      done: s => s.blueprints > 0, count: s => s.blueprints, actions: screenshotActions
    },
    {
      id: 'relics', title: 'Screenshot of Void Relics', icon: Layers,
      how: 'Arsenal → Void Relics, or Inventory → Relics.',
      why: 'Relic value and which ones to crack or sell.',
      done: s => s.relics > 0, count: s => s.relics, actions: screenshotActions
    },
    {
      id: 'mods', title: 'Screenshot of Inventory → Mods', icon: Sparkles,
      how: 'Inventory → Mods (or Arsenal → Mods). Include ranked and Prime mods and arcanes.',
      why: 'Prices your mods and arcanes, and feeds the build planner.',
      done: s => s.mods > 0, count: s => s.mods, actions: screenshotActions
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
      why: 'Stops the app suggesting you sell items you still need to master.',
      done: s => s.masteryRankSet,
      actions: [{ label: 'Open Settings', icon: Trophy, run: () => { setActiveTab('settings'); setSetupGuideOpen(false); } }]
    }
  ];

  const optional: Step[] = [
    {
      id: 'gear', title: 'Screenshot of Warframes and Weapons', icon: Swords,
      how: 'Inventory → Warframes, Primary, Secondary and Melee.',
      why: 'Builds and mastery tracking for gear you own.',
      done: s => s.gear > 0, count: s => s.gear, actions: screenshotActions
    },
    {
      id: 'riven', title: 'Screenshot of a Riven mod', icon: Shield,
      how: 'Open a Riven (Mods → Riven) so its stats show.',
      why: 'Grades rolls and estimates price in Riven Workshop.',
      done: s => s.rivens > 0, count: s => s.rivens, actions: screenshotActions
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
            {n > 0 && <span className="chip !text-emerald-300 !border-emerald-500/30">{n} found</span>}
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
            <p className="text-xs text-zinc-400 mt-0.5">A few minutes of setup for the best trading results. Steps tick off by themselves.</p>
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
            Personal builds <span className="text-[11px] text-zinc-500">optional</span>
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

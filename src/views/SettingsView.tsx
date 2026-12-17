import React, { useEffect, useState } from 'react';
import { useStore } from '../store/useStore';
import {
  Folder,
  FolderPlus,
  Plus,
  Trash2,
  Clock,
  Bell,
  Check,
  Save,
  HardDrive,
  Cpu,
  Database,
  RefreshCw,
  CheckCircle2,
  CircleDashed,
  WifiOff,
  ExternalLink,
  UserRound,
  ListChecks
} from 'lucide-react';
import type { DetectedScreenshotFolder } from '@shared/types';
import { CaptureSettings } from '../components/CaptureSettings';

const Section: React.FC<{ icon: React.ReactNode; title: string; description: string; aside?: React.ReactNode; children?: React.ReactNode }> = ({
  icon,
  title,
  description,
  aside,
  children
}) => (
  <section className="panel p-5 space-y-4">
    <div className="flex items-start gap-3">
      <span className="w-9 h-9 rounded-xl flex items-center justify-center bg-white/[0.04] border border-white/[0.06] shrink-0">{icon}</span>
      <div className="min-w-0 flex-1">
        <h3 className="text-[15px] font-semibold text-white">{title}</h3>
        <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">{description}</p>
      </div>
      {aside}
    </div>
    {children}
  </section>
);

const Toggle: React.FC<{ on: boolean; onChange: (v: boolean) => void; label: string }> = ({ on, onChange, label }) => (
  <button
    role="switch"
    aria-checked={on}
    aria-label={label}
    onClick={() => onChange(!on)}
    className={`relative w-11 h-6 rounded-full border transition-colors shrink-0 ${on ? 'bg-plat/80 border-plat' : 'bg-white/[0.06] border-white/[0.12]'}`}
  >
    <span className={`absolute top-0.5 left-0.5 w-[18px] h-[18px] rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
  </button>
);

/** Kept short and pickable rather than a number field: a value is a choice, not a measurement. */
const VAULT_SYNC_CHOICES = [
  { seconds: 0, label: 'Off' },
  { seconds: 15, label: '15 sec' },
  { seconds: 30, label: '30 sec' },
  { seconds: 60, label: '1 min' },
  { seconds: 300, label: '5 min' }
];

export const SettingsView: React.FC = () => {
  const { settings, systemStatus, alecaStatus, fetchAllData, fetchSystemStatus, pushToast, savePlayerMR } = useStore();
  const [folders, setFolders] = useState<string[]>(settings.screenshotFolders || []);
  const [newFolderInput, setNewFolderInput] = useState('');
  const [pollInterval, setPollInterval] = useState(settings.pollIntervalMinutes || 10);
  // 0 is a real value (sweep off), so ?? rather than ||.
  const [vaultSync, setVaultSync] = useState(settings.vaultSyncIntervalSeconds ?? 60);
  const [playerMR, setPlayerMR] = useState(settings.playerMasteryRank ?? 16);
  const [minimizeToTray, setMinimizeToTray] = useState(settings.minimizeToTray !== false);
  const [detected, setDetected] = useState<DetectedScreenshotFolder[]>(systemStatus?.detectedFolders ?? []);
  const [isDetecting, setIsDetecting] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  // False until a rank is actually stored (the slider shows the default 16 before that)
  const [mrStored, setMrStored] = useState(true);

  // Settings arrive asynchronously on first load
  useEffect(() => {
    setFolders(settings.screenshotFolders || []);
    setPollInterval(settings.pollIntervalMinutes || 10);
    setVaultSync(settings.vaultSyncIntervalSeconds ?? 60);
    setMinimizeToTray(settings.minimizeToTray !== false);
  }, [settings]);

  // Synced on its own: a refetch of the other settings (e.g. after a scan) must not undo a slider move.
  useEffect(() => {
    setPlayerMR(settings.playerMasteryRank ?? 16);
  }, [settings.playerMasteryRank]);

  useEffect(() => {
    window.electronAPI?.getSetupStatus?.().then(s => setMrStored(s.masteryRankSet)).catch(() => undefined);
  }, []);

  // The rank saves itself shortly after the slider stops moving.
  useEffect(() => {
    if (playerMR === settings.playerMasteryRank && mrStored) return;
    if (!mrStored && playerMR === (settings.playerMasteryRank ?? 16)) return;
    const t = setTimeout(async () => {
      await savePlayerMR(playerMR);
      setMrStored(true);
    }, 400);
    return () => clearTimeout(t);
  }, [playerMR]);

  const confirmMR = async () => {
    await savePlayerMR(playerMR);
    setMrStored(true);
    pushToast({ kind: 'success', title: `Mastery rank ${playerMR} saved` });
    fetchSystemStatus();
  };

  useEffect(() => {
    if (systemStatus) setDetected(systemStatus.detectedFolders);
  }, [systemStatus]);

  const dirty =
    JSON.stringify(folders) !== JSON.stringify(settings.screenshotFolders || []) ||
    pollInterval !== settings.pollIntervalMinutes ||
    vaultSync !== (settings.vaultSyncIntervalSeconds ?? 60) ||
    minimizeToTray !== (settings.minimizeToTray !== false);

  const addFolder = (folder: string) => {
    const f = folder.trim();
    if (f && !folders.some(x => x.toLowerCase() === f.toLowerCase())) setFolders([...folders, f]);
  };

  const pickFolder = async () => {
    const picked = await window.electronAPI?.pickFolder();
    if (picked) addFolder(picked);
  };

  const redetect = async () => {
    if (!window.electronAPI) return;
    setIsDetecting(true);
    try {
      setDetected(await window.electronAPI.detectScreenshotFolders());
    } finally {
      setIsDetecting(false);
    }
  };

  const handleSave = async () => {
    if (!window.electronAPI) return;
    await window.electronAPI.saveSettings({
      screenshotFolders: folders,
      pollIntervalMinutes: pollInterval,
      vaultSyncIntervalSeconds: vaultSync,
      minimizeToTray
    });
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2000);
    pushToast({ kind: 'success', title: 'Settings saved' });
    await Promise.all([fetchAllData(), fetchSystemStatus()]);
  };

  return (
    <div className="max-w-4xl space-y-5 stagger">
      <div className="flex items-center justify-between gap-4">
        <p className="text-xs text-zinc-400">Changes apply when you save. The folder watcher restarts immediately.</p>
        <button onClick={() => useStore.getState().setSetupGuideOpen(true)} className="btn-secondary ml-auto">
          <ListChecks className="w-4 h-4" /> Setup guide
        </button>
        <button onClick={handleSave} disabled={!dirty && !isSaved} className="btn-primary">
          {isSaved ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
          {isSaved ? 'Saved' : 'Save changes'}
        </button>
      </div>

      {/* Screenshot folders */}
      <Section
        icon={<HardDrive className="w-4 h-4 text-plat" />}
        title="Screenshot folders"
        description="New images saved here are parsed automatically. If none are set, the folders Windows reports below are used."
      >
        <div className="space-y-1.5">
          {folders.length === 0 && (
            <p className="text-xs text-zinc-500 px-1">Using detected folders.</p>
          )}
          {folders.map((f, idx) => (
            <div key={f} className="flex items-center gap-2 p-2.5 rounded-xl bg-black/25 border border-white/[0.05] text-xs">
              <Folder className="w-4 h-4 text-orokin shrink-0" />
              <span className="font-mono text-zinc-200 truncate selectable flex-1">{f}</span>
              <button onClick={() => window.electronAPI?.openPath(f)} className="icon-btn !w-7 !h-7" title="Open in Explorer">
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setFolders(folders.filter((_, i) => i !== idx))}
                className="icon-btn !w-7 !h-7 hover:!text-rose-300 hover:!bg-rose-500/10"
                title="Stop watching"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            placeholder="Paste a folder path…"
            value={newFolderInput}
            onChange={e => setNewFolderInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                addFolder(newFolderInput);
                setNewFolderInput('');
              }
            }}
            className="input-modern flex-1 font-mono text-xs"
          />
          <button
            onClick={() => {
              addFolder(newFolderInput);
              setNewFolderInput('');
            }}
            disabled={!newFolderInput.trim()}
            className="btn-secondary"
          >
            <Plus className="w-4 h-4" /> Add
          </button>
          <button onClick={pickFolder} className="btn-secondary">
            <FolderPlus className="w-4 h-4" /> Browse…
          </button>
        </div>

        {/* System-detected locations */}
        <div className="pt-3 border-t border-white/[0.06]">
          <div className="flex items-center justify-between mb-2">
            <span className="eyebrow">Found on this PC</span>
            <button onClick={redetect} className="btn-ghost" disabled={isDetecting}>
              <RefreshCw className={`w-3.5 h-3.5 ${isDetecting ? 'animate-spin' : ''}`} /> Re-detect
            </button>
          </div>
          <div className="grid sm:grid-cols-2 gap-2">
            {detected.map(d => {
              const added = folders.some(f => f.toLowerCase() === d.path.toLowerCase());
              return (
                <div key={d.path} className={`p-3 rounded-xl border text-xs ${d.exists ? 'border-white/[0.07] bg-white/[0.02]' : 'border-dashed border-white/[0.06] opacity-60'}`}>
                  <div className="flex items-center gap-2">
                    {d.exists ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <CircleDashed className="w-3.5 h-3.5 text-zinc-500" />}
                    <span className="text-zinc-200 font-medium truncate">{d.source}</span>
                    {d.exists && (
                      <button
                        onClick={() => addFolder(d.path)}
                        disabled={added}
                        className="ml-auto text-[11px] text-plat hover:underline disabled:text-zinc-500 disabled:no-underline"
                      >
                        {added ? 'Added' : 'Add'}
                      </button>
                    )}
                  </div>
                  <p className="font-mono text-[10.5px] text-zinc-500 mt-1 truncate selectable" title={d.path}>{d.path}</p>
                </div>
              );
            })}
          </div>
        </div>
      </Section>

      {/* In-app screenshot hotkey */}
      <CaptureSettings />

      {/* Local system */}
      <Section
        icon={<WifiOff className="w-4 h-4 text-emerald-400" />}
        title="Local processing"
        description="Screenshots, OCR and item matching never leave this PC. Only the price sync below talks to warframe.market."
        aside={<span className="chip !text-emerald-300 !border-emerald-500/30 !bg-emerald-500/10">Offline OCR</span>}
      >
        <div className="grid sm:grid-cols-3 gap-2 text-xs">
          <div className="p-3 rounded-xl bg-black/25 border border-white/[0.05]">
            <div className="flex items-center gap-2 text-zinc-400"><Cpu className="w-3.5 h-3.5" /> OCR engine</div>
            <p className="text-zinc-100 mt-1.5">{systemStatus?.ocrEngine ?? '—'}</p>
            <p className={`mt-1 text-[11px] ${systemStatus?.ocrModelReady ? 'text-emerald-400' : 'text-rose-400'}`}>
              {systemStatus ? (systemStatus.ocrModelReady ? 'Language model bundled' : 'Language model missing') : '…'}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-black/25 border border-white/[0.05]">
            <div className="flex items-center gap-2 text-zinc-400"><Database className="w-3.5 h-3.5" /> Item catalog</div>
            <p className="text-zinc-100 mt-1.5 tabular-numbers">{systemStatus?.catalogItems.toLocaleString() ?? '—'} items</p>
            <p className="mt-1 text-[11px] text-zinc-500 tabular-numbers">{systemStatus?.primeSets ?? '—'} Prime sets</p>
          </div>
          <div className="p-3 rounded-xl bg-black/25 border border-white/[0.05] min-w-0">
            <div className="flex items-center gap-2 text-zinc-400"><HardDrive className="w-3.5 h-3.5" /> Vault data</div>
            <button
              onClick={() => systemStatus && window.electronAPI?.openPath(systemStatus.dataDir)}
              className="block w-full text-left font-mono text-[10.5px] text-zinc-300 mt-1.5 truncate hover:text-white"
              title={systemStatus?.dataDir}
            >
              {systemStatus?.dataDir ?? '—'}
            </button>
            <p className="mt-1 text-[11px] text-zinc-500">v{systemStatus?.appVersion ?? '—'}</p>
          </div>
        </div>
      </Section>

      {/* Market sync */}
      <Section
        icon={<Clock className="w-4 h-4 text-ducat" />}
        title="Price sync schedule"
        description="How often the background sync refreshes prices for up to 20 owned items from warframe.market."
      >
        <div className="segmented-control">
          {[5, 10, 15, 30, 60].map(m => (
            <button key={m} onClick={() => setPollInterval(m)} className={`segmented-item ${pollInterval === m ? 'segmented-item-active' : ''}`}>
              {m < 60 ? `${m} min` : '1 hour'}
            </button>
          ))}
        </div>
      </Section>

      {/* Vault sync */}
      <Section
        icon={<RefreshCw className="w-4 h-4 text-emerald-400" />}
        title="Vault sync"
        description="AlecaFrame's snapshot is watched for changes, so a sync normally happens the moment the game syncs. This is how often to check it anyway, in case a file change goes unnoticed. Nothing leaves your PC."
      >
        <div className="segmented-control">
          {VAULT_SYNC_CHOICES.map(c => (
            <button
              key={c.seconds}
              onClick={() => setVaultSync(c.seconds)}
              className={`segmented-item ${vaultSync === c.seconds ? 'segmented-item-active' : ''}`}
            >
              {c.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-zinc-500">
          {alecaStatus?.polling
            ? `Checking every ${Math.round((alecaStatus.pollEveryMs ?? 0) / 1000)}s · last synced ${
                alecaStatus.lastSyncAt ? new Date(alecaStatus.lastSyncAt).toLocaleTimeString() : 'not yet'
              }`
            : alecaStatus?.waitingForAleca
              ? 'Waiting for AlecaFrame to write its first snapshot — sync starts by itself once it does.'
              : 'Interval checks are off; only file changes trigger a sync.'}
        </p>
      </Section>

      {/* Player */}
      <Section
        icon={<UserRound className="w-4 h-4 text-orokin" />}
        title="Mastery rank"
        description="Used by Arsenal Builds to skip mods and weapons you can't equip yet. Saves as soon as you let go."
        aside={
          <div className="flex items-center gap-3">
            {!mrStored && (
              <button onClick={confirmMR} className="btn-secondary !py-1 !text-xs" title="Store this rank (it is still the default)">
                <Check className="w-3.5 h-3.5" /> Use MR {playerMR}
              </button>
            )}
            <span className="font-display text-2xl text-white tabular-numbers w-10 text-right">{playerMR}</span>
          </div>
        }
      >
        <input
          type="range"
          min={0}
          max={35}
          value={playerMR}
          onChange={e => setPlayerMR(Number(e.target.value))}
          className="w-full accent-[#d6b25e]"
          aria-label="Mastery rank"
        />
      </Section>

      {/* Desktop behaviour */}
      <Section
        icon={<Bell className="w-4 h-4 text-plat" />}
        title="Keep running in the tray"
        description="Closing the window hides it to the notification area so the folder watcher and price sync keep working."
        aside={<Toggle on={minimizeToTray} onChange={setMinimizeToTray} label="Minimize to tray" />}
      />
    </div>
  );
};

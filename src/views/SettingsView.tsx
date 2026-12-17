import React, { useEffect, useState } from 'react';
import { useStore } from '../store/useStore';
import {
  Clock,
  Bell,
  Check,
  Save,
  HardDrive,
  Cpu,
  Database,
  RefreshCw,
  WifiOff,
  UserRound,
  ListChecks,
  ArrowDownToLine,
  DatabaseZap
} from 'lucide-react';
import type { UpdateStatus } from '../store/useStore';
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
/** Auto-update state from the main process; the app updates itself, this just shows it. */
const UpdatePanel: React.FC = () => {
  const [status, setStatus] = useState<UpdateStatus>({ stage: 'idle' });

  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    api.getUpdateStatus().then(setStatus).catch(() => {});
    return api.onUpdateStatus(setStatus);
  }, []);

  const busy = status.stage === 'checking' || status.stage === 'downloading';
  const line = () => {
    switch (status.stage) {
      case 'checking': return 'Checking for updates…';
      case 'available': return `Version ${status.version} found — downloading in the background.`;
      case 'downloading': return `Downloading ${status.version ?? 'update'} — ${status.percent ?? 0}%`;
      case 'ready': return `Version ${status.version} is ready. It installs when you quit, or restart now.`;
      case 'none': return 'You are on the latest version.';
      case 'unsupported': return 'The portable build cannot update itself — download the installer to get updates.';
      case 'error': return `Could not check: ${status.error}`;
      default: return 'Updates are checked automatically a few times a day.';
    }
  };

  return (
    <Section
      icon={<ArrowDownToLine className="w-4 h-4 text-plat" />}
      title="Updates"
      description="New versions are downloaded in the background and installed when you quit."
      aside={
        status.stage === 'ready' ? (
          <button onClick={() => window.electronAPI?.installUpdate()} className="btn-primary !py-1 !text-xs">
            <RefreshCw className="w-3.5 h-3.5" /> Restart &amp; install
          </button>
        ) : (
          <button
            onClick={() => window.electronAPI?.checkForUpdate().then(setStatus).catch(() => {})}
            disabled={busy || status.stage === 'unsupported'}
            className="btn-secondary !py-1 !text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> Check now
          </button>
        )
      }
    >
      <p className="text-xs text-zinc-400">{line()}</p>
      {status.stage === 'downloading' && (
        <div className="h-1.5 rounded-full bg-black/40 overflow-hidden">
          <div className="h-full bg-[#d6b25e] transition-all" style={{ width: `${status.percent ?? 0}%` }} />
        </div>
      )}
    </Section>
  );
};

const VAULT_SYNC_CHOICES = [
  { seconds: 15, label: '15 sec' },
  { seconds: 30, label: '30 sec' },
  { seconds: 60, label: '1 min' },
  { seconds: 300, label: '5 min' }
];

export const SettingsView: React.FC = () => {
  const { settings, systemStatus, alecaStatus, fetchAllData, fetchSystemStatus, pushToast, savePlayerMR, refreshAleca } = useStore();
  const [pollInterval, setPollInterval] = useState(settings.pollIntervalMinutes || 10);
  const [vaultSync, setVaultSync] = useState(settings.vaultSyncIntervalSeconds || 60);
  const [playerMR, setPlayerMR] = useState(settings.playerMasteryRank ?? 16);
  const [minimizeToTray, setMinimizeToTray] = useState(settings.minimizeToTray !== false);
  const [isSaved, setIsSaved] = useState(false);
  // False until a rank is actually stored (the slider shows the default 16 before that)
  const [mrStored, setMrStored] = useState(true);

  // Settings arrive asynchronously on first load
  useEffect(() => {
    setPollInterval(settings.pollIntervalMinutes || 10);
    setVaultSync(settings.vaultSyncIntervalSeconds || 60);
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

  const dirty =
    pollInterval !== settings.pollIntervalMinutes ||
    vaultSync !== (settings.vaultSyncIntervalSeconds || 60) ||
    minimizeToTray !== (settings.minimizeToTray !== false);

  const handleSave = async () => {
    if (!window.electronAPI) return;
    await window.electronAPI.saveSettings({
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
        <p className="text-xs text-zinc-400">Changes apply when you save.</p>
        <button onClick={() => useStore.getState().setSetupGuideOpen(true)} className="btn-secondary ml-auto">
          <ListChecks className="w-4 h-4" /> Setup guide
        </button>
        <button onClick={handleSave} disabled={!dirty && !isSaved} className="btn-primary">
          {isSaved ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
          {isSaved ? 'Saved' : 'Save changes'}
        </button>
      </div>

      {/* Vault sync */}
      <Section
        icon={<RefreshCw className="w-4 h-4 text-emerald-400" />}
        title="Inventory from AlecaFrame"
        description="Your whole inventory is rebuilt from AlecaFrame's snapshot on this PC, the moment the game syncs. The check below is a backup in case a change goes unnoticed. Screenshots are never used for inventory."
        aside={<button onClick={() => refreshAleca()} className="btn-secondary !py-1.5 !text-xs"><DatabaseZap className="w-3.5 h-3.5" /> Sync vault</button>}
      >
        <p className="eyebrow mb-2">Backup check</p>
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
              : 'Starting the AlecaFrame watcher…'}
        </p>
        {alecaStatus?.root && (
          <button onClick={() => window.electronAPI?.openPath(alecaStatus.root)} className="mt-1 block font-mono text-[10.5px] text-zinc-500 hover:text-zinc-300 truncate max-w-full" title="Open the AlecaFrame folder">
            {alecaStatus.root}
          </button>
        )}
      </Section>

      {/* In-app screenshot hotkey */}
      <CaptureSettings />

      {/* Local system */}
      <Section
        icon={<WifiOff className="w-4 h-4 text-emerald-400" />}
        title="Local processing"
        description="The AlecaFrame snapshot, screen reading and item matching never leave this PC. Only the price sync talks to warframe.market."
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
        description="Closing the window hides it to the notification area so vault sync and price sync keep working."
        aside={<Toggle on={minimizeToTray} onChange={setMinimizeToTray} label="Minimize to tray" />}
      />

      {/* Updates */}
      <UpdatePanel />
    </div>
  );
};

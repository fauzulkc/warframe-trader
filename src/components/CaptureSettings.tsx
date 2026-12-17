import React, { useEffect, useState } from 'react';
import { Camera, ExternalLink, FolderOpen, Keyboard, Monitor, AppWindow, AlertTriangle } from 'lucide-react';
import { useStore } from '../store/useStore';
import type { AppSettings } from '@shared/types';

// F6 is Warframe's own screenshot key and Win+PrtSc belongs to Windows, so presets avoid both.
const PRESETS = ['Ctrl+Shift+F12', 'Alt+F9', 'Ctrl+Alt+S', 'F10'];

const KEY_NAMES: Record<string, string> = {
  ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Escape: 'Esc', PrintScreen: 'PrintScreen', '+': 'Plus'
};

/** KeyboardEvent → Electron accelerator ("Ctrl+Shift+F12"), or null for a lone modifier. */
function toAccelerator(e: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null;
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean) as string[];
  const key = KEY_NAMES[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  const isFunctionKey = /^F\d{1,2}$/.test(key);
  // A plain letter without a modifier would fire while typing in chat.
  if (!mods.length && !isFunctionKey && key !== 'PrintScreen') return null;
  return [...mods, key].join('+');
}

const KeyCaps: React.FC<{ combo: string }> = ({ combo }) => (
  <span className="inline-flex items-center gap-1">
    {combo.split('+').map(k => <span key={k} className="kbd !text-[12px] !px-2 !py-0.5">{k}</span>)}
  </span>
);

export const CaptureSettings: React.FC = () => {
  const { settings, fetchAllData, pushToast } = useStore();
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = async (patch: Partial<AppSettings>) => {
    if (!window.electronAPI) return;
    await window.electronAPI.saveSettings(patch);
    await fetchAllData();
    setError((await window.electronAPI.getCaptureStatus()).error);
  };

  useEffect(() => {
    window.electronAPI?.getCaptureStatus().then(s => setError(s.error));
  }, []);

  // Record the next key combination pressed.
  useEffect(() => {
    if (!recording) return;
    window.electronAPI?.pauseCaptureHotkey();
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecording(false);
        return;
      }
      const combo = toAccelerator(e);
      if (!combo) return;
      setRecording(false);
      apply({ captureHotkey: combo, captureEnabled: true });
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.electronAPI?.resumeCaptureHotkey().then(err => setError(err ?? null));
    };
  }, [recording]);

  const pickFolder = async () => {
    const folder = await window.electronAPI?.pickFolder();
    if (folder) apply({ captureFolder: folder });
  };

  const testShot = async () => {
    if (!window.electronAPI) return;
    setBusy(true);
    try {
      const res = await window.electronAPI.captureNow();
      if (res.success) pushToast({ kind: 'success', title: 'Screenshot taken and read', detail: res.summary });
      else pushToast({ kind: 'error', title: 'Screenshot failed', detail: res.message }, 6000);
      await fetchAllData();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel p-5 space-y-4">
      <div className="flex items-start gap-3">
        <span className="w-9 h-9 rounded-xl flex items-center justify-center bg-white/[0.04] border border-white/[0.06] shrink-0">
          <Keyboard className="w-4 h-4 text-zinc-400" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold text-white">Price-check hotkey</h3>
          <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
            Press it in game to read what is on screen, such as a relic reward choice, and see current prices. It never changes your inventory. Works while Warframe has focus.
          </p>
        </div>
        <button
          role="switch"
          aria-checked={settings.captureEnabled}
          aria-label="Price-check hotkey on"
          onClick={() => apply({ captureEnabled: !settings.captureEnabled })}
          className={`relative w-11 h-6 rounded-full border transition-colors shrink-0 ${settings.captureEnabled ? 'bg-plat/80 border-plat' : 'bg-white/[0.06] border-white/[0.12]'}`}
        >
          <span className={`absolute top-0.5 left-0.5 w-[18px] h-[18px] rounded-full bg-white shadow transition-transform ${settings.captureEnabled ? 'translate-x-5' : ''}`} />
        </button>
      </div>

      <div className={`space-y-4 ${settings.captureEnabled ? '' : 'opacity-50 pointer-events-none'}`}>
        {/* Key combination */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-[180px]">
            <div className="eyebrow mb-1.5">Key</div>
            {recording
              ? <span className="text-sm text-plat animate-pulse">Press a key combination… (Esc to cancel)</span>
              : <KeyCaps combo={settings.captureHotkey} />}
          </div>
          <button onClick={() => setRecording(r => !r)} className="btn-secondary">
            {recording ? 'Cancel' : 'Change…'}
          </button>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.filter(p => p !== settings.captureHotkey).map(p => (
              <button key={p} onClick={() => apply({ captureHotkey: p, captureEnabled: true })} className="chip !py-1 !px-2.5 hover:!text-white">
                {p}
              </button>
            ))}
          </div>
        </div>
        {error && (
          <p className="flex items-center gap-2 text-xs text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {error}
          </p>
        )}

        {/* What to capture */}
        <div>
          <div className="eyebrow mb-1.5">Capture</div>
          <div className="segmented-control">
            <button onClick={() => apply({ captureTarget: 'warframe' })} className={`segmented-item flex items-center gap-1.5 ${settings.captureTarget === 'warframe' ? 'segmented-item-active' : ''}`}>
              <AppWindow className="w-3.5 h-3.5" /> Warframe window
            </button>
            <button onClick={() => apply({ captureTarget: 'screen' })} className={`segmented-item flex items-center gap-1.5 ${settings.captureTarget === 'screen' ? 'segmented-item-active' : ''}`}>
              <Monitor className="w-3.5 h-3.5" /> Whole screen
            </button>
          </div>
        </div>

        {/* Where it saves */}
        <div>
          <div className="eyebrow mb-1.5">Save screenshots to</div>
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-black/25 border border-white/[0.05] text-xs">
            <FolderOpen className="w-4 h-4 text-zinc-500 shrink-0" />
            <span className="font-mono text-zinc-200 truncate selectable flex-1" title={settings.captureFolder}>{settings.captureFolder}</span>
            <button onClick={() => window.electronAPI?.openPath(settings.captureFolder)} className="icon-btn !w-7 !h-7" title="Open in Explorer">
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button onClick={pickFolder} className="btn-secondary !py-1 !text-xs">Change…</button>
          </div>
        </div>

        <button onClick={testShot} disabled={busy} className="btn-secondary">
          <Camera className="w-4 h-4" /> {busy ? 'Reading…' : 'Take a test screenshot'}
        </button>
      </div>
    </section>
  );
};

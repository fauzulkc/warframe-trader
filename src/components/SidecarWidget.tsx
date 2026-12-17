import React from 'react';
import { useStore } from '../store/useStore';
import {
  Activity,
  RefreshCw,
  X,
  Radio,
  CheckCircle2,
  AlertTriangle,
  Info,
  Clock,
  ShieldCheck,
  Zap
} from 'lucide-react';

const formatTimestamp = (raw?: string | number | null, includeSeconds = true): string => {
  if (!raw) return '';
  const d = new Date(raw);
  if (!isNaN(d.getTime())) {
    return d.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      ...(includeSeconds ? { second: '2-digit' } : {})
    });
  }
  if (typeof raw === 'string') {
    const todayAttempt = new Date(`${new Date().toDateString()} ${raw}`);
    if (!isNaN(todayAttempt.getTime())) {
      return todayAttempt.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        ...(includeSeconds ? { second: '2-digit' } : {})
      });
    }
    return raw;
  }
  return '';
};

export const SidecarWidget: React.FC = () => {
  const { cronStatus, isSidecarDrawerOpen, toggleSidecarDrawer, syncMarketNow } = useStore();

  if (!isSidecarDrawerOpen) return null;

  return (
    <div className="fixed top-[4.5rem] right-6 w-96 z-50 rounded-2xl bg-[#0d1017]/95 backdrop-blur-2xl border border-white/[0.1] shadow-elevated overflow-hidden animate-scale-in">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.08] bg-white/[0.02]">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
          </span>
          <span className="text-sm font-semibold text-white tracking-tight">Market Sync Daemon</span>
        </div>
        <button
          onClick={toggleSidecarDrawer}
          className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Metrics Grid */}
      <div className="p-4 grid grid-cols-2 gap-3 bg-black/20 border-b border-white/[0.06] text-xs">
        <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.05]">
          <span className="text-zinc-400 text-[11px] block">Status</span>
          <span className="font-semibold text-emerald-400 flex items-center gap-1.5 mt-0.5">
            <Zap className="w-3.5 h-3.5" />
            {cronStatus.statusBadge}
          </span>
        </div>

        <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.05]">
          <span className="text-zinc-400 text-[11px] block">Next Auto-Sync</span>
          <span className="font-semibold text-amber-400 tabular-numbers mt-0.5 block">
            {Math.floor(cronStatus.nextPollCountdownSeconds / 60)}m {cronStatus.nextPollCountdownSeconds % 60}s
          </span>
        </div>

        <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.05]">
          <span className="text-zinc-400 text-[11px] block">Requests In Flight</span>
          <span className="font-medium text-white tabular-numbers mt-0.5 block">
            {cronStatus.activeRequestsInFlight} active
          </span>
        </div>

        <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.05]">
          <span className="text-zinc-400 text-[11px] block">Last Poll</span>
          <span className="text-zinc-300 text-[11px] tabular-numbers mt-0.5 block">
            {cronStatus.lastPollTime ? formatTimestamp(cronStatus.lastPollTime, false) : 'Initialized'}
          </span>
        </div>
      </div>

      {/* Manual Sync Bar */}
      <div className="px-4 py-3 flex justify-between items-center bg-white/[0.01] border-b border-white/[0.06]">
        <div className="flex items-center gap-1.5 text-xs text-zinc-400">
          <ShieldCheck className="w-3.5 h-3.5 text-zinc-400" />
          <span>warframe.market, max ~2 requests/s</span>
        </div>
        <button
          onClick={syncMarketNow}
          className="btn-primary text-xs py-1.5 px-3 rounded-lg shadow-sm flex items-center gap-1.5"
        >
          <RefreshCw className="w-3 h-3" />
          <span>Sync Now</span>
        </button>
      </div>

      {/* Live Event Feed */}
      <div className="p-3">
        <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider block mb-2 px-1">
          Recent Audit Events
        </span>
        <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
          {cronStatus.recentLogs.length === 0 ? (
            <p className="text-xs text-zinc-400 py-3 text-center">No background sync alerts recorded yet.</p>
          ) : (
            cronStatus.recentLogs.map((log: any, idx: number) => (
              <div
                key={idx}
                className="text-xs flex items-start gap-2 p-2 rounded-lg bg-white/[0.03] border border-white/[0.04]"
              >
                {log.type === 'alert' && <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />}
                {log.type === 'warn' && <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />}
                {log.type === 'success' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />}
                {log.type === 'info' && <Info className="w-3.5 h-3.5 text-plat shrink-0 mt-0.5" />}
                <div className="flex-1 min-w-0">
                  <p className="text-zinc-200 truncate">{log.message}</p>
                  <span className="text-[10px] text-zinc-400 tabular-numbers">
                    {formatTimestamp(log.timestamp, true)}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

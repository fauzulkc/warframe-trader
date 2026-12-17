import React from 'react';
import { CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';
import { useStore } from '../store/useStore';

const ICONS = {
  success: <CheckCircle2 className="w-4 h-4 text-emerald-400" />,
  error: <XCircle className="w-4 h-4 text-rose-400" />,
  info: <Info className="w-4 h-4 text-plat" />,
  progress: <Loader2 className="w-4 h-4 text-orokin animate-spin" />
};

export const Toaster: React.FC = () => {
  const { toasts, dismissToast } = useStore();

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[70] flex flex-col items-center gap-2 pointer-events-none" aria-live="polite">
      {toasts.map(t => (
        <div
          key={t.id}
          className="pointer-events-auto min-w-[320px] max-w-[460px] flex items-start gap-3 px-4 py-3 rounded-xl border border-white/[0.1] bg-[#0f121a]/95 backdrop-blur-xl shadow-elevated animate-fade-up"
        >
          <span className="mt-0.5">{ICONS[t.kind]}</span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-white">{t.title}</p>
            {t.detail && <p className="text-[11.5px] text-zinc-400 mt-0.5 break-words">{t.detail}</p>}
          </div>
          {t.kind !== 'progress' && (
            <button onClick={() => dismissToast(t.id)} className="text-zinc-500 hover:text-white -mr-1" aria-label="Dismiss">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
};

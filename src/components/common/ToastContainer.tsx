import React from 'react';
import { useApp } from '../../context/AppContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useApp();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-5 right-5 z-[100] flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0">
      {toasts.map((t) => {
        const iconMap = {
          success: 'check_circle',
          info: 'info',
          warning: 'warning',
          error: 'error',
        }[t.tone];
        const toneClasses = {
          success: 'border-emerald-500/30 bg-surface-container-lowest text-on-surface',
          info: 'border-secondary/30 bg-surface-container-lowest text-on-surface',
          warning: 'border-amber-500/30 bg-surface-container-lowest text-on-surface',
          error: 'border-error/30 bg-error-container text-on-error-container',
        }[t.tone];
        const iconTone = {
          success: 'text-emerald-600',
          info: 'text-secondary',
          warning: 'text-amber-600',
          error: 'text-error',
        }[t.tone];

        return (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-xl border shadow-lg px-4 py-3 flex items-start gap-3 transition-all ${toneClasses}`}
          >
            <span className={`material-symbols-outlined text-[20px] mt-0.5 material-symbols-filled ${iconTone}`}>
              {iconMap}
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-semibold leading-snug">{t.title}</div>
              {t.description && (
                <div className="text-[12px] text-on-surface-variant mt-0.5 leading-snug">{t.description}</div>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="text-on-surface-variant hover:text-on-surface p-0.5 rounded"
              aria-label="Dismiss notification"
            >
              <span className="material-symbols-outlined text-[16px]">close</span>
            </button>
          </div>
        );
      })}
    </div>
  );
};

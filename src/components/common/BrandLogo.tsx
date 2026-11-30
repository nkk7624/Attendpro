import React from 'react';

interface BrandLogoProps {
  variant?: 'light' | 'dark';
  subtitle?: string;
  compact?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'light',
  subtitle,
  compact = false,
}) => {
  const isDarkBg = variant === 'dark';

  return (
    <div className="flex items-center gap-2.5 select-none">
      <div
        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 shadow-sm ${
          isDarkBg ? 'bg-secondary text-on-secondary' : 'bg-primary text-on-primary'
        }`}
      >
        <span className="material-symbols-outlined text-[18px] material-symbols-filled">schedule</span>
      </div>
      {!compact && (
        <div className="flex flex-col leading-tight">
          <div className="flex items-center gap-1.5">
            <span
              className={`font-display font-bold text-[17px] tracking-tight ${
                isDarkBg ? 'text-white' : 'text-on-surface'
              }`}
            >
              AttendPro
            </span>
            {subtitle && isDarkBg && (
              <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-secondary/25 text-secondary-fixed">
                {subtitle}
              </span>
            )}
          </div>
          {subtitle && !isDarkBg && (
            <span className="text-[10px] font-semibold uppercase tracking-wider text-on-surface-variant">
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

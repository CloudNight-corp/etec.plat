import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Institutional ETEC Shield Crest + etecSpace wordmark matching the redesign spec.
 */
export function EtecCrestSvg({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Shield outline */}
      <path
        d="M18 3L6 7.5V16.8C6 24.4 11.1 30.8 18 33C24.9 30.8 30 24.4 30 16.8V7.5L18 3Z"
        stroke="#D95B16"
        strokeWidth="1.8"
        strokeLinejoin="round"
        fill="#FFFBF7"
      />
      {/* Inner crest shield */}
      <path
        d="M18 6.4L9 9.8V16.7C9 22.6 12.9 27.6 18 29.4C23.1 27.6 27 22.6 27 16.7V9.8L18 6.4Z"
        stroke="#D95B16"
        strokeWidth="1.2"
        strokeLinejoin="round"
        fill="none"
      />
      {/* Academic open book / pillar geometric mark */}
      <path
        d="M12.5 14.5L18 12.2L23.5 14.5M12.5 14.5V20.5C14.3 19.7 16.2 19.7 18 20.8M12.5 14.5C14.3 14.2 16.2 14.6 18 15.8M23.5 14.5V20.5C21.7 19.7 19.8 19.7 18 20.8M23.5 14.5C21.7 14.2 19.8 14.6 18 15.8M18 15.8V20.8"
        stroke="#D95B16"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Subtle geometric wings */}
      <path
        d="M3.5 11.5H6M3.5 15.5H6M30 11.5H32.5M30 15.5H32.5"
        stroke="#D95B16"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function EtecSpaceLogo({
  variant = 'dark',
  subtitle,
  className,
}: {
  variant?: 'dark' | 'light';
  subtitle?: string;
  className?: string;
}) {
  const isDark = variant === 'dark';
  return (
    <div className={cn('flex items-center gap-2.5 min-w-0', className)}>
      {isDark ? (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white shadow-xs">
          <EtecCrestSvg className="h-6 w-6" />
        </div>
      ) : (
        <div className="flex h-9 w-9 shrink-0 items-center justify-center">
          <EtecCrestSvg className="h-9 w-9" />
        </div>
      )}
      <div className="min-w-0 leading-tight">
        <p className="font-display text-[15px] font-extrabold tracking-tight truncate">
          <span className={isDark ? 'text-white' : 'text-[#182840]'}>etec</span>
          <span className={isDark ? 'text-[#F07B3F]' : 'text-[#D95B16]'}>Space</span>
        </p>
        {subtitle && (
          <p
            className={cn(
              'text-[11px] truncate',
              isDark ? 'text-slate-300/80 font-normal' : 'text-slate-500 font-normal'
            )}
          >
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}

import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Official etecSpace emblem: 4-quadrant shield (gear, circuit leaf, crossed keys, open book)
 * encircled by an orange orbital ring.
 */
export function EtecCrestSvg({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Back arc of orbit */}
      <path
        d="M94 36C106 34 114 39 111 49C107 62 79 78 46 86C20 92 7 88 10 77C12 71 19 65 28 60"
        stroke="#EA580C"
        strokeWidth="4.2"
        strokeLinecap="round"
        fill="none"
      />
      {/* Shield Outer Frame */}
      <path
        d="M60 12C50 18 37 21 25 21V57C25 81 40 97 60 107C80 97 95 81 95 57V21C83 21 70 18 60 12Z"
        stroke="#EA580C"
        strokeWidth="4"
        strokeLinejoin="round"
        fill="none"
      />
      {/* Quadrant dividers */}
      <path d="M60 14V105" stroke="#EA580C" strokeWidth="2.8" />
      <path d="M26 57H94" stroke="#EA580C" strokeWidth="2.8" />

      {/* Top-Left Quadrant: Gear */}
      <g transform="translate(43 39)" stroke="#EA580C" strokeWidth="2.3" strokeLinejoin="round">
        <circle cx="0" cy="0" r="5" fill="none" />
        <path
          d="M-2.2 -10.5H2.2L3 -7.8C3.9 -7.5 4.7 -7.1 5.4 -6.5L8 -7.7L10.5 -5.2L9.3 -2.6C9.8 -1.8 10.1 -1 10.3 0L12.5 1V4L10 4.8C9.6 5.7 9.1 6.4 8.5 7L9.5 9.6L7 11.8L4.5 10.5C3.6 10.9 2.7 11.2 1.8 11.3L1 13.5H-2L-2.8 11.2C-3.7 11 -4.6 10.6 -5.4 10.1L-7.9 11.3L-10.2 8.8L-9 6.3C-9.5 5.5 -9.9 4.6 -10.1 3.7L-12.5 2.9V-0.1L-10.1 -0.9C-9.8 -1.9 -9.4 -2.7 -8.8 -3.5L-9.9 -6L-7.4 -8.4L-4.9 -7.2C-4.1 -7.7 -3.2 -8 -2.3 -8.2L-2.2 -10.5Z"
          transform="scale(0.86)"
          fill="none"
        />
      </g>

      {/* Top-Right Quadrant: Circuit / Digital Leaf */}
      <g stroke="#EA580C" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M68 48V35C68 30 73 27 81 27H85V38C85 45 80 49 72 49H68Z" fill="none" />
        <path d="M68 43H77" />
        <path d="M74 28V37" />
        <path d="M80 28V35" />
        <circle cx="74" cy="38.5" r="1.5" fill="#EA580C" stroke="none" />
        <circle cx="80" cy="36.5" r="1.5" fill="#EA580C" stroke="none" />
      </g>

      {/* Bottom-Left Quadrant: Crossed Keys */}
      <g stroke="#EA580C" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M35 66L52 83" />
        <path d="M52 66L35 83" />
        <circle cx="35" cy="83" r="3.2" fill="none" />
        <circle cx="52" cy="83" r="3.2" fill="none" />
        <path d="M35 66L39 66M35 66L35 70" />
        <path d="M52 66L48 66M52 66L52 70" />
      </g>

      {/* Bottom-Right Quadrant: Open Book */}
      <g stroke="#EA580C" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M67 68C70 67 74 68 76.5 70.5C79 68 83 67 86 68V83C83 82 79 83 76.5 85C74 83 70 82 67 83V68Z" fill="none" />
        <path d="M76.5 70.5V85" />
      </g>

      {/* Front swoosh of orbit passing over shield lower half */}
      <path
        d="M12 79C14 89 35 88 64 78C90 69 109 55 111 45"
        stroke="#EA580C"
        strokeWidth="4.4"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}

export function EtecSpaceLogo({
  variant = 'light',
  subtitle,
  size = 'md',
  className,
}: {
  variant?: 'dark' | 'light';
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const isDark = variant === 'dark';
  const crestClass =
    size === 'lg' ? 'h-16 w-16' : size === 'sm' ? 'h-8 w-8' : 'h-10 w-10';
  const titleClass =
    size === 'lg'
      ? 'text-[34px]'
      : size === 'sm'
      ? 'text-[16px]'
      : 'text-[19px]';

  return (
    <div className={cn('flex items-center gap-2.5 min-w-0', className)}>
      <EtecCrestSvg className={cn('shrink-0', crestClass)} />
      <div className="min-w-0 leading-tight">
        <p className={cn('font-display font-extrabold tracking-tight truncate', titleClass)}>
          <span className={isDark ? 'text-white' : 'text-[#182840]'}>etec</span>
          <span className="text-[#EA580C]">Space</span>
        </p>
        {subtitle && (
          <p
            className={cn(
              'truncate',
              size === 'lg' ? 'text-xs mt-0.5' : 'text-[10px]',
              isDark ? 'text-slate-300/85' : 'text-slate-500 uppercase tracking-[0.06em] font-medium'
            )}
          >
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}

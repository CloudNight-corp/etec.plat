'use client';

import * as React from 'react';

/**
 * Reusable Block Б-46 (part 1): ScoreRing
 * Displays a 0–100 numeric score inside a color-coded ring:
 * 90–100 green, 70–89 blue, 50–69 amber, 0–49 red, null gray with "—".
 */
export function ScoreRing({
  score,
  size = 52,
  strokeWidth = 5,
}: {
  score: number | null | undefined;
  size?: number;
  strokeWidth?: number;
}) {
  const hasScore = score !== null && score !== undefined && !Number.isNaN(score);
  const clamped = hasScore ? Math.max(0, Math.min(100, Math.round(score))) : 0;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = hasScore ? circumference * (1 - clamped / 100) : circumference;

  const strokeColor = !hasScore
    ? '#CBD5E1'
    : clamped >= 90
    ? '#16A34A'
    : clamped >= 70
    ? '#2563EB'
    : clamped >= 50
    ? '#D97706'
    : '#DC2626';

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      aria-label={hasScore ? `Балл ${clamped} из 100` : 'Нет оценки'}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#E2E8F0"
          strokeWidth={strokeWidth}
        />
        {hasScore && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
          />
        )}
      </svg>
      <span
        className={`absolute text-xs font-extrabold tabular-nums ${
          hasScore ? 'text-[#182840]' : 'text-slate-400'
        }`}
      >
        {hasScore ? clamped : '—'}
      </span>
    </div>
  );
}

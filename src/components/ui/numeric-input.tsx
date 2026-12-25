'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

export interface NumericInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange' | 'value'> {
  value: string | number;
  onValueChange: (val: string) => void;
  allowDecimal?: boolean;
  min?: number;
  max?: number;
  /** When true, highlights invalid out-of-range values in red with inline error text */
  showValidation?: boolean;
  rangeErrorMessage?: string;
}

/**
 * Safe numeric input replacing <input type="number"> everywhere on etecSpace:
 * - Uses type="text" + inputMode="numeric"|"decimal" (zero spin arrows, zero wheel/touchpad/arrow-key mutations).
 * - Accepts comma as decimal separator when allowDecimal is enabled.
 * - Never silently coerces or clamps invalid input — highlights red with clear error message.
 */
export const NumericInput = React.forwardRef<HTMLInputElement, NumericInputProps>(
  (
    {
      className,
      value,
      onValueChange,
      allowDecimal = false,
      min,
      max,
      showValidation = false,
      rangeErrorMessage,
      onKeyDown,
      ...rest
    },
    ref
  ) => {
    const strVal = value === null || value === undefined ? '' : String(value);

    const validationError = React.useMemo(() => {
      if (!showValidation || strVal.trim() === '') return null;
      const norm = strVal.trim().replace(',', '.');
      if (!/^-?\d+(?:\.\d+)?$/.test(norm)) {
        return rangeErrorMessage || (min !== undefined && max !== undefined ? `Значение от ${min} до ${max}` : 'Введите число');
      }
      const num = Number(norm);
      if (!allowDecimal && !Number.isInteger(num)) {
        return rangeErrorMessage || 'Введите целое число';
      }
      if (min !== undefined && num < min) {
        return rangeErrorMessage || (max !== undefined ? `Значение от ${min} до ${max}` : `Не меньше ${min}`);
      }
      if (max !== undefined && num > max) {
        return rangeErrorMessage || (min !== undefined ? `Значение от ${min} до ${max}` : `Не больше ${max}`);
      }
      return null;
    }, [showValidation, strVal, allowDecimal, min, max, rangeErrorMessage]);

    return (
      <div className="w-full">
        <input
          ref={ref}
          type="text"
          inputMode={allowDecimal ? 'decimal' : 'numeric'}
          autoComplete="off"
          value={strVal}
          onChange={(e) => onValueChange(e.target.value)}
          onKeyDown={(e) => {
            // ArrowUp/ArrowDown must NEVER increment/decrement values
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
            }
            onKeyDown?.(e);
          }}
          aria-invalid={validationError ? true : undefined}
          className={cn(
            'flex h-10 w-full rounded-lg border bg-white px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 tabular-nums',
            validationError
              ? 'border-red-500 bg-red-50/60 text-red-900 focus-visible:ring-red-400'
              : 'border-input focus-visible:ring-[#1B2A41]/25',
            className
          )}
          {...rest}
        />
        {validationError && (
          <p className="mt-1 text-[11px] font-semibold text-red-600">{validationError}</p>
        )}
      </div>
    );
  }
);
NumericInput.displayName = 'NumericInput';

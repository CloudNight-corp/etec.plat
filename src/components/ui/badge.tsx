import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold tracking-tight transition-colors',
  {
    variants: {
      variant: {
        default: 'border-[#F3DFC8] bg-[#FDF2EA] text-[#C25314]',
        navy: 'border-[#182840] bg-[#182840] text-white',
        secondary: 'border-slate-200/90 bg-[#EEF2F7] text-[#182840]',
        success: 'border-emerald-200/80 bg-emerald-50 text-emerald-700',
        warning: 'border-amber-200/80 bg-amber-50 text-amber-800',
        destructive: 'border-red-200/80 bg-red-50 text-red-700',
        outline: 'border-slate-200 bg-white text-slate-600',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };

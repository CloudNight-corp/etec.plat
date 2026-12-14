import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold transition-all duration-150 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#182840]/30 focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default:
          'bg-[#182840] text-white shadow-[0_1px_2px_rgba(24,40,64,0.18)] hover:bg-[#223552]',
        accent:
          'bg-[#D95B16] text-white shadow-[0_1px_2px_rgba(217,91,22,0.22)] hover:bg-[#C25314]',
        destructive:
          'bg-red-600 text-white shadow-xs hover:bg-red-700',
        outline:
          'border border-slate-200/90 bg-white text-[#182840] shadow-[0_1px_1px_rgba(15,23,42,0.03)] hover:bg-slate-50 hover:border-slate-300',
        secondary:
          'bg-slate-100 text-[#182840] hover:bg-slate-200/80',
        ghost:
          'text-slate-600 hover:bg-slate-100 hover:text-[#182840]',
        link: 'text-[#D95B16] underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2 text-[13px]',
        sm: 'h-8 rounded-md px-3 text-xs',
        lg: 'h-10 rounded-lg px-5 text-sm',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export { Button, buttonVariants };

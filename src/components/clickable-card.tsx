'use client';

import { useRouter } from 'next/navigation';
import * as React from 'react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

/**
 * A clickable Card that navigates to `href` while allowing inner <a>/<button>/<input>/<select>
 * elements to work normally without nested anchor hydration errors.
 */
export function ClickableCard({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();

  function handleClick(e: React.MouseEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        'a, button, input, select, textarea, [data-no-card-nav="true"]'
      )
    ) {
      return;
    }
    router.push(href);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Enter' || e.key === ' ') {
      const target = e.target as HTMLElement | null;
      if (target?.closest('a, button, input, select, textarea')) return;
      e.preventDefault();
      router.push(href);
    }
  }

  return (
    <Card
      role="link"
      tabIndex={0}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      className={cn(
        'cursor-pointer transition-all duration-150 hover:border-etec-300/90 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-etec-500/40',
        className
      )}
    >
      {children}
    </Card>
  );
}

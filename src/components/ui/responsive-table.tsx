'use client';

import * as React from 'react';

/**
 * Block Б-45: «Адаптивная таблица / карточки» (ResponsiveTable)
 * Renders standard desktop table at >= 768px (md:) and a clean zero-overflow
 * mobile card list below 768px. Reusable across all roles and pages.
 */
export function ResponsiveTable<T>({
  items,
  getKey,
  renderDesktopTable,
  renderMobileCard,
  emptyState,
  mobileListClassName = 'space-y-2.5 p-3',
}: {
  items: T[];
  getKey: (item: T, index: number) => string;
  renderDesktopTable: () => React.ReactNode;
  renderMobileCard: (item: T, index: number) => React.ReactNode;
  emptyState?: React.ReactNode;
  mobileListClassName?: string;
}) {
  return (
    <>
      <div className="hidden md:block overflow-x-auto">{renderDesktopTable()}</div>
      <div className={`md:hidden ${mobileListClassName}`}>
        {items.length === 0
          ? emptyState ?? (
              <p className="py-6 text-center text-xs text-slate-400">Нет данных</p>
            )
          : items.map((item, idx) => (
              <React.Fragment key={getKey(item, idx)}>
                {renderMobileCard(item, idx)}
              </React.Fragment>
            ))}
      </div>
    </>
  );
}

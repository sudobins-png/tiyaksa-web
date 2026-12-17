'use client';

import type { ReactNode } from 'react';
import type { LeadSource } from '@/lib/config/leadSources';
import { useLeadModalStore } from '@/stores/leadModalStore';

export function InlineLeadButton({
  children,
  source,
  variant = 'inline',
}: {
  children: ReactNode;
  source: LeadSource;
  variant?: 'inline' | 'primary';
}) {
  const openLead = useLeadModalStore((state) => state.openLead);

  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className={variant === 'primary'
        ? 'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl bg-forest px-5 py-2.5 text-[15px] font-semibold text-white hover:bg-grove focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest'
        : 'inline bg-transparent p-0 text-[color:var(--c-grove)] underline decoration-[rgba(46,125,50,0.35)] underline-offset-2 hover:text-[color:var(--c-forest)]'}
      onClick={() => openLead(source)}
    >
      {children}
    </button>
  );
}

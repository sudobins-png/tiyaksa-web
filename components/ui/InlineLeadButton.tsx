'use client';

import type { ReactNode } from 'react';
import type { LeadSource } from '@/lib/config/leadSources';
import { useLeadModalStore } from '@/stores/leadModalStore';

export function InlineLeadButton({ children, source }: { children: ReactNode; source: LeadSource }) {
  const openLead = useLeadModalStore((state) => state.openLead);

  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className="inline bg-transparent p-0 text-[color:var(--c-grove)] underline decoration-[rgba(46,125,50,0.35)] underline-offset-2 hover:text-[color:var(--c-forest)]"
      onClick={() => openLead(source)}
    >
      {children}
    </button>
  );
}

import type { ReactNode } from 'react';

// The page in a card on the muted ground, matching the panel cards beside it (notes, details,
// backlinks and Linked notes live in the panel column, components/panels).
export function PageFrame({ children }: { children: ReactNode }) {
  return (
    <div className="bg-muted/50 flex h-full min-h-0 p-3">
      <div className="bg-card flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border">{children}</div>
    </div>
  );
}

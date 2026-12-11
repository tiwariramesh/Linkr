import type { ReactNode } from 'react';
import { TrendBadge } from '@/components/ui/badges';
import { cn } from '@/lib/utils';

// One number with its label and a line of context; a trend badge on the right when there is a
// comparison. Used by Home, Insights and the weekly review.
export function StatCard({
  label,
  value,
  note,
  trend,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  note?: ReactNode;
  trend?: { direction: 'up' | 'down' | 'flat'; label: string };
  className?: string;
}) {
  return (
    <section className={cn('bg-card flex min-w-0 flex-col rounded-xl border p-4 shadow-xs', className)}>
      <div className="text-muted-foreground flex min-h-[22px] items-center gap-2 text-[13px]">
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {trend && <TrendBadge direction={trend.direction}>{trend.label}</TrendBadge>}
      </div>
      <div className="mt-1.5 font-mono text-[28px] leading-tight font-semibold tracking-tight tabular-nums">{value}</div>
      {note && <div className="text-muted-foreground mt-1 truncate text-[12.5px]">{note}</div>}
    </section>
  );
}

// A card with a title, an optional description and action, and a body.
export function Panel({
  title,
  description,
  action,
  children,
  footer,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('bg-card flex min-w-0 flex-col rounded-xl border shadow-xs', className)}>
      <header className="flex items-start gap-3 px-4 pt-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-[14.5px] font-semibold tracking-tight">{title}</h2>
          {description && <p className="text-muted-foreground mt-0.5 text-[13px]">{description}</p>}
        </div>
        {action}
      </header>
      <div className="min-w-0 flex-1 px-4 pt-3 pb-4">{children}</div>
      {footer && (
        <footer className="text-muted-foreground flex items-center gap-2 border-t px-4 py-2.5 text-[12.5px]">
          {footer}
        </footer>
      )}
    </section>
  );
}

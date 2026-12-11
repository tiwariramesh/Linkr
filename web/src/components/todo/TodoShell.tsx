import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { today } from '@/lib/task-dates';
import { cn } from '@/lib/utils';

// What every To-do page is built from: the day, the page frame, its header, and the switch between
// ways of showing the same tasks (List, Board, Table).

// The calendar day, kept current if the page stays open past midnight.
export function useToday() {
  const [day, setDay] = useState(today);
  useEffect(() => {
    const timer = window.setInterval(() => setDay((current) => (current === today() ? current : today())), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return day;
}

export function TodoShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className={cn('mx-auto flex w-full flex-col gap-6 p-4 pb-16 sm:p-8', wide ? 'max-w-[1400px]' : 'max-w-3xl')}>
        {children}
      </div>
    </div>
  );
}

export function TodoHeader({
  icon,
  title,
  sub,
  children,
}: {
  icon: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  // Shown on the right: a load meter, the view switch, month buttons.
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end gap-x-6 gap-y-4">
      <div className="min-w-60 flex-1">
        <div className="flex items-center gap-2.5">
          <span className="flex size-6 shrink-0 items-center justify-center">{icon}</span>
          {typeof title === 'string' ? <h1 className="text-2xl font-semibold tracking-tight">{title}</h1> : title}
        </div>
        {sub && <p className="text-muted-foreground mt-1 text-sm">{sub}</p>}
      </div>
      {children}
    </header>
  );
}

// Which way the page shows its tasks, kept in the address (?as=board) so Back and links keep it.
export function useShownAs<T extends string>(options: readonly T[], fallback: T): [T, (value: T) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get('as') as T | null;
  const value = raw && options.includes(raw) ? raw : fallback;
  const set = (next: T) =>
    setParams(
      (current) => {
        const copy = new URLSearchParams(current);
        if (next === fallback) copy.delete('as');
        else copy.set('as', next);
        return copy;
      },
      { replace: true }
    );
  return [value, set];
}

export function ViewSwitch<T extends string>({
  options,
  value,
  onChange,
  label = 'Show as',
}: {
  options: { id: T; label: string; icon: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  label?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="bg-muted flex gap-0.5 rounded-lg p-0.5">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          onClick={() => onChange(option.id)}
          className={cn(
            'text-muted-foreground hover:text-foreground flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors duration-(--duration-fast) max-sm:h-9 [&_svg]:size-3.5',
            value === option.id && 'bg-background text-foreground shadow-xs ring-border ring-1'
          )}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  );
}

// A small box with the planned time of a day or group, tinted by how full it is.
export function LoadBadge({
  tone,
  children,
  title,
}: {
  tone: 'ok' | 'warn' | 'bad';
  children: ReactNode;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex h-5 items-center rounded-md px-1.5 font-mono text-[11px] leading-none font-medium tabular-nums',
        tone === 'ok' && 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
        tone === 'warn' && 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
        tone === 'bad' && 'bg-red-500/10 text-red-700 dark:text-red-400'
      )}
    >
      {children}
    </span>
  );
}

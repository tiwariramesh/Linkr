import { cva, type VariantProps } from 'class-variance-authority';
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  Clock,
  FileText,
  Flag,
  Folder,
  Link2,
  ListTodo,
  Paperclip,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { COLORS } from '@/lib/colors';
import type { ColorName, Priority } from '@/lib/types';
import { cn } from '@/lib/utils';

// Badges describe state; chips are the ones that open something. Every pill shares one box: a fixed
// height, centred content and a line height of 1, so different kinds side by side keep one baseline.
// The full set is on the style guide (/styleguide#badges) and in design/tokens.md.

const ICON = 'size-3 shrink-0';

export const pillVariants = cva(
  'inline-flex shrink-0 items-center gap-1.5 align-middle leading-none font-medium whitespace-nowrap border border-transparent [&>svg]:size-3 [&>svg]:shrink-0',
  {
    variants: {
      tone: {
        outline: 'border-border text-foreground bg-card',
        muted: 'bg-muted text-muted-foreground',
        ok: 'bg-ok-soft text-ok',
        warn: 'bg-warn-soft text-warn',
        bad: 'bg-bad-soft text-bad',
        task: 'bg-task-soft text-task',
        note: 'bg-note-soft text-note',
        brand: 'bg-brand-soft text-brand-ink',
      },
      size: {
        default: 'h-6 rounded-[7px] px-2 text-xs',
        sm: 'h-5 rounded-md px-1.5 text-[11px]',
      },
    },
    defaultVariants: { tone: 'outline', size: 'default' },
  }
);

export type Tone = NonNullable<VariantProps<typeof pillVariants>['tone']>;

// The plain badge: a tone, an optional icon and a label.
export function Pill({
  tone,
  size,
  icon: Icon,
  className,
  children,
  ...props
}: ComponentProps<'span'> & VariantProps<typeof pillVariants> & { icon?: LucideIcon }) {
  return (
    <span data-slot="pill" className={cn(pillVariants({ tone, size }), className)} {...props}>
      {/* The size sits on the icon itself: the note editor resets icons without a size- class. */}
      {Icon && <Icon aria-hidden className="size-3" />}
      {children}
    </span>
  );
}

// ---- State ----

export type WorkStatus = 'todo' | 'doing' | 'wait' | 'blocked' | 'done';
const STATUS: Record<WorkStatus, { label: string; dot: string }> = {
  todo: { label: 'To do', dot: 'bg-muted-foreground/60' },
  doing: { label: 'In progress', dot: 'bg-task ring-3 ring-task/20' },
  wait: { label: 'Waiting', dot: 'bg-warn' },
  blocked: { label: 'Blocked', dot: 'bg-bad' },
  done: { label: 'Done', dot: 'bg-ok' },
};

// Where a task or session stands. The dot carries the colour.
export function StatusBadge({ status, label }: { status: WorkStatus; label?: string }) {
  return (
    <span className="bg-card inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border pr-2.5 pl-2 align-middle text-xs leading-none font-medium whitespace-nowrap">
      <i aria-hidden className={cn('block size-[7px] rounded-full', STATUS[status].dot)} />
      {label ?? STATUS[status].label}
    </span>
  );
}

export const PRIORITY_NAME: Record<Priority, string> = { 1: 'Urgent', 2: 'High', 3: 'Medium', 4: 'None' };
const PRIORITY_LOOK: Record<Priority, string> = {
  1: 'bg-bad-soft text-p1',
  2: 'bg-p2/12 text-p2',
  3: 'bg-task-soft text-p3',
  4: 'bg-muted text-muted-foreground',
};

// p1 to p4: also the colour of a task's checkbox ring.
export function PriorityBadge({ priority, short = false }: { priority: Priority; short?: boolean }) {
  return (
    <span className={cn(pillVariants({ tone: null }), 'h-6 rounded-[7px] px-2 text-xs', PRIORITY_LOOK[priority])}>
      <Flag aria-hidden className="size-3" />P{priority}
      {!short && ` ${PRIORITY_NAME[priority]}`}
    </span>
  );
}

// Red when overdue, the brand's tint for today, blue for the next days.
export function DateBadge({ tone, children }: { tone?: 'late' | 'today' | 'soon'; children: ReactNode }) {
  return (
    <Pill
      tone={tone === 'late' ? 'bad' : tone === 'today' ? 'brand' : tone === 'soon' ? 'task' : 'muted'}
      icon={CalendarDays}
      className={!tone ? 'text-foreground' : undefined}
    >
      {children}
    </Pill>
  );
}

// Checklists and a session's tasks: a small bar and "done/total".
export function ProgressBadge({ done, total, label }: { done: number; total: number; label?: string }) {
  const share = total ? Math.round((done / total) * 100) : 0;
  return (
    <span
      className="bg-card inline-flex h-6 shrink-0 items-center gap-2 rounded-[7px] border px-2 align-middle font-mono text-xs leading-none font-medium whitespace-nowrap tabular-nums"
      title={label ?? `${done} of ${total} done`}
    >
      <b role="presentation" className="bg-muted relative block h-1 w-9 overflow-hidden rounded-full">
        <i className="bg-ok absolute inset-y-0 left-0 block rounded-full" style={{ width: `${share}%` }} />
      </b>
      {done}/{total}
    </span>
  );
}

// ---- Numbers ----

// Change against the previous period, on stat cards.
export function TrendBadge({ direction, children }: { direction: 'up' | 'down' | 'flat'; children: ReactNode }) {
  const Icon = direction === 'up' ? ArrowUpRight : direction === 'down' ? ArrowDownRight : null;
  return (
    <span
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center gap-0.5 rounded-md px-1.5 align-middle font-mono text-xs leading-none font-semibold whitespace-nowrap tabular-nums',
        direction === 'up' && 'bg-ok-soft text-ok',
        direction === 'down' && 'bg-bad-soft text-bad',
        direction === 'flat' && 'bg-muted text-muted-foreground'
      )}
    >
      {Icon && <Icon className={ICON} strokeWidth={2.2} aria-hidden />}
      {children}
    </span>
  );
}

// Unread notifications and counts on tabs.
export function Counter({ value, muted = false, max = 99 }: { value: number; muted?: boolean; max?: number }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 align-middle font-mono text-[11px] leading-none font-semibold tabular-nums',
        muted ? 'bg-muted text-muted-foreground' : 'bg-primary text-primary-foreground'
      )}
    >
      {value > max ? `${max}+` : value}
    </span>
  );
}

export function EstimateBadge({ children }: { children: ReactNode }) {
  return (
    <Pill tone="muted" icon={Clock}>
      <span className="tabular-nums">{children}</span>
    </Pill>
  );
}

// ---- Labels and links ----

// A list, tag or label with its colour; removable where editable.
export function TagBadge({
  color,
  children,
  onRemove,
}: {
  color: ColorName | null;
  children: ReactNode;
  onRemove?: () => void;
}) {
  return (
    <span
      className={cn(
        'bg-card inline-flex h-6 shrink-0 items-center gap-1.5 rounded-[7px] border pl-2 align-middle text-xs leading-none font-medium whitespace-nowrap',
        onRemove ? 'pr-1' : 'pr-2'
      )}
    >
      <i aria-hidden className={cn('block size-2 rounded-[2px]', color ? COLORS[color].dot : 'bg-muted-foreground/40')} />
      {children}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${typeof children === 'string' ? children : ''}`.trim()}
          className="text-muted-foreground hover:bg-muted hover:text-foreground grid size-4 place-items-center rounded"
        >
          <X className={ICON} />
        </button>
      )}
    </span>
  );
}

export type RowKind = 'task' | 'note' | 'session' | 'file';
const TYPE_LOOK: Record<RowKind, { icon: LucideIcon; className: string }> = {
  task: { icon: ListTodo, className: 'bg-task-soft text-task' },
  note: { icon: FileText, className: 'bg-note-soft text-note' },
  session: { icon: CalendarDays, className: 'bg-brand-soft text-brand-ink' },
  file: { icon: Paperclip, className: 'bg-muted text-muted-foreground' },
};

// What a row is, in mixed lists like search and Home.
export function TypeBadge({ kind }: { kind: RowKind }) {
  const { icon: Icon, className } = TYPE_LOOK[kind];
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1 rounded-[5px] px-1.5 align-middle text-[11px] leading-none font-semibold tracking-[0.02em] uppercase',
        className
      )}
    >
      <Icon className="size-[11px]" aria-hidden />
      {kind}
    </span>
  );
}

export type ChipKind = 'note' | 'file' | 'folder' | 'link' | 'gone';
const CHIP_ICON: Record<ChipKind, LucideIcon> = {
  note: FileText,
  file: Paperclip,
  folder: Folder,
  link: Link2,
  gone: Link2,
};

export const chipClass = (kind: ChipKind) =>
  cn(
    'inline-flex h-[22px] max-w-56 shrink-0 items-center gap-1.5 rounded-md px-[7px] align-middle text-xs leading-none font-medium whitespace-nowrap',
    kind === 'note'
      ? 'bg-note-soft text-note hover:bg-note/15'
      : kind === 'gone'
        ? 'text-muted-foreground border line-through'
        : 'bg-card text-foreground hover:bg-muted border'
  );

// A note, file, folder or link: opens it. Render as a button or a link (asChild-free: pass onClick).
export function LinkChip({
  kind,
  children,
  className,
  trailing,
  ...props
}: ComponentProps<'button'> & { kind: ChipKind; trailing?: ReactNode }) {
  const Icon = CHIP_ICON[kind];
  return (
    <button type="button" className={cn(chipClass(kind), className)} {...props}>
      <Icon className={ICON} aria-hidden />
      <span className="truncate">{children}</span>
      {trailing}
    </button>
  );
}

// Members of a shared space, or the people on a task: overlapping circles and "+N".
export function AvatarStack({
  people,
  more = 0,
  size = 24,
}: {
  people: { initials: string; color: ColorName; name?: string }[];
  more?: number;
  size?: number;
}) {
  const circle = 'border-card -ml-1.5 grid place-items-center rounded-full border-2 text-[10px] leading-none font-semibold first:ml-0';
  return (
    <span className="inline-flex shrink-0 items-center align-middle">
      {people.map((person) => (
        <span
          key={person.initials + person.name}
          title={person.name}
          style={{ width: size, height: size }}
          className={cn(circle, COLORS[person.color].dot, 'text-white')}
        >
          {person.initials}
        </span>
      ))}
      {more > 0 && (
        <span style={{ width: size, height: size }} className={cn(circle, 'bg-muted text-muted-foreground')}>
          +{more}
        </span>
      )}
    </span>
  );
}

// Keys in menus and hints.
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'bg-card text-muted-foreground inline-flex h-5 shrink-0 items-center rounded-[5px] border px-1.5 align-middle font-mono text-[11px] leading-none',
        className
      )}
    >
      {children}
    </kbd>
  );
}

// Initials and a steady colour for a person, from their name.
const AVATAR_COLORS: ColorName[] = ['blue', 'purple', 'orange', 'green', 'teal', 'red', 'indigo', 'amber'];
export function personLook(name: string): { initials: string; color: ColorName } {
  const words = name.trim().split(/[\s._-]+/).filter(Boolean);
  const initials = ((words[0]?.[0] ?? '?') + (words.length > 1 ? words.at(-1)![0] : (words[0]?.[1] ?? ''))).toUpperCase();
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return { initials, color: AVATAR_COLORS[hash % AVATAR_COLORS.length] };
}

// One person's round avatar: initials on a steady colour from their name.
export function PersonAvatar({ name, size = 20, className }: { name: string; size?: number; className?: string }) {
  const look = personLook(name);
  return (
    <span
      title={name}
      aria-label={name}
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.42)) }}
      className={cn(
        'inline-grid shrink-0 place-items-center rounded-full align-middle leading-none font-semibold text-white',
        COLORS[look.color].dot,
        className
      )}
    >
      {look.initials}
    </span>
  );
}

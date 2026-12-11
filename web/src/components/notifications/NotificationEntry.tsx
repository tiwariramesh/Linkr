import { AtSign, Check, CircleCheckBig, Clock, FileText, Link2, Play, Target, UserPlus, Users, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { timeAgo } from '@/lib/format';
import { navigateTo } from '@/lib/navigation';
import type { Reminder } from '@/lib/reminders';
import { openTarget } from '@/lib/targets';
import { dayLabel, durationLabel, timeLabel } from '@/lib/task-dates';
import type { AppNotification } from '@/lib/types';
import { cn } from '@/lib/utils';
import { startFocus } from '@/store/focus';
import { snooze } from '@/store/reminders';
import { answerInvite, dismissNotification, saveSent } from '@/store/social';
import { useStore } from '@/store/store';
import { setMobileNav } from '@/store/ui';

// One notification or reminder, the same in the bell and on the Notifications page: a tile for what
// it's about, the sentence, when, and its actions inline.

export type Entry = { type: 'notification'; n: AppNotification } | { type: 'reminder'; r: Reminder };

export const entryTime = (entry: Entry) => (entry.type === 'notification' ? entry.n.createdAt : entry.r.at);
// Reminders are live (they go when done or snoozed), so only notifications are read or unread.
export const entryUnread = (entry: Entry) => entry.type === 'notification' && !entry.n.readAt;
export const entryGroup = (entry: Entry): 'tasks' | 'mentions' | 'invites' | 'sent' | 'notes' =>
  entry.type === 'reminder' || entry.n.kind === 'assigned'
    ? 'tasks'
    : entry.n.kind === 'mention'
      ? 'mentions'
      : entry.n.kind === 'invite' || entry.n.kind === 'joined'
        ? 'invites'
        : entry.n.kind === 'noteChanged'
          ? 'notes'
          : 'sent';

const TILE = {
  note: 'bg-note-soft text-note',
  task: 'bg-task-soft text-task',
  brand: 'bg-brand-soft text-brand-ink',
  muted: 'bg-muted text-muted-foreground',
} as const;

export function NotificationEntry({
  entry,
  close,
  compact = false,
}: {
  entry: Entry;
  close?: () => void;
  compact?: boolean;
}) {
  const spaceId = useStore((state) => state.spaceId);
  const go = (path: string) => {
    close?.();
    setMobileNav(false);
    navigateTo(path);
  };

  let tile: keyof typeof TILE = 'muted';
  let icon: ReactNode = <Users className="size-4" />;
  let text: ReactNode = null;
  let actions: ReactNode = null;
  let dismiss: (() => void) | null = null;

  if (entry.type === 'reminder') {
    const r = entry.r;
    if (r.kind === 'due' && r.task) {
      const task = r.task;
      tile = 'task';
      icon = <Clock className="size-4" />;
      text = (
        <>
          <b>{task.title}</b> {task.dueTime ? `is due at ${timeLabel(task.dueTime)}` : 'is due today'}
          {task.estimate ? `, estimated at ${durationLabel(task.estimate)}` : ''}.
        </>
      );
      actions = (
        <>
          <Button size="xs" variant="outline" onClick={() => startFocus(task, Math.min(240, task.estimate ?? 25))}>
            <Play /> Start focus
          </Button>
          {!compact && (
            <Button size="xs" variant="ghost" onClick={() => go(`/s/${task.spaceId}/todo/t/${task.id}`)}>
              Open
            </Button>
          )}
          <Button size="xs" variant="ghost" onClick={() => snooze(task.id, 60)}>
            Snooze 1h
          </Button>
        </>
      );
    } else {
      tile = 'brand';
      icon = <Target className="size-4" />;
      text = <>Your weekly review is ready: look back at last week and plan this one.</>;
      actions = (
        <Button size="xs" variant="outline" onClick={() => go(`/s/${spaceId}/todo/review`)}>
          Start the review
        </Button>
      );
    }
  } else {
    const n = entry.n;
    const d = n.data;
    dismiss = () => void dismissNotification(n.id);
    if (n.kind === 'invite') {
      tile = 'brand';
      icon = <UserPlus className="size-4" />;
      text = (
        <>
          <b>{d.from}</b> invited you to the shared space <b>{d.spaceName}</b> as{' '}
          {d.role === 'viewer' ? 'a viewer' : 'an editor'}.
        </>
      );
      actions = d.answer ? (
        <span className="text-muted-foreground text-xs">{d.answer === 'accepted' ? 'Accepted' : 'Declined'}</span>
      ) : (
        <>
          <Button
            size="xs"
            onClick={async () => {
              const joined = await answerInvite(d.inviteId!, true);
              if (joined) go(`/s/${joined}`);
            }}
          >
            <Check /> Accept
          </Button>
          <Button size="xs" variant="ghost" onClick={() => void answerInvite(d.inviteId!, false)}>
            Decline
          </Button>
        </>
      );
    } else if (n.kind === 'joined') {
      icon = <Users className="size-4" />;
      text = (
        <>
          <b>{d.who}</b> joined <b>{d.spaceName}</b>.
        </>
      );
      actions = (
        <Button size="xs" variant="ghost" onClick={() => go(`/s/${d.spaceId}`)}>
          Open the space
        </Button>
      );
    } else if (n.kind === 'assigned') {
      tile = 'task';
      icon = <CircleCheckBig className="size-4" />;
      text = (
        <>
          <b>{d.from}</b> gave you <b>{d.title}</b>
          {d.due ? `, due ${dayLabel(d.due).toLowerCase()}` : ''}.
        </>
      );
      actions = (
        <Button size="xs" variant="outline" onClick={() => go(`/s/${d.spaceId}/todo/t/${d.taskId}`)}>
          Open the task
        </Button>
      );
    } else if (n.kind === 'mention') {
      tile = 'note';
      icon = <AtSign className="size-4" />;
      text = (
        <>
          <b>{d.from}</b> mentioned you in <b>{d.title}</b>
          {d.excerpt && <span className="text-muted-foreground mt-0.5 block">“{d.excerpt}”</span>}
        </>
      );
      actions = (
        <Button
          size="xs"
          variant="outline"
          onClick={(event) => {
            close?.();
            if (d.doc) openTarget(d.doc, event);
          }}
        >
          Open the note
        </Button>
      );
    } else if (n.kind === 'noteChanged') {
      tile = 'note';
      icon = <FileText className="size-4" />;
      const count = Number(d.count) || 1;
      text = (
        <>
          <b>{d.who}</b> edited <b>{d.title}</b>, which{' '}
          {count === 1 ? '1 of your tasks links' : `${count} of your tasks link`} to.
        </>
      );
      actions = (
        <Button
          size="xs"
          variant="outline"
          onClick={(event) => {
            close?.();
            if (d.doc) openTarget(d.doc, event);
          }}
        >
          Open the note
        </Button>
      );
    } else {
      icon = d.kind === 'note' ? <FileText className="size-4" /> : <Link2 className="size-4" />;
      text = (
        <>
          <b>{d.from}</b> sent you {d.kind === 'note' ? 'a note' : 'a link'}: <b>{d.title}</b>
          {d.message && <span className="text-muted-foreground mt-0.5 block italic">“{d.message}”</span>}
        </>
      );
      actions = d.savedItemId ? (
        <Button size="xs" variant="ghost" onClick={() => go(`/s/${d.savedSpaceId}/i/${d.savedItemId}`)}>
          Saved. Open it
        </Button>
      ) : (
        <>
          <Button
            size="xs"
            onClick={async () => {
              const item = await saveSent(n.id);
              if (item)
                toast.success('Saved to your Inbox', {
                  action: { label: 'Open', onClick: () => go(`/s/${item.spaceId}/i/${item.id}`) },
                });
            }}
          >
            Save to my Inbox
          </Button>
          {d.kind !== 'note' && d.url && (
            <Button size="xs" variant="ghost" asChild>
              <a href={d.url} target="_blank" rel="noopener noreferrer">
                Open link
              </a>
            </Button>
          )}
        </>
      );
    }
  }

  const unread = entryUnread(entry);
  const when =
    entry.type === 'reminder' && entry.r.task?.dueTime
      ? dueIn(entry.r.task.dueDate!, entry.r.task.dueTime)
      : timeAgo(entryTime(entry));
  return (
    <li
      className={cn(
        'group/entry relative grid grid-cols-[28px_minmax(0,1fr)_auto] items-start gap-3 border-b last:border-b-0',
        compact ? 'px-3 py-2.5' : 'px-4 py-3.5',
        unread && 'bg-primary/[0.04]'
      )}
    >
      <span className={cn('grid size-7 place-items-center rounded-lg', TILE[tile])}>{icon}</span>
      <div className="min-w-0 text-[13.5px] leading-snug">
        <p className="text-pretty">{text}</p>
        {actions && <div className="mt-2 flex flex-wrap items-center gap-1.5">{actions}</div>}
      </div>
      <div className="flex items-center gap-2 pt-0.5">
        <span className={cn('text-xs whitespace-nowrap', when.endsWith('late') ? 'text-bad' : 'text-muted-foreground')}>
          {when}
        </span>
        {unread && <span aria-label="Unread" className="bg-primary size-2 rounded-full" />}
        {dismiss && (
          <button
            type="button"
            aria-label="Dismiss"
            onClick={dismiss}
            className="text-muted-foreground hover:text-foreground hover:bg-muted -mr-1 grid size-6 place-items-center rounded opacity-0 group-hover/entry:opacity-100 focus-visible:opacity-100 max-md:opacity-100"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
    </li>
  );
}

// "in 25 min", "now", "40 min late" for a time today.
function dueIn(day: string, time: string) {
  const [h, m] = time.split(':').map(Number);
  const due = new Date(`${day}T00:00:00`);
  due.setHours(h, m, 0, 0);
  const minutes = Math.round((due.getTime() - Date.now()) / 60_000);
  if (Math.abs(minutes) < 1) return 'now';
  const span = durationLabel(Math.abs(minutes));
  return minutes > 0 ? `in ${span}` : `${span} late`;
}

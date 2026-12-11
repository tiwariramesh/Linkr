import { Bell, Check } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useEntries } from '@/components/notifications/entries';
import {
  entryGroup,
  entryTime,
  entryUnread,
  NotificationEntry,
  type Entry,
} from '@/components/notifications/NotificationEntry';
import { Counter } from '@/components/ui/badges';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { loadNotifications, markAllRead, unreadCount, useNotifications } from '@/store/social';

// Notifications (2.8): one inbox for both modes. Tabs for what needs you, each item with its action
// inline; reminders from your tasks sit with what the server sent. Read ones are kept for 30 days.

const TABS = [
  { id: 'all', label: 'All' },
  { id: 'mentions', label: 'Mentions' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'notes', label: 'Notes' },
  { id: 'invites', label: 'Invites' },
  { id: 'sent', label: 'Sent to you' },
] as const;
type Tab = (typeof TABS)[number]['id'];

const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

export function NotificationsPage() {
  const entries = useEntries();
  const list = useNotifications((state) => state.list);
  const loaded = useNotifications((state) => state.loaded);
  const [tab, setTab] = useState<Tab>('all');
  useEffect(() => {
    void loadNotifications();
  }, []);

  const counts = useMemo(() => {
    const result: Record<Tab, number> = { all: entries.length, mentions: 0, tasks: 0, notes: 0, invites: 0, sent: 0 };
    for (const entry of entries) result[entryGroup(entry)] += 1;
    return result;
  }, [entries]);
  const shown = tab === 'all' ? entries : entries.filter((entry) => entryGroup(entry) === tab);
  const today = shown.filter((entry) => isToday(entryTime(entry)));
  const earlier = shown.filter((entry) => !isToday(entryTime(entry)));
  const unread = entries.filter(entryUnread).length;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 p-4 pb-16 sm:p-8">
        <header className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div className="min-w-60 flex-1">
            <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
              <Bell className="text-primary size-5" /> Notifications
            </h1>
            <p className="text-muted-foreground mt-1 text-sm">
              {unread ? `${unread} unread.` : 'All caught up.'}
              {entries.length > list.length &&
                ` ${entries.length - list.length === 1 ? '1 reminder' : `${entries.length - list.length} reminders`} from your tasks.`}{' '}
              Read ones are kept for 30 days.
            </p>
          </div>
          <Button variant="outline" disabled={!unreadCount(list)} onClick={() => void markAllRead()}>
            <Check /> Mark all as read
          </Button>
        </header>

        <div role="tablist" aria-label="Show" className="bg-muted flex flex-wrap gap-0.5 self-start rounded-lg p-0.5">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                'text-muted-foreground hover:text-foreground flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium max-sm:h-9',
                tab === t.id && 'bg-background text-foreground ring-border shadow-xs ring-1'
              )}
            >
              {t.label}
              {counts[t.id] > 0 && <Counter value={counts[t.id]} muted />}
            </button>
          ))}
        </div>

        {!loaded && entries.length === 0 ? (
          <p className="text-muted-foreground text-sm">Loading…</p>
        ) : shown.length === 0 ? (
          <p className="text-muted-foreground rounded-xl border border-dashed px-6 py-12 text-center text-sm">
            {tab === 'all'
              ? 'Nothing here. Invitations, reminders and notes that change under your tasks show up here.'
              : 'Nothing of this kind.'}
          </p>
        ) : (
          <>
            <Group title="Today" entries={today} />
            <Group title="Earlier" entries={earlier} />
          </>
        )}
      </div>
    </div>
  );
}

function Group({ title, entries }: { title: string; entries: Entry[] }) {
  if (!entries.length) return null;
  return (
    <section aria-label={title}>
      <h2 className="text-muted-foreground mb-2 text-xs font-semibold tracking-wide uppercase">{title}</h2>
      <ul className="bg-card overflow-hidden rounded-xl border shadow-xs">
        {entries.map((entry) => (
          <NotificationEntry key={entry.type === 'reminder' ? entry.r.id : entry.n.id} entry={entry} />
        ))}
      </ul>
    </section>
  );
}

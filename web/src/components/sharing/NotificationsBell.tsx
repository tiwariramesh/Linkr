import { Bell, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useEntries } from '@/components/notifications/entries';
import { entryUnread, NotificationEntry } from '@/components/notifications/NotificationEntry';
import { Counter } from '@/components/ui/badges';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { navigateTo } from '@/lib/navigation';
import { loadNotifications, markAllRead, unreadCount, useNotifications } from '@/store/social';
import { useStore } from '@/store/store';
import { setMobileNav } from '@/store/ui';

// The bell beside your name: the latest few notifications and reminders, with the full page a click
// away. Updates live.
export function NotificationsBell() {
  const list = useNotifications((state) => state.list);
  const entries = useEntries();
  const spaceId = useStore((state) => state.spaceId);
  const [open, setOpen] = useState(false);
  const unread = entries.filter(entryUnread).length;
  const reminders = entries.length - list.length;
  const serverUnread = unreadCount(list);

  useEffect(() => {
    void loadNotifications();
  }, []);

  const seeAll = () => {
    setOpen(false);
    setMobileNav(false);
    navigateTo(`/s/${spaceId}/notifications`);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={
            unread || reminders
              ? `Notifications, ${[unread && `${unread} unread`, reminders && `${reminders} reminders`].filter(Boolean).join(', ')}`
              : 'Notifications'
          }
          className="text-muted-foreground hover:text-foreground hover:bg-sidebar-accent/60 relative flex size-8 shrink-0 items-center justify-center rounded-md"
        >
          <Bell className="size-4" />
          {(unread > 0 || reminders > 0) && (
            <span
              className="bg-primary ring-sidebar absolute top-1.5 right-1.5 size-2 rounded-full ring-2"
              aria-hidden
            />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-[26rem] overflow-hidden p-0">
        <div className="flex items-center gap-2 border-b px-3.5 py-2.5">
          <p className="flex-1 text-sm font-semibold">Notifications</p>
          {unread > 0 && <Counter value={unread} />}
        </div>
        {entries.length === 0 ? (
          <p className="text-muted-foreground px-4 py-10 text-center text-sm">
            Nothing yet. Invitations, reminders and notes that change under your tasks show up here.
          </p>
        ) : (
          <ul className="max-h-[60svh] overflow-y-auto">
            {entries.slice(0, 5).map((entry) => (
              <NotificationEntry
                key={entry.type === 'reminder' ? entry.r.id : entry.n.id}
                entry={entry}
                compact
                close={() => setOpen(false)}
              />
            ))}
          </ul>
        )}
        <div className="flex items-center border-t px-3.5 py-2 text-[13px]">
          <button
            type="button"
            disabled={!serverUnread}
            onClick={() => void markAllRead()}
            className="text-muted-foreground hover:text-foreground flex-1 text-left disabled:opacity-50"
          >
            Mark all as read
          </button>
          <button type="button" onClick={seeAll} className="flex items-center gap-1 font-medium">
            See all <ChevronRight className="size-3.5" />
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

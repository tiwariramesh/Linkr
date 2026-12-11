import { useMemo } from 'react';
import type { Entry } from '@/components/notifications/NotificationEntry';
import { entryTime } from '@/components/notifications/NotificationEntry';
import { useReminders } from '@/store/reminders';
import { useNotifications } from '@/store/social';

// Notifications from the server and reminders from this device, newest first.
export function useEntries(): Entry[] {
  const list = useNotifications((state) => state.list);
  const reminders = useReminders();
  return useMemo(
    () =>
      [
        ...reminders.map((r) => ({ type: 'reminder', r }) as Entry),
        ...list.map((n) => ({ type: 'notification', n }) as Entry),
      ].sort((a, b) => (entryTime(a) < entryTime(b) ? 1 : -1)),
    [list, reminders]
  );
}

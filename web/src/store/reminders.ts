import { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { todoPrefs, useFeature, useNotifyPrefs } from '@/lib/features';
import { dueReminders, reviewReminder, type Reminder } from '@/lib/reminders';
import { addDays, today } from '@/lib/task-dates';
import { weekStartOf } from '@/lib/tasks';
import { useStore } from '@/store/store';

// Reminders on this device (2.8): snoozed task reminders and saved weekly reviews, both remembered
// in this browser, and the live list the bell and the Notifications page show.

const SNOOZE_KEY = 'linkr-snoozed';
const REVIEWS_KEY = 'linkr-reviews-saved';

const readJson = (key: string): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}');
  } catch {
    return {};
  }
};
const writeJson = (key: string, value: Record<string, string>) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage blocked: lasts for this visit
  }
};

export const useReminderState = create<{ snoozed: Record<string, string>; reviews: Record<string, string> }>(() => ({
  snoozed: readJson(SNOOZE_KEY),
  reviews: readJson(REVIEWS_KEY),
}));

export function snooze(taskId: string, minutes = 60) {
  const now = Date.now();
  // Forget snoozes that have run out while here.
  const kept = Object.fromEntries(
    Object.entries(useReminderState.getState().snoozed).filter(([, until]) => new Date(until).getTime() > now)
  );
  const snoozed = { ...kept, [taskId]: new Date(now + minutes * 60_000).toISOString() };
  useReminderState.setState({ snoozed });
  writeJson(SNOOZE_KEY, snoozed);
}

// The saved note for a space's week review, by the week's first day.
export const reviewKey = (spaceId: string | null, week: string) => `${spaceId}:${week}`;
export function markReviewSaved(spaceId: string | null, week: string, noteId: string) {
  const reviews = { ...useReminderState.getState().reviews, [reviewKey(spaceId, week)]: noteId };
  useReminderState.setState({ reviews });
  writeJson(REVIEWS_KEY, reviews);
}

// The minute, so reminders appear on time without anything else changing.
function useMinute() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function useReminders(): Reminder[] {
  const todoOn = useFeature('todo');
  const now = useMinute();
  const tasks = useStore(useShallow((state) => Object.values(state.tasks)));
  const spaceId = useStore((state) => state.spaceId);
  const { snoozed, reviews } = useReminderState();
  const { reminders: dueOn, review: reviewOn } = useNotifyPrefs();
  return useMemo(() => {
    if (!todoOn) return [];
    const day = today();
    const start = weekStartOf(day, todoPrefs().weekStart);
    const review = reviewOn && reviewReminder(day, start, !!reviews[reviewKey(spaceId, addDays(start, -7))]);
    return [...(dueOn ? dueReminders(tasks, day, now, snoozed) : []), ...(review ? [review] : [])];
  }, [todoOn, tasks, now, snoozed, reviews, spaceId, dueOn, reviewOn]);
}

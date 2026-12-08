import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byUrgency, dueLabel, formatDuration, parseQuickAdd } from '../src/lib/tasks.ts';

// Tuesday 8 December 2026, 10:00.
const now = new Date(2026, 11, 8, 10, 0);
const lists = [
  { id: 'l1', spaceId: 's', title: 'Office priorities', color: null, position: 'a0' },
  { id: 'l2', spaceId: 's', title: 'Kyoto trip', color: null, position: 'a1' },
];

test('reads dates, times, priority, duration and list, and leaves the title', () => {
  const p = parseQuickAdd('Send the slides tomorrow 9am p1 30m #office', lists, now);
  assert.equal(p.title, 'Send the slides');
  assert.equal(p.dueDate, '2026-12-09');
  assert.equal(p.dueTime, '09:00');
  assert.equal(p.priority, 1);
  assert.equal(p.durationMin, 30);
  assert.equal(p.listId, 'l1');
});

test('weekdays, day-month, "in n days", multi-word lists and hour durations', () => {
  assert.equal(parseQuickAdd('Call bank friday', lists, now).dueDate, '2026-12-11');
  assert.equal(parseQuickAdd('Call bank tue', lists, now).dueDate, '2026-12-15');
  assert.equal(parseQuickAdd('Deposit 14 dec', lists, now).dueDate, '2026-12-14');
  assert.equal(parseQuickAdd('Renew passport 3 jan', lists, now).dueDate, '2027-01-03');
  assert.equal(parseQuickAdd('Follow up in 3 days', lists, now).dueDate, '2026-12-11');
  const trip = parseQuickAdd('Book ryokan #Kyoto trip 1h30', lists, now);
  assert.equal(trip.listId, 'l2');
  assert.equal(trip.durationMin, 90);
  assert.equal(trip.title, 'Book ryokan');
});

test('a time alone is today, or tomorrow once it has passed', () => {
  assert.equal(parseQuickAdd('Standup 14:00', lists, now).dueDate, '2026-12-08');
  assert.equal(parseQuickAdd('Standup 9am', lists, now).dueDate, '2026-12-09');
});

test('ordinary words are left alone', () => {
  const p = parseQuickAdd('Read the monitor manual for 2 people', lists, now);
  assert.equal(p.title, 'Read the monitor manual for 2 people');
  assert.equal(p.dueDate, null);
  assert.equal(p.durationMin, null);
});

test('labels and sorting', () => {
  assert.equal(formatDuration(90), '1h 30m');
  assert.equal(formatDuration(15), '15 min');
  assert.equal(dueLabel({ dueDate: '2026-12-08', dueTime: null }, now), 'Today');
  assert.equal(dueLabel({ dueDate: '2026-12-07', dueTime: null }, now), 'Yesterday');
  const base = { position: 'a0', dueTime: null } as const;
  const a = { ...base, priority: 2, dueDate: '2026-12-08' };
  const b = { ...base, priority: 1, dueDate: '2026-12-10' };
  assert.deepEqual(
    [a, b].sort(byUrgency as never).map((t) => t.priority),
    [1, 2]
  );
});

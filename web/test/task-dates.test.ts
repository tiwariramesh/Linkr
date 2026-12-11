import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, durationLabel, nextDue, parseTask, repeatLabel } from '../src/lib/task-dates.ts';

// Wednesday 9 December 2026.
const FROM = '2026-12-09';
const LISTS = [
  { id: 'kyoto', title: 'Kyoto trip' },
  { id: 'office', title: 'Office priorities' },
  { id: 'week3', title: 'Week 3: Closures' },
];
const parse = (text: string) => parseTask(text, LISTS, FROM);

test('days move across months and years', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('a plain title stays as it is', () => {
  const task = parse('Buy milk');
  assert.equal(task.title, 'Buy milk');
  assert.equal(task.dueDate, null);
  assert.equal(task.priority, null);
  assert.deepEqual(task.tokens, []);
});

test('picks out the day, time, priority, estimate and list', () => {
  const task = parse('Send the Week 3 slides tomorrow at 9:30 p1 15m #week 3');
  assert.equal(task.title, 'Send the Week 3 slides');
  assert.equal(task.dueDate, '2026-12-10');
  assert.equal(task.dueTime, '09:30');
  assert.equal(task.priority, 1);
  assert.equal(task.estimate, 15);
  assert.equal(task.listId, 'week3');
});

test('relative days', () => {
  assert.equal(parse('Call Mum today').dueDate, FROM);
  assert.equal(parse('Pay rent on friday').dueDate, '2026-12-11');
  // Today is Wednesday: "wed" is next week's.
  assert.equal(parse('Team sync wed').dueDate, '2026-12-16');
  assert.equal(parse('Plan sprint next week').dueDate, '2026-12-14');
  assert.equal(parse('Renew passport in 3 weeks').dueDate, '2026-12-30');
  assert.equal(parse('Pay rent on friday').title, 'Pay rent');
});

test('dates with a month roll into next year once passed', () => {
  assert.equal(parse('Book flights 14 Dec').dueDate, '2026-12-14');
  assert.equal(parse('Book flights Jan 3').dueDate, '2027-01-03');
  assert.equal(parse('File taxes by 2027-04-30').dueDate, '2027-04-30');
  assert.equal(parse('Nothing on Feb 30').dueDate, null);
});

test('times, and a time alone means today', () => {
  const task = parse('Stand-up 9am');
  assert.equal(task.dueTime, '09:00');
  assert.equal(task.dueDate, FROM);
  assert.equal(parse('Dinner 7:30pm friday').dueTime, '19:30');
  assert.equal(parse('Lunch 12pm').dueTime, '12:00');
  assert.equal(parse('Meet at 25:00').dueTime, null);
});

test('estimates', () => {
  assert.equal(parse('Write report 1h 30m').estimate, 90);
  assert.equal(parse('Write report for 2 hours').estimate, 120);
  assert.equal(parse('Write report 1.5h').estimate, 90);
  assert.equal(parse('Write report 45 min').estimate, 45);
  assert.equal(durationLabel(90), '1h 30m');
  assert.equal(durationLabel(15), '15 min');
});

test('lists match by the start of their name', () => {
  assert.equal(parse('Book the ryokan #kyoto').listId, 'kyoto');
  assert.equal(parse('Book the ryokan #Kyoto trip').title, 'Book the ryokan');
  assert.equal(parse('Tag #nothing here').listId, null);
  assert.equal(parse('Tag #nothing here').title, 'Tag #nothing here');
});

test('words inside other words are left alone', () => {
  const task = parse('Update p1nnacle notes about Monday.com');
  assert.equal(task.priority, null);
  assert.equal(task.dueDate, null);
});

test('the parse never empties the title', () => {
  assert.equal(parse('tomorrow').title, 'tomorrow');
});

test('repeats are read from the words', () => {
  // Wednesday 9 December 2026.
  const from = '2026-12-09';
  const every = parseTask('Water the plants every Monday', [], from);
  assert.deepEqual([every.title, every.repeat, every.dueDate], ['Water the plants', 'weekly', '2026-12-14']);
  const daily = parseTask('Stretch daily 10m', [], from);
  assert.deepEqual([daily.title, daily.repeat, daily.dueDate, daily.estimate], ['Stretch', 'daily', from, 10]);
  const monthly = parseTask('Pay rent every month on 1 Jan', [], from);
  assert.deepEqual([monthly.repeat, monthly.dueDate], ['monthly', '2027-01-01']);
  assert.equal(parseTask('Read the weekly report', [], from).repeat, 'weekly');
  assert.equal(parseTask('Everyday things', [], from).repeat, null);
});

test('the next day of a repeating task', () => {
  const from = '2026-12-09';
  assert.equal(nextDue('2026-12-09', 'daily', from), '2026-12-10');
  // Missed days aren't owed: an overdue daily task moves to tomorrow.
  assert.equal(nextDue('2026-12-01', 'daily', from), '2026-12-10');
  // Friday 11 December: the next weekday is Monday.
  assert.equal(nextDue('2026-12-11', 'weekdays', from), '2026-12-14');
  assert.equal(nextDue('2026-12-14', 'weekly', from), '2026-12-21');
  // The 31st stays the 31st where the month has one.
  assert.equal(nextDue('2027-01-31', 'monthly', from), '2027-02-28');
  assert.equal(nextDue('2026-10-31', 'monthly', from), '2026-12-31');
  assert.equal(nextDue('2028-02-29', 'yearly', from), '2029-02-28');
});

test('every few days or weeks', () => {
  const from = '2026-12-09';
  const three = parseTask('Water the ferns every 3 days', [], from);
  assert.deepEqual([three.title, three.repeat, three.dueDate], ['Water the ferns', 'days:3', from]);
  assert.equal(parseTask('Team sync every other week', [], from).repeat, 'weeks:2');
  assert.equal(parseTask('Stretch every 1 day', [], from).repeat, 'daily');
  assert.equal(nextDue('2026-12-09', 'days:3', from), '2026-12-12');
  assert.equal(nextDue('2026-12-01', 'days:3', from), '2026-12-10');
  assert.equal(nextDue('2026-12-09', 'weeks:2', from), '2026-12-23');
  assert.deepEqual([repeatLabel('days:3'), repeatLabel('weekly')], ['Every 3 days', 'Every week']);
});

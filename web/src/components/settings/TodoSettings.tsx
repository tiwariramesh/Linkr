import { toast } from 'sonner';
import { SettingsGroup, SettingsRow } from '@/components/settings/SettingsLayout';
import { setTodoPrefs, useTodoPrefs, type TodoPrefs } from '@/lib/features';
import { durationLabel } from '@/lib/task-dates';
import { cn } from '@/lib/utils';

// How To-do plans: the working day every load meter is measured against, where weeks start, what
// counts as a quick task, and how soon "urgent" begins in the priority matrix.

const CAPACITIES = [120, 180, 240, 300, 360, 420, 480, 540, 600];
const QUICK = [2, 5, 10, 15, 30];
const URGENT = [0, 1, 2, 3, 5, 7];

async function save(patch: Partial<TodoPrefs>) {
  if (!(await setTodoPrefs(patch))) toast.error('Couldn’t save that. Try again.');
}

const field =
  'border-input bg-background h-8 min-w-36 rounded-md border px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30';

export function TodoSettings() {
  const prefs = useTodoPrefs();
  return (
    <>
      <SettingsGroup title="Planning" description="Saved to your account and used on every device.">
        <SettingsRow label="Working day" help="The time your daily load is measured against." htmlFor="todo-capacity">
          <select
            id="todo-capacity"
            className={cn(field, 'font-mono tabular-nums')}
            value={prefs.capacity}
            onChange={(event) => void save({ capacity: Number(event.target.value) })}
          >
            {(CAPACITIES.includes(prefs.capacity)
              ? CAPACITIES
              : [...CAPACITIES, prefs.capacity].sort((a, b) => a - b)
            ).map((minutes) => (
              <option key={minutes} value={minutes}>
                {durationLabel(minutes)}
              </option>
            ))}
          </select>
        </SettingsRow>
        <SettingsRow label="Week starts on" help="For the calendar and “next week”.">
          <div role="radiogroup" aria-label="Week starts on" className="bg-muted flex gap-0.5 rounded-lg p-0.5">
            {(
              [
                ['mon', 'Monday'],
                ['sun', 'Sunday'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={prefs.weekStart === value}
                onClick={() => void save({ weekStart: value })}
                className={cn(
                  'text-muted-foreground flex h-7 items-center rounded-md px-3 text-sm transition-colors duration-(--duration-fast) max-sm:h-10',
                  prefs.weekStart === value && 'bg-background text-foreground shadow-xs'
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </SettingsRow>
        <SettingsRow label="Quick task" help="Tasks up to this long go in Quick tasks on Today." htmlFor="todo-quick">
          <select
            id="todo-quick"
            className={field}
            value={prefs.quick}
            onChange={(event) => void save({ quick: Number(event.target.value) })}
          >
            {(QUICK.includes(prefs.quick) ? QUICK : [...QUICK, prefs.quick].sort((a, b) => a - b)).map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes} min or less
              </option>
            ))}
          </select>
        </SettingsRow>
        <SettingsRow
          label="Urgent means due within"
          help="Used by the priority matrix and the table."
          htmlFor="todo-urgent"
        >
          <select
            id="todo-urgent"
            className={field}
            value={prefs.urgentDays}
            onChange={(event) => void save({ urgentDays: Number(event.target.value) })}
          >
            {(URGENT.includes(prefs.urgentDays) ? URGENT : [...URGENT, prefs.urgentDays].sort((a, b) => a - b)).map(
              (days) => (
                <option key={days} value={days}>
                  {days === 0 ? 'Today' : days === 1 ? '1 day' : `${days} days`}
                </option>
              )
            )}
          </select>
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}

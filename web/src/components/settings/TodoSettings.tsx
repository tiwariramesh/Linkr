import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { Switch } from '@/components/ui/switch';
import { useStore } from '@/store/store';
import { SettingsGroup, SettingsRow } from '@/components/settings/SettingsLayout';
import { setNotifyPrefs, setTodoPrefs, useNotifyPrefs, useTodoPrefs, type TodoPrefs } from '@/lib/features';
import { FeatureRow } from '@/components/settings/SettingsSections';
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
  const notify = useNotifyPrefs();
  const lists = useStore(
    useShallow((state) => Object.values(state.taskLists).sort((a, b) => (a.position < b.position ? -1 : 1)))
  );
  return (
    <>
      <SettingsGroup>
        <FeatureRow name="todo" />
      </SettingsGroup>
      <SettingsGroup title="Planning">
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
      <SettingsGroup
        title="Notes and tasks"
        description="Type /task in a note to add a real task; ticking it in either place ticks both."
      >
        <SettingsRow
          label="Tasks written in a note go to"
          help="They also remember the note, and show in its folder's Tasks."
          htmlFor="todo-note-list"
        >
          <select
            id="todo-note-list"
            className={field}
            value={lists.some((list) => list.id === prefs.noteList) ? prefs.noteList : 'inbox'}
            onChange={(event) => void save({ noteList: event.target.value })}
          >
            <option value="inbox">Inbox</option>
            {lists.map((list) => (
              <option key={list.id} value={list.id}>
                {list.title}
              </option>
            ))}
          </select>
        </SettingsRow>
        <SettingsRow
          label="Turn [ ] in notes into tasks"
          help="A checklist line you write in a note becomes a real task when you move on from it. Its words are read like quick add."
          htmlFor="todo-checklist-tasks"
        >
          <Switch
            id="todo-checklist-tasks"
            checked={prefs.checklistTasks}
            onCheckedChange={(checked) => void save({ checklistTasks: checked })}
          />
        </SettingsRow>
        <SettingsRow
          label="Show today’s tasks in today’s note"
          help="New daily notes start with the day’s tasks, kept up to date."
          htmlFor="todo-daily-tasks"
        >
          <Switch
            id="todo-daily-tasks"
            checked={prefs.dailyTasks}
            onCheckedChange={(checked) => void save({ dailyTasks: checked })}
          />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title="Reviews">
        <SettingsRow
          label="Weekly review"
          help="A reminder on the first two days of the week, until last week’s review is done."
          htmlFor="todo-review-reminder"
        >
          <Switch
            id="todo-review-reminder"
            checked={notify.review}
            onCheckedChange={(checked) => void setNotifyPrefs({ review: checked })}
          />
        </SettingsRow>
        <SettingsRow
          label="Save reviews as notes"
          help="Finishing a review saves its report in Notes, under Reviews."
          htmlFor="todo-review-notes"
        >
          <Switch
            id="todo-review-notes"
            checked={prefs.reviewNotes}
            onCheckedChange={(checked) => void save({ reviewNotes: checked })}
          />
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}

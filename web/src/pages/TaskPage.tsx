import { Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { FocusCard } from '@/components/todo/FocusTimer';
import { TaskActivity } from '@/components/todo/TaskActivity';
import { TaskChecklist } from '@/components/todo/TaskChecklist';
import { AddLinkButton, LinkedCard, TaskLinkChip, taskTargets } from '@/components/todo/TaskLinks';
import { dueTone, PRIORITY_TEXT, TaskCheck } from '@/components/todo/TaskParts';
import { DateBadge, EstimateBadge, PersonAvatar, Pill, PriorityBadge, ProgressBadge } from '@/components/ui/badges';
import { Button } from '@/components/ui/button';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { navigateTo } from '@/lib/navigation';
import { todoPath } from '@/lib/places';
import { openTarget } from '@/lib/targets';
import { BASIC_REPEATS, dayLabel, durationLabel, repeatLabel, timeLabel, today } from '@/lib/task-dates';
import { checklistProgress, docOf, isLate, PRIORITY_LABEL } from '@/lib/tasks';
import type { Priority, Repeat, Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { memberName, useSpaceMembers } from '@/store/members';
import { useCanEdit, useStore } from '@/store/store';
import { deleteTask, removeLink, toggleTask, updateTask } from '@/store/tasks';

// One task, opened like a note: title, checklist, notes and what it links to on the left; its
// details and the notes that show it on the right.

export function TaskPage() {
  const { taskId, spaceId } = useParams();
  const task = useStore((state) => (taskId ? state.tasks[taskId] : undefined));
  const loading = useStore((state) => state.loading);
  const canEdit = useCanEdit();

  if (!task) {
    return (
      <div className="text-muted-foreground flex flex-1 items-center justify-center p-8 text-sm">
        {loading ? 'Loading…' : 'This task was deleted, or is in another space.'}
      </div>
    );
  }

  const day = today();
  const progress = checklistProgress(task);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto grid w-full max-w-5xl gap-8 p-4 pb-16 sm:p-8 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <div className="flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <TaskCheck
                task={task}
                onToggle={() => void toggleTask(task)}
                disabled={!canEdit}
                className="mt-1 size-[22px]"
              />
              <TitleField key={task.id} task={task} canEdit={canEdit} />
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pl-[34px]">
              {task.doneAt && (
                <Pill tone="ok" icon={ICONS.check}>
                  Done {new Date(task.doneAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                </Pill>
              )}
              {task.dueDate && (
                <DateBadge tone={dueTone(task, day, isLate(task, day)) ?? (task.dueDate <= day ? undefined : 'soon')}>
                  {dayLabel(task.dueDate, day)}
                  {task.dueTime && `, ${timeLabel(task.dueTime)}`}
                </DateBadge>
              )}
              {task.estimate && <EstimateBadge>{durationLabel(task.estimate)}</EstimateBadge>}
              {task.priority < 4 && <PriorityBadge priority={task.priority} />}
              {task.repeat && (
                <Pill tone="note" icon={ICONS.repeat}>
                  {repeatLabel(task.repeat)}
                </Pill>
              )}
              {progress.total > 0 && <ProgressBadge done={progress.done} total={progress.total} />}
            </div>
          </div>
          <TaskChecklist task={task} canEdit={canEdit} />
          <Linked task={task} canEdit={canEdit} />
          <section aria-label="Notes" className="flex flex-col gap-1.5">
            <h2 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">Notes</h2>
            <NotesField key={`notes-${task.id}`} task={task} canEdit={canEdit} />
          </section>
          <TaskActivity task={task} />
        </div>
        <aside className="flex flex-col gap-4">
          <Details task={task} canEdit={canEdit} />
          <FocusCard task={task} canEdit={canEdit} />
          <Backlinks task={task} />
          {canEdit && (
            <Button
              variant="ghost"
              className="text-muted-foreground hover:text-destructive justify-start"
              onClick={() => {
                void deleteTask(task.id);
                navigateTo(todoPath(spaceId!), { replace: true });
              }}
            >
              <Trash2 /> Delete task
            </Button>
          )}
        </aside>
      </div>
    </div>
  );
}

// "From Notes": the note it was written in, then what it links to, as cards; chips to remove links.
function Linked({ task, canEdit }: { task: Task; canEdit: boolean }) {
  const targets = taskTargets(task);
  if (!canEdit && targets.length === 0) return null;
  return (
    <section aria-label="Linked from Notes" className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h2 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">From Notes</h2>
        <span className="flex-1" />
        {canEdit && <AddLinkButton task={task} />}
      </div>
      {targets.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Link the notes, files or folders this task needs, so they open from here.
        </p>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            {targets.map((target) => (
              <LinkedCard key={target} target={target} from={target === task.source} />
            ))}
          </div>
          {canEdit && task.links.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {task.links.map((target) => (
                <TaskLinkChip key={target} target={target} onRemove={() => void removeLink(task, target)} />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

// Notes that show this task in a task block.
function Backlinks({ task }: { task: Task }) {
  const needle = `"taskId":"${task.id}"`;
  const items = useStore(
    useShallow((state) =>
      Object.values(state.items)
        .filter((item) => !item.deletedAt && item.body?.includes(needle))
        .map((item) => item.id)
    )
  );
  const folders = useStore(
    useShallow((state) =>
      Object.values(state.folders)
        .filter((folder) => !folder.deletedAt && folder.body?.includes(needle))
        .map((folder) => folder.id)
    )
  );
  const targets = useMemo(
    () =>
      [...items.map((id) => `item:${id}`), ...folders.map((id) => `folder:${id}`)].filter(
        (target) => target !== (task.source && docOf(task.source))
      ),
    [items, folders, task.source]
  );
  if (!targets.length) return null;
  return (
    <section aria-label="Shown in" className="bg-card flex flex-col gap-1 rounded-xl border p-4 shadow-xs">
      <h2 className="mb-1 text-sm font-semibold">Shown in</h2>
      {targets.map((target) => (
        <BacklinkRow key={target} target={target} />
      ))}
    </section>
  );
}

function BacklinkRow({ target }: { target: string }) {
  const title = useStore((state) => {
    const [kind, id] = target.split(':');
    return kind === 'item' ? state.items[id]?.title : state.folders[id]?.title;
  });
  return (
    <button
      type="button"
      onClick={(event) => openTarget(target, event)}
      className="hover:bg-muted -mx-2 flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm"
    >
      <span className="bg-note-soft text-note grid size-6 shrink-0 place-items-center rounded-md">
        <ICONS.note className="size-3.5" strokeWidth={ICON_STROKE} />
      </span>
      <span className="truncate">{title || 'Untitled'}</span>
    </button>
  );
}

// Saves when you leave the field or press Enter; typing alone never sends half a title.
function TitleField({ task, canEdit }: { task: Task; canEdit: boolean }) {
  const [draft, setDraft] = useState(task.title);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setDraft(task.title), [task.title]);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);
  const commit = () => {
    const next = draft.replace(/\s+/g, ' ').trim();
    if (next && next !== task.title) void updateTask(task.id, { title: next });
    else setDraft(task.title);
  };
  return (
    <h1 className="min-w-0 flex-1">
      <textarea
        ref={area}
        rows={1}
        value={draft}
        readOnly={!canEdit}
        maxLength={500}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === 'Escape') setDraft(task.title);
        }}
        aria-label="Task title"
        className={cn(
          'w-full resize-none overflow-hidden bg-transparent text-2xl leading-tight font-semibold tracking-tight outline-none',
          task.doneAt && 'text-muted-foreground line-through decoration-muted-foreground/50'
        )}
      />
    </h1>
  );
}

// Notes save a moment after you stop typing, and when you leave the field.
function NotesField({ task, canEdit }: { task: Task; canEdit: boolean }) {
  const [draft, setDraft] = useState(task.notes);
  const timer = useRef(0);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(task.notes);
  }, [task.notes]);
  const flush = (value: string) => {
    window.clearTimeout(timer.current);
    if (value !== useStore.getState().tasks[task.id]?.notes) void updateTask(task.id, { notes: value });
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!canEdit && !task.notes) return null;
  return (
    <textarea
      value={draft}
      readOnly={!canEdit}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        flush(draft);
      }}
      onChange={(event) => {
        const value = event.target.value;
        setDraft(value);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => flush(value), 800);
      }}
      placeholder="Anything worth remembering for this task"
      aria-label="Notes"
      className="placeholder:text-muted-foreground min-h-40 w-full resize-y rounded-lg bg-transparent py-1 text-[15px] leading-relaxed outline-none"
    />
  );
}

function Row({ label, children, htmlFor }: { label: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2 text-sm">
      <label htmlFor={htmlFor} className="text-muted-foreground">
        {label}
      </label>
      <div className="flex min-w-0 items-center gap-2">{children}</div>
    </div>
  );
}

const field =
  'border-input bg-background h-8 w-full min-w-0 rounded-md border px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-70';

function Details({ task, canEdit }: { task: Task; canEdit: boolean }) {
  const lists = useStore(
    useShallow((state) => Object.values(state.taskLists).sort((a, b) => (a.position < b.position ? -1 : 1)))
  );
  const day = today();
  const members = useSpaceMembers();
  const me = useStore((state) => state.user?.id);
  const assignee = members.find((member) => member.userId === task.assigneeId);
  const [estimate, setEstimate] = useState(task.estimate ? String(task.estimate) : '');
  useEffect(() => setEstimate(task.estimate ? String(task.estimate) : ''), [task.estimate]);
  const saveEstimate = () => {
    const minutes = Math.round(Number(estimate));
    const next = estimate.trim() && Number.isFinite(minutes) && minutes > 0 ? Math.min(minutes, 10_080) : null;
    if (next !== task.estimate) void updateTask(task.id, { estimate: next });
    else setEstimate(task.estimate ? String(task.estimate) : '');
  };

  return (
    <section aria-label="Details" className="bg-card flex flex-col gap-3 rounded-xl border p-4 shadow-xs">
      <h2 className="text-sm font-semibold">Details</h2>
      <Row label="List" htmlFor="task-list">
        <select
          id="task-list"
          className={field}
          disabled={!canEdit}
          value={task.listId ?? ''}
          onChange={(event) => void updateTask(task.id, { listId: event.target.value || null })}
        >
          <option value="">Inbox</option>
          {lists.map((list) => (
            <option key={list.id} value={list.id}>
              {list.title}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Due" htmlFor="task-date">
        <input
          id="task-date"
          type="date"
          className={field}
          disabled={!canEdit}
          value={task.dueDate ?? ''}
          onChange={(event) => void updateTask(task.id, { dueDate: event.target.value || null })}
        />
      </Row>
      <Row label="Time" htmlFor="task-time">
        <input
          id="task-time"
          type="time"
          className={field}
          disabled={!canEdit || !task.dueDate}
          title={task.dueDate ? undefined : 'Pick a day first'}
          value={task.dueTime ?? ''}
          onChange={(event) => void updateTask(task.id, { dueTime: event.target.value || null })}
        />
      </Row>
      <Row label="Priority" htmlFor="task-priority">
        <ICONS.flag className={cn('size-4 shrink-0', PRIORITY_TEXT[task.priority])} strokeWidth={ICON_STROKE} />
        <select
          id="task-priority"
          className={field}
          disabled={!canEdit}
          value={task.priority}
          onChange={(event) => void updateTask(task.id, { priority: Number(event.target.value) as Priority })}
        >
          {[1, 2, 3, 4].map((p) => (
            <option key={p} value={p}>
              P{p} {PRIORITY_LABEL[p]}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Estimate" htmlFor="task-estimate">
        <input
          id="task-estimate"
          type="number"
          inputMode="numeric"
          min={1}
          max={10080}
          className={cn(field, 'font-mono tabular-nums')}
          disabled={!canEdit}
          value={estimate}
          placeholder="—"
          onChange={(event) => setEstimate(event.target.value)}
          onBlur={saveEstimate}
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        />
        <span className="text-muted-foreground shrink-0 text-xs">min</span>
      </Row>
      {task.spent > 0 && (
        <Row label="Spent">
          <span className="font-mono text-sm tabular-nums">{durationLabel(task.spent)}</span>
          {task.estimate !== null && (
            <Pill tone={task.spent > task.estimate ? 'warn' : 'ok'} size="sm">
              {task.spent > task.estimate
                ? `${durationLabel(task.spent - task.estimate)} over`
                : task.spent === task.estimate
                  ? 'On estimate'
                  : `${durationLabel(task.estimate - task.spent)} left`}
            </Pill>
          )}
        </Row>
      )}
      <Row label="Reminder" htmlFor="task-remind">
        <input
          id="task-remind"
          type="time"
          className={field}
          disabled={!canEdit || !task.dueDate}
          title={task.dueDate ? 'When to be reminded on its day' : 'Pick a day first'}
          value={task.remindTime ?? ''}
          onChange={(event) => void updateTask(task.id, { remindTime: event.target.value || null })}
        />
      </Row>
      {members.length > 0 && (
        <Row label="Assigned to" htmlFor="task-assignee">
          {assignee && <PersonAvatar name={memberName(assignee)} />}
          <select
            id="task-assignee"
            className={field}
            disabled={!canEdit}
            value={task.assigneeId ?? ''}
            onChange={(event) => void updateTask(task.id, { assigneeId: event.target.value || null })}
          >
            <option value="">Nobody</option>
            {members.map((member) => (
              <option key={member.userId} value={member.userId}>
                {memberName(member)}
                {member.userId === me ? ' (you)' : ''}
              </option>
            ))}
          </select>
        </Row>
      )}
      <Row label="Repeat" htmlFor="task-repeat">
        <ICONS.repeat className="text-muted-foreground size-4 shrink-0" strokeWidth={ICON_STROKE} />
        <select
          id="task-repeat"
          className={field}
          disabled={!canEdit}
          value={task.repeat ?? ''}
          onChange={(event) => {
            const repeat = (event.target.value || null) as Repeat | null;
            // A repeat moves on from a day: without one, it starts today.
            void updateTask(task.id, repeat && !task.dueDate ? { repeat, dueDate: day } : { repeat });
          }}
        >
          <option value="">Never</option>
          {repeatChoices(task.repeat).map((repeat) => (
            <option key={repeat} value={repeat}>
              {repeatLabel(repeat)}
            </option>
          ))}
        </select>
      </Row>
      <p className="text-muted-foreground border-t pt-3 text-xs">
        Added {new Date(task.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}
      </p>
    </section>
  );
}

// The repeat menu: the named repeats, a few common intervals, and the task's own if it's another.
function repeatChoices(current: Repeat | null): Repeat[] {
  const choices: Repeat[] = [...BASIC_REPEATS, 'days:2', 'days:3', 'weeks:2', 'weeks:4'];
  return current && !choices.includes(current) ? [...choices, current] : choices;
}

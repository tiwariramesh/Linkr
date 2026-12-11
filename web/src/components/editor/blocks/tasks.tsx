import { createReactBlockSpec } from '@blocknote/react';
import { useContext, useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { LinkContext } from '@/components/editor/linkContext';
import { NoteContext } from '@/components/editor/menus';
import { AddTask, type AddTaskHandle } from '@/components/todo/AddTask';
import { DueMeta, EstimateMeta, ListMeta, Meta, TaskCheck } from '@/components/todo/TaskParts';
import { TaskRow } from '@/components/todo/TaskRow';
import { Pill } from '@/components/ui/badges';
import { todoPrefs, useFeature } from '@/lib/features';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { linkHandlers } from '@/lib/navigation';
import { taskPath, todoPath } from '@/lib/places';
import { dayLabel, dayOf, durationLabel, today } from '@/lib/task-dates';
import { byDue, checklistProgress, isLate, isOpen, plannedMinutes } from '@/lib/tasks';
import type { Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';
import { toggleTask } from '@/store/tasks';

// Notes and tasks together (2.5). A task block in a note is a real task, in To-do too: ticking it
// in either place ticks both. "/task" starts one with the quick-add box ("tomorrow p1 #week 3"); it
// goes to the list chosen in Settings > To-do and remembers the note it was written in.
// A "due" block shows a day's tasks live, as today's note does.

// Where a task written in a note goes: the list from Settings > To-do, if it still exists.
function noteListId(): string | null {
  const choice = todoPrefs().noteList;
  return choice !== 'inbox' && useStore.getState().taskLists[choice] ? choice : null;
}

function TaskBlockView({
  taskId,
  onCreated,
  onCancel,
  editable,
}: {
  taskId: string;
  onCreated: (task: Task) => void;
  onCancel: () => void;
  editable: boolean;
}) {
  const note = useContext(NoteContext);
  const resolver = useContext(LinkContext);
  const task = useStore((state) => (taskId ? state.tasks[taskId] : undefined));
  const loading = useStore((state) => state.loading);
  const canEdit = useCanEdit();
  const day = today();
  const box = useRef<AddTaskHandle>(null);
  // The editor puts its cursor back after inserting a block; take the focus once it has.
  useEffect(() => {
    if (taskId || !editable) return;
    const timer = window.setTimeout(() => box.current?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, [taskId, editable]);

  // On a public page: the reader can't see the space's tasks.
  if (resolver) return <p className="text-muted-foreground my-1 text-sm italic">A task</p>;

  if (!taskId) {
    if (!editable) return null;
    return (
      <div className="my-1 w-full">
        <AddTask
          ref={box}
          compact
          autoFocus
          placeholder="Task: “Send the slides tomorrow 9:30 p1”"
          defaults={{ source: note.docKey ?? null, listId: noteListId() }}
          onCreated={onCreated}
          onClose={onCancel}
        />
      </div>
    );
  }

  if (!task) {
    return (
      <p className="text-muted-foreground my-1 flex items-center gap-2 text-sm">
        <ICONS.todo className="size-4" strokeWidth={ICON_STROKE} />
        {loading ? 'Loading…' : <span className="line-through">A task that was deleted</span>}
      </p>
    );
  }

  const to = taskPath(task.spaceId, task.id);
  const steps = checklistProgress(task);
  const done = !!task.doneAt;
  return (
    <div className="group/tb hover:bg-muted/40 my-0.5 flex w-full items-start gap-3 rounded-lg px-1.5 py-1.5">
      <TaskCheck task={task} onToggle={() => void toggleTask(task)} disabled={!canEdit} className="mt-[3px]" />
      <div className="min-w-0 flex-1">
        <Link
          to={to}
          {...linkHandlers(to)}
          className={cn(
            'decoration-muted-foreground/40 text-[15px] leading-6 hover:underline hover:underline-offset-2',
            done && 'text-muted-foreground line-through'
          )}
        >
          {task.title}
        </Link>
        {!done && (
          <div className="text-muted-foreground flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs">
            <DueMeta task={task} day={day} late={isLate(task, day)} />
            <EstimateMeta minutes={task.estimate} />
            {task.repeat && <Meta icon="repeat">Repeats</Meta>}
            {steps.total > 0 && (
              <Meta icon="checklist">
                <span className="font-mono tabular-nums">
                  {steps.done}/{steps.total}
                </span>
              </Meta>
            )}
            <BlockListMeta listId={task.listId} />
          </div>
        )}
      </div>
    </div>
  );
}

function BlockListMeta({ listId }: { listId: string | null }) {
  const list = useStore((state) => (listId ? state.taskLists[listId] : undefined));
  return list ? <ListMeta list={list} /> : null;
}

export const TaskBlock = createReactBlockSpec(
  { type: 'task', propSchema: { taskId: { default: '' } }, content: 'none' },
  {
    render: ({ block, editor }) => (
      <div contentEditable={false} className="bn-linkr-tasks w-full">
        <TaskBlockView
          taskId={block.props.taskId}
          editable={editor.isEditable}
          onCreated={(task) => {
            editor.updateBlock(block, { props: { taskId: task.id } });
            // The next task, ready to type, like the next line of a checklist.
            const [next] = editor.insertBlocks([{ type: 'task' }], block, 'after');
            if (next) editor.setTextCursorPosition(next, 'end');
          }}
          onCancel={() => {
            const [paragraph] = editor.insertBlocks([{ type: 'paragraph' } as never], block, 'after');
            editor.removeBlocks([block]);
            if (paragraph) editor.setTextCursorPosition(paragraph, 'start');
            editor.focus();
          }}
        />
      </div>
    ),
    toExternalHTML: ({ block }) => {
      const task = useStore.getState().tasks[block.props.taskId];
      return <p>{task ? `${task.doneAt ? '☑' : '☐'} ${task.title}` : ''}</p>;
    },
  }
);

// ---- A day's tasks, live ----

function DueTasksView({ date, editable }: { date: string; editable: boolean }) {
  const resolver = useContext(LinkContext);
  const day = today();
  const when = date || day;
  const tasks = useStore(
    useShallow((state) =>
      Object.values(state.tasks).filter(
        (task) =>
          task.dueDate === when ||
          // On today's date, what's overdue comes along.
          (when === day && isOpen(task) && !!task.dueDate && task.dueDate < day)
      )
    )
  );
  const spaceId = useStore((state) => state.spaceId);
  const todoOn = useFeature('todo');
  if (resolver) return <p className="text-muted-foreground my-1 text-sm italic">Tasks due {dayLabel(when)}</p>;
  if (!todoOn) return null;
  const open = tasks.filter(isOpen).sort(byDue);
  const done = tasks.filter((task) => !isOpen(task));
  const planned = plannedMinutes(open);
  const to = spaceId ? todoPath(spaceId) : '/';
  return (
    <div contentEditable={false} className="bn-linkr-tasks bg-card my-1.5 w-full rounded-xl border px-3 py-1">
      <div className="text-muted-foreground flex items-center gap-2 py-2 text-[13px]">
        <ICONS.sun className="size-4" strokeWidth={ICON_STROKE} />
        <span className="min-w-0 truncate">
          Due {when === day ? 'today' : dayLabel(when, day).toLowerCase()}, live from To-do
        </span>
        {planned > 0 && (
          <Pill tone="muted" size="sm" icon={ICONS.clock}>
            {durationLabel(planned)}
          </Pill>
        )}
        <span className="flex-1" />
        {when === day && (
          <Link
            to={to}
            {...linkHandlers(to)}
            className="text-foreground hover:bg-muted flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium"
          >
            Open Today <ICONS.forward className="size-3" strokeWidth={ICON_STROKE} />
          </Link>
        )}
      </div>
      <div className="flex flex-col">
        {open.map((task) => (
          <TaskRow key={task.id} task={task} day={day} showDay={when !== day || task.dueDate !== day} />
        ))}
        {done.map((task) => (
          <TaskRow key={task.id} task={task} day={day} />
        ))}
        {tasks.length === 0 && <p className="text-muted-foreground px-2 py-2 text-sm">Nothing due.</p>}
      </div>
      {editable && (
        <div className="pt-1 pb-2">
          <AddTask compact defaults={{ dueDate: when }} placeholder={`Add a task for ${dayLabel(when, day)}`} />
        </div>
      )}
    </div>
  );
}

export const DueTasksBlock = createReactBlockSpec(
  { type: 'dueTasks', propSchema: { date: { default: '' } }, content: 'none' },
  {
    render: ({ block, editor }) => <DueTasksView date={block.props.date} editable={editor.isEditable} />,
    toExternalHTML: ({ block }) => <p>Tasks due {block.props.date || 'today'}</p>,
  }
);

// The first To-do build (2.0) wrote task blocks as "taskRef"; they show the same way.
export const TaskRefBlock = createReactBlockSpec(
  { type: 'taskRef', propSchema: { taskId: { default: '' } }, content: 'none' },
  {
    render: ({ block, editor }) => (
      <div contentEditable={false} className="bn-linkr-tasks w-full">
        <TaskBlockView
          taskId={block.props.taskId}
          editable={editor.isEditable}
          onCreated={() => {}}
          onCancel={() => {}}
        />
      </div>
    ),
    toExternalHTML: ({ block }) => {
      const task = useStore.getState().tasks[block.props.taskId];
      return <p>{task ? `${task.doneAt ? '☑' : '☐'} ${task.title}` : ''}</p>;
    },
  }
);

// ---- What got done on a day (2.11) ----

// The evening log of today's note: tasks finished on the day, each linked to its task, with the
// estimated time they add up to. Fills in as tasks are ticked.
function DoneTasksView({ date }: { date: string }) {
  const resolver = useContext(LinkContext);
  const todoOn = useFeature('todo');
  const day = today();
  const when = date || day;
  const tasks = useStore(
    useShallow((state) =>
      Object.values(state.tasks)
        .filter((task) => task.doneAt && dayOf(new Date(task.doneAt)) === when)
        .sort((a, b) => (a.doneAt! < b.doneAt! ? -1 : 1))
    )
  );
  if (resolver) return <p className="text-muted-foreground my-1 text-sm italic">Tasks done on {dayLabel(when)}</p>;
  if (!todoOn) return null;
  const minutes = plannedMinutes(tasks);
  return (
    <div contentEditable={false} className="bn-linkr-tasks bg-card my-1.5 w-full rounded-xl border px-3 py-1">
      <div className="text-muted-foreground flex items-center gap-2 py-2 text-[13px]">
        <ICONS.check className="text-ok size-4" strokeWidth={ICON_STROKE} />
        <span className="min-w-0 truncate">
          Done {when === day ? 'today' : dayLabel(when, day).toLowerCase()}
          {tasks.length ? `, ${tasks.length === 1 ? '1 task' : `${tasks.length} tasks`}` : ''}
        </span>
        {minutes > 0 && (
          <Pill tone="ok" size="sm" icon={ICONS.clock}>
            {durationLabel(minutes)}
          </Pill>
        )}
      </div>
      {tasks.length === 0 ? (
        <p className="text-muted-foreground px-2 pb-2 text-sm">
          {when === day ? 'Fills in as you finish tasks today.' : 'Nothing was finished that day.'}
        </p>
      ) : (
        <ul className="flex flex-col pb-1.5">
          {tasks.map((task) => {
            const to = taskPath(task.spaceId, task.id);
            return (
              <li key={task.id} className="flex items-center gap-2.5 px-1.5 py-1 text-sm">
                <span className="bg-ok grid size-4 shrink-0 place-items-center rounded-full text-white">
                  <ICONS.check className="size-2.5" strokeWidth={3} />
                </span>
                <Link to={to} {...linkHandlers(to)} className="min-w-0 flex-1 truncate">
                  {task.title}
                </Link>
                <span className="text-muted-foreground shrink-0 font-mono text-xs tabular-nums">
                  {new Date(task.doneAt!).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export const DoneTasksBlock = createReactBlockSpec(
  { type: 'doneTasks', propSchema: { date: { default: '' } }, content: 'none' },
  {
    render: ({ block }) => <DoneTasksView date={block.props.date} />,
    toExternalHTML: ({ block }) => <p>Tasks done on {block.props.date || 'the day'}</p>,
  }
);

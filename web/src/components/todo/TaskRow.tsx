import { Check, Inbox, Trash2 } from 'lucide-react';
import { Link } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { TaskLinkChips } from '@/components/todo/TaskLinks';
import {
  DueMeta,
  EstimateMeta,
  ListMeta,
  ListSwatch,
  Meta,
  PRIORITY_TEXT,
  TaskCheck,
} from '@/components/todo/TaskParts';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { linkHandlers } from '@/lib/navigation';
import { taskPath } from '@/lib/places';
import { addDays, REPEAT_LABEL, REPEAT_SHORT, timeLabel } from '@/lib/task-dates';
import { checklistProgress, isLate, PRIORITY_LABEL, weekStartOf } from '@/lib/tasks';
import { todoPrefs } from '@/lib/features';
import type { Priority, Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { PersonAvatar } from '@/components/ui/badges';
import { memberName, useSpaceMembers } from '@/store/members';
import { useCanEdit, useStore } from '@/store/store';
import { deleteTask, toggleTask, updateTask } from '@/store/tasks';

export function TaskRow({
  task,
  day,
  showList = true,
  showDay = true,
}: {
  task: Task;
  day: string;
  showList?: boolean;
  showDay?: boolean;
}) {
  const canEdit = useCanEdit();
  const list = useStore((state) => (task.listId ? state.taskLists[task.listId] : undefined));
  const done = !!task.doneAt;
  const late = isLate(task, day);
  const to = taskPath(task.spaceId, task.id);
  const steps = checklistProgress(task);
  const linked = task.links.length > 0 || !!task.source;
  const hasMeta = !!(
    task.dueDate ||
    task.estimate ||
    (showList && list) ||
    task.notes.trim() ||
    task.repeat ||
    task.remindTime ||
    steps.total ||
    linked
  );

  return (
    <div className="group/task hover:bg-muted/50 relative flex items-start gap-3 rounded-lg px-2 py-2.5 transition-colors duration-(--duration-fast) max-md:py-3">
      <TaskCheck task={task} onToggle={() => void toggleTask(task)} disabled={!canEdit} className="mt-px" />
      <Link
        to={to}
        {...linkHandlers(to)}
        className="min-w-0 flex-1 outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
      >
        <p
          className={cn(
            'text-sm leading-5 text-pretty',
            done && 'text-muted-foreground line-through decoration-muted-foreground/60'
          )}
        >
          {task.title}
        </p>
        {hasMeta && !done && (
          <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs">
            <DueMeta task={task} day={day} late={late} showDay={showDay} />
            <EstimateMeta minutes={task.estimate} />
            {task.remindTime && (
              <Meta icon="bell" title="Reminder">
                {timeLabel(task.remindTime)}
              </Meta>
            )}
            {task.repeat && (
              <Meta icon="repeat" title={REPEAT_LABEL[task.repeat]}>
                {REPEAT_SHORT[task.repeat]}
              </Meta>
            )}
            {steps.total > 0 && (
              <Meta icon="checklist" title="Checklist">
                <span className="font-mono tabular-nums">
                  {steps.done}/{steps.total}
                </span>
              </Meta>
            )}
            {linked && <TaskLinkChips task={task} />}
            {task.notes.trim() && !linked && (
              <span className="max-w-64 truncate">{task.notes.trim().split('\n')[0]}</span>
            )}
            {showList && <ListMeta list={list} />}
          </div>
        )}
      </Link>
      {task.assigneeId && <Assignee userId={task.assigneeId} />}
      {canEdit && <TaskMenu task={task} day={day} />}
    </div>
  );
}

// Quick changes without opening the task.
export function TaskMenu({ task, day }: { task: Task; day: string }) {
  const lists = useStore(
    useShallow((state) => Object.values(state.taskLists).sort((a, b) => (a.position < b.position ? -1 : 1)))
  );
  const moveDay = (dueDate: string | null) => void updateTask(task.id, { dueDate });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground relative z-10 -my-0.5 opacity-0 group-hover/task:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 max-md:opacity-100"
          aria-label={`More for “${task.title}”`}
        >
          <ICONS.more strokeWidth={ICON_STROKE} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">Due</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => moveDay(day)}>
          <ICONS.sun strokeWidth={ICON_STROKE} /> Today
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => moveDay(addDays(day, 1))}>
          <ICONS.today strokeWidth={ICON_STROKE} /> Tomorrow
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => moveDay(weekStartOf(addDays(day, 7), todoPrefs().weekStart))}>
          <ICONS.upcoming strokeWidth={ICON_STROKE} /> Next week
        </DropdownMenuItem>
        {task.dueDate && <DropdownMenuItem onSelect={() => moveDay(null)}>No date</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <ICONS.flag strokeWidth={ICON_STROKE} /> Priority
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {([1, 2, 3, 4] as Priority[]).map((priority) => (
              <DropdownMenuItem key={priority} onSelect={() => void updateTask(task.id, { priority })}>
                <ICONS.flag className={PRIORITY_TEXT[priority]} strokeWidth={ICON_STROKE} />P{priority}{' '}
                {PRIORITY_LABEL[priority]}
                {task.priority === priority && <Check className="ml-auto" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <ICONS.allTasks strokeWidth={ICON_STROKE} /> Move to list
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-72 w-52 overflow-y-auto">
            <DropdownMenuItem onSelect={() => void updateTask(task.id, { listId: null })}>
              <Inbox /> Inbox
              {task.listId === null && <Check className="ml-auto" />}
            </DropdownMenuItem>
            {lists.map((list) => (
              <DropdownMenuItem key={list.id} onSelect={() => void updateTask(task.id, { listId: list.id })}>
                <ListSwatch color={list.color} className="mx-[3px]" />
                <span className="truncate">{list.title}</span>
                {task.listId === list.id && <Check className="ml-auto" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => void deleteTask(task.id)}>
          <Trash2 /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Who the task is given to, as a small avatar beside the title (shared spaces).
function Assignee({ userId }: { userId: string }) {
  const members = useSpaceMembers();
  const member = members.find((m) => m.userId === userId);
  if (!member) return null;
  return <PersonAvatar name={memberName(member)} size={20} className="relative z-10 mt-px" />;
}

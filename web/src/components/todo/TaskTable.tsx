import { ArrowDown, ArrowUp, Check, ChevronDown, Inbox, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { confirmAction } from '@/components/ConfirmHost';
import { ListFilter } from '@/components/todo/ListFilter';
import { DueMeta, ListMeta, ListSwatch, PRIORITY_TEXT, TaskCheck } from '@/components/todo/TaskParts';
import { TaskMenu } from '@/components/todo/TaskRow';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { useTodoPrefs } from '@/lib/features';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { linkHandlers } from '@/lib/navigation';
import { taskPath } from '@/lib/places';
import { addDays, durationLabel } from '@/lib/task-dates';
import { byDue, isLate, isOpen, PRIORITY_LABEL, quadrantOf, QUADRANTS, type Quadrant } from '@/lib/tasks';
import type { Priority, Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';
import { deleteTasks, toggleTask, updateTasks } from '@/store/tasks';

// Every task as a table, for bulk work: search and filter, select rows, then tick, reschedule, move
// or delete them together.

type SortKey = 'title' | 'due' | 'matrix' | 'estimate';
const QUADRANT_ORDER: Record<Quadrant, number> = { do: 0, schedule: 1, delegate: 2, later: 3 };
const QUADRANT_TONE: Record<Quadrant, string> = {
  do: 'bg-red-500/10 text-red-700 dark:text-red-400',
  schedule: 'bg-blue-500/10 text-blue-700 dark:text-blue-400',
  delegate: 'bg-orange-500/10 text-orange-700 dark:text-orange-400',
  later: 'bg-muted text-muted-foreground',
};
const PAGE_SIZES = [25, 50, 100];

export function TaskTable({ day }: { day: string }) {
  const canEdit = useCanEdit();
  const { urgentDays } = useTodoPrefs();
  const all = useStore(useShallow((state) => Object.values(state.tasks)));
  const lists = useStore((state) => state.taskLists);
  const [query, setQuery] = useState('');
  const [listFilter, setListFilter] = useState('all');
  const [priorities, setPriorities] = useState<Priority[]>([]);
  const [showDone, setShowDone] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'due', desc: false });
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const rows = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = all.filter(
      (task) =>
        (showDone || isOpen(task)) &&
        (listFilter === 'all' || (listFilter === 'inbox' ? !task.listId : task.listId === listFilter)) &&
        (priorities.length === 0 || priorities.includes(task.priority)) &&
        words.every((word) => `${task.title} ${task.notes}`.toLowerCase().includes(word))
    );
    const compare: Record<SortKey, (a: Task, b: Task) => number> = {
      title: (a, b) => a.title.localeCompare(b.title),
      due: byDue,
      matrix: (a, b) =>
        QUADRANT_ORDER[quadrantOf(a, day, urgentDays)] - QUADRANT_ORDER[quadrantOf(b, day, urgentDays)] || byDue(a, b),
      estimate: (a, b) => (a.estimate ?? Infinity) - (b.estimate ?? Infinity) || byDue(a, b),
    };
    const sorted = shown.sort(compare[sort.key]);
    return sort.desc ? sorted.reverse() : sorted;
  }, [all, query, listFilter, priorities, showDone, sort, day, urgentDays]);

  // Back to the first page when the filters change; drop selected rows that are gone.
  useEffect(() => setPage(0), [query, listFilter, priorities, showDone, pageSize]);
  useEffect(() => {
    setSelected((current) => {
      const ids = new Set(all.map((task) => task.id));
      const next = new Set([...current].filter((id) => ids.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [all]);

  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages - 1);
  const visible = rows.slice(current * pageSize, current * pageSize + pageSize);
  const allOnPage = visible.length > 0 && visible.every((task) => selected.has(task.id));
  const ids = [...selected];

  const toggleRow = (id: string) =>
    setSelected((now) => {
      const next = new Set(now);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const togglePage = () =>
    setSelected((now) => {
      const next = new Set(now);
      for (const task of visible) {
        if (allOnPage) next.delete(task.id);
        else next.add(task.id);
      }
      return next;
    });
  const removeSelected = async () => {
    const ok = await confirmAction({
      title: ids.length === 1 ? 'Delete this task?' : `Delete ${ids.length} tasks?`,
      description: 'You can undo this straight after.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (ok) {
      void deleteTasks(ids);
      setSelected(new Set());
    }
  };

  const header = (key: SortKey, label: string, className?: string) => (
    <th
      scope="col"
      className={cn('h-10 px-3 text-left font-medium whitespace-nowrap', className)}
      aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : undefined}
    >
      <button
        type="button"
        onClick={() => setSort((now) => ({ key, desc: now.key === key ? !now.desc : false }))}
        className="hover:text-foreground -mx-1 inline-flex items-center gap-1 rounded px-1"
      >
        {label}
        {sort.key === key && (sort.desc ? <ArrowDown className="size-3.5" /> : <ArrowUp className="size-3.5" />)}
      </button>
    </th>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="border-input focus-within:border-ring focus-within:ring-ring/30 flex h-8 w-60 max-w-full items-center gap-2 rounded-lg border px-2.5 focus-within:ring-3">
          <ICONS.search className="text-muted-foreground size-4" strokeWidth={ICON_STROKE} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter tasks…"
            aria-label="Filter tasks"
            className="placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear the filter"
              className="text-muted-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </label>
        <ListFilter value={listFilter} onChange={setListFilter} />
        <PriorityFilter value={priorities} onChange={setPriorities} />
        <label className="text-muted-foreground ml-auto flex items-center gap-2 text-sm">
          <Switch checked={showDone} onCheckedChange={setShowDone} />
          Show completed
        </label>
      </div>

      {canEdit && selected.size > 0 && (
        <div
          role="toolbar"
          aria-label="Selected tasks"
          className="bg-primary/5 border-primary/20 flex flex-wrap items-center gap-1.5 rounded-lg border px-2 py-1.5"
        >
          <span className="px-1.5 text-sm font-medium tabular-nums">{selected.size} selected</span>
          <Button size="sm" variant="ghost" onClick={() => void updateTasks(ids, { done: true })}>
            <Check /> Done
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void updateTasks(ids, { dueDate: day })}>
            <ICONS.sun strokeWidth={ICON_STROKE} /> Today
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void updateTasks(ids, { dueDate: addDays(day, 1) })}>
            <ICONS.today strokeWidth={ICON_STROKE} /> Tomorrow
          </Button>
          <MoveMenu onMove={(listId) => void updateTasks(ids, { listId })} />
          <Button size="sm" variant="ghost" className="hover:text-destructive" onClick={() => void removeSelected()}>
            <Trash2 /> Delete
          </Button>
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[760px] table-fixed border-collapse text-sm">
          <thead className="text-muted-foreground border-b">
            <tr>
              <th scope="col" className="h-10 w-10 px-3">
                {canEdit && (
                  <Box
                    checked={allOnPage}
                    onChange={togglePage}
                    label={allOnPage ? 'Unselect this page' : 'Select this page'}
                  />
                )}
              </th>
              {header('title', 'Task', 'w-[44%]')}
              <th scope="col" className="h-10 w-40 px-3 text-left font-medium">
                List
              </th>
              {header('matrix', 'Matrix', 'w-28')}
              {header('due', 'Due', 'w-44')}
              {header('estimate', 'Estimate', 'w-24 text-right [&>button]:flex-row-reverse')}
              <th scope="col" className="w-10">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((task) => {
              const quadrant = quadrantOf(task, day, urgentDays);
              const to = taskPath(task.spaceId, task.id);
              return (
                <tr
                  key={task.id}
                  className={cn('hover:bg-muted/50 border-b last:border-b-0', selected.has(task.id) && 'bg-primary/5')}
                >
                  <td className="h-12 px-3">
                    {canEdit && (
                      <Box
                        checked={selected.has(task.id)}
                        onChange={() => toggleRow(task.id)}
                        label={`Select “${task.title}”`}
                      />
                    )}
                  </td>
                  <td className="max-w-0 px-3">
                    <div className="flex items-center gap-2.5">
                      <TaskCheck
                        task={task}
                        onToggle={() => void toggleTask(task)}
                        disabled={!canEdit}
                        className="size-4"
                      />
                      <Link
                        to={to}
                        {...linkHandlers(to)}
                        className={cn('truncate hover:underline', task.doneAt && 'text-muted-foreground line-through')}
                      >
                        {task.title}
                      </Link>
                    </div>
                  </td>
                  <td className="max-w-40 px-3 text-xs">
                    {task.listId ? (
                      <ListMeta list={lists[task.listId]} />
                    ) : (
                      <span className="text-muted-foreground">Inbox</span>
                    )}
                  </td>
                  <td className="px-3">
                    {isOpen(task) && (
                      <span
                        className={cn(
                          'inline-flex h-5 items-center rounded-md px-1.5 text-[11px] font-medium whitespace-nowrap',
                          QUADRANT_TONE[quadrant]
                        )}
                      >
                        {QUADRANTS.find((q) => q.id === quadrant)!.title}
                      </span>
                    )}
                  </td>
                  <td className="text-muted-foreground px-3 text-xs whitespace-nowrap">
                    {task.dueDate ? (
                      <DueMeta task={task} day={day} late={isLate(task, day)} />
                    ) : (
                      <span className="opacity-60">None</span>
                    )}
                  </td>
                  <td className="px-3 text-right font-mono text-xs tabular-nums">
                    {task.estimate ? durationLabel(task.estimate) : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-1">{canEdit && <TaskMenu task={task} day={day} />}</td>
                </tr>
              );
            })}
            {visible.length === 0 && (
              <tr>
                <td colSpan={7} className="text-muted-foreground h-28 text-center text-sm">
                  {all.length === 0 ? 'No tasks yet. Add one above.' : 'No tasks match these filters.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="text-muted-foreground flex flex-wrap items-center gap-3 text-sm">
        <span className="flex-1 tabular-nums">
          {rows.length === 1 ? '1 task' : `${rows.length} tasks`}
          {selected.size > 0 && `, ${selected.size} selected`}
        </span>
        <label className="flex items-center gap-2">
          Rows per page
          <select
            value={pageSize}
            onChange={(event) => setPageSize(Number(event.target.value))}
            className="border-input bg-background h-8 rounded-md border px-2 text-sm"
          >
            {PAGE_SIZES.map((size) => (
              <option key={size}>{size}</option>
            ))}
          </select>
        </label>
        <span className="tabular-nums">
          Page {current + 1} of {pages}
        </span>
        <Button
          variant="outline"
          size="icon-sm"
          disabled={current === 0}
          onClick={() => setPage(current - 1)}
          aria-label="Previous page"
        >
          <ICONS.back strokeWidth={ICON_STROKE} />
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          disabled={current >= pages - 1}
          onClick={() => setPage(current + 1)}
          aria-label="Next page"
        >
          <ICONS.forward strokeWidth={ICON_STROKE} />
        </Button>
      </div>
    </div>
  );
}

function Box({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={cn(
        'border-input flex size-4 items-center justify-center rounded-[5px] border-[1.5px] transition-colors duration-(--duration-fast)',
        checked && 'bg-primary border-primary text-primary-foreground'
      )}
    >
      {checked && <Check className="size-3" strokeWidth={3} />}
    </button>
  );
}

function PriorityFilter({ value, onChange }: { value: Priority[]; onChange: (value: Priority[]) => void }) {
  const label: ReactNode =
    value.length === 0
      ? 'Priority'
      : value.length === 1
        ? `P${value[0]} ${PRIORITY_LABEL[value[0]]}`
        : `${value.length} priorities`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="border-dashed">
          <ICONS.flag strokeWidth={ICON_STROKE} />
          {label}
          <ChevronDown className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        {([1, 2, 3, 4] as Priority[]).map((priority) => (
          <DropdownMenuCheckboxItem
            key={priority}
            checked={value.includes(priority)}
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={(on) => onChange(on ? [...value, priority].sort() : value.filter((p) => p !== priority))}
          >
            <ICONS.flag className={PRIORITY_TEXT[priority]} strokeWidth={ICON_STROKE} />P{priority}{' '}
            {PRIORITY_LABEL[priority]}
          </DropdownMenuCheckboxItem>
        ))}
        {value.length > 0 && (
          <DropdownMenuItem onSelect={() => onChange([])} className="text-muted-foreground">
            Clear
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MoveMenu({ onMove }: { onMove: (listId: string | null) => void }) {
  const lists = useStore(
    useShallow((state) => Object.values(state.taskLists).sort((a, b) => (a.position < b.position ? -1 : 1)))
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="ghost">
          <ICONS.allTasks strokeWidth={ICON_STROKE} /> Move to
          <ChevronDown className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-72 w-52 overflow-y-auto">
        <DropdownMenuItem onSelect={() => onMove(null)}>
          <Inbox /> Inbox
        </DropdownMenuItem>
        {lists.map((list) => (
          <DropdownMenuItem key={list.id} onSelect={() => onMove(list.id)}>
            <ListSwatch color={list.color} className="mx-[3px]" />
            <span className="truncate">{list.title}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

import { useEffect, useMemo, type ReactNode } from 'react';
import { NavLink } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { ListSwatch } from '@/components/todo/TaskParts';
import { Button } from '@/components/ui/button';
import { useFeature } from '@/lib/features';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { linkHandlers, navigateTo } from '@/lib/navigation';
import { isTodoPlace, parsePlace, taskListPath, todoPath } from '@/lib/places';
import { addDays, today } from '@/lib/task-dates';
import { isOpen } from '@/lib/tasks';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';
import { createTaskList } from '@/store/tasks';
import { setMobileNav } from '@/store/ui';
import { useWorkspace } from '@/store/workspace';

// To-do mode and Notes mode share one sidebar: the switch at the top picks which places it lists.
// The mode is simply where you are: a To-do page means To-do mode.

// The page in the pane being worked in.
export function useFocusedPath() {
  return useWorkspace((state) => {
    const pane = state.panes[1] && state.focused === 1 ? state.panes[1] : state.panes[0];
    return pane?.tabs.find((tab) => tab.id === pane.activeId)?.path ?? '';
  });
}

export function useTodoMode() {
  const path = useFocusedPath();
  return isTodoPlace(parsePlace(path));
}

// Switching back returns to the page you were on in that mode, per space.
const LAST_KEY = 'linkr-last-mode-page';
function lastPages(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(LAST_KEY) ?? '{}');
  } catch {
    return {};
  }
}
function remember(key: string, path: string) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify({ ...lastPages(), [key]: path }));
  } catch {
    // storage blocked
  }
}

export function ModeSwitch({ spaceId }: { spaceId: string }) {
  const todoOn = useFeature('todo');
  const path = useFocusedPath();
  const todo = isTodoPlace(parsePlace(path));
  useEffect(() => {
    if (parsePlace(path)?.spaceId === spaceId) remember(`${spaceId}:${todo ? 'todo' : 'notes'}`, path);
  }, [path, spaceId, todo]);
  if (!todoOn && !todo) return null;

  const go = (mode: 'todo' | 'notes') => {
    if ((mode === 'todo') === todo) return;
    const last = lastPages()[`${spaceId}:${mode}`];
    navigateTo(last ?? (mode === 'todo' ? todoPath(spaceId) : `/s/${spaceId}`));
    setMobileNav(false);
  };
  const option = (mode: 'todo' | 'notes', label: string, icon: ReactNode) => {
    const on = (mode === 'todo') === todo;
    return (
      <button
        type="button"
        aria-pressed={on}
        onClick={() => go(mode)}
        className={cn(
          'flex h-7 items-center justify-center gap-1.5 rounded-md text-[13px] font-medium transition-[color,background-color,box-shadow] duration-(--duration-fast) max-md:h-9',
          on
            ? 'bg-background text-foreground shadow-xs ring-1 ring-border'
            : 'text-muted-foreground hover:text-foreground'
        )}
      >
        {icon}
        {label}
      </button>
    );
  };
  return (
    <div
      role="group"
      aria-label="Mode"
      className="bg-sidebar-accent/70 mb-1.5 grid grid-cols-2 gap-0.5 rounded-lg p-0.5"
    >
      {option('todo', 'To-do', <ICONS.todo className="size-3.5" strokeWidth={ICON_STROKE} />)}
      {option('notes', 'Notes', <ICONS.note className="size-3.5" strokeWidth={ICON_STROKE} />)}
    </div>
  );
}

function Place({
  to,
  icon,
  label,
  count,
  end,
  tone,
}: {
  to: string;
  icon: ReactNode;
  label: string;
  count?: number;
  end?: boolean;
  tone?: 'late';
}) {
  return (
    <NavLink
      to={to}
      end={end}
      {...linkHandlers(to, () => setMobileNav(false))}
      className={({ isActive }) =>
        cn(
          'flex h-8 items-center gap-2 rounded-md px-2 text-sm transition-colors duration-(--duration-fast) max-md:h-10',
          isActive
            ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium [&>svg]:text-primary'
            : 'hover:bg-sidebar-accent/60'
        )
      }
    >
      {icon}
      <span className="flex-1 truncate">{label}</span>
      {count ? (
        <span
          className={cn(
            'text-xs tabular-nums',
            tone === 'late' ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'
          )}
        >
          {count}
        </span>
      ) : null}
    </NavLink>
  );
}

export function TodoPlaces({ spaceId }: { spaceId: string }) {
  const tasks = useStore(useShallow((state) => Object.values(state.tasks).filter(isOpen)));
  const day = today();
  const counts = useMemo(() => {
    const week = addDays(day, 6);
    return {
      today: tasks.filter((t) => t.dueDate && t.dueDate <= day).length,
      late: tasks.some((t) => t.dueDate && t.dueDate < day),
      upcoming: tasks.filter((t) => t.dueDate && t.dueDate >= day && t.dueDate <= week).length,
      all: tasks.length,
      inbox: tasks.filter((t) => !t.listId).length,
    };
  }, [tasks, day]);
  const icon = 'size-4 text-muted-foreground';
  return (
    <>
      <Place
        to={todoPath(spaceId)}
        end
        icon={<ICONS.sun className={icon} strokeWidth={ICON_STROKE} />}
        label="Today"
        count={counts.today}
        tone={counts.late ? 'late' : undefined}
      />
      <Place
        to={todoPath(spaceId, 'upcoming')}
        icon={<ICONS.upcoming className={icon} strokeWidth={ICON_STROKE} />}
        label="Next 7 days"
        count={counts.upcoming}
      />
      <Place
        to={todoPath(spaceId, 'all')}
        icon={<ICONS.allTasks className={icon} strokeWidth={ICON_STROKE} />}
        label="All tasks"
        count={counts.all}
      />
      <Place
        to={todoPath(spaceId, 'inbox')}
        icon={<ICONS.inbox className={icon} strokeWidth={ICON_STROKE} />}
        label="Inbox"
        count={counts.inbox}
      />
      <p className="text-muted-foreground mt-3 mb-1 px-2 text-xs font-medium">Views</p>
      <Place
        to={todoPath(spaceId, 'calendar')}
        icon={<ICONS.today className={icon} strokeWidth={ICON_STROKE} />}
        label="Calendar"
      />
      <Place
        to={todoPath(spaceId, 'matrix')}
        icon={<ICONS.matrix className={icon} strokeWidth={ICON_STROKE} />}
        label="Priority matrix"
      />
      <Place
        to={todoPath(spaceId, 'insights')}
        icon={<ICONS.insights className={icon} strokeWidth={ICON_STROKE} />}
        label="Insights"
      />
      <Place
        to={todoPath(spaceId, 'review')}
        icon={<ICONS.review className={icon} strokeWidth={ICON_STROKE} />}
        label="Weekly review"
      />
    </>
  );
}

export function TodoLists({ spaceId }: { spaceId: string }) {
  const canEdit = useCanEdit();
  const lists = useStore(
    useShallow((state) => Object.values(state.taskLists).sort((a, b) => (a.position < b.position ? -1 : 1)))
  );
  const openCounts = useStore(
    useShallow((state) => {
      const counts: Record<string, number> = {};
      for (const task of Object.values(state.tasks)) {
        if (task.listId && !task.doneAt) counts[task.listId] = (counts[task.listId] ?? 0) + 1;
      }
      return counts;
    })
  );
  const newList = async () => {
    const list = await createTaskList('Untitled list', 'blue');
    if (!list) return;
    setMobileNav(false);
    navigateTo(taskListPath(spaceId, list.id));
    // Straight into naming it.
    window.setTimeout(() => {
      const input = document.getElementById(`list-title-${list.id}`) as HTMLInputElement | null;
      input?.focus();
      input?.select();
    }, 120);
  };
  return (
    <>
      <div className="mt-2 mb-1 flex items-center justify-between px-2">
        <p className="text-muted-foreground text-xs font-medium">Lists</p>
        {canEdit && (
          <Button variant="ghost" size="icon-xs" onClick={newList} aria-label="New list" title="New list">
            <ICONS.plus strokeWidth={ICON_STROKE} />
          </Button>
        )}
      </div>
      {lists.map((list) => (
        <Place
          key={list.id}
          to={taskListPath(spaceId, list.id)}
          icon={<ListSwatch color={list.color} className="mx-[3px]" />}
          label={list.title}
          count={openCounts[list.id]}
        />
      ))}
      {lists.length === 0 && canEdit && (
        <button
          type="button"
          onClick={newList}
          className="text-muted-foreground hover:text-foreground flex items-center gap-1.5 px-2 py-1.5 text-xs"
        >
          <ICONS.plus className="size-3.5" strokeWidth={ICON_STROKE} /> New list
        </button>
      )}
    </>
  );
}

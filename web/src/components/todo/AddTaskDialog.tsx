import { Link2, X } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { LinkPicker, LoadBadge, PRIORITY_LABEL, RefChip } from '@/components/todo/parts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useTodoPrefs } from '@/lib/features';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { dayKey, dueLabel, formatDuration, parseQuickAdd } from '@/lib/tasks';
import type { TaskRef } from '@/lib/types';
import { useStore } from '@/store/store';
import { createTask } from '@/store/tasks';
import { useAddTask, type AddTaskDefaults } from '@/store/addTask';

// Adding a task: one line, read as you type. "Send slides tomorrow 9am p1 30m #Office" fills in
// the date, time, priority, estimate and list; Link adds a note, folder, file or link from Notes.

type Defaults = AddTaskDefaults;

export function AddTaskDialog() {
  const { open, defaults } = useAddTask();
  return (
    <Dialog open={open} onOpenChange={(value) => useAddTask.setState({ open: value })}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-xl" showCloseButton={false}>
        <DialogTitle className="sr-only">Add task</DialogTitle>
        <DialogDescription className="sr-only">
          Write the task. Dates, times, p1 to p4, durations like 30m and #list are picked up as you type.
        </DialogDescription>
        {open && <Composer defaults={defaults} onDone={() => useAddTask.setState({ open: false })} />}
      </DialogContent>
    </Dialog>
  );
}

function Composer({ defaults, onDone }: { defaults: Defaults; onDone: () => void }) {
  const lists = useStore(useShallow((state) => Object.values(state.taskLists)));
  const tasks = useStore((state) => state.tasks);
  const { dayMinutes } = useTodoPrefs();
  const [text, setText] = useState('');
  const [notes, setNotes] = useState('');
  const [links, setLinks] = useState<TaskRef[]>(defaults.links ?? []);
  // Chips the person removed: those words stay in the title instead.
  const [ignored, setIgnored] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const parsed = useMemo(() => parseQuickAdd(text, lists), [text, lists]);
  const use = (kind: string) => !ignored.includes(kind);
  const dueDate = use('date') && parsed.dueDate ? parsed.dueDate : (defaults.dueDate ?? null);
  const listId = use('list') && parsed.listId ? parsed.listId : (defaults.listId ?? null);
  const list = lists.find((l) => l.id === listId);
  const dayLoad = useMemo(() => {
    if (!dueDate) return null;
    return Object.values(tasks)
      .filter((task) => !task.doneAt && task.dueDate === dueDate)
      .reduce((sum, task) => sum + (task.durationMin ?? 0), use('duration') ? (parsed.durationMin ?? 0) : 0);
  }, [tasks, dueDate, parsed.durationMin, ignored]);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    // A removed chip puts its words back into the title.
    const title = ignored.length ? text.trim() : parsed.title || text.trim();
    if (!title || busy) return;
    setBusy(true);
    const task = await createTask({
      title,
      notes,
      listId,
      dueDate,
      dueTime: use('time') ? parsed.dueTime : null,
      priority: use('priority') && parsed.priority ? parsed.priority : 4,
      durationMin: use('duration') ? parsed.durationMin : null,
      links,
      source: defaults.source ?? null,
    });
    setBusy(false);
    if (task) {
      defaults.onCreated?.(task.id);
      onDone();
    }
  };

  const chip = (kind: string, label: string, icon: typeof ICONS.today) => (
    <Badge key={kind} variant="secondary" className="h-6 gap-1 pr-1 pl-2 font-medium">
      {(() => {
        const Icon = icon;
        return <Icon className="size-3" strokeWidth={ICON_STROKE} />;
      })()}
      {label}
      <button
        type="button"
        aria-label={`Ignore ${label}`}
        onClick={() => setIgnored((list) => [...list, kind])}
        className="text-muted-foreground hover:text-foreground rounded p-0.5"
      >
        <X className="size-3" />
      </button>
    </Badge>
  );

  return (
    <form onSubmit={submit}>
      <div className="px-5 pt-5">
        <input
          autoFocus
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Send the slides tomorrow 9am p1 30m #Office"
          aria-label="Task"
          className="placeholder:text-muted-foreground/60 w-full bg-transparent text-[17px] font-medium outline-none"
        />
        <textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Details (optional)"
          aria-label="Details"
          rows={2}
          className="placeholder:text-muted-foreground/60 text-muted-foreground mt-2 w-full resize-none bg-transparent text-sm outline-none"
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5 px-5 pb-4">
        {dueDate &&
          (use('date') && parsed.dueDate ? (
            chip('date', dueLabel({ dueDate, dueTime: use('time') ? parsed.dueTime : null }), ICONS.today)
          ) : (
            <Badge variant="secondary" className="h-6 gap-1 font-medium">
              <ICONS.today className="size-3" strokeWidth={ICON_STROKE} />
              {dueLabel({ dueDate, dueTime: null })}
            </Badge>
          ))}
        {use('priority') && parsed.priority && chip('priority', PRIORITY_LABEL[parsed.priority], ICONS.flag)}
        {use('duration') && parsed.durationMin && chip('duration', formatDuration(parsed.durationMin), ICONS.clock)}
        {list &&
          (use('list') && parsed.listId ? (
            chip('list', list.title, ICONS.outline)
          ) : (
            <Badge variant="secondary" className="h-6 gap-1.5 font-medium">
              <span className="size-2 rounded-[3px]" style={{ background: list.color ?? 'var(--color-primary)' }} />
              {list.title}
            </Badge>
          ))}
        {links.map((ref) => (
          <RefChip
            key={`${ref.kind}:${ref.id}`}
            target={ref}
            onRemove={() => setLinks((all) => all.filter((l) => !(l.kind === ref.kind && l.id === ref.id)))}
          />
        ))}
        <LinkPicker
          onPick={(ref) =>
            setLinks((all) => (all.some((l) => l.kind === ref.kind && l.id === ref.id) ? all : [...all, ref]))
          }
        >
          <Button type="button" variant="outline" size="sm" className="h-6 gap-1 border-dashed px-2 text-xs">
            <Link2 className="size-3" /> Link from Notes
          </Button>
        </LinkPicker>
      </div>
      <div className="bg-muted/40 flex flex-wrap items-center gap-2 border-t px-4 py-3">
        {dayLoad !== null ? (
          <span className="text-muted-foreground flex items-center gap-2 text-xs">
            {dueDate === dayKey(new Date()) ? 'Today' : dueLabel({ dueDate, dueTime: null })}
            <LoadBadge minutes={dayLoad} capacity={dayMinutes} />
          </span>
        ) : (
          <span className="text-muted-foreground text-xs">Try “tomorrow 9am”, “p1”, “30m” or “#list”.</span>
        )}
        <span className="flex-1" />
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy || !text.trim()}>
          Add task
        </Button>
      </div>
    </form>
  );
}

import { CornerDownLeft } from 'lucide-react';
import { forwardRef, useId, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { DueMeta, EstimateMeta, ListMeta, PriorityMeta } from '@/components/todo/TaskParts';
import { ICONS } from '@/lib/icons';
import { parseTask, today, type TokenKind } from '@/lib/task-dates';
import type { Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useStore } from '@/store/store';
import { createTask } from '@/store/tasks';

// Write a task the way you would say it: "Send the slides tomorrow 9:30 p1 15m #week 3". The day,
// time, priority, estimate and list are picked out as you type and shown tinted in place.

const TINT: Record<TokenKind, string> = {
  date: 'bg-blue-500/15',
  time: 'bg-blue-500/15',
  priority: 'bg-red-500/15',
  estimate: 'bg-emerald-500/15',
  list: 'bg-primary/15',
  repeat: 'bg-violet-500/15',
};

export type AddTaskHandle = { focus: () => void };

export const AddTask = forwardRef<
  AddTaskHandle,
  {
    // What a new task gets unless the words say otherwise; source is the note it is written in.
    defaults?: { dueDate?: string | null; listId?: string | null; source?: string | null };
    placeholder?: string;
    // A one-line box without the hint row, for board columns and calendar days.
    compact?: boolean;
    autoFocus?: boolean;
    // Escape on an empty box (to close what it sits in).
    onClose?: () => void;
    // Told about each task once it is saved (a task block in a note takes it).
    onCreated?: (task: Task) => void;
  }
>(function AddTask({ defaults = {}, placeholder = 'Add a task', compact = false, autoFocus, onClose, onCreated }, ref) {
  const hintId = useId();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus() }), []);
  const lists = useStore(useShallow((state) => Object.values(state.taskLists)));
  const day = today();
  const parsed = useMemo(() => parseTask(text, lists, day), [text, lists, day]);

  // What will be saved: what was typed, else the page's defaults.
  const preview: Task = {
    id: '',
    spaceId: '',
    title: parsed.title,
    notes: '',
    listId: parsed.listId ?? defaults.listId ?? null,
    priority: parsed.priority ?? 4,
    dueDate: parsed.dueDate ?? defaults.dueDate ?? null,
    dueTime: parsed.dueTime,
    estimate: parsed.estimate,
    doneAt: null,
    position: '',
    checklist: [],
    repeat: parsed.repeat,
    links: [],
    source: defaults.source ?? null,
    spent: 0,
    remindTime: null,
    assigneeId: null,
    createdBy: null,
    createdAt: '',
    updatedAt: '',
  };
  const list = useStore((state) => (preview.listId ? state.taskLists[preview.listId] : undefined));

  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const { title, listId, priority, dueDate, dueTime, estimate, repeat, source } = preview;
    setText('');
    const saved = await createTask({ title, listId, priority, dueDate, dueTime, estimate, repeat, source });
    if (saved) onCreated?.(saved);
    setBusy(false);
    // Put the words back if it didn't save, so nothing typed is lost.
    if (!saved) setText((current) => current || text);
    input.current?.focus();
  };

  // The tinted copy behind the input: the same text, with the recognised parts marked.
  const pieces: ReactNode[] = [];
  let at = 0;
  for (const token of parsed.tokens) {
    if (token.start > at) pieces.push(text.slice(at, token.start));
    pieces.push(
      <span key={token.start} className={cn('rounded-[4px] text-transparent', TINT[token.kind])}>
        {text.slice(token.start, token.end)}
      </span>
    );
    at = token.end;
  }
  pieces.push(text.slice(at));

  const understood = text.trim() && (parsed.tokens.length > 0 || defaults.dueDate || defaults.listId);

  return (
    <div
      className={cn(
        'bg-card focus-within:border-ring/60 focus-within:ring-ring/20 border shadow-xs transition-[border-color,box-shadow] duration-(--duration-fast) focus-within:ring-3',
        compact ? 'rounded-lg' : 'rounded-xl'
      )}
    >
      <div className={cn('flex items-center', compact ? 'gap-2 px-2' : 'gap-3 px-3')}>
        <ICONS.plus className={cn('text-primary shrink-0', compact ? 'size-4' : 'size-[18px]')} strokeWidth={2} />
        <div className="relative min-w-0 flex-1">
          <div
            ref={mirror}
            aria-hidden
            className={cn(
              'pointer-events-none absolute inset-0 overflow-hidden text-sm leading-5 whitespace-pre text-transparent',
              compact ? 'py-1.5' : 'py-3'
            )}
          >
            {pieces}
          </div>
          <input
            ref={input}
            value={text}
            disabled={busy && !text}
            onChange={(event) => setText(event.target.value)}
            onScroll={(event) => {
              if (mirror.current) mirror.current.scrollLeft = event.currentTarget.scrollLeft;
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void submit();
              } else if (event.key === 'Escape' && text) {
                event.stopPropagation();
                setText('');
              } else if (event.key === 'Escape' && onClose) {
                event.stopPropagation();
                onClose();
              }
            }}
            placeholder={placeholder}
            aria-label="New task"
            aria-describedby={compact ? undefined : hintId}
            autoFocus={autoFocus}
            className={cn(
              'placeholder:text-muted-foreground relative w-full bg-transparent text-sm leading-5 outline-none',
              compact ? 'py-1.5' : 'py-3'
            )}
          />
        </div>
        {text.trim() && !compact && (
          <kbd className="text-muted-foreground hidden shrink-0 items-center gap-1 text-xs sm:flex">
            <CornerDownLeft className="size-3.5" /> Add
          </kbd>
        )}
      </div>
      {!compact && (
        <div
          id={hintId}
          className="text-muted-foreground flex min-h-9 flex-wrap items-center gap-x-3.5 gap-y-1 border-t px-3 py-1.5 text-xs"
        >
          {understood ? (
            <>
              <DueMeta task={preview} day={day} late={false} />
              <PriorityMeta priority={preview.priority} />
              <EstimateMeta minutes={preview.estimate} />
              <ListMeta list={list} />
            </>
          ) : (
            <span>
              Try <span className="text-foreground">tomorrow 9:30</span>, <span className="text-foreground">p1</span>,{' '}
              <span className="text-foreground">15m</span> or <span className="text-foreground">#list</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
});

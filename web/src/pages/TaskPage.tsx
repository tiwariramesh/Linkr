import { FileText, Link2, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { LinkPicker, PRIORITY_LABEL, RefChip, TaskCheck } from '@/components/todo/parts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { itemPath } from '@/lib/items';
import { navigateTo } from '@/lib/navigation';
import { todoPath } from '@/lib/places';
import { dueLabel, formatDuration, isOverdue } from '@/lib/tasks';
import type { Task, TaskRef } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';
import { deleteTask, updateTask } from '@/store/tasks';

// A task on its own page, laid out like a note: title, checklist and what it links to on the left;
// its details as a card on the right.

const ESTIMATES = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240];
const CHECK_LINE = /^(\s*)- \[( |x|X)\] (.*)$/;

// "- [ ] thing" lines in the details, as a checklist that ticks back into the text.
function Checklist({ task, disabled }: { task: Task; disabled: boolean }) {
  const lines = task.notes.split('\n');
  const checks = lines.map((line, index) => ({ index, match: line.match(CHECK_LINE) })).filter((row) => row.match);
  if (!checks.length) return null;
  const done = checks.filter((row) => row.match![2].toLowerCase() === 'x').length;
  const toggle = (index: number) => {
    const next = [...lines];
    const m = next[index].match(CHECK_LINE)!;
    next[index] = `${m[1]}- [${m[2] === ' ' ? 'x' : ' '}] ${m[3]}`;
    void updateTask(task.id, { notes: next.join('\n') });
  };
  return (
    <section className="mt-8">
      <h2 className="text-muted-foreground mb-2 text-xs font-semibold tracking-wide uppercase">
        Checklist{' '}
        <span className="font-medium tracking-normal normal-case tabular-nums">
          {done} of {checks.length}
        </span>
      </h2>
      {checks.map(({ index, match }) => {
        const on = match![2].toLowerCase() === 'x';
        return (
          <label key={index} className="flex min-h-9 cursor-pointer items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={on}
              disabled={disabled}
              onChange={() => toggle(index)}
              className="accent-primary size-4"
            />
            <span className={cn(on && 'text-muted-foreground line-through')}>{match![3]}</span>
          </label>
        );
      })}
    </section>
  );
}

// The note a task links to, shown with its first lines so the task carries its context.
function LinkedNote({ target }: { target: TaskRef }) {
  const item = useStore((state) => (target.kind === 'item' ? state.items[target.id] : undefined));
  const folder = useStore((state) => (target.kind === 'folder' ? state.folders[target.id] : undefined));
  if (item && !item.deletedAt)
    return (
      <button
        type="button"
        onClick={() => navigateTo(itemPath(item))}
        className="hover:bg-muted/50 flex w-full gap-3 rounded-xl border p-3.5 text-left transition-colors"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">
          {item.kind === 'note' ? <FileText className="size-4" /> : <Link2 className="size-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-medium">{item.title || 'Untitled'}</span>
            <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
              {item.kind === 'note' ? 'Note' : item.file ? 'File' : 'Link'}
            </Badge>
          </span>
          {(item.notes || item.description) && (
            <span className="text-muted-foreground mt-1 line-clamp-3 block text-[13px] leading-relaxed">
              {(item.notes || item.description).slice(0, 400)}
            </span>
          )}
        </span>
      </button>
    );
  if (folder && !folder.deletedAt) return <RefChip target={target} />;
  return null;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-3 py-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function TaskPage() {
  const { taskId = '', spaceId = '' } = useParams();
  const task = useStore((state) => state.tasks[taskId]);
  const loading = useStore((state) => state.loading);
  const lists = useStore(
    useShallow((state) => Object.values(state.taskLists).sort((a, b) => a.position.localeCompare(b.position)))
  );
  const canEdit = useCanEdit();
  const [title, setTitle] = useState(task?.title ?? '');
  const [notes, setNotes] = useState(task?.notes ?? '');
  useEffect(() => setTitle(task?.title ?? ''), [task?.title]);
  useEffect(() => setNotes(task?.notes ?? ''), [task?.notes]);

  if (!task)
    return (
      <div className="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-3 p-10 text-sm">
        {loading ? 'Loading…' : 'This task was deleted.'}
        {!loading && (
          <Button variant="outline" size="sm" onClick={() => navigateTo(todoPath(spaceId))}>
            Back to Today
          </Button>
        )}
      </div>
    );

  const refs = [
    ...(task.source ? [task.source] : []),
    ...task.links.filter((l) => !(task.source && l.kind === task.source.kind && l.id === task.source.id)),
  ];
  const field = 'border-input h-8 w-full rounded-md border bg-transparent px-2 text-sm disabled:opacity-60';

  return (
    <div data-tab-scroll className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto grid w-full max-w-5xl gap-8 px-4 pt-7 pb-24 sm:px-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <main className="min-w-0">
          <div className="flex items-start gap-3">
            <TaskCheck task={task} className="mt-2.5 size-[22px]" />
            <textarea
              value={title}
              rows={1}
              readOnly={!canEdit}
              aria-label="Task title"
              onChange={(event) => setTitle(event.target.value.replace(/\n/g, ' '))}
              onBlur={() =>
                title.trim() && title.trim() !== task.title && void updateTask(task.id, { title: title.trim() })
              }
              onKeyDown={(event) => event.key === 'Enter' && (event.preventDefault(), event.currentTarget.blur())}
              className={cn(
                'field-sizing-content min-w-0 flex-1 resize-none bg-transparent text-[26px] leading-tight font-semibold tracking-tight outline-none',
                task.doneAt && 'text-muted-foreground line-through'
              )}
            />
          </div>
          <div className="mt-3 ml-[34px] flex flex-wrap gap-1.5">
            {task.dueDate && (
              <Badge
                variant="secondary"
                className={cn(
                  'gap-1',
                  isOverdue(task) && 'border-transparent bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                )}
              >
                <ICONS.today className="size-3" strokeWidth={ICON_STROKE} />
                {dueLabel(task)}
              </Badge>
            )}
            {task.durationMin && (
              <Badge variant="secondary" className="gap-1">
                <ICONS.clock className="size-3" strokeWidth={ICON_STROKE} />
                {formatDuration(task.durationMin)}
              </Badge>
            )}
            {task.priority < 4 && (
              <Badge variant="secondary" className="gap-1">
                <ICONS.flag className="size-3" strokeWidth={ICON_STROKE} />
                {PRIORITY_LABEL[task.priority]}
              </Badge>
            )}
            {task.doneAt && (
              <Badge
                variant="secondary"
                className="border-transparent bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                Done {new Date(task.doneAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
              </Badge>
            )}
          </div>

          <Checklist task={task} disabled={!canEdit} />

          <section className="mt-8">
            <h2 className="text-muted-foreground mb-2 text-xs font-semibold tracking-wide uppercase">Details</h2>
            <textarea
              value={notes}
              readOnly={!canEdit}
              onChange={(event) => setNotes(event.target.value)}
              onBlur={() => notes !== task.notes && void updateTask(task.id, { notes })}
              placeholder="Add details. Lines starting with “- [ ]” become a checklist."
              aria-label="Details"
              className="border-input placeholder:text-muted-foreground/70 field-sizing-content min-h-28 w-full resize-none rounded-lg border bg-transparent px-3 py-2.5 text-sm leading-relaxed outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </section>

          <section className="mt-8">
            <div className="mb-2 flex items-center gap-2">
              <h2 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">From Notes</h2>
              <span className="flex-1" />
              {canEdit && (
                <LinkPicker
                  onPick={(ref) =>
                    !task.links.some((l) => l.kind === ref.kind && l.id === ref.id) &&
                    void updateTask(task.id, { links: [...task.links, ref] })
                  }
                >
                  <Button variant="outline" size="sm" className="h-7 gap-1 border-dashed text-xs">
                    <Link2 className="size-3.5" /> Link a page
                  </Button>
                </LinkPicker>
              )}
            </div>
            {refs.length === 0 ? (
              <p className="text-muted-foreground rounded-xl border border-dashed px-4 py-5 text-sm">
                Link a note, folder, file or saved link so it’s here when you start the task.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {refs.map((ref) => (
                  <div key={`${ref.kind}:${ref.id}`} className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <LinkedNote target={ref} />
                    </div>
                    {canEdit && task.links.some((l) => l.kind === ref.kind && l.id === ref.id) && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Remove link"
                        onClick={() =>
                          void updateTask(task.id, {
                            links: task.links.filter((l) => !(l.kind === ref.kind && l.id === ref.id)),
                          })
                        }
                      >
                        <ICONS.close />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </main>

        <aside className="flex flex-col gap-3">
          <div className="bg-card rounded-xl border p-4">
            <h2 className="mb-2 text-sm font-semibold">Details</h2>
            <Row label="List">
              <Select
                disabled={!canEdit}
                value={task.listId ?? 'inbox'}
                onValueChange={(value) => void updateTask(task.id, { listId: value === 'inbox' ? null : value })}
              >
                <SelectTrigger size="sm" className="w-full" aria-label="List">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="inbox">Inbox</SelectItem>
                  {lists.map((list) => (
                    <SelectItem key={list.id} value={list.id}>
                      <span
                        className="size-2 rounded-[3px]"
                        style={{ background: list.color ?? 'var(--color-primary)' }}
                      />
                      {list.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Row>
            <Row label="Due">
              <input
                type="date"
                disabled={!canEdit}
                value={task.dueDate ?? ''}
                onChange={(event) =>
                  void updateTask(task.id, {
                    dueDate: event.target.value || null,
                    ...(event.target.value ? {} : { dueTime: null }),
                  })
                }
                className={field}
                aria-label="Due date"
              />
            </Row>
            <Row label="Time">
              <input
                type="time"
                disabled={!canEdit || !task.dueDate}
                value={task.dueTime ?? ''}
                onChange={(event) => void updateTask(task.id, { dueTime: event.target.value || null })}
                className={field}
                aria-label="Due time"
              />
            </Row>
            <Row label="Estimate">
              <Select
                disabled={!canEdit}
                value={String(task.durationMin ?? 0)}
                onValueChange={(value) => void updateTask(task.id, { durationMin: Number(value) || null })}
              >
                <SelectTrigger size="sm" className="w-full" aria-label="Estimate">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">None</SelectItem>
                  {[...new Set([...ESTIMATES, ...(task.durationMin ? [task.durationMin] : [])])]
                    .sort((a, b) => a - b)
                    .map((m) => (
                      <SelectItem key={m} value={String(m)}>
                        {formatDuration(m)}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </Row>
            <Row label="Priority">
              <Select
                disabled={!canEdit}
                value={String(task.priority)}
                onValueChange={(value) => void updateTask(task.id, { priority: Number(value) as Task['priority'] })}
              >
                <SelectTrigger size="sm" className="w-full" aria-label="Priority">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4].map((p) => (
                    <SelectItem key={p} value={String(p)}>
                      {PRIORITY_LABEL[p as 1]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Row>
            <Row label="Created">
              <span className="text-muted-foreground">
                {new Date(task.createdAt).toLocaleDateString(undefined, {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </span>
            </Row>
          </div>
          {canEdit && (
            <Button
              variant="ghost"
              className="text-muted-foreground hover:text-destructive justify-start"
              onClick={() => {
                void deleteTask(task.id);
                navigateTo(task.listId ? todoPath(task.spaceId, 'list', task.listId) : todoPath(task.spaceId));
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

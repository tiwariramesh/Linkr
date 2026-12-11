import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { ICONS, ICON_STROKE, type IconName } from '@/lib/icons';
import { docKeyOf, type Place } from '@/lib/places';
import { durationLabel, today } from '@/lib/task-dates';
import { loadTone, plannedMinutes } from '@/lib/tasks';
import { useTodoPrefs } from '@/lib/features';
import { itemsInFolder } from '@/lib/tree';
import { cn } from '@/lib/utils';
import { usePageInfo } from '@/components/workspace/BrowserBar';
import { useChrome } from '@/store/chrome';
import { useEditors } from '@/store/editors';
import { useSaveHealth, useStore } from '@/store/store';
import { useUploads } from '@/store/uploads';
import { useWorkspace } from '@/store/workspace';

// The bar along the foot of the app, on a ground of its own: facts about the page in the pane being
// worked in, packed to the right and filling leftwards (save status rightmost, then alerts and
// progress, then the page's kind and its counts). Counts come from the live editor, recounted a
// moment after typing stops; backlinks are asked for once per page.

type Counts = { words: number; characters: number; blocks: number; links: number; refs: number };

type Inline = { type: string; text?: string; content?: unknown; props?: { label?: string } };
type BlockLike = { content?: unknown; children?: BlockLike[] };

function countDocument(blocks: BlockLike[]): Counts {
  const counts: Counts = { words: 0, characters: 0, blocks: 0, links: 0, refs: 0 };
  const texts: string[] = [];
  const inline = (content: unknown) => {
    if (!Array.isArray(content)) return;
    for (const part of content as Inline[]) {
      if (part.type === 'text' && part.text) texts.push(part.text);
      else if (part.type === 'link') {
        counts.links++;
        inline(part.content);
      } else if (part.type === 'ref') {
        counts.refs++;
        if (part.props?.label) texts.push(part.props.label);
      } else if (part.props?.label) texts.push(part.props.label);
    }
  };
  const walk = (list: BlockLike[]) => {
    for (const block of list) {
      counts.blocks++;
      const content = block.content as { type?: string; rows?: { cells: unknown[] }[] } | unknown[] | undefined;
      if (Array.isArray(content)) inline(content);
      else if (content && content.type === 'tableContent')
        for (const row of content.rows ?? [])
          for (const cell of row.cells) inline(Array.isArray(cell) ? cell : (cell as { content?: unknown }).content);
      texts.push('\n');
      if (block.children?.length) walk(block.children);
    }
  };
  walk(blocks);
  const text = texts.join('');
  counts.characters = text.replace(/\n/g, '').length;
  counts.words = text.split(/\s+/).filter(Boolean).length;
  return counts;
}

// The live editor's counts, recounted 600ms after the last change (nothing re-renders per keystroke).
function useDocCounts(docKey: string | null): Counts | null {
  const entry = useEditors((state) => (docKey ? state.entries[docKey] : undefined));
  const [counts, setCounts] = useState<Counts | null>(null);
  useEffect(() => {
    if (!docKey || !entry) {
      setCounts(null);
      return;
    }
    const recount = () => setCounts(countDocument(entry.editor.document as BlockLike[]));
    recount();
    let timer = 0;
    let seen = useEditors.getState().version[docKey];
    const stop = useEditors.subscribe((state) => {
      if (state.version[docKey] === seen) return;
      seen = state.version[docKey];
      window.clearTimeout(timer);
      timer = window.setTimeout(recount, 600);
    });
    return () => {
      stop();
      window.clearTimeout(timer);
    };
  }, [docKey, entry]);
  return counts;
}

// How many notes link here: asked once when the page opens.
function useBacklinkCount(docKey: string | null): number | null {
  const [count, setCount] = useState<{ key: string; n: number } | null>(null);
  useEffect(() => {
    if (!docKey) return;
    const [kind, id] = docKey.split(':');
    let cancelled = false;
    api
      .get<{ links: unknown[]; mentions: unknown[] }>(`/notes/${kind}/${id}/backlinks`)
      .then((data) => !cancelled && setCount({ key: docKey, n: data.links.length }))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [docKey]);
  return count && count.key === docKey ? count.n : null;
}

// A link's reader copy: how many words (for the reading time). Cached per fetch of the page.
const readerWords = new Map<string, number | null>();
function useReaderWords(itemId: string | null, fetchKey: string): number | null {
  const key = itemId ? `${itemId}:${fetchKey}` : '';
  const [, bump] = useState(0);
  useEffect(() => {
    if (!itemId || readerWords.has(key)) return;
    readerWords.set(key, null);
    api
      .get<{ words: number }>(`/items/${itemId}/content`)
      .then((copy) => readerWords.set(key, copy.words))
      .catch(() => readerWords.set(key, null))
      .finally(() => bump((n) => n + 1));
  }, [itemId, key]);
  return key ? (readerWords.get(key) ?? null) : null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function Fact({
  icon,
  tone,
  children,
  title,
}: {
  icon?: IconName;
  tone?: 'ok' | 'warn' | 'bad';
  children: ReactNode;
  title?: string;
}) {
  const Icon = icon ? ICONS[icon] : null;
  return (
    <span
      title={title}
      className={cn(
        'flex shrink-0 items-center gap-1.5 whitespace-nowrap',
        tone === 'ok' && 'text-green-700 dark:text-green-400',
        tone === 'warn' && 'text-amber-700 dark:text-amber-400',
        tone === 'bad' && 'text-destructive'
      )}
    >
      {Icon && <Icon className="size-[13px] shrink-0" strokeWidth={ICON_STROKE} aria-hidden />}
      {children}
    </span>
  );
}

function SaveFact({ docKey, editable }: { docKey: string | null; editable: boolean }) {
  const status = useEditors((state) => (docKey ? state.status[docKey] : undefined));
  const failed = useSaveHealth((state) => state.failed);
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  if (!online)
    return (
      <Fact icon="alert" tone="warn">
        Offline
      </Fact>
    );
  if (failed)
    return (
      <Fact icon="alert" tone="bad">
        Couldn’t save
      </Fact>
    );
  if (!docKey || !editable) return null;
  if (status === 'editing') return <Fact>Saving…</Fact>;
  if (status === 'saved')
    return (
      <span key="saved" className="animate-in fade-in-0 flex duration-150">
        <Fact icon="saved" tone="ok">
          Saved
        </Fact>
      </span>
    );
  return null;
}

function Uploads() {
  const progress = useUploads((state) => state.progress);
  const values = Object.values(progress);
  if (values.length === 0) return null;
  const share = values.reduce((sum, value) => sum + value, 0) / values.length;
  const percent = Math.round(share * 100);
  return (
    <span className="flex shrink-0 items-center gap-2 whitespace-nowrap" role="status">
      {values.length === 1 ? 'Uploading a file' : `Uploading ${values.length} files`}
      <span className="bg-statusbar-border inline-flex h-1 w-28 overflow-hidden rounded-full">
        <span
          className="bg-primary h-full w-full origin-left rounded-full transition-transform duration-300 ease-out"
          style={{ transform: `scaleX(${share})` }}
        />
      </span>
      <span className="tabular-nums">{percent}%</span>
    </span>
  );
}

// To-do pages: what is due and how full the day is, or the open task's place.
function TodoStatus({ place }: { place: Extract<Place, { kind: 'todo' | 'taskList' | 'task' }> }) {
  const { capacity } = useTodoPrefs();
  const tasks = useStore((state) => state.tasks);
  const lists = useStore((state) => state.taskLists);
  const day = today();
  const open = Object.values(tasks).filter((task) => !task.doneAt);
  const due = open.filter((task) => task.dueDate === day);
  const late = open.filter((task) => task.dueDate && task.dueDate < day).length;
  const planned = plannedMinutes(due);
  const task = place.kind === 'task' ? tasks[place.taskId] : undefined;
  return (
    <footer
      aria-label="Status"
      className="bg-statusbar text-statusbar-foreground border-statusbar-border flex h-[30px] shrink-0 items-center justify-end gap-4 overflow-hidden border-t px-3 text-xs"
    >
      {task ? (
        <Fact icon="todo">
          {task.doneAt ? 'Done' : 'Task'} · {task.listId ? (lists[task.listId]?.title ?? 'List') : 'Inbox'}
        </Fact>
      ) : (
        <>
          {late > 0 && (
            <Fact icon="alert" tone="bad">
              {late} overdue
            </Fact>
          )}
          <Fact icon="todo">{due.length} due today</Fact>
          <Fact
            icon="clock"
            tone={loadTone(planned, capacity) === 'ok' ? undefined : loadTone(planned, capacity)}
            title="Estimated time of today's open tasks, against the working day"
          >
            {planned ? durationLabel(planned) : '0m'} of {durationLabel(capacity)}
          </Fact>
        </>
      )}
      <SaveFact docKey={null} editable={false} />
    </footer>
  );
}

export function StatusBar() {
  const path = useWorkspace((state) => {
    const pane = state.panes[1] && state.focused === 1 ? state.panes[1] : state.panes[0];
    return pane?.tabs.find((tab) => tab.id === pane.activeId)?.path ?? '';
  });
  const info = usePageInfo(path);
  const { item, folder, place, mode, canEdit } = info;
  const linkMode = useChrome((state) => (item ? state.linkModes[item.id] : undefined));
  // The editor on the page: a note, notes being written about a link, or session notes.
  const pageDoc =
    place?.kind === 'notes' || (place?.kind === 'item' && (item?.kind === 'note' || mode === 'write'))
      ? docKeyOf(path)
      : null;
  const counts = useDocCounts(pageDoc);
  const backlinks = useBacklinkCount(place?.kind === 'item' || place?.kind === 'notes' ? docKeyOf(path) : null);
  const highlights = useStore((state) =>
    item ? Object.values(state.highlights).filter((h) => h.itemId === item.id).length : 0
  );
  const readingLink = item?.kind === 'link' && mode === 'read';
  const words = useReaderWords(readingLink ? item.id : null, item ? `${item.fetchStatus}:${item.updatedAt}` : '');
  const items = useStore((state) => state.items);
  const inFolder = useMemo(
    () =>
      place?.kind === 'folder' || place?.kind === 'inbox' ? itemsInFolder(items, folder?.id ?? null, 'manual') : [],
    [items, place?.kind, folder?.id]
  );
  if (!place || place.kind === 'present') return null;
  if (place.kind === 'todo' || place.kind === 'taskList' || place.kind === 'task') return <TodoStatus place={place} />;

  const facts: ReactNode[] = [];
  let kind: ReactNode = null;
  const alerts: ReactNode[] = [];
  const where = folder?.title ?? 'Inbox';

  if (place.kind === 'item' && item) {
    if (counts) {
      if (backlinks !== null) facts.push(plural(backlinks, 'backlink'));
      facts.push(plural(counts.refs, 'ref'), plural(counts.links, 'link'), plural(counts.blocks, 'block'));
      facts.push(plural(counts.characters, 'character'), plural(counts.words, 'word'));
    } else {
      if (highlights > 0 || item.kind === 'link' || item.kind === 'pdf')
        facts.push(
          <Fact icon="highlight" key="h">
            {plural(highlights, 'highlight')}
          </Fact>
        );
      if (readingLink && words) {
        facts.push(`${Math.max(1, Math.round(words / 230))} min read`, plural(words, 'word'));
      }
      if (backlinks) facts.push(plural(backlinks, 'backlink'));
    }
    const kindLabel =
      item.kind === 'note'
        ? 'Note'
        : item.kind === 'link'
          ? mode === 'write'
            ? 'Notes on a link'
            : `Link · ${linkMode === 'live' ? 'Live page' : 'Reader copy'}`
          : item.kind === 'pdf'
            ? 'PDF'
            : item.kind === 'image'
              ? 'Image'
              : item.kind === 'video'
                ? 'Video'
                : 'File';
    kind = (
      <Fact icon={item.kind === 'note' ? 'note' : item.kind === 'link' ? 'link' : 'folder'}>
        {kindLabel}
        {item.kind === 'note' || mode === 'write' ? ` · ${where}` : ''}
      </Fact>
    );
    if (item.kind === 'link' && item.fetchStatus === 'failed')
      alerts.push(
        <Fact icon="alert" tone="warn" key="f">
          This page couldn’t be read
        </Fact>
      );
    if (item.kind === 'link' && item.fetchStatus === 'pending') alerts.push(<Fact key="p">Reading the page…</Fact>);
    if (item.kind === 'link' && item.fetchStatus === 'done' && !pageDoc)
      alerts.push(
        <Fact icon="check" tone="ok" key="d">
          Up to date
        </Fact>
      );
  } else if (place.kind === 'notes' && folder) {
    if (counts) {
      if (backlinks !== null) facts.push(plural(backlinks, 'backlink'));
      facts.push(plural(counts.refs, 'ref'), plural(counts.links, 'link'), plural(counts.blocks, 'block'));
      facts.push(plural(counts.characters, 'character'), plural(counts.words, 'word'));
    }
    kind = <Fact icon="note">Session notes · {folder.title}</Fact>;
  } else if (place.kind === 'folder' || place.kind === 'inbox') {
    const failed = inFolder.filter((i) => i.kind === 'link' && i.fetchStatus === 'failed').length;
    if (failed)
      alerts.push(
        <Fact icon="alert" tone="warn" key="f">
          {failed === 1 ? '1 link couldn’t be read' : `${failed} links couldn’t be read`}
        </Fact>
      );
    kind = (
      <Fact icon={place.kind === 'inbox' ? 'inbox' : 'folder'}>
        {place.kind === 'inbox' ? 'Inbox' : 'Folder'} · {plural(inFolder.length, 'item')}
      </Fact>
    );
  }

  return (
    <footer
      aria-label="Status"
      className="bg-statusbar text-statusbar-foreground border-statusbar-border flex h-[30px] shrink-0 items-center justify-end gap-4 overflow-hidden border-t px-3 text-xs"
    >
      {facts.map((fact, index) => (
        <span key={index} className="shrink-0 whitespace-nowrap tabular-nums">
          {fact}
        </span>
      ))}
      {kind}
      <Uploads />
      {alerts}
      <SaveFact docKey={pageDoc} editable={canEdit && mode === 'write'} />
    </footer>
  );
}

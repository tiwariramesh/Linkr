import { CornerDownLeft, Download, FileText, Link2, Loader2, PenLine, Plus, type LucideIcon } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { api } from '@/lib/api';
import { documentFormat } from '@/lib/document-files';
import { formatBytes } from '@/lib/format';
import { linkPageInNotes } from '@/lib/item-notes';
import { KIND_ICON } from '@/lib/items';
import { openTarget } from '@/lib/targets';
import { folderPath } from '@/lib/tree';
import type { Item } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';

// The cards beside a file or a link on its page: notes about it, the pages it links with, and
// details. Each is a card on the page's muted ground, as in the approved designs.

const ItemNotes = lazy(() => import('@/components/editor/Notes').then((m) => ({ default: m.ItemNotes })));

export function Card({
  icon: Icon,
  title,
  actions,
  children,
  className,
}: {
  icon?: LucideIcon;
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('bg-card text-card-foreground flex min-h-0 flex-col overflow-hidden rounded-xl border', className)}>
      {title && (
        <div className="border-border/60 flex h-[42px] shrink-0 items-center gap-2 border-b px-3">
          {Icon && <Icon className="text-muted-foreground size-4 shrink-0" />}
          <h2 className="truncate text-sm font-semibold">{title}</h2>
          {actions && <div className="ml-auto flex items-center">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

// The page with cards beside it: one column on phones, a 380px column of cards on wider screens.
export function WithCards({ main, cards }: { main: ReactNode; cards: ReactNode }) {
  return (
    <div className="bg-muted/50 flex h-full min-h-0 gap-3 p-3 max-lg:flex-col max-lg:overflow-y-auto">
      <div className="bg-card flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border max-lg:min-h-[60svh]">
        {main}
      </div>
      <aside className="flex min-h-0 shrink-0 flex-col gap-3 lg:w-[380px]" aria-label="About this page">
        {cards}
      </aside>
    </div>
  );
}

export function NotesCard({ item, title, placeholder }: { item: Item; title: string; placeholder: string }) {
  return (
    <Card icon={PenLine} title={title} className="min-h-[220px] flex-1">
      <Suspense>
        <ItemNotes item={item} register placeholder={placeholder} className="min-h-0 flex-1" />
      </Suspense>
    </Card>
  );
}

type Backlinks = { links: { docKind: 'item' | 'folder'; docId: string; title: string }[] };

// Pages this one links to (references in its notes) and pages that link here.
export function LinkedPagesCard({ item }: { item: Item }) {
  const items = useStore((state) => state.items);
  const folders = useStore((state) => state.folders);
  const canEdit = useCanEdit();
  const [backlinks, setBacklinks] = useState<Backlinks['links']>([]);
  useEffect(() => {
    let live = true;
    api
      .get<Backlinks>(`/notes/item/${item.id}/backlinks`)
      .then((data) => live && setBacklinks(data.links))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [item.id, item.updatedAt]);

  const outgoing = useMemo(() => refsIn(item.body), [item.body]);
  const rows: { key: string; target: string; title: string; icon: LucideIcon; note: string }[] = [];
  for (const target of outgoing) {
    const [kind, id] = target.split('#')[0].split(':');
    const linked = kind === 'item' ? items[id] : undefined;
    const folder = kind === 'folder' ? folders[id] : undefined;
    if (!linked && !folder) continue;
    if (linked?.deletedAt || folder?.deletedAt) continue;
    rows.push({
      key: `out:${target}`,
      target,
      title: linked?.title ?? folder!.title,
      icon: linked ? KIND_ICON[linked.kind] : FileText,
      note: folder ? 'Session notes' : '',
    });
  }
  for (const link of backlinks) {
    const target = `${link.docKind}:${link.docId}`;
    if (rows.some((row) => row.target === target)) continue;
    rows.push({ key: `in:${target}`, target, title: link.title, icon: CornerDownLeft, note: 'Mentioned in' });
  }

  return (
    <Card
      icon={Link2}
      title="Linked pages"
      actions={canEdit && <LinkPagePicker item={item} />}
    >
      <div className="flex flex-col gap-1.5 p-2.5">
        {rows.length === 0 ? (
          <p className="text-muted-foreground px-1 py-1 text-sm">Nothing linked yet.</p>
        ) : (
          rows.map((row) => (
            <button
              key={row.key}
              type="button"
              onClick={(event) => openTarget(row.target, event)}
              className="bg-muted/50 hover:bg-muted flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors duration-(--duration-fast)"
            >
              <row.icon className="text-muted-foreground size-3.5 shrink-0" />
              <span className="min-w-0 truncate">
                {row.note && <span className="text-muted-foreground">{row.note} </span>}
                {row.title}
              </span>
            </button>
          ))
        )}
      </div>
    </Card>
  );
}

// "+ Link a page": pick a page in this space; a link to it goes into the notes.
function LinkPagePicker({ item }: { item: Item }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const items = useStore((state) => state.items);
  const matches = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return Object.values(items)
      .filter((other) => other.id !== item.id && !other.deletedAt && other.spaceId === item.spaceId)
      .filter((other) => words.every((word) => other.title.toLowerCase().includes(word)))
      .sort((a, b) => (a.kind === 'note' ? 0 : 1) - (b.kind === 'note' ? 0 : 1) || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 8);
  }, [items, item.id, item.spaceId, query]);
  const pick = (other: Item) => {
    setOpen(false);
    setQuery('');
    void linkPageInNotes(item, other);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="text-primary h-7 gap-1 px-2">
          <Plus className="size-3.5" /> Link a page
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-1.5">
        <Input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && matches[0]) pick(matches[0]);
          }}
          placeholder="Find a page…"
          aria-label="Find a page to link"
          className="mb-1 h-8"
        />
        {matches.length === 0 ? (
          <p className="text-muted-foreground px-2 py-1.5 text-sm">No pages match.</p>
        ) : (
          matches.map((other) => {
            const Icon = KIND_ICON[other.kind];
            return (
              <button
                key={other.id}
                type="button"
                onClick={() => pick(other)}
                className="hover:bg-muted flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm"
              >
                <Icon className="text-muted-foreground size-3.5 shrink-0" />
                <span className="truncate">{other.title || 'Untitled'}</span>
              </button>
            );
          })
        )}
      </PopoverContent>
    </Popover>
  );
}

// Every reference in a note body ("item:<id>", "folder:<id>#block").
function refsIn(body: string | null): string[] {
  if (!body) return [];
  const found = new Set<string>();
  const walk = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== 'object') return;
    const node = value as { type?: string; props?: { target?: string } };
    if ((node.type === 'ref' || node.type === 'blockEmbed') && node.props?.target) found.add(node.props.target);
    Object.values(value).forEach(walk);
  };
  try {
    walk(JSON.parse(body));
  } catch {
    // not a block document
  }
  return [...found];
}

type TextState = { status: string; reason: string | null; pages: number } | null;
type Version = { id: string; name: string; size: number; createdAt: string };

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

// Who added it and when, where it lives, its tags, and whether Linkr can read its text.
export function DetailsCard({ item }: { item: Item }) {
  const folders = useStore((state) => state.folders);
  const tags = useStore((state) => state.tags);
  const me = useStore((state) => state.user?.id);
  const members = useStore((state) => state.spaces.find((space) => space.id === item.spaceId)?.members);
  const [text, setText] = useState<TextState>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const isPdf = item.kind === 'pdf';
  const fileId = item.file?.id;
  useEffect(() => {
    if (!isPdf) return;
    let live = true;
    api
      .get<NonNullable<TextState>>(`/items/${item.id}/text`)
      .then((value) => live && setText(value))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [isPdf, item.id, fileId]);
  useEffect(() => {
    if (!fileId) return;
    let live = true;
    api
      .get<Version[]>(`/items/${item.id}/file/versions`)
      .then((value) => live && setVersions(value))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [item.id, fileId]);

  const who = item.createdBy
    ? item.createdBy === me
      ? 'you'
      : members?.find((member) => member.userId === item.createdBy)?.username
    : undefined;
  const where =
    item.folderId && folders[item.folderId]
      ? folderPath(folders, item.folderId)
          .map((folder) => folder.title)
          .join(' / ')
      : 'Inbox';
  const tagNames = item.tagIds.map((id) => tags[id]?.title).filter(Boolean);
  const readable = readableLine(item, text);

  return (
    <Card>
      <div className="text-muted-foreground flex flex-col gap-1.5 px-3.5 py-3 text-[13px] leading-relaxed">
        <strong className="text-foreground text-sm font-semibold">Details</strong>
        <span>
          Added {shortDate(item.createdAt)}
          {who && ` by ${who}`} · in {where}
        </span>
        {item.file && (
          <span>
            {item.file.name} · {formatBytes(item.file.size)}
          </span>
        )}
        {tagNames.length > 0 && <span>Tags: {tagNames.map((name) => `#${name}`).join(' ')}</span>}
        {readable && <span>Text readable: {readable}</span>}
        {versions.length > 0 && (
          <details>
            <summary className="hover:text-foreground cursor-pointer">
              {versions.length === 1 ? '1 earlier version' : `${versions.length} earlier versions`}
            </summary>
            <ul className="mt-1 grid gap-1">
              {versions.map((version) => (
                <li key={version.id}>
                  <a
                    href={`/api/files/${version.id}?download`}
                    download={version.name}
                    className="hover:text-foreground inline-flex items-center gap-1.5 hover:underline"
                  >
                    <Download className="size-3" /> {shortDate(version.createdAt)} · {formatBytes(version.size)}
                  </a>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Card>
  );
}

const PDF_REASON: Record<string, string> = {
  scanned: 'it’s a scan, with no text in it',
  locked: 'it’s locked with a password',
  download: 'it couldn’t be downloaded',
};

function readableLine(item: Item, text: TextState): ReactNode {
  if (item.kind === 'pdf') {
    if (!text || text.status === 'pending')
      return (
        <span className="inline-flex items-center gap-1">
          <Loader2 className="size-3 animate-spin" /> being read…
        </span>
      );
    if (text.status === 'ready') return 'yes (searchable, Ask AI can use it)';
    const why = PDF_REASON[text.reason ?? ''] ?? 'its text couldn’t be read';
    return `no (${why}); your notes about it are searchable`;
  }
  if (!item.file) return null;
  if (documentFormat(item)) return 'yes, shown here; your notes about it are searchable';
  return 'no; only your notes about it are searchable';
}

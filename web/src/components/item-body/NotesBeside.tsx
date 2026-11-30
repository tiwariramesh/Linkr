import { BookOpen, Eye, Globe, PenLine } from 'lucide-react';
import { lazy, Suspense, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { moveNotesToNote } from '@/lib/item-notes';
import type { Item } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';

// Writing on a link (or beside a text file): the page stays on the left, and the notes are framed
// on the right as notes about it, kept with it, never a page of their own. "Make it a separate
// note" moves them out into a note that links back.

const ItemNotes = lazy(() => import('@/components/editor/Notes').then((m) => ({ default: m.ItemNotes })));

export type PageView = 'live' | 'reader';

export function NotesBeside({
  item,
  page,
  label,
  view,
  onView,
}: {
  item: Item;
  page: ReactNode;
  // "The page" or "The file".
  label: string;
  // Links switch between the live page and its reader copy.
  view?: PageView;
  onView?: (view: PageView) => void;
}) {
  const canEdit = useCanEdit();
  const space = useStore((state) => state.spaces.find((s) => s.id === item.spaceId));
  const alone = space?.kind === 'personal' && (space.memberCount ?? 1) <= 1;
  const audience = alone ? 'Only you see them.' : `Everyone in ${space?.name ?? 'this space'} can see them.`;
  const what = item.kind === 'link' ? 'link' : 'file';
  const segment = (value: PageView, icon: ReactNode, text: string) => (
    <button
      type="button"
      aria-pressed={view === value}
      onClick={() => onView?.(value)}
      className={cn(
        'flex h-7 items-center gap-1 rounded-md px-2 transition-colors duration-(--duration-fast) [&_svg]:size-3.5',
        view === value ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
      )}
    >
      {icon} {text}
    </button>
  );

  return (
    <div className="bg-muted/50 flex h-full min-h-0 gap-3 p-3 max-lg:flex-col max-lg:overflow-y-auto">
      <main className="bg-card flex min-h-0 flex-col overflow-hidden rounded-xl border max-lg:min-h-[55svh] lg:w-[min(46%,720px)] lg:shrink-0">
        <div className="border-border/60 text-muted-foreground flex h-10 shrink-0 items-center gap-2 border-b px-3.5 text-[13px]">
          <Eye className="size-3.5" />
          <span>
            {label}
            {view && ` · ${view === 'live' ? 'Live' : 'Reader'}`}
          </span>
          <span className="flex-1" />
          {view && onView && (
            <span className="flex items-center gap-0.5" role="group" aria-label="Page view">
              {segment('live', <Globe />, 'Live')}
              {segment('reader', <BookOpen />, 'Reader')}
            </span>
          )}
        </div>
        <div className="min-h-0 flex-1">{page}</div>
      </main>
      <section
        aria-label={`Your notes on this ${what}`}
        className="border-primary bg-card flex min-h-[320px] min-w-0 flex-1 flex-col overflow-hidden rounded-xl border-2"
      >
        <div className="border-border/60 bg-primary/5 flex flex-wrap items-center gap-3 border-b px-4 py-3.5">
          <span className="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-lg">
            <PenLine className="size-4" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <strong className="text-[15px] font-semibold">Your notes on this {what}</strong>
            <span className="text-muted-foreground text-xs">
              Kept with “{item.title}”, not a separate page. {audience}
            </span>
          </div>
          {canEdit && (
            <Button variant="outline" size="sm" onClick={() => void moveNotesToNote(item)}>
              Make it a separate note
            </Button>
          )}
        </div>
        <div data-tab-scroll className="min-h-0 flex-1 overflow-y-auto pt-4 pb-16">
          <Suspense>
            <ItemNotes
              item={item}
              variant="page"
              placeholder={
                item.kind === 'link'
                  ? 'Keep writing… select text on the left and press N to quote it here.'
                  : 'Your notes about this file… (type “/” for more)'
              }
            />
          </Suspense>
        </div>
      </section>
    </div>
  );
}

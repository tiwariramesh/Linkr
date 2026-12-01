import { rectSortingStrategy, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Check, Highlighter } from 'lucide-react';
import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import type { DragData } from '@/components/dnd/dnd';
import { Favicon, ItemMenu, ItemThumb, TagChips } from '@/components/items/ItemParts';
import { itemSubtitle, notePreview, openItem } from '@/lib/items';
import { timeAgo } from '@/lib/format';
import type { Item } from '@/lib/types';
import { cn } from '@/lib/utils';
import { toggleSelected, useStore } from '@/store/store';

type Layout = 'cards' | 'list' | 'table';

export const KIND_LABELS: Record<Item['kind'], string> = {
  link: 'Link',
  note: 'Note',
  file: 'File',
  image: 'Image',
  video: 'Video',
  pdf: 'PDF',
};

// Table columns: tick/favicon, name, type, tags, added, menu. Type and tags drop out on narrow screens.
const TABLE_COLUMNS =
  'grid grid-cols-[20px_minmax(0,1fr)_72px_28px] items-center gap-3 sm:grid-cols-[20px_minmax(0,1fr)_72px_minmax(0,160px)_28px] md:grid-cols-[20px_minmax(0,1fr)_72px_minmax(0,160px)_88px_28px]';

// The tick box: small to look at, with a 40px hit area for fingers.
function SelectBox({ item, selected, className }: { item: Item; selected: boolean; className?: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={selected}
      aria-label={`Select ${item.title}`}
      onClick={(event) => {
        event.stopPropagation();
        toggleSelected(item.id);
      }}
      onPointerDown={(event) => event.stopPropagation()}
      className={cn(
        "relative flex size-5 items-center justify-center rounded-md border shadow-xs transition-[opacity,background-color,border-color] duration-(--duration-fast) ease-(--ease-out-soft) after:absolute after:-inset-2.5 after:content-[''] focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        selected ? 'bg-primary border-primary text-primary-foreground' : 'bg-background/90 hover:border-foreground/40',
        className
      )}
    >
      {selected && <Check className="size-3.5" />}
    </button>
  );
}

// Shown on hover or keyboard focus, and always while something is selected.
const revealed = (on: boolean) =>
  on ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100';

function SortableItem({
  item,
  layout,
  reorderable,
  selecting,
  highlightCount,
  motion,
  shownAt,
  stagger,
}: {
  item: Item;
  layout: Layout;
  reorderable: boolean;
  selecting: boolean;
  highlightCount: number;
  motion: 'in' | 'out';
  shownAt: number;
  stagger: number;
}) {
  // Fixed when the item first appears, so later renders don't restart its animation.
  const [delay] = useState(() => (performance.now() - shownAt < 100 ? stagger : 0));
  const highlightBadge = highlightCount > 0 && (
    <span className="flex shrink-0 items-center gap-0.5 tabular-nums" title={`${highlightCount} highlights`}>
      <Highlighter className="size-3" />
      {highlightCount}
    </span>
  );
  const selected = useStore((state) => state.selection.includes(item.id));
  const data: DragData = { type: 'item', itemId: item.id };
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: item.id,
    data,
    disabled: { droppable: !reorderable },
  });

  // Plain click opens; Ctrl/Cmd/Shift-click (or any click while selecting) selects.
  // Alt-click opens it beside; the middle button opens a new tab.
  const onClick = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || selecting) toggleSelected(item.id);
    else openItem(item, event.altKey ? { side: true } : {});
  };
  const onAuxClick = (event: MouseEvent) => {
    if (event.button !== 1) return;
    event.preventDefault();
    openItem(item, { newTab: true });
  };

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    animationDelay: delay ? `${delay}ms` : undefined,
  };
  const subtitle = itemSubtitle(item);
  const motionClass = motion === 'in' ? 'item-in' : 'item-out';
  // Fingers have no hover, so the menu stays in view there (it also offers Select).
  const menuClass = cn(revealed(false), 'aria-expanded:opacity-100 pointer-coarse:opacity-100');

  if (layout === 'table') {
    return (
      <div
        ref={setNodeRef}
        style={style}
        {...attributes}
        {...listeners}
        onClick={onClick}
        onAuxClick={onAuxClick}
        role="row"
        className={cn(
          TABLE_COLUMNS,
          'group hover:bg-muted/60 focus-visible:ring-ring/50 cursor-pointer border-b px-2 py-1.5 text-sm outline-none transition-colors duration-(--duration-fast) focus-visible:ring-3',
          selected && 'bg-primary/8 hover:bg-primary/12',
          isDragging && 'opacity-40',
          motionClass
        )}
      >
        <span className="relative flex size-5 items-center justify-center">
          <Favicon
            item={item}
            className={cn(
              'transition-opacity duration-(--duration-fast)',
              selecting || selected ? 'opacity-0' : 'group-hover:opacity-0 group-has-focus-visible:opacity-0'
            )}
          />
          <SelectBox
            item={item}
            selected={selected}
            className={cn('absolute inset-0', revealed(selecting || selected))}
          />
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium" title={item.title}>
            {item.title}
          </span>
          {highlightBadge && <span className="text-muted-foreground text-xs">{highlightBadge}</span>}
        </span>
        <span className="text-muted-foreground text-xs">{KIND_LABELS[item.kind]}</span>
        <span className="hidden min-w-0 overflow-hidden sm:block">
          <TagChips item={item} max={2} />
        </span>
        <span className="text-muted-foreground hidden text-xs tabular-nums md:block">{timeAgo(item.createdAt)}</span>
        <ItemMenu item={item} className={menuClass} selectable />
      </div>
    );
  }

  if (layout === 'list') {
    return (
      <div
        ref={setNodeRef}
        style={style}
        {...attributes}
        {...listeners}
        onClick={onClick}
        onAuxClick={onAuxClick}
        className={cn(
          'group hover:bg-muted/60 focus-visible:ring-ring/50 flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 outline-none transition-colors duration-(--duration-fast) focus-visible:ring-3',
          selected && 'bg-primary/8 hover:bg-primary/12',
          isDragging && 'opacity-40',
          motionClass
        )}
      >
        {/* The favicon gives way to the tick box, so rows line up with the heading above. */}
        <span className="relative flex size-5 shrink-0 items-center justify-center">
          <Favicon
            item={item}
            className={cn(
              'transition-opacity duration-(--duration-fast)',
              selecting || selected ? 'opacity-0' : 'group-hover:opacity-0 group-has-focus-visible:opacity-0'
            )}
          />
          <SelectBox
            item={item}
            selected={selected}
            className={cn('absolute inset-0', revealed(selecting || selected))}
          />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{item.title}</p>
          <p className="text-muted-foreground truncate text-xs">
            {item.kind === 'note' ? notePreview(item).replace(/\s+/g, ' ') || 'Note' : subtitle}
          </p>
        </div>
        <div className="hidden sm:block">
          <TagChips item={item} max={2} />
        </div>
        {highlightBadge && <span className="text-muted-foreground text-xs">{highlightBadge}</span>}
        <span className="text-muted-foreground hidden w-20 shrink-0 text-right text-xs md:block">
          {timeAgo(item.createdAt)}
        </span>
        <ItemMenu item={item} className={menuClass} selectable />
      </div>
    );
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={onClick}
      onAuxClick={onAuxClick}
      className={cn(
        'group bg-card focus-visible:ring-ring/50 relative flex cursor-pointer flex-col overflow-hidden rounded-xl border shadow-xs outline-none transition-[box-shadow,translate,opacity,border-color] duration-(--duration-base) ease-(--ease-out-soft) focus-visible:ring-3',
        !isDragging && 'hover:-translate-y-px hover:shadow-md',
        selected && 'border-primary ring-primary ring-1',
        isDragging && 'opacity-40',
        motionClass
      )}
    >
      {/* While selecting, a note's text makes room for the tick box. */}
      <ItemThumb item={item} className={cn('aspect-[16/9]', selecting && item.kind === 'note' && 'pl-10')} />
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <p className="line-clamp-2 text-sm leading-snug font-medium">{item.title}</p>
        <TagChips item={item} />
        <div className="text-muted-foreground mt-auto flex items-center gap-1.5 pt-1 text-xs">
          <Favicon item={item} className="size-3.5" />
          <span className="truncate">{subtitle}</span>
          <span aria-hidden>·</span>
          <span className="shrink-0">{timeAgo(item.createdAt)}</span>
          {highlightBadge && <span className="ml-auto">{highlightBadge}</span>}
        </div>
      </div>
      <div className="absolute top-2 left-2">
        <SelectBox item={item} selected={selected} className={revealed(selecting || selected)} />
      </div>
      <ItemMenu item={item} className={cn('absolute top-2 right-2', menuClass)} selectable />
    </div>
  );
}

// Items that leave (trashed, moved, filtered out) stay a moment to fade out where they were.
type Leaving = { item: Item; index: number }[];
function useLeaving(items: Item[]) {
  const [previous, setPrevious] = useState(items);
  const [leaving, setLeaving] = useState<Leaving>([]);
  if (previous !== items) {
    const ids = new Set(items.map((item) => item.id));
    const gone = previous.map((item, index) => ({ item, index })).filter(({ item }) => !ids.has(item.id));
    setPrevious(items);
    // Many at once (a search, a bulk move) simply go.
    setLeaving(gone.length <= 12 ? gone : []);
  }
  useEffect(() => {
    if (leaving.length === 0) return;
    const timer = setTimeout(() => setLeaving([]), 110);
    return () => clearTimeout(timer);
  }, [leaving]);
  return useMemo(() => {
    const ids = new Set(items.map((item) => item.id));
    const shown = leaving.filter(({ item }) => !ids.has(item.id));
    if (shown.length === 0) return { list: items, out: new Set<string>() };
    const list = [...items];
    for (const { item, index } of shown) list.splice(Math.min(index, list.length), 0, item);
    return { list, out: new Set(shown.map(({ item }) => item.id)) };
  }, [items, leaving]);
}

export function ItemsView({ items, layout, reorderable }: { items: Item[]; layout: Layout; reorderable: boolean }) {
  const selecting = useStore((state) => state.selection.length > 0);
  const highlights = useStore((state) => state.highlights);
  const highlightCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const h of Object.values(highlights)) counts.set(h.itemId, (counts.get(h.itemId) ?? 0) + 1);
    return counts;
  }, [highlights]);
  const { list, out } = useLeaving(items);
  // The first screenful arrives with a short stagger (120ms at most); later arrivals rise in alone.
  const [shownAt] = useState(() => performance.now());
  return (
    <SortableContext
      items={list.map((item) => item.id)}
      strategy={layout === 'cards' ? rectSortingStrategy : verticalListSortingStrategy}
    >
      <div
        role={layout === 'table' ? 'table' : undefined}
        className={
          layout === 'cards'
            ? 'grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))] sm:gap-4'
            : layout === 'table'
              ? 'flex flex-col overflow-hidden rounded-xl border [&>[role=row]:last-child]:border-b-0'
              : '-mx-2 flex flex-col'
        }
      >
        {layout === 'table' && (
          <div
            role="row"
            className={cn(TABLE_COLUMNS, 'bg-muted/50 text-muted-foreground border-b px-2 py-2 text-xs font-medium')}
          >
            <span />
            <span>Name</span>
            <span>Type</span>
            <span className="hidden sm:block">Tags</span>
            <span className="hidden md:block">Added</span>
            <span />
          </div>
        )}
        {list.map((item, index) => (
          <SortableItem
            key={`${layout}:${item.id}`}
            item={item}
            layout={layout}
            reorderable={reorderable}
            selecting={selecting}
            highlightCount={highlightCounts.get(item.id) ?? 0}
            motion={out.has(item.id) ? 'out' : 'in'}
            shownAt={shownAt}
            stagger={Math.min(index, 8) * 15}
          />
        ))}
      </div>
    </SortableContext>
  );
}

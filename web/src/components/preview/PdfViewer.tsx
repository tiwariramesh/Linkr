import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { EventBus, PDFFindController, PDFLinkService, PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs';
import 'pdfjs-dist/web/pdf_viewer.css';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Loader2,
  MessageSquarePlus,
  Moon,
  MoveHorizontal,
  Search,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from 'react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { Message } from '@/components/preview/Message';
import { CommentBox, Swatches } from '@/components/preview/Reader';
import { Button } from '@/components/ui/button';
import { describeSelection, type TextQuote } from '@/lib/anchoring';
import type { Highlight, HighlightColor, HighlightRect, Item } from '@/lib/types';
import { cn } from '@/lib/utils';
import { createHighlight, deleteHighlight, updateHighlight, useStore } from '@/store/store';
import { focusHighlight, useUi } from '@/store/ui';

// PDFs in the app's own viewer (pdf.js): pages drawn as needed, a text layer to select from, zoom,
// page numbers, find, and highlights like reader copies. A highlight keeps its page, its text (for
// lists, search and AI) and the boxes covering it as fractions of the page, so it scales with zoom.

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const DIM_KEY = 'linkr-pdf-dim';
const readDim = () => {
  try {
    return localStorage.getItem(DIM_KEY) !== 'off';
  } catch {
    return true;
  }
};

type NewSelection = { quote: TextQuote; page: number; rects: HighlightRect[] };
type Popup =
  | { kind: 'new'; selection: NewSelection; top: number; left: number; commenting: boolean }
  | { kind: 'edit'; id: string; top: number; left: number };

const pageOf = (node: Node | null) =>
  (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('.page[data-page-number]') ?? null;

// The boxes a selection covers on each page, as fractions of that page. Lines are often reported
// twice (a span and its text); boxes inside another are dropped.
function selectionRects(viewer: HTMLElement, range: Range, first: number, last: number): HighlightRect[] {
  const pages = [...viewer.querySelectorAll<HTMLElement>('.page[data-page-number]')].filter((div) => {
    const number = Number(div.dataset.pageNumber);
    return number >= first && number <= last;
  });
  const boxes: HighlightRect[] = [];
  for (const rect of range.getClientRects()) {
    if (rect.width < 1 || rect.height < 1) continue;
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const div = pages.find((page) => {
      const box = page.getBoundingClientRect();
      return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    });
    if (!div) continue;
    const box = div.getBoundingClientRect();
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    boxes.push({
      page: Number(div.dataset.pageNumber),
      x: clamp((rect.left - box.left) / box.width),
      y: clamp((rect.top - box.top) / box.height),
      w: clamp(rect.width / box.width),
      h: clamp(rect.height / box.height),
    });
  }
  const inside = (a: HighlightRect, b: HighlightRect) =>
    a !== b &&
    a.page === b.page &&
    a.x >= b.x - 0.002 &&
    a.y >= b.y - 0.002 &&
    a.x + a.w <= b.x + b.w + 0.002 &&
    a.y + a.h <= b.y + b.h + 0.002;
  return boxes.filter((a, index) => !boxes.some((b, other) => inside(a, b) && !(inside(b, a) && other > index)));
}

export function PdfViewer({ item, src }: { item: Item; src: string }) {
  const highlights = useStore(
    useShallow((s) =>
      Object.values(s.highlights)
        .filter((highlight) => highlight.itemId === item.id && highlight.page)
        .sort((a, b) => a.page! - b.page! || a.start - b.start)
    )
  );
  const editable = useStore((s) => s.spaces.find((space) => space.id === item.spaceId)?.role !== 'viewer');
  const focusId = useUi((s) => s.focusHighlightId);
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const tools = useRef<{ viewer: PDFViewer; bus: EventBus } | null>(null);
  const highlightsRef = useRef<Highlight[]>(highlights);
  const flashRef = useRef<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'locked' | 'error'>('loading');
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [pageCount, setPageCount] = useState(0);
  const [scale, setScale] = useState(1);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<{ current: number; total: number } | null>(null);
  const [dim, setDim] = useState(readDim);
  const [popup, setPopup] = useState<Popup | null>(null);

  // Draws the highlights of one page over its text, below the text layer so text stays selectable.
  const drawPage = (number: number) => {
    const div = viewerRef.current?.querySelector<HTMLElement>(`.page[data-page-number="${number}"]`);
    if (!div) return;
    div.querySelector('.linkr-highlights')?.remove();
    const layer = document.createElement('div');
    layer.className = 'linkr-highlights';
    for (const highlight of highlightsRef.current) {
      for (const rect of highlight.rects ?? []) {
        if (rect.page !== number) continue;
        const box = document.createElement('div');
        box.dataset.color = highlight.color;
        box.dataset.highlightId = highlight.id;
        if (highlight.comment) box.dataset.comment = '';
        if (flashRef.current === highlight.id) box.classList.add('flash');
        Object.assign(box.style, {
          left: `${rect.x * 100}%`,
          top: `${rect.y * 100}%`,
          width: `${rect.w * 100}%`,
          height: `${rect.h * 100}%`,
        });
        layer.appendChild(box);
      }
    }
    div.appendChild(layer);
  };
  const drawAll = () => {
    for (const div of viewerRef.current?.querySelectorAll<HTMLElement>('.page[data-page-number]') ?? []) {
      if (div.querySelector('.textLayer')) drawPage(Number(div.dataset.pageNumber));
    }
  };

  useEffect(() => {
    highlightsRef.current = highlights;
    drawAll();
    // drawAll only reads refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlights]);

  // Load the document into a pdf.js viewer.
  useEffect(() => {
    const container = containerRef.current!;
    const bus = new EventBus();
    const linkService = new PDFLinkService({ eventBus: bus, externalLinkTarget: 2 });
    const findController = new PDFFindController({ eventBus: bus, linkService });
    const viewer = new PDFViewer({
      container,
      viewer: viewerRef.current!,
      eventBus: bus,
      linkService,
      findController,
      removePageBorders: true,
    });
    linkService.setViewer(viewer);
    tools.current = { viewer, bus };
    bus.on('pagesinit', () => {
      viewer.currentScaleValue = 'page-width';
    });
    bus.on('pagechanging', (event: { pageNumber: number }) => {
      setPage(event.pageNumber);
      setPageInput(String(event.pageNumber));
    });
    bus.on('scalechanging', (event: { scale: number }) => setScale(event.scale));
    bus.on('textlayerrendered', (event: { pageNumber: number }) => drawPage(event.pageNumber));
    const onCount = (event: { matchesCount?: { current: number; total: number } }) =>
      event.matchesCount && setMatches(event.matchesCount);
    bus.on('updatefindmatchescount', onCount);
    bus.on('updatefindcontrolstate', onCount);

    const task = pdfjs.getDocument({ url: src });
    let cancelled = false;
    task.promise.then(
      (doc) => {
        if (cancelled) return;
        viewer.setDocument(doc);
        linkService.setDocument(doc);
        setPageCount(doc.numPages);
        setStatus('ready');
      },
      (error: { name?: string }) => {
        if (!cancelled) setStatus(error?.name === 'PasswordException' ? 'locked' : 'error');
      }
    );
    return () => {
      cancelled = true;
      tools.current = null;
      void task.destroy();
    };
    // drawPage only reads refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // Jump to a highlight picked from a list: scroll its page into view, then flash it.
  useEffect(() => {
    if (!focusId || status !== 'ready') return;
    const highlight = highlights.find((h) => h.id === focusId);
    if (!highlight) return;
    const container = containerRef.current!;
    const rect = highlight.rects?.[0];
    const div = viewerRef.current?.querySelector<HTMLElement>(`.page[data-page-number="${highlight.page}"]`);
    if (div && rect) {
      container.scrollTo({ top: div.offsetTop + rect.y * div.clientHeight - container.clientHeight / 3 });
    }
    flashRef.current = highlight.id;
    drawAll();
    window.setTimeout(() => {
      flashRef.current = null;
      drawAll();
    }, 1600);
    focusHighlight(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, status, highlights]);

  // Esc closes the bar.
  useEffect(() => {
    if (!popup) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setPopup(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [popup]);

  const place = (rect: DOMRect) => {
    const container = containerRef.current!;
    const box = container.getBoundingClientRect();
    return {
      top: rect.top - box.top + container.scrollTop,
      left: Math.min(Math.max(rect.left - box.left + container.scrollLeft + rect.width / 2, 120), box.width - 120),
    };
  };

  // Offer to highlight whatever is selected in the pages.
  useEffect(() => {
    if (!editable || status !== 'ready') return;
    let timer: number | undefined;
    const check = () => {
      if (popupRef.current?.contains(document.activeElement)) return;
      const selection = window.getSelection();
      const viewer = viewerRef.current;
      if (!viewer || !selection || selection.isCollapsed || !selection.rangeCount) {
        setPopup((current) => (current?.kind === 'new' ? null : current));
        return;
      }
      const range = selection.getRangeAt(0);
      if (!viewer.contains(range.commonAncestorContainer)) return;
      const firstPage = pageOf(range.startContainer);
      const lastPage = pageOf(range.endContainer) ?? firstPage;
      const layer = firstPage?.querySelector<HTMLElement>('.textLayer');
      if (!firstPage || !lastPage || !layer) return;
      const first = Number(firstPage.dataset.pageNumber);
      const last = Number(lastPage.dataset.pageNumber);
      // The text quote is anchored in the first page's text.
      const onFirst = range.cloneRange();
      if (!layer.contains(range.endContainer)) onFirst.setEnd(layer, layer.childNodes.length);
      const quote = describeSelection(layer, onFirst);
      const rects = selectionRects(viewer, range, first, last);
      if (!quote || rects.length === 0) return;
      if (last !== first) quote.quote = selection.toString().replace(/\s+/g, ' ').trim();
      quote.quote = quote.quote.slice(0, 5000);
      setPopup({
        kind: 'new',
        selection: { quote, page: first, rects },
        commenting: false,
        ...place(range.getBoundingClientRect()),
      });
    };
    const onChange = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(check, 250);
    };
    document.addEventListener('selectionchange', onChange);
    return () => {
      document.removeEventListener('selectionchange', onChange);
      window.clearTimeout(timer);
    };
  }, [editable, status]);

  // Highlights sit under the text layer, so clicks are matched to their boxes by position.
  const onPagesClick = (event: MouseEvent) => {
    if (!window.getSelection()?.isCollapsed || !editable) return;
    const div = pageOf(event.target as Node);
    if (!div) return setPopup(null);
    const box = div.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    const number = Number(div.dataset.pageNumber);
    const hit = highlightsRef.current.find((h) =>
      h.rects?.some((r) => r.page === number && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)
    );
    if (!hit) return setPopup((current) => (current?.kind === 'edit' ? null : current));
    const target = div.querySelector<HTMLElement>(`[data-highlight-id="${hit.id}"]`);
    setPopup({ kind: 'edit', id: hit.id, ...place((target ?? div).getBoundingClientRect()) });
  };

  const create = (selection: NewSelection, color: HighlightColor, comment = '') => {
    void createHighlight({
      itemId: item.id,
      ...selection.quote,
      page: selection.page,
      rects: selection.rects,
      color,
      comment,
    });
    window.getSelection()?.removeAllRanges();
    setPopup(null);
  };

  const find = (type: '' | 'again', findPrevious = false, text = query) =>
    tools.current?.bus.dispatch('find', {
      source: null,
      type,
      query: text,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious,
      matchDiacritics: false,
    });
  const openFind = () => {
    setFinding(true);
    window.setTimeout(() => findRef.current?.select(), 0);
  };
  const closeFind = () => {
    setFinding(false);
    setQuery('');
    setMatches(null);
    find('', false, '');
  };
  const goTo = (number: number) => {
    const viewer = tools.current?.viewer;
    if (!viewer || !Number.isFinite(number)) return;
    viewer.currentPageNumber = Math.min(Math.max(1, Math.round(number)), pageCount);
  };
  const zoom = (factor: number) => {
    const viewer = tools.current?.viewer;
    if (viewer) viewer.currentScale = Math.min(4, Math.max(0.3, viewer.currentScale * factor));
  };
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      openFind();
    }
  };

  if (status === 'locked' || status === 'error') {
    return (
      <Message
        item={item}
        text={
          status === 'locked'
            ? 'This PDF is locked with a password, so it can’t be shown here.'
            : 'This PDF couldn’t be opened here.'
        }
      >
        <Button variant="outline" size="sm" asChild>
          <a href={src} target="_blank" rel="noopener noreferrer">
            <Download /> Open the PDF
          </a>
        </Button>
      </Message>
    );
  }

  const editing = popup?.kind === 'edit' ? highlights.find((h) => h.id === popup.id) : undefined;
  const below = popup ? popup.top - (containerRef.current?.scrollTop ?? 0) < 140 : false;
  return (
    <div className={cn('flex h-full min-h-0 flex-col', dim && 'pdf-dim')} onKeyDown={onKeyDown}>
      <div className="flex h-10 shrink-0 items-center gap-1 border-b px-2 text-sm">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Previous page"
          title="Previous page"
          disabled={page <= 1}
          onClick={() => goTo(page - 1)}
        >
          <ChevronUp />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Next page"
          title="Next page"
          disabled={page >= pageCount}
          onClick={() => goTo(page + 1)}
        >
          <ChevronDown />
        </Button>
        <input
          aria-label="Page number"
          value={pageInput}
          inputMode="numeric"
          onChange={(event) => setPageInput(event.target.value.replace(/\D/g, ''))}
          onKeyDown={(event) => event.key === 'Enter' && goTo(Number(pageInput))}
          onBlur={() => setPageInput(String(page))}
          className="bg-background w-10 rounded-md border px-1 py-0.5 text-center tabular-nums outline-none"
        />
        <span className="text-muted-foreground tabular-nums">/ {pageCount || '…'}</span>
        <div className="mx-1 h-5 w-px bg-border" />
        <Button variant="ghost" size="icon-sm" aria-label="Zoom out" title="Zoom out" onClick={() => zoom(1 / 1.2)}>
          <ZoomOut />
        </Button>
        <span className="text-muted-foreground hidden w-11 text-center tabular-nums sm:inline">
          {Math.round(scale * 100)}%
        </span>
        <Button variant="ghost" size="icon-sm" aria-label="Zoom in" title="Zoom in" onClick={() => zoom(1.2)}>
          <ZoomIn />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Fit to width"
          title="Fit to width"
          onClick={() => tools.current && (tools.current.viewer.currentScaleValue = 'page-width')}
        >
          <MoveHorizontal />
        </Button>
        <div className="flex-1" />
        {finding ? (
          <div className="flex items-center gap-0.5">
            <input
              ref={findRef}
              aria-label="Find in PDF"
              placeholder="Find in PDF"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                find('', false, event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') find('again', event.shiftKey);
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  closeFind();
                }
              }}
              className="bg-background w-32 rounded-md border px-2 py-0.5 outline-none sm:w-44"
            />
            <span className="text-muted-foreground w-14 text-center text-xs tabular-nums">
              {query && matches ? (matches.total ? `${matches.current} of ${matches.total}` : 'None') : ''}
            </span>
            <Button variant="ghost" size="icon-sm" aria-label="Previous match" onClick={() => find('again', true)}>
              <ChevronUp />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Next match" onClick={() => find('again')}>
              <ChevronDown />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Close find" onClick={closeFind}>
              <X />
            </Button>
          </div>
        ) : (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Find in PDF"
            title="Find in PDF (Ctrl+F)"
            onClick={openFind}
          >
            <Search />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Dim pages in dark mode"
          title="Dim pages in dark mode"
          aria-pressed={dim}
          className="hidden dark:inline-flex"
          onClick={() => {
            setDim(!dim);
            try {
              localStorage.setItem(DIM_KEY, dim ? 'off' : 'on');
            } catch {
              // storage blocked
            }
          }}
        >
          <Moon />
        </Button>
        <Button variant="ghost" size="icon-sm" asChild>
          <a href={src} target="_blank" rel="noopener noreferrer" aria-label="Open the PDF" title="Open the PDF">
            <Download />
          </a>
        </Button>
      </div>

      <div className="relative min-h-0 flex-1">
        {status === 'loading' && (
          <Loader2 className="text-muted-foreground absolute top-1/2 left-1/2 z-10 size-5 -translate-1/2 animate-spin" />
        )}
        <div
          ref={containerRef}
          className="pdf-container bg-muted/50 absolute inset-0 overflow-auto"
          onScroll={() => popup?.kind === 'edit' && setPopup(null)}
        >
          <div ref={viewerRef} className="pdfViewer" onClick={onPagesClick} />
          {popup && (popup.kind === 'new' || editing) && (
            <div
              ref={popupRef}
              role="dialog"
              aria-label={popup.kind === 'new' ? 'Highlight selection' : 'Edit highlight'}
              onMouseDown={(event) => {
                if (!(event.target as HTMLElement).closest('textarea')) event.preventDefault();
              }}
              className={cn(
                'bg-popover text-popover-foreground absolute z-20 flex w-64 -translate-x-1/2 flex-col gap-2 rounded-lg border p-2 shadow-lg',
                below ? 'mt-8' : '-mt-2 -translate-y-full'
              )}
              style={{ top: popup.top, left: popup.left }}
            >
              {popup.kind === 'new' ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <Swatches onPick={(color) => create(popup.selection, color)} />
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title="Highlight with a comment"
                      aria-label="Highlight with a comment"
                      onClick={() => setPopup({ ...popup, commenting: true })}
                    >
                      <MessageSquarePlus />
                    </Button>
                  </div>
                  {popup.commenting && (
                    <CommentBox initial="" autoFocus onSave={(text) => create(popup.selection, 'yellow', text)} />
                  )}
                </>
              ) : (
                editing && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <Swatches
                        current={editing.color}
                        onPick={(color) => void updateHighlight(editing.id, { color })}
                      />
                      <div className="flex">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Copy text"
                          aria-label="Copy text"
                          onClick={() => {
                            void navigator.clipboard.writeText(editing.quote);
                            toast.success('Copied');
                          }}
                        >
                          <Copy />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Remove highlight"
                          aria-label="Remove highlight"
                          className="text-destructive"
                          onClick={() => {
                            void deleteHighlight(editing.id);
                            setPopup(null);
                          }}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </div>
                    <CommentBox
                      key={editing.id}
                      initial={editing.comment}
                      onSave={(comment) => void updateHighlight(editing.id, { comment })}
                    />
                  </>
                )
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

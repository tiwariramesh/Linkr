import { Captions, Check, Copy, Loader2, NotebookPen, RotateCw, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { appendMarkdown } from '@/components/editor/BlockEditor';
import { Button } from '@/components/ui/button';
import { api, ApiError } from '@/lib/api';
import { youtubeId } from '@/lib/embed';
import { seekVideo } from '@/lib/player';
import type { Item } from '@/lib/types';
import { cn } from '@/lib/utils';
import { updateItem, useCanEdit, useStore } from '@/store/store';

// A YouTube video's transcript beside it: click a line to play from there, search it, copy it, or
// put a line into your notes as a quote with a link to that moment.

type Segment = { start: number; dur: number; text: string };
type Transcript = {
  status: 'ready' | 'none' | 'failed';
  reason: string | null;
  language: string | null;
  languageName: string | null;
  auto: boolean;
  segments: Segment[];
};

export function timestamp(totalSeconds: number) {
  const whole = Math.floor(totalSeconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

const momentUrl = (videoId: string, seconds: number) =>
  `https://www.youtube.com/watch?v=${videoId}&t=${Math.floor(seconds)}s`;

export function TranscriptPanel({ item }: { item: Item }) {
  const [state, setState] = useState<{ transcript?: Transcript; error?: string; loading: boolean }>({ loading: true });
  const [query, setQuery] = useState('');
  const [added, setAdded] = useState<number | null>(null);
  // Shown when no player is on screen (e.g. while writing): a small one that starts at the line.
  const [inlineStart, setInlineStart] = useState<number | null>(null);
  const canEdit = useCanEdit();
  const videoId = youtubeId(item.url);

  const load = (refresh = false) => {
    setState({ loading: true });
    api
      .get<Transcript>(`/items/${item.id}/transcript${refresh ? '?refresh' : ''}`)
      .then((transcript) => setState({ transcript, loading: false }))
      .catch((error) =>
        setState({ loading: false, error: error instanceof ApiError ? error.message : 'Something went wrong' })
      );
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => load(), [item.id, item.url]);

  const segments = useMemo(() => state.transcript?.segments ?? [], [state.transcript]);
  const words = query.trim().toLowerCase();
  const shown = useMemo(
    () => (words ? segments.filter((segment) => segment.text.toLowerCase().includes(words)) : segments),
    [segments, words]
  );

  if (state.loading) {
    return (
      <div className="text-muted-foreground flex items-center justify-center gap-2 py-12 text-sm">
        <Loader2 className="size-4 animate-spin" /> Getting the transcript…
      </div>
    );
  }
  const transcript = state.transcript;
  if (!transcript || transcript.status !== 'ready' || !videoId) {
    const text = state.error
      ? state.error
      : transcript?.reason === 'no-captions'
        ? 'This video doesn’t have captions, so there’s no transcript to show.'
        : transcript?.reason === 'unavailable'
          ? 'YouTube isn’t letting anyone read this video’s captions (it may be private, removed or age-restricted).'
          : 'The transcript couldn’t be fetched from YouTube just now. It may work if you try again in a little while.';
    return (
      <div className="text-muted-foreground flex flex-col items-center gap-3 px-6 py-12 text-center text-sm">
        <Captions className="size-6 opacity-60" />
        {text}
        {transcript?.reason !== 'no-captions' && (
          <Button variant="outline" size="sm" onClick={() => load(true)}>
            <RotateCw /> Try again
          </Button>
        )}
      </div>
    );
  }

  const asText = (list: Segment[]) => list.map((segment) => `[${timestamp(segment.start)}] ${segment.text}`).join('\n');
  const seek = (seconds: number) => {
    if (!seekVideo(item.id, seconds)) setInlineStart(Math.floor(seconds));
  };
  const insert = async (segment: Segment, index: number) => {
    const current = useStore.getState().items[item.id] ?? item;
    const markdown = `> [${timestamp(segment.start)}](${momentUrl(videoId, segment.start)}) ${segment.text.replace(/\n+/g, ' ')}`;
    const save = await appendMarkdown(current.body, current.notes, markdown);
    await updateItem(item.id, { body: save.body, notes: save.text });
    setAdded(index);
    toast.success('Added to your notes');
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {inlineStart !== null && (
        <div className="aspect-video w-full shrink-0 bg-black">
          <iframe
            key={inlineStart}
            src={`https://www.youtube-nocookie.com/embed/${videoId}?rel=0&autoplay=1&start=${inlineStart}`}
            title={item.title}
            className="size-full border-0"
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      )}
      <div className="flex shrink-0 items-center gap-1 border-b px-3 py-2">
        <div className="bg-background flex min-w-0 flex-1 items-center gap-1.5 rounded-md border px-2">
          <Search className="text-muted-foreground size-3.5 shrink-0" />
          <input
            aria-label="Search the transcript"
            placeholder="Search the transcript"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="min-w-0 flex-1 bg-transparent py-1 text-sm outline-none"
          />
          {words && <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{shown.length}</span>}
        </div>
        <Button
          variant="ghost"
          size="sm"
          title={words ? 'Copy the matching lines' : 'Copy the transcript'}
          onClick={() => {
            void navigator.clipboard.writeText(asText(shown));
            toast.success('Copied');
          }}
        >
          <Copy /> Copy
        </Button>
      </div>
      <p className="text-muted-foreground shrink-0 px-4 pt-2 text-[11px]">
        {transcript.languageName ?? transcript.language}
        {transcript.auto && ' · auto-generated by YouTube'} · Click a line to play from there
      </p>
      <ol className="min-h-0 flex-1 overflow-y-auto px-2 pt-1 pb-4">
        {shown.length === 0 && <li className="text-muted-foreground px-2 py-6 text-center text-sm">No lines match.</li>}
        {shown.map((segment) => {
          const index = segments.indexOf(segment);
          return (
            <li key={index} className="group relative">
              <button
                type="button"
                onClick={() => seek(segment.start)}
                className={cn('hover:bg-muted/60 flex w-full gap-3 rounded-md py-1 pr-8 pl-2 text-left text-sm')}
              >
                <span className="text-primary w-12 shrink-0 pt-px text-xs tabular-nums">
                  {timestamp(segment.start)}
                </span>
                <span className="leading-relaxed">{segment.text}</span>
              </button>
              {canEdit && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Insert into my notes"
                  title="Insert into my notes"
                  onClick={() => void insert(segment, index)}
                  className="text-muted-foreground absolute top-0.5 right-0.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                >
                  {added === index ? <Check /> : <NotebookPen />}
                </Button>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

import { Check, ExternalLink, Loader2, RotateCcw, Search, Sparkles, Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { PROVIDERS, useAi, useAiOn } from '@/store/ai';
import { createItem, purgeItems, useStore } from '@/store/store';

// Find resources on a topic: AI suggests links (searching the web where the provider can), Linkr checks
// each one opens, and you go through them like cards: swipe or press → to add, ← to skip.

type Suggestion = {
  url: string;
  title: string;
  type: string;
  level: 'beginner' | 'intermediate' | 'advanced' | null;
  why: string;
  description: string;
  image: string;
  siteName: string;
};

const FOCUSES = [
  ['any', 'Anything'],
  ['tutorials', 'Tutorials'],
  ['videos', 'Videos'],
  ['reading', 'Reading'],
  ['docs', 'Docs'],
  ['courses', 'Courses'],
] as const;
type Focus = (typeof FOCUSES)[number][0];

const LOADING_STEPS = ['Searching for good resources…', 'Reading what it found…', 'Checking each link opens…'];
const SWIPE_DISTANCE = 110;
const FLY_MS = 220;

const errorText = (error: unknown) => (error instanceof ApiError ? error.message : 'Something went wrong');

function Card({
  suggestion,
  offset,
  exit,
  onDecide,
}: {
  suggestion: Suggestion;
  // 0 for the top card, 1 and 2 for the ones peeking out behind it.
  offset: number;
  exit: 'left' | 'right' | null;
  onDecide: (direction: 'left' | 'right') => void;
}) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const top = offset === 0;

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!top || exit || (event.target as HTMLElement).closest('a, button')) return;
    start.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (start.current) setDx(event.clientX - start.current.x);
  };
  const up = () => {
    if (!start.current) return;
    start.current = null;
    setDragging(false);
    if (Math.abs(dx) > SWIPE_DISTANCE) onDecide(dx > 0 ? 'right' : 'left');
    else setDx(0);
  };

  const x = exit ? (exit === 'right' ? 520 : -520) : dx;
  const rotate = x / 22;
  const transform = top
    ? `translateX(${x}px) rotate(${rotate}deg)`
    : `translateY(${offset * 10}px) scale(${1 - offset * 0.04})`;
  const lean = Math.max(-1, Math.min(1, dx / SWIPE_DISTANCE));
  const host = suggestion.siteName || new URL(suggestion.url).hostname.replace(/^www\./, '');

  return (
    <div
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      style={{
        transform,
        zIndex: 10 - offset,
        opacity: exit ? 0 : 1,
        transition: dragging ? 'none' : `transform ${FLY_MS}ms var(--ease-out-soft), opacity ${FLY_MS}ms ease`,
      }}
      className={cn(
        'bg-card absolute inset-0 flex touch-pan-y flex-col overflow-hidden rounded-2xl border shadow-md select-none',
        top ? 'cursor-grab active:cursor-grabbing' : 'pointer-events-none'
      )}
      aria-hidden={!top}
    >
      {top && lean !== 0 && (
        <span
          className={cn(
            'absolute top-4 z-10 rounded-lg border-2 px-2.5 py-0.5 text-sm font-bold tracking-wide uppercase',
            lean > 0
              ? 'right-4 rotate-6 border-green-600 text-green-600'
              : 'left-4 -rotate-6 border-red-500 text-red-500'
          )}
          style={{ opacity: Math.abs(lean) }}
        >
          {lean > 0 ? 'Add' : 'Skip'}
        </span>
      )}
      <div className="bg-muted relative aspect-[2/1] shrink-0 overflow-hidden">
        {suggestion.image && !imageFailed ? (
          <img
            src={suggestion.image}
            alt=""
            draggable={false}
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
            className="size-full object-cover"
          />
        ) : (
          <div className="from-primary/25 via-primary/10 to-muted flex size-full items-center justify-center bg-linear-to-br">
            <span className="text-primary/70 text-4xl font-semibold">{host.slice(0, 1).toUpperCase()}</span>
          </div>
        )}
        <span className="bg-background/90 absolute bottom-2 left-2 inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] leading-none font-medium capitalize shadow-xs">
          {suggestion.type}
          {suggestion.level && <span className="text-muted-foreground">, {suggestion.level}</span>}
        </span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 p-4">
        <p className="text-muted-foreground truncate text-xs">{host}</p>
        <h3 className="line-clamp-2 text-base leading-snug font-semibold">{suggestion.title}</h3>
        {suggestion.description && (
          <p className="text-muted-foreground line-clamp-3 text-sm">{suggestion.description}</p>
        )}
        {suggestion.why && (
          <p className="bg-primary/5 text-foreground/90 mt-auto flex gap-1.5 rounded-lg p-2 text-xs leading-relaxed">
            <Sparkles className="text-primary mt-0.5 size-3 shrink-0" />
            <span className="line-clamp-3">{suggestion.why}</span>
          </p>
        )}
        <a
          href={suggestion.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1 text-xs underline"
        >
          Open to look first <ExternalLink className="size-3" />
        </a>
      </div>
    </div>
  );
}

// `added` settles to the new item's id (or null if saving failed); null at once for a skip.
type Decision = { suggestion: Suggestion; added: Promise<string | null> | null };

function Finder({ folderId, onClose }: { folderId: string | null; onClose: () => void }) {
  const spaceId = useStore((state) => state.spaceId);
  const folder = useStore((state) => (folderId ? state.folders[folderId] : undefined));
  const provider = useAi((state) => state.settings?.provider);
  const [topic, setTopic] = useState(() =>
    folder ? [folder.title, folder.description].filter(Boolean).join(': ') : ''
  );
  const [focus, setFocus] = useState<Focus>('any');
  const [phase, setPhase] = useState<'ask' | 'loading' | 'deck'>('ask');
  const [step, setStep] = useState(0);
  const [cards, setCards] = useState<Suggestion[]>([]);
  const [index, setIndex] = useState(0);
  const [exit, setExit] = useState<'left' | 'right' | null>(null);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [seen, setSeen] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (phase !== 'loading') return;
    setStep(0);
    const timer = window.setInterval(() => setStep((value) => Math.min(value + 1, LOADING_STEPS.length - 1)), 6000);
    return () => window.clearInterval(timer);
  }, [phase]);

  const find = async () => {
    if (!spaceId || topic.trim().length < 2) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setPhase('loading');
    setNote('');
    try {
      const result = await api.post<{ suggestions: Suggestion[]; searched: boolean; dropped: number }>('/ai/suggest', {
        spaceId,
        folderId,
        topic: topic.trim(),
        focus,
        exclude: seen,
      });
      if (controller.signal.aborted) return;
      setSeen((list) => [...list, ...result.suggestions.map((s) => s.url)]);
      setCards(result.suggestions);
      setIndex(0);
      setDecisions([]);
      setNote(
        result.suggestions.length === 0
          ? 'No new links this time. Try a different wording or focus.'
          : result.dropped > 0
            ? `${result.dropped} suggested link${result.dropped === 1 ? '' : 's'} didn’t open, so ${result.dropped === 1 ? 'it was' : 'they were'} left out.`
            : ''
      );
      setPhase(result.suggestions.length ? 'deck' : 'ask');
    } catch (error) {
      if (controller.signal.aborted) return;
      toast.error(errorText(error));
      setPhase('ask');
    }
  };

  const current = cards[index];
  const decide = (direction: 'left' | 'right') => {
    if (!current || exit) return;
    setExit(direction);
    const suggestion = current;
    window.setTimeout(() => {
      setExit(null);
      setIndex((value) => value + 1);
      // Recorded straight away, so an undo right after always undoes this card.
      const added =
        direction === 'right'
          ? createItem({ kind: 'link', url: suggestion.url, title: suggestion.title, folderId }).then(
              (item) => item?.id ?? null
            )
          : null;
      setDecisions((list) => [...list, { suggestion, added }]);
    }, FLY_MS);
  };

  const undo = async () => {
    const last = decisions.at(-1);
    if (!last || exit) return;
    setDecisions((list) => list.slice(0, -1));
    setIndex((value) => Math.max(0, value - 1));
    const id = await last.added;
    if (id) {
      // Just added, so it goes for good rather than into the Trash.
      await api.post('/items/trash', { ids: [id] }).catch(() => {});
      await purgeItems([id], { confirmed: true });
    }
  };

  const undoRef = useRef(undo);
  const decideRef = useRef(decide);
  useEffect(() => {
    undoRef.current = undo;
    decideRef.current = decide;
  });
  useEffect(() => {
    if (phase !== 'deck') return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest('input, textarea')) return;
      if (event.key === 'ArrowRight') decideRef.current('right');
      else if (event.key === 'ArrowLeft') decideRef.current('left');
      else if (event.key === 'Backspace' || event.key.toLowerCase() === 'z') void undoRef.current();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase]);

  const added = decisions.filter((decision) => decision.added).length;
  const place = folder?.title ?? 'Inbox';
  const searches = provider ? PROVIDERS[provider].name : 'AI';
  const canSearch = provider !== 'ollama';

  if (phase === 'ask' || phase === 'loading') {
    const submit = (event: FormEvent) => {
      event.preventDefault();
      void find();
    };
    return (
      <form onSubmit={submit} className="grid gap-4">
        <div className="relative">
          <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input
            autoFocus
            value={topic}
            onChange={(event) => setTopic(event.target.value)}
            placeholder="A topic, e.g. “Retrieval-augmented generation for beginners”"
            className="h-11 pl-9"
            disabled={phase === 'loading'}
            aria-label="Topic"
          />
        </div>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Kind of resources">
          {FOCUSES.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={focus === id}
              disabled={phase === 'loading'}
              onClick={() => setFocus(id)}
              className={cn(
                'rounded-full border px-3 py-1 text-xs transition-colors duration-(--duration-fast)',
                focus === id ? 'border-primary bg-primary/10 text-foreground' : 'hover:bg-muted text-muted-foreground'
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {phase === 'loading' ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center" aria-live="polite">
            <Loader2 className="text-primary size-6 animate-spin" />
            <p className="text-sm font-medium">{LOADING_STEPS[step]}</p>
            <p className="text-muted-foreground text-xs">This can take up to a minute.</p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                abort.current?.abort();
                setPhase('ask');
              }}
            >
              Cancel
            </Button>
          </div>
        ) : (
          <>
            {note && <p className="text-muted-foreground text-sm">{note}</p>}
            <Button type="submit" disabled={topic.trim().length < 2} className="justify-self-start">
              <Sparkles /> Find resources
            </Button>
            <p className="text-muted-foreground text-xs">
              {canSearch
                ? `${searches} searches the web, then Linkr opens each link to check it works. Links you add go to ${place}.`
                : `Ollama can’t search the web, so suggestions come from what the model knows. Linkr opens each link to check it works. Links you add go to ${place}.`}
            </p>
          </>
        )}
      </form>
    );
  }

  // The deck.
  const finished = index >= cards.length;
  return (
    <div className="grid gap-4">
      {note && <p className="text-muted-foreground text-xs">{note}</p>}
      {finished ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed px-4 py-10 text-center">
          <span className="bg-primary/10 text-primary flex size-10 items-center justify-center rounded-xl">
            <Check className="size-5" />
          </span>
          <p className="text-sm font-medium">
            {added ? `Added ${added} link${added === 1 ? '' : 's'} to ${place}` : 'Nothing added this round'}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" onClick={() => void find()}>
              <RotateCcw /> Find more
            </Button>
            <Button variant="ghost" onClick={() => setPhase('ask')}>
              New topic
            </Button>
            <Button onClick={onClose}>Done</Button>
          </div>
          {decisions.length > 0 && (
            <Button variant="link" size="sm" onClick={() => void undo()}>
              <Undo2 /> Undo the last one
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="relative mx-auto h-[420px] w-full max-w-sm">
            {cards
              .slice(index, index + 3)
              .map((suggestion, offset) => (
                <Card
                  key={suggestion.url}
                  suggestion={suggestion}
                  offset={offset}
                  exit={offset === 0 ? exit : null}
                  onDecide={decide}
                />
              ))
              .reverse()}
          </div>
          <div className="flex items-center justify-center gap-3">
            <Button
              variant="outline"
              size="icon-lg"
              className="size-12 rounded-full text-red-500 hover:text-red-600"
              onClick={() => decide('left')}
              aria-label="Skip (←)"
              title="Skip (←)"
            >
              <X />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="rounded-full"
              disabled={decisions.length === 0}
              onClick={() => void undo()}
              aria-label="Undo (Backspace)"
              title="Undo (Backspace)"
            >
              <Undo2 />
            </Button>
            <Button
              variant="outline"
              size="icon-lg"
              className="size-12 rounded-full text-green-600 hover:text-green-700"
              onClick={() => decide('right')}
              aria-label={`Add to ${place} (→)`}
              title={`Add to ${place} (→)`}
            >
              <Check />
            </Button>
          </div>
          <p className="text-muted-foreground text-center text-xs tabular-nums">
            {index + 1} of {cards.length}
            {added > 0 && ` · ${added} added`} · swipe, or use ← and →
          </p>
        </>
      )}
    </div>
  );
}

// The button beside the add box, and its dialog.
export function FindResourcesButton({ folderId }: { folderId: string | null }) {
  const aiOn = useAiOn();
  const [open, setOpen] = useState(false);
  if (!aiOn) return null;
  return (
    <>
      <Button
        variant="outline"
        className="h-11 shrink-0 rounded-xl px-3"
        onClick={() => setOpen(true)}
        title="Find resources on a topic with AI"
      >
        <Sparkles className="text-primary" /> <span className="hidden sm:inline">Find resources</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="text-primary size-4" /> Find resources
            </DialogTitle>
            <DialogDescription>Suggestions for a topic. Keep what looks useful, skip the rest.</DialogDescription>
          </DialogHeader>
          {open && <Finder folderId={folderId} onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

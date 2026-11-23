import { ArrowUp, Loader2, RotateCcw, Sparkles, Square, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Markdown } from '@/components/ai/Markdown';
import { Button } from '@/components/ui/button';
import { api, ApiError } from '@/lib/api';
import type { ItemKind } from '@/lib/types';
import { cn } from '@/lib/utils';

// "Write with AI" under a note: pick a quick action or say what to write (including what you learned,
// in your own words), watch it being written, then insert it into the note.

// What the notes are about: an item (a link, file or the note itself) or a folder's session notes.
export type AiTarget = { itemId: string; kind: ItemKind } | { folderId: string };

export type WriterActions = {
  // The note as it is now, as Markdown.
  current: () => string;
  // Below the line the cursor was on (or the selection).
  insert: (markdown: string) => void;
  replaceSelection: (markdown: string) => void;
  replaceAll: (markdown: string) => void;
};

type Preset = { label: string; instruction: string; prefill?: boolean };

const FROM_MY_POINTS: Preset = {
  label: 'From my points',
  instruction: 'Write tidy notes on what I learned. My points: ',
  prefill: true,
};

function presetsFor(target: AiTarget, selection: boolean): Preset[] {
  if (selection) {
    return [
      {
        label: 'Improve writing',
        instruction: 'Improve the writing of the selected text: clearer and more concise, same meaning.',
      },
      { label: 'Make shorter', instruction: 'Make the selected text shorter, keeping its key points.' },
      {
        label: 'Explain more',
        instruction: 'Expand the selected text with more explanation and an example, using the source where it helps.',
      },
      {
        label: 'Fix spelling & grammar',
        instruction: 'Fix spelling and grammar in the selected text. Change nothing else.',
      },
      { label: 'Make a list', instruction: 'Turn the selected text into a bullet list.' },
    ];
  }
  if ('folderId' in target) {
    return [
      {
        label: 'Summarise the session',
        instruction: 'Summarise this session: what it covers, then the main ideas from the resources saved in it.',
      },
      {
        label: 'Session plan',
        instruction:
          'Draft a plan for this session: goals, then an outline that uses the saved resources in a sensible order with rough timings, then a closing activity.',
      },
      {
        label: 'Key takeaways',
        instruction: 'List the key takeaways across the resources saved here, as short bullets.',
      },
      {
        label: 'Discussion questions',
        instruction: 'Write 5 discussion questions for this session, based on the saved resources.',
      },
      FROM_MY_POINTS,
    ];
  }
  if (target.kind === 'note') {
    return [
      { label: 'Continue writing', instruction: 'Continue the note from where it ends, in the same style.' },
      {
        label: 'Tidy up',
        instruction:
          'Rewrite the current notes so they are clear and well organised. Keep every point; fix spelling and grammar.',
      },
      { label: 'Summarise', instruction: 'Summarise the current notes in a few bullets.' },
      {
        label: 'Study guide',
        instruction:
          'Turn the notes into a study guide: key terms with definitions, the main ideas, then 3 review questions.',
      },
    ];
  }
  return [
    {
      label: 'Summarise',
      instruction: 'Summarise this resource: a two-sentence overview, then the key points as bullets.',
    },
    FROM_MY_POINTS,
    {
      label: 'Key takeaways',
      instruction: 'List the most important takeaways as short bullets, each with a line of explanation.',
    },
    {
      label: 'Study questions',
      instruction: 'Write 5 questions that check understanding of this resource, each with a brief answer underneath.',
    },
  ];
}

const errorText = (error: unknown) => (error instanceof ApiError ? error.message : 'Something went wrong');

export function AiWriter({
  target,
  selection,
  actions,
  onClose,
  floating = false,
}: {
  target: AiTarget;
  // The text selected when the writer was opened, if any.
  selection: string | null;
  actions: WriterActions;
  onClose: () => void;
  // A card floating over a full-page note, rather than a strip under a panel's editor.
  floating?: boolean;
}) {
  const [instruction, setInstruction] = useState('');
  const [output, setOutput] = useState('');
  const [status, setStatus] = useState<'idle' | 'writing' | 'done' | 'error'>('idle');
  const [error, setError] = useState('');
  const [last, setLast] = useState('');
  const abort = useRef<AbortController | null>(null);
  const outputRef = useRef('');
  const input = useRef<HTMLTextAreaElement>(null);
  const presets = presetsFor(target, !!selection);

  useEffect(() => {
    input.current?.focus();
    return () => abort.current?.abort();
  }, []);

  const show = (text: string) => {
    outputRef.current = text;
    setOutput(text);
  };

  const run = async (request: string) => {
    if (!request.trim()) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    show('');
    setError('');
    setLast(request);
    setStatus('writing');
    const about = 'folderId' in target ? { folderId: target.folderId } : { itemId: target.itemId };
    try {
      const text = await api.stream(
        '/ai/write',
        { ...about, instruction: request, current: actions.current(), selection: selection ?? undefined },
        show,
        controller.signal
      );
      show(text);
      setStatus('done');
    } catch (failure) {
      if (controller.signal.aborted) {
        setStatus(outputRef.current.trim() ? 'done' : 'idle');
        return;
      }
      setError(errorText(failure));
      setStatus('error');
    }
  };

  // Typed requests after a draft revise that draft ("shorter", "add an example").
  const submit = () => {
    const text = instruction.trim();
    if (!text || status === 'writing') return;
    const draft = status === 'done' ? outputRef.current.trim() : '';
    setInstruction('');
    if (input.current) input.current.style.height = 'auto';
    void run(draft ? `${text}\n\nApply that to this draft and reply with the revised draft only:\n\n${draft}` : text);
  };

  const pick = (preset: Preset) => {
    if (preset.prefill) {
      setInstruction(preset.instruction);
      // Focus at once so nothing typed is lost; the caret goes to the end once the text is in.
      input.current?.focus();
      requestAnimationFrame(() => {
        const el = input.current;
        el?.setSelectionRange(el.value.length, el.value.length);
      });
      return;
    }
    void run(preset.instruction);
  };

  const accept = (how: 'insert' | 'replaceSelection' | 'replaceAll') => {
    const text = outputRef.current.trim();
    if (!text) return;
    actions[how](text);
    onClose();
  };

  const subject = selection
    ? 'the selected text'
    : 'folderId' in target
      ? 'this session'
      : target.kind === 'note'
        ? 'this note'
        : 'this resource';

  return (
    <div
      className={cn(
        'bg-card animate-in fade-in slide-in-from-bottom-2 flex min-h-0 shrink-0 flex-col gap-2 p-3 duration-200',
        floating
          ? 'max-h-[55svh] rounded-xl border shadow-lg'
          : 'max-h-[60%] border-t shadow-[0_-8px_24px_-12px_rgb(0_0_0/0.15)]'
      )}
    >
      <div className="flex items-center gap-2">
        <Sparkles className="text-primary size-4" />
        <p className="flex-1 text-sm font-medium">
          Write with AI <span className="text-muted-foreground font-normal">· about {subject}</span>
        </p>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close AI">
          <X />
        </Button>
      </div>

      {selection && (
        <p className="text-muted-foreground border-primary/40 line-clamp-2 border-l-2 pl-2 text-xs italic">
          {selection}
        </p>
      )}

      {status === 'idle' && (
        <div className="flex flex-wrap gap-1.5">
          {presets.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => pick(preset)}
              className="hover:bg-muted rounded-full border px-2.5 py-1 text-xs transition-colors duration-(--duration-fast)"
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}

      {status !== 'idle' && (
        <div className="bg-background min-h-0 flex-1 overflow-y-auto rounded-lg border px-3 py-2" aria-live="polite">
          {output ? (
            <Markdown text={output} />
          ) : status === 'writing' ? (
            <p className="text-muted-foreground flex items-center gap-2 text-sm">
              <Loader2 className="size-4 animate-spin" /> Reading and writing…
            </p>
          ) : null}
          {error && <p className="text-destructive text-sm">{error}</p>}
        </div>
      )}

      {status === 'done' || (status === 'error' && output) ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {selection ? (
            <>
              <Button size="sm" onClick={() => accept('replaceSelection')}>
                Replace selection
              </Button>
              <Button size="sm" variant="outline" onClick={() => accept('insert')}>
                Insert below
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" onClick={() => accept('insert')}>
                Insert
              </Button>
              <Button size="sm" variant="outline" onClick={() => accept('replaceAll')} title="Replace the whole note">
                Replace note
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={() => void run(last)}>
            <RotateCcw /> Try again
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={() => {
              show('');
              setStatus('idle');
            }}
          >
            Discard
          </Button>
        </div>
      ) : null}

      <form
        className={cn(
          'bg-background focus-within:ring-ring/30 flex items-end gap-2 rounded-lg border px-2 py-1.5 shadow-xs focus-within:ring-3',
          status === 'writing' && 'opacity-80'
        )}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <textarea
          ref={input}
          rows={1}
          value={instruction}
          onChange={(event) => {
            setInstruction(event.target.value);
            event.target.style.height = 'auto';
            event.target.style.height = `${Math.min(event.target.scrollHeight, 120)}px`;
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
            if (event.key === 'Escape') {
              event.stopPropagation();
              onClose();
            }
          }}
          placeholder={
            status === 'done'
              ? 'Ask for changes, e.g. “shorter”, “add an example”…'
              : 'Tell AI what to write, or add what you learned…'
          }
          aria-label="What should AI write?"
          className="placeholder:text-muted-foreground max-h-30 min-h-7 flex-1 resize-none bg-transparent py-1 text-sm outline-none"
        />
        {status === 'writing' ? (
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            onClick={() => abort.current?.abort()}
            aria-label="Stop"
          >
            <Square className="fill-current" />
          </Button>
        ) : (
          <Button type="submit" size="icon-sm" disabled={!instruction.trim()} aria-label="Write">
            <ArrowUp />
          </Button>
        )}
      </form>
    </div>
  );
}

import { confirmAction } from '@/components/ConfirmHost';
import { ArrowUp, Check, Loader2, NotebookPen, Sparkles, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Markdown } from '@/components/ai/Markdown';
import { appendMarkdown } from '@/components/editor/BlockEditor';
import { Button } from '@/components/ui/button';
import { api, ApiError } from '@/lib/api';
import type { Item } from '@/lib/types';
import { updateItem, useCanEdit, useStore } from '@/store/store';

// Ask questions about a saved resource. The conversation is yours alone and is kept with the item
// until you clear it; any answer can be added to the item's notes.

type Message = { role: 'user' | 'assistant'; content: string; at?: string };

const STARTERS: Record<string, string[]> = {
  video: ['What is this video about?', 'What should I know before watching?', 'Quiz me on this topic'],
  default: [
    'Summarise this in five bullet points',
    'What are the key ideas, explained simply?',
    'Quiz me with three questions',
    'What should I read or learn next?',
  ],
};

const errorText = (error: unknown) => (error instanceof ApiError ? error.message : 'Something went wrong');

function AnswerActions({ item, text }: { item: Item; text: string }) {
  const canEdit = useCanEdit();
  const [added, setAdded] = useState(false);
  if (!canEdit) return null;
  const add = async () => {
    // The latest saved copy, in case the notes changed since this panel opened.
    const current = useStore.getState().items[item.id] ?? item;
    const save = await appendMarkdown(current.body, current.notes, text);
    await updateItem(item.id, { body: save.body, notes: save.text });
    setAdded(true);
    toast.success('Added to notes');
  };
  return (
    <Button
      variant="ghost"
      size="sm"
      className="text-muted-foreground -ml-2 h-7 self-start"
      disabled={added}
      onClick={() => void add()}
    >
      {added ? <Check /> : <NotebookPen />} {added ? 'Added to notes' : 'Add to notes'}
    </Button>
  );
}

export function AskPanel({ item }: { item: Item }) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [question, setQuestion] = useState('');
  const [pending, setPending] = useState<{ question: string; answer: string } | null>(null);
  const [error, setError] = useState('');
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ messages: Message[] }>(`/ai/items/${item.id}/chat`)
      .then((chat) => !cancelled && setMessages(chat.messages))
      .catch(() => !cancelled && setMessages([]));
    return () => {
      cancelled = true;
      abort.current?.abort();
    };
  }, [item.id]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages, pending?.answer]);

  const ask = async (text: string) => {
    const asked = text.trim();
    if (!asked || pending) return;
    setQuestion('');
    if (input.current) input.current.style.height = 'auto';
    setError('');
    const controller = new AbortController();
    abort.current = controller;
    let answer = '';
    setPending({ question: asked, answer: '' });
    try {
      answer = await api.stream(
        `/ai/items/${item.id}/ask`,
        { question: asked },
        (sofar) => {
          answer = sofar;
          setPending({ question: asked, answer: sofar });
        },
        controller.signal
      );
    } catch (failure) {
      if (!controller.signal.aborted) setError(errorText(failure));
    }
    // The server keeps whatever was answered, even if it stopped part way.
    setMessages((list) => [
      ...(list ?? []),
      ...(answer.trim()
        ? [
            { role: 'user' as const, content: asked },
            { role: 'assistant' as const, content: answer },
          ]
        : []),
    ]);
    if (!answer.trim()) setQuestion(asked);
    setPending(null);
  };

  const clear = async () => {
    if (
      !(await confirmAction({
        title: 'Clear this conversation?',
        description: 'The whole chat about this item is deleted.',
        confirmLabel: 'Clear',
      }))
    )
      return;
    try {
      await api.delete(`/ai/items/${item.id}/chat`);
      setMessages([]);
    } catch (failure) {
      toast.error(errorText(failure));
    }
  };

  const starters = item.kind === 'video' ? STARTERS.video : STARTERS.default;
  const empty = messages !== null && messages.length === 0 && !pending;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {messages === null ? (
          <p className="text-muted-foreground flex items-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" /> Loading…
          </p>
        ) : empty ? (
          <div className="flex flex-col items-start gap-3 pt-4">
            <span className="bg-primary/10 text-primary flex size-9 items-center justify-center rounded-xl">
              <Sparkles className="size-4" />
            </span>
            <div>
              <p className="text-sm font-medium">Ask about “{item.title}”</p>
              <p className="text-muted-foreground mt-0.5 text-sm">
                Answers come from the {item.kind === 'video' ? 'video’s description' : 'saved page'}, your notes and
                highlights. Only you see this conversation.
              </p>
            </div>
            <div className="flex flex-col items-start gap-1.5">
              {starters.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => void ask(starter)}
                  className="hover:bg-muted rounded-full border px-3 py-1 text-left text-xs transition-colors duration-(--duration-fast)"
                >
                  {starter}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {[...messages, ...(pending ? [{ role: 'user' as const, content: pending.question }] : [])].map(
              (message, index) =>
                message.role === 'user' ? (
                  <p
                    key={index}
                    className="bg-muted ml-8 self-end rounded-2xl rounded-br-md px-3 py-2 text-sm whitespace-pre-wrap"
                  >
                    {message.content}
                  </p>
                ) : (
                  <div key={index} className="flex flex-col gap-1">
                    <Markdown text={message.content} />
                    <AnswerActions item={item} text={message.content} />
                  </div>
                )
            )}
            {pending &&
              (pending.answer ? (
                <Markdown text={pending.answer} />
              ) : (
                <p className="text-muted-foreground flex items-center gap-2 text-sm">
                  <Loader2 className="size-4 animate-spin" /> Reading…
                </p>
              ))}
          </div>
        )}
        {error && <p className="text-destructive mt-3 text-sm">{error}</p>}
        <div ref={bottom} />
      </div>
      <div className="border-t p-3">
        <form
          className="bg-background focus-within:ring-ring/30 flex items-end gap-2 rounded-xl border px-2 py-1.5 shadow-xs focus-within:ring-3"
          onSubmit={(event) => {
            event.preventDefault();
            void ask(question);
          }}
        >
          <textarea
            ref={input}
            rows={1}
            value={question}
            onChange={(event) => {
              setQuestion(event.target.value);
              event.target.style.height = 'auto';
              event.target.style.height = `${Math.min(event.target.scrollHeight, 140)}px`;
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void ask(question);
              }
            }}
            placeholder="Ask a question about this…"
            aria-label="Ask a question"
            className="placeholder:text-muted-foreground max-h-36 min-h-7 flex-1 resize-none bg-transparent py-1 text-sm outline-none"
          />
          {pending ? (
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
            <Button type="submit" size="icon-sm" disabled={!question.trim()} aria-label="Ask">
              <ArrowUp />
            </Button>
          )}
        </form>
        {messages && messages.length > 0 && !pending && (
          <button
            type="button"
            onClick={() => void clear()}
            className="text-muted-foreground hover:text-foreground mt-1.5 flex items-center gap-1 text-xs"
          >
            <Trash2 className="size-3" /> Clear conversation
          </button>
        )}
      </div>
    </div>
  );
}

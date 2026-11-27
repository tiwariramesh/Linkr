import { ChevronDown, ChevronUp, Copy, Download, FileSearch, FileText, MoreHorizontal, Printer, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { blocksToMarkdown } from '@/components/editor/blocks/markdown';
import { useEditors } from '@/store/editors';

// Tools for a note page: find and replace, Markdown export, and going to a linked block (?b=<id>).

type Match = { from: number; to: number };

// Matches within each block's text, across formatting (bold, links) that splits it into pieces.
function findMatches(docKey: string, query: string): Match[] {
  const editor = useEditors.getState().entries[docKey]?.editor;
  if (!editor || !query) return [];
  const needle = query.toLowerCase();
  const out: Match[] = [];
  editor._tiptapEditor.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // The block's text, and where each character sits in the document. A link or tag chip counts
    // as one character nothing can match.
    let text = '';
    const at: number[] = [];
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (child.isText && child.text) {
        for (let i = 0; i < child.text.length; i++) at.push(start + i);
        text += child.text;
      } else {
        at.push(start);
        text += '\uFFFC';
      }
    });
    const lower = text.toLowerCase();
    for (let i = lower.indexOf(needle); i !== -1; i = lower.indexOf(needle, i + needle.length)) {
      out.push({ from: at[i], to: at[i + needle.length - 1] + 1 });
    }
    return false;
  });
  return out;
}

// Replaces one match with plain text (never read as HTML or Markdown).
function replaceAt(docKey: string, match: Match, replacement: string) {
  useEditors
    .getState()
    .entries[docKey]?.editor._tiptapEditor.chain()
    .command(({ tr }) => {
      if (replacement) tr.insertText(replacement, match.from, match.to);
      else tr.delete(match.from, match.to);
      return true;
    })
    .run();
}

// The find and replace fields: quiet until focused, then ringed like the app's inputs. The
// Replace and All buttons are sized so both fields end at the same edge (and 40px tall on phones).
const FIELD =
  'bg-background placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/40 h-8 min-w-0 flex-1 rounded-md border px-2 text-sm outline-none transition-[border-color,box-shadow] duration-(--duration-fast) focus-visible:ring-2 max-sm:h-10';

export function FindReplace({ docKey, editable, onClose }: { docKey: string; editable: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [index, setIndex] = useState(0);
  const version = useEditors((state) => state.version[docKey]);
  const input = useRef<HTMLInputElement>(null);
  const matches = findMatches(docKey, query);
  void version; // the count follows the note as it changes
  useEffect(() => input.current?.focus(), []);

  const select = (match: Match | undefined) => {
    const tiptap = useEditors.getState().entries[docKey]?.editor._tiptapEditor;
    if (!tiptap || !match) return;
    tiptap.chain().setTextSelection(match).scrollIntoView().run();
  };
  const go = (step: 1 | -1) => {
    if (!matches.length) return;
    const next = (index + step + matches.length) % matches.length;
    setIndex(next);
    select(matches[next]);
  };
  const replaceOne = () => {
    const match = matches[Math.min(index, matches.length - 1)];
    if (!match) return;
    replaceAt(docKey, match, replacement);
    // On to the next match after the text just put in (which may itself match: "cat" → "cats").
    const after = match.from + replacement.length;
    const rest = findMatches(docKey, query);
    const next = rest.findIndex((m) => m.from >= after);
    const pick = next === -1 ? 0 : next;
    setIndex(pick);
    select(rest[pick]);
  };
  const replaceAll = () => {
    const tiptap = useEditors.getState().entries[docKey]?.editor._tiptapEditor;
    if (!tiptap || !matches.length) return;
    const count = matches.length;
    tiptap
      .chain()
      .command(({ tr }) => {
        for (const match of [...matches].reverse()) {
          if (replacement) tr.insertText(replacement, match.from, match.to);
          else tr.delete(match.from, match.to);
        }
        return true;
      })
      .run();
    toast.success(`Replaced ${count} ${count === 1 ? 'match' : 'matches'}`);
  };

  return (
    <div
      role="search"
      className="bg-popover animate-in fade-in slide-in-from-top-1 sticky top-2 z-20 mx-3 mb-3 grid gap-1.5 rounded-lg border p-1.5 shadow-md duration-(--duration-base) ease-(--ease-out-soft) sm:mx-[54px]"
    >
      <div className="flex items-center gap-1.5">
        <input
          ref={input}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              go(event.shiftKey ? -1 : 1);
            }
            if (event.key === 'Escape') onClose();
          }}
          placeholder="Find in this note"
          aria-label="Find"
          className={FIELD}
        />
        <span className="text-muted-foreground w-14 shrink-0 text-center text-xs tabular-nums" aria-live="polite">
          {query ? `${matches.length ? Math.min(index + 1, matches.length) : 0} of ${matches.length}` : ''}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          className="max-sm:size-10"
          onClick={() => go(-1)}
          aria-label="Previous match"
          disabled={!matches.length}
        >
          <ChevronUp />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="max-sm:size-10"
          onClick={() => go(1)}
          aria-label="Next match"
          disabled={!matches.length}
        >
          <ChevronDown />
        </Button>
        <Button variant="ghost" size="icon-sm" className="max-sm:size-10" onClick={onClose} aria-label="Close find">
          <X />
        </Button>
      </div>
      {editable && (
        <div className="flex items-center gap-1.5">
          <input
            value={replacement}
            onChange={(event) => setReplacement(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                replaceOne();
              }
              if (event.key === 'Escape') onClose();
            }}
            placeholder="Replace with"
            aria-label="Replace with"
            className={FIELD}
          />
          <Button
            variant="ghost"
            size="sm"
            className="w-[76px] max-sm:h-10 max-sm:w-[94px]"
            onClick={replaceOne}
            disabled={!matches.length}
          >
            Replace
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="w-[76px] max-sm:h-10 max-sm:w-[94px]"
            onClick={replaceAll}
            disabled={!matches.length}
          >
            All
          </Button>
        </div>
      )}
    </div>
  );
}

// The note as Markdown: its title as the heading, links to other notes as web links.
export function noteMarkdown(docKey: string, title: string): string | null {
  const editor = useEditors.getState().entries[docKey]?.editor;
  if (!editor) return null;
  return `# ${title}\n\n${blocksToMarkdown(editor, editor.document).trim()}\n`;
}

export function NoteMenu({ docKey, title, onFind }: { docKey: string; title: string; onFind: () => void }) {
  const findChosen = useRef(false);
  const download = () => {
    const markdown = noteMarkdown(docKey, title);
    if (!markdown) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
    link.download = `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Note'}.md`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  // HTML, Word and printing (lib/note-export.ts, loaded when first used).
  const exportAs = (kind: 'html' | 'docx' | 'print') => {
    const editor = useEditors.getState().entries[docKey]?.editor;
    if (!editor) return;
    const blocks = editor.document;
    void import('@/lib/note-export')
      .then((m) =>
        kind === 'html'
          ? m.downloadHtml(blocks, title)
          : kind === 'docx'
            ? m.downloadDocx(blocks, title)
            : m.printNote(blocks, title)
      )
      .catch(() => toast.error('Couldn’t export this note'));
  };
  const copy = () => {
    const markdown = noteMarkdown(docKey, title);
    if (markdown) void navigator.clipboard?.writeText(markdown).then(() => toast.success('Copied as Markdown'));
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground max-sm:size-10"
          aria-label="Note options"
          title="Note options"
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-52"
        // Find opens its own box: the menu mustn't take the focus back to its button as it closes.
        onCloseAutoFocus={(event) => {
          if (findChosen.current) event.preventDefault();
          findChosen.current = false;
        }}
      >
        <DropdownMenuItem
          onSelect={() => {
            findChosen.current = true;
            onFind();
          }}
        >
          <FileSearch /> Find and replace
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={download}>
          <Download /> Download as Markdown
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={copy}>
          <Copy /> Copy as Markdown
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => exportAs('html')}>
          <Download /> Download as web page
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => exportAs('docx')}>
          <FileText /> Download as Word
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => exportAs('print')}>
          <Printer /> Print or save as PDF
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Opened at a block (a backlink, a bookmark, a block link): scroll to it and flash it. The flash is a
// passing style rule: the editor undoes changes made directly to its own elements.
export function useGoToBlock(docKey: string) {
  const [params, setParams] = useSearchParams();
  const blockId = params.get('b');
  const entry = useEditors((state) => state.entries[docKey]);
  useEffect(() => {
    if (!blockId || !entry) return;
    let tries = 0;
    let timer = 0;
    let style: HTMLStyleElement | null = null;
    const selector = `[data-id="${CSS.escape(blockId)}"]`;
    const go = () => {
      const element = entry.editor.domElement?.querySelector<HTMLElement>(selector);
      if (element) {
        element.scrollIntoView({ block: 'center', behavior: 'smooth' });
        style = document.createElement('style');
        style.dataset.blockFlash = blockId;
        style.textContent = `.bn-block-outer${selector} > .bn-block > .bn-block-content { border-radius: var(--radius-sm); animation: block-flash 1.8s var(--ease-out-soft); }`;
        document.head.append(style);
        const flash = style;
        window.setTimeout(() => flash.remove(), 1900);
        // Done with it: coming back to this tab later shouldn't jump to the block again.
        setParams(
          (current) => {
            const next = new URLSearchParams(current);
            next.delete('b');
            return next;
          },
          { replace: true }
        );
      } else if (tries++ < 25) timer = window.setTimeout(go, 100);
    };
    go();
    return () => window.clearTimeout(timer);
  }, [blockId, entry, setParams]);
}

import { BlockNoteEditor, BlockNoteSchema, defaultBlockSpecs, defaultInlineContentSpecs } from '@blocknote/core';
import { createReactBlockSpec, createReactInlineContentSpec } from '@blocknote/react';
import DOMPurify from 'dompurify';
import { CornerDownRight, FileText, Folder as FolderIcon, Link2Off } from 'lucide-react';
import { useContext, useEffect, useState, type FormEvent, type MouseEvent } from 'react';
import { Callout } from '@/components/editor/blocks/callout';
import { Column, ColumnList } from '@/components/editor/blocks/columns';
import { MathBlock, MathInline } from '@/components/editor/blocks/math';
import { MermaidBlock } from '@/components/editor/blocks/mermaid';
import { DoneTasksBlock, DueTasksBlock, TaskBlock, TaskRefBlock } from '@/components/editor/blocks/tasks';
import { WebEmbed } from '@/components/editor/blocks/webEmbed';
import { LinkContext } from '@/components/editor/linkContext';
import { videoEmbedUrl } from '@/lib/embed';
import { openTarget, parseTarget, targetPath, useTargetTitle } from '@/lib/targets';
import { cn } from '@/lib/utils';
import type { BlockAttrs } from '@/store/editors';
import { useStore } from '@/store/store';
import { useUi } from '@/store/ui';

// What a note can hold: BlockNote's blocks, plus Linkr's own: a YouTube/Vimeo player, a block shown
// from another note, a [[reference]] to an item, folder or block, and a #tag. The server reads the
// references, embeds and tags to work out backlinks (server/src/lib/note-index.ts).

// A YouTube or Vimeo video playing inside the note. Pasting a video link makes one; so does "/video".
const VideoEmbed = createReactBlockSpec(
  { type: 'embed', propSchema: { url: { default: '' } }, content: 'none' },
  {
    render: ({ block, editor }) => {
      const src = videoEmbedUrl(block.props.url);
      if (src) {
        return (
          <div className="my-1 aspect-video w-full overflow-hidden rounded-lg bg-black" contentEditable={false}>
            <iframe
              src={src}
              title="Video"
              className="size-full border-0"
              allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
              allowFullScreen
              // YouTube refuses to play without knowing which site embeds it; Linkr's default policy sends nothing.
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        );
      }
      const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const url = new FormData(event.currentTarget).get('url')?.toString().trim() ?? '';
        if (url) editor.updateBlock(block, { props: { url } });
      };
      return (
        <form onSubmit={submit} contentEditable={false} className="bg-muted flex w-full gap-2 rounded-lg p-2">
          <input
            name="url"
            autoFocus
            defaultValue={block.props.url}
            placeholder="Paste a YouTube or Vimeo link and press Enter"
            className="bg-background min-w-0 flex-1 rounded-md border px-2 py-1 text-sm outline-none"
          />
        </form>
      );
    },
    // Videos embedded in notes written with the earlier editor.
    parse: (element) => {
      if (!element.matches('div[data-youtube-video]')) return undefined;
      const src = element.querySelector('iframe')?.getAttribute('src');
      return src ? { url: src } : undefined;
    },
    toExternalHTML: ({ block }) => <a href={block.props.url}>{block.props.url}</a>,
  }
);

const absolute = (target: string) => {
  const path = targetPath(target);
  return path ? window.location.origin + path : '#';
};

// Following a link inside the editor: a plain click opens it (Ctrl for a new tab, Alt beside), and
// the press doesn't move the cursor.
const followProps = (target: string) => ({
  onMouseDown: (event: MouseEvent) => event.preventDefault(),
  onClick: (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    openTarget(target, event);
  },
  onAuxClick: (event: MouseEvent) => {
    if (event.button !== 1) return;
    event.preventDefault();
    openTarget(target, event);
  },
});

// [[A reference]] to an item, a folder, or one block of a note. Shows the current title, so renaming
// the note renames its references.
function RefChip({ target, label }: { target: string; label: string }) {
  const parsed = parseTarget(target);
  const resolver = useContext(LinkContext);
  const storeTitle = useTargetTitle(target);
  const title = resolver ? resolver.title(target) : storeTitle;
  const gone = title === null;
  // On a public page: plain text, since the reader can't open anything outside the shared folder.
  if (resolver) {
    return (
      <span contentEditable={false} className="text-primary font-medium">
        {(parsed?.block ? label : title) || label || 'a note'}
      </span>
    );
  }
  const Icon = gone ? Link2Off : parsed?.block ? CornerDownRight : parsed?.kind === 'folder' ? FolderIcon : FileText;
  const text = parsed?.block ? label || title || 'Block' : (title ?? label) || 'Untitled';
  return (
    <span
      contentEditable={false}
      role="link"
      title={gone ? 'This note is gone' : parsed?.block && title ? `In “${title}”` : undefined}
      className={cn(
        'mx-px inline-flex cursor-pointer items-baseline gap-0.5 rounded px-0.5 align-baseline',
        gone
          ? 'text-muted-foreground line-through'
          : 'text-primary decoration-primary/40 hover:bg-primary/10 underline underline-offset-2'
      )}
      {...followProps(target)}
    >
      <Icon className="size-[0.85em] shrink-0 translate-y-[0.1em] self-center" />
      {text}
    </span>
  );
}

const RefInline = createReactInlineContentSpec(
  { type: 'ref', propSchema: { target: { default: '' }, label: { default: '' } }, content: 'none' },
  {
    render: ({ inlineContent }) => <RefChip target={inlineContent.props.target} label={inlineContent.props.label} />,
    toExternalHTML: ({ inlineContent }) => (
      <a href={absolute(inlineContent.props.target)}>{inlineContent.props.label || 'Linked note'}</a>
    ),
  }
);

// #tag: one of the space's tags, written into the text. Clicking it shows what else uses it.
function TagChip({ tagId, label }: { tagId: string; label: string }) {
  const title = useStore((state) => state.tags[tagId]?.title);
  const resolver = useContext(LinkContext);
  if (resolver) return <span className="text-primary">#{label}</span>;
  return (
    <span
      contentEditable={false}
      role="button"
      title="Show everything with this tag"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => useUi.setState({ tagFocus: tagId })}
      className="bg-primary/10 text-primary hover:bg-primary/15 mx-px inline-flex cursor-pointer items-baseline rounded px-1 align-baseline text-[0.95em]"
    >
      #{title ?? label}
    </span>
  );
}

const TagInline = createReactInlineContentSpec(
  { type: 'tag', propSchema: { tagId: { default: '' }, label: { default: '' } }, content: 'none' },
  {
    render: ({ inlineContent }) => <TagChip tagId={inlineContent.props.tagId} label={inlineContent.props.label} />,
    toExternalHTML: ({ inlineContent }) => <span>#{inlineContent.props.label}</span>,
  }
);

// @Someone: a person in this shared space, mentioned in the note. Saving tells them once (2.10).
function MentionChip({ label }: { label: string }) {
  return (
    <span
      contentEditable={false}
      className="bg-task-soft text-task mx-px inline-flex items-baseline rounded px-1 align-baseline text-[0.95em] font-medium"
    >
      @{label}
    </span>
  );
}

const MentionInline = createReactInlineContentSpec(
  { type: 'mention', propSchema: { userId: { default: '' }, label: { default: '' } }, content: 'none' },
  {
    render: ({ inlineContent }) => <MentionChip label={inlineContent.props.label} />,
    toExternalHTML: ({ inlineContent }) => <span>@{inlineContent.props.label}</span>,
  }
);

// ---- A block from another note, shown live ----

type JsonBlock = { id?: string; type?: string; props?: { level?: number }; children?: JsonBlock[] };

// The block (a heading brings its section with it: everything up to the next heading of the same
// or a higher level), or the whole note when no block is named.
export function pickBlocks(blocks: JsonBlock[], blockId: string | null): JsonBlock[] | null {
  if (!blockId) return blocks;
  const search = (list: JsonBlock[]): JsonBlock[] | null => {
    const index = list.findIndex((block) => block.id === blockId);
    if (index >= 0) {
      const block = list[index];
      if (block.type !== 'heading') return [block];
      const level = block.props?.level ?? 1;
      const section = [block];
      for (const next of list.slice(index + 1)) {
        if (next.type === 'heading' && (next.props?.level ?? 1) <= level) break;
        section.push(next);
      }
      return section;
    }
    for (const block of list) {
      const found = block.children?.length ? search(block.children) : null;
      if (found) return found;
    }
    return null;
  };
  return search(blocks);
}

let headless: BlockNoteEditor<any, any, any> | null = null;
export const headlessEditor = () => (headless ??= BlockNoteEditor.create({ schema }));

function embedHtml(body: string | null | undefined, blockId: string | null): string | null {
  let parsed: { type?: string; blocks?: JsonBlock[] } | null = null;
  try {
    parsed = body ? JSON.parse(body) : null;
  } catch {
    parsed = null;
  }
  if (parsed?.type !== 'blocks' || !parsed.blocks) return null;
  const picked = pickBlocks(parsed.blocks, blockId);
  if (!picked?.length) return null;
  try {
    return DOMPurify.sanitize(headlessEditor().blocksToHTMLLossy(picked as never));
  } catch {
    // A note the editor can't read (an unknown block, odd props) shows as missing, not a crash.
    return null;
  }
}

function EmbedView({ target }: { target: string }) {
  const parsed = parseTarget(target);
  const resolver = useContext(LinkContext);
  const storeTitle = useTargetTitle(target);
  const storeBody = useStore((state) =>
    parsed ? (parsed.kind === 'item' ? state.items[parsed.id]?.body : state.folders[parsed.id]?.body) : null
  );
  const title = resolver ? resolver.title(target) : storeTitle;
  const body = resolver ? resolver.body(target) : storeBody;
  const block = parsed?.block ?? null;
  // BlockNote draws links and tags to HTML with React itself (flushSync), which React refuses during
  // a render: so the HTML is made after it, outside React's work.
  const [html, setHtml] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const timer = window.setTimeout(() => setHtml(embedHtml(body, block)), 0);
    return () => window.clearTimeout(timer);
  }, [body, block]);
  return (
    <div
      contentEditable={false}
      className="bn-embed bg-muted/40 my-1 w-full rounded-lg border-l-2 border-primary/50 py-2 pr-3 pl-4"
    >
      <button
        type="button"
        className="text-muted-foreground hover:text-foreground mb-1 flex items-center gap-1 text-xs"
        {...followProps(target)}
      >
        <CornerDownRight className="size-3" />{' '}
        {title ?? (resolver ? 'A note that isn’t shared' : 'A note that is gone')}
      </button>
      {html ? (
        <div className="prose prose-sm dark:prose-invert max-w-none" dangerouslySetInnerHTML={{ __html: html }} />
      ) : html === null ? (
        <p className="text-muted-foreground text-sm italic">
          {resolver && title === null ? 'Not part of this shared folder.' : 'This block no longer exists.'}
        </p>
      ) : null}
    </div>
  );
}

const BlockEmbed = createReactBlockSpec(
  { type: 'blockEmbed', propSchema: { target: { default: '' } }, content: 'none' },
  {
    render: ({ block }) => <EmbedView target={block.props.target} />,
    toExternalHTML: ({ block }) => (
      <p>
        <a href={absolute(block.props.target)}>Embedded from Linkr</a>
      </p>
    ),
  }
);

export const schema = BlockNoteSchema.create({
  blockSpecs: {
    ...defaultBlockSpecs,
    embed: VideoEmbed(),
    blockEmbed: BlockEmbed(),
    // Phase 9c blocks: see components/editor/blocks/.
    callout: Callout(),
    math: MathBlock(),
    mermaid: MermaidBlock(),
    columnList: ColumnList(),
    column: Column(),
    webEmbed: WebEmbed(),
    // 2.5: tasks in notes (components/editor/blocks/tasks.tsx).
    task: TaskBlock(),
    // Task blocks written with the first To-do build (2.0).
    taskRef: TaskRefBlock(),
    dueTasks: DueTasksBlock(),
    doneTasks: DoneTasksBlock(),
  },
  inlineContentSpecs: {
    ...defaultInlineContentSpecs,
    ref: RefInline,
    tag: TagInline,
    math: MathInline,
    mention: MentionInline,
  },
});
export type Editor = typeof schema.BlockNoteEditor;
export type Block = typeof schema.Block;
export type PartialBlock = typeof schema.PartialBlock;

// Block properties sit beside the blocks, by block id (BlockNote's blocks have a fixed set of props).
export type Stored = { type: 'blocks'; blocks: PartialBlock[]; attrs?: BlockAttrs } | { type: 'doc' };

export function parseBody(body: string | null): Stored | null {
  try {
    return body ? (JSON.parse(body) as Stored) : null;
  } catch {
    return null;
  }
}

// Plain text for cards, previews and search: one line per block. References read as their label,
// tags as #tag.
type Inline = { type: string; text?: string; content?: Inline[]; props?: { label?: string } };
export const inlineText = (content: unknown): string => {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return (content as Inline[])
      .map((part) =>
        part.type === 'ref'
          ? (part.props?.label ?? '')
          : part.type === 'tag'
            ? `#${part.props?.label ?? ''}`
            : part.type === 'mention'
              ? `@${part.props?.label ?? ''}`
              : (part.text ?? inlineText(part.content))
      )
      .join('');
  }
  if (content && typeof content === 'object' && 'rows' in content) {
    const rows = (content as { rows: { cells: unknown[] }[] }).rows;
    return rows
      .map((row) => row.cells.map((cell) => inlineText((cell as { content?: unknown }).content ?? cell)).join(' | '))
      .join('\n');
  }
  return '';
};

// A task block reads as a checklist line, so previews and search find the task's words.
function taskLine(taskId: string): string {
  const task = useStore.getState().tasks[taskId];
  return task ? `${task.doneAt ? '[x]' : '[ ]'} ${task.title}` : '';
}

export function blocksToText(blocks: Block[]): string {
  const lines: string[] = [];
  const walk = (block: Block) => {
    const props = block.props as { url?: string; title?: string; caption?: string; name?: string };
    const text =
      block.type === 'embed'
        ? block.props.url
        : block.type === 'webEmbed'
          ? [props.title, props.url].filter(Boolean).join(' ')
          : block.type === 'audio'
            ? props.caption || props.name || ''
            : block.type === 'blockEmbed' || block.type === 'dueTasks' || block.type === 'doneTasks'
              ? ''
              : block.type === 'task' || block.type === 'taskRef'
                ? taskLine((block.props as { taskId: string }).taskId)
                : inlineText(block.content);
    if (text.trim()) lines.push(text);
    (block.children ?? []).forEach(walk);
  };
  blocks.forEach(walk);
  return lines.join('\n').trim();
}

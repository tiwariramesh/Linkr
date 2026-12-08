import { reducedMotion } from '@/lib/theme';
import '@blocknote/shadcn/style.css';
import { BlockNoteEditor, filterSuggestionItems, insertOrUpdateBlockForSlashMenu } from '@blocknote/core';
import { SuggestionMenu } from '@blocknote/core/extensions';
import type { Transaction } from '@tiptap/pm/state';
import {
  FormattingToolbar,
  FormattingToolbarController,
  getDefaultReactSlashMenuItems,
  getFormattingToolbarItems,
  SideMenu,
  SideMenuController,
  SuggestionMenuController,
  useComponentsContext,
  useCreateBlockNote,
} from '@blocknote/react';
import { BlockNoteView } from '@blocknote/shadcn';
import { AtSign, Blocks, CircleCheckBig, LayoutTemplate, MonitorPlay, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AiWriter, type AiTarget, type WriterActions } from '@/components/ai/AiWriter';
import {
  blocksToText,
  inlineText,
  parseBody,
  schema,
  type Block,
  type Editor,
  type PartialBlock,
  type Stored,
} from '@/components/editor/schema';
import { attrsStyle, cleanAttrs, noteJson } from '@/components/editor/blockAttrs';
import { BlockPropertiesDialog } from '@/components/editor/BlockProperties';
import { blocksToMarkdown } from '@/components/editor/blocks/markdown';
import { extraSlashItems } from '@/components/editor/blocks/slash';
import {
  EmbedPicker,
  mentionItems,
  NoteBlockMenu,
  NoteContext,
  tagItems,
  TemplatePicker,
  type NoteContextValue,
} from '@/components/editor/menus';
import { usePane } from '@/components/workspace/pane';
import { templateBlocks, type Template } from '@/lib/templates';
import { videoEmbedUrl } from '@/lib/embed';
import { fileUrl } from '@/lib/items';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { useAiOn } from '@/store/ai';
import { bumpEditor, registerEditor, setSaveStatus, type BlockAttrs } from '@/store/editors';
import { useCanEdit, useStore } from '@/store/store';
import { openAddTask } from '@/store/addTask';
import { keepActiveTab } from '@/store/workspace';
import { uploadFiles, whenUploaded } from '@/store/uploads';

// Notes use BlockNote: a Notion-style block editor on ProseMirror. Type "/" for any kind of block, drag
// blocks by the handle on their left, select text for formatting. Notes are stored as
// { type: 'blocks', blocks, attrs? } (attrs: block properties, see blockAttrs.ts) and saved as you type.

export type EditorSave = { body: string; text: string };

const SAVE_DELAY_MS = 700;

// What a new editor starts with. Plain-text notes become one paragraph per line; earlier-editor
// documents start empty and are converted just after (see useLegacyConversion).
function initialBlocks(stored: Stored | null, fallbackText: string): PartialBlock[] | undefined {
  if (stored?.type === 'blocks' && stored.blocks.length) return stored.blocks;
  if (stored || !fallbackText.trim()) return undefined;
  return fallbackText.split('\n').map((line) => ({ type: 'paragraph', content: line }));
}

function useLegacyConversion(editor: Editor, stored: Stored | null, applying: { current: boolean }) {
  useEffect(() => {
    if (stored?.type !== 'doc') return;
    let cancelled = false;
    void import('./legacy').then(({ legacyHtml }) => {
      if (cancelled) return;
      const blocks = editor.tryParseHTMLToBlocks(legacyHtml(stored as never));
      applying.current = true;
      editor.replaceBlocks(editor.document, blocks.length ? blocks : [{ type: 'paragraph' }]);
      applying.current = false;
    });
    return () => {
      cancelled = true;
    };
  }, [editor, stored, applying]);
}

// Adds Markdown (an AI answer) to the end of a saved note without opening it in an editor.
export async function appendMarkdown(body: string | null, fallbackText: string, markdown: string): Promise<EditorSave> {
  return appendBlocks(body, fallbackText, (editor) => editor.tryParseMarkdownToBlocks(markdown));
}

// Adds blocks (a quote from the page, a link to a note) to the end of a saved note.
export async function appendBlocks(
  body: string | null,
  fallbackText: string,
  make: PartialBlock[] | ((editor: Editor) => PartialBlock[])
): Promise<EditorSave> {
  const stored = parseBody(body);
  const editor = BlockNoteEditor.create({ schema });
  let existing: PartialBlock[] = initialBlocks(stored, fallbackText) ?? [];
  if (stored?.type === 'doc') {
    const { legacyHtml } = await import('./legacy');
    existing = editor.tryParseHTMLToBlocks(legacyHtml(stored as never));
  }
  // A note that ends in an empty line takes the new blocks in its place.
  const last = existing.at(-1) as Block | undefined;
  if (last && last.type === 'paragraph' && !(last.children ?? []).length && !inlineText(last.content).trim())
    existing.pop();
  const added = (typeof make === 'function' ? make(editor) : make) as Block[];
  const before = stored ? blocksToText(existing as Block[]) : fallbackText.trim();
  return {
    body: noteJson([...existing, ...added] as Block[], stored?.type === 'blocks' ? cleanAttrs(stored.attrs) : {}),
    text: [before, blocksToText(added)].filter(Boolean).join('\n'),
  };
}

// Files added to a note (pasted, dropped or from the "/" menu) become items in the folder, like
// anything else saved there; the note shows them from their saved copy.
async function uploadFor(file: File, folderId: string | null) {
  const [id] = uploadFiles([file], folderId);
  const item = id ? await whenUploaded(id) : undefined;
  if (!item?.file) throw new Error('Upload failed');
  return fileUrl(item.file);
}

// `folderId` undefined turns uploads off (private drafts: uploads become folder items everyone can see).
function useNoteEditor(
  body: string | null,
  fallbackText: string,
  placeholder: string,
  folderId: string | null | undefined
) {
  const folderRef = useRef(folderId);
  useEffect(() => {
    folderRef.current = folderId ?? null;
  });
  const [stored] = useState(() => parseBody(body));
  const editor = useCreateBlockNote(
    {
      schema,
      initialContent: initialBlocks(stored, fallbackText),
      placeholders: { emptyDocument: placeholder, default: "Type '/' for commands" },
      uploadFile: folderId === undefined ? undefined : (file) => uploadFor(file, folderRef.current ?? null),
      // A pasted YouTube or Vimeo link becomes a player.
      pasteHandler: ({ event, editor: target, defaultPasteHandler }) => {
        const text = event.clipboardData?.getData('text/plain').trim() ?? '';
        if (text && !/\s/.test(text) && videoEmbedUrl(text)) {
          const at = target.getTextCursorPosition().block;
          target.insertBlocks([{ type: 'embed', props: { url: text } }], at, 'after');
          return true;
        }
        return defaultPasteHandler();
      },
    },
    []
  );
  return { editor, stored };
}

// The standard "/" menu plus a YouTube/Vimeo block, placed with the other media so its group stays together,
// and "Ask AI" first when AI is on.
type SlashExtras = {
  askAi: (() => void) | null;
  link: () => void;
  embed: () => void;
  template: () => void;
  task: (() => void) | null;
};

function slashItems(editor: Editor, extras: SlashExtras) {
  // Linkr's extra blocks (callouts, columns, maths, diagrams, web pages) join their groups.
  const items = getDefaultReactSlashMenuItems(editor);
  for (const extra of extraSlashItems(editor)) {
    const at = items.findLastIndex((item) => item.group === extra.group);
    items.splice(at < 0 ? items.length : at + 1, 0, extra);
  }
  const askAi = extras.askAi;
  if (askAi) {
    items.unshift({
      title: 'Ask AI',
      subtext: 'Summarise, write up what you learned, or anything else',
      aliases: ['ai', 'write', 'summarise', 'summarize', 'generate'],
      group: 'AI',
      icon: <Sparkles size={18} />,
      onItemClick: askAi,
    });
  }
  const video = {
    title: 'YouTube or Vimeo',
    subtext: 'Play a video inside the note',
    aliases: ['youtube', 'vimeo', 'video', 'embed'],
    group: 'Media',
    icon: <MonitorPlay size={18} />,
    onItemClick: () => insertOrUpdateBlockForSlashMenu(editor, { type: 'embed' }),
  };
  const lastMedia = items.findLastIndex((item) => item.group === 'Media');
  const all =
    lastMedia < 0 ? [...items, video] : [...items.slice(0, lastMedia + 1), video, ...items.slice(lastMedia + 1)];
  const connect = [
    ...(extras.task
      ? [
          {
            title: 'Task',
            subtext: 'A to-do with a date and estimate, also listed in To-do',
            aliases: ['task', 'todo', 'to-do', 'action', 'reminder'],
            group: 'Connect',
            icon: <CircleCheckBig size={18} />,
            onItemClick: extras.task,
          },
        ]
      : []),
    {
      title: 'Link to a note',
      subtext: 'A note, folder or block (or type @ or [[)',
      aliases: ['link', 'ref', 'reference', 'mention', '[['],
      group: 'Connect',
      icon: <AtSign size={18} />,
      onItemClick: extras.link,
    },
    {
      title: 'Embed a block',
      subtext: 'Show a block from another note, kept up to date',
      aliases: ['embed', 'transclude', 'quote block'],
      group: 'Connect',
      icon: <Blocks size={18} />,
      onItemClick: extras.embed,
    },
    {
      title: 'Template',
      subtext: 'Session plan, lecture notes, your own…',
      aliases: ['template', 'snippet'],
      group: 'Connect',
      icon: <LayoutTemplate size={18} />,
      onItemClick: extras.template,
    },
  ];
  // After the AI item (when there is one), before the basic blocks.
  return askAi ? [all[0], ...connect, ...all.slice(1)] : [...connect, ...all];
}

// "Ask AI" at the start of the toolbar that appears over selected text.
function AskAiButton({ onClick }: { onClick: () => void }) {
  const Components = useComponentsContext()!;
  return (
    <Components.FormattingToolbar.Button
      mainTooltip="Ask AI to rewrite, shorten or explain the selection"
      icon={<Sparkles size={16} />}
      onClick={onClick}
      className="text-primary"
    >
      Ask AI
    </Components.FormattingToolbar.Button>
  );
}

// Zooming into a block hides everything else (by CSS, so editing carries on in the real note).
function zoomStyle(editor: Editor, blockId: string, scope: string, extra: string[]): string | null {
  const path: Block[] = [];
  const find = (list: Block[]): boolean => {
    for (const block of list) {
      path.push(block);
      if (block.id === blockId) return true;
      if (find(block.children as Block[])) return true;
      path.pop();
    }
    return false;
  };
  if (!find(editor.document as Block[])) return null;
  const target = path[path.length - 1];
  const parentList = (path.length > 1 ? path[path.length - 2].children : editor.document) as Block[];
  const shown = [target.id, ...extra.filter((id) => id !== target.id && editor.getBlock(id))];
  if (target.type === 'heading') {
    const level = (target.props as { level?: number }).level ?? 1;
    for (const next of parentList.slice(parentList.findIndex((b) => b.id === target.id) + 1)) {
      if (next.type === 'heading' && ((next.props as { level?: number }).level ?? 1) <= level) break;
      shown.push(next.id);
    }
  }
  const ancestors = path.slice(0, -1).map((block) => block.id);
  // Ids come from the stored note, which other members of a shared space can write: escape them.
  const sel = (id: string) => `${scope} .bn-block-outer[data-id="${CSS.escape(id)}"]`;
  return [
    `${scope} .bn-block-group > .bn-block-outer { display: none; }`,
    [...ancestors, ...shown].map((id) => `${sel(id)}`).join(', ') + ' { display: block; }',
    shown.map((id) => `${sel(id)} .bn-block-outer`).join(', ') + ' { display: block; }',
    ancestors.length
      ? ancestors.map((id) => `${sel(id)} > .bn-block > .bn-block-content`).join(', ') + ' { display: none; }'
      : '',
  ].join('\n');
}

// "@", "[[" and "#" open their menus only where a word starts (so "me@example.com", "issue #12" and
// "C#" stay text), and never in code.
const startsWord = (tr: Transaction) => {
  const { $from } = tr.selection;
  if ($from.parent.type.spec.code || $from.marks().some((mark) => mark.type.name === 'code')) return false;
  const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 2), $from.parentOffset, undefined, ' ');
  // For "[[" the first "[" is already typed, so look one further back.
  const previous = before.endsWith('[') ? before.slice(0, -1) : before;
  return previous === '' || /[\s([{"'“‘]$/.test(previous);
};

type WriterState = { selection: string | null; range: { from: number; to: number } | null; blockId: string | null };

// Puts a whole saved body into the editor (a change from elsewhere, or a restored version).
function applyStored(editor: Editor, next: Stored, applying: { current: boolean }) {
  if (next.type !== 'blocks') return;
  applying.current = true;
  editor.replaceBlocks(editor.document, next.blocks.length ? next.blocks : [{ type: 'paragraph' }]);
  applying.current = false;
}

const blockIsEmpty = (block: Block) =>
  block.type === 'paragraph' && !inlineText(block.content).trim() && block.children.length === 0;

// Notes that save themselves. Edits from other devices replace the text only while there are no
// unsaved changes here.
//
// "page" is the full note: no scroll area or status bar of its own (the page around it scrolls and
// shows the status), registered with the workspace so the outline panel and toolbars can reach it.
// "panel" is a smaller copy in a side panel, with its own scrolling and a status line.
export function BlockEditor({
  body,
  fallbackText = '',
  placeholder,
  folderId,
  onSave,
  className,
  editable = true,
  ai,
  variant = 'panel',
  docKey,
  register = false,
}: {
  body: string | null;
  fallbackText?: string;
  placeholder: string;
  // Where pasted and dropped files are uploaded (null = Inbox; undefined = no uploads).
  folderId: string | null | undefined;
  onSave: (save: EditorSave) => void;
  className?: string;
  // Viewers of a shared space read notes without changing them.
  editable?: boolean;
  // What the notes are about, for "Ask AI" (when AI is on).
  ai?: AiTarget;
  variant?: 'page' | 'panel';
  // The document, for tab dots and the outline: "item:<id>" or "folder:<id>".
  docKey?: string;
  // A panel editor that stands in for the page's (notes beside a file or link): it registers, so
  // quotes from the page and the outline reach it.
  register?: boolean;
}) {
  const pane = usePane();
  const [zoomId, setZoomIdState] = useState<string | null>(null);
  // Blocks made while zoomed in (Enter at the end of the zoomed block), so they stay in view.
  const [zoomExtra, setZoomExtra] = useState<string[]>([]);
  // Bumped on every change while zoomed in, so the zoom follows the note.
  const [, setZoomTick] = useState(0);
  const setZoomId = (id: string | null) => {
    setZoomIdState(id);
    setZoomExtra([]);
  };
  const [picker, setPicker] = useState<'embed' | 'template' | null>(null);
  const scope = useMemo(() => `bn-scope-${Math.random().toString(36).slice(2, 9)}`, []);
  const theme = useTheme((state) => state.resolved);
  const { editor, stored } = useNoteEditor(body, fallbackText, placeholder, folderId);
  const savedBody = useRef(body);
  const dirty = useRef(false);
  const applying = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const onSaveRef = useRef(onSave);
  const [status, setStatus] = useState<'idle' | 'editing' | 'saved'>('idle');
  // Block properties, saved beside the blocks. The ref is what the next save writes.
  const [attrs, setAttrsState] = useState<BlockAttrs>(() =>
    stored?.type === 'blocks' ? cleanAttrs(stored.attrs) : {}
  );
  const attrsRef = useRef(attrs);
  const setAttrs = (next: BlockAttrs) => {
    attrsRef.current = next;
    setAttrsState(next);
  };
  const [propertiesFor, setPropertiesFor] = useState<string | null>(null);
  useEffect(() => {
    onSaveRef.current = onSave;
  });
  useLegacyConversion(editor, stored, applying);
  const aiOn = useAiOn() && editable && !!ai;
  const [writer, setWriter] = useState<WriterState | null>(null);

  // Remembers where the cursor or selection was, since typing the request moves focus away.
  const openWriter = (withSelection: boolean) => {
    const selected = withSelection ? editor.getSelectedText().trim() : '';
    const { from, to } = editor._tiptapEditor.state.selection;
    const blocks = editor.getSelection()?.blocks;
    const block = blocks?.at(-1) ?? editor.getTextCursorPosition().block;
    setWriter({ selection: selected || null, range: selected ? { from, to } : null, blockId: block?.id ?? null });
  };
  const openWriterRef = useRef(openWriter);
  useEffect(() => {
    openWriterRef.current = openWriter;
  });

  const isPage = variant === 'page';
  const canEditSpace = useCanEdit();

  const openMentions = () => window.setTimeout(() => editor.getExtension(SuggestionMenu)?.openSuggestionMenu('@'), 0);
  // Blocks go below the cursor's block, or replace it when it's empty.
  const insertBelow = (blocks: PartialBlock[]) => {
    const at = editor.getTextCursorPosition().block as Block;
    if (blockIsEmpty(at)) editor.replaceBlocks([at], blocks as never);
    else editor.insertBlocks(blocks as never, at, 'after');
  };
  // "/task": a real task, written in the Add task dialog, then shown here live. Notes and folders'
  // Linked notes can hold tasks; private drafts can't (tasks are shared with the space).
  const [docKind, docId] = (docKey ?? '').split(':');
  const canWriteTasks = editable && canEditSpace && (docKind === 'item' || docKind === 'folder') && !!docId;
  const addTaskHere = () => {
    const at = editor.getTextCursorPosition().block as Block;
    openAddTask({
      source: { kind: docKind as 'item' | 'folder', id: docId },
      onCreated: (taskId) => {
        const block = editor.getBlock(at.id);
        const next = [{ type: 'taskRef', props: { taskId } }] as never;
        if (block && blockIsEmpty(block as Block)) editor.replaceBlocks([block], next);
        else if (block) editor.insertBlocks(next, block, 'after');
        else editor.insertBlocks(next, editor.document.at(-1)!, 'after');
      },
    });
  };
  const noteContext: NoteContextValue = {
    docKey,
    folderId: folderId ?? null,
    editable,
    zoom: (blockId) => setZoomId(blockId),
    properties: (blockId) => setPropertiesFor(blockId),
    attrs: () => attrsRef.current,
  };
  const zoomCss = zoomId ? zoomStyle(editor, zoomId, `.${scope}`, zoomExtra) : null;
  // The zoomed block was deleted: show the whole note again.
  useEffect(() => {
    if (zoomId && !editor.getBlock(zoomId)) setZoomId(null);
  });
  // Zooming in or out fades the editor in again from a few pixels below, so the jump reads as a
  // change of view rather than a flicker. Opacity and transform only; skipped for reduced motion.
  const lastZoom = useRef(zoomId);
  useEffect(() => {
    if (lastZoom.current === zoomId) return;
    lastZoom.current = zoomId;
    if (reducedMotion()) return;
    editor.domElement?.animate(
      [
        { opacity: 0, transform: 'translateY(4px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  }, [zoomId, editor]);
  const zoomLabel = zoomId ? (editor.getBlock(zoomId) ? inlineText(editor.getBlock(zoomId)!.content) : '') : '';
  const onKeyDownCapture = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' && zoomId && !document.querySelector('.bn-suggestion-menu')) setZoomId(null);
  };
  // Template {{title}} and {{folder}}: the note being written in.
  const templateVars = () => {
    const { items, folders } = useStore.getState();
    const [kind, id] = (docKey ?? '').split(':');
    const item = kind === 'item' ? items[id] : undefined;
    const folder = kind === 'folder' ? folders[id] : item?.folderId ? folders[item.folderId] : undefined;
    return { title: item?.title ?? folder?.title ?? '', folder: folder?.title ?? 'Inbox' };
  };
  // Sets (or with null, clears) one block's properties, saved like any other edit.
  const setBlockAttrs = (blockId: string, pairs: Record<string, string> | null) => {
    if (!editable) return;
    const next = { ...attrsRef.current };
    if (pairs && Object.keys(pairs).length) next[blockId] = pairs;
    else delete next[blockId];
    setAttrs(next);
    if (docKey && (isPage || register)) bumpEditor(docKey);
    dirty.current = true;
    setStatus('editing');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => flushRef.current(), SAVE_DELAY_MS);
  };
  const setBlockAttrsRef = useRef(setBlockAttrs);
  useEffect(() => {
    setBlockAttrsRef.current = setBlockAttrs;
  });
  useEffect(() => {
    if (!(isPage || register) || !docKey) return;
    return registerEditor(docKey, {
      editor,
      openWriter: (withSelection) => openWriterRef.current(withSelection),
      attrs: () => attrsRef.current,
      setAttrs: (blockId, pairs) => setBlockAttrsRef.current(blockId, pairs),
    });
  }, [isPage, register, docKey, editor]);
  useEffect(() => {
    if (docKey) setSaveStatus(docKey, status);
  }, [docKey, status]);

  const writerActions: WriterActions = {
    current: () => blocksToMarkdown(editor, editor.document),
    insert: (markdown) => {
      const blocks = editor.tryParseMarkdownToBlocks(markdown);
      const at = (writer?.blockId && editor.getBlock(writer.blockId)) || editor.document.at(-1);
      if (!at) editor.replaceBlocks(editor.document, blocks);
      else if (blockIsEmpty(at as Block)) editor.replaceBlocks([at], blocks);
      else editor.insertBlocks(blocks, at, 'after');
    },
    replaceSelection: (markdown) => {
      editor.focus();
      if (writer?.range) editor._tiptapEditor.commands.setTextSelection(writer.range);
      editor.pasteMarkdown(markdown);
    },
    replaceAll: (markdown) => editor.replaceBlocks(editor.document, editor.tryParseMarkdownToBlocks(markdown)),
  };

  const flush = () => {
    window.clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    const json = noteJson(editor.document, attrsRef.current);
    if (json === savedBody.current) return;
    savedBody.current = json;
    onSaveRef.current({ body: json, text: blocksToText(editor.document) });
    setStatus('saved');
  };
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  });

  // Save anything pending when the editor goes away (closing the panel, moving to the next item).
  useEffect(() => () => flushRef.current(), []);

  // Changed elsewhere (another device or tab).
  useEffect(() => {
    if (body === savedBody.current || dirty.current) return;
    savedBody.current = body;
    const next = parseBody(body);
    if (next?.type !== 'blocks') return;
    setAttrs(cleanAttrs(next.attrs));
    applyStored(editor, next, applying);
  }, [editor, body]);

  // An earlier version was restored (the History panel): it replaces the note here, even over
  // changes not saved yet, which would otherwise undo the restore when they save.
  useEffect(() => {
    if (!docKey) return;
    const onRestored = (event: Event) => {
      const detail = (event as CustomEvent<{ docKey: string; body: string }>).detail;
      if (detail?.docKey !== docKey) return;
      const next = parseBody(detail.body);
      if (next?.type !== 'blocks') return;
      window.clearTimeout(timer.current);
      dirty.current = false;
      savedBody.current = detail.body;
      setAttrs(cleanAttrs(next.attrs));
      applyStored(editor, next, applying);
      setStatus('saved');
    };
    window.addEventListener('linkr:restored', onRestored);
    return () => window.removeEventListener('linkr:restored', onRestored);
  }, [editor, docKey]);

  const view = (
    <BlockNoteView
      editor={editor}
      theme={theme}
      slashMenu={false}
      sideMenu={false}
      formattingToolbar={!aiOn}
      editable={editable}
      className={cn(isPage && 'bn-page', scope)}
      onChange={() => {
        if (docKey && (isPage || register)) bumpEditor(docKey);
        if (applying.current) return;
        dirty.current = true;
        setStatus('editing');
        if (zoomId) {
          setZoomTick((n) => n + 1);
          const cursor = editor.getTextCursorPosition().block.id;
          if (cursor !== zoomId && !zoomExtra.includes(cursor)) setZoomExtra((list) => [...list, cursor]);
        }
        // Writing in a temporary tab keeps it.
        keepActiveTab(pane);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => flushRef.current(), SAVE_DELAY_MS);
      }}
    >
      <SuggestionMenuController
        triggerCharacter="/"
        getItems={async (query) =>
          filterSuggestionItems(
            slashItems(editor, {
              askAi: aiOn ? () => openWriterRef.current(false) : null,
              link: openMentions,
              embed: () => setPicker('embed'),
              template: () => setPicker('template'),
              task: canWriteTasks ? addTaskHere : null,
            }),
            query
          )
        }
      />
      <SuggestionMenuController
        triggerCharacter="@"
        shouldOpen={startsWord}
        getItems={(query) => mentionItems(editor, query, noteContext)}
      />
      <SuggestionMenuController
        triggerCharacter="[["
        shouldOpen={startsWord}
        getItems={(query) => mentionItems(editor, query, noteContext)}
      />
      <SuggestionMenuController
        triggerCharacter="#"
        shouldOpen={startsWord}
        getItems={async (query) => tagItems(editor, query, editable)}
      />
      <SideMenuController sideMenu={(props) => <SideMenu {...props} dragHandleMenu={NoteBlockMenu} />} />
      {aiOn && (
        <FormattingToolbarController
          formattingToolbar={() => (
            <FormattingToolbar>
              <AskAiButton key="ask-ai" onClick={() => openWriterRef.current(true)} />
              {getFormattingToolbarItems()}
            </FormattingToolbar>
          )}
        />
      )}
    </BlockNoteView>
  );
  const aiWriter = writer && ai && (
    <AiWriter
      target={ai}
      selection={writer.selection}
      actions={writerActions}
      onClose={() => setWriter(null)}
      floating={isPage}
    />
  );

  const attrsCss = attrsStyle(`.${scope}`, attrs, editor.document);
  const propertiesBlock = propertiesFor ? editor.getBlock(propertiesFor) : undefined;
  const extras = (
    <>
      {zoomCss && <style>{zoomCss}</style>}
      {attrsCss && <style>{attrsCss}</style>}
      <BlockPropertiesDialog
        blockId={propertiesBlock ? propertiesFor : null}
        label={propertiesBlock ? inlineText(propertiesBlock.content).trim().slice(0, 120) : ''}
        pairs={(propertiesFor && attrs[propertiesFor]) || {}}
        editable={editable}
        onSave={(pairs) => propertiesFor && setBlockAttrs(propertiesFor, pairs)}
        onClose={() => setPropertiesFor(null)}
      />
      <EmbedPicker
        open={picker === 'embed'}
        onClose={() => setPicker(null)}
        onPick={(target) => insertBelow([{ type: 'blockEmbed', props: { target } }] as PartialBlock[])}
      />
      <TemplatePicker
        open={picker === 'template'}
        onClose={() => setPicker(null)}
        onPick={(template: Template) => insertBelow(templateBlocks(template, templateVars()))}
      />
    </>
  );
  const zoomBar = zoomId && (
    <div className="bg-muted/60 animate-in fade-in slide-in-from-top-1 mx-3 mb-2 flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs duration-(--duration-base) ease-(--ease-out-soft) sm:mx-[54px]">
      <span className="text-muted-foreground shrink-0">Zoomed in:</span>
      <span className="min-w-0 flex-1 truncate font-medium">{zoomLabel || 'Block'}</span>
      <button
        type="button"
        onClick={() => setZoomId(null)}
        className="hover:text-foreground text-muted-foreground -my-1 flex shrink-0 items-center gap-1 rounded px-1 py-1 transition-colors duration-(--duration-fast) max-sm:min-h-10"
      >
        <X className="size-3.5" /> Whole note (Esc)
      </button>
    </div>
  );

  if (isPage) {
    return (
      <div className={cn('relative', className)} onBlur={() => flushRef.current()} onKeyDownCapture={onKeyDownCapture}>
        <NoteContext.Provider value={noteContext}>
          {zoomBar}
          {view}
          {extras}
        </NoteContext.Provider>
        {aiWriter && <div className="sticky bottom-4 z-20 mt-6 px-3 sm:px-[54px]">{aiWriter}</div>}
      </div>
    );
  }

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div
        className="min-h-0 flex-1 overflow-y-auto py-3"
        onBlur={() => flushRef.current()}
        onKeyDownCapture={onKeyDownCapture}
      >
        <NoteContext.Provider value={noteContext}>
          {zoomBar}
          {view}
          {extras}
        </NoteContext.Provider>
      </div>
      {aiWriter}
      <div className="text-muted-foreground flex items-center gap-2 border-t px-4 py-1 text-xs" aria-live="polite">
        {aiOn && !writer && (
          <button
            type="button"
            onClick={() => openWriter(false)}
            className="text-primary hover:bg-primary/10 -ml-1.5 flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-medium"
          >
            <Sparkles className="size-3" /> Ask AI
          </button>
        )}
        <span className="truncate">
          {!editable
            ? 'View only'
            : status === 'editing'
              ? 'Editing…'
              : status === 'saved'
                ? 'Saved'
                : "Type '/' for blocks" + (aiOn ? ' and AI' : '')}
        </span>
      </div>
    </div>
  );
}

// Notes shown but not edited (presenter mode).
export function BlockView({
  body,
  fallbackText = '',
  className,
}: {
  body: string | null;
  fallbackText?: string;
  className?: string;
}) {
  const theme = useTheme((state) => state.resolved);
  const { editor, stored } = useNoteEditor(body, fallbackText, '', null);
  const applying = useRef(false);
  useLegacyConversion(editor, stored, applying);
  return (
    <BlockNoteView
      editor={editor}
      theme={theme}
      editable={false}
      sideMenu={false}
      formattingToolbar={false}
      slashMenu={false}
      linkToolbar={false}
      className={className}
    />
  );
}

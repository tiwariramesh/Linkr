import { SideMenuExtension, SuggestionMenu } from '@blocknote/core/extensions';
import { loadMembers, memberName, useMembers } from '@/store/members';
import {
  BlockColorsItem,
  DragHandleMenu,
  RemoveBlockItem,
  useBlockNoteEditor,
  useComponentsContext,
  useExtensionState,
  type DefaultReactSuggestionItem,
} from '@blocknote/react';
import {
  Bookmark,
  ChevronRight,
  FileText,
  Folder as FolderIcon,
  Heading,
  Link,
  NotebookPen,
  Pilcrow,
  Plus,
  SlidersHorizontal,
  Tag as TagIcon,
  ZoomIn,
  AtSign,
} from 'lucide-react';
import { createContext, useContext, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { noteJson } from '@/components/editor/blockAttrs';
import { blocksToText, inlineText, pickBlocks, type Block, type Editor } from '@/components/editor/schema';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { api, ApiError } from '@/lib/api';
import { KIND_ICON } from '@/lib/items';
import { makeTarget, parseTarget, targetPath } from '@/lib/targets';
import { listTemplates, type Template } from '@/lib/templates';
import type { BlockAttrs } from '@/store/editors';
import { createItem, createTag, updateItem, useStore } from '@/store/store';

// The connected-notes menus inside the editor: "@" (or "[[") links a note, folder or block, "#" adds
// a tag, and the block handle's menu zooms, bookmarks, links and moves blocks into notes of their own.

// What the editor is editing, for linking from and to it.
export type NoteContextValue = {
  // "item:<id>" or "folder:<id>"; undefined for private drafts, which aren't linked to.
  docKey?: string;
  // Where new notes made from here go.
  folderId: string | null;
  editable: boolean;
  zoom: (blockId: string) => void;
  // Opens a block's properties (key/value pairs), and all of the note's.
  properties?: (blockId: string) => void;
  attrs?: () => BlockAttrs;
};
export const NoteContext = createContext<NoteContextValue>({ folderId: null, editable: false, zoom: () => {} });

type BlockHit = {
  docKind: 'item' | 'folder';
  docId: string;
  blockId: string;
  type: string;
  level: number | null;
  text: string;
  docTitle: string;
};

const searchBlocks = async (query: string): Promise<BlockHit[]> => {
  const spaceId = useStore.getState().spaceId;
  if (!spaceId || query.trim().length < 2) return [];
  try {
    return (await api.get<{ blocks: BlockHit[] }>(`/spaces/${spaceId}/blocks?q=${encodeURIComponent(query.trim())}`))
      .blocks;
  } catch {
    return [];
  }
};

const insertRef = (editor: Editor, target: string, label: string) =>
  editor.insertInlineContent([{ type: 'ref', props: { target, label } }, ' '] as never);

// "@" and "[[": notes and pages, folders, single blocks, or a new note.
export async function mentionItems(
  editor: Editor,
  query: string,
  context: NoteContextValue
): Promise<DefaultReactSuggestionItem[]> {
  const q = query.trim().toLowerCase();
  const { items, folders } = useStore.getState();
  const docs = Object.values(items)
    .filter(
      (item) => !item.deletedAt && `item:${item.id}` !== context.docKey && (!q || item.title.toLowerCase().includes(q))
    )
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
    .slice(0, 8);
  const folderHits = Object.values(folders)
    .filter((folder) => !folder.deletedAt && (!q || folder.title.toLowerCase().includes(q)))
    .slice(0, 5);
  const blocks = await searchBlocks(query);
  // People in a shared space come first (2.10): mentioning someone tells them.
  const state = useStore.getState();
  const space = state.spaces.find((s) => s.id === state.spaceId);
  if (space?.kind === 'team' && state.spaceId) await loadMembers(state.spaceId);
  const people = (space?.kind === 'team' && state.spaceId ? (useMembers.getState()[state.spaceId] ?? []) : [])
    .filter((member) => member.userId !== state.user?.id)
    .filter((member) => !q || memberName(member).toLowerCase().includes(q) || member.username.toLowerCase().includes(q))
    .slice(0, 5);
  const out: DefaultReactSuggestionItem[] = [
    ...people.map((member) => ({
      title: memberName(member),
      subtext: `@${member.username}, tells them`,
      group: 'People',
      icon: <AtSign size={18} />,
      onItemClick: () =>
        editor.insertInlineContent([
          { type: 'mention', props: { userId: member.userId, label: memberName(member) } },
          ' ',
        ] as never),
    })),
    ...docs.map((item) => {
      const Icon = KIND_ICON[item.kind];
      return {
        title: item.title || 'Untitled',
        subtext: item.folderId ? (folders[item.folderId]?.title ?? '') : 'Inbox',
        group: 'Notes and pages',
        icon: <Icon size={18} />,
        onItemClick: () => insertRef(editor, `item:${item.id}`, item.title),
      };
    }),
    ...folderHits.map((folder) => ({
      title: folder.title,
      subtext: folder.sessionDate ?? 'Folder',
      group: 'Folders',
      icon: <FolderIcon size={18} />,
      onItemClick: () => insertRef(editor, `folder:${folder.id}`, folder.title),
    })),
    ...blocks.slice(0, 8).map((block) => ({
      title: block.text.slice(0, 80) || 'Empty block',
      subtext: `In ${block.docTitle}`,
      group: 'Blocks',
      icon: block.type === 'heading' ? <Heading size={18} /> : <Pilcrow size={18} />,
      onItemClick: () =>
        insertRef(editor, makeTarget(`${block.docKind}:${block.docId}`, block.blockId), block.text.slice(0, 80)),
    })),
  ];
  // A query with spaces in it is more likely a sentence carrying on than a title: no "New note".
  if (q && context.editable && !/\s$/.test(query) && (query.match(/\s/g)?.length ?? 0) < 2) {
    out.push({
      title: `New note “${query.trim()}”`,
      subtext: 'Create it and link to it',
      group: 'New',
      icon: <Plus size={18} />,
      onItemClick: () => {
        void createItem({ kind: 'note', title: query.trim(), folderId: context.folderId }).then((item) => {
          if (item) insertRef(editor, `item:${item.id}`, item.title);
        });
      },
    });
  }
  return out;
}

// "#": the space's tags, or a new one.
export function tagItems(editor: Editor, query: string, editable: boolean): DefaultReactSuggestionItem[] {
  // Tags are single words: a space means the "#" was just text.
  if (/\s/.test(query)) {
    editor.getExtension(SuggestionMenu)?.closeMenu();
    return [];
  }
  const q = query.trim().toLowerCase();
  const tags = Object.values(useStore.getState().tags)
    .filter((tag) => !q || tag.title.toLowerCase().includes(q))
    .sort((a, b) => a.title.localeCompare(b.title))
    .slice(0, 10);
  const insert = (tagId: string, label: string) =>
    editor.insertInlineContent([{ type: 'tag', props: { tagId, label } }, ' '] as never);
  const out: DefaultReactSuggestionItem[] = tags.map((tag) => ({
    title: `#${tag.title}`,
    group: 'Tags',
    icon: <TagIcon size={18} />,
    onItemClick: () => insert(tag.id, tag.title),
  }));
  if (q && editable && !tags.some((tag) => tag.title.toLowerCase() === q)) {
    out.push({
      title: `New tag #${query.trim()}`,
      group: 'Tags',
      icon: <Plus size={18} />,
      onItemClick: () => {
        void createTag(query.trim()).then((tag) => tag && insert(tag.id, tag.title));
      },
    });
  }
  return out;
}

// ---- The block handle's menu ----

function useSideMenuBlock() {
  const editor = useBlockNoteEditor<any, any, any>();
  const block = useExtensionState(SideMenuExtension, { editor, selector: (state) => state?.block });
  return { editor: editor as unknown as Editor, block: block as Block | undefined };
}

function MenuItem({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  const Components = useComponentsContext()!;
  return (
    <Components.Generic.Menu.Item className="bn-menu-item" onClick={onClick}>
      {children}
    </Components.Generic.Menu.Item>
  );
}

const label = (block: Block) => inlineText(block.content).trim().slice(0, 120) || 'Untitled block';

// A heading and everything under it become a note of their own; a link to it takes their place.
async function moveSectionToNote(editor: Editor, block: Block, folderId: string | null, attrs: BlockAttrs) {
  const section = (pickBlocks(editor.document as never, block.id) ?? [block]) as Block[];
  const title = label(block);
  const rest = [...(block.children ?? []), ...section.slice(1)] as Block[];
  const item = await createItem({ kind: 'note', title, folderId });
  if (!item) return;
  if (rest.length) {
    // The blocks take their properties with them.
    await updateItem(item.id, { body: noteJson(rest, attrs), notes: blocksToText(rest) });
  }
  editor.replaceBlocks(
    section.map((b) => b.id),
    [{ type: 'paragraph', content: [{ type: 'ref', props: { target: `item:${item.id}`, label: title } }] }] as never
  );
  toast.success(`Moved to a new note, “${title}”`);
}

function BlockMenu() {
  const { editor, block } = useSideMenuBlock();
  const context = useContext(NoteContext);
  if (!block) return null;
  const target = context.docKey ? makeTarget(context.docKey, block.id) : null;
  const parsed = target ? parseTarget(target) : null;
  const spaceId = useStore.getState().spaceId;
  const isHeading = block.type === 'heading';

  const bookmark = async () => {
    if (!parsed || !spaceId) return;
    try {
      await api.post(`/spaces/${spaceId}/bookmarks`, {
        docKind: parsed.kind,
        docId: parsed.id,
        blockId: block.id,
        label: label(block),
      });
      window.dispatchEvent(new Event('linkr:bookmarks'));
      toast.success('Bookmarked');
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Couldn’t bookmark this block');
    }
  };
  const copyLink = () => {
    const path = target ? targetPath(target) : null;
    if (!path) return;
    void navigator.clipboard?.writeText(window.location.origin + path).then(() => toast.success('Link copied'));
  };

  return (
    <DragHandleMenu>
      <MenuItem onClick={() => context.zoom(block.id)}>
        <span className="flex items-center gap-2">
          <ZoomIn size={16} /> Zoom in
        </span>
      </MenuItem>
      {target && context.editable && (
        <MenuItem onClick={() => void bookmark()}>
          <span className="flex items-center gap-2">
            <Bookmark size={16} /> Bookmark
          </span>
        </MenuItem>
      )}
      {target && (
        <MenuItem onClick={copyLink}>
          <span className="flex items-center gap-2">
            <Link size={16} /> Copy link to block
          </span>
        </MenuItem>
      )}
      {context.properties && (
        <MenuItem onClick={() => context.properties?.(block.id)}>
          <span className="flex items-center gap-2">
            <SlidersHorizontal size={16} /> Properties…
          </span>
        </MenuItem>
      )}
      {isHeading && context.editable && (
        <MenuItem
          onClick={() => editor.updateBlock(block, { props: { isToggleable: !block.props.isToggleable } } as never)}
        >
          <span className="flex items-center gap-2">
            <ChevronRight size={16} /> {block.props.isToggleable ? 'Stop folding' : 'Make foldable'}
          </span>
        </MenuItem>
      )}
      {isHeading && context.editable && context.docKey && (
        <MenuItem onClick={() => void moveSectionToNote(editor, block, context.folderId, context.attrs?.() ?? {})}>
          <span className="flex items-center gap-2">
            <NotebookPen size={16} /> Move into a new note
          </span>
        </MenuItem>
      )}
      <RemoveBlockItem>Delete</RemoveBlockItem>
      <BlockColorsItem>Colours</BlockColorsItem>
    </DragHandleMenu>
  );
}

export const NoteBlockMenu = () => <BlockMenu />;

// ---- Pickers ----

// Choose a note or one of its blocks to show inside this note.
export function EmbedPicker({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (target: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [blocks, setBlocks] = useState<BlockHit[]>([]);
  const items = useStore((state) => state.items);
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(
      () => void searchBlocks(query).then((found) => !cancelled && setBlocks(found)),
      200
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);
  const q = query.trim().toLowerCase();
  const notes = Object.values(items)
    .filter((item) => item.kind === 'note' && !item.deletedAt && (!q || item.title.toLowerCase().includes(q)))
    .slice(0, 6);
  const pick = (target: string) => {
    onPick(target);
    setQuery('');
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="top-1/3 translate-y-0 overflow-hidden p-0 sm:max-w-lg" showCloseButton={false}>
        <DialogTitle className="sr-only">Embed a block</DialogTitle>
        <DialogDescription className="sr-only">Find a block or a note to show inside this note.</DialogDescription>
        <Command shouldFilter={false}>
          <CommandInput placeholder="Find a heading, a paragraph or a note…" value={query} onValueChange={setQuery} />
          <CommandList>
            <CommandEmpty>{q.length < 2 ? 'Type to search your notes.' : 'Nothing matches.'}</CommandEmpty>
            {blocks.length > 0 && (
              <CommandGroup heading="Blocks">
                {blocks.map((block) => (
                  <CommandItem
                    key={`${block.docId}-${block.blockId}`}
                    value={`${block.docId}-${block.blockId}`}
                    onSelect={() => pick(makeTarget(`${block.docKind}:${block.docId}`, block.blockId))}
                  >
                    {block.type === 'heading' ? <Heading /> : <Pilcrow />}
                    <span className="min-w-0 flex-1 truncate">{block.text}</span>
                    <span className="text-muted-foreground shrink-0 text-xs">{block.docTitle}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {notes.length > 0 && (
              <CommandGroup heading="Whole notes">
                {notes.map((item) => (
                  <CommandItem key={item.id} value={`note-${item.id}`} onSelect={() => pick(`item:${item.id}`)}>
                    <FileText />
                    <span className="truncate">{item.title}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

// Choose a template to add at the cursor (or to start a new note with).
export function TemplatePicker({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (template: Template) => void;
}) {
  const templates = open ? listTemplates() : [];
  const mine = templates.filter((t) => t.source === 'mine');
  const builtIn = templates.filter((t) => t.source === 'built-in');
  const row = (template: Template) => (
    <CommandItem
      key={template.id}
      value={`${template.name} ${template.id}`}
      onSelect={() => {
        onPick(template);
        onClose();
      }}
    >
      <NotebookPen />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{template.name}</span>
        <span className="text-muted-foreground truncate text-xs">{template.description}</span>
      </span>
    </CommandItem>
  );
  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="top-1/3 translate-y-0 overflow-hidden p-0 sm:max-w-lg" showCloseButton={false}>
        <DialogTitle className="sr-only">Choose a template</DialogTitle>
        <DialogDescription className="sr-only">
          Built-in templates, and your own from the folder called Templates.
        </DialogDescription>
        <Command>
          <CommandInput placeholder="Find a template…" />
          <CommandList>
            <CommandEmpty>No templates match.</CommandEmpty>
            {mine.length > 0 && <CommandGroup heading="Your templates">{mine.map(row)}</CommandGroup>}
            <CommandGroup heading="Built in">{builtIn.map(row)}</CommandGroup>
          </CommandList>
        </Command>
        <p className="text-muted-foreground border-t px-3 py-2 text-xs">
          Make your own: put notes in a folder called “Templates”, or choose “Save as template” on any note.
        </p>
      </DialogContent>
    </Dialog>
  );
}

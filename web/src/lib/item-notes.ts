import { toast } from 'sonner';
import type { PartialBlock } from '@/components/editor/schema';
import { confirmAction } from '@/components/ConfirmHost';
import type { Item } from '@/lib/types';
import { createItem, updateItem, useStore } from '@/store/store';
import { useEditors } from '@/store/editors';
import { navigateTo } from '@/lib/navigation';
import { itemPath } from '@/lib/items';

// Writing into an item's notes from outside its editor: a quote sent from the page, a link to
// another page, or the notes moved out into a note of their own.

const refTo = (item: Pick<Item, 'id' | 'title'>) => ({
  type: 'ref' as const,
  props: { target: `item:${item.id}`, label: item.title || 'Untitled' },
});

// Into the open editor when there is one (so the cursor and undo work), else into the saved notes.
export async function addToNotes(item: Item, blocks: PartialBlock[]) {
  const entry = useEditors.getState().entries[`item:${item.id}`];
  if (entry) {
    const editor = entry.editor;
    const last = editor.document.at(-1);
    const empty = last && last.type === 'paragraph' && !last.children.length && !(last.content as unknown[]).length;
    if (!last) editor.replaceBlocks(editor.document, blocks);
    else if (empty) editor.replaceBlocks([last], blocks);
    else editor.insertBlocks(blocks, last, 'after');
    return;
  }
  const { appendBlocks } = await import('@/components/editor/BlockEditor');
  const fresh = useStore.getState().items[item.id] ?? item;
  const saved = await appendBlocks(fresh.body, fresh.notes, blocks);
  await updateItem(item.id, { body: saved.body, notes: saved.text });
}

// A passage from the page, marked as coming from it. The mark links to the passage on the live page.
export async function quoteInNotes(item: Item, quote: string) {
  const text = quote.replace(/\s+/g, ' ').trim();
  if (!text) return;
  const words = text.split(' ');
  const fragment =
    words.length > 8
      ? `${encodeURIComponent(words.slice(0, 4).join(' '))},${encodeURIComponent(words.slice(-4).join(' '))}`
      : encodeURIComponent(text);
  const href = item.url ? `${item.url.split('#')[0]}#:~:text=${fragment}` : '';
  await addToNotes(item, [
    {
      type: 'quote',
      content: [
        { type: 'text', text: `${text} `, styles: {} },
        href
          ? { type: 'link', href, content: [{ type: 'text', text: '↗ from the page', styles: { italic: true } }] }
          : { type: 'text', text: '↗ from the page', styles: { italic: true } },
      ],
    } as PartialBlock,
  ]);
  toast.success('Quoted in your notes');
}

export async function linkPageInNotes(item: Item, target: Pick<Item, 'id' | 'title'>) {
  await addToNotes(item, [{ type: 'paragraph', content: [refTo(target)] } as PartialBlock]);
}

// The notes on a link or file become a note of their own beside it, starting with a link back.
export async function moveNotesToNote(item: Item) {
  if (
    !(await confirmAction({
      title: 'Make your notes a separate note?',
      description: `They move to a new note in the same folder, which links back to “${item.title}”.`,
      confirmLabel: 'Make a note',
    }))
  )
    return;
  // What's on screen, unsaved changes included.
  const entry = useEditors.getState().entries[`item:${item.id}`];
  const { parseBody } = await import('@/components/editor/schema');
  const stored = parseBody(useStore.getState().items[item.id]?.body ?? item.body);
  const blocks = (entry?.editor.document ??
    (stored?.type === 'blocks'
      ? stored.blocks
      : item.notes
          .split('\n')
          .filter(Boolean)
          .map((line) => ({ type: 'paragraph', content: line })))) as PartialBlock[];
  const note = await newNoteWith(item, `Notes on ${item.title}`, 'About', blocks);
  if (!note) return;
  await updateItem(item.id, { body: null, notes: '' });
  navigateTo(itemPath(note));
}

// A new note in the item's folder: a line linking back ("From <file>"), then the blocks.
export async function newNoteWith(item: Item, title: string, lead: string, blocks: PartialBlock[]) {
  const note = await createItem({ kind: 'note', title, folderId: item.folderId });
  if (!note) return;
  const { blocksToText } = await import('@/components/editor/schema');
  const { noteJson } = await import('@/components/editor/blockAttrs');
  const all = [
    { type: 'paragraph', content: [{ type: 'text', text: `${lead} `, styles: {} }, refTo(item)] },
    ...blocks,
  ] as PartialBlock[];
  const body = noteJson(all as never, {});
  if (body.length > 2_000_000) {
    toast.error('This is too long for one note');
    return note;
  }
  await updateItem(note.id, { body, notes: blocksToText(all as never).slice(0, 200_000) });
  return note;
}

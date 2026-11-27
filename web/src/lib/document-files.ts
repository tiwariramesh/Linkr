import { confirmAction } from '@/components/ConfirmHost';
import DOMPurify from 'dompurify';
import { toast } from 'sonner';
import type { Block } from '@/components/editor/schema';
import { api, ApiError } from '@/lib/api';
import { fileUrl } from '@/lib/items';
import type { Item } from '@/lib/types';
import { updateItem, useStore } from '@/store/store';

// Uploaded Markdown (.md) and Word (.docx) files: shown as a page in Read mode, turned into the
// item's notes to edit like any note ("Edit as note"), and saved back over the upload once edited.
// The editor and the Word reader (mammoth) are large, so they load only when used.

export type DocumentFormat = 'md' | 'docx';

export function documentFormat(item: Pick<Item, 'file'>): DocumentFormat | null {
  const file = item.file;
  if (!file) return null;
  if (/\.(md|markdown)$/i.test(file.name) || file.mime === 'text/markdown') return 'md';
  if (/\.docx$/i.test(file.name) || file.mime.includes('wordprocessingml')) return 'docx';
  return null;
}

async function fileBytes(item: Item) {
  const response = await fetch(fileUrl(item.file!));
  if (!response.ok) throw new Error('The file couldn’t be read');
  return response.arrayBuffer();
}

// Word images arrive as data: addresses; small ones are kept, big ones would bloat the note.
const MAX_INLINE_IMAGE = 300 * 1024;

async function docxHtml(bytes: ArrayBuffer) {
  const mammoth = await import('mammoth');
  const result = await mammoth.convertToHtml({ arrayBuffer: bytes });
  return DOMPurify.sanitize(result.value);
}

// The file as a sanitised web page, for Read mode.
export async function documentHtml(item: Item): Promise<string> {
  const bytes = await fileBytes(item);
  if (documentFormat(item) === 'docx') return docxHtml(bytes);
  const { headlessEditor } = await import('@/components/editor/schema');
  const editor = headlessEditor();
  const blocks = editor.tryParseMarkdownToBlocks(new TextDecoder().decode(bytes));
  return DOMPurify.sanitize(editor.blocksToHTMLLossy(blocks as never));
}

async function documentBlocks(item: Item): Promise<Block[]> {
  const bytes = await fileBytes(item);
  const { headlessEditor } = await import('@/components/editor/schema');
  const editor = headlessEditor();
  if (documentFormat(item) === 'md') return editor.tryParseMarkdownToBlocks(new TextDecoder().decode(bytes));
  const doc = new DOMParser().parseFromString(await docxHtml(bytes), 'text/html');
  for (const img of doc.querySelectorAll('img')) {
    if ((img.getAttribute('src') ?? '').length > MAX_INLINE_IMAGE) img.remove();
  }
  return editor.tryParseHTMLToBlocks(doc.body.innerHTML);
}

// Asks the item's page to switch to Write mode (pages/ItemPage listens).
export const requestWriteMode = (itemId: string) =>
  window.dispatchEvent(new CustomEvent('linkr:item-mode', { detail: { itemId, mode: 'write' } }));

export async function editAsNote(item: Item) {
  if (
    item.body &&
    !(await confirmAction({
      title: 'Replace your notes with this file?',
      description: 'The notes you have written for this file are replaced by its contents.',
      confirmLabel: 'Replace notes',
    }))
  )
    return;
  try {
    const blocks = await documentBlocks(item);
    const { blocksToText } = await import('@/components/editor/schema');
    const body = JSON.stringify({ type: 'blocks', blocks });
    if (body.length > 2_000_000) throw new Error('This file is too long to edit as a note');
    await updateItem(item.id, { body, notes: blocksToText(blocks).slice(0, 200_000) });
    requestWriteMode(item.id);
    toast.success('Ready to edit. The original file is kept.');
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Couldn’t read this file');
  }
}

// Replaces the uploaded file with the notes, written as Markdown or Word.
export async function saveBack(item: Item, format: DocumentFormat) {
  if (!item.body || !item.file) return;
  const name = item.file.name.replace(/\.[^.]+$/, '') + (format === 'md' ? '.md' : '.docx');
  if (
    !(await confirmAction({
      title: `Replace “${item.file.name}”?`,
      description: `Your edited version is saved as ${name}. The original file can’t be restored.`,
      confirmLabel: 'Replace file',
    }))
  )
    return;
  try {
    const parsed = JSON.parse(item.body) as { blocks?: Block[] };
    const blocks = parsed.blocks ?? [];
    let file: Blob;
    if (format === 'md') {
      const { noteMarkdownOf } = await import('@/lib/note-export');
      file = new Blob([noteMarkdownOf(blocks)], { type: 'text/markdown' });
    } else {
      const { noteDocx } = await import('@/lib/note-docx');
      file = await noteDocx(blocks, item.title);
    }
    const typed = new File([file], name, {
      type:
        format === 'md' ? 'text/markdown' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const saved = await api.upload<Item>(
      `/items/${item.id}/file?name=${encodeURIComponent(name)}`,
      typed,
      () => {},
      'PUT'
    );
    useStore.setState((state) => ({ items: { ...state.items, [saved.id]: saved } }));
    toast.success(`Saved as ${name}`);
  } catch (error) {
    toast.error(error instanceof ApiError || error instanceof Error ? error.message : 'Couldn’t save the file');
  }
}

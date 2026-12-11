import { confirmAction } from '@/components/ConfirmHost';
import DOMPurify from 'dompurify';
import { create } from 'zustand';
import { toast } from 'sonner';
import type { Block, PartialBlock } from '@/components/editor/schema';
import { api, ApiError } from '@/lib/api';
import { docxToHtml, finishBlocks, markdownToHtml, prepareForBlocks, textToHtml } from '@/lib/doc-convert';
import { rememberDocChoice, rememberedDocChoice, type DocChoice, type DocFormat } from '@/lib/features';
import { newNoteWith } from '@/lib/item-notes';
import { fileUrl, itemPath } from '@/lib/items';
import { navigateTo } from '@/lib/navigation';
import type { Item } from '@/lib/types';
import { updateItem, useStore } from '@/store/store';

// Uploaded text files (Markdown .md, plain .txt, Word .docx): shown as a page in Viewing, and, when
// someone starts writing with one, the choice of what that means (asked once, see DocChoice):
// edit the file itself (its text becomes the item's notes, saved back over the file, the old copy
// kept as an earlier version), make a new note from it, or write notes beside it.
// The editor and the Word reader (mammoth) are large, so they load only when used.

export type DocumentFormat = DocFormat;
export type { DocChoice };

export function documentFormat(item: Pick<Item, 'file'>): DocumentFormat | null {
  const file = item.file;
  if (!file) return null;
  if (/\.(md|markdown)$/i.test(file.name) || file.mime === 'text/markdown') return 'md';
  if (/\.docx$/i.test(file.name) || file.mime.includes('wordprocessingml')) return 'docx';
  if (/\.txt$/i.test(file.name) || file.mime === 'text/plain') return 'txt';
  return null;
}

export const FORMAT_LABEL: Record<DocumentFormat, string> = {
  md: 'Markdown file',
  txt: 'Text file',
  docx: 'Word document',
};
// For "Remember for Word files".
export const FORMAT_PLURAL: Record<DocumentFormat, string> = {
  md: 'Markdown files',
  txt: 'text files',
  docx: 'Word files',
};

async function fileBytes(item: Item) {
  const response = await fetch(fileUrl(item.file!));
  if (!response.ok) throw new Error('The file couldn’t be read');
  return response.arrayBuffer();
}

async function rawHtml(item: Item, bytes: ArrayBuffer) {
  const format = documentFormat(item);
  if (format === 'docx') {
    const mammoth = await import('mammoth');
    return docxToHtml(mammoth as unknown as Parameters<typeof docxToHtml>[0], { arrayBuffer: bytes });
  }
  const text = new TextDecoder().decode(bytes);
  return format === 'md' ? markdownToHtml(text) : textToHtml(text);
}

// The file as a sanitised web page, for Viewing.
export async function documentHtml(item: Item): Promise<string> {
  const html = await rawHtml(item, await fileBytes(item));
  return DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
}

// The file as note blocks: through the editor's HTML reader, which keeps tables, lists and breaks.
export async function documentBlocks(item: Item): Promise<Block[]> {
  const html = DOMPurify.sanitize(await rawHtml(item, await fileBytes(item)));
  const { headlessEditor } = await import('@/components/editor/schema');
  const blocks = headlessEditor().tryParseHTMLToBlocks(prepareForBlocks(html, document));
  return finishBlocks(blocks as Block[]);
}

// Asks the item's page to switch between Viewing and Editing (pages/ItemPage listens).
export const requestMode = (itemId: string, mode: 'read' | 'write') =>
  window.dispatchEvent(new CustomEvent('linkr:item-mode', { detail: { itemId, mode } }));
export const requestWriteMode = (itemId: string) => requestMode(itemId, 'write');

export async function editAsNote(item: Item) {
  if (
    item.body &&
    !(await confirmAction({
      title: 'Replace your notes with this file?',
      description: 'The notes you have written for this file are replaced by its contents.',
      confirmLabel: 'Replace notes',
    }))
  )
    return false;
  try {
    const blocks = await documentBlocks(item);
    const { blocksToText } = await import('@/components/editor/schema');
    const body = JSON.stringify({ type: 'blocks', blocks });
    if (body.length > 2_000_000) throw new Error('This file is too long to edit as a note');
    await updateItem(item.id, { body, notes: blocksToText(blocks).slice(0, 200_000) });
    setItemChoice(item.id, 'file');
    requestWriteMode(item.id);
    return true;
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Couldn’t read this file');
    return false;
  }
}

const MIME: Record<DocumentFormat, string> = {
  md: 'text/markdown',
  txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

// Replaces the uploaded file with the edited text, in the file's own format. The old copy is kept
// as an earlier version (Details lists them).
export async function saveBack(item: Item, format: DocumentFormat) {
  if (!item.body || !item.file) return;
  const name = item.file.name.replace(/\.[^.]+$/, '') + `.${format}`;
  if (
    !(await confirmAction({
      title: `Save your changes to “${item.file.name}”?`,
      description:
        'The file is replaced by what you see here. The current version is kept, and can be downloaded from Details.',
      confirmLabel: 'Save to file',
    }))
  )
    return;
  try {
    const parsed = JSON.parse(item.body) as { blocks?: Block[] };
    const blocks = parsed.blocks ?? [];
    let file: Blob;
    if (format === 'md') {
      const { noteMarkdownOf } = await import('@/lib/note-export');
      file = new Blob([noteMarkdownOf(blocks)], { type: MIME.md });
    } else if (format === 'txt') {
      const { blocksToText } = await import('@/components/editor/schema');
      file = new Blob([blocksToText(blocks)], { type: MIME.txt });
    } else {
      const { noteDocx } = await import('@/lib/note-docx');
      file = await noteDocx(blocks, null);
    }
    const typed = new File([file], name, { type: MIME[format] });
    const saved = await api.upload<Item>(
      `/items/${item.id}/file?name=${encodeURIComponent(name)}`,
      typed,
      () => {},
      'PUT'
    );
    useStore.setState((state) => ({ items: { ...state.items, [saved.id]: saved } }));
    toast.success(`Saved to ${name}`);
  } catch (error) {
    toast.error(error instanceof ApiError || error instanceof Error ? error.message : 'Couldn’t save the file');
  }
}

// ---- What writing with the file means ----

// Each file's choice, on this device (the per-kind default is in the account's preferences).
const CHOICES_KEY = 'linkr-doc-choices';
type ItemChoices = Record<string, DocChoice>;
const readChoices = (): ItemChoices => {
  try {
    return JSON.parse(localStorage.getItem(CHOICES_KEY) ?? '{}') as ItemChoices;
  } catch {
    return {};
  }
};
export const useItemChoices = create<ItemChoices>(readChoices);
export function setItemChoice(itemId: string, choice: DocChoice | null) {
  const next = { ...useItemChoices.getState() };
  delete next[itemId];
  if (choice) next[itemId] = choice;
  useItemChoices.setState(next, true);
  try {
    localStorage.setItem(CHOICES_KEY, JSON.stringify(Object.fromEntries(Object.entries(next).slice(-300))));
  } catch {
    // storage blocked
  }
}

// The open "what do you want to do?" dialog (components/item-body/DocChoice.tsx shows it).
type Asking = { item: Item; resolve: (answer: { choice: DocChoice; remember: boolean } | null) => void } | null;
export const useDocAsk = create<{ asking: Asking }>(() => ({ asking: null }));

function ask(item: Item) {
  return new Promise<{ choice: DocChoice; remember: boolean } | null>((resolve) => {
    useDocAsk.getState().asking?.resolve(null);
    useDocAsk.setState({ asking: { item, resolve } });
  });
}

// Someone starts writing with a text file: do what they chose for it, or ask once.
export async function startWriting(item: Item) {
  const format = documentFormat(item);
  if (!format) return requestWriteMode(item.id);
  let choice = useItemChoices.getState()[item.id] ?? rememberedDocChoice(format);
  if (!choice) {
    const answer = await ask(item);
    if (!answer) return;
    choice = answer.choice;
    if (answer.remember) void rememberDocChoice(format, choice);
  }
  if (choice === 'file') {
    if (useItemChoices.getState()[item.id] === 'file' && item.body) return requestWriteMode(item.id);
    await editAsNote(item);
  } else if (choice === 'copy') {
    try {
      const blocks = await documentBlocks(item);
      const note = await newNoteWith(
        item,
        item.title.replace(/\.(md|markdown|txt|docx)$/i, ''),
        'From',
        blocks as PartialBlock[]
      );
      if (note) {
        toast.success('A new note from the file. The file stays as it is.');
        navigateTo(itemPath(note));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Couldn’t read this file');
    }
  } else {
    setItemChoice(item.id, 'beside');
    requestWriteMode(item.id);
  }
}

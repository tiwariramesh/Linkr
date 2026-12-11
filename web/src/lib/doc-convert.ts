// Text files (Word .docx, Markdown .md, plain .txt) as HTML, and that HTML made ready for the note
// editor's HTML reader (BlockNote's tryParseHTMLToBlocks), so "Edit as note" keeps headings,
// paragraphs (empty ones too, which Word uses for spacing), line breaks, styles, nested lists,
// tables with merged cells, images and links.
//
// Nothing here imports the app (no "@/…"): the converters run in tests under Node too, where the
// document comes from linkedom and mammoth, marked and the editor are passed in.

import { Marked } from 'marked';

type Mammoth = {
  convertToHtml: (
    input: { arrayBuffer: ArrayBuffer } | { buffer: Uint8Array },
    options?: { styleMap?: string[]; ignoreEmptyParagraphs?: boolean }
  ) => Promise<{ value: string }>;
};

// Word's own styles that mammoth leaves out by default: underline, a Title and Subtitle, quotes,
// code. Headings 1 to 6, bold, italic, strike, lists and tables are mapped already.
const STYLE_MAP = [
  'u => u',
  "p[style-name='Title'] => h1:fresh",
  "p[style-name='Subtitle'] => h2:fresh",
  "p[style-name='Quote'] => blockquote:fresh",
  "p[style-name='Intense Quote'] => blockquote:fresh",
  "r[style-name='Code'] => code",
  "p[style-name='Code'] => pre:separator('\\n')",
];

export async function docxToHtml(
  mammoth: Mammoth,
  input: { arrayBuffer: ArrayBuffer } | { buffer: Uint8Array }
): Promise<string> {
  // Empty paragraphs are kept: in Word they are the spacing between parts.
  const result = await mammoth.convertToHtml(input, { styleMap: STYLE_MAP, ignoreEmptyParagraphs: false });
  return result.value;
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Plain text: a blank line starts a new paragraph, a single line break stays a line break.
export function textToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n/)
    .map((paragraph) => paragraph.replace(/^\n+|\n+$/g, ''))
    .filter((paragraph) => paragraph.trim())
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('\n');
}

// Stands in for an empty paragraph, which the editor's reader would otherwise drop.
export const EMPTY_PARAGRAPH = '⁣';
// Word images arrive as data: addresses; small ones are kept, big ones would bloat the note.
export const MAX_INLINE_IMAGE = 300 * 1024;

const BLOCK_PARENTS = 'p, h1, h2, h3, h4, h5, h6';

// Reworks the HTML so the editor's reader keeps what it would lose.
export function prepareForBlocks(html: string, doc: Document, maxImage = MAX_INLINE_IMAGE): string {
  const root = doc.createElement('div');
  root.innerHTML = html;
  const all = (selector: string) => Array.from(root.querySelectorAll(selector)) as HTMLElement[];

  // Bookmarks (<a id>) and links inside the document (#…) are plain text in a note.
  for (const anchor of all('a')) {
    const href = anchor.getAttribute('href') ?? '';
    if (!href || href.startsWith('#')) anchor.replaceWith(...Array.from(anchor.childNodes));
  }

  // Images: too-large ones go; the rest stand as their own block, out of the paragraph they were in.
  for (const img of all('img')) {
    const src = img.getAttribute('src') ?? '';
    if (!src || src.length > maxImage) {
      img.remove();
      continue;
    }
    // A table cell holds text only: its image becomes its description.
    if (img.closest('td, th')) {
      img.replaceWith(doc.createTextNode(img.getAttribute('alt') ?? ''));
      continue;
    }
    const parent = img.closest(BLOCK_PARENTS);
    if (parent && parent.parentNode) parent.parentNode.insertBefore(img, parent);
  }

  // A table inside a table: the inner one becomes text in its cell.
  for (const inner of all('td table, th table')) {
    const lines = Array.from(inner.querySelectorAll('tr')).map((row) =>
      Array.from(row.querySelectorAll('td, th'))
        .map((cell) => cell.textContent?.trim() ?? '')
        .join(' | ')
    );
    const p = doc.createElement('p');
    p.textContent = lines.join('\n');
    inner.replaceWith(p);
  }

  // Code ends at its last line, without the newline Markdown leaves after it.
  for (const code of all('pre')) {
    const inner = code.querySelector('code') ?? code;
    inner.textContent = (inner.textContent ?? '').replace(/\n$/, '');
  }

  // Several paragraphs in one cell: kept apart by line breaks.
  for (const cell of all('td, th')) {
    const paragraphs = Array.from(cell.children).filter((child) => child.tagName === 'P');
    if (paragraphs.length < 2) continue;
    paragraphs.slice(0, -1).forEach((p) => p.appendChild(doc.createElement('br')));
  }

  // Empty paragraphs (spacing in Word) are kept as empty lines.
  for (const p of all('p')) {
    if (p.closest('td, th, li')) continue;
    const empty = !p.textContent?.trim() && !p.querySelector('img');
    if (empty) p.innerHTML = EMPTY_PARAGRAPH;
  }
  return root.innerHTML;
}

type AnyBlock = { type: string; content?: unknown; children?: AnyBlock[] };

// After reading: the stand-ins become empty paragraphs again.
export function finishBlocks<T extends AnyBlock>(blocks: T[]): T[] {
  const strip = (content: unknown) =>
    Array.isArray(content)
      ? (content as { type: string; text?: string }[])
          .map((part) =>
            part.type === 'text' && part.text ? { ...part, text: part.text.replaceAll(EMPTY_PARAGRAPH, '') } : part
          )
          .filter((part) => part.type !== 'text' || part.text)
      : content;
  return blocks.map((block) => ({
    ...block,
    content: strip(block.content),
    children: block.children ? finishBlocks(block.children) : block.children,
  }));
}

// Markdown as GitHub writes it: tables, task lists, fenced code, strikethrough, autolinks.
const gfm = new Marked({ gfm: true });
export const markdownToHtml = (markdown: string) => gfm.parse(markdown.replace(/^﻿/, ''), { async: false });

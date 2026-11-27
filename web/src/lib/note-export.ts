import DOMPurify from 'dompurify';
import { headlessEditor, type Block } from '@/components/editor/schema';

// Exporting a note: a standalone web page (.html), the same page printed (Save as PDF in the
// browser's print dialog), and Word (.docx, built in lib/note-docx.ts, loaded only when asked for).

export const safeFileName = (title: string) => title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Note';

export function downloadBlob(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

const STYLES = `
  :root { color-scheme: light; }
  body { font: 16px/1.65 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #1f2328; background: #fff;
    max-width: 46rem; margin: 2.5rem auto; padding: 0 1.25rem; }
  h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.6em 0 0.5em; }
  h1.title { margin-top: 0; font-size: 2rem; }
  p { margin: 0.5em 0; }
  a { color: #c2410c; }
  img, video { max-width: 100%; height: auto; border-radius: 6px; }
  blockquote { margin: 0.8em 0; padding: 0.1em 1em; border-left: 3px solid #d0d7de; color: #59636e; }
  pre { background: #f6f8fa; padding: 0.8em 1em; border-radius: 6px; overflow-x: auto; }
  code { font: 0.9em ui-monospace, SFMono-Regular, Consolas, monospace; background: #f6f8fa; padding: 0.1em 0.3em; border-radius: 4px; }
  pre code { background: none; padding: 0; }
  table { border-collapse: collapse; margin: 0.8em 0; }
  th, td { border: 1px solid #d0d7de; padding: 0.35em 0.7em; text-align: left; vertical-align: top; }
  ul, ol { padding-left: 1.6em; }
  li > p { margin: 0.15em 0; }
  hr { border: 0; border-top: 1px solid #d0d7de; margin: 1.5em 0; }
  @media print {
    body { margin: 0; max-width: none; font-size: 11pt; }
    a { color: inherit; }
    pre, blockquote, img, table { break-inside: avoid; }
    h1, h2, h3 { break-after: avoid; }
  }
`;

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

async function inline(url: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    if (blob.size > 15 * 1024 * 1024) return null;
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

// The note's HTML body: links to other notes are full app addresses; images are written into the
// file itself (so it works offline) or, for printing, left pointing at the app.
export async function noteBodyHtml(blocks: Block[], inlineImages: boolean): Promise<string> {
  const html = DOMPurify.sanitize(headlessEditor().blocksToHTMLLossy(blocks as never));
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild!;
  for (const link of root.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    link.href = new URL(link.getAttribute('href')!, window.location.origin).href;
  }
  for (const media of root.querySelectorAll<HTMLImageElement | HTMLVideoElement>('img[src], video[src]')) {
    const absolute = new URL(media.getAttribute('src')!, window.location.origin).href;
    const data = inlineImages && media.tagName === 'IMG' ? await inline(absolute) : null;
    media.setAttribute('src', data ?? absolute);
  }
  return root.innerHTML;
}

export async function noteHtmlPage(blocks: Block[], title: string, inlineImages = true) {
  const body = await noteBodyHtml(blocks, inlineImages);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Linkr">
<title>${escapeHtml(title)}</title>
<style>${STYLES}</style>
</head>
<body>
<h1 class="title">${escapeHtml(title)}</h1>
${body}
</body>
</html>
`;
}

export async function downloadHtml(blocks: Block[], title: string) {
  const page = await noteHtmlPage(blocks, title);
  downloadBlob(new Blob([page], { type: 'text/html;charset=utf-8' }), `${safeFileName(title)}.html`);
}

// Printing: the page goes into a hidden frame and the browser's print dialog opens on it, where
// "Save as PDF" makes the PDF.
export async function printNote(blocks: Block[], title: string) {
  document.querySelector('iframe[data-print-note]')?.remove();
  const page = await noteHtmlPage(blocks, title, false);
  const frame = document.createElement('iframe');
  frame.dataset.printNote = '';
  frame.title = `Print ${title}`;
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  frame.srcdoc = page;
  document.body.append(frame);
  await new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
  const win = frame.contentWindow;
  if (!win) return;
  // Images first, so they are on the page.
  await Promise.all([...win.document.images].map((img) => img.decode().catch(() => undefined)));
  win.addEventListener('afterprint', () => setTimeout(() => frame.remove(), 500), { once: true });
  win.focus();
  win.print();
}

export async function downloadDocx(blocks: Block[], title: string) {
  const { noteDocx } = await import('@/lib/note-docx');
  downloadBlob(await noteDocx(blocks, title), `${safeFileName(title)}.docx`);
}

export function noteMarkdownOf(blocks: Block[]) {
  return headlessEditor().blocksToMarkdownLossy(blocks as never);
}

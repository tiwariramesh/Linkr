import { parentPort, workerData } from 'node:worker_threads';

// Reads the text of one PDF with pdf.js, page by page, in a worker thread so a long document never
// holds up the server. Sends { page, text } for each page, then { done, pages } or { error }.

type Input = { data: Uint8Array; maxPages: number };
type TextBit = { str?: string; hasEOL?: boolean };

const { data, maxPages } = workerData as Input;
const port = parentPort!;

try {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({
    data,
    // Text only: no fonts, no network.
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: false,
    verbosity: 0,
  });
  const doc = await task.promise;
  const pages = Math.min(doc.numPages, maxPages);
  for (let number = 1; number <= pages; number++) {
    let text = '';
    try {
      const page = await doc.getPage(number);
      const content = await page.getTextContent();
      for (const bit of content.items as TextBit[]) {
        text += (bit.str ?? '') + (bit.hasEOL ? '\n' : '');
      }
      page.cleanup();
    } catch {
      // One broken page doesn't spoil the rest.
    }
    port.postMessage({ page: number, text });
  }
  port.postMessage({ done: true, pages: doc.numPages });
  await task.destroy();
} catch (error) {
  port.postMessage({ error: (error as { name?: string })?.name ?? 'Error' });
}

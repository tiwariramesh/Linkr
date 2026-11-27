import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { and, eq, isNull } from 'drizzle-orm';
import { config } from '../config.ts';
import { db, nowIso } from '../db/client.ts';
import { files, itemTexts, items } from '../db/schema.ts';
import { HttpError } from '../http.ts';
import { filePath } from './files.ts';
import { readLimited, safeFetch } from './safe-fetch.ts';

// The text inside PDFs (uploaded, or saved as a link to a .pdf), read once with pdf.js in a worker
// thread and kept in item_texts, for Ask AI and search. Scanned, locked or broken PDFs are saved as
// "none" with a reason instead of failing, so they aren't read again and again.

type ItemRow = typeof items.$inferSelect;

export type PdfText = {
  status: 'ready' | 'none' | 'failed';
  // 'scanned' (no text layer), 'locked' (password), 'unreadable', 'download' (link couldn't be fetched)
  reason: string | null;
  text: string;
  // Where each page starts in `text`.
  pages: number[];
  pageCount: number;
  // Stopped early: very long, or too slow to read in full.
  truncated: boolean;
};

const LIMITS = { maxPages: 2000, maxChars: 3_000_000, timeoutMs: 90_000 };
const MAX_LINKED_PDF_BYTES = 60 * 1024 * 1024;
// Fewer letters than this across the document means its pages are pictures of text.
const MIN_TEXT_CHARS = 40;
const RETRY_FAILED_MS = 10 * 60 * 1000;

const tidy = (page: string) =>
  page
    .replace(/[ \t \f\r]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

// Reads a PDF's text. Never throws: what went wrong is in `status` and `reason`.
export function readPdfText(bytes: Uint8Array, limits: Partial<typeof LIMITS> = {}): Promise<PdfText> {
  const { maxPages, maxChars, timeoutMs } = { ...LIMITS, ...limits };
  return new Promise((resolve) => {
    const texts: string[] = [];
    let chars = 0;
    let pageCount = 0;
    let settled = false;
    const worker = new Worker(new URL('./pdf-worker.ts', import.meta.url), {
      workerData: { data: bytes, maxPages },
      resourceLimits: { maxOldGenerationSizeMb: 1024 },
    });
    const finish = (truncated: boolean, failure?: { status: 'none' | 'failed'; reason: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      const pages: number[] = [];
      let text = '';
      for (const page of texts) {
        if (text) text += '\n\n';
        pages.push(text.length);
        text += tidy(page);
      }
      const letters = text.replace(/\s+/g, '').length;
      if (failure && letters === 0) {
        resolve({ ...failure, text: '', pages: [], pageCount, truncated: false });
      } else if (letters < MIN_TEXT_CHARS) {
        resolve({ status: 'none', reason: 'scanned', text: '', pages: [], pageCount, truncated: false });
      } else {
        resolve({
          status: 'ready',
          reason: null,
          text,
          pages,
          pageCount: Math.max(pageCount, pages.length),
          truncated: truncated || !!failure,
        });
      }
    };
    const timer = setTimeout(() => finish(true, { status: 'none', reason: 'unreadable' }), timeoutMs);
    worker.on(
      'message',
      (message: { page?: number; text?: string; done?: boolean; pages?: number; error?: string }) => {
        if (message.text !== undefined) {
          texts.push(message.text);
          chars += message.text.length;
          if (chars > maxChars) finish(true);
        } else if (message.done) {
          pageCount = message.pages ?? texts.length;
          finish(pageCount > texts.length);
        } else if (message.error) {
          finish(false, { status: 'none', reason: message.error === 'PasswordException' ? 'locked' : 'unreadable' });
        }
      }
    );
    // Out of memory, or a crash inside pdf.js.
    worker.on('error', () => finish(true, { status: 'none', reason: 'unreadable' }));
    worker.on('exit', () => finish(true, { status: 'none', reason: 'unreadable' }));
  });
}

// ---- Which PDF an item stands for ----

const isPdfFile = (file: { mime: string; name: string } | undefined) =>
  !!file && (file.mime === 'application/pdf' || /\.pdf$/i.test(file.name));

// A link's PDF, downloaded once and kept with the item's files (so it goes when the item does).
const linkedPdfPath = (item: ItemRow) =>
  path.join(
    config.fileDir,
    item.id,
    `linked-${crypto.createHash('sha1').update(item.url).digest('hex').slice(0, 16)}.pdf`
  );

const downloads = new Map<string, Promise<string>>();

// The local copy of a linked PDF, downloading it first if needed. Throws HttpError if it can't.
export function linkedPdf(item: ItemRow): Promise<string> {
  const target = linkedPdfPath(item);
  if (fs.existsSync(target)) return Promise.resolve(target);
  let pending = downloads.get(target);
  if (!pending) {
    pending = (async () => {
      const response = await safeFetch(item.url, 'application/pdf,*/*;q=0.5');
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new HttpError(502, `The PDF’s site responded with HTTP ${response.status}`);
      }
      const bytes = await readLimited(response, MAX_LINKED_PDF_BYTES);
      if (bytes.subarray(0, 1024).indexOf('%PDF') < 0) throw new HttpError(422, 'That link doesn’t lead to a PDF');
      // Old downloads for an earlier address of this item go.
      const dir = path.dirname(target);
      fs.mkdirSync(dir, { recursive: true });
      for (const name of fs.readdirSync(dir))
        if (name.startsWith('linked-')) fs.rmSync(path.join(dir, name), { force: true });
      fs.writeFileSync(`${target}.part`, bytes);
      fs.renameSync(`${target}.part`, target);
      return target;
    })().finally(() => downloads.delete(target));
    downloads.set(target, pending);
  }
  return pending;
}

// Where an item's PDF comes from: `ref` identifies that exact document, `load` reads its bytes.
export function pdfSource(item: ItemRow): { ref: string; load: () => Promise<Uint8Array> } | null {
  if (item.fileId) {
    const file = db.select().from(files).where(eq(files.id, item.fileId)).get();
    if (!isPdfFile(file)) return null;
    return { ref: file!.id, load: async () => new Uint8Array(fs.readFileSync(filePath(item.id, file!.id))) };
  }
  if (item.kind === 'pdf' && item.url) {
    return { ref: item.url, load: async () => new Uint8Array(fs.readFileSync(await linkedPdf(item))) };
  }
  return null;
}

// ---- Saved text ----

export type SavedPdfText = typeof itemTexts.$inferSelect;

// The text saved for the item's current PDF, if any.
export function savedPdfText(item: ItemRow): SavedPdfText | null {
  const source = pdfSource(item);
  if (!source) return null;
  const row = db.select().from(itemTexts).where(eq(itemTexts.itemId, item.id)).get();
  return row && row.source === 'pdf' && row.ref === source.ref ? row : null;
}

const inFlight = new Map<string, Promise<SavedPdfText | null>>();

async function extract(itemId: string): Promise<SavedPdfText | null> {
  const item = db.select().from(items).where(eq(items.id, itemId)).get();
  const source = item && pdfSource(item);
  if (!item || !source) return null;
  let result: PdfText;
  try {
    result = await readPdfText(await source.load());
  } catch {
    // The file is missing, or a linked PDF couldn't be downloaded.
    result = { status: 'failed', reason: 'download', text: '', pages: [], pageCount: 0, truncated: false };
  }
  // Removed, or its PDF replaced, while it was being read.
  const current = db.select().from(items).where(eq(items.id, itemId)).get();
  if (!current || pdfSource(current)?.ref !== source.ref) return null;
  const row = {
    source: 'pdf' as const,
    ref: source.ref,
    status: result.status,
    reason: result.reason,
    text: result.text,
    data: { pages: result.pages, pageCount: result.pageCount, truncated: result.truncated },
    updatedAt: nowIso(),
  };
  db.insert(itemTexts)
    .values({ itemId, ...row })
    .onConflictDoUpdate({ target: itemTexts.itemId, set: row })
    .run();
  return { itemId, ...row };
}

// The item's PDF text, reading it now if it hasn't been read (once, however many ask at a time).
// Null if the item isn't a PDF.
export function ensurePdfText(item: ItemRow): Promise<SavedPdfText | null> {
  const saved = savedPdfText(item);
  const retry = saved?.status === 'failed' && Date.now() - Date.parse(saved.updatedAt) > RETRY_FAILED_MS;
  if (saved && !retry) return Promise.resolve(saved);
  if (!pdfSource(item)) return Promise.resolve(null);
  let pending = inFlight.get(item.id);
  if (!pending) {
    pending = extract(item.id)
      .catch(() => null)
      .finally(() => inFlight.delete(item.id));
    inFlight.set(item.id, pending);
  }
  return pending;
}

// ---- Background reading: one PDF at a time, after upload and for PDFs saved before this existed ----

const queue: string[] = [];
let running = false;

export function queuePdfText(itemId: string) {
  if (!queue.includes(itemId)) queue.push(itemId);
  void pump();
}

async function pump() {
  if (running) return;
  running = true;
  while (queue.length) {
    const item = db.select().from(items).where(eq(items.id, queue.shift()!)).get();
    if (item) await ensurePdfText(item);
  }
  running = false;
}

// Uploaded PDFs with no text saved yet (linked PDFs are read when first opened or asked about).
export function resumePdfTexts() {
  const rows = db
    .select({ id: items.id })
    .from(items)
    .innerJoin(files, eq(files.id, items.fileId))
    .leftJoin(itemTexts, eq(itemTexts.itemId, items.id))
    .where(and(eq(files.mime, 'application/pdf'), isNull(items.deletedAt), isNull(itemTexts.itemId)))
    .all();
  for (const row of rows) queuePdfText(row.id);
}

// Text for the model: each page marked, and if it's too long, the start plus the pages that best
// match the question (all in page order), so a long document still answers questions about its end.
export function fitPages(text: string, pages: number[], max: number, question = ''): string {
  const chunks = pages.map((start, index) => ({
    label: `[Page ${index + 1}]`,
    text: text.slice(start, pages[index + 1] ?? text.length).trim(),
  }));
  return fitChunks(chunks, max, question);
}

// Shared with transcripts: labelled chunks, kept whole, the opening ones first, then the best matches.
export function fitChunks(chunks: { label: string; text: string }[], max: number, question = ''): string {
  const all = chunks.map((chunk) => `${chunk.label}\n${chunk.text}`);
  if (all.join('\n\n').length <= max) return all.join('\n\n');
  const words = [...new Set((question.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).slice(0, 30))];
  const keep = new Set<number>();
  let used = 0;
  const take = (index: number) => {
    const size = all[index].length + 2;
    if (keep.has(index) || used + size > max) return false;
    keep.add(index);
    used += size;
    return true;
  };
  // The opening (title, abstract, contents): about a quarter of the room.
  for (let i = 0; i < all.length && used < max / 4; i++) if (!take(i)) break;
  const scored = chunks
    .map((chunk, index) => {
      const lower = chunk.text.toLowerCase();
      return { index, score: words.reduce((sum, word) => sum + lower.split(word).length - 1, 0) };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
  for (const { index } of scored) take(index);
  // Room left: carry on from the start.
  for (let i = 0; i < all.length; i++) take(i);
  const out: string[] = [];
  let skipped = 0;
  all.forEach((chunk, index) => {
    if (keep.has(index)) {
      if (skipped) out.push(`[…${skipped} left out for length]`);
      skipped = 0;
      out.push(chunk);
    } else skipped++;
  });
  if (skipped) out.push(`[…${skipped} left out for length]`);
  return out.join('\n\n');
}

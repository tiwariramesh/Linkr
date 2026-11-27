import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { db } from '../db/client.ts';
import { files } from '../db/schema.ts';
import { HttpError, rateLimiter, type AppEnv } from '../http.ts';
import { loadItem } from '../lib/access.ts';
import { ensurePdfText, linkedPdf, queuePdfText, savedPdfText } from '../lib/pdf-text.ts';
import { getTranscript, youtubeId } from '../lib/transcripts.ts';
import { fileResponse } from './files.ts';

// Reading inside items: a PDF for the in-app viewer, the text read from it, and video transcripts.

const limitTranscripts = rateLimiter(30, 60_000);

export const itemTextRoutes = new Hono<AppEnv>()
  // The PDF itself: the uploaded file, or a linked PDF fetched once and kept (sites rarely allow
  // other sites to read their PDFs, so the viewer can't load them directly).
  .get('/items/:id/pdf', async (c) => {
    const item = loadItem(c.var.user.id, c.req.param('id'), 'viewer');
    if (item.fileId) {
      const file = db.select().from(files).where(eq(files.id, item.fileId)).get();
      if (!file || file.mime !== 'application/pdf') throw new HttpError(404, 'This item isn’t a PDF');
      return fileResponse(c, file);
    }
    if (item.kind !== 'pdf' || !item.url) throw new HttpError(404, 'This item isn’t a PDF');
    const local = await linkedPdf(item);
    queuePdfText(item.id);
    return fileResponse(c, {
      id: local.split(/[\\/]/).pop()!,
      itemId: item.id,
      spaceId: item.spaceId,
      name: `${item.title || 'document'}.pdf`,
      mime: 'application/pdf',
      size: 0,
      createdBy: null,
      createdAt: item.createdAt,
    });
  })
  // Whether the PDF's text has been read (?wait to read it now), without the text itself.
  .get('/items/:id/text', async (c) => {
    const item = loadItem(c.var.user.id, c.req.param('id'), 'viewer');
    const row = c.req.query('wait') !== undefined ? await ensurePdfText(item) : savedPdfText(item);
    if (!row) return c.json({ status: 'pending', reason: null, pages: 0, words: 0, truncated: false });
    const data = (row.data ?? {}) as { pageCount?: number; truncated?: boolean };
    return c.json({
      status: row.status,
      reason: row.reason,
      pages: data.pageCount ?? 0,
      words: row.text ? row.text.split(/\s+/).length : 0,
      truncated: !!data.truncated,
    });
  })
  // A YouTube video's transcript, fetched from YouTube the first time and kept. ?refresh tries again.
  .get('/items/:id/transcript', async (c) => {
    const item = loadItem(c.var.user.id, c.req.param('id'), 'viewer');
    if (!youtubeId(item.url)) throw new HttpError(422, 'Transcripts are only available for YouTube videos');
    const refresh = c.req.query('refresh') !== undefined;
    if (refresh) limitTranscripts(c);
    const transcript = await getTranscript(item, { refresh });
    return c.json(transcript);
  });

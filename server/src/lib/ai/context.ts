import fs from 'node:fs';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { db } from '../../db/client.ts';
import { files, folders, highlights, itemContent, items } from '../../db/schema.ts';
import { filePath } from '../files.ts';
import { fetchReaderCopy } from '../link-queue.ts';
import { isVideoUrl } from '../metadata.ts';
import { ensurePdfText, fitChunks, fitPages, pdfSource } from '../pdf-text.ts';
import { getTranscript, timestamp, youtubeId } from '../transcripts.ts';

// What the model is given to read: an item (its page text, description, notes and highlights) or a
// folder (its session notes and what's saved in it). Wrapped in <source> so the prompts can tell the
// model that it is material to work from, never instructions.

type ItemRow = typeof items.$inferSelect;
type FolderRow = typeof folders.$inferSelect;

// About 15,000 tokens of page text: enough for a long article, small enough for any model.
const MAX_SOURCE_CHARS = 60_000;
const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}\n[…cut for length]` : text);
// Keeps a page from closing the wrapper early.
const safe = (text: string) => text.replace(/<\/?source/gi, '‹source');
const attr = (value: string) => value.replace(/["\n]/g, ' ').trim();

// A transcript in five-minute chunks, each labelled with its start time, so long talks can be fitted.
function transcriptChunks(segments: { start: number; text: string }[]) {
  const chunks: { label: string; text: string }[] = [];
  for (const segment of segments) {
    const last = chunks.at(-1);
    if (last && segment.start < chunks.length * 300) last.text += ` ${segment.text}`;
    else chunks.push({ label: `[${timestamp(segment.start)}]`, text: segment.text });
  }
  return chunks;
}

// The readable text behind an item, fetching a link's reader copy first if it hasn't got one.
// PDFs give their text and YouTube videos their transcript, read once and kept. Long ones are cut
// down to the parts that best match `question`. `fitted` text is already within the limit.
async function itemText(item: ItemRow, question = ''): Promise<{ text: string; missing?: string; fitted?: boolean }> {
  if (item.kind === 'note') return { text: item.notes };
  if (pdfSource(item)) {
    const read = await ensurePdfText(item);
    if (read?.status === 'ready') {
      const pages = ((read.data ?? {}) as { pages?: number[] }).pages ?? [0];
      return { text: fitPages(read.text, pages, MAX_SOURCE_CHARS, question), fitted: true };
    }
    return {
      text: '',
      missing:
        read?.reason === 'locked'
          ? 'This PDF is locked with a password, so its text can’t be read; only its title and notes are available.'
          : read?.reason === 'scanned'
            ? 'This PDF is scanned pages without a text layer, so its text can’t be read; only its title and notes are available.'
            : 'The text of this PDF couldn’t be read; only its title and notes are available.',
    };
  }
  if (youtubeId(item.url)) {
    const transcript = await getTranscript(item).catch(() => null);
    if (transcript?.status === 'ready' && transcript.segments.length) {
      const language = transcript.languageName
        ? ` (${transcript.languageName}${transcript.auto ? ', auto-generated' : ''})`
        : '';
      return {
        text: `Transcript${language}, with start times:
${fitChunks(transcriptChunks(transcript.segments), MAX_SOURCE_CHARS, question)}`,
        fitted: true,
      };
    }
  }
  const read = () => db.select().from(itemContent).where(eq(itemContent.itemId, item.id)).get();
  let content = read();
  if (!content && item.kind === 'link' && item.url && !isVideoUrl(item.url)) {
    await fetchReaderCopy(item.id).catch(() => {});
    content = read();
  }
  if (content?.text) return { text: content.text };
  if (item.fileId) {
    const file = db.select().from(files).where(eq(files.id, item.fileId)).get();
    if (file && /^text\/|json|xml|csv|markdown/.test(file.mime) && file.size <= MAX_TEXT_FILE_BYTES) {
      try {
        return { text: fs.readFileSync(filePath(item.id, file.id), 'utf8') };
      } catch {
        // missing on disk
      }
    }
    return { text: '', missing: 'Linkr can’t read inside this file yet; only its name and notes are available.' };
  }
  if (item.kind === 'video' || isVideoUrl(item.url)) {
    return { text: '', missing: 'This is a video. Its transcript isn’t available, only its title and description.' };
  }
  return { text: '', missing: 'The page’s text couldn’t be read (it may need a sign-in or be mostly images).' };
}

export async function itemSource(item: ItemRow, question = ''): Promise<string> {
  const { text, missing, fitted } = await itemText(item, question);
  const marks = db
    .select({ quote: highlights.quote, comment: highlights.comment })
    .from(highlights)
    .where(eq(highlights.itemId, item.id))
    .orderBy(asc(highlights.start))
    .all();
  const parts = [
    item.description && `Description: ${item.description}`,
    item.kind !== 'note' && item.notes.trim() && `The user’s notes so far:\n${clip(item.notes, 8000)}`,
    marks.length > 0 &&
      `Passages the user highlighted:\n${marks
        .slice(0, 60)
        .map((mark) => `- “${mark.quote}”${mark.comment ? ` (their comment: ${mark.comment})` : ''}`)
        .join('\n')}`,
    missing,
    text && `${item.kind === 'note' ? 'Note' : 'Content'}:\n${fitted ? text : clip(text, MAX_SOURCE_CHARS)}`,
  ].filter(Boolean);
  const attrs = [
    `type="${item.kind}"`,
    `title="${attr(item.title)}"`,
    item.url && `url="${attr(item.url)}"`,
    item.siteName && `site="${attr(item.siteName)}"`,
  ]
    .filter(Boolean)
    .join(' ');
  return `<source ${attrs}>\n${safe(parts.join('\n\n'))}\n</source>`;
}

// A folder (often a session): what it's about, its notes, and a line for each thing saved in it.
export function folderSource(folder: FolderRow): string {
  const saved = db
    .select()
    .from(items)
    .where(and(eq(items.folderId, folder.id), isNull(items.deletedAt)))
    .orderBy(asc(items.position))
    .limit(80)
    .all();
  const lines = saved.map((item) => {
    const detail = [item.description, item.notes].filter((part) => part.trim()).join(' · ');
    return `- ${item.title}${item.url ? ` (${item.url})` : ''}${detail ? `: ${clip(detail.replace(/\s+/g, ' '), 300)}` : ''}`;
  });
  const parts = [
    folder.description && `About: ${folder.description}`,
    folder.sessionDate && `Session date: ${folder.sessionDate}${folder.term ? ` (${folder.term})` : ''}`,
    lines.length ? `Saved in it:\n${lines.join('\n')}` : 'Nothing is saved in it yet.',
    folder.notes.trim() && `Session notes so far:\n${clip(folder.notes, 20_000)}`,
  ].filter(Boolean);
  return `<source type="folder" title="${attr(folder.title)}">\n${safe(parts.join('\n\n'))}\n</source>`;
}

// Short context for finding resources: the folder's title, description and what it already has.
export function folderBrief(folder: FolderRow) {
  const titles = db
    .select({ title: items.title, url: items.url })
    .from(items)
    .where(and(eq(items.folderId, folder.id), isNull(items.deletedAt)))
    .limit(40)
    .all();
  return {
    title: folder.title,
    description: folder.description,
    saved: titles.map((row) => row.title),
    urls: titles.map((row) => row.url).filter(Boolean),
  };
}

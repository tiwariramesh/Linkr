// PDF text and YouTube transcripts: the parsers on saved fixtures, and caching and AI context on a
// throwaway database. Nothing here goes to the network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { makePdf } from './fixtures/make-pdf.ts';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'linkr-reading-'));
process.env.DATA_DIR = dataDir;
const fixture = (name: string) => fs.readFileSync(path.join(import.meta.dirname, 'fixtures', name), 'utf8');

const { db, migrateDatabase, nowIso } = await import('../src/db/client.ts');
const schema = await import('../src/db/schema.ts');
const transcripts = await import('../src/lib/transcripts.ts');
const pdf = await import('../src/lib/pdf-text.ts');
const { itemSource } = await import('../src/lib/ai/context.ts');
const { filePath } = await import('../src/lib/files.ts');
migrateDatabase();

after(() => {
  db.$client.close();
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const now = nowIso();
db.insert(schema.spaces).values({ id: 'space1', name: 'Test', createdAt: now, updatedAt: now }).run();
function addItem(id: string, values: Partial<typeof schema.items.$inferInsert>) {
  db.insert(schema.items)
    .values({ id, spaceId: 'space1', title: id, position: 'a0', createdAt: now, updatedAt: now, ...values })
    .run();
  return db
    .select()
    .from(schema.items)
    .all()
    .find((row) => row.id === id)!;
}

describe('YouTube transcripts', () => {
  test('reads caption tracks from a saved watch page and picks the best one', () => {
    const html = fixture('youtube-watch.html');
    assert.equal(transcripts.innertubeKeyFrom(html), 'AIzaFixtureKey_123');
    const player = transcripts.playerResponseFrom(html);
    assert.equal(player?.videoDetails.title, 'Spaced repetition explained "well" {really}');
    const found = transcripts.captionTracks(player);
    assert.deepEqual(
      found.tracks.map((t) => [t.languageCode, t.auto]),
      [
        ['de', false],
        ['en', true],
        ['en-GB', false],
      ]
    );
    assert.equal(found.defaultLanguage, 'en-GB');
    // The speech is English (its automatic captions say so): a person's English captions win.
    assert.equal(transcripts.chooseTrack(found.tracks, found.defaultLanguage)?.languageCode, 'en-GB');
    assert.equal(transcripts.chooseTrack(found.tracks.slice(0, 2))?.languageCode, 'en');
    assert.equal(transcripts.chooseTrack([found.tracks[0]])?.languageCode, 'de');
    assert.equal(transcripts.captionTracks(transcripts.playerResponseFrom('<html>nothing</html>')).tracks.length, 0);
  });

  test('parses timed text in XML and JSON formats', () => {
    assert.deepEqual(transcripts.parseTimedText(fixture('youtube-timedtext.xml')), [
      { start: 0.32, dur: 2.5, text: 'Welcome back & thanks for watching' },
      { start: 2.82, dur: 3.1, text: 'today: why spacing beats cramming' },
      { start: 65.5, dur: 2, text: "it's about forgetting curves" },
    ]);
    const json3 = JSON.stringify({
      events: [
        { tStartMs: 1500, dDurationMs: 2000, segs: [{ utf8: 'Hello ' }, { utf8: 'there' }] },
        { tStartMs: 4000 },
      ],
    });
    assert.deepEqual(transcripts.parseTimedText(json3), [{ start: 1.5, dur: 2, text: 'Hello there' }]);
    assert.deepEqual(
      transcripts.parseTimedText('<timedtext><body><p t="2000" d="500">srv3 <s>line</s></p></body></timedtext>'),
      [{ start: 2, dur: 0.5, text: 'srv3 line' }]
    );
    assert.deepEqual(transcripts.parseTimedText(''), []);
    assert.equal(transcripts.timestamp(3909), '1:05:09');
    assert.equal(transcripts.youtubeId('https://youtu.be/dQw4w9WgXcQ?t=4'), 'dQw4w9WgXcQ');
  });

  test('fetches once, caches, copes with no captions and failures, and feeds Ask AI', async () => {
    const item = addItem('video1', { kind: 'video', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    const calls: string[] = [];
    const http: import('../src/lib/transcripts.ts').Http = async (url) => {
      calls.push(url);
      if (url.includes('/watch')) return { status: 200, text: fixture('youtube-watch.html') };
      if (url.includes('/youtubei/')) return { status: 403, text: '' };
      return { status: 200, text: fixture('youtube-timedtext.xml') };
    };
    const first = await transcripts.getTranscript(item, { http });
    assert.equal(first?.status, 'ready');
    assert.equal(first?.language, 'en-GB');
    assert.equal(first?.segments.length, 3);
    assert.ok(calls.some((url) => url.includes('lang=en-GB')));
    const count = calls.length;
    const again = await transcripts.getTranscript(item, { http });
    assert.equal(calls.length, count, 'the saved transcript is used');
    assert.equal(again?.segments[2].text, "it's about forgetting curves");

    const source = await itemSource(item, 'forgetting');
    assert.match(
      source,
      /Transcript \(English \(United Kingdom\)\), with start times:\n\[0:00\]\nWelcome back[^]*it's about forgetting curves/
    );

    const quiet = addItem('video2', { kind: 'video', url: 'https://youtu.be/abcdefghijk' });
    const noCaptions: typeof http = async () => ({
      status: 200,
      text: '<script>var ytInitialPlayerResponse = {"playabilityStatus":{"status":"OK"}};</script>',
    });
    assert.deepEqual(
      [
        (await transcripts.getTranscript(quiet, { http: noCaptions }))?.status,
        transcripts.cachedTranscript(quiet)?.reason,
      ],
      ['none', 'no-captions']
    );
    const broken = addItem('video3', { kind: 'video', url: 'https://youtu.be/zyxwvutsrqp' });
    const offline: typeof http = async () => {
      throw new Error('offline');
    };
    assert.equal((await transcripts.getTranscript(broken, { http: offline }))?.status, 'failed');
    assert.equal(await transcripts.getTranscript(addItem('page1', { url: 'https://example.com' })), null);
  });
});

describe('PDF text', () => {
  const pages = [
    ['Retrieval practice', 'Testing yourself beats re-reading.'],
    ['Spacing', 'Leave gaps between study sessions for mitochondria.'],
    ['Interleaving', 'Mix topics within one session to learn better.'],
  ];

  test('reads text page by page in a worker', async () => {
    const result = await pdf.readPdfText(new Uint8Array(makePdf(pages)));
    assert.equal(result.status, 'ready');
    assert.equal(result.pageCount, 3);
    assert.equal(result.pages.length, 3);
    assert.match(result.text.slice(result.pages[1], result.pages[2]), /Spacing[^]*mitochondria/);
    const broken = await pdf.readPdfText(new Uint8Array(Buffer.from('%PDF-1.4 nonsense')));
    assert.deepEqual([broken.status, broken.text], ['none', '']);
    const blank = await pdf.readPdfText(new Uint8Array(makePdf([[], []])));
    assert.deepEqual([blank.status, blank.reason], ['none', 'scanned']);
  });

  test('saves the text once and gives the model the pages that match the question', async () => {
    const item = addItem('pdf1', { kind: 'pdf', fileId: 'file1' });
    const bytes = makePdf(pages);
    db.insert(schema.files)
      .values({
        id: 'file1',
        spaceId: 'space1',
        itemId: 'pdf1',
        name: 'notes.pdf',
        mime: 'application/pdf',
        size: bytes.length,
        createdAt: now,
      })
      .run();
    fs.mkdirSync(path.dirname(filePath('pdf1', 'file1')), { recursive: true });
    fs.writeFileSync(filePath('pdf1', 'file1'), bytes);
    const saved = await pdf.ensurePdfText(item);
    assert.equal(saved?.status, 'ready');
    assert.equal((await pdf.ensurePdfText(item))?.updatedAt, saved?.updatedAt, 'read once');
    const source = await itemSource(item);
    assert.match(source, /\[Page 1\]\nRetrieval practice[^]*\[Page 3\]\nInterleaving/);

    // Too long for the model: the opening, then the pages that match the question.
    const long = Array.from(
      { length: 40 },
      (_, i) => `${i === 30 ? 'photosynthesis ' : ''}${'filler words '.repeat(80)}`
    );
    const offsets: number[] = [];
    let text = '';
    for (const page of long) {
      if (text) text += '\n\n';
      offsets.push(text.length);
      text += page;
    }
    const fitted = pdf.fitPages(text, offsets, 12_000, 'Where is photosynthesis explained?');
    assert.ok(fitted.length <= 12_000);
    assert.match(fitted, /\[Page 1\]/);
    assert.match(fitted, /\[Page 31\]\nphotosynthesis/);
    assert.match(fitted, /left out for length/);
  });
});

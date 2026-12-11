// End-to-end API tests: starts a real server on a throwaway database and talks to it over HTTP.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import Database from 'better-sqlite3';
import { generateKeyBetween } from 'fractional-indexing';
import { makePdf } from './fixtures/make-pdf.ts';

const PORT = 18000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'linkr-test-'));
let server: ChildProcess;

before(async () => {
  server = spawn(process.execPath, ['src/index.ts'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR: dataDir,
      REGISTRATION: 'open',
      MAX_UPLOAD_MB: '1',
      AI_LOCAL_MODELS: 'everyone',
      // Note history folds saves into one version per window; short here so tests can see it end.
      NOTE_HISTORY_WINDOW_MS: '1500',
    },
    stdio: 'ignore',
  });
  // Generous: first start on Windows can be slow while antivirus scans freshly loaded files.
  for (let i = 0; i < 600; i++) {
    try {
      if ((await fetch(`${BASE}/api/app-info`)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Server did not start');
});

after(async () => {
  // Windows keeps the database file locked until the process has actually exited.
  const exited = new Promise((resolve) => server.once('exit', resolve));
  server.kill();
  await exited;
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

// A signed-in client that keeps its session cookie. Each one appears to come from its own address,
// so the sign-in rate limit (per address) doesn't trip as the suite grows.
let clients = 0;
async function signUp(name: string) {
  let cookie = '';
  const address = `203.0.113.${++clients}`;
  const call = async (method: string, url: string, body?: unknown) => {
    const response = await fetch(BASE + url, {
      method,
      headers: { 'content-type': 'application/json', cookie, 'x-forwarded-for': address },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookies = response.headers.getSetCookie();
    if (setCookies.length) cookie = setCookies.map((c) => c.split(';')[0]).join('; ');
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  // Raw bodies (uploads) and raw responses (downloads).
  const send = async (method: string, url: string, body?: Buffer, type?: string, headers?: Record<string, string>) => {
    const response = await fetch(BASE + url, {
      method,
      headers: { cookie, ...(type ? { 'content-type': type } : {}), ...headers },
      body: body ? new Uint8Array(body) : undefined,
    });
    const bytes = Buffer.from(await response.arrayBuffer());
    const json = response.headers.get('content-type')?.includes('json') ? JSON.parse(bytes.toString()) : null;
    return { status: response.status, headers: response.headers, bytes, body: json };
  };
  const registered = await call('POST', '/api/auth/register', {
    username: name,
    email: `${name}@example.com`,
    password: 'password123',
  });
  assert.equal(registered.status, 201, JSON.stringify(registered.body));
  const me = await call('GET', '/api/me');
  return { call, send, user: me.body.user, spaceId: me.body.spaces[0].id as string, spaces: me.body.spaces };
}

describe('Serving the app', () => {
  test('the page is always checked for a new version; hashed assets are cached', async (t) => {
    const page = await fetch(`${BASE}/`);
    if (!page.headers.get('content-type')?.includes('text/html')) return t.skip('no built front end');
    assert.equal(page.headers.get('cache-control'), 'no-cache');
    const html = await page.text();
    const asset = /\/assets\/[^"]+\.js/.exec(html)?.[0];
    assert.ok(asset);
    assert.match((await fetch(BASE + asset)).headers.get('cache-control') ?? '', /immutable/);
    assert.equal((await fetch(`${BASE}/s/x/todo`)).headers.get('cache-control'), 'no-cache');
  });
});

describe('Linkr API', () => {
  test('a new account gets one Personal space it owns', async () => {
    const ann = await signUp('ann');
    assert.equal(ann.spaces.length, 1);
    assert.deepEqual([ann.spaces[0].name, ann.spaces[0].kind, ann.spaces[0].role], ['Personal', 'personal', 'owner']);
  });

  test('preferences are saved per account, validated, and come with /me', async () => {
    const pia = await signUp('prefs_pia');
    const ole = await signUp('prefs_ole');
    assert.deepEqual((await pia.call('GET', '/api/me/prefs')).body, { features: {} });

    const saved = await pia.call('PATCH', '/api/me/prefs', { features: { graph: false } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.deepEqual(saved.body, { features: { graph: false } });
    // A patch merges with what's there.
    const merged = await pia.call('PATCH', '/api/me/prefs', { features: { dailyNotes: false, graph: true } });
    assert.deepEqual(merged.body, { features: { graph: true, dailyNotes: false } });
    assert.deepEqual((await pia.call('GET', '/api/me')).body.prefs, { features: { graph: true, dailyNotes: false } });

    // Unknown features, unknown keys and non-booleans are refused, and nothing changes.
    for (const body of [{ features: { teleport: true } }, { theme: 'dark' }, { features: { graph: 'no' } }, []]) {
      assert.equal((await pia.call('PATCH', '/api/me/prefs', body)).status, 422, JSON.stringify(body));
    }
    assert.deepEqual((await pia.call('GET', '/api/me/prefs')).body, { features: { graph: true, dailyNotes: false } });

    // What writing with a text file means, remembered per kind of file; null forgets it.
    const docs = await pia.call('PATCH', '/api/me/prefs', { docChoice: { docx: 'beside', md: 'file' } });
    assert.equal(docs.status, 200, JSON.stringify(docs.body));
    assert.deepEqual(docs.body.docChoice, { docx: 'beside', md: 'file' });
    assert.deepEqual(docs.body.features, { graph: true, dailyNotes: false }, 'features are left as they were');
    const forgot = await pia.call('PATCH', '/api/me/prefs', { docChoice: { md: null, txt: 'copy' } });
    assert.deepEqual(forgot.body.docChoice, { docx: 'beside', txt: 'copy' });
    for (const body of [{ docChoice: { pdf: 'file' } }, { docChoice: { md: 'rewrite' } }, { docChoice: 'file' }]) {
      assert.equal((await pia.call('PATCH', '/api/me/prefs', body)).status, 422, JSON.stringify(body));
    }
    await pia.call('PATCH', '/api/me/prefs', { docChoice: { docx: null, txt: null } });
    assert.deepEqual((await pia.call('GET', '/api/me/prefs')).body, { features: { graph: true, dailyNotes: false } });

    // Someone else's choices are their own.
    assert.deepEqual((await ole.call('GET', '/api/me/prefs')).body, { features: {} });
    assert.deepEqual((await ole.call('GET', '/api/me')).body.prefs, { features: {} });
  });

  test('folders nest, refuse to move inside themselves, and sync through the change log', async () => {
    const { call, spaceId } = await signUp('folders');
    const start = (await call('GET', `/api/spaces/${spaceId}/snapshot`)).body.seq;

    const course = (await call('POST', '/api/folders', { spaceId, title: 'AI 101', color: 'orange' })).body;
    const week1 = (await call('POST', '/api/folders', { spaceId, title: 'Week 1', parentId: course.id })).body;
    const week2 = (await call('POST', '/api/folders', { spaceId, title: 'Week 2', parentId: course.id })).body;
    assert.ok(week1.position < week2.position, 'new folders go to the end');

    const loop = await call('PATCH', `/api/folders/${course.id}`, { parentId: week1.id });
    assert.equal(loop.status, 422);

    await call('PATCH', `/api/folders/${week1.id}`, {
      sessionDate: '2026-11-02',
      term: 'Term 1',
      view: { layout: 'list' },
    });
    const delta = (await call('GET', `/api/spaces/${spaceId}/changes?since=${start}`)).body;
    assert.equal(delta.folders.length, 3);
    const updated = delta.folders.find((f: { id: string }) => f.id === week1.id);
    assert.deepEqual([updated.sessionDate, updated.term, updated.view.layout], ['2026-11-02', 'Term 1', 'list']);
  });

  test('items: notes, links, ordering, moving, trash and purge', async () => {
    const { call, spaceId } = await signUp('items');
    const folder = (await call('POST', '/api/folders', { spaceId, title: 'Session' })).body;

    const note = (await call('POST', '/api/items', { spaceId, kind: 'note', notes: 'Key takeaway\nmore text' })).body;
    assert.equal(note.title, 'Key takeaway');
    assert.equal(note.folderId, null, 'items without a folder land in the Inbox');

    const link = (await call('POST', '/api/items', { spaceId, url: 'https://www.youtube.com/watch?v=abc' })).body;
    assert.equal(link.kind, 'video');
    assert.equal(link.title, 'youtube.com', 'placeholder title until the preview arrives');
    assert.equal(link.fetchStatus, 'pending');

    const bad = await call('POST', '/api/items', { spaceId, url: 'javascript:alert(1)' });
    assert.equal(bad.status, 422);

    await call('POST', '/api/items/move', { ids: [note.id, link.id], folderId: folder.id });
    let items = (await call('GET', `/api/spaces/${spaceId}/snapshot`)).body.items;
    const [movedNote, movedLink] = [note.id, link.id].map((id) => items.find((i: { id: string }) => i.id === id));
    assert.equal(movedNote.folderId, folder.id);
    assert.ok(movedNote.position < movedLink.position, 'moved items keep the order they were sent in');

    // Drag-and-drop sends a key between neighbours.
    const between = generateKeyBetween(null, movedNote.position);
    assert.equal((await call('PATCH', `/api/items/${link.id}`, { position: between })).body.position, between);
    assert.equal((await call('PATCH', `/api/items/${link.id}`, { position: '!!' })).status, 422);

    await call('POST', '/api/items/trash', { ids: [note.id] });
    items = (await call('GET', `/api/spaces/${spaceId}/snapshot`)).body.items;
    assert.ok(items.find((i: { id: string }) => i.id === note.id).deletedAt);
    await call('POST', '/api/items/restore', { ids: [note.id] });

    // Purge only removes items that are already in the Trash.
    await call('POST', '/api/items/purge', { ids: [note.id] });
    assert.equal((await call('GET', `/api/spaces/${spaceId}/snapshot`)).body.items.length, 2);
    await call('POST', '/api/items/trash', { ids: [note.id] });
    const before = (await call('GET', `/api/spaces/${spaceId}/snapshot`)).body.seq;
    await call('POST', '/api/items/purge', { ids: [note.id] });
    const delta = (await call('GET', `/api/spaces/${spaceId}/changes?since=${before}`)).body;
    assert.deepEqual(delta.deleted.items, [note.id]);
  });

  test('tags are per space, unique by name, and removed from items when deleted', async () => {
    const { call, spaceId } = await signUp('tagger');
    const tag = (await call('POST', '/api/tags', { spaceId, title: 'Exam' })).body;
    assert.equal((await call('POST', '/api/tags', { spaceId, title: 'exam' })).status, 409);
    const item = (await call('POST', '/api/items', { spaceId, kind: 'note', notes: 'x', tagIds: [tag.id] })).body;
    assert.deepEqual(item.tagIds, [tag.id]);
    await call('DELETE', `/api/tags/${tag.id}`);
    const after = (await call('GET', `/api/spaces/${spaceId}/snapshot`)).body;
    assert.deepEqual(after.items[0].tagIds, []);
  });

  test("nobody can read or change another account's space", async () => {
    const owner = await signUp('owner');
    const other = await signUp('intruder');
    const folder = (await owner.call('POST', '/api/folders', { spaceId: owner.spaceId, title: 'Private' })).body;
    const item = (await owner.call('POST', '/api/items', { spaceId: owner.spaceId, kind: 'note', notes: 'secret' }))
      .body;
    const tag = (await owner.call('POST', '/api/tags', { spaceId: owner.spaceId, title: 'mine' })).body;

    const attempts = [
      other.call('GET', `/api/spaces/${owner.spaceId}/snapshot`),
      other.call('GET', `/api/spaces/${owner.spaceId}/changes?since=0`),
      other.call('POST', '/api/folders', { spaceId: owner.spaceId, title: 'x' }),
      other.call('PATCH', `/api/folders/${folder.id}`, { title: 'hacked' }),
      other.call('PATCH', `/api/items/${item.id}`, { title: 'hacked' }),
      other.call('POST', '/api/items/trash', { ids: [item.id] }),
      other.call('GET', `/api/items/${item.id}/image`),
      other.call('DELETE', `/api/tags/${tag.id}`),
      other.call('DELETE', `/api/spaces/${owner.spaceId}`),
    ];
    for (const response of await Promise.all(attempts)) assert.equal(response.status, 404);

    // Their own item can't be moved into, or tagged with, the owner's folder or tag.
    const own = (await other.call('POST', '/api/items', { spaceId: other.spaceId, kind: 'note', notes: 'n' })).body;
    assert.equal((await other.call('PATCH', `/api/items/${own.id}`, { folderId: folder.id })).status, 422);
    assert.equal((await other.call('PATCH', `/api/items/${own.id}`, { tagIds: [tag.id] })).status, 422);
  });

  test('bookmark import turns browser folders into Linkr folders', async () => {
    const { call, spaceId } = await signUp('importer');
    const html = `<DL><p><DT><H3>Bar</H3><DL><p>
      <DT><A HREF="https://a.example/" ADD_DATE="1700000000" TAGS="docs">A</A>
      <DT><H3>Deep</H3><DL><p><DT><A HREF="https://b.example/">B</A></DL><p>
      <DT><A HREF="javascript:void(0)">skip</A></DL><p></DL>`;
    const form = new FormData();
    form.append('file', new Blob([html], { type: 'text/html' }), 'bookmarks.html');
    const response = await fetch(`${BASE}/api/spaces/${spaceId}/import/bookmarks`, {
      method: 'POST',
      body: form,
      headers: { cookie: await loginCookie('importer') },
    });
    const result = (await response.json()) as { imported: number; skipped: number };
    assert.equal(response.status, 200, JSON.stringify(result));
    assert.deepEqual([result.imported, result.skipped], [2, 1]);

    const snap = (await call('GET', `/api/spaces/${spaceId}/snapshot`)).body;
    const byId = new Map(snap.folders.map((f: { id: string }) => [f.id, f]));
    const pathOf = (id: string): string => {
      const f = byId.get(id) as { title: string; parentId: string | null };
      return f.parentId ? `${pathOf(f.parentId)}/${f.title}` : f.title;
    };
    const paths = snap.items.map(
      (i: { title: string; folderId: string }) => `${i.title} @ ${pathOf(i.folderId).replace(/^[^/]+/, 'ROOT')}`
    );
    assert.deepEqual(paths.sort(), ['A @ ROOT/Bar', 'B @ ROOT/Bar/Deep']);
    assert.equal(snap.tags[0].title, 'docs');
  });

  test('uploads stream to disk, serve byte ranges, take thumbnails and leave with their item', async () => {
    const { call, send, spaceId } = await signUp('uploader');
    const outsider = await signUp('outsider');
    const folder = (await call('POST', '/api/folders', { spaceId, title: 'Handouts' })).body;
    const upload = (name: string, bytes: Buffer, type: string, folderId?: string) =>
      send(
        'POST',
        `/api/items/upload?spaceId=${spaceId}&name=${encodeURIComponent(name)}${folderId ? `&folderId=${folderId}` : ''}`,
        bytes,
        type
      );

    const pdf = Buffer.concat([Buffer.from('%PDF-1.4' + String.fromCharCode(10)), Buffer.alloc(4000, 65)]);
    const slides = await upload('Week 3 slides.pdf', pdf, 'application/pdf', folder.id);
    assert.equal(slides.status, 201, JSON.stringify(slides.body));
    const item = slides.body;
    assert.deepEqual(
      [item.kind, item.title, item.folderId, item.file.name, item.file.mime, item.file.size],
      ['pdf', 'Week 3 slides', folder.id, 'Week 3 slides.pdf', 'application/pdf', pdf.length]
    );
    const fileUrl = `/api/files/${item.file.id}`;
    const whole = await send('GET', fileUrl);
    assert.equal(whole.status, 200);
    assert.ok(whole.bytes.equals(pdf));
    assert.match(whole.headers.get('content-disposition')!, /^inline;/);
    const part = await send('GET', fileUrl, undefined, undefined, { range: 'bytes=0-3' });
    assert.equal(part.status, 206);
    assert.equal(part.bytes.toString(), '%PDF');
    assert.equal(part.headers.get('content-range'), `bytes 0-3/${pdf.length}`);
    assert.equal((await outsider.send('GET', fileUrl)).status, 404);

    // Anything a browser could run is only ever offered as a sandboxed download.
    const page = (await upload('page.html', Buffer.from('<script>alert(1)</script>'), 'text/html')).body;
    assert.equal(page.kind, 'file');
    const served = await send('GET', `/api/files/${page.file.id}`);
    assert.equal(served.headers.get('content-type'), 'application/octet-stream');
    assert.match(served.headers.get('content-disposition')!, /^attachment;/);
    assert.match(served.headers.get('content-security-policy')!, /sandbox/);
    // No type from the browser: guessed from the extension.
    assert.equal((await upload('clip.mp4', Buffer.from('video'), '')).body.kind, 'video');

    const thumbnail = Buffer.from('not really a png');
    assert.equal((await send('PUT', `/api/items/${item.id}/thumbnail`, thumbnail, 'text/html')).status, 415);
    assert.equal((await send('PUT', `/api/items/${item.id}/thumbnail`, thumbnail, 'image/png')).status, 204);
    const preview = await send('GET', `/api/items/${item.id}/image`);
    assert.equal(preview.headers.get('content-type'), 'image/png');
    assert.ok(preview.bytes.equals(thumbnail));

    assert.equal((await upload('big.bin', Buffer.alloc(1024 * 1024 + 1), 'application/octet-stream')).status, 413);
    assert.equal((await upload('empty.txt', Buffer.alloc(0), 'text/plain')).status, 422);
    assert.equal((await call('PATCH', `/api/items/${item.id}`, { url: 'https://example.com' })).status, 422);
    assert.equal((await outsider.send('POST', `/api/items/upload?spaceId=${spaceId}&name=x.txt`, pdf)).status, 404);

    const stored = path.join(dataDir, 'files', item.id);
    assert.ok(fs.existsSync(stored));
    await call('POST', '/api/items/trash', { ids: [item.id] });
    await call('POST', '/api/items/purge', { ids: [item.id] });
    assert.ok(!fs.existsSync(stored), 'purging removes the file from disk');
    assert.equal((await send('GET', fileUrl)).status, 404);
  });

  test('rich notes are saved as editor documents on items and folders', async () => {
    const { call, spaceId } = await signUp('writer');
    const folder = (await call('POST', '/api/folders', { spaceId, title: 'Week 3' })).body;
    const doc = JSON.stringify({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }],
    });
    const saved = (await call('PATCH', `/api/folders/${folder.id}`, { body: doc, notes: 'Hi' })).body;
    assert.deepEqual([saved.body, saved.notes], [doc, 'Hi']);
    assert.equal((await call('PATCH', `/api/folders/${folder.id}`, { body: '{"type":"x"}' })).status, 422);

    const note = (await call('POST', '/api/items', { spaceId, kind: 'note', notes: 'x' })).body;
    assert.equal((await call('PATCH', `/api/items/${note.id}`, { body: doc, notes: 'Hi' })).body.body, doc);
    assert.equal((await call('GET', `/api/items/${note.id}/content`)).status, 404, 'notes have no reader copy');
  });

  test('highlights sync through the change log, stay private to the space and go with their item', async () => {
    const { call, spaceId } = await signUp('highlighter');
    const outsider = await signUp('peeker');
    const item = (await call('POST', '/api/items', { spaceId, kind: 'note', notes: 'An article' })).body;
    const before = (await call('GET', `/api/spaces/${spaceId}/snapshot`)).body.seq;

    const created = await call('POST', '/api/highlights', {
      itemId: item.id,
      quote: 'testing beats re-reading',
      prefix: 'Research shows that ',
      suffix: ' for long-term recall',
      start: 120,
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const highlight = created.body;
    assert.deepEqual([highlight.color, highlight.comment, highlight.start], ['yellow', '', 120]);
    assert.equal((await call('POST', '/api/highlights', { itemId: item.id, quote: '' })).status, 422);
    assert.equal((await call('POST', '/api/highlights', { itemId: item.id, quote: 'x', color: 'red' })).status, 422);

    const edited = (await call('PATCH', `/api/highlights/${highlight.id}`, { color: 'green', comment: 'Ask why' }))
      .body;
    assert.deepEqual([edited.color, edited.comment, edited.quote], ['green', 'Ask why', 'testing beats re-reading']);
    const delta = (await call('GET', `/api/spaces/${spaceId}/changes?since=${before}`)).body;
    assert.deepEqual(
      delta.highlights.map((h: { id: string }) => h.id),
      [highlight.id]
    );

    // Other accounts can neither see nor change them, nor highlight items they can't reach.
    assert.equal((await outsider.call('PATCH', `/api/highlights/${highlight.id}`, { comment: 'hi' })).status, 404);
    assert.equal((await outsider.call('DELETE', `/api/highlights/${highlight.id}`)).status, 404);
    assert.equal((await outsider.call('POST', '/api/highlights', { itemId: item.id, quote: 'x' })).status, 404);

    const second = (await call('POST', '/api/highlights', { itemId: item.id, quote: 'second' })).body;
    assert.equal((await call('DELETE', `/api/highlights/${second.id}`)).status, 204);
    const afterDelete = (await call('GET', `/api/spaces/${spaceId}/changes?since=${before}`)).body;
    assert.deepEqual(afterDelete.deleted.highlights, [second.id]);

    await call('POST', '/api/items/trash', { ids: [item.id] });
    await call('POST', '/api/items/purge', { ids: [item.id] });
    assert.equal((await call('GET', `/api/spaces/${spaceId}/snapshot`)).body.highlights.length, 0);
  });

  test('full-text search finds titles, notes, highlights and session notes, and nothing in the Trash', async () => {
    const { call, spaceId } = await signUp('searcher');
    const outsider = await signUp('nosy');
    const search = async (q: string, who = call) =>
      (await who('GET', `/api/spaces/${spaceId}/search?q=${encodeURIComponent(q)}`)).body?.hits ?? [];
    const folder = (await call('POST', '/api/folders', { spaceId, title: 'Week 5 · Spacing', term: 'Term 2' })).body;
    await call('PATCH', `/api/folders/${folder.id}`, { notes: 'Bring index cards for the interleaving drill' });
    const note = (
      await call('POST', '/api/items', {
        spaceId,
        folderId: folder.id,
        kind: 'note',
        notes: 'Café quiz on mitochondria',
      })
    ).body;
    await call('POST', '/api/highlights', { itemId: note.id, quote: 'photosynthesis happens in chloroplasts' });

    const pick = (hits: { type: string; id: string; field: string }[]) => hits.map((h) => [h.type, h.id, h.field]);
    assert.deepEqual(pick(await search('mitochond')), [['item', note.id, 'title']], 'words match as prefixes');
    assert.deepEqual(pick(await search('cafe')), [['item', note.id, 'title']], 'accents are ignored');
    assert.deepEqual(pick(await search('chloroplasts')), [['item', note.id, 'highlight']]);
    const session = await search('interleaving drill');
    assert.deepEqual(pick(session), [['folder', folder.id, 'session']]);
    assert.match(session[0].snippet, /\u0002interleaving\u0003/);
    assert.deepEqual(pick(await search('term 2')), [['folder', folder.id, 'session']]);
    assert.deepEqual(await search('"); DROP TABLE items; --'), [], 'input is words only, never query syntax');
    assert.equal((await outsider.call('GET', `/api/spaces/${spaceId}/search?q=cafe`)).status, 404);

    await call('PATCH', `/api/items/${note.id}`, { notes: 'Renamed topic', title: 'Renamed topic' });
    assert.deepEqual(await search('mitochondria'), [], 'the index follows edits');
    assert.equal((await search('renamed')).length, 1);
    await call('POST', '/api/items/trash', { ids: [note.id] });
    assert.deepEqual(await search('renamed'), [], 'trashed items drop out');
  });

  test('run again copies a session for a new term, with its links, notes, files and highlights', async () => {
    const { call, send, spaceId } = await signUp('rerunner');
    const course = (await call('POST', '/api/folders', { spaceId, title: 'AI 101' })).body;
    const week = (
      await call('POST', '/api/folders', {
        spaceId,
        title: 'Week 1',
        parentId: course.id,
        sessionDate: '2026-02-11',
        term: 'Term 1',
      })
    ).body;
    const later = (await call('POST', '/api/folders', { spaceId, title: 'Week 2', parentId: course.id })).body;
    const extras = (await call('POST', '/api/folders', { spaceId, title: 'Extras', parentId: week.id, term: 'Term 1' }))
      .body;
    await call('PATCH', `/api/folders/${week.id}`, { notes: 'Plan: warm-up first' });
    const note = (await call('POST', '/api/items', { spaceId, folderId: week.id, kind: 'note', notes: 'Exit ticket' }))
      .body;
    await call('PATCH', `/api/items/${note.id}`, { description: 'kept' });
    const pdf = Buffer.from('%PDF-1.4 handout');
    const upload = (
      await send(
        'POST',
        `/api/items/upload?spaceId=${spaceId}&folderId=${extras.id}&name=handout.pdf`,
        pdf,
        'application/pdf'
      )
    ).body;
    await call('POST', '/api/highlights', { itemId: note.id, quote: 'Exit ticket' });

    const copied = await call('POST', `/api/folders/${week.id}/run-again`, {
      title: 'Week 1',
      sessionDate: '2026-07-15',
      term: 'Term 2',
    });
    assert.equal(copied.status, 201, JSON.stringify(copied.body));
    const copy = copied.body;
    assert.deepEqual(
      [copy.copiedFrom, copy.parentId, copy.sessionDate, copy.term, copy.notes],
      [week.id, course.id, '2026-07-15', 'Term 2', 'Plan: warm-up first']
    );
    assert.ok(week.position < copy.position && copy.position < later.position, 'placed right after the original');

    const snap = (await call('GET', `/api/spaces/${spaceId}/snapshot`)).body;
    const extrasCopy = snap.folders.find((f: { copiedFrom: string }) => f.copiedFrom === extras.id);
    assert.deepEqual([extrasCopy.parentId, extrasCopy.term, extrasCopy.sessionDate], [copy.id, 'Term 2', null]);
    const noteCopy = snap.items.find(
      (i: { folderId: string; kind: string }) => i.folderId === copy.id && i.kind === 'note'
    );
    assert.deepEqual([noteCopy.notes, noteCopy.description], ['Exit ticket', 'kept']);
    assert.equal(snap.highlights.filter((h: { itemId: string }) => h.itemId === noteCopy.id).length, 1);
    const fileCopy = snap.items.find((i: { folderId: string }) => i.folderId === extrasCopy.id);
    assert.notEqual(fileCopy.file.id, upload.file.id);
    assert.ok((await send('GET', `/api/files/${fileCopy.file.id}`)).bytes.equals(pdf), 'the file itself was copied');

    // A bare copy: one folder, blank notes, no highlights (a note item still keeps its text).
    const bare = (
      await call('POST', `/api/folders/${week.id}/run-again`, {
        title: 'Week 1 (blank)',
        subfolders: false,
        notes: false,
        highlights: false,
      })
    ).body;
    const after = (await call('GET', `/api/spaces/${spaceId}/snapshot`)).body;
    assert.equal(bare.notes, '');
    assert.equal(after.folders.filter((f: { parentId: string }) => f.parentId === bare.id).length, 0);
    const bareNote = after.items.find((i: { folderId: string }) => i.folderId === bare.id);
    assert.equal(bareNote.notes, 'Exit ticket');
    assert.equal(after.highlights.filter((h: { itemId: string }) => h.itemId === bareNote.id).length, 0);

    assert.equal(
      (await call('POST', `/api/folders/${week.id}/run-again`, { title: 'x', parentId: extras.id })).status,
      422
    );

    // The copies outlive their original.
    await call('POST', `/api/folders/${week.id}/trash`);
    assert.equal((await call('DELETE', `/api/folders/${week.id}`)).status, 204);
    const final = (await call('GET', `/api/spaces/${spaceId}/snapshot`)).body;
    assert.equal(final.folders.find((f: { id: string }) => f.id === copy.id).copiedFrom, null);
  });

  test('folders take a description and a cover photo, which go when replaced or deleted', async () => {
    const { call, send, spaceId } = await signUp('decorator');
    const outsider = await signUp('passerby');
    const folder = (await call('POST', '/api/folders', { spaceId, title: 'Week 6' })).body;
    const described = await call('PATCH', `/api/folders/${folder.id}`, {
      description: 'Feedback that moves learning forward',
      cover: 'gradient:sunset',
    });
    assert.deepEqual(
      [described.body.description, described.body.cover],
      ['Feedback that moves learning forward', 'gradient:sunset']
    );
    assert.equal((await call('PATCH', `/api/folders/${folder.id}`, { cover: 'upload:sneaky' })).status, 422);
    const hits = (await call('GET', `/api/spaces/${spaceId}/search?q=feedback`)).body.hits;
    assert.deepEqual(
      hits.map((h: { id: string }) => h.id),
      [folder.id],
      'descriptions are searchable'
    );

    const photo = Buffer.from('not really a png, but typed as one');
    assert.equal((await send('PUT', `/api/folders/${folder.id}/cover`, photo, 'image/svg+xml')).status, 415);
    const uploaded = await send('PUT', `/api/folders/${folder.id}/cover`, photo, 'image/png');
    assert.equal(uploaded.status, 200);
    assert.match(uploaded.body.cover, /^upload:/);
    const served = await send('GET', `/api/folders/${folder.id}/cover`);
    assert.equal(served.headers.get('content-type'), 'image/png');
    assert.ok(served.bytes.equals(photo));
    assert.equal((await outsider.send('GET', `/api/folders/${folder.id}/cover`)).status, 404);

    const dir = path.join(dataDir, 'covers', spaceId, folder.id);
    assert.ok(fs.existsSync(dir));
    await call('PATCH', `/api/folders/${folder.id}`, { cover: null });
    assert.ok(!fs.existsSync(dir), 'removing the cover deletes the photo');
    await send('PUT', `/api/folders/${folder.id}/cover`, photo, 'image/png');
    await call('POST', `/api/folders/${folder.id}/trash`);
    await call('DELETE', `/api/folders/${folder.id}`);
    assert.ok(!fs.existsSync(dir), 'deleting the folder deletes its photo');
  });

  test('shared spaces: invitations, roles, leaving, and private drafts', async () => {
    const host = await signUp('host');
    const guest = await signUp('guest');
    const stranger = await signUp('stranger');
    const team = (await host.call('POST', '/api/spaces', { name: 'Teaching team' })).body;
    const notificationsOf = async (who: typeof host) => (await who.call('GET', '/api/notifications')).body;

    assert.equal((await host.call('POST', `/api/spaces/${host.spaceId}/invites`, { login: 'guest' })).status, 422);
    assert.equal(
      (await host.call('POST', `/api/spaces/${team.id}/invites`, { login: 'nobody-by-that-name' })).status,
      404
    );
    assert.equal((await guest.call('POST', `/api/spaces/${team.id}/invites`, { login: 'stranger' })).status, 404);
    const invite = (await host.call('POST', `/api/spaces/${team.id}/invites`, { login: 'GUEST', role: 'viewer' })).body;
    assert.equal(invite.username, 'guest');
    const [inviteNote] = await notificationsOf(guest);
    assert.deepEqual(
      [inviteNote.kind, inviteNote.data.inviteId, inviteNote.data.spaceName],
      ['invite', invite.id, 'Teaching team']
    );
    assert.equal(
      (await guest.call('GET', `/api/spaces/${team.id}/snapshot`)).status,
      404,
      'not a member until accepted'
    );
    assert.equal(
      (await stranger.call('POST', `/api/invites/${invite.id}/accept`)).status,
      404,
      'only the invitee can answer'
    );

    assert.equal((await guest.call('POST', `/api/invites/${invite.id}/accept`)).body.spaceId, team.id);
    assert.equal((await guest.call('GET', `/api/spaces/${team.id}/snapshot`)).status, 200);
    assert.equal(
      (await guest.call('POST', '/api/folders', { spaceId: team.id, title: 'x' })).status,
      403,
      'viewers read only'
    );
    assert.equal((await notificationsOf(host))[0].kind, 'joined');
    assert.equal((await notificationsOf(guest))[0].data.answer, 'accepted');

    const members = (await guest.call('GET', `/api/spaces/${team.id}/members`)).body;
    assert.deepEqual(
      members.members.map((m: { username: string; role: string }) => [m.username, m.role]),
      [
        ['host', 'owner'],
        ['guest', 'viewer'],
      ]
    );
    assert.deepEqual(members.invites, [], 'only owners see pending invitations');
    assert.equal((await stranger.call('GET', `/api/spaces/${team.id}/members`)).status, 404);

    await host.call('PATCH', `/api/spaces/${team.id}/members/${guest.user.id}`, { role: 'editor' });
    const folder = await guest.call('POST', '/api/folders', { spaceId: team.id, title: 'Week 8' });
    assert.equal(folder.status, 201, 'editors can add');
    assert.equal(
      (await host.call('PATCH', `/api/spaces/${team.id}/members/${host.user.id}`, { role: 'editor' })).status,
      422
    );
    assert.equal(
      (await host.call('DELETE', `/api/spaces/${team.id}/members/${host.user.id}`)).status,
      422,
      'the last owner can’t leave'
    );

    // Drafts are private to each member.
    await host.call('PUT', `/api/folders/${folder.body.id}/draft`, { body: null, notes: 'Only I can see this' });
    assert.equal((await host.call('GET', `/api/folders/${folder.body.id}/draft`)).body.notes, 'Only I can see this');
    assert.equal((await guest.call('GET', `/api/folders/${folder.body.id}/draft`)).body, null);
    assert.equal((await stranger.call('GET', `/api/folders/${folder.body.id}/draft`)).status, 404);

    // Declining leaves no membership.
    const second = (await host.call('POST', `/api/spaces/${team.id}/invites`, { login: 'stranger@example.com' })).body;
    await stranger.call('POST', `/api/invites/${second.id}/decline`);
    assert.equal((await stranger.call('GET', `/api/spaces/${team.id}/snapshot`)).status, 404);

    assert.equal(
      (await guest.call('DELETE', `/api/spaces/${team.id}/members/${guest.user.id}`)).status,
      204,
      'members can leave'
    );
    assert.equal((await guest.call('GET', `/api/spaces/${team.id}/snapshot`)).status, 404);
  });

  type PublicPage = {
    folder: { title: string; description: string; notes: { text: string } | null };
    items: { kind: string; notes: string }[];
  };

  test('sending a link or note to another account, and public read-only folder pages', async () => {
    const sender = await signUp('sender');
    const reader = await signUp('reader');
    const note = (
      await sender.call('POST', '/api/items', { spaceId: sender.spaceId, kind: 'note', notes: 'Exit ticket ideas' })
    ).body;
    assert.equal((await sender.call('POST', `/api/items/${note.id}/send`, { to: 'sender' })).status, 422);
    assert.equal(
      (await sender.call('POST', `/api/items/${note.id}/send`, { to: 'reader', message: 'For Friday' })).status,
      201
    );
    const [sent] = (await reader.call('GET', '/api/notifications')).body;
    assert.deepEqual(
      [sent.kind, sent.data.from, sent.data.title, sent.data.message],
      ['sent', 'sender', 'Exit ticket ideas', 'For Friday']
    );
    const saved = (await reader.call('POST', `/api/notifications/${sent.id}/save`, {})).body;
    assert.deepEqual(
      [saved.spaceId, saved.folderId, saved.notes],
      [reader.spaceId, null, 'Exit ticket ideas'],
      'saved to their Inbox'
    );
    assert.equal((await reader.call('POST', '/api/notifications/read', {})).status, 204);
    assert.ok((await reader.call('GET', '/api/notifications')).body.every((n: { readAt: string | null }) => n.readAt));

    // Public page for a folder.
    const folder = (await sender.call('POST', '/api/folders', { spaceId: sender.spaceId, title: 'Week 9' })).body;
    await sender.call('PATCH', `/api/folders/${folder.id}`, { notes: 'Session plan', description: 'Feedback' });
    await sender.call('POST', '/api/items', {
      spaceId: sender.spaceId,
      folderId: folder.id,
      kind: 'note',
      notes: 'Handout text',
    });
    const link = (
      await sender.call('POST', '/api/items', {
        spaceId: sender.spaceId,
        folderId: folder.id,
        url: 'https://example.com/',
      })
    ).body;
    await sender.call('PATCH', `/api/items/${link.id}`, { notes: 'private: ask Sam' });
    const shared = (await sender.call('PATCH', `/api/folders/${folder.id}/share`, { enabled: true })).body;
    assert.match(shared.shareToken, /^[\w-]{20,40}$/);
    const publicPage = async (token: string) => {
      const response = await fetch(`${BASE}/api/public/${token}`);
      return {
        status: response.status,
        robots: response.headers.get('x-robots-tag'),
        body: (response.ok ? await response.json() : null) as PublicPage,
      };
    };
    let page = await publicPage(shared.shareToken);
    assert.equal(page.status, 200, 'no sign-in needed');
    assert.match(page.robots!, /noindex/);
    assert.deepEqual(
      [page.body.folder.title, page.body.folder.description, page.body.folder.notes],
      ['Week 9', 'Feedback', null]
    );
    assert.equal(page.body.items.length, 2);
    assert.equal(page.body.items.find((i) => i.kind === 'link')!.notes, '', 'notes on links stay private');
    assert.equal(page.body.items.find((i) => i.kind === 'note')!.notes, 'Handout text');

    await sender.call('PATCH', `/api/folders/${folder.id}/share`, { enabled: true, notes: true });
    page = await publicPage(shared.shareToken);
    assert.equal(page.body.folder.notes!.text, 'Session plan', 'session notes when chosen');
    assert.equal((await reader.call('PATCH', `/api/folders/${folder.id}/share`, { enabled: false })).status, 404);

    await sender.call('PATCH', `/api/folders/${folder.id}/share`, { enabled: false });
    assert.equal((await publicPage(shared.shareToken)).status, 404, 'turning sharing off kills the link');
    const again = (await sender.call('PATCH', `/api/folders/${folder.id}/share`, { enabled: true })).body;
    assert.notEqual(again.shareToken, shared.shareToken, 'turning it back on makes a new link');
    assert.equal((await publicPage('not-a-real-token-at-all-xx')).status, 404);
  });

  test('a shared space outlives its owner’s account, with the longest-standing member as owner', async () => {
    const founder = await signUp('founder');
    const member = await signUp('member');
    const team = (await founder.call('POST', '/api/spaces', { name: 'Department' })).body;
    const invite = (await founder.call('POST', `/api/spaces/${team.id}/invites`, { login: 'member' })).body;
    await member.call('POST', `/api/invites/${invite.id}/accept`);
    assert.equal((await founder.call('DELETE', '/api/me', { password: 'password123' })).status, 204);
    const after = (await member.call('GET', `/api/spaces/${team.id}/members`)).body.members;
    assert.deepEqual(
      after.map((m: { username: string; role: string }) => [m.username, m.role]),
      [['member', 'owner']]
    );
  });

  test('the browser extension connects with a token that saves tabs but cannot manage the account', async () => {
    const { call, user } = await signUp('extension');
    const created = await call('POST', '/api/extension/tokens', { name: 'Chrome on Windows' });
    assert.equal(created.status, 201);
    const { token, info } = created.body;
    assert.match(token, /^lk_/);
    // The extension sends no cookie, and its Origin is chrome-extension://, which the site would refuse.
    const ext = async (method: string, url: string, body?: unknown, key = token) => {
      const response = await fetch(BASE + url, {
        method,
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${key}`,
          origin: 'chrome-extension://abcdefghijklmnop',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    };

    const state = (await ext('GET', '/api/extension/state')).body;
    assert.equal(state.user.username, user.username);
    const spaceId = state.spaces[0].id;

    // A tab group becomes a session folder, in tab order, without duplicates.
    const a = 'https://example.com/one';
    const b = 'https://example.com/two#part';
    const saved = await ext('POST', '/api/extension/tabs', {
      spaceId,
      newFolder: { title: 'Week 1', color: 'blue', sessionDate: '2026-11-03' },
      tabs: [
        { url: a, title: 'One' },
        { url: b, title: 'Two' },
        { url: a, title: 'One again' },
      ],
    });
    assert.equal(saved.status, 201, JSON.stringify(saved.body));
    assert.equal(saved.body.saved, 2);
    const group = (await ext('GET', `/api/extension/folders/${saved.body.folderId}/tabs`)).body;
    assert.deepEqual([group.folder.title, group.folder.color], ['Week 1', 'blue']);
    assert.deepEqual(
      group.tabs.map((tab: { url: string }) => tab.url),
      [a, b]
    );
    const state2 = (await ext('GET', '/api/extension/state')).body;
    assert.equal(state2.folders.find((f: { id: string }) => f.id === saved.body.folderId).sessionDate, '2026-11-03');

    // "Already saved" ignores a trailing slash or #fragment.
    const found = (await ext('GET', `/api/extension/lookup?url=${encodeURIComponent(a + '/')}`)).body.saved;
    assert.deepEqual(
      found.map((hit: { folderId: string }) => hit.folderId),
      [saved.body.folderId]
    );

    // Regular saving works with a token too.
    assert.equal((await ext('POST', '/api/items', { spaceId, kind: 'note', notes: 'From the extension' })).status, 201);

    // But a token can't manage tokens or the account.
    assert.equal((await ext('GET', '/api/extension/tokens')).status, 403);
    assert.equal((await ext('POST', '/api/extension/tokens', { name: 'another' })).status, 403);
    assert.equal(
      (await ext('PATCH', '/api/me/password', { currentPassword: 'x', newPassword: 'y'.repeat(10) })).status,
      403
    );
    assert.equal((await ext('DELETE', '/api/me', { password: 'password123' })).status, 403);
    assert.equal((await ext('GET', '/api/extension/state', undefined, 'lk_not-a-real-token')).status, 401);

    // Someone else sees none of it.
    const other = await signUp('extension_other');
    assert.notEqual((await other.call('GET', `/api/extension/folders/${saved.body.folderId}/tabs`)).status, 200);
    assert.deepEqual((await other.call('GET', `/api/extension/lookup?url=${encodeURIComponent(a)}`)).body.saved, []);

    // Disconnecting the browser stops the token at once.
    assert.deepEqual(
      (await call('GET', '/api/extension/tokens')).body.map((t: { id: string; lastUsedAt: string | null }) => [
        t.id,
        !!t.lastUsedAt,
      ]),
      [[info.id, true]]
    );
    assert.equal((await call('DELETE', `/api/extension/tokens/${info.id}`)).status, 204);
    assert.equal((await ext('GET', '/api/extension/state')).status, 401);
  });

  test('AI: settings with private keys, writing notes, asking about an item, and checked suggestions', async () => {
    // A stand-in for Ollama: lists one model and streams canned replies in the OpenAI format.
    const requests: { system: string; user: string }[] = [];
    const mock = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        if (req.url === '/api/tags') {
          res
            .writeHead(200, { 'content-type': 'application/json' })
            .end(JSON.stringify({ models: [{ name: 'mock' }] }));
          return;
        }
        const body = JSON.parse(raw) as { model: string; messages: { role: string; content: string }[] };
        if (body.model === 'locked') {
          res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'bad key' }));
          return;
        }
        const system = body.messages[0].content;
        requests.push({ system, user: body.messages.map((m) => m.content).join('\n') });
        const reply = system.includes('research librarian')
          ? JSON.stringify([
              { url: 'https://example.com/saved', title: 'Already saved', type: 'article', why: 'x' },
              { url: 'http://127.0.0.1:9/private', title: 'Private', type: 'docs', why: 'x' },
              { url: 'https://linkr-test.invalid/gone', title: 'Made up', type: 'video', why: 'x' },
            ])
          : system.includes('checking a connection')
            ? 'Ready'
            : system.includes('understand one resource')
              ? 'It explains **testing**.'
              : '## Summary\n- Tests catch mistakes';
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        for (const piece of reply.match(/.{1,8}/gs) ?? []) {
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
        }
        res.end('data: [DONE]\n\n');
      });
    });
    await new Promise<void>((resolve) => mock.listen(0, '127.0.0.1', resolve));
    const mockUrl = `http://127.0.0.1:${(mock.address() as { port: number }).port}`;
    try {
      const { call, send, spaceId } = await signUp('ai_user');
      const stream = async (url: string, body: unknown) => {
        const response = await send('POST', url, Buffer.from(JSON.stringify(body)), 'application/json');
        return { status: response.status, text: response.bytes.toString(), body: response.body };
      };

      assert.equal((await call('GET', '/api/ai/settings')).body.enabled, false);
      const note = (await call('POST', '/api/items', { spaceId, kind: 'note', notes: 'Unit tests run fast' })).body;
      const off = await stream('/api/ai/write', { itemId: note.id, instruction: 'Summarise' });
      assert.equal(off.status, 422);
      assert.match(off.body.message, /turned off/);

      // Keys are stored encrypted and only ever shown as a hint.
      const key = 'sk-ant-api03-secretsecretsecret-WXYZ';
      const saved = await call('PUT', '/api/ai/settings', {
        enabled: true,
        provider: 'ollama',
        model: 'mock',
        ollamaUrl: mockUrl,
        keys: { anthropic: key },
      });
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
      assert.equal(saved.body.ready, true);
      assert.match(saved.body.keys.anthropic, /…WXYZ$/);
      assert.ok(!JSON.stringify(saved.body).includes('secretsecret'));
      assert.deepEqual((await call('POST', '/api/ai/models', { provider: 'ollama' })).body.models, [
        { id: 'mock', name: 'mock' },
      ]);
      assert.equal((await call('POST', '/api/ai/test')).body.reply, 'Ready');

      // Writing: streamed text, with the note itself given to the model as source material.
      const written = await stream('/api/ai/write', { itemId: note.id, instruction: 'Summarise what I learned' });
      assert.equal(written.status, 200);
      assert.equal(written.text, '## Summary\n- Tests catch mistakes');
      assert.match(
        requests.at(-1)!.user,
        /<source type="note"[^]*Unit tests run fast[^]*Task: Summarise what I learned/
      );

      // Asking: the conversation is kept, privately, until cleared.
      assert.equal(
        (await stream(`/api/ai/items/${note.id}/ask`, { question: 'What is this?' })).text,
        'It explains **testing**.'
      );
      const chat = (await call('GET', `/api/ai/items/${note.id}/chat`)).body.messages;
      assert.deepEqual(
        chat.map((m: { role: string; content: string }) => [m.role, m.content]),
        [
          ['user', 'What is this?'],
          ['assistant', 'It explains **testing**.'],
        ]
      );
      const other = await signUp('ai_other');
      assert.equal((await other.call('GET', `/api/ai/items/${note.id}/chat`)).status, 404);
      assert.equal((await call('DELETE', `/api/ai/items/${note.id}/chat`)).status, 204);
      assert.deepEqual((await call('GET', `/api/ai/items/${note.id}/chat`)).body.messages, []);

      // Suggestions: what's already saved is skipped, and links that can't be opened are dropped.
      await call('POST', '/api/items', { spaceId, url: 'https://example.com/saved' });
      const found = await call('POST', '/api/ai/suggest', { spaceId, topic: 'software testing' });
      assert.equal(found.status, 200, JSON.stringify(found.body));
      assert.deepEqual(found.body.suggestions, []);
      assert.equal(found.body.dropped, 2);
      assert.equal((await other.call('POST', '/api/ai/suggest', { spaceId, topic: 'testing' })).status, 404);

      // A refused key is a 422 with the provider's reason, never a 401 (which would sign the user out).
      await call('PUT', '/api/ai/settings', { model: 'locked' });
      const refused = await call('POST', '/api/ai/test');
      assert.equal(refused.status, 422);
      assert.match(refused.body.message, /didn’t accept the API key: bad key/);
    } finally {
      mock.close();
    }
  });

  test('connected notes: references, embeds and tags give backlinks; mentions, block search and bookmarks', async () => {
    const { call, spaceId } = await signUp('linker');
    const doc = (blocks: unknown[]) => JSON.stringify({ type: 'blocks', blocks });
    const para = (id: string, content: unknown) => ({ id, type: 'paragraph', props: {}, content, children: [] });
    const target = (await call('POST', '/api/items', { spaceId, kind: 'note', title: 'Closures explained' })).body;
    await call('PATCH', `/api/items/${target.id}`, {
      body: doc([
        {
          id: 'h1',
          type: 'heading',
          props: { level: 2 },
          content: [{ type: 'text', text: 'Closures in loops', styles: {} }],
          children: [],
        },
        para('p1', [{ type: 'text', text: 'A function remembers its scope.', styles: {} }]),
      ]),
      notes: 'Closures in loops',
    });
    const tag = (await call('POST', '/api/tags', { spaceId, title: 'javascript' })).body;
    const source = (await call('POST', '/api/items', { spaceId, kind: 'note', title: 'Week 3 reading' })).body;
    await call('PATCH', `/api/items/${source.id}`, {
      body: doc([
        para('s1', [
          { type: 'text', text: 'See ', styles: {} },
          { type: 'ref', props: { target: `item:${target.id}`, label: 'Closures explained' } },
          { type: 'text', text: ' and ', styles: {} },
          { type: 'tag', props: { tagId: tag.id, label: 'javascript' } },
        ]),
        para('s2', [{ type: 'ref', props: { target: `item:${target.id}#h1`, label: 'Closures in loops' } }]),
        { id: 's3', type: 'blockEmbed', props: { target: `item:${target.id}#h1` }, children: [] },
      ]),
      notes: 'See Closures explained',
    });
    // A folder's session notes mention the title without linking it.
    const folder = (await call('POST', '/api/folders', { spaceId, title: 'Week 3' })).body;
    await call('PATCH', `/api/folders/${folder.id}`, {
      body: doc([para('f1', [{ type: 'text', text: 'Today: closures explained with examples', styles: {} }])]),
      notes: 'Today: closures explained with examples',
    });

    const back = (await call('GET', `/api/notes/item/${target.id}/backlinks`)).body;
    assert.equal(back.links.length, 1);
    assert.equal(back.links[0].title, 'Week 3 reading');
    assert.deepEqual(
      back.links[0].blocks.map((b: { blockId: string; via: string }) => `${b.blockId}:${b.via}`),
      ['s1:ref', 's2:ref', 's3:embed']
    );
    assert.match(back.links[0].blocks[0].text, /See Closures explained and #javascript/);
    assert.deepEqual(
      back.mentions.map((m: { docId: string }) => m.docId),
      [folder.id]
    );

    const found = (await call('GET', `/api/spaces/${spaceId}/blocks?q=closures`)).body.blocks;
    assert.equal(found[0].blockId, 'h1'); // headings first
    assert.equal(found[0].docTitle, 'Closures explained');
    assert.deepEqual(
      (await call('GET', `/api/tags/${tag.id}/notes`)).body.notes.map((n: { docId: string }) => n.docId),
      [source.id]
    );

    // Bookmarks: one per block, listed with their note, private to the space.
    const mark = await call('POST', `/api/spaces/${spaceId}/bookmarks`, {
      docKind: 'item',
      docId: target.id,
      blockId: 'h1',
      label: 'Closures in loops',
    });
    assert.equal(mark.status, 201);
    const again = await call('POST', `/api/spaces/${spaceId}/bookmarks`, {
      docKind: 'item',
      docId: target.id,
      blockId: 'h1',
    });
    assert.equal(again.body.id, mark.body.id);
    const listed = (await call('GET', `/api/spaces/${spaceId}/bookmarks`)).body.bookmarks;
    assert.deepEqual(
      listed.map((b: { label: string; docTitle: string }) => [b.label, b.docTitle]),
      [['Closures in loops', 'Closures explained']]
    );
    const stranger = await signUp('linker_other');
    assert.equal((await stranger.call('GET', `/api/notes/item/${target.id}/backlinks`)).status, 404);
    assert.equal((await stranger.call('GET', `/api/spaces/${spaceId}/bookmarks`)).status, 404);
    assert.equal((await stranger.call('DELETE', `/api/bookmarks/${mark.body.id}`)).status, 404);
    assert.equal((await call('DELETE', `/api/bookmarks/${mark.body.id}`)).status, 204);

    // Editing the linking note updates the index; trashing it hides its links.
    await call('PATCH', `/api/items/${source.id}`, {
      body: doc([para('s1', [{ type: 'ref', props: { target: `item:${target.id}`, label: 'x' } }])]),
      notes: 'x',
    });
    const after = (await call('GET', `/api/notes/item/${target.id}/backlinks`)).body;
    assert.deepEqual(
      after.links[0].blocks.map((b: { blockId: string }) => b.blockId),
      ['s1']
    );
    await call('POST', '/api/items/trash', { ids: [source.id] });
    assert.deepEqual((await call('GET', `/api/notes/item/${target.id}/backlinks`)).body.links, []);
  });

  test('the note index copes with odd bodies, follows run again, the Trash and deleted bookmarked blocks', async () => {
    const { call, spaceId } = await signUp('indexer');
    const doc = (blocks: unknown[]) => JSON.stringify({ type: 'blocks', blocks });
    const para = (id: string, content: unknown) => ({ id, type: 'paragraph', props: {}, content, children: [] });

    // Bodies the server accepts but no editor would write: saving and later writes still work.
    const odd = (await call('POST', '/api/items', { spaceId, kind: 'note', title: 'Odd' })).body;
    let deep: Record<string, unknown> = para('deep', 'bottom');
    for (let i = 0; i < 300; i++) deep = { id: `d${i}`, type: 'paragraph', content: 'x', children: [deep] };
    const oddBody = doc([
      {
        id: 't',
        type: 'table',
        content: { rows: [{}, null, { cells: [null, 'a', { content: [{ type: 'text', text: 'b' }] }] }] },
      },
      { id: 'n', type: 'paragraph', content: [null, 7, { type: 'ref', props: null }, { type: 'tag' }] },
      null,
      'text',
      deep,
    ]);
    assert.equal((await call('PATCH', `/api/items/${odd.id}`, { body: oddBody, notes: 'odd' })).status, 200);
    assert.equal((await call('PATCH', `/api/items/${odd.id}`, { title: 'Odd, renamed' })).status, 200);

    // Run again: links and embeds inside the copied folder point at the copies.
    const week = (await call('POST', '/api/folders', { spaceId, title: 'Week 5', sessionDate: '2026-03-01' })).body;
    const reading = (await call('POST', '/api/items', { spaceId, folderId: week.id, kind: 'note', title: 'Reading' }))
      .body;
    await call('PATCH', `/api/items/${reading.id}`, {
      body: doc([para('r1', [{ type: 'text', text: 'Key idea', styles: {} }])]),
      notes: 'Key idea',
    });
    await call('PATCH', `/api/folders/${week.id}`, {
      body: doc([
        para('w1', [{ type: 'ref', props: { target: `item:${reading.id}`, label: 'Reading' } }]),
        { id: 'w2', type: 'blockEmbed', props: { target: `item:${reading.id}#r1` }, children: [] },
      ]),
      notes: 'Reading',
    });
    const copy = (
      await call('POST', `/api/folders/${week.id}/run-again`, { title: 'Week 5', sessionDate: '2026-09-01' })
    ).body;
    const snap = (await call('GET', `/api/spaces/${spaceId}/snapshot`)).body;
    const copiedReading = snap.items.find(
      (i: { folderId: string; title: string }) => i.folderId === copy.id && i.title === 'Reading'
    );
    const copiedNotes = JSON.parse(snap.folders.find((f: { id: string }) => f.id === copy.id).body);
    assert.equal(copiedNotes.blocks[0].content[0].props.target, `item:${copiedReading.id}`);
    assert.equal(copiedNotes.blocks[1].props.target, `item:${copiedReading.id}#r1`);
    const originalBack = (await call('GET', `/api/notes/item/${reading.id}/backlinks`)).body.links;
    assert.deepEqual(
      originalBack.map((l: { docId: string }) => l.docId),
      [week.id]
    );
    const copyBack = (await call('GET', `/api/notes/item/${copiedReading.id}/backlinks`)).body.links;
    assert.deepEqual(
      copyBack.map((l: { docId: string }) => l.docId),
      [copy.id]
    );

    // Trashing a folder hides the notes inside it from backlinks and block search.
    await call('POST', `/api/folders/${copy.id}/trash`);
    assert.deepEqual((await call('GET', `/api/notes/item/${reading.id}/backlinks`)).body.links.length, 1);
    const found = (await call('GET', `/api/spaces/${spaceId}/blocks?q=key%20idea`)).body.blocks;
    assert.deepEqual(
      found.map((b: { docId: string }) => b.docId),
      [reading.id]
    );

    // A bookmark whose block is deleted drops out of the list.
    await call('POST', `/api/spaces/${spaceId}/bookmarks`, {
      docKind: 'item',
      docId: reading.id,
      blockId: 'r1',
      label: 'Key idea',
    });
    assert.equal((await call('GET', `/api/spaces/${spaceId}/bookmarks`)).body.bookmarks.length, 1);
    await call('PATCH', `/api/items/${reading.id}`, { body: doc([para('r2', 'Other')]), notes: 'Other' });
    assert.equal((await call('GET', `/api/spaces/${spaceId}/bookmarks`)).body.bookmarks.length, 0);
  });

  test('public folder pages keep links inside the folder and make outside links plain', async () => {
    const { call, spaceId } = await signUp('publisher');
    const doc = (blocks: unknown[]) => JSON.stringify({ type: 'blocks', blocks });
    const folder = (await call('POST', '/api/folders', { spaceId, title: 'Open week' })).body;
    const inside = (await call('POST', '/api/items', { spaceId, folderId: folder.id, kind: 'note', title: 'Shared' }))
      .body;
    const secret = (await call('POST', '/api/items', { spaceId, kind: 'note', title: 'Private diary' })).body;
    await call('PATCH', `/api/items/${inside.id}`, {
      body: doc([
        {
          id: 'p1',
          type: 'paragraph',
          props: {},
          content: [
            { type: 'ref', props: { target: `item:${inside.id}`, label: 'Shared' } },
            { type: 'text', text: ' and ', styles: {} },
            { type: 'ref', props: { target: `item:${secret.id}#x`, label: 'My secret plans for Friday' } },
          ],
          children: [],
        },
      ]),
      notes: 'Shared and My secret plans for Friday',
    });
    const token = (await call('PATCH', `/api/folders/${folder.id}/share`, { enabled: true })).body.shareToken;
    const page = (await (await fetch(`${BASE}/api/public/${token}`)).json()) as {
      folder: { id: string };
      items: { id: string; body: string; notes: string }[];
    };
    const note = page.items.find((i) => i.id === inside.id)!;
    assert.equal(page.folder.id, folder.id);
    assert.ok(note.body.includes(`item:${inside.id}`), 'links inside the folder stay');
    assert.ok(!note.body.includes('secret') && !note.body.includes(secret.id), 'outside links leave no trace');
    assert.ok(!note.notes.includes('secret'), 'nor in the plain text');
    assert.match(note.notes, /a private note/);
  });

  test('note history: saves fold into versions, restore is an edit, viewers can only look, trash keeps it', async () => {
    const host = await signUp('historian');
    const viewer = await signUp('historyviewer');
    const team = (await host.call('POST', '/api/spaces', { name: 'History team' })).body;
    const invite = (
      await host.call('POST', `/api/spaces/${team.id}/invites`, { login: 'historyviewer', role: 'viewer' })
    ).body;
    await viewer.call('POST', `/api/invites/${invite.id}/accept`);
    const doc = (text: string) =>
      JSON.stringify({
        type: 'blocks',
        blocks: [{ id: 'p1', type: 'paragraph', props: {}, content: text, children: [] }],
      });
    const note = (await host.call('POST', '/api/items', { spaceId: team.id, kind: 'note', title: 'Draft' })).body;
    const save = (text: string) => host.call('PATCH', `/api/items/${note.id}`, { body: doc(text), notes: text });
    const versions = async () => (await host.call('GET', `/api/notes/item/${note.id}/versions`)).body.versions;

    // Quick saves fold into one version; a title change makes none.
    await save('one');
    await save('one two');
    await host.call('PATCH', `/api/items/${note.id}`, { title: 'Draft, renamed' });
    let list = await versions();
    assert.equal(list.length, 1);
    assert.equal(list[0].preview, 'one two');
    assert.equal(list[0].author.name, 'historian');

    // Once the window has passed, the next save starts a new version.
    await new Promise((resolve) => setTimeout(resolve, 1700));
    await save('one two three');
    list = await versions();
    assert.equal(list.length, 2);
    // A big change always starts one.
    await save('x'.repeat(3000));
    assert.equal((await versions()).length, 3);

    // Restore: refused to viewers, an ordinary synced edit for editors, and the note before it is kept.
    const first = list[1];
    const got = (await viewer.call('GET', `/api/notes/item/${note.id}/versions/${first.id}`)).body;
    assert.equal(JSON.parse(got.body).blocks[0].content, 'one two');
    assert.equal((await viewer.call('POST', `/api/notes/item/${note.id}/versions/${first.id}/restore`)).status, 403);
    const seq = (await host.call('GET', `/api/spaces/${team.id}/snapshot`)).body.seq;
    const restored = await host.call('POST', `/api/notes/item/${note.id}/versions/${first.id}/restore`);
    assert.equal(restored.status, 200);
    const delta = (await host.call('GET', `/api/spaces/${team.id}/changes?since=${seq}`)).body;
    assert.equal(JSON.parse(delta.items[0].body).blocks[0].content, 'one two');
    assert.equal(delta.items[0].notes, 'one two');
    list = await versions();
    assert.equal(list.length, 4);
    assert.deepEqual([list[0].reason, list[0].restoredFrom], ['restore', first.id]);
    assert.equal(list[1].kept, true, 'the note before the restore is kept');
    // The note index follows the restore.
    const found = (await host.call('GET', `/api/spaces/${team.id}/blocks?q=one%20two`)).body.blocks;
    assert.equal(found.length, 1);
    // An edit right after a restore starts a new version rather than changing the restored one.
    await save('after restore');
    assert.equal((await versions()).length, 5);

    // Trash keeps the version it went in with; deleting for good takes the history with it.
    await host.call('POST', '/api/items/trash', { ids: [note.id] });
    assert.equal((await versions())[0].kept, true);
    const stranger = await signUp('historystranger');
    assert.equal((await stranger.call('GET', `/api/notes/item/${note.id}/versions`)).status, 404);
    await host.call('POST', '/api/items/purge', { ids: [note.id] });
    assert.equal((await host.call('GET', `/api/notes/item/${note.id}/versions`)).status, 404);

    // Session notes on folders have history too.
    const folder = (await host.call('POST', '/api/folders', { spaceId: team.id, title: 'Week 1' })).body;
    await host.call('PATCH', `/api/folders/${folder.id}`, { body: doc('plan'), notes: 'plan' });
    assert.equal((await host.call('GET', `/api/notes/folder/${folder.id}/versions`)).body.versions.length, 1);
  });

  test('block properties are saved beside the blocks, indexed, found by query and follow edits', async () => {
    const { call, spaceId } = await signUp('propertied');
    const para = (id: string, text: string) => ({ id, type: 'paragraph', props: {}, content: text, children: [] });
    const note = (await call('POST', '/api/items', { spaceId, kind: 'note', title: 'Tasks' })).body;
    const save = (blocks: unknown[], attrs?: unknown) =>
      call('PATCH', `/api/items/${note.id}`, { body: JSON.stringify({ type: 'blocks', blocks, attrs }), notes: 'x' });
    const query = async (q: string) => (await call('GET', `/api/spaces/${spaceId}/block-properties?${q}`)).body;

    // Odd values are skipped; properties of blocks that aren't in the note are ignored.
    await save([para('a', 'Write the plan'), para('b', 'Book the room')], {
      a: { status: 'done', due: 'Friday' },
      b: { status: 'todo', bad: { nested: true }, '  ': 'blank key' },
      gone: { status: 'done' },
    });
    const found = (await query('attr=status:done')).blocks;
    assert.deepEqual(
      found.map((b: { blockId: string }) => b.blockId),
      ['a']
    );
    assert.deepEqual(found[0].attrs, { status: 'done', due: 'Friday' });
    assert.equal(found[0].docTitle, 'Tasks');
    assert.equal((await query('key=status')).blocks.length, 2);
    const keys = (await query('')).keys;
    assert.deepEqual(
      keys.map((k: { key: string; count: number }) => [k.key, k.count]),
      [
        ['status', 2],
        ['due', 1],
      ]
    );

    // Edits that keep the properties keep them; changing or dropping them follows.
    await save([para('a', 'Write the plan, again'), para('b', 'Book the room')], {
      a: { status: 'done', due: 'Friday' },
      b: { status: 'done' },
    });
    assert.equal((await query('attr=status:done')).blocks.length, 2);
    await save([para('b', 'Book the room')], { b: { status: 'done' } });
    assert.equal((await query('attr=status:done')).blocks.length, 1);
    await save([para('b', 'Book the room')]);
    assert.equal((await query('key=status')).blocks.length, 0);

    // Notes in the Trash aren't found.
    await save([para('b', 'Book the room')], { b: { status: 'done' } });
    await call('POST', '/api/items/trash', { ids: [note.id] });
    assert.equal((await query('key=status')).blocks.length, 0);
  });

  test('the graph shows notes and their links, leaves out the Trash, and narrows to a neighbourhood', async () => {
    const { call, spaceId } = await signUp('grapher');
    const doc = (blocks: unknown[]) => JSON.stringify({ type: 'blocks', blocks });
    const ref = (target: string, label: string) => ({ type: 'ref', props: { target, label } });
    const note = async (title: string, content: unknown[] = [], folderId: string | null = null) => {
      const item = (await call('POST', '/api/items', { spaceId, folderId, kind: 'note', title })).body;
      if (content.length) {
        await call('PATCH', `/api/items/${item.id}`, {
          body: doc([{ id: `${title}-1`.replace(/\W/g, ''), type: 'paragraph', props: {}, content, children: [] }]),
          notes: title,
        });
      }
      return item;
    };
    const tag = (await call('POST', '/api/tags', { spaceId, title: 'ideas' })).body;
    const d = await note('D');
    const c = await note('C', [ref(`item:${d.id}`, 'D')]);
    const b = await note('B', [ref(`item:${c.id}`, 'C'), ref(`item:${c.id}#C1`, 'C again')]);
    const a = await note('A', [
      ref(`item:${b.id}`, 'B'),
      ref('item:missingnote', 'Nowhere'),
      { type: 'tag', props: { tagId: tag.id, label: 'ideas' } },
    ]);
    const lonely = await note('Lonely');
    // A link item isn't a point unless something links to it.
    await call('POST', '/api/items', { spaceId, url: 'https://example.com/unlinked' });
    const week = (await call('POST', '/api/folders', { spaceId, title: 'Week 1' })).body;
    await call('PATCH', `/api/folders/${week.id}`, {
      body: doc([{ id: 'w1', type: 'paragraph', props: {}, content: [ref(`item:${a.id}`, 'A')], children: [] }]),
      notes: 'A',
    });
    const binned = (await call('POST', '/api/folders', { spaceId, title: 'Old' })).body;
    const old = await note('Old note', [ref(`item:${a.id}`, 'A')], binned.id);

    type Graph = {
      nodes: { id: string; kind: string; title: string }[];
      edges: { source: string; target: string; count: number }[];
    };
    const graph = async (query = '') => (await call('GET', `/api/spaces/${spaceId}/graph${query}`)).body as Graph;
    const ids = (g: Graph) => g.nodes.map((n) => n.id).sort();
    let full = await graph();
    assert.deepEqual(
      ids(full),
      [a, b, c, d, lonely, old]
        .map((n) => `item:${n.id}`)
        .concat(`folder:${week.id}`, `tag:${tag.id}`)
        .sort()
    );
    const edge = (from: string, to: string) => full.edges.find((e) => e.source === from && e.target === to);
    assert.equal(edge(`item:${b.id}`, `item:${c.id}`)?.count, 2, 'a note and one of its blocks make one line');
    assert.ok(edge(`item:${a.id}`, `tag:${tag.id}`));
    assert.ok(edge(`folder:${week.id}`, `item:${a.id}`));
    assert.ok(!full.edges.some((e) => e.target.includes('missingnote')), 'links to nothing are left out');

    // The Trash: a trashed folder takes its notes (and their lines) with it, as does a trashed note.
    await call('POST', `/api/folders/${binned.id}/trash`);
    await call('POST', '/api/items/trash', { ids: [d.id] });
    full = await graph();
    assert.ok(!ids(full).includes(`item:${old.id}`) && !ids(full).includes(`item:${d.id}`));
    assert.ok(!full.edges.some((e) => e.source === `item:${old.id}` || e.target === `item:${d.id}`));

    // A neighbourhood: one hop from B is A and C; two hops adds the folder.
    const local = await graph(`?center=item:${b.id}`);
    assert.deepEqual(ids(local), [`item:${a.id}`, `item:${b.id}`, `item:${c.id}`, `tag:${tag.id}`].sort());
    const wider = await graph(`?center=item:${b.id}&depth=2`);
    assert.ok(ids(wider).includes(`folder:${week.id}`));
    assert.deepEqual(ids(await graph(`?center=item:${lonely.id}`)), [`item:${lonely.id}`]);

    // Only members see it.
    const other = await signUp('graphpeeker');
    assert.equal((await other.call('GET', `/api/spaces/${spaceId}/graph`)).status, 404);
  });

  test('a Markdown import arrives in batches of folders and notes, with links and tags', async () => {
    const { call, spaceId } = await signUp('vaultimporter');
    const doc = (blocks: unknown[]) => JSON.stringify({ type: 'blocks', blocks });
    const dest = (await call('POST', '/api/folders', { spaceId, title: 'Imports' })).body;
    const tag = (await call('POST', '/api/tags', { spaceId, id: 'tagFromVault1', title: 'project' })).body;
    const first = await call('POST', `/api/spaces/${spaceId}/import/notes`, {
      folders: [
        { id: 'vaultRoot00001', parentId: dest.id, title: 'My vault' },
        { id: 'vaultDaily0001', parentId: 'vaultRoot00001', title: 'Daily' },
      ],
      notes: [
        {
          id: 'vaultNoteA0001',
          folderId: 'vaultRoot00001',
          title: 'Alpha',
          body: doc([
            {
              id: 'a1',
              type: 'paragraph',
              props: {},
              content: [
                { type: 'ref', props: { target: 'item:vaultNoteB0001', label: 'Beta' } },
                { type: 'tag', props: { tagId: tag.id, label: 'project' } },
              ],
              children: [],
            },
          ]),
          notes: 'Beta #project',
          tagIds: [tag.id],
          createdAt: '2024-01-02T03:04:05.000Z',
        },
      ],
    });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    // The note it links to comes in a later batch; the link counts once it's there.
    const second = await call('POST', `/api/spaces/${spaceId}/import/notes`, {
      notes: [
        { id: 'vaultNoteB0001', folderId: 'vaultDaily0001', title: 'Beta', body: doc([]), notes: '' },
        { id: 'vaultNoteC0001', folderId: 'vaultDaily0001', title: 'Gamma', body: doc([]), notes: '' },
      ],
    });
    assert.deepEqual(second.body, { folders: 0, notes: 2 });
    const snap = (await call('GET', `/api/spaces/${spaceId}/snapshot`)).body;
    const alpha = snap.items.find((i: { id: string }) => i.id === 'vaultNoteA0001');
    assert.deepEqual(
      [alpha.kind, alpha.folderId, alpha.createdAt, alpha.tagIds],
      ['note', 'vaultRoot00001', '2024-01-02T03:04:05.000Z', [tag.id]]
    );
    const daily = snap.items
      .filter((i: { folderId: string }) => i.folderId === 'vaultDaily0001')
      .sort((x: { position: string }, y: { position: string }) => (x.position < y.position ? -1 : 1));
    assert.deepEqual(
      daily.map((i: { title: string }) => i.title),
      ['Beta', 'Gamma'],
      'kept in the order sent'
    );
    assert.equal(snap.folders.find((f: { id: string }) => f.id === 'vaultDaily0001').parentId, 'vaultRoot00001');
    const back = (await call('GET', '/api/notes/item/vaultNoteB0001/backlinks')).body.links;
    assert.deepEqual(
      back.map((l: { docId: string }) => l.docId),
      ['vaultNoteA0001']
    );

    // Sending a note twice, unknown folders or tags, bodies that aren't notes, and other people's
    // spaces are all refused.
    const send = (notes: unknown[]) => call('POST', `/api/spaces/${spaceId}/import/notes`, { notes });
    const note = (id: string, extra: Record<string, unknown> = {}) => ({
      id,
      folderId: null,
      title: id,
      body: doc([]),
      notes: '',
      ...extra,
    });
    assert.equal((await send([note('vaultNoteC0001')])).status, 409);
    assert.equal((await send([note('vaultNoteD0001', { folderId: 'nowhere' })])).status, 422);
    assert.equal((await send([note('vaultNoteE0001', { tagIds: ['notatag'] })])).status, 422);
    assert.equal((await send([note('vaultNoteF0001', { body: 'hello' })])).status, 422);
    assert.equal((await send([note('vaultNoteG0001'), note('vaultNoteG0001')])).status, 422);
    const stranger = await signUp('importpeeker');
    assert.equal((await stranger.call('POST', `/api/spaces/${spaceId}/import/notes`, { notes: [] })).status, 404);
  });

  test('an uploaded file can be replaced with a new version, by editors only', async () => {
    const { send, call, spaceId } = await signUp('replacer');
    const up = await send(
      'POST',
      `/api/items/upload?spaceId=${spaceId}&name=plan.md`,
      Buffer.from('# Plan'),
      'text/markdown'
    );
    assert.equal(up.status, 201);
    const oldFile = up.body.file.id;
    const put = await send(
      'PUT',
      `/api/items/${up.body.id}/file?name=plan.md`,
      Buffer.from('# Plan, edited'),
      'text/markdown'
    );
    assert.equal(put.status, 200, JSON.stringify(put.body));
    assert.notEqual(put.body.file.id, oldFile);
    assert.equal(put.body.file.size, 14);
    assert.equal((await send('GET', `/api/files/${put.body.file.id}`)).bytes.toString(), '# Plan, edited');
    // The old version is kept as an earlier version, still downloadable.
    assert.equal((await send('GET', `/api/files/${oldFile}`)).bytes.toString(), '# Plan', 'the old version is kept');
    const versions = (await call('GET', `/api/items/${up.body.id}/file/versions`)).body;
    assert.deepEqual(
      versions.map((v: { id: string; name: string }) => [v.id, v.name]),
      [[oldFile, 'plan.md']]
    );
    // Only the last few are kept.
    for (let round = 0; round < 6; round++) {
      const next = await send(
        'PUT',
        `/api/items/${up.body.id}/file?name=plan.md`,
        Buffer.from(`v${round}`),
        'text/markdown'
      );
      assert.equal(next.status, 200);
    }
    const kept = (await call('GET', `/api/items/${up.body.id}/file/versions`)).body;
    assert.equal(kept.length, 5);
    assert.ok(!kept.some((v: { id: string }) => v.id === oldFile), 'the oldest version went');
    assert.equal((await send('GET', `/api/files/${oldFile}`)).status, 404);
    // Items say who added them.
    assert.equal(typeof put.body.createdBy, 'string');
    const note = (await call('POST', '/api/items', { spaceId, kind: 'note', title: 'Not a file' })).body;
    assert.equal(
      (await send('PUT', `/api/items/${note.id}/file?name=x.md`, Buffer.from('x'), 'text/markdown')).status,
      422
    );
    assert.equal(
      (await send('PUT', `/api/items/${up.body.id}/file?name=x.md`, Buffer.alloc(0), 'text/markdown')).status,
      422
    );
    const stranger = await signUp('replacepeeker');
    assert.equal(
      (await stranger.send('PUT', `/api/items/${up.body.id}/file?name=x.md`, Buffer.from('x'), 'text/markdown')).status,
      404
    );
  });

  test('PDFs: text read after upload, searchable, highlighted by page; transcripts kept and searchable', async () => {
    const host = await signUp('pdf_host');
    const guest = await signUp('pdf_guest');
    const team = (await host.call('POST', '/api/spaces', { name: 'Reading group' })).body;
    const invite = (await host.call('POST', `/api/spaces/${team.id}/invites`, { login: 'pdf_guest', role: 'viewer' }))
      .body;
    await guest.call('POST', `/api/invites/${invite.id}/accept`);
    const bytes = makePdf([['Cognitive load theory'], ['Worked examples reduce extraneous load for novices']]);
    const uploaded = await host.send(
      'POST',
      `/api/items/upload?spaceId=${team.id}&name=${encodeURIComponent('Load.pdf')}`,
      bytes,
      'application/pdf'
    );
    assert.equal(uploaded.status, 201);
    const item = uploaded.body;

    // Read in the background after upload; ?wait reads it now if it hasn't been yet.
    const text = (await host.call('GET', `/api/items/${item.id}/text?wait`)).body;
    assert.deepEqual([text.status, text.pages], ['ready', 2]);
    assert.ok(text.words >= 8);
    const pdf = await host.send('GET', `/api/items/${item.id}/pdf`);
    assert.equal(pdf.status, 200);
    assert.ok(pdf.bytes.equals(bytes));
    const hits = (await host.call('GET', `/api/spaces/${team.id}/search?q=extraneous`)).body.hits;
    assert.deepEqual(
      hits.map((h: { id: string; field: string }) => [h.id, h.field]),
      [[item.id, 'page']]
    );

    const rects = [{ page: 2, x: 0.1, y: 0.08, w: 0.5, h: 0.02 }];
    const mark = { itemId: item.id, quote: 'Worked examples', suffix: ' reduce', start: 0, page: 2, rects };
    assert.equal((await guest.call('POST', '/api/highlights', mark)).status, 403, 'viewers can’t highlight');
    assert.equal((await host.call('POST', '/api/highlights', { ...mark, rects: [] })).status, 422);
    const created = await host.call('POST', '/api/highlights', { ...mark, comment: 'Use in week 4' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.deepEqual([created.body.page, created.body.rects], [2, rects]);
    const seen = (await guest.call('GET', `/api/spaces/${team.id}/snapshot`)).body.highlights;
    assert.deepEqual(
      seen.map((h: { id: string; page: number }) => [h.id, h.page]),
      [[created.body.id, 2]],
      'viewers can read them'
    );
    assert.equal((await guest.call('DELETE', `/api/highlights/${created.body.id}`)).status, 403);
    assert.equal((await host.call('DELETE', `/api/highlights/${created.body.id}`)).status, 204);

    // Transcripts: saved ones are served without asking YouTube (seeded here; tests stay offline).
    const video = (await host.call('POST', '/api/items', { spaceId: team.id, url: 'https://youtu.be/dQw4w9WgXcQ' }))
      .body;
    const sqlite = new Database(path.join(dataDir, 'linkr.db'));
    sqlite
      .prepare(
        `INSERT INTO item_texts (item_id, source, ref, status, text, data, updated_at)
         VALUES (?, 'transcript', 'dQw4w9WgXcQ', 'ready', ?, ?, ?)`
      )
      .run(
        video.id,
        '[0:00] Desirable difficulties make learning stick',
        JSON.stringify({
          language: 'en',
          languageName: 'English',
          auto: false,
          segments: [{ start: 0, dur: 3, text: 'Desirable difficulties make learning stick' }],
        }),
        new Date().toISOString()
      );
    sqlite.close();
    const transcript = (await guest.call('GET', `/api/items/${video.id}/transcript`)).body;
    assert.deepEqual(
      [transcript.status, transcript.segments[0].text],
      ['ready', 'Desirable difficulties make learning stick']
    );
    const found = (await host.call('GET', `/api/spaces/${team.id}/search?q=desirable difficulties`)).body.hits;
    assert.deepEqual(
      found.map((h: { id: string; field: string }) => [h.id, h.field]),
      [[video.id, 'transcript']]
    );
    assert.equal((await host.call('GET', `/api/items/${item.id}/transcript`)).status, 422);
  });

  test('deleting an account removes its Personal space and everything in it', async () => {
    const { call, spaceId } = await signUp('leaver');
    await call('POST', '/api/items', { spaceId, kind: 'note', notes: 'bye' });
    assert.equal((await call('DELETE', '/api/me', { password: 'wrong-password' })).status, 400);
    assert.equal((await call('DELETE', '/api/me', { password: 'password123' })).status, 204);
    const again = await signUp('checker');
    assert.equal((await again.call('GET', `/api/spaces/${spaceId}/snapshot`)).status, 404);
  });
});

async function loginCookie(name: string) {
  const response = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ login: name, password: 'password123' }),
  });
  return response.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
}

describe('Sign-in lockout', () => {
  test('locks an account after five wrong passwords, from any address', async () => {
    await signUp('lockme');
    const attempt = (password: string, n: number) =>
      fetch(`${BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': `198.51.100.${n}` },
        body: JSON.stringify({ login: 'lockme', password }),
      });
    for (let n = 1; n <= 5; n++) assert.equal((await attempt('wrong-password', n)).status, 401);
    // Locked now, even with the right password from a fresh address.
    const locked = await attempt('password123', 50);
    assert.equal(locked.status, 429);
    assert.match(((await locked.json()) as { message: string }).message, /Too many wrong passwords/);
    const info = (await (await fetch(`${BASE}/api/app-info`)).json()) as { google: boolean };
    assert.equal(info.google, false);
  });
});

describe('To-do', () => {
  test('lists and tasks sync, link only within the space, and keep tasks when a list goes', async () => {
    const a = await signUp('todoer');
    const other = await signUp('todoother');
    const before = (await a.call('GET', `/api/spaces/${a.spaceId}/snapshot`)).body.seq as number;
    const list = await a.call('POST', '/api/task-lists', { spaceId: a.spaceId, title: 'Office' });
    assert.equal(list.status, 201);
    const note = await a.call('POST', '/api/items', { spaceId: a.spaceId, kind: 'note', title: 'Plan' });
    const task = await a.call('POST', '/api/tasks', {
      spaceId: a.spaceId,
      title: 'Send slides',
      listId: list.body.id,
      priority: 1,
      dueDate: '2026-12-09',
      dueTime: '09:30',
      estimate: 15,
      links: [`item:${note.body.id}`],
      source: `item:${note.body.id}`,
    });
    assert.equal(task.status, 201, JSON.stringify(task.body));
    assert.equal(task.body.priority, 1);

    // A link to something in another space is refused, and so is someone else's task.
    const foreign = await other.call('POST', '/api/items', { spaceId: other.spaceId, kind: 'note', title: 'Theirs' });
    const bad = await a.call('POST', '/api/tasks', {
      spaceId: a.spaceId,
      title: 'Bad link',
      links: [`item:${foreign.body.id}`],
    });
    assert.equal(bad.status, 422);
    assert.ok(
      [403, 404].includes((await other.call('PATCH', `/api/tasks/${task.body.id}`, { title: 'Mine now' })).status)
    );

    const done = await a.call('PATCH', `/api/tasks/${task.body.id}`, { done: true });
    assert.ok(done.body.doneAt);
    const changes = await a.call('GET', `/api/spaces/${a.spaceId}/changes?since=${before}`);
    assert.equal(changes.body.tasks.length, 1);
    assert.equal(changes.body.taskLists.length, 1);

    // Deleting the list moves its task to the Inbox.
    assert.equal((await a.call('DELETE', `/api/task-lists/${list.body.id}`)).status, 204);
    const snap = await a.call('GET', `/api/spaces/${a.spaceId}/snapshot`);
    assert.equal(snap.body.taskLists.length, 0);
    assert.equal(snap.body.tasks[0].listId, null);

    const prefs = await a.call('PATCH', '/api/me/prefs', { todo: { capacity: 360, quick: 5 } });
    assert.equal(prefs.body.todo.capacity, 360);
  });
});

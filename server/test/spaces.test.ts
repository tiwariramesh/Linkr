// End-to-end API tests: starts a real server on a throwaway database and talks to it over HTTP.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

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

type Row = { id: string; title?: string; folderId?: string | null; parentId?: string | null; tagIds?: string[] };

describe('Personal and Shared spaces', () => {
  test('several Personal spaces; the first stays; personal spaces refuse invites', async () => {
    const pat = await signUp('pat');
    assert.equal(pat.spaces[0].primary, true);
    const research = (await pat.call('POST', '/api/spaces', { name: 'Research', kind: 'personal' })).body;
    assert.deepEqual([research.kind, research.primary], ['personal', false]);
    const shared = (await pat.call('POST', '/api/spaces', { name: 'Club', kind: 'shared' })).body;
    assert.equal(shared.kind, 'team');
    await signUp('quinn');
    const refused = await pat.call('POST', `/api/spaces/${research.id}/invites`, { login: 'quinn' });
    assert.equal(refused.status, 422);
    assert.match(JSON.stringify(refused.body), /Personal space/);
    assert.equal((await pat.call('DELETE', `/api/spaces/${pat.spaceId}`)).status, 422);
    assert.equal((await pat.call('DELETE', `/api/spaces/${research.id}`)).status, 204);
    const me = (await pat.call('GET', '/api/me')).body;
    assert.equal(me.spaces.find((s: Row) => s.id === shared.id).memberCount, 1);
  });

  test('changing type: Personal to Shared allows invites; Shared to Personal removes people and invites', async () => {
    const olga = await signUp('olga');
    const mia = await signUp('mia');
    await signUp('ned');
    const space = (await olga.call('POST', '/api/spaces', { name: 'Notes', kind: 'personal' })).body;
    assert.equal((await mia.call('POST', `/api/spaces/${space.id}/kind`, { kind: 'shared' })).status, 404);
    assert.equal((await olga.call('POST', `/api/spaces/${space.id}/kind`, { kind: 'shared' })).body.space.kind, 'team');
    const invite = (await olga.call('POST', `/api/spaces/${space.id}/invites`, { login: 'mia' })).body;
    await mia.call('POST', `/api/invites/${invite.id}/accept`);
    await olga.call('POST', `/api/spaces/${space.id}/invites`, { login: 'ned' });
    // Editors can't change the type.
    assert.equal((await mia.call('POST', `/api/spaces/${space.id}/kind`, { kind: 'personal' })).status, 403);
    const made = (await olga.call('POST', `/api/spaces/${space.id}/kind`, { kind: 'personal' })).body;
    assert.deepEqual([made.space.kind, made.removed, made.cancelled], ['personal', 1, 1]);
    assert.equal((await mia.call('GET', `/api/spaces/${space.id}/snapshot`)).status, 404);
    const members = (await olga.call('GET', `/api/spaces/${space.id}/members`)).body;
    assert.deepEqual([members.members.length, members.invites.length], [1, 0]);
  });

  test('moving a folder and items to another space: rights, tags, files and sync', async () => {
    const ivy = await signUp('ivy');
    const jon = await signUp('jon');
    const team = (await ivy.call('POST', '/api/spaces', { name: 'Lab', kind: 'shared' })).body;
    const invite = (await ivy.call('POST', `/api/spaces/${team.id}/invites`, { login: 'jon', role: 'viewer' })).body;
    await jon.call('POST', `/api/invites/${invite.id}/accept`);
    const from = ivy.spaceId;
    const seqBefore = (await ivy.call('GET', `/api/spaces/${from}/snapshot`)).body.seq;
    const teamSeq = (await ivy.call('GET', `/api/spaces/${team.id}/snapshot`)).body.seq;

    const exam = (await ivy.call('POST', '/api/tags', { spaceId: from, title: 'Exam' })).body;
    const fresh = (await ivy.call('POST', '/api/tags', { spaceId: from, title: 'Fresh' })).body;
    await ivy.call('POST', '/api/tags', { spaceId: team.id, title: 'exam' });
    const folder = (await ivy.call('POST', '/api/folders', { spaceId: from, title: 'Thesis' })).body;
    const sub = (await ivy.call('POST', '/api/folders', { spaceId: from, title: 'Ch 1', parentId: folder.id })).body;
    const note = (
      await ivy.call('POST', '/api/items', {
        spaceId: from,
        kind: 'note',
        notes: 'x',
        folderId: sub.id,
        tagIds: [exam.id, fresh.id],
      })
    ).body;
    const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(2000, 65)]);
    const upload = await ivy.send(
      'POST',
      `/api/items/upload?spaceId=${from}&name=a.pdf&folderId=${folder.id}`,
      pdf,
      'application/pdf'
    );
    const file = upload.body;
    const loose = (await ivy.call('POST', '/api/items', { spaceId: from, kind: 'note', notes: 'loose' })).body;

    // Moving needs editing rights in both spaces.
    assert.equal((await jon.call('POST', '/api/move-to-space', { spaceId: from, folderIds: [folder.id] })).status, 404);
    assert.equal((await jon.call('POST', '/api/move-to-space', { spaceId: team.id, itemIds: [loose.id] })).status, 403);
    const moved = await ivy.call('POST', '/api/move-to-space', {
      spaceId: team.id,
      folderIds: [folder.id],
      itemIds: [loose.id, note.id],
    });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    assert.deepEqual([moved.body.folders, moved.body.items, moved.body.tagsCreated], [2, 3, 1]);

    const source = (await ivy.call('GET', `/api/spaces/${from}/snapshot`)).body;
    assert.equal(
      source.folders.some((f: Row) => f.id === folder.id),
      false
    );
    assert.equal(
      source.items.some((i: Row) => [note.id, loose.id, file.id].includes(i.id)),
      false
    );
    const gone = (await ivy.call('GET', `/api/spaces/${from}/changes?since=${seqBefore}`)).body;
    assert.ok(gone.deleted.folders.includes(folder.id) && gone.deleted.items.includes(note.id));

    const dest = (await jon.call('GET', `/api/spaces/${team.id}/snapshot`)).body;
    const movedNote = dest.items.find((i: Row) => i.id === note.id);
    assert.equal(movedNote.folderId, sub.id);
    const titles = movedNote.tagIds.map((id: string) => dest.tags.find((t: Row) => t.id === id).title).sort();
    assert.deepEqual(titles, ['Fresh', 'exam']);
    assert.equal(dest.items.find((i: Row) => i.id === loose.id).folderId, null);
    assert.equal(dest.folders.find((f: Row) => f.id === folder.id).parentId, null);
    const arrived = (await jon.call('GET', `/api/spaces/${team.id}/changes?since=${teamSeq}`)).body;
    assert.ok(arrived.folders.some((f: Row) => f.id === sub.id));
    // The file comes along: Jon, in the new space, can read it.
    const served = await jon.send('GET', `/api/files/${file.file.id}`);
    assert.equal(served.status, 200);
    assert.equal(served.bytes.length, pdf.length);

    // And back again; something in the Trash must be restored first.
    await ivy.call('POST', `/api/items/trash`, { ids: [loose.id] });
    assert.equal((await ivy.call('POST', '/api/move-to-space', { spaceId: from, itemIds: [loose.id] })).status, 422);
    const back = await ivy.call('POST', '/api/move-to-space', { spaceId: from, itemIds: [note.id] });
    assert.equal(back.status, 200);
    const home = (await ivy.call('GET', `/api/spaces/${from}/snapshot`)).body;
    const returned = home.items.find((i: Row) => i.id === note.id);
    assert.equal(returned.folderId, null);
    assert.equal(returned.tagIds.length, 2);
  });
});

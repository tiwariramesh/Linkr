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

type TaskRow = { id: string; title: string; listId: string | null; doneAt: string | null; dueTime: string | null };

describe('Profile', () => {
  test('a display name can be set and is checked', async () => {
    const zed = await signUp('zed');
    assert.equal(zed.user.name, 'zed');
    const saved = await zed.call('PATCH', '/api/me/name', { name: '  Zed Ali ' });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal((await zed.call('GET', '/api/me')).body.user.name, 'Zed Ali');
    assert.equal((await zed.call('PATCH', '/api/me/name', { name: '   ' })).status, 422);
  });
});

describe('To-do: tasks and lists', () => {
  test('a task is made, edited, ticked and deleted, and syncs to other devices', async () => {
    const tia = await signUp('tia');
    const before = (await tia.call('GET', `/api/spaces/${tia.spaceId}/snapshot`)).body;
    assert.deepEqual([before.tasks, before.taskLists], [[], []]);

    const list = (
      await tia.call('POST', '/api/task-lists', { spaceId: tia.spaceId, title: 'Kyoto trip', color: 'orange' })
    ).body;
    const made = await tia.call('POST', '/api/tasks', {
      spaceId: tia.spaceId,
      title: '  Book the ryokan ',
      listId: list.id,
      priority: 2,
      dueDate: '2026-12-14',
      dueTime: '09:30',
      estimate: 20,
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal(made.body.title, 'Book the ryokan');
    assert.equal(made.body.doneAt, null);

    const done = (await tia.call('PATCH', `/api/tasks/${made.body.id}`, { done: true })).body;
    assert.ok(done.doneAt);
    // Ticking again keeps the first time; unticking clears it.
    assert.equal((await tia.call('PATCH', `/api/tasks/${made.body.id}`, { done: true })).body.doneAt, done.doneAt);
    assert.equal((await tia.call('PATCH', `/api/tasks/${made.body.id}`, { done: false })).body.doneAt, null);
    // Clearing the day clears its time.
    const undated = (await tia.call('PATCH', `/api/tasks/${made.body.id}`, { dueDate: null })).body;
    assert.deepEqual([undated.dueDate, undated.dueTime], [null, null]);

    const changes = (await tia.call('GET', `/api/spaces/${tia.spaceId}/changes?since=${before.seq}`)).body;
    assert.deepEqual(
      changes.tasks.map((t: TaskRow) => t.id),
      [made.body.id]
    );
    assert.equal(changes.taskLists[0].title, 'Kyoto trip');

    assert.equal((await tia.call('DELETE', `/api/tasks/${made.body.id}`)).status, 204);
    const after = (await tia.call('GET', `/api/spaces/${tia.spaceId}/changes?since=${changes.seq}`)).body;
    assert.deepEqual(after.deleted.tasks, [made.body.id]);
  });

  test('a task keeps a checklist, a repeat rule, links to notes and the note it came from', async () => {
    const ivy = await signUp('ivy');
    const folder = (await ivy.call('POST', '/api/folders', { spaceId: ivy.spaceId, title: 'Week 3', parentId: null }))
      .body;
    const note = (await ivy.call('POST', '/api/items', { spaceId: ivy.spaceId, kind: 'note', title: 'Plan' })).body;
    const made = await ivy.call('POST', '/api/tasks', {
      spaceId: ivy.spaceId,
      title: 'Water the plants',
      dueDate: '2026-12-14',
      repeat: 'weekly',
      checklist: [{ id: 'a1', text: 'Kitchen', done: false }],
      links: [`folder:${folder.id}`, `item:${note.id}#blk`, `folder:${folder.id}`],
      source: `item:${note.id}`,
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal(made.body.repeat, 'weekly');
    assert.deepEqual(made.body.checklist, [{ id: 'a1', text: 'Kitchen', done: false }]);
    // Repeated links are kept once.
    assert.deepEqual(made.body.links, [`folder:${folder.id}`, `item:${note.id}#blk`]);
    assert.equal(made.body.source, `item:${note.id}`);

    const plain = (await ivy.call('POST', '/api/tasks', { spaceId: ivy.spaceId, title: 'Plain' })).body;
    assert.deepEqual([plain.checklist, plain.repeat, plain.links, plain.source], [[], null, [], null]);

    const edited = (
      await ivy.call('PATCH', `/api/tasks/${made.body.id}`, {
        checklist: [{ id: 'a1', text: 'Kitchen', done: true }],
        repeat: null,
        links: [],
      })
    ).body;
    assert.deepEqual([edited.checklist[0].done, edited.repeat, edited.links], [true, null, []]);

    assert.equal((await ivy.call('PATCH', `/api/tasks/${made.body.id}`, { repeat: 'days:3' })).body.repeat, 'days:3');
    assert.equal((await ivy.call('PATCH', `/api/tasks/${made.body.id}`, { repeat: 'weeks:2' })).body.repeat, 'weeks:2');
    for (const bad of [
      { repeat: 'days:1' },
      { repeat: 'days:100' },
      { repeat: 'hourly' },
      { links: ['https://example.com'] },
      { checklist: [{ id: 'has space', text: 'x', done: false }] },
      { source: 'note:1' },
    ]) {
      assert.equal((await ivy.call('PATCH', `/api/tasks/${made.body.id}`, bad)).status, 422, JSON.stringify(bad));
    }
    const snapshot = (await ivy.call('GET', `/api/spaces/${ivy.spaceId}/snapshot`)).body;
    assert.equal(snapshot.tasks.find((t: TaskRow) => t.id === made.body.id).source, `item:${note.id}`);
    // Links stay inside the space: someone else's note, or one that doesn't exist, is refused.
    const other = await signUp('ivyother');
    const theirs = (await other.call('POST', '/api/items', { spaceId: other.spaceId, kind: 'note', title: 'Theirs' }))
      .body;
    for (const links of [[`item:${theirs.id}`], ['folder:nothere']]) {
      assert.equal((await ivy.call('PATCH', `/api/tasks/${made.body.id}`, { links })).status, 422);
    }
    assert.equal(
      (await ivy.call('POST', '/api/tasks', { spaceId: ivy.spaceId, title: 'x', source: `item:${theirs.id}` })).status,
      422
    );
  });

  test('a task keeps an activity log and counts focus time', async () => {
    const ada = await signUp('ada');
    const list = (await ada.call('POST', '/api/task-lists', { spaceId: ada.spaceId, title: 'Errands' })).body;
    const task = (
      await ada.call('POST', '/api/tasks', {
        spaceId: ada.spaceId,
        title: 'Plan the trip',
        dueDate: '2026-12-14',
        checklist: [{ id: 's1', text: 'Book trains', done: false }],
      })
    ).body;
    assert.equal(task.spent, 0);
    await ada.call('PATCH', `/api/tasks/${task.id}`, {
      title: 'Plan the Kyoto trip',
      dueDate: '2026-12-15',
      priority: 2,
      listId: list.id,
      checklist: [{ id: 's1', text: 'Book trains', done: true }],
      notes: 'Notes are not news',
    });
    await ada.call('PATCH', `/api/tasks/${task.id}`, { done: true });
    const focused = await ada.call('POST', `/api/tasks/${task.id}/focus`, { minutes: 25 });
    assert.equal(focused.status, 200, JSON.stringify(focused.body));
    assert.equal((await ada.call('POST', `/api/tasks/${task.id}/focus`, { minutes: 5 })).body.spent, 30);
    assert.equal((await ada.call('POST', `/api/tasks/${task.id}/focus`, { minutes: 0 })).status, 422);

    const events = (await ada.call('GET', `/api/tasks/${task.id}/events`)).body as {
      kind: string;
      detail: Record<string, unknown>;
      actorName: string;
    }[];
    const kinds = events.map((event) => event.kind).reverse();
    assert.deepEqual(kinds, ['created', 'renamed', 'due', 'priority', 'list', 'step', 'done', 'focus', 'focus']);
    assert.deepEqual(events.find((e) => e.kind === 'due')!.detail, { from: '2026-12-14', to: '2026-12-15' });
    assert.equal(events[0].actorName, 'ada');

    // Someone outside the space can't read the log or log time.
    const eve = await signUp('eve');
    assert.ok([403, 404].includes((await eve.call('GET', `/api/tasks/${task.id}/events`)).status));
    assert.ok([403, 404].includes((await eve.call('POST', `/api/tasks/${task.id}/focus`, { minutes: 5 })).status));
  });

  test('editing a note tells the people whose tasks link to it, once in a while', async () => {
    const owen = await signUp('owen');
    const nia = await signUp('nia');
    const team = (await owen.call('POST', '/api/spaces', { name: 'Team', kind: 'shared' })).body;
    const invite = (await owen.call('POST', `/api/spaces/${team.id}/invites`, { login: 'nia' })).body;
    await nia.call('POST', `/api/invites/${invite.id}/accept`);
    const note = (await owen.call('POST', '/api/items', { spaceId: team.id, kind: 'note', title: 'Plan' })).body;
    await owen.call('POST', '/api/tasks', { spaceId: team.id, title: 'Read the plan', links: [`item:${note.id}`] });
    await owen.call('POST', '/api/tasks', { spaceId: team.id, title: 'Act on it', source: `item:${note.id}` });
    const changed = async () =>
      ((await owen.call('GET', '/api/notifications')).body as { kind: string; data: Record<string, unknown> }[]).filter(
        (n) => n.kind === 'noteChanged'
      );

    // Owen's own edits don't notify him.
    await owen.call('PATCH', `/api/items/${note.id}`, { notes: 'v1' });
    assert.equal((await changed()).length, 0);
    // Nia's edit does, once, with how many of his tasks link to it.
    await nia.call('PATCH', `/api/items/${note.id}`, { notes: 'v2' });
    await nia.call('PATCH', `/api/items/${note.id}`, { notes: 'v3' });
    const list = await changed();
    assert.equal(list.length, 1);
    assert.deepEqual([list[0].data.doc, list[0].data.count, list[0].data.who], [`item:${note.id}`, 2, 'nia']);
    // Nia has no linked tasks, so she hears nothing.
    assert.equal(
      ((await nia.call('GET', '/api/notifications')).body as { kind: string }[]).filter((n) => n.kind === 'noteChanged')
        .length,
      0
    );
  });

  test('running a session again copies its tasks, open, with new dates and links', async () => {
    const ron = await signUp('ron');
    const folder = (
      await ron.call('POST', '/api/folders', {
        spaceId: ron.spaceId,
        title: 'Week 3',
        parentId: null,
        sessionDate: '2026-12-09',
      })
    ).body;
    const note = (
      await ron.call('POST', '/api/items', { spaceId: ron.spaceId, kind: 'note', title: 'Plan', folderId: folder.id })
    ).body;
    const written = (
      await ron.call('POST', '/api/tasks', {
        spaceId: ron.spaceId,
        title: 'Send the slides',
        dueDate: '2026-12-08',
        dueTime: '09:30',
        source: `item:${note.id}`,
        checklist: [{ id: 's1', text: 'Export', done: true }],
      })
    ).body;
    await ron.call('PATCH', `/api/tasks/${written.id}`, { done: true });
    const linked = (
      await ron.call('POST', '/api/tasks', {
        spaceId: ron.spaceId,
        title: 'Share the recording',
        links: [`folder:${folder.id}`],
      })
    ).body;
    await ron.call('POST', '/api/tasks', { spaceId: ron.spaceId, title: 'Unrelated' });
    const body = JSON.stringify({
      type: 'blocks',
      blocks: [{ id: 'b1', type: 'task', props: { taskId: written.id }, children: [] }],
    });
    await ron.call('PATCH', `/api/items/${note.id}`, { body });

    const before = (await ron.call('GET', `/api/spaces/${ron.spaceId}/snapshot`)).body.seq;
    const copy = await ron.call('POST', `/api/folders/${folder.id}/run-again`, {
      title: 'Week 3 (again)',
      sessionDate: '2026-12-16',
    });
    assert.equal(copy.status, 201, JSON.stringify(copy.body));
    const changes = (await ron.call('GET', `/api/spaces/${ron.spaceId}/changes?since=${before}`)).body;
    const copies = changes.tasks as {
      id: string;
      title: string;
      dueDate: string | null;
      dueTime: string | null;
      doneAt: string | null;
      checklist: { done: boolean }[];
      source: string | null;
      links: string[];
    }[];
    assert.deepEqual(copies.map((t) => t.title).sort(), ['Send the slides', 'Share the recording']);
    const newNote = changes.items.find((i: { title: string }) => i.title === 'Plan');
    const slides = copies.find((t) => t.title === 'Send the slides')!;
    // A week later, open again, steps unticked, written in the copied note.
    assert.deepEqual([slides.dueDate, slides.dueTime, slides.doneAt], ['2026-12-15', '09:30', null]);
    assert.equal(slides.checklist[0].done, false);
    assert.equal(slides.source, `item:${newNote.id}`);
    assert.deepEqual(copies.find((t) => t.title === 'Share the recording')!.links, [`folder:${copy.body.id}`]);
    // The copied note's task block shows the copy, not the original.
    assert.ok(newNote.body.includes(slides.id) && !newNote.body.includes(written.id));
    assert.ok(linked.id);

    // And without tasks, none are copied.
    const bare = await ron.call('POST', `/api/folders/${folder.id}/run-again`, { title: 'Bare', tasks: false });
    const after = (await ron.call('GET', `/api/spaces/${ron.spaceId}/changes?since=${changes.seq}`)).body;
    assert.equal(bare.status, 201);
    assert.equal((after.tasks ?? []).length, 0);
  });

  test('settings: what a space shows, notification switches, resending an invitation', async () => {
    const pia = await signUp('pia');
    const sol = await signUp('sol');
    assert.equal(pia.user.emailVerified, false);
    const team = (await pia.call('POST', '/api/spaces', { name: 'Crew', kind: 'shared' })).body;
    assert.equal(team.shows, 'both');
    assert.equal((await pia.call('PATCH', `/api/spaces/${team.id}`, { shows: 'notes' })).body.shows, 'notes');
    assert.equal((await pia.call('PATCH', `/api/spaces/${team.id}`, { shows: 'calendar' })).status, 422);

    const invite = (await pia.call('POST', `/api/spaces/${team.id}/invites`, { login: 'sol' })).body;
    const invites = async () =>
      ((await sol.call('GET', '/api/notifications')).body as { kind: string; readAt: string | null }[]).filter(
        (n) => n.kind === 'invite'
      );
    await sol.call('POST', '/api/notifications/read', {});
    assert.ok((await invites())[0].readAt);
    assert.equal((await pia.call('POST', `/api/spaces/${team.id}/invites/${invite.id}/resend`)).status, 204);
    const again = await invites();
    assert.deepEqual([again.length, again[0].readAt], [1, null]);
    // Only the owner can resend.
    assert.ok(
      [403, 404].includes((await sol.call('POST', `/api/spaces/${team.id}/invites/${invite.id}/resend`)).status)
    );
    await sol.call('POST', `/api/invites/${invite.id}/accept`);

    // With note changes switched off, Pia isn't told.
    const prefs = (await pia.call('PATCH', '/api/me/prefs', { notify: { noteChanged: false } })).body;
    assert.equal(prefs.notify.noteChanged, false);
    const note = (await pia.call('POST', '/api/items', { spaceId: team.id, kind: 'note', title: 'Kit list' })).body;
    await pia.call('POST', '/api/tasks', { spaceId: team.id, title: 'Pack', links: [`item:${note.id}`] });
    await sol.call('PATCH', `/api/items/${note.id}`, { notes: 'tent' });
    const told = ((await pia.call('GET', '/api/notifications')).body as { kind: string }[]).filter(
      (n) => n.kind === 'noteChanged'
    );
    assert.equal(told.length, 0);
    assert.equal((await pia.call('PATCH', '/api/me/prefs', { notify: { loud: true } })).status, 422);
  });

  test('tasks are given to people and reminded; people are told when given a task or mentioned', async () => {
    const ana = await signUp('ana');
    const ben = await signUp('ben');
    const out = await signUp('outsider');
    const team = (await ana.call('POST', '/api/spaces', { name: 'Desk', kind: 'shared' })).body;
    const invite = (await ana.call('POST', `/api/spaces/${team.id}/invites`, { login: 'ben' })).body;
    await ben.call('POST', `/api/invites/${invite.id}/accept`);
    const told = async (who: typeof ana, kind: string) =>
      ((await who.call('GET', '/api/notifications')).body as { kind: string; data: Record<string, unknown> }[]).filter(
        (n) => n.kind === kind
      );

    const task = await ana.call('POST', '/api/tasks', {
      spaceId: team.id,
      title: 'Check the figures',
      dueDate: '2026-12-14',
      remindTime: '08:30',
      assigneeId: ben.user.id,
    });
    assert.equal(task.status, 201, JSON.stringify(task.body));
    assert.deepEqual([task.body.remindTime, task.body.assigneeId], ['08:30', ben.user.id]);
    const given = await told(ben, 'assigned');
    assert.deepEqual([given.length, given[0].data.title, given[0].data.from], [1, 'Check the figures', 'ana']);
    // Giving it to yourself tells nobody; someone outside the space can't be given it.
    await ana.call('PATCH', `/api/tasks/${task.body.id}`, { assigneeId: ana.user.id });
    assert.equal((await told(ana, 'assigned')).length, 0);
    assert.equal((await ana.call('PATCH', `/api/tasks/${task.body.id}`, { assigneeId: out.user.id })).status, 422);
    // A reminder needs a day; clearing the day clears it.
    assert.equal(
      (await ana.call('POST', '/api/tasks', { spaceId: team.id, title: 'x', remindTime: '09:00' })).status,
      422
    );
    const cleared = (await ana.call('PATCH', `/api/tasks/${task.body.id}`, { dueDate: null })).body;
    assert.equal(cleared.remindTime, null);
    const events = (await ana.call('GET', `/api/tasks/${task.body.id}/events`)).body as { kind: string }[];
    assert.ok(events.some((e) => e.kind === 'assigned'));

    // Mentions: Ben hears once when first mentioned; the outsider never.
    const note = (await ana.call('POST', '/api/items', { spaceId: team.id, kind: 'note', title: 'Meeting' })).body;
    const body = (people: { id: string; label: string }[]) =>
      JSON.stringify({
        type: 'blocks',
        blocks: [
          {
            id: 'b1',
            type: 'paragraph',
            props: {},
            content: [
              { type: 'text', text: 'Can ', styles: {} },
              ...people.map((p) => ({ type: 'mention', props: { userId: p.id, label: p.label } })),
              { type: 'text', text: ' send the slides?', styles: {} },
            ],
            children: [],
          },
        ],
      });
    const saved = await ana.call('PATCH', `/api/items/${note.id}`, {
      body: body([
        { id: ben.user.id, label: 'ben' },
        { id: out.user.id, label: 'outsider' },
      ]),
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    await ana.call('PATCH', `/api/items/${note.id}`, { body: body([{ id: ben.user.id, label: 'ben' }]) });
    const mentions = await told(ben, 'mention');
    assert.equal(mentions.length, 1);
    assert.equal(mentions[0].data.excerpt, 'Can @ben@outsider send the slides?');
    assert.equal((await told(out, 'mention')).length, 0);
  });

  test('deleting a list moves its tasks to the inbox', async () => {
    const uma = await signUp('uma');
    const list = (await uma.call('POST', '/api/task-lists', { spaceId: uma.spaceId, title: 'Errands' })).body;
    const task = (
      await uma.call('POST', '/api/tasks', { spaceId: uma.spaceId, title: 'Post the parcel', listId: list.id })
    ).body;
    const seq = (await uma.call('GET', `/api/spaces/${uma.spaceId}/snapshot`)).body.seq;
    assert.equal((await uma.call('DELETE', `/api/task-lists/${list.id}`)).status, 204);
    const changes = (await uma.call('GET', `/api/spaces/${uma.spaceId}/changes?since=${seq}`)).body;
    assert.deepEqual(changes.deleted.taskLists, [list.id]);
    assert.deepEqual(
      changes.tasks.map((t: TaskRow) => [t.id, t.listId]),
      [[task.id, null]]
    );
  });

  test('bad input and other people are refused', async () => {
    const vic = await signUp('vic');
    const wes = await signUp('wes');
    const other = (await wes.call('POST', '/api/task-lists', { spaceId: wes.spaceId, title: 'Mine' })).body;
    const bad = (body: object) => vic.call('POST', '/api/tasks', { spaceId: vic.spaceId, title: 'x', ...body });
    assert.equal((await bad({ title: '   ' })).status, 422);
    assert.equal((await bad({ dueDate: '2026-02-30x' })).status, 422);
    assert.equal((await bad({ dueTime: '25:00', dueDate: '2026-12-01' })).status, 422);
    assert.equal((await bad({ dueTime: '09:00' })).status, 422);
    assert.equal((await bad({ priority: 5 })).status, 422);
    // Another space's list can't be used, and another person's space can't be written to.
    assert.equal((await bad({ listId: other.id })).status, 422);
    assert.equal((await vic.call('POST', '/api/tasks', { spaceId: wes.spaceId, title: 'Sneaky' })).status, 404);
    const mine = (await wes.call('POST', '/api/tasks', { spaceId: wes.spaceId, title: 'Private' })).body;
    assert.equal((await vic.call('PATCH', `/api/tasks/${mine.id}`, { title: 'Changed' })).status, 404);
    assert.equal((await vic.call('DELETE', `/api/task-lists/${other.id}`)).status, 404);
  });

  test('the To-do feature can be switched off', async () => {
    const xia = await signUp('xia');
    const prefs = (await xia.call('PATCH', '/api/me/prefs', { features: { todo: false } })).body;
    assert.equal(prefs.features.todo, false);
  });

  test('planning preferences are saved, merged and checked', async () => {
    const yan = await signUp('yan');
    const first = (await yan.call('PATCH', '/api/me/prefs', { todo: { capacity: 300, weekStart: 'sun' } })).body;
    assert.deepEqual(first.todo, { capacity: 300, weekStart: 'sun' });
    const second = (await yan.call('PATCH', '/api/me/prefs', { todo: { quick: 10, urgentDays: 3 } })).body;
    assert.deepEqual(second.todo, { capacity: 300, weekStart: 'sun', quick: 10, urgentDays: 3 });
    assert.equal((await yan.call('PATCH', '/api/me/prefs', { todo: { capacity: 5 } })).status, 422);
    assert.equal((await yan.call('PATCH', '/api/me/prefs', { todo: { weekStart: 'fri' } })).status, 422);
    assert.equal((await yan.call('PATCH', '/api/me/prefs', { todo: { colour: 'red' } })).status, 422);
    const notes = (await yan.call('PATCH', '/api/me/prefs', { todo: { noteList: 'inbox', dailyTasks: false } })).body;
    assert.deepEqual([notes.todo.noteList, notes.todo.dailyTasks], ['inbox', false]);
    assert.equal((await yan.call('PATCH', '/api/me/prefs', { todo: { noteList: '../x' } })).status, 422);
    assert.deepEqual((await yan.call('GET', '/api/me/prefs')).body.todo.capacity, 300);
  });
});

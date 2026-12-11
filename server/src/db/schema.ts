import {
  type AnySQLiteColumn,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

// ---- Accounts (shape required by Better Auth with the username plugin) ----

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('emailVerified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  createdAt: integer('createdAt', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updatedAt', { mode: 'timestamp_ms' }).notNull(),
  username: text('username').unique(),
  displayUsername: text('displayUsername'),
});

export const session = sqliteTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: integer('expiresAt', { mode: 'timestamp_ms' }).notNull(),
    token: text('token').notNull().unique(),
    createdAt: integer('createdAt', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updatedAt', { mode: 'timestamp_ms' }).notNull(),
    ipAddress: text('ipAddress'),
    userAgent: text('userAgent'),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (t) => [index('session_userId_idx').on(t.userId)]
);

export const account = sqliteTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('accountId').notNull(),
    providerId: text('providerId').notNull(),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('accessToken'),
    refreshToken: text('refreshToken'),
    idToken: text('idToken'),
    accessTokenExpiresAt: integer('accessTokenExpiresAt', { mode: 'timestamp_ms' }),
    refreshTokenExpiresAt: integer('refreshTokenExpiresAt', { mode: 'timestamp_ms' }),
    scope: text('scope'),
    password: text('password'),
    createdAt: integer('createdAt', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updatedAt', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [index('account_userId_idx').on(t.userId)]
);

export const verification = sqliteTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: integer('expiresAt', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('createdAt', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updatedAt', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [index('verification_identifier_idx').on(t.identifier)]
);

// ---- Linkr data. Everything belongs to a space; members of the space can see it. ----
// IDs are short random strings so clients can create rows before the server confirms them.
// Timestamps are ISO 8601 UTC strings. `position` holds fractional-index keys for manual ordering.

export const spaces = sqliteTable('spaces', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  icon: text('icon'),
  color: text('color').notNull().default('orange'),
  // 'personal': private to its one owner, no invites. 'team' is shown as "Shared": members and invites.
  // (The stored word stays 'team' so older data, exports and clients keep working.)
  kind: text('kind', { enum: ['personal', 'team'] })
    .notNull()
    .default('personal'),
  // The Personal space made at sign-up: it can't be deleted.
  primary: integer('is_primary', { mode: 'boolean' }).notNull().default(false),
  // 2.9: which modes the space shows ('both', 'todo' or 'notes').
  shows: text('shows', { enum: ['both', 'todo', 'notes'] })
    .notNull()
    .default('both'),
  createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const spaceMembers = sqliteTable(
  'space_members',
  {
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['owner', 'editor', 'viewer'] }).notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.spaceId, t.userId] }), index('space_members_user_idx').on(t.userId)]
);

export const folders = sqliteTable(
  'folders',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    parentId: text('parent_id').references((): AnySQLiteColumn => folders.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    // A short line under the title: what the folder or session is about.
    description: text('description').notNull().default(''),
    // Banner image: 'gradient:<name>' (built in) or 'upload:<token>' (stored in data/covers).
    cover: text('cover'),
    icon: text('icon'),
    color: text('color'),
    position: text('position').notNull(),
    // A folder can be a session: a dated class, meeting or topic run.
    sessionDate: text('session_date'),
    term: text('term'),
    // Display preferences: { layout: 'cards' | 'list' | 'table', sort: 'manual' | 'newest' | 'oldest' | 'title' }
    view: text('view', { mode: 'json' }).$type<{ layout?: string; sort?: string }>(),
    // Linked notes: the rich document (editor JSON) and its plain text, for search and previews.
    body: text('body'),
    notes: text('notes').notNull().default(''),
    pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
    archivedAt: text('archived_at'),
    deletedAt: text('deleted_at'),
    // A public, read-only page for the folder at /p/<shareToken>; null when not shared.
    shareToken: text('share_token').unique(),
    // Whether that page includes the linked notes.
    shareNotes: integer('share_notes', { mode: 'boolean' }).notNull().default(false),
    // The folder this one was copied from with "Run again" (null if the original has since been deleted).
    copiedFrom: text('copied_from').references((): AnySQLiteColumn => folders.id, { onDelete: 'set null' }),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('folders_space_idx').on(t.spaceId), index('folders_parent_idx').on(t.parentId)]
);

export const items = sqliteTable(
  'items',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    // null = the space's Inbox
    folderId: text('folder_id').references(() => folders.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['link', 'note', 'file', 'image', 'video', 'pdf'] })
      .notNull()
      .default('link'),
    title: text('title').notNull(),
    url: text('url').notNull().default(''),
    description: text('description').notNull().default(''),
    notes: text('notes').notNull().default(''),
    // Rich note document (editor JSON), used from the notes phase on.
    body: text('body'),
    image: text('image').notNull().default(''),
    favicon: text('favicon').notNull().default(''),
    siteName: text('site_name').notNull().default(''),
    // The uploaded file this item stands for (files, images, videos and PDFs added from a device).
    fileId: text('file_id'),
    // Whether the page lets other sites show it in a frame (null = not checked yet).
    frameable: integer('frameable', { mode: 'boolean' }),
    color: text('color'),
    pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
    position: text('position').notNull(),
    // Link previews are fetched in the background after saving.
    fetchStatus: text('fetch_status', { enum: ['pending', 'done', 'failed'] })
      .notNull()
      .default('done'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
  },
  (t) => [
    index('items_space_idx').on(t.spaceId),
    index('items_folder_idx').on(t.folderId),
    index('items_space_url_idx').on(t.spaceId, t.url),
  ]
);

// A readable copy of a link's main text, saved when the link is fetched. One row per item.
export const itemContent = sqliteTable('item_content', {
  itemId: text('item_id')
    .primaryKey()
    .references(() => items.id, { onDelete: 'cascade' }),
  html: text('html').notNull(),
  text: text('text').notNull(),
  byline: text('byline'),
  // Word count of the text.
  words: integer('words').notNull(),
  fetchedAt: text('fetched_at').notNull(),
});

// Highlights on an item's reader copy, each with an optional comment.
// The passage is found again by its text (quote plus a little context either side), with `start` (its
// character offset in the article text) to choose between repeats: the same approach as the W3C Web
// Annotation text-quote and text-position selectors, so highlights survive small changes to the page.
export const highlights = sqliteTable(
  'highlights',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    itemId: text('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    quote: text('quote').notNull(),
    prefix: text('prefix').notNull().default(''),
    suffix: text('suffix').notNull().default(''),
    start: integer('start').notNull().default(0),
    color: text('color', { enum: ['yellow', 'green', 'blue', 'pink', 'purple'] })
      .notNull()
      .default('yellow'),
    comment: text('comment').notNull().default(''),
    // PDFs: the page the passage starts on (from 1; `start` is then its offset in that page's text)
    // and the boxes covering it, as fractions of the page so they scale with zoom. Null on reader copies.
    page: integer('page'),
    rects: text('rects', { mode: 'json' }).$type<HighlightRect[]>(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('highlights_item_idx').on(t.itemId), index('highlights_space_idx').on(t.spaceId)]
);

export type HighlightRect = { page: number; x: number; y: number; w: number; h: number };

// Text read out of an item once and kept, for Ask AI and search: an uploaded or linked PDF's text, or
// a YouTube video's transcript. `ref` is what it was read from (file ID, PDF link or video ID), so a
// changed source is read again. `status` 'none' means there is nothing to read (a scanned PDF, a
// video without captions; `reason` says which); 'failed' is tried again later.
export const itemTexts = sqliteTable('item_texts', {
  itemId: text('item_id')
    .primaryKey()
    .references(() => items.id, { onDelete: 'cascade' }),
  source: text('source', { enum: ['pdf', 'transcript'] }).notNull(),
  ref: text('ref').notNull(),
  status: text('status', { enum: ['ready', 'none', 'failed'] }).notNull(),
  reason: text('reason'),
  // The plain text (pages or transcript lines joined), which is what search indexes (texts_fts, 0012).
  text: text('text').notNull().default(''),
  // PDFs: { pages: [start offset of each page in `text`], truncated? }.
  // Transcripts: { language, languageName, auto, segments: [{ start, dur, text }] } (seconds).
  data: text('data', { mode: 'json' }).$type<Record<string, unknown>>(),
  updatedAt: text('updated_at').notNull(),
});

// Uploaded files. The bytes live on disk at data/files/<itemId>/<fileId>.
export const files = sqliteTable(
  'files',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    itemId: text('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    mime: text('mime').notNull(),
    size: integer('size').notNull(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('files_item_idx').on(t.itemId)]
);

export const tags = sqliteTable(
  'tags',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    parentId: text('parent_id').references((): AnySQLiteColumn => tags.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    color: text('color'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('tags_space_idx').on(t.spaceId)]
);

export const itemTags = sqliteTable(
  'item_tags',
  {
    itemId: text('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.tagId] }), index('item_tags_tag_idx').on(t.tagId)]
);

// An invitation to join a space, waiting for the invited account to accept or decline.
export const spaceInvites = sqliteTable(
  'space_invites',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['editor', 'viewer'] }).notNull(),
    invitedBy: text('invited_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull(),
  },
  (t) => [uniqueIndex('space_invites_space_user_idx').on(t.spaceId, t.userId)]
);

// What each account is told about: invitations, links and notes sent to them, people joining their spaces.
// `data` carries what the notification shows, so it still reads correctly after the source changes.
export const notifications = sqliteTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['invite', 'sent', 'joined', 'noteChanged', 'assigned', 'mention'] }).notNull(),
    data: text('data', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
    readAt: text('read_at'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('notifications_user_idx').on(t.userId, t.createdAt)]
);

// Private draft notes: one per person per folder, never shown to other members.
export const drafts = sqliteTable(
  'drafts',
  {
    folderId: text('folder_id')
      .notNull()
      .references(() => folders.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    body: text('body'),
    notes: text('notes').notNull().default(''),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.folderId, t.userId] })]
);

// Tokens for the browser extension: one per connected browser, revocable from Settings. Only a hash
// is stored; the token itself is shown to the extension once.
export const apiTokens = sqliteTable(
  'api_tokens',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    createdAt: text('created_at').notNull(),
    lastUsedAt: text('last_used_at'),
  },
  (t) => [index('api_tokens_user_idx').on(t.userId)]
);

// Each account's AI setup: whether AI features are on, which provider and model, and API keys
// (encrypted with the server's secret; see lib/secrets.ts). Keys are never sent back to the browser.
export const aiSettings = sqliteTable('ai_settings', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
  provider: text('provider', { enum: ['anthropic', 'openai', 'openrouter', 'ollama'] }),
  model: text('model'),
  // { anthropic?: <encrypted key>, openai?: ..., openrouter?: ... }
  keys: text('keys', { mode: 'json' }).$type<Partial<Record<string, string>>>().notNull().default({}),
  ollamaUrl: text('ollama_url'),
  updatedAt: text('updated_at').notNull(),
});

// Questions asked about an item and the answers, one private conversation per person per item.
export const aiChats = sqliteTable(
  'ai_chats',
  {
    itemId: text('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    messages: text('messages', { mode: 'json' })
      .$type<{ role: 'user' | 'assistant'; content: string; at: string }[]>()
      .notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.userId] })]
);

// The note index: every block of every note (items' notes and folders' linked notes; private
// drafts are left out), with its plain text, so blocks can be searched and linked to. Rebuilt for a
// document whenever its body changes (see lib/note-index.ts).
export const noteDocs = sqliteTable(
  'note_docs',
  {
    docKind: text('doc_kind', { enum: ['item', 'folder'] }).notNull(),
    docId: text('doc_id').notNull(),
    spaceId: text('space_id').notNull(),
    // A hash of the indexed body, so unchanged notes aren't indexed again.
    hash: text('hash').notNull(),
  },
  (t) => [primaryKey({ columns: [t.docKind, t.docId] })]
);

export const noteBlocks = sqliteTable(
  'note_blocks',
  {
    spaceId: text('space_id').notNull(),
    docKind: text('doc_kind', { enum: ['item', 'folder'] }).notNull(),
    docId: text('doc_id').notNull(),
    blockId: text('block_id').notNull(),
    type: text('type').notNull(),
    // Heading level, for headings.
    level: integer('level'),
    text: text('text').notNull(),
    // Order within the document.
    position: integer('position').notNull(),
  },
  (t) => [primaryKey({ columns: [t.docKind, t.docId, t.blockId] }), index('note_blocks_space_idx').on(t.spaceId)]
);

// Links written in notes: [[references]] to items, folders and single blocks, block embeds, and #tags.
export const noteLinks = sqliteTable(
  'note_links',
  {
    spaceId: text('space_id').notNull(),
    fromKind: text('from_kind', { enum: ['item', 'folder'] }).notNull(),
    fromId: text('from_id').notNull(),
    fromBlock: text('from_block').notNull(),
    toKind: text('to_kind', { enum: ['item', 'folder', 'tag'] }).notNull(),
    toId: text('to_id').notNull(),
    // A single block in the target note (block references and embeds).
    toBlock: text('to_block'),
    // How it links: a reference, an embedded block, or a tag.
    via: text('via', { enum: ['ref', 'embed', 'tag'] }).notNull(),
  },
  (t) => [index('note_links_to_idx').on(t.toKind, t.toId), index('note_links_from_idx').on(t.fromKind, t.fromId)]
);

// Blocks bookmarked in a space's notes, listed in the Bookmarks panel.
export const bookmarks = sqliteTable(
  'bookmarks',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    docKind: text('doc_kind', { enum: ['item', 'folder'] }).notNull(),
    docId: text('doc_id').notNull(),
    blockId: text('block_id').notNull(),
    label: text('label').notNull(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('bookmarks_block_idx').on(t.docKind, t.docId, t.blockId),
    index('bookmarks_space_idx').on(t.spaceId),
  ]
);

// Note history: earlier versions of each note's body, kept by lib/note-history.ts as notes change.
// Steady typing folds into one version per few minutes; see that file for what is kept and for how
// long.
export const noteVersions = sqliteTable(
  'note_versions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    docKind: text('doc_kind', { enum: ['item', 'folder'] }).notNull(),
    docId: text('doc_id').notNull(),
    // The note as it was (editor JSON), and its plain text.
    body: text('body').notNull(),
    notes: text('notes').notNull().default(''),
    // A hash of the body ('' for versions made by the migration, filled in when first compared).
    hash: text('hash').notNull(),
    size: integer('size').notNull(),
    authorId: text('author_id').references(() => user.id, { onDelete: 'set null' }),
    // When the version's few minutes of editing began, and its last save.
    startedAt: text('started_at').notNull(),
    savedAt: text('saved_at').notNull(),
    // edit, restore (a restored version), or earlier (the note as it was when history began).
    reason: text('reason', { enum: ['edit', 'restore', 'earlier'] }).notNull(),
    restoredFrom: integer('restored_from'),
    // Sealed versions take no more edits (the next save starts a new one); kept ones are never
    // thinned out (the note just before a restore or before it went to the Trash).
    sealed: integer('sealed', { mode: 'boolean' }).notNull().default(false),
    kept: integer('kept', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [index('note_versions_doc_idx').on(t.docKind, t.docId, t.id), index('note_versions_space_idx').on(t.spaceId)]
);

// Block properties: key/value pairs on blocks, stored beside the blocks in the note body
// ({ type: 'blocks', blocks, attrs: { [blockId]: { key: value } } }) and indexed here so blocks can
// be found by property. Kept by lib/note-index.ts with the rest of the note index.
export const noteBlockAttrs = sqliteTable(
  'note_block_attrs',
  {
    spaceId: text('space_id').notNull(),
    docKind: text('doc_kind', { enum: ['item', 'folder'] }).notNull(),
    docId: text('doc_id').notNull(),
    blockId: text('block_id').notNull(),
    key: text('key').notNull(),
    value: text('value').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.docKind, t.docId, t.blockId, t.key] }),
    index('note_block_attrs_space_idx').on(t.spaceId, t.key, t.value),
  ]
);

// Append-only change log. Devices sync by asking for everything after the last `seq` they saw;
// later phases read it for activity history.
// What happened to a task, for its activity log (2.7). Kept with the task and deleted with it.
export const TASK_EVENT_KINDS = [
  'created',
  'done',
  'reopened',
  'due',
  'priority',
  'list',
  'renamed',
  'repeat',
  'step',
  'focus',
  'assigned',
] as const;
export type TaskEventKind = (typeof TASK_EVENT_KINDS)[number];

export const taskEvents = sqliteTable(
  'task_events',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
    kind: text('kind', { enum: TASK_EVENT_KINDS }).notNull(),
    detail: text('detail', { mode: 'json' }).$type<Record<string, unknown>>().notNull().default({}),
    at: text('at').notNull(),
  },
  (t) => [index('task_events_task_idx').on(t.taskId, t.at)]
);

export const changes = sqliteTable(
  'changes',
  {
    seq: integer('seq').primaryKey({ autoIncrement: true }),
    spaceId: text('space_id').notNull(),
    entity: text('entity', { enum: ['space', 'folder', 'item', 'tag', 'highlight', 'task', 'taskList'] }).notNull(),
    entityId: text('entity_id').notNull(),
    op: text('op', { enum: ['upsert', 'delete'] }).notNull(),
    actorId: text('actor_id'),
    at: text('at').notNull(),
  },
  (t) => [index('changes_space_seq_idx').on(t.spaceId, t.seq)]
);

// ---- To-do (2.3) ----

// A list of tasks in a space ("Office priorities", "Kyoto trip"). Tasks without a list are in the
// space's To-do inbox.
export const taskLists = sqliteTable(
  'task_lists',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    color: text('color'),
    position: text('position').notNull(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('task_lists_space_idx').on(t.spaceId)]
);

export const TASK_REPEATS = ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'] as const;
// 2.11: also every N days or weeks, written 'days:3' or 'weeks:2'.
export type ChecklistEntry = { id: string; text: string; done: boolean };

export const tasks = sqliteTable(
  'tasks',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    // null = the To-do inbox. Deleting a list moves its tasks there.
    listId: text('list_id').references(() => taskLists.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    notes: text('notes').notNull().default(''),
    // 1 urgent, 2 high, 3 medium, 4 none.
    priority: integer('priority').notNull().default(4),
    // A calendar day (YYYY-MM-DD) in the person's own time zone, and optionally a time on it (HH:MM).
    dueDate: text('due_date'),
    dueTime: text('due_time'),
    // How long it should take, in minutes.
    estimate: integer('estimate'),
    doneAt: text('done_at'),
    position: text('position').notNull(),
    // 2.5: steps inside the task, ticked one by one.
    checklist: text('checklist', { mode: 'json' }).$type<ChecklistEntry[]>().notNull().default([]),
    // Ticking a repeating task with a day moves it to the next one instead of closing it.
    repeat: text('repeat'),
    // Notes, folders and items it points at ("item:<id>", "folder:<id>"), shown as chips.
    links: text('links', { mode: 'json' }).$type<string[]>().notNull().default([]),
    // The note (or a folder's session notes) the task was written in, as a target.
    source: text('source'),
    // 2.7: minutes of focus logged against it.
    spent: integer('spent').notNull().default(0),
    // 2.10: when to be reminded on the task's day (HH:MM), and who it's given to.
    remindTime: text('remind_time'),
    assigneeId: text('assignee_id').references(() => user.id, { onDelete: 'set null' }),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('tasks_space_idx').on(t.spaceId),
    index('tasks_list_idx').on(t.listId),
    index('tasks_due_idx').on(t.spaceId, t.dueDate),
  ]
);

// Each account's own preferences, which follow it across devices: for now, which optional features
// it has switched on or off ({ features: { graph: false, ... } }). Only explicit choices are stored;
// the app's defaults fill in the rest (see lib/prefs.ts).
export const userPrefs = sqliteTable('user_prefs', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  prefs: text('prefs', { mode: 'json' }).$type<UserPrefs>().notNull().default({}),
  updatedAt: text('updated_at').notNull(),
});
export type UserPrefs = {
  features?: Partial<Record<string, boolean>>;
  // Per kind of text file (md, txt, docx): 'file', 'copy' or 'beside' (see lib/prefs.ts).
  docChoice?: Partial<Record<string, string>>;
  // To-do planning choices (see lib/prefs.ts).
  todo?: Partial<{
    capacity: number;
    weekStart: string;
    quick: number;
    urgentDays: number;
    noteList: string;
    dailyTasks: boolean;
    checklistTasks: boolean;
    reviewNotes: boolean;
  }>;
  notify?: Partial<{ noteChanged: boolean; reminders: boolean; review: boolean }>;
};

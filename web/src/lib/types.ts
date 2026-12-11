// Mirrors the server's JSON (server/src/lib/data.ts).

export type ColorName = 'gray' | 'red' | 'orange' | 'amber' | 'green' | 'teal' | 'blue' | 'indigo' | 'purple' | 'pink';

// name: how they appear to others (the username until they choose one).
export type User = { id: string; username: string; email: string; name?: string; emailVerified?: boolean };

export type Space = {
  id: string;
  name: string;
  icon: string | null;
  color: ColorName;
  // 'team' is shown as "Shared" (the stored word stays 'team').
  kind: 'personal' | 'team';
  // 2.9: which modes it shows. Older servers leave it out (both).
  shows?: 'both' | 'todo' | 'notes';
  role: 'owner' | 'editor' | 'viewer';
  // The Personal space made at sign-up, which can't be deleted.
  primary?: boolean;
  // From /me: how many people are in it, and the first few of them.
  memberCount?: number;
  members?: { userId: string; username: string }[];
};

export type FolderView = { layout?: 'cards' | 'list' | 'table'; sort?: SortMode };
export type SortMode = 'manual' | 'newest' | 'oldest' | 'title';

export type Folder = {
  id: string;
  spaceId: string;
  parentId: string | null;
  title: string;
  // A short line under the title.
  description: string;
  // Banner: "gradient:<name>" or "upload:<token>" (see lib/covers.ts).
  cover: string | null;
  icon: string | null;
  color: ColorName | null;
  position: string;
  sessionDate: string | null;
  term: string | null;
  view: FolderView;
  // Linked notes: editor JSON (null until first edited) and its plain text.
  body: string | null;
  notes: string;
  pinned: boolean;
  archivedAt: string | null;
  deletedAt: string | null;
  // The folder this one was copied from with "Run again".
  copiedFrom: string | null;
  // Public read-only page at /p/<shareToken> (null = not shared), and whether it shows the linked notes.
  shareToken: string | null;
  shareNotes: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ItemKind = 'link' | 'note' | 'file' | 'image' | 'video' | 'pdf';

// An uploaded file behind a file, image, video or PDF item.
export type FileInfo = { id: string; name: string; mime: string; size: number };

export type Item = {
  id: string;
  spaceId: string;
  folderId: string | null;
  kind: ItemKind;
  title: string;
  url: string;
  description: string;
  notes: string;
  // Rich notes as editor JSON; null until edited in the notes editor (then `notes` is its plain text).
  body: string | null;
  image: string;
  favicon: string;
  siteName: string;
  color: ColorName | null;
  pinned: boolean;
  position: string;
  fetchStatus: 'pending' | 'done' | 'failed';
  // Whether the page may be shown in a frame; null = not known yet.
  frameable: boolean | null;
  file: FileInfo | null;
  tagIds: string[];
  // Who added it (null once they leave, or for items made before this was sent).
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type Tag = { id: string; spaceId: string; parentId: string | null; title: string; color: ColorName | null };

export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink' | 'purple';

// A passage marked in an item's reader copy. It is found again by its text: `quote` with a little
// `prefix` and `suffix` context, and `start` (its offset in the article text) to choose between repeats.
export type Highlight = {
  id: string;
  spaceId: string;
  itemId: string;
  quote: string;
  prefix: string;
  suffix: string;
  start: number;
  color: HighlightColor;
  comment: string;
  // PDFs: the page the passage starts on (`start` is then its offset in that page's text), and the
  // boxes covering it as fractions of the page. Null on reader copies.
  page?: number | null;
  rects?: HighlightRect[] | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export type HighlightRect = { page: number; x: number; y: number; w: number; h: number };

// To-do (2.3). 1 urgent, 2 high, 3 medium, 4 none.
export type Priority = 1 | 2 | 3 | 4;

export type TaskList = {
  id: string;
  spaceId: string;
  title: string;
  color: ColorName | null;
  position: string;
  createdAt: string;
  updatedAt: string;
};

export type Task = {
  id: string;
  spaceId: string;
  // null = the To-do inbox.
  listId: string | null;
  title: string;
  notes: string;
  priority: Priority;
  // A calendar day (YYYY-MM-DD) and optionally a time on it (HH:MM), as the person sees them.
  dueDate: string | null;
  dueTime: string | null;
  // Minutes it should take.
  estimate: number | null;
  doneAt: string | null;
  position: string;
  // 2.5: steps inside the task.
  checklist: ChecklistEntry[];
  // Ticking a repeating task with a day moves it on to the next one.
  repeat: Repeat | null;
  // What it points at in Notes ("item:<id>", "folder:<id>"), shown as chips.
  links: string[];
  // The note it was written in, as a target.
  source: string | null;
  // 2.7: minutes of focus logged against it (older servers leave it out).
  spent: number;
  // 2.10: when to be reminded on its day (HH:MM), and who it's given to.
  remindTime: string | null;
  assigneeId: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
};

// One line of a task's activity log (GET /tasks/:id/events).
export type TaskEvent = {
  id: string;
  kind:
    | 'created'
    | 'done'
    | 'reopened'
    | 'due'
    | 'priority'
    | 'list'
    | 'renamed'
    | 'repeat'
    | 'step'
    | 'focus'
    | 'assigned';
  detail: Record<string, unknown>;
  at: string;
  actorId: string | null;
  actorName: string | null;
};

export type ChecklistEntry = { id: string; text: string; done: boolean };
// 2.11: also every N days or weeks ('days:3', 'weeks:2').
export type Repeat = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly' | `days:${number}` | `weeks:${number}`;

export type Snapshot = {
  seq: number;
  folders: Folder[];
  items: Item[];
  tags: Tag[];
  highlights: Highlight[];
  // Missing from servers older than 2.3.
  tasks?: Task[];
  taskLists?: TaskList[];
};

export type ChangeSet = {
  seq: number;
  space: Pick<Space, 'id' | 'name' | 'icon' | 'color'> | null;
  folders: Folder[];
  items: Item[];
  tags: Tag[];
  highlights: Highlight[];
  tasks?: Task[];
  taskLists?: TaskList[];
  deleted: {
    folders: string[];
    items: string[];
    tags: string[];
    highlights: string[];
    tasks?: string[];
    taskLists?: string[];
  };
};

// A full-text match. The snippet marks matched words with \u0002 … \u0003.
export type SearchHit = {
  type: 'item' | 'folder';
  id: string;
  field: 'title' | 'notes' | 'page' | 'highlight' | 'session' | 'transcript';
  snippet: string;
};

export type Role = 'owner' | 'editor' | 'viewer';
export type Member = { userId: string; username: string; name?: string; role: Role; joinedAt: string };
export type PendingInvite = { id: string; username: string; role: 'editor' | 'viewer'; createdAt: string };

// What the bell shows. `data` depends on the kind:
// invite: inviteId, spaceId, spaceName, role, from, answer? · joined: spaceId, spaceName, who ·
// sent: from, message, kind ('link' | 'note'), title, url, description, siteName, notes, body, savedItemId?
export type AppNotification = {
  id: string;
  kind: 'invite' | 'sent' | 'joined' | 'noteChanged' | 'assigned' | 'mention';
  data: Record<string, string | null | undefined>;
  readAt: string | null;
  createdAt: string;
};

export type AppInfo = {
  version: string;
  latestVersion: string | null;
  updateAvailable: boolean | null;
  registrationOpen: boolean;
  google?: boolean;
  maxUploadMb: number;
};

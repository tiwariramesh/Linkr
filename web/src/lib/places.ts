// The pages a tab can show, read from their path.

export type Place =
  | { kind: 'inbox'; spaceId: string }
  | { kind: 'folder'; spaceId: string; folderId: string }
  | { kind: 'notes'; spaceId: string; folderId: string }
  | { kind: 'item'; spaceId: string; itemId: string }
  | { kind: 'archive'; spaceId: string }
  | { kind: 'trash'; spaceId: string }
  | { kind: 'graph'; spaceId: string }
  | { kind: 'present'; spaceId: string }
  // Home: the space's overview, shared by both modes.
  | { kind: 'home'; spaceId: string }
  | { kind: 'notifications'; spaceId: string }
  | { kind: 'settings'; spaceId: string; section: string }
  // To-do (2.3): a view of tasks, one list (or the inbox), or one task.
  | { kind: 'todo'; spaceId: string; view: TodoView }
  | { kind: 'taskList'; spaceId: string; listId: string }
  | { kind: 'task'; spaceId: string; taskId: string };

export type TodoView = 'today' | 'upcoming' | 'all' | 'inbox' | 'calendar' | 'matrix' | 'insights' | 'review';
const TODO_VIEWS: TodoView[] = ['upcoming', 'all', 'inbox', 'calendar', 'matrix', 'insights', 'review'];

// "/s/abc/i/xyz?h=1" -> "/s/abc/i/xyz": a tab is the page, whatever its query.
export const pathOnly = (path: string) => path.split(/[?#]/)[0].replace(/\/+$/, '') || '/';

export function parsePlace(path: string): Place | null {
  const parts = pathOnly(path).split('/').filter(Boolean);
  if (parts[0] !== 's' || !parts[1]) return null;
  const spaceId = parts[1];
  const [section, id, extra] = parts.slice(2);
  if (!section) return { kind: 'inbox', spaceId };
  if (section === 'f' && id)
    return extra === 'notes' ? { kind: 'notes', spaceId, folderId: id } : { kind: 'folder', spaceId, folderId: id };
  if (section === 'i' && id) return { kind: 'item', spaceId, itemId: id };
  if (section === 'archive') return { kind: 'archive', spaceId };
  if (section === 'trash') return { kind: 'trash', spaceId };
  if (section === 'graph') return { kind: 'graph', spaceId };
  if (section === 'present') return { kind: 'present', spaceId };
  if (section === 'home') return { kind: 'home', spaceId };
  if (section === 'notifications') return { kind: 'notifications', spaceId };
  if (section === 'settings') return { kind: 'settings', spaceId, section: id || 'profile' };
  if (section === 'todo') {
    if (!id) return { kind: 'todo', spaceId, view: 'today' };
    if ((TODO_VIEWS as string[]).includes(id)) return { kind: 'todo', spaceId, view: id as TodoView };
    if (id === 'l' && extra) return { kind: 'taskList', spaceId, listId: extra };
    if (id === 't' && extra) return { kind: 'task', spaceId, taskId: extra };
  }
  return null;
}

// The editor document a page edits, for "unsaved changes" dots and the outline.
export function docKeyOf(path: string): string | null {
  const place = parsePlace(path);
  if (place?.kind === 'item') return `item:${place.itemId}`;
  if (place?.kind === 'notes') return `folder:${place.folderId}`;
  return null;
}

export const notesPath = (spaceId: string, folderId: string) => `/s/${spaceId}/f/${folderId}/notes`;

// To-do pages belong to To-do mode; everything else to Notes.
export const isTodoPlace = (place: Place | null) =>
  place?.kind === 'todo' || place?.kind === 'taskList' || place?.kind === 'task';

export const todoPath = (spaceId: string, view: TodoView = 'today') =>
  view === 'today' ? `/s/${spaceId}/todo` : `/s/${spaceId}/todo/${view}`;
export const taskListPath = (spaceId: string, listId: string) => `/s/${spaceId}/todo/l/${listId}`;
export const taskPath = (spaceId: string, taskId: string) => `/s/${spaceId}/todo/t/${taskId}`;

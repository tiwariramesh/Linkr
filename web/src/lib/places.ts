// The pages a tab can show, read from their path.

export type Place =
  | { kind: 'inbox'; spaceId: string }
  | { kind: 'folder'; spaceId: string; folderId: string }
  | { kind: 'notes'; spaceId: string; folderId: string }
  | { kind: 'item'; spaceId: string; itemId: string }
  | { kind: 'archive'; spaceId: string }
  | { kind: 'trash'; spaceId: string }
  | { kind: 'graph'; spaceId: string }
  | { kind: 'present'; spaceId: string };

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

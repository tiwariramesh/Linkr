import { navigateTo, openOptionsFor } from '@/lib/navigation';
import { notesPath } from '@/lib/places';
import { useStore } from '@/store/store';

// Where links in notes point: "item:<id>", "folder:<id>", or either with "#<blockId>" for one
// block. A note's own document key ("item:<id>", "folder:<id>") is the same form.

export type Target = { kind: 'item' | 'folder'; id: string; block: string | null };

export function parseTarget(target: string): Target | null {
  const match = /^(item|folder):([A-Za-z0-9_-]{1,40})(?:#([A-Za-z0-9_-]{1,64}))?$/.exec(target);
  return match ? { kind: match[1] as Target['kind'], id: match[2], block: match[3] ?? null } : null;
}

export const makeTarget = (docKey: string, block?: string | null) => (block ? `${docKey}#${block}` : docKey);

// The page a target opens: an item, a folder (or its session notes, for a block in them).
export function targetPath(target: string): string | null {
  const parsed = parseTarget(target);
  if (!parsed) return null;
  const { items, folders } = useStore.getState();
  const query = parsed.block ? `?b=${parsed.block}` : '';
  if (parsed.kind === 'item') {
    const item = items[parsed.id];
    return item ? `/s/${item.spaceId}/i/${item.id}${query}` : null;
  }
  const folder = folders[parsed.id];
  if (!folder) return null;
  return parsed.block ? `${notesPath(folder.spaceId, folder.id)}${query}` : `/s/${folder.spaceId}/f/${folder.id}`;
}

export function openTarget(
  target: string,
  event?: { ctrlKey: boolean; metaKey: boolean; altKey: boolean; button?: number }
) {
  const path = targetPath(target);
  if (path) navigateTo(path, event ? openOptionsFor(event) : {});
}

// The current title of what a target points at (null when it's gone).
export function useTargetTitle(target: string): string | null {
  const parsed = parseTarget(target);
  return useStore((state) => {
    if (!parsed) return null;
    const doc = parsed.kind === 'item' ? state.items[parsed.id] : state.folders[parsed.id];
    if (!doc || doc.deletedAt) return null;
    return doc.title;
  });
}

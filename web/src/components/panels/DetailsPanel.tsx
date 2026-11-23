import { useMemo, type ReactNode } from 'react';
import { countWords } from '@/components/editor/NoteSurface';
import { formatSessionDate, hostOf } from '@/lib/format';
import { itemPath } from '@/lib/items';
import { navigateTo } from '@/lib/navigation';
import { folderPath, itemsInFolder } from '@/lib/tree';
import type { Folder, Item } from '@/lib/types';
import { sameLinkElsewhere } from '@/lib/urls';
import { useStore } from '@/store/store';

// Facts about the page: where it lives, when it was saved and changed, how much is written.

const KIND_LABEL: Record<Item['kind'], string> = {
  link: 'Web page',
  note: 'Note',
  file: 'File',
  image: 'Image',
  video: 'Video',
  pdf: 'PDF',
};

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] gap-2 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function FolderLink({ folderId }: { folderId: string | null }) {
  const folders = useStore((state) => state.folders);
  const spaceId = useStore((state) => state.spaceId);
  if (!folderId || !folders[folderId]) {
    return (
      <button type="button" className="hover:underline" onClick={() => spaceId && navigateTo(`/s/${spaceId}`)}>
        Inbox
      </button>
    );
  }
  const path = folderPath(folders, folderId);
  return (
    <button
      type="button"
      className="text-left hover:underline"
      onClick={() => navigateTo(`/s/${folders[folderId].spaceId}/f/${folderId}`)}
    >
      {path.map((folder) => folder.title).join(' / ')}
    </button>
  );
}

export function ItemDetails({ item }: { item: Item }) {
  const items = useStore((state) => state.items);
  const folders = useStore((state) => state.folders);
  const highlights = useStore((state) => Object.values(state.highlights).filter((h) => h.itemId === item.id).length);
  const others = useMemo(() => sameLinkElsewhere(items, item), [items, item]);
  return (
    <dl className="divide-border/60 divide-y px-4 py-2">
      <Row label="Type">{KIND_LABEL[item.kind]}</Row>
      {item.url && (
        <Row label="Address">
          <a href={item.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
            {hostOf(item.url) || item.url}
          </a>
        </Row>
      )}
      <Row label="In">
        <FolderLink folderId={item.folderId} />
      </Row>
      <Row label="Saved">{when(item.createdAt)}</Row>
      <Row label="Changed">{when(item.updatedAt)}</Row>
      <Row label="Notes">{item.notes.trim() ? `${countWords(item.notes)} words` : 'None yet'}</Row>
      {item.kind === 'link' && <Row label="Highlights">{highlights || 'None yet'}</Row>}
      {others.length > 0 && (
        <Row label="Also in">
          <ul className="grid gap-1">
            {others.map((other) => (
              <li key={other.id}>
                <button type="button" className="text-left hover:underline" onClick={() => navigateTo(itemPath(other))}>
                  {other.folderId && folders[other.folderId]
                    ? folderPath(folders, other.folderId)
                        .map((folder) => folder.title)
                        .join(' / ')
                    : 'Inbox'}
                  {other.deletedAt && ' (in Trash)'}
                </button>
              </li>
            ))}
          </ul>
        </Row>
      )}
    </dl>
  );
}

export function FolderDetails({ folder }: { folder: Folder }) {
  const items = useStore((state) => state.items);
  const folders = useStore((state) => state.folders);
  const count = useMemo(() => itemsInFolder(items, folder.id, 'manual').length, [items, folder.id]);
  const subfolders = Object.values(folders).filter((f) => f.parentId === folder.id && !f.deletedAt).length;
  return (
    <dl className="divide-border/60 divide-y px-4 py-2">
      <Row label="Type">{folder.sessionDate ? 'Session' : 'Folder'}</Row>
      {folder.sessionDate && <Row label="Date">{formatSessionDate(folder.sessionDate)}</Row>}
      {folder.term && <Row label="Term">{folder.term}</Row>}
      <Row label="In">
        <FolderLink folderId={folder.parentId} />
      </Row>
      <Row label="Items">{count}</Row>
      {subfolders > 0 && <Row label="Subfolders">{subfolders}</Row>}
      <Row label="Notes">{folder.notes.trim() ? `${countWords(folder.notes)} words` : 'None yet'}</Row>
      <Row label="Public link">{folder.shareToken ? 'On' : 'Off'}</Row>
      <Row label="Created">{when(folder.createdAt)}</Row>
      <Row label="Changed">{when(folder.updatedAt)}</Row>
    </dl>
  );
}

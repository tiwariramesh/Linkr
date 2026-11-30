import { ArrowLeft, FolderOpen, Inbox, Lock, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { confirmAction } from '@/components/ConfirmHost';
import { FolderGlyph } from '@/components/folders/FolderGlyph';
import { isShared } from '@/components/shell/SpaceSwitcher';
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { api } from '@/lib/api';
import { navigateMain } from '@/lib/navigation';
import { folderPath, folderStatus } from '@/lib/tree';
import type { Folder, Space } from '@/lib/types';
import { moveToSpace, useStore } from '@/store/store';
import { askMoveToSpace, useUi } from '@/store/ui';

const plural = (count: number, one: string) => `${count} ${count === 1 ? one : `${one}s`}`;

// "Move to space…", Notion-style: choose a space you can edit, then where in it. Folders go with
// everything inside them; tags are matched by name there.
export function MoveToSpaceDialog() {
  const moving = useUi((state) => state.movingToSpace);
  const spaces = useStore((state) => state.spaces);
  const here = useStore((state) => state.spaces.find((space) => space.id === state.spaceId));
  const localFolders = useStore((state) => state.folders);
  const localItems = useStore((state) => state.items);
  const [target, setTarget] = useState<Space | null>(null);
  const [folders, setFolders] = useState<Record<string, Folder> | null>(null);

  const choices = spaces.filter((space) => space.id !== here?.id && space.role !== 'viewer');
  const onlyFolders = !!moving && moving.itemIds.length === 0;
  const what = !moving
    ? ''
    : moving.folderIds.length === 1 && !moving.itemIds.length
      ? `“${localFolders[moving.folderIds[0]]?.title ?? 'this folder'}”`
      : moving.itemIds.length === 1 && !moving.folderIds.length
        ? `“${localItems[moving.itemIds[0]]?.title || 'this item'}”`
        : [
            moving.folderIds.length && plural(moving.folderIds.length, 'folder'),
            moving.itemIds.length && plural(moving.itemIds.length, 'item'),
          ]
            .filter(Boolean)
            .join(' and ');

  useEffect(() => {
    if (!target) return;
    let live = true;
    setFolders(null);
    api
      .get<{ folders: Folder[] }>(`/spaces/${target.id}/snapshot`)
      .then((snapshot) => live && setFolders(Object.fromEntries(snapshot.folders.map((f) => [f.id, f]))))
      .catch(() => live && setFolders({}));
    return () => {
      live = false;
    };
  }, [target]);

  const options = useMemo(
    () =>
      Object.values(folders ?? {})
        .filter((folder) => folderStatus(folders!, folder.id) === 'active')
        .map((folder) => ({
          folder,
          path: folderPath(folders!, folder.id)
            .map((f) => f.title)
            .join(' / '),
        }))
        .sort((a, b) => a.path.localeCompare(b.path)),
    [folders]
  );

  const close = () => {
    askMoveToSpace(null);
    setTarget(null);
  };

  const move = async (targetFolderId: string | null) => {
    if (!moving || !target || !here) return;
    const into = isShared(target);
    const from = isShared(here);
    // Crossing between private and shared changes who can see it: say so.
    const notes: string[] = [];
    if (into) notes.push(`Everyone in ${target.name} will see ${what}.`);
    if (from) notes.push(`People in ${here.name} will lose access to ${what}.`);
    notes.push('Links between notes that move and notes that stay keep working but may point across spaces.');
    if (
      (into || from) &&
      !(await confirmAction({
        title: `Move ${what} to ${target.name}?`,
        description: notes.join(' '),
        confirmLabel: 'Move',
        destructive: false,
      }))
    )
      return;
    const destination = target;
    close();
    const result = await moveToSpace({ spaceId: destination.id, ...moving, targetFolderId });
    if (!result) return;
    toast.success(`Moved to ${destination.name}`, {
      description: result.tagsCreated ? `${plural(result.tagsCreated, 'tag')} added there.` : undefined,
      action: { label: 'Open', onClick: () => navigateMain(`/s/${destination.id}`) },
    });
  };

  const personal = choices.filter((space) => !isShared(space));
  const shared = choices.filter(isShared);
  const spaceItem = (space: Space) => (
    <CommandItem key={space.id} value={`${space.name} ${space.id}`} onSelect={() => setTarget(space)}>
      {isShared(space) ? <Users /> : <Lock />}
      <span className="flex-1 truncate">{space.name}</span>
      {isShared(space) && space.memberCount ? (
        <span className="text-muted-foreground text-xs tabular-nums">{plural(space.memberCount, 'person')}</span>
      ) : null}
    </CommandItem>
  );

  return (
    <CommandDialog
      open={!!moving}
      onOpenChange={(open) => !open && close()}
      title="Move to space"
      description="Choose a space, then where in it"
    >
      <Command key={target?.id ?? 'spaces'}>
        <CommandInput placeholder={target ? `Where in ${target.name}?` : `Move ${what} to…`} />
        <CommandList>
          {!target ? (
            <>
              <CommandEmpty>No other space you can edit.</CommandEmpty>
              {personal.length > 0 && <CommandGroup heading="Personal">{personal.map(spaceItem)}</CommandGroup>}
              {shared.length > 0 && <CommandGroup heading="Shared">{shared.map(spaceItem)}</CommandGroup>}
            </>
          ) : (
            <>
              <CommandEmpty>{folders ? 'No folder found.' : 'Loading…'}</CommandEmpty>
              <CommandGroup heading={target.name}>
                <CommandItem value="back" onSelect={() => setTarget(null)}>
                  <ArrowLeft /> Other spaces
                </CommandItem>
                <CommandItem value="top inbox" onSelect={() => void move(null)}>
                  {onlyFolders ? <FolderOpen /> : <Inbox />} {onlyFolders ? 'Top level' : 'Inbox'}
                </CommandItem>
                {options.map(({ folder, path }) => (
                  <CommandItem key={folder.id} value={`${path} ${folder.id}`} onSelect={() => void move(folder.id)}>
                    <FolderGlyph folder={folder} />
                    <span className="truncate">{path}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}

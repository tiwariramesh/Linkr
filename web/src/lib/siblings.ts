import { useMemo } from 'react';
import { readInboxView } from '@/lib/inbox-view';
import { itemsInFolder } from '@/lib/tree';
import type { Item } from '@/lib/types';
import { useStore } from '@/store/store';

// An item's place among the others in its folder, in the order the folder shows them: "2 of 5",
// and the items before and after it.
export function useSiblings(item: Item | undefined) {
  const items = useStore((state) => state.items);
  const folder = useStore((state) => (item?.folderId ? state.folders[item.folderId] : undefined));
  return useMemo(() => {
    if (!item) return { index: -1, count: 0, previous: undefined, next: undefined };
    const sort = (folder ? folder.view.sort : readInboxView().sort) ?? 'manual';
    const list = itemsInFolder(items, item.folderId, sort);
    const index = list.findIndex((sibling) => sibling.id === item.id);
    return {
      index,
      count: list.length,
      previous: index > 0 ? list[index - 1] : undefined,
      next: index >= 0 ? list[index + 1] : undefined,
    };
  }, [items, item, folder]);
}

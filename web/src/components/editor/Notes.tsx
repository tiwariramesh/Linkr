import { Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { BlockEditor } from '@/components/editor/BlockEditor';
import { api } from '@/lib/api';
import type { Folder, Item } from '@/lib/types';
import { updateFolder, updateItem, useCanEdit } from '@/store/store';

type Variant = 'page' | 'panel';

// A folder's session notes: the plan, talking points, what happened.
// editable: false shows them read-only (Viewing) to someone who could edit them.
export function SessionNotes({
  folder,
  variant = 'panel',
  editable = true,
}: {
  folder: Folder;
  variant?: Variant;
  editable?: boolean;
}) {
  const canEdit = useCanEdit() && editable;
  return (
    <BlockEditor
      key={folder.id}
      body={folder.body}
      fallbackText={folder.notes}
      placeholder="Session notes: the plan, talking points, what happened…"
      folderId={folder.id}
      editable={canEdit}
      ai={{ folderId: folder.id }}
      variant={variant}
      docKey={`folder:${folder.id}`}
      onSave={({ body, text }) => void updateFolder(folder.id, { body, notes: text })}
      className={variant === 'panel' ? 'h-full' : undefined}
    />
  );
}

// An item's notes. For a note item this is the note itself (its title is edited separately).
// `register` and `placeholder`: notes in a card beside a file or link stand in for the page's editor.
export function ItemNotes({
  item,
  variant = 'panel',
  editable = true,
  register,
  placeholder,
  className,
}: {
  item: Item;
  variant?: Variant;
  editable?: boolean;
  register?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const canEdit = useCanEdit() && editable;
  return (
    <BlockEditor
      key={item.id}
      body={item.body}
      fallbackText={item.notes}
      placeholder={
        placeholder ??
        (item.kind === 'note'
          ? 'Start writing…'
          : variant === 'page'
            ? 'What you learned, why it matters, questions to ask… (type “/” for more)'
            : 'Why it matters, what to point out, questions to ask…')
      }
      register={register}
      folderId={item.folderId}
      editable={canEdit}
      ai={{ itemId: item.id, kind: item.kind }}
      variant={variant}
      docKey={`item:${item.id}`}
      onSave={({ body, text }) => void updateItem(item.id, { body, notes: text })}
      className={className ?? (variant === 'panel' ? 'h-full' : undefined)}
    />
  );
}

type Draft = { body: string | null; notes: string };

// Your private draft for a folder: thoughts before they're ready for the shared session notes. Nobody
// else in the space can see it, viewers included; it follows you across your own devices.
export function DraftNotes({ folder }: { folder: Folder }) {
  const [draft, setDraft] = useState<Draft | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .get<Draft | null>(`/folders/${folder.id}/draft`)
        .then((found) => !cancelled && setDraft(found ?? { body: null, notes: '' }))
        .catch(() => {});
    void load();
    // Saved on another of your devices.
    const onDraft = (event: Event) => {
      if ((event as CustomEvent<string>).detail === folder.id) void load();
    };
    window.addEventListener('linkr:draft', onDraft);
    return () => {
      cancelled = true;
      window.removeEventListener('linkr:draft', onDraft);
    };
  }, [folder.id]);

  if (!draft) return <p className="text-muted-foreground p-4 text-sm">Loading your draft…</p>;
  return (
    <div className="flex h-full flex-col">
      <p className="text-muted-foreground flex items-center gap-1.5 px-4 pt-3 text-xs">
        <Lock className="size-3.5" /> Only you can see this draft
      </p>
      <BlockEditor
        key={folder.id}
        body={draft.body}
        fallbackText={draft.notes}
        placeholder="A private draft: ideas before they’re ready to share…"
        // Uploads would become folder items everyone can see, so drafts take text only.
        folderId={undefined}
        ai={{ folderId: folder.id }}
        onSave={({ body, text }) =>
          void api
            .put(`/folders/${folder.id}/draft`, { body, notes: text })
            .catch(() => toast.error('Couldn’t save your draft'))
        }
        className="min-h-0 flex-1"
      />
    </div>
  );
}

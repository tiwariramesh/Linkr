import { NotebookPen } from 'lucide-react';
import { useParams } from 'react-router';
import { SessionNotes } from '@/components/editor/Notes';
import { countWords, NoteSurface, type Crumb } from '@/components/editor/NoteSurface';
import { PanelArea } from '@/components/panels/PanelArea';
import { Skeleton } from '@/components/ui/skeleton';
import { formatSessionDate } from '@/lib/format';
import { navigateTo } from '@/lib/navigation';
import { folderPath, folderStatus } from '@/lib/tree';
import { usePageMode } from '@/store/chrome';
import { useCanEdit, useStore } from '@/store/store';

// A folder's session notes in a tab of their own: the plan, talking points, what happened.

export function SessionNotesPage() {
  const { folderId } = useParams();
  return <SessionNotesView key={folderId} />;
}

function SessionNotesView() {
  const { spaceId, folderId = '' } = useParams();
  const ready = useStore((state) => state.spaceId === spaceId && !state.loading);
  const folder = useStore((state) => state.folders[folderId]);
  const folders = useStore((state) => state.folders);
  const trashed = useStore((state) =>
    state.folders[folderId] ? folderStatus(state.folders, folderId) === 'trashed' : false
  );
  const canEdit = useCanEdit() && !trashed;
  // Editing or Viewing, chosen in the browser bar.
  const editing = usePageMode(`folder:${folderId}`, 'session', canEdit) === 'write';

  if (!ready) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4 p-10">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (!folder) {
    return <div className="text-muted-foreground p-10 text-center text-sm">This folder doesn’t exist any more.</div>;
  }

  const crumbs: Crumb[] = folderPath(folders, folder.id).map((f) => ({
    label: f.title,
    onOpen: () => navigateTo(`/s/${f.spaceId}/f/${f.id}`),
  }));
  const words = countWords(folder.notes);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1">
        <section className="min-h-0 min-w-0 flex-1">
          <NoteSurface
            docKey={`folder:${folder.id}`}
            crumbs={crumbs}
            icon={<NotebookPen />}
            title={
              <h1 className="text-3xl leading-tight font-bold tracking-tight sm:text-[2.5rem]">
                {folder.title}
                <span className="text-muted-foreground block text-base font-medium tracking-normal">Session notes</span>
              </h1>
            }
            editable={editing}
            exportTitle={`${folder.title}: session notes`}
            details={[
              folder.sessionDate && formatSessionDate(folder.sessionDate),
              folder.term,
              words > 0 && `${words} ${words === 1 ? 'word' : 'words'}`,
            ]}
          >
            <SessionNotes folder={folder} variant="page" editable={editing} />
          </NoteSurface>
        </section>
        <PanelArea kind="session" folder={folder} docKey={`folder:${folder.id}`} />
      </div>
    </div>
  );
}

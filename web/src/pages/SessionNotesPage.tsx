import { FolderOpen, NotebookPen, Presentation } from 'lucide-react';
import { useParams } from 'react-router';
import { SessionNotes } from '@/components/editor/Notes';
import { countWords, NoteSurface, type Crumb } from '@/components/editor/NoteSurface';
import { PanelArea } from '@/components/panels/PanelArea';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatSessionDate } from '@/lib/format';
import { navigateTo } from '@/lib/navigation';
import { startPresenting } from '@/lib/present';
import { folderPath, folderStatus } from '@/lib/tree';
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

  const folderUrl = `/s/${folder.spaceId}/f/${folder.id}`;
  const crumbs: Crumb[] = folderPath(folders, folder.id).map((f) => ({
    label: f.title,
    onOpen: () => navigateTo(`/s/${f.spaceId}/f/${f.id}`),
  }));
  const words = countWords(folder.notes);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-11 shrink-0 items-center gap-1 border-b px-3">
        <NotebookPen className="text-primary size-4 shrink-0" />
        <p className="min-w-0 flex-1 truncate text-sm font-medium">
          {folder.title} <span className="text-muted-foreground font-normal">· Session notes</span>
        </p>
        <Button variant="ghost" size="sm" onClick={() => navigateTo(folderUrl)} title="Open the folder">
          <FolderOpen /> <span className="hidden sm:inline">Folder</span>
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="hidden sm:inline-flex"
          onClick={() => startPresenting(folder.spaceId, folder.id)}
          aria-label="Present this folder"
          title="Present this folder full screen"
        >
          <Presentation />
        </Button>
      </header>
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
            editable={canEdit}
            exportTitle={`${folder.title}: session notes`}
            details={[
              folder.sessionDate && formatSessionDate(folder.sessionDate),
              folder.term,
              words > 0 && `${words} ${words === 1 ? 'word' : 'words'}`,
            ]}
          >
            <SessionNotes folder={folder} variant="page" />
          </NoteSurface>
        </section>
        <PanelArea kind="session" folder={folder} docKey={`folder:${folder.id}`} />
      </div>
    </div>
  );
}

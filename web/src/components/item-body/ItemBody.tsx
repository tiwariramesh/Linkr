import { FileDown, Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { DocumentArticle, DocumentFile } from '@/components/preview/DocumentFile';
import { Preview, type LinkMode } from '@/components/preview/Preview';
import { documentFormat, saveBack, useItemChoices } from '@/lib/document-files';
import { videoEmbedUrl } from '@/lib/embed';
import { useNoText } from '@/lib/link-readability';
import type { Item } from '@/lib/types';
import { useCanEdit } from '@/store/store';
import { DetailsCard, LinkedPagesCard, NotesCard, WithCards } from './Cards';
import { DocChoiceHost } from './DocChoice';
import { FileView } from './FileView';
import { NoTextLink } from './NoTextLink';
import { NotesBeside } from './NotesBeside';

// The body of an item's page, below the app's bar, in Viewing (read) or Editing (write):
// - files that aren't text: the file with notes, linked pages and details beside it;
// - links Linkr can't show or read: what the link is and how to open it, with notes beside it;
// - readable links, when writing: the page beside framed notes about it;
// - text files: the file as it is; writing asks what that means (DocChoice), then edits the file
//   itself, makes a new note from it, or writes notes beside it.
// Everything else is the item's own preview, or its notes as a page (`writePage`).

type Layout = 'file' | 'no-text' | 'link-notes' | 'doc' | 'doc-beside' | 'doc-notes' | 'doc-edit' | 'preview' | 'write' | 'wait';

function useLayout(item: Item | undefined, writing: boolean): Layout {
  const choice = useItemChoices((state) => (item ? state[item.id] : undefined));
  const noText = useNoText(item);
  if (!item || item.kind === 'note') return 'write';
  const format = documentFormat(item);
  if (item.file && !format) return writing ? 'write' : 'file';
  if (format) {
    if (choice === 'beside') return writing ? 'doc-notes' : 'doc-beside';
    if (writing) return choice === 'file' ? 'doc-edit' : 'write';
    return 'doc';
  }
  if (item.kind === 'link' && !videoEmbedUrl(item.url)) {
    if (noText === undefined) return 'wait';
    if (noText) return 'no-text';
    return writing ? 'link-notes' : 'preview';
  }
  return writing ? 'write' : 'preview';
}

// Whether the body shows the notes (or the page) itself, so the side panels shouldn't repeat them.
export function useNotesInBody(item: Item | undefined, writing: boolean) {
  const layout = useLayout(item, writing);
  return ['file', 'no-text', 'link-notes', 'doc-beside', 'doc-notes'].includes(layout);
}

export function ItemBody({
  item,
  writing,
  linkMode,
  onModeChange,
  writePage,
}: {
  item: Item;
  writing: boolean;
  linkMode: LinkMode;
  onModeChange: (mode: LinkMode) => void;
  writePage: ReactNode;
}) {
  const layout = useLayout(item, writing);
  const noText = useNoText(item);
  const canEdit = useCanEdit();
  const format = documentFormat(item);
  let body: ReactNode;
  switch (layout) {
    case 'wait':
      body = (
        <div className="text-muted-foreground flex h-full items-center justify-center">
          <Loader2 className="size-5 animate-spin" />
        </div>
      );
      break;
    case 'file':
      body = <FileView item={item} />;
      break;
    case 'no-text':
      body = <NoTextLink item={item} reason={noText!} />;
      break;
    case 'link-notes':
      body = (
        <NotesBeside
          item={item}
          label="The page"
          view={linkMode}
          onView={onModeChange}
          page={<Preview item={item} mode={linkMode} onModeChange={onModeChange} />}
        />
      );
      break;
    case 'doc':
      body = <DocumentFile item={item} />;
      break;
    case 'doc-beside':
      body = (
        <WithCards
          main={<DocumentFile item={item} />}
          cards={
            <>
              <NotesCard item={item} title="Notes about this file" placeholder="Type / for blocks, @ to link a page…" />
              <LinkedPagesCard item={item} />
              <DetailsCard item={item} />
            </>
          }
        />
      );
      break;
    case 'doc-notes':
      body = (
        <NotesBeside
          item={item}
          label="The file"
          page={
            <div className="h-full overflow-y-auto">
              <DocumentArticle item={item} />
            </div>
          }
        />
      );
      break;
    case 'doc-edit':
      // Editing the file itself: its text is the notes, saved back to the file when asked.
      body = (
        <div className="flex h-full min-h-0 flex-col">
          <div className="bg-primary/5 border-border/60 flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2 text-[13px]">
            <span className="text-muted-foreground min-w-0 flex-1">
              Editing <strong className="text-foreground font-semibold">{item.file?.name}</strong>. Changes are kept here
              until you save them to the file; the file’s history keeps the old version.
            </span>
            {canEdit && format && (
              <Button size="sm" className="h-7" onClick={() => void saveBack(item, format)}>
                <FileDown /> Save to file
              </Button>
            )}
          </div>
          <div className="min-h-0 flex-1">{writePage}</div>
        </div>
      );
      break;
    case 'write':
      body = writePage;
      break;
    default:
      body = <Preview item={item} mode={linkMode} onModeChange={onModeChange} />;
  }
  return (
    <>
      {body}
      {format && <DocChoiceHost itemId={item.id} />}
    </>
  );
}

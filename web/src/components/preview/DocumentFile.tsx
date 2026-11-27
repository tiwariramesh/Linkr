import { Download, FileDown, Loader2, PenLine } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { documentFormat, documentHtml, editAsNote, saveBack } from '@/lib/document-files';
import { fileUrl } from '@/lib/items';
import type { Item } from '@/lib/types';
import { useCanEdit } from '@/store/store';

// An uploaded .md or .docx file in Read mode: shown as a page, with "Edit as note" and, once it has
// been edited, saving it back over the file. Viewers only read.
export function DocumentFile({ item }: { item: Item }) {
  const canEdit = useCanEdit();
  const format = documentFormat(item);
  const [html, setHtml] = useState<string | null | undefined>(undefined);
  const fileId = item.file?.id;
  useEffect(() => {
    let live = true;
    setHtml(undefined);
    documentHtml(item)
      .then((value) => live && setHtml(value))
      .catch(() => live && setHtml(null));
    return () => {
      live = false;
    };
    // The page follows the file, not every change to the item.
  }, [fileId]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b px-3 py-1.5">
        <span className="text-muted-foreground mr-auto truncate text-xs">{item.file?.name}</span>
        {canEdit && (
          <Button size="sm" variant="outline" onClick={() => void editAsNote(item)}>
            <PenLine /> Edit as note
          </Button>
        )}
        {canEdit && item.body && format && (
          <Button size="sm" variant="ghost" onClick={() => void saveBack(item, format)}>
            <FileDown /> Save back as .{format}
          </Button>
        )}
        {item.file && (
          <Button size="sm" variant="ghost" asChild>
            <a href={fileUrl(item.file, true)} download={item.file.name}>
              <Download /> Download
            </a>
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {html === undefined ? (
          <Loader2 className="text-muted-foreground mx-auto mt-16 size-5 animate-spin" />
        ) : html === null ? (
          <p className="text-muted-foreground mt-16 text-center text-sm">This file couldn’t be shown. Download it instead.</p>
        ) : (
          <article
            className="prose prose-sm dark:prose-invert mx-auto max-w-3xl px-6 py-8 sm:prose-base"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        )}
      </div>
    </div>
  );
}

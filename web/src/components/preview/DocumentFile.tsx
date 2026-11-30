import { Download, FileDown, Loader2, PenLine } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { documentFormat, documentHtml, FORMAT_LABEL, saveBack, startWriting, useItemChoices } from '@/lib/document-files';
import { fileUrl } from '@/lib/items';
import type { Item } from '@/lib/types';
import { useCanEdit } from '@/store/store';

// An uploaded .md, .txt or .docx file, shown as it is: headings, paragraphs (Word's empty ones
// kept as spacing), line breaks, styles, lists, tables, images and links.
export function DocumentArticle({ item }: { item: Item }) {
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

  if (html === undefined) return <Loader2 className="text-muted-foreground mx-auto mt-16 size-5 animate-spin" />;
  if (html === null)
    return <p className="text-muted-foreground mt-16 text-center text-sm">This file couldn’t be shown. Download it instead.</p>;
  return (
    <article
      className={
        'prose prose-sm dark:prose-invert sm:prose-base mx-auto max-w-3xl px-6 py-8 ' +
        // Word's empty paragraphs are its spacing; tables keep their grid; plain text keeps its lines.
        '[&_p:empty]:min-h-[1lh] [&_table]:border-collapse [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:px-2 [&_th]:py-1 [&_td_p]:my-0 [&_th_p]:my-0 [&_img]:rounded-md' +
        (format === 'txt' ? ' font-mono text-[0.92em] [&_p]:whitespace-pre-wrap' : '')
      }
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

// The file in Viewing, with ways to write with it, save edits back, or download it.
export function DocumentFile({ item }: { item: Item }) {
  const canEdit = useCanEdit();
  const format = documentFormat(item);
  const choice = useItemChoices((state) => state[item.id]);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-border/60 flex h-10 shrink-0 items-center gap-1.5 border-b px-3">
        <strong className="min-w-0 truncate text-[13px] font-semibold">{item.file?.name}</strong>
        <span className="text-muted-foreground mr-auto hidden truncate text-xs sm:inline">
          {format && FORMAT_LABEL[format]} · shown as it is
        </span>
        {canEdit && (
          <Button size="sm" variant="outline" className="h-7" onClick={() => void startWriting(item)}>
            <PenLine /> Write
          </Button>
        )}
        {canEdit && item.body && format && choice === 'file' && (
          <Button size="sm" variant="ghost" className="h-7" onClick={() => void saveBack(item, format)}>
            <FileDown /> Save to file
          </Button>
        )}
        {item.file && (
          <Button size="sm" variant="ghost" className="h-7" asChild>
            <a href={fileUrl(item.file, true)} download={item.file.name}>
              <Download /> Download
            </a>
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <DocumentArticle item={item} />
      </div>
    </div>
  );
}

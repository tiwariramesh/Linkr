import { Download, Loader2, Minus, Plus } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatBytes } from '@/lib/format';
import { fileExtension, fileUrl } from '@/lib/items';
import type { Item } from '@/lib/types';
import { DetailsCard, LinkedPagesCard, NotesCard, WithCards } from './Cards';

// A file that isn't text (an image, PDF, audio, video or anything else) in Viewing: the file with
// the controls it needs, and beside it notes about it, linked pages and details.

const PdfViewer = lazy(() => import('@/components/preview/PdfViewer').then((m) => ({ default: m.PdfViewer })));

const Spinner = () => (
  <div className="text-muted-foreground flex h-full items-center justify-center">
    <Loader2 className="size-5 animate-spin" />
  </div>
);

function typeLabel(item: Item) {
  const mime = item.file?.mime ?? '';
  if (mime === 'application/pdf') return 'PDF';
  if (mime.startsWith('image/')) return `${fileExtension(item.file!.name) || 'Image'} image`;
  if (mime.startsWith('video/')) return 'Video';
  if (mime.startsWith('audio/')) return 'Audio';
  return fileExtension(item.file?.name ?? '') ? `${fileExtension(item.file!.name)} file` : 'File';
}

const ZOOMS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3];

function FileBar({ item, zoom, onZoom }: { item: Item; zoom?: number | null; onZoom?: (zoom: number | null) => void }) {
  const file = item.file!;
  const step = (direction: 1 | -1) => {
    const current = zoom ?? 1;
    const next = direction > 0 ? ZOOMS.find((z) => z > current + 0.01) : [...ZOOMS].reverse().find((z) => z < current - 0.01);
    if (next) onZoom?.(next);
  };
  return (
    <div className="border-border/60 text-muted-foreground flex h-10 shrink-0 items-center gap-2.5 border-b px-3.5 text-[13px]">
      <strong className="text-foreground min-w-0 truncate font-semibold">{file.name}</strong>
      <span className="hidden shrink-0 sm:inline">
        {typeLabel(item)} · {formatBytes(file.size)}
      </span>
      <span className="flex-1" />
      {onZoom && (
        <span className="flex items-center">
          <Button variant="ghost" size="icon-sm" aria-label="Zoom out" title="Zoom out" onClick={() => step(-1)}>
            <Minus />
          </Button>
          <button
            type="button"
            className="hover:text-foreground w-12 text-center tabular-nums"
            title={zoom ? 'Fit to the window' : 'Actual size'}
            onClick={() => onZoom(zoom ? null : 1)}
          >
            {zoom ? `${Math.round(zoom * 100)}%` : 'Fit'}
          </button>
          <Button variant="ghost" size="icon-sm" aria-label="Zoom in" title="Zoom in" onClick={() => step(1)}>
            <Plus />
          </Button>
        </span>
      )}
      <Button variant="outline" size="sm" className="h-7" asChild>
        <a href={fileUrl(file, true)} download={file.name}>
          <Download /> Download
        </a>
      </Button>
    </div>
  );
}

function ImageFile({ item }: { item: Item }) {
  const [zoom, setZoom] = useState<number | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  return (
    <>
      <FileBar item={item} zoom={zoom} onZoom={setZoom} />
      <div className="bg-muted/60 flex min-h-0 flex-1 overflow-auto p-6">
        <img
          src={fileUrl(item.file!)}
          alt={item.title}
          onLoad={(event) => setNatural({ w: event.currentTarget.naturalWidth, h: event.currentTarget.naturalHeight })}
          className={zoom ? 'm-auto max-w-none shadow-sm' : 'm-auto max-h-full max-w-full object-contain shadow-sm'}
          style={zoom && natural ? { width: natural.w * zoom, height: natural.h * zoom } : undefined}
        />
      </div>
    </>
  );
}

function FilePreview({ item }: { item: Item }) {
  const file = item.file!;
  const src = fileUrl(file);
  if (!file.id) return <Spinner />;
  if (file.mime === 'application/pdf') {
    // The PDF viewer has its own page, zoom and download controls.
    return (
      <Suspense fallback={<Spinner />}>
        <PdfViewer key={src} item={item} src={src} />
      </Suspense>
    );
  }
  if (file.mime.startsWith('image/')) return <ImageFile item={item} />;
  if (file.mime.startsWith('video/')) {
    return (
      <>
        <FileBar item={item} />
        <div className="flex min-h-0 flex-1 items-center justify-center bg-black">
          <video src={src} controls className="max-h-full max-w-full" />
        </div>
      </>
    );
  }
  return (
    <>
      <FileBar item={item} />
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
        {file.mime.startsWith('audio/') ? (
          <audio src={src} controls className="w-full max-w-md" />
        ) : (
          <p className="text-muted-foreground max-w-sm text-sm">
            This type of file can’t be shown here. Download it to open it on your device.
          </p>
        )}
      </div>
    </>
  );
}

export function FileView({ item }: { item: Item }) {
  return (
    <WithCards
      main={<FilePreview item={item} />}
      cards={
        <>
          <NotesCard
            item={item}
            title="Notes about this file"
            placeholder="Type / for blocks, @ to link a page…"
          />
          <LinkedPagesCard item={item} />
          <DetailsCard item={item} />
        </>
      }
    />
  );
}

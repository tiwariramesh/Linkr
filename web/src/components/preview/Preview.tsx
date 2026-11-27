import { BookOpen, Download, Loader2 } from 'lucide-react';
import { lazy, Suspense, useRef } from 'react';
import { Message } from '@/components/preview/Message';
import { Reader } from '@/components/preview/Reader';
import { Button } from '@/components/ui/button';
import { videoEmbedUrl } from '@/lib/embed';
import { formatBytes } from '@/lib/format';
import { documentFormat } from '@/lib/document-files';
import { fileUrl } from '@/lib/items';
import { useSeekable } from '@/lib/player';
import type { Item } from '@/lib/types';

// Markdown and Word files: shown as a page (the readers load when needed).
const DocumentFile = lazy(() => import('@/components/preview/DocumentFile').then((m) => ({ default: m.DocumentFile })));
// pdf.js is large: it loads when a PDF is first opened.
const PdfViewer = lazy(() => import('@/components/preview/PdfViewer').then((m) => ({ default: m.PdfViewer })));

const Spinner = () => (
  <div className="text-muted-foreground flex h-full items-center justify-center">
    <Loader2 className="size-5 animate-spin" />
  </div>
);

function Pdf({ item, src }: { item: Item; src: string }) {
  return (
    <Suspense fallback={<Spinner />}>
      <PdfViewer key={src} item={item} src={src} />
    </Suspense>
  );
}

// A YouTube or Vimeo player; the transcript panel can move YouTube ones to a line.
function Player({ item, src }: { item: Item; src: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  useSeekable(item.id, frame);
  return (
    <div className="flex h-full items-center justify-center bg-black">
      <iframe
        ref={frame}
        src={src}
        title={item.title}
        className="aspect-video max-h-full w-full border-0"
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  );
}

export type LinkMode = 'live' | 'reader';

// Pages that allow framing open live; the rest open as their saved reader copy.
export const defaultMode = (item: Item): LinkMode => (item.frameable ? 'live' : 'reader');

// The item itself: a player, viewer, the live page or its reader copy.
export function Preview({
  item,
  mode,
  onModeChange,
}: {
  item: Item;
  mode: LinkMode;
  onModeChange: (mode: LinkMode) => void;
}) {
  const frame = 'size-full border-0 bg-white';

  if (item.file) {
    const src = fileUrl(item.file);
    const mime = item.file.mime;
    if (!item.file.id) return <Message item={item} text="Uploading…" />;
    if (mime.startsWith('image/')) {
      return (
        <div className="bg-muted/40 flex h-full items-center justify-center p-4">
          <img src={src} alt={item.title} className="max-h-full max-w-full rounded-md object-contain shadow-sm" />
        </div>
      );
    }
    if (mime.startsWith('video/')) {
      return (
        <div className="flex h-full items-center justify-center bg-black">
          <video src={src} controls className="max-h-full max-w-full" />
        </div>
      );
    }
    if (mime.startsWith('audio/')) {
      return (
        <Message item={item} text={item.file.name}>
          <audio src={src} controls className="w-72" />
        </Message>
      );
    }
    if (documentFormat(item)) {
      return (
        <Suspense>
          <DocumentFile item={item} />
        </Suspense>
      );
    }
    if (mime === 'application/pdf') return <Pdf item={item} src={src} />;
    if (mime === 'text/plain') {
      return <iframe src={src} title={item.title} className={frame} />;
    }
    return (
      <Message
        item={item}
        text={`${item.file.name} · ${formatBytes(item.file.size)}. This type of file can’t be shown here.`}
      >
        <Button variant="outline" size="sm" asChild>
          <a href={fileUrl(item.file, true)} download={item.file.name}>
            <Download /> Download
          </a>
        </Button>
      </Message>
    );
  }

  const player = videoEmbedUrl(item.url);
  if (player) return <Player item={item} src={player} />;

  // A link to a PDF: the server fetches it once, so it opens in the same viewer as uploads.
  if (item.kind === 'pdf' && item.url) return <Pdf item={item} src={`/api/items/${item.id}/pdf`} />;

  if (item.kind === 'image') {
    return (
      <div className="bg-muted/40 flex h-full items-center justify-center p-4">
        <img
          src={`/api/items/${item.id}/image`}
          alt={item.title}
          className="max-h-full max-w-full rounded-md object-contain"
        />
      </div>
    );
  }

  if (mode === 'reader' && item.kind === 'link')
    return <Reader key={item.id} item={item} onLive={() => onModeChange('live')} />;

  if (item.frameable === false) {
    return (
      <Message item={item} text={`${item.siteName || 'This site'} doesn’t allow itself to be shown inside other apps.`}>
        {item.kind === 'link' && (
          <Button variant="outline" size="sm" onClick={() => onModeChange('reader')}>
            <BookOpen /> Reader view
          </Button>
        )}
      </Message>
    );
  }
  return (
    // The spinner shows through until the page paints over it.
    <div className="relative size-full">
      <Loader2 className="text-muted-foreground absolute top-1/2 left-1/2 size-5 -translate-1/2 animate-spin" />
      <iframe
        key={item.url}
        src={item.url}
        title={item.title}
        className="relative size-full border-0"
        // The page runs in its own origin; it can't reach Linkr. Popups (its links) open normally.
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation"
        referrerPolicy="no-referrer"
      />
    </div>
  );
}

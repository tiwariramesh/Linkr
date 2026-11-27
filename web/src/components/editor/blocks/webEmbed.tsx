import { createReactBlockSpec } from '@blocknote/react';
import { ExternalLink, Globe, PanelTop, RectangleHorizontal } from 'lucide-react';
import { useEffect, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { videoEmbedUrl } from '@/lib/embed';

// A web page inside a note ("/web page"). Enter a link: the server reads the page once (title,
// picture, and whether the site allows being shown inside other pages), and the block keeps what it
// found in its props, so it draws without fetching again, on public pages too. Sites that allow it
// show live in a frame; the rest (and anyone who prefers) get a link card. YouTube and Vimeo links
// become the video block instead.

type Preview = {
  title: string | null;
  description: string | null;
  image: string | null;
  favicon: string | null;
  siteName: string;
  frameable: boolean;
};

const httpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
};

export const WebEmbed = createReactBlockSpec(
  {
    type: 'webEmbed',
    propSchema: {
      url: { default: '' },
      title: { default: '' },
      description: { default: '' },
      image: { default: '' },
      favicon: { default: '' },
      siteName: { default: '' },
      // '' while the page hasn't been read yet, then 'yes' or 'no'.
      frameable: { default: '' },
      view: { default: 'auto', values: ['auto', 'card'] },
    },
    content: 'none',
  },
  {
    render: function WebEmbedView({ block, editor }) {
      const { url, frameable, view } = block.props;
      const target = httpUrl(url);
      // Read the page once, by whoever can edit the note.
      useEffect(() => {
        if (!target || frameable || !editor.isEditable) return;
        let cancelled = false;
        api
          .get<Preview>(`/link-preview?url=${encodeURIComponent(target.href)}`)
          .then((preview) => ({
            title: preview.title ?? '',
            description: preview.description ?? '',
            image: preview.image ?? '',
            favicon: preview.favicon ?? '',
            siteName: preview.siteName,
            frameable: preview.frameable ? 'yes' : 'no',
          }))
          .catch(() => ({ siteName: target.hostname.replace(/^www\./, ''), frameable: 'no' }))
          .then((props) => {
            if (!cancelled && editor.getBlock(block.id)) editor.updateBlock(block.id, { props } as never);
          });
        return () => {
          cancelled = true;
        };
      }, [target?.href, frameable, editor, block.id]); // eslint-disable-line react-hooks/exhaustive-deps

      if (!target) {
        if (!editor.isEditable) return <div contentEditable={false} />;
        const submit = (event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          const value = new FormData(event.currentTarget).get('url')?.toString().trim() ?? '';
          const link = httpUrl(value) ?? httpUrl(`https://${value}`);
          if (!value || !link) return;
          if (videoEmbedUrl(link.href))
            editor.updateBlock(block, { type: 'embed', props: { url: link.href } } as never);
          else editor.updateBlock(block, { props: { url: link.href } });
        };
        return (
          <form onSubmit={submit} contentEditable={false} className="bg-muted flex w-full gap-2 rounded-lg p-2">
            <Globe className="text-muted-foreground m-1 size-4 shrink-0" />
            <input
              name="url"
              autoFocus
              defaultValue={url}
              placeholder="Paste a web address and press Enter"
              className="bg-background min-w-0 flex-1 rounded-md border px-2 py-1 text-sm outline-none"
            />
          </form>
        );
      }

      const host = block.props.siteName || target.hostname.replace(/^www\./, '');
      // Never frame Linkr itself: a framed copy of the app could act as the reader.
      const framed = frameable === 'yes' && view !== 'card' && target.origin !== window.location.origin;
      const toggle =
        editor.isEditable && frameable === 'yes' ? (
          <button
            type="button"
            onClick={() => editor.updateBlock(block, { props: { view: framed ? 'card' : 'auto' } })}
            className="text-muted-foreground hover:text-foreground hover:bg-muted rounded p-1"
            title={framed ? 'Show as a link card' : 'Show the page'}
            aria-label={framed ? 'Show as a link card' : 'Show the page'}
          >
            {framed ? <RectangleHorizontal className="size-3.5" /> : <PanelTop className="size-3.5" />}
          </button>
        ) : null;
      const icon = block.props.favicon ? (
        <img src={block.props.favicon} alt="" referrerPolicy="no-referrer" className="size-4 shrink-0 rounded-sm" />
      ) : (
        <Globe className="text-muted-foreground size-4 shrink-0" />
      );

      if (framed) {
        return (
          <div contentEditable={false} className="bn-web-embed my-1 w-full overflow-hidden rounded-lg border">
            <div className="bg-muted/60 flex items-center gap-2 border-b px-2 py-1 text-xs">
              {icon}
              <span className="min-w-0 flex-1 truncate">{block.props.title || host}</span>
              {toggle}
              <a
                href={target.href}
                target="_blank"
                rel="noreferrer noopener"
                className="text-muted-foreground hover:text-foreground hover:bg-muted rounded p-1"
                title="Open in a new tab"
                aria-label="Open in a new tab"
              >
                <ExternalLink className="size-3.5" />
              </a>
            </div>
            <iframe
              src={target.href}
              title={block.props.title || host}
              className="bg-background h-[28rem] w-full border-0"
              sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation"
              referrerPolicy="strict-origin-when-cross-origin"
              loading="lazy"
              allow="fullscreen; picture-in-picture"
            />
          </div>
        );
      }

      return (
        <div
          contentEditable={false}
          className="bn-web-embed my-1 flex w-full items-stretch overflow-hidden rounded-lg border"
        >
          <a
            href={target.href}
            target="_blank"
            rel="noreferrer noopener"
            className="hover:bg-muted/50 flex min-w-0 flex-1 items-stretch"
          >
            <div className="min-w-0 flex-1 px-3 py-2">
              <div className="truncate text-sm font-medium">{block.props.title || target.href}</div>
              {block.props.description && (
                <div className="text-muted-foreground line-clamp-2 text-xs">{block.props.description}</div>
              )}
              <div className="text-muted-foreground mt-1 flex items-center gap-1.5 text-xs">
                {icon}
                <span className="truncate">{frameable ? host : `${host} · reading the page…`}</span>
              </div>
            </div>
            {block.props.image && (
              <img
                src={block.props.image}
                alt=""
                referrerPolicy="no-referrer"
                loading="lazy"
                className="hidden w-32 shrink-0 object-cover sm:block"
              />
            )}
          </a>
          {toggle && <div className="flex items-start p-1">{toggle}</div>}
        </div>
      );
    },
    toExternalHTML: ({ block }) => (
      <p>
        <a href={block.props.url}>{block.props.title || block.props.url}</a>
      </p>
    ),
  }
);

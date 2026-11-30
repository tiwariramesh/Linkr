import { ExternalLink, Link2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { hostOf, timeAgo } from '@/lib/format';
import { countOpen, NO_TEXT_LINE, opensOf, type NoTextReason } from '@/lib/link-readability';
import type { Item } from '@/lib/types';
import { LinkedPagesCard, NotesCard, WithCards } from './Cards';

// A link Linkr can't show or read (a sign-in page, an app such as Gmail, a page that blocks being
// shown and has no reader copy): what it is and how to open it, never text scraped from a login
// form. Notes about it sit beside it.

function SiteIcon({ item }: { item: Item }) {
  const [failed, setFailed] = useState(false);
  const letter = (item.siteName || hostOf(item.url) || item.title || '?').replace(/^www\./, '').charAt(0).toUpperCase();
  return (
    // The site's first letter, covered by its icon once that loads.
    <span className="bg-primary/10 text-primary relative flex size-16 items-center justify-center overflow-hidden rounded-2xl text-3xl font-bold">
      {letter}
      {item.favicon && !failed && (
        <img
          src={item.favicon}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          onLoad={(event) => event.currentTarget.naturalWidth < 2 && setFailed(true)}
          className="bg-card absolute inset-0 m-auto size-9 object-contain"
        />
      )}
    </span>
  );
}

function NoTextPage({ item, reason }: { item: Item; reason: NoTextReason }) {
  const [opens, setOpens] = useState(() => opensOf(item.id));
  const saved = new Date(item.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const facts = [
    `Saved ${saved}`,
    opens && `opened ${opens.n === 1 ? 'once' : `${opens.n} times`}`,
    opens && `last opened ${timeAgo(opens.last)}`,
  ].filter(Boolean);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 overflow-y-auto px-6 py-12 text-center">
      <SiteIcon item={item} />
      <h1 className="mt-2 max-w-xl text-2xl font-bold tracking-tight text-balance">{item.title || hostOf(item.url)}</h1>
      <span className="text-muted-foreground text-sm">{hostOf(item.url)}</span>
      <p className="text-muted-foreground max-w-md text-[15px] leading-relaxed">
        {NO_TEXT_LINE[reason]} Open it in a browser tab; your notes stay here, beside the link.
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <Button asChild>
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              countOpen(item.id);
              setOpens(opensOf(item.id));
            }}
          >
            <ExternalLink /> Open in a browser tab
          </a>
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            void navigator.clipboard.writeText(item.url).then(
              () => toast.success('Link copied'),
              () => toast.error('Couldn’t copy the link')
            );
          }}
        >
          <Link2 /> Copy link
        </Button>
      </div>
      <span className="text-muted-foreground mt-3 text-xs">{facts.join(' · ')}</span>
    </div>
  );
}

export function NoTextLink({ item, reason }: { item: Item; reason: NoTextReason }) {
  return (
    <WithCards
      main={<NoTextPage item={item} reason={reason} />}
      cards={
        <>
          <NotesCard
            item={item}
            title="Notes about this link"
            placeholder="Add a to-do, a reminder or anything to remember about it…"
          />
          <LinkedPagesCard item={item} />
        </>
      }
    />
  );
}

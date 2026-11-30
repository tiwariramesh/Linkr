import { ChevronRight, MoveHorizontal, Sparkles } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { FindReplace, NoteMenu, useGoToBlock } from '@/components/editor/NoteTools';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useAiOn } from '@/store/ai';
import { openWriterFor, useEditors } from '@/store/editors';

// The page every note is written on: notes of their own, notes on a link or file, and session
// notes. Full width (or a centred column of reading width), with where it lives, an icon, the
// title, and a line of details including whether it's saved.

export type Crumb = { label: string; onOpen?: () => void };

// Notes are full width unless narrowed to reading width; the narrowed ones are remembered.
const NARROW_KEY = 'linkr-narrow-notes';
function readWide(docKey: string) {
  try {
    return !(JSON.parse(localStorage.getItem(NARROW_KEY) ?? '[]') as string[]).includes(docKey);
  } catch {
    return true;
  }
}
function writeWide(docKey: string, wide: boolean) {
  try {
    const list = (JSON.parse(localStorage.getItem(NARROW_KEY) ?? '[]') as string[]).filter((key) => key !== docKey);
    if (!wide) list.push(docKey);
    localStorage.setItem(NARROW_KEY, JSON.stringify(list.slice(-500)));
  } catch {
    // storage blocked
  }
}

export const countWords = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

function SaveState({ docKey, editable, separated }: { docKey: string; editable: boolean; separated: boolean }) {
  const status = useEditors((state) => state.status[docKey]);
  const label = !editable ? 'View only' : status === 'editing' ? 'Saving…' : status === 'saved' ? 'Saved' : null;
  if (!label) return null;
  return (
    <span className="flex items-center gap-1.5">
      {separated && <span aria-hidden>·</span>}
      {label}
    </span>
  );
}

export function NoteSurface({
  docKey,
  crumbs,
  icon,
  title,
  details,
  editable,
  exportTitle,
  children,
}: {
  docKey: string;
  // The title written at the top of a Markdown export.
  exportTitle: string;
  crumbs: Crumb[];
  // Shown above the title when it says something (a site's icon); left out for plain notes.
  icon?: ReactNode;
  title: ReactNode;
  // Short facts for the line under the title.
  details: ReactNode[];
  editable: boolean;
  children: ReactNode;
}) {
  const [wide, setWide] = useState(() => readWide(docKey));
  const [finding, setFinding] = useState(false);
  useGoToBlock(docKey);
  const aiOn = useAiOn() && editable;
  const facts = details.filter(Boolean);

  return (
    <div data-tab-scroll className="h-full overflow-y-auto">
      <article
        className={cn(
          'mx-auto flex w-full flex-col px-1 pt-6 pb-24 sm:px-4 sm:pt-12',
          // Reading width: a 36rem column of text (about 70 characters a line at the note's 17px),
          // plus the gutter for block handles on each side.
          wide ? 'max-w-none' : 'max-w-[calc(36rem+140px)]'
        )}
      >
        <header className="px-3 sm:px-[54px]">
          {crumbs.length > 0 && (
            <nav
              aria-label="Where this is"
              className="text-muted-foreground mb-6 flex flex-wrap items-center gap-1 text-xs"
            >
              {crumbs.map((crumb, index) => (
                <span key={index} className="flex min-w-0 items-center gap-1">
                  {index > 0 && <ChevronRight className="size-3 shrink-0 opacity-60" />}
                  {crumb.onOpen ? (
                    <button
                      type="button"
                      onClick={crumb.onOpen}
                      className="hover:text-foreground max-w-48 truncate rounded px-0.5 transition-colors duration-(--duration-fast)"
                    >
                      {crumb.label}
                    </button>
                  ) : (
                    <span className="max-w-48 truncate px-0.5">{crumb.label}</span>
                  )}
                </span>
              ))}
            </nav>
          )}
          {icon && (
            <div className="text-muted-foreground mb-3 flex size-7 items-center [&_img]:size-6 [&_svg]:size-6 [&_svg]:stroke-[1.5]">
              {icon}
            </div>
          )}
          {title}
          <div
            className="text-muted-foreground mt-2 flex min-h-8 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs"
            aria-live="polite"
          >
            {facts.map((fact, index) => (
              <span key={index} className="flex items-center gap-1.5">
                {index > 0 && <span aria-hidden>·</span>}
                {fact}
              </span>
            ))}
            <SaveState docKey={docKey} editable={editable} separated={facts.length > 0} />
            <span className="ml-auto flex items-center gap-0.5">
              {aiOn && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-primary h-7 px-2 max-sm:h-10"
                  onClick={() => openWriterFor(docKey)}
                  title="Write with AI (or type “/ai” in the note)"
                >
                  <Sparkles /> Ask AI
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground hidden sm:inline-flex"
                aria-pressed={wide}
                aria-label={wide ? 'Reading width' : 'Full width'}
                title={wide ? 'Reading width' : 'Full width'}
                onClick={() => {
                  setWide(!wide);
                  writeWide(docKey, !wide);
                }}
              >
                <MoveHorizontal />
              </Button>
              <NoteMenu docKey={docKey} title={exportTitle} onFind={() => setFinding(true)} />
            </span>
          </div>
        </header>
        <div className="border-border/70 mx-3 mt-5 mb-2 border-t sm:mx-[54px]" />
        {finding && <FindReplace docKey={docKey} editable={editable} onClose={() => setFinding(false)} />}
        {children}
      </article>
    </div>
  );
}

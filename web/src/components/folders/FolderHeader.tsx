import { AlignLeft, CalendarDays, History, Image as ImageIcon, ImagePlus, Layers, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import { FolderGlyph } from '@/components/folders/FolderGlyph';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { COLOR_NAMES, COLORS, FOLDER_ICONS } from '@/lib/colors';
import { COVER_GRADIENTS, coverBackground } from '@/lib/covers';
import { formatSessionDate } from '@/lib/format';
import type { Folder } from '@/lib/types';
import { cn } from '@/lib/utils';
import { setFolderCover, updateFolder, useCanEdit, useStore } from '@/store/store';
import { focusFolderTitle, useUi } from '@/store/ui';

// Click the folder's icon to change its emoji or colour.
function AppearancePicker({ folder, raised, disabled }: { folder: Folder; raised?: boolean; disabled?: boolean }) {
  if (disabled) {
    return (
      <span
        className={cn(
          'flex size-14 shrink-0 items-center justify-center rounded-xl',
          folder.color && COLORS[folder.color].soft,
          raised && 'bg-background ring-background shadow-sm ring-4'
        )}
      >
        <FolderGlyph folder={folder} className="size-8 text-4xl" />
      </span>
    );
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Change icon and colour"
          className={cn(
            'hover:bg-muted flex size-14 shrink-0 items-center justify-center rounded-xl transition',
            folder.color && COLORS[folder.color].soft,
            raised && 'bg-background ring-background shadow-sm ring-4'
          )}
        >
          <FolderGlyph folder={folder} className="size-8 text-4xl" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <p className="text-muted-foreground mb-2 text-xs font-medium">Colour</p>
        <div className="flex flex-wrap gap-2">
          {COLOR_NAMES.map((color) => (
            <button
              key={color}
              type="button"
              title={COLORS[color].label}
              onClick={() => updateFolder(folder.id, { color })}
              className={cn(
                'size-6 rounded-full transition hover:scale-110',
                COLORS[color].dot,
                folder.color === color && 'ring-foreground ring-2 ring-offset-2'
              )}
            />
          ))}
          <button
            type="button"
            title="No colour"
            onClick={() => updateFolder(folder.id, { color: null })}
            className="text-muted-foreground flex size-6 items-center justify-center rounded-full border"
          >
            <X className="size-3" />
          </button>
        </div>
        <p className="text-muted-foreground mt-4 mb-2 text-xs font-medium">Icon</p>
        <div className="grid grid-cols-8 gap-1">
          {FOLDER_ICONS.map((icon) => (
            <button
              key={icon}
              type="button"
              onClick={() => updateFolder(folder.id, { icon })}
              className={cn(
                'hover:bg-muted flex size-7 items-center justify-center rounded text-lg',
                folder.icon === icon && 'bg-muted'
              )}
            >
              {icon}
            </button>
          ))}
          <button
            type="button"
            title="No icon"
            onClick={() => updateFolder(folder.id, { icon: null })}
            className="text-muted-foreground hover:bg-muted flex size-7 items-center justify-center rounded"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// Folder details: an optional date and a short "session detail" (a term, cohort or series), set
// together from one chip under the title. A dated folder is a session.
function FolderDetails({ folder, disabled }: { folder: Folder; disabled?: boolean }) {
  const [date, setDate] = useState(folder.sessionDate ?? '');
  const [term, setTerm] = useState(folder.term ?? '');
  const has = !!(folder.sessionDate || folder.term);

  const chip = (
    <>
      <CalendarDays className="size-3.5" />
      {has ? (
        <>
          {folder.sessionDate && <span>{formatSessionDate(folder.sessionDate)}</span>}
          {folder.sessionDate && folder.term && <span className="opacity-50">·</span>}
          {folder.term && <span>{folder.term}</span>}
        </>
      ) : (
        'Add date or details'
      )}
    </>
  );
  const chipClass = cn(
    'flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium',
    has ? 'bg-background text-foreground' : 'text-muted-foreground border-dashed'
  );

  if (disabled) return has ? <span className={chipClass}>{chip}</span> : null;

  return (
    <Popover
      onOpenChange={(open) => {
        if (open) {
          setDate(folder.sessionDate ?? '');
          setTerm(folder.term ?? '');
        } else if (date !== (folder.sessionDate ?? '') || term.trim() !== (folder.term ?? '')) {
          void updateFolder(folder.id, { sessionDate: date || null, term: term.trim() || null });
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            chipClass,
            'hover:bg-muted transition-[background-color,opacity] duration-(--duration-fast)',
            !has && 'opacity-0 group-hover/header:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100'
          )}
        >
          {chip}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <p className="text-sm font-medium">Folder details</p>
        <p className="text-muted-foreground mb-3 text-xs">Both optional. A date makes this folder a session.</p>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="session-date">Date</Label>
            <Input id="session-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="session-term">Session detail</Label>
            <Input
              id="session-term"
              placeholder="e.g. Term 1, Cohort B, Week 3"
              value={term}
              maxLength={80}
              onChange={(event) => setTerm(event.target.value)}
            />
          </div>
          {has && (
            <Button
              variant="ghost"
              size="sm"
              className="justify-self-start"
              onClick={() => {
                setDate('');
                setTerm('');
                void updateFolder(folder.id, { sessionDate: null, term: null });
              }}
            >
              Clear details
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// How much is in the folder, as a quiet chip so the number never reads as part of the title.
function CountChip({ folder }: { folder: Folder }) {
  const total = useStore(
    (state) => Object.values(state.items).filter((item) => item.folderId === folder.id && !item.deletedAt).length
  );
  return (
    <span className="bg-muted text-muted-foreground flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium tabular-nums">
      <Layers className="size-3.5" />
      {total} {total === 1 ? 'item' : 'items'}
    </span>
  );
}

// A textarea rather than an input so long titles wrap on narrow screens; titles stay one line.
function TitleInput({ folder, readOnly }: { folder: Folder; readOnly?: boolean }) {
  const [value, setValue] = useState(folder.title);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const focusId = useUi((state) => state.focusTitleFolderId);

  const fit = () => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };

  useEffect(() => {
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  useEffect(() => {
    if (focusId === folder.id) {
      inputRef.current?.focus();
      inputRef.current?.select();
      focusFolderTitle(null);
    }
  }, [focusId, folder.id]);

  const commit = () => {
    const title = value.trim();
    if (!title) setValue(folder.title);
    else if (title !== folder.title) void updateFolder(folder.id, { title });
  };

  return (
    <textarea
      ref={inputRef}
      rows={1}
      value={value}
      onChange={(event) => {
        setValue(event.target.value.replace(/\s*\n\s*/g, ' '));
        fit();
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === 'Escape') {
          setValue(folder.title);
          requestAnimationFrame(() => inputRef.current?.blur());
        }
      }}
      aria-label="Folder title"
      readOnly={readOnly}
      className="placeholder:text-muted-foreground block w-full min-w-0 resize-none overflow-hidden rounded-md bg-transparent text-3xl leading-tight font-bold tracking-tight sm:text-4xl outline-none focus:ring-0"
      placeholder="Untitled folder"
    />
  );
}

// Where this session came from and where it has run since ("Run again" copies).
function FolderHistory({ folder }: { folder: Folder }) {
  const original = useStore((state) => (folder.copiedFrom ? state.folders[folder.copiedFrom] : undefined));
  const copies = useStore(
    useShallow((state) =>
      Object.values(state.folders)
        .filter((f) => f.copiedFrom === folder.id && !f.deletedAt)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    )
  );
  if (!original && copies.length === 0) return null;
  const label = (f: Folder) =>
    [f.title, f.term, f.sessionDate && formatSessionDate(f.sessionDate)].filter(Boolean).join(' · ');
  const link = (f: Folder) => (
    <Link
      key={f.id}
      to={`/s/${f.spaceId}/f/${f.id}`}
      className="hover:text-foreground underline-offset-2 hover:underline"
    >
      {label(f)}
    </Link>
  );
  return (
    <p className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 gap-y-0.5 pt-0.5 text-xs">
      <History className="size-3.5" />
      {original && <span>Run again from {link(original)}</span>}
      {original && copies.length > 0 && <span>·</span>}
      {copies.length > 0 && (
        <span className="flex flex-wrap gap-x-1.5">
          Run again as{' '}
          {copies.map((copy, index) => (
            <span key={copy.id}>
              {link(copy)}
              {index < copies.length - 1 && ','}
            </span>
          ))}
        </span>
      )}
    </p>
  );
}

// Pick a built-in gradient or upload a photo for the folder's banner.
function CoverPicker({ folder, children }: { folder: Folder; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const upload = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp,image/gif,image/avif';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setUploading(true);
      await setFolderCover(folder.id, file);
      setUploading(false);
      setOpen(false);
    };
    input.click();
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <p className="text-muted-foreground mb-2 text-xs font-medium">Gradients</p>
        <div className="grid grid-cols-5 gap-2">
          {Object.entries(COVER_GRADIENTS).map(([name, background]) => (
            <button
              key={name}
              type="button"
              title={name}
              aria-label={`${name} cover`}
              onClick={() => {
                void updateFolder(folder.id, { cover: `gradient:${name}` });
                setOpen(false);
              }}
              className={cn(
                'h-10 rounded-md transition hover:scale-105',
                folder.cover === `gradient:${name}` && 'ring-foreground ring-2 ring-offset-2'
              )}
              style={{ background }}
            />
          ))}
        </div>
        <div className="mt-4 flex gap-2">
          <Button variant="outline" size="sm" className="flex-1" onClick={upload} disabled={uploading}>
            <ImagePlus /> {uploading ? 'Uploading…' : 'Upload a photo'}
          </Button>
          {folder.cover && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                void updateFolder(folder.id, { cover: null });
                setOpen(false);
              }}
            >
              Remove
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// A line or two about the folder, edited in place. Saved when you leave the box.
function DescriptionInput({
  folder,
  autoFocus,
  readOnly,
}: {
  folder: Folder;
  autoFocus?: boolean;
  readOnly?: boolean;
}) {
  const [value, setValue] = useState(folder.description);
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };
  useEffect(fit, []);
  return (
    <textarea
      ref={ref}
      rows={1}
      autoFocus={autoFocus}
      value={value}
      maxLength={2000}
      onChange={(event) => {
        setValue(event.target.value);
        fit();
      }}
      onBlur={() => value.trim() !== folder.description && void updateFolder(folder.id, { description: value.trim() })}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setValue(folder.description);
          requestAnimationFrame(() => ref.current?.blur());
        }
      }}
      aria-label="Folder description"
      readOnly={readOnly}
      placeholder="Add a description…"
      className="text-muted-foreground placeholder:text-muted-foreground/60 block w-full resize-none overflow-hidden bg-transparent text-sm leading-relaxed outline-none sm:text-base"
    />
  );
}

// The cover banner, the icon, the title; then chips for what's inside and the folder details, and the description.
export function FolderHeader({ folder }: { folder: Folder }) {
  const canEdit = useCanEdit();
  const [addingDescription, setAddingDescription] = useState(false);
  const cover = coverBackground(folder);
  const showDescription = !!folder.description || addingDescription;
  return (
    <div className="group/header flex flex-col">
      {cover && (
        <div
          className="group/cover relative mt-2 h-32 overflow-hidden rounded-xl sm:h-44"
          style={{ background: cover }}
        >
          {canEdit && (
            <CoverPicker folder={folder}>
              <Button
                variant="secondary"
                size="sm"
                className="absolute right-3 bottom-3 opacity-0 shadow-sm transition group-hover/cover:opacity-100 focus-visible:opacity-100"
              >
                <ImageIcon /> Change cover
              </Button>
            </CoverPicker>
          )}
        </div>
      )}

      <div className={cn('flex flex-col gap-1', cover ? '-mt-7 px-2' : 'mt-1')}>
        {/* Above the cover it overlaps; only its own buttons take clicks, so "Change cover" stays reachable. */}
        <div className="pointer-events-none relative z-10 flex items-end gap-2 *:pointer-events-auto">
          <AppearancePicker folder={folder} raised={!!cover} disabled={!canEdit} />
          {/* Shown on hover, like Notion: add what the folder doesn't have yet. */}
          <div
            className={cn(
              'mb-1 flex gap-1 opacity-0 transition group-hover/header:opacity-100 focus-within:opacity-100',
              !canEdit && 'hidden'
            )}
          >
            {!cover && (
              <CoverPicker folder={folder}>
                <Button variant="ghost" size="xs" className="text-muted-foreground">
                  <ImageIcon /> Add cover
                </Button>
              </CoverPicker>
            )}
          </div>
        </div>
        {/* Remounts when the saved title changes (e.g. renamed on another device). */}
        <TitleInput key={folder.title} folder={folder} readOnly={!canEdit} />
        {/* Everything about the folder sits under its title, and is added right where it will show. */}
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <CountChip folder={folder} />
          <FolderDetails folder={folder} disabled={!canEdit} />
          {canEdit && !showDescription && (
            <button
              type="button"
              onClick={() => setAddingDescription(true)}
              className="text-muted-foreground hover:bg-muted flex h-7 items-center gap-1.5 rounded-full border border-dashed px-2.5 text-xs font-medium opacity-0 transition-[background-color,opacity] duration-(--duration-fast) group-hover/header:opacity-100 focus-visible:opacity-100"
            >
              <AlignLeft className="size-3.5" /> Add description
            </button>
          )}
        </div>
        {showDescription && (
          <DescriptionInput
            key={folder.description}
            folder={folder}
            autoFocus={addingDescription && !folder.description}
            readOnly={!canEdit}
          />
        )}
        <FolderHistory folder={folder} />
      </div>
    </div>
  );
}

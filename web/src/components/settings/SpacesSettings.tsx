import { Check, Plus } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { SettingsGroup, SettingsRow } from '@/components/settings/SettingsLayout';
import { DangerSection, LinksSection, MembersSection } from '@/components/sharing/SpaceSettingsDialog';
import { SpaceTypeSetting } from '@/components/sharing/SpaceType';
import { AvatarStack, Pill, personLook } from '@/components/ui/badges';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Panel } from '@/components/ui/stat-card';
import { COLORS } from '@/lib/colors';
import { useFeature } from '@/lib/features';
import type { Space } from '@/lib/types';
import { cn } from '@/lib/utils';
import { createSpace, openSpace, updateSpace, useStore } from '@/store/store';

// Settings > Spaces and members (2.9), as in the mockup: a tab for each space; its card (name, type,
// what it shows, public links), its members and pending invitations, and leaving or deleting it.

const ROLE: Record<Space['role'], { label: string; tone: 'brand' | 'task' | 'muted' }> = {
  owner: { label: 'Owner', tone: 'brand' },
  editor: { label: 'Editor', tone: 'task' },
  viewer: { label: 'Viewer', tone: 'muted' },
};

export function SpacesSettings() {
  const spaces = useStore((state) => state.spaces);
  const openId = useStore((state) => state.spaceId);
  const [pickedId, setPickedId] = useState(openId);
  useEffect(() => setPickedId(openId), [openId]);
  const space = spaces.find((s) => s.id === pickedId) ?? spaces.find((s) => s.id === openId) ?? spaces[0];
  if (!space) return null;
  const isOpen = space.id === openId;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <div
          role="tablist"
          aria-label="Spaces"
          className="bg-muted flex max-w-full gap-0.5 overflow-x-auto rounded-lg p-0.5"
        >
          {spaces.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={s.id === space.id}
              onClick={() => setPickedId(s.id)}
              className={cn(
                'text-muted-foreground hover:text-foreground flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium whitespace-nowrap',
                s.id === space.id && 'bg-background text-foreground ring-border shadow-xs ring-1'
              )}
            >
              <i aria-hidden className={cn('block size-2 rounded-[2px]', COLORS[s.color]?.dot ?? 'bg-primary')} />
              {s.name}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <NewSpace onMade={setPickedId} />
      </div>

      <SpaceCard key={space.id} space={space} isOpen={isOpen} />

      <Panel
        title="Members"
        description={
          space.kind === 'personal'
            ? 'This Personal space is only yours. Make it Shared above to invite people.'
            : `${space.memberCount ?? 1} ${space.memberCount === 1 ? 'person' : 'people'}. Editors can change everything; viewers can only read.`
        }
        action={
          space.kind !== 'personal' && (space.members?.length ?? 0) > 0 ? (
            <AvatarStack
              people={(space.members ?? []).slice(0, 4).map((m) => ({ ...personLook(m.username), name: m.username }))}
              more={Math.max(0, (space.memberCount ?? 0) - 4)}
            />
          ) : undefined
        }
      >
        {space.kind === 'personal' ? (
          <p className="text-muted-foreground text-sm">Only you.</p>
        ) : (
          <MembersSection key={space.id} space={space} />
        )}
      </Panel>

      {isOpen ? (
        <LinksSection />
      ) : (
        <SettingsGroup title="Public links">
          <SettingsRow label="Folders shared by link" help="Open this space to see and manage them.">
            <Button variant="outline" size="sm" onClick={() => void openSpace(space.id)}>
              Open {space.name}
            </Button>
          </SettingsRow>
        </SettingsGroup>
      )}

      <DangerSection space={space} />
    </div>
  );
}

// The space itself: its name, Personal or Shared, which modes it shows, and how many public links.
function SpaceCard({ space, isOpen }: { space: Space; isOpen: boolean }) {
  const isOwner = space.role === 'owner';
  const todoOn = useFeature('todo');
  const [name, setName] = useState(space.name);
  const shared = useStore((state) =>
    isOpen ? Object.values(state.folders).filter((folder) => folder.shareToken && !folder.deletedAt).length : null
  );
  const shows = space.shows ?? 'both';
  const setShows = async (next: 'both' | 'todo' | 'notes') => {
    if (next === shows) return;
    await updateSpace(space.id, { shows: next });
  };
  const saveName = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() && name.trim() !== space.name) void updateSpace(space.id, { name: name.trim() });
  };
  const choices = useMemo(
    () =>
      [
        { id: 'both', label: 'To-do and Notes' },
        { id: 'todo', label: 'To-do' },
        { id: 'notes', label: 'Notes' },
      ] as const,
    []
  );
  return (
    <Panel
      title={space.name}
      description={
        space.kind === 'personal'
          ? `Personal space${space.primary ? ', made when you joined' : ''}. Only you.`
          : `Shared space, ${space.memberCount ?? 1} ${space.memberCount === 1 ? 'person' : 'people'}.`
      }
      action={
        <Pill tone={ROLE[space.role].tone} size="sm">
          {ROLE[space.role].label}
        </Pill>
      }
    >
      <div className="divide-y [&>*:last-child]:border-b-0">
        <SettingsRow
          label="Name"
          help={isOwner ? 'Shown in the space switcher for everyone in it.' : 'Only an owner can rename it.'}
        >
          {isOwner ? (
            <form onSubmit={saveName} className="w-full">
              <Input
                value={name}
                aria-label="Space name"
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
                onBlur={(event) => event.currentTarget.form?.requestSubmit()}
              />
            </form>
          ) : (
            <span className="text-sm">{space.name}</span>
          )}
        </SettingsRow>
        <div className="py-4">
          <SpaceTypeSetting
            space={space}
            onShared={() => setTimeout(() => document.getElementById('invite-login')?.focus(), 150)}
          />
        </div>
        <SettingsRow
          label="Shows"
          help={
            todoOn
              ? 'Turn off the mode this space doesn’t use. Its sidebar keeps to the other.'
              : 'To-do is switched off for you in Settings > To-do.'
          }
        >
          {isOwner ? (
            <div role="radiogroup" aria-label="Shows" className="bg-muted flex gap-0.5 rounded-lg p-0.5">
              {choices.map((choice) => (
                <button
                  key={choice.id}
                  type="button"
                  role="radio"
                  aria-checked={shows === choice.id}
                  onClick={() => void setShows(choice.id)}
                  className={cn(
                    'text-muted-foreground hover:text-foreground h-7 rounded-md px-2.5 text-[13px] font-medium whitespace-nowrap',
                    shows === choice.id && 'bg-background text-foreground ring-border shadow-xs ring-1'
                  )}
                >
                  {choice.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex gap-1.5">
              {shows !== 'notes' && (
                <Pill tone="task" icon={Check}>
                  To-do
                </Pill>
              )}
              {shows !== 'todo' && (
                <Pill tone="note" icon={Check}>
                  Notes
                </Pill>
              )}
            </div>
          )}
        </SettingsRow>
        <SettingsRow label="Public folder links" help="Read-only pages anyone with the link can open.">
          <span className="text-muted-foreground text-sm">
            {shared === null
              ? 'Open this space to see them'
              : shared === 0
                ? 'No folders shared'
                : `${shared} ${shared === 1 ? 'folder' : 'folders'} shared, listed below`}
          </span>
        </SettingsRow>
      </div>
    </Panel>
  );
}

// A new shared space, made from a short popover and shown at once.
function NewSpace({ onMade }: { onMade: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    const space = await createSpace(name.trim(), 'shared');
    setBusy(false);
    if (space) {
      setName('');
      setOpen(false);
      onMade(space.id);
      toast.success(`“${space.name}” made. Invite people under Members.`);
    }
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button>
          <Plus /> New space
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <form onSubmit={submit} className="grid gap-2">
          <label htmlFor="new-space-name" className="text-sm font-medium">
            A shared space
          </label>
          <Input
            id="new-space-name"
            autoFocus
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            placeholder="Science department"
          />
          <Button type="submit" disabled={!name.trim() || busy} className="justify-self-end">
            Make it
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

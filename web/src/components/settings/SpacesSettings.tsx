import { Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Input } from '@/components/ui/input';
import { SettingsGroup } from '@/components/settings/SettingsLayout';
import { DangerSection, GeneralSection, LinksSection, MembersSection } from '@/components/sharing/SpaceSettingsDialog';
import { AvatarStack, Pill, personLook } from '@/components/ui/badges';
import { Button } from '@/components/ui/button';
import { COLORS } from '@/lib/colors';
import type { Space } from '@/lib/types';
import { cn } from '@/lib/utils';
import { createSpace, openSpace, useStore } from '@/store/store';

// Settings > Spaces and members: every space you're in, and the open one's name, type, members,
// public links and leaving, the same sections its own settings dialog has.

const ROLE: Record<Space['role'], { label: string; tone: 'brand' | 'task' | 'muted' }> = {
  owner: { label: 'Owner', tone: 'brand' },
  editor: { label: 'Editor', tone: 'task' },
  viewer: { label: 'Viewer', tone: 'muted' },
};

export function SpacesSettings() {
  const spaces = useStore((state) => state.spaces);
  const current = useStore((state) => state.spaces.find((space) => space.id === state.spaceId));
  return (
    <>
      <SettingsGroup
        title="Your spaces"
        description="Personal spaces are only yours. Shared spaces have members. Pick one to manage it."
        className="divide-y"
      >
        {spaces.map((space) => (
          <SpaceRow key={space.id} space={space} open={space.id === current?.id} />
        ))}
        <NewSpace />
      </SettingsGroup>
      {current && (
        <div key={current.id} className="mt-6">
          <h3 className="mb-3 flex items-center gap-2 text-base font-semibold">
            {current.name}
            <Pill tone={ROLE[current.role].tone} size="sm">
              {ROLE[current.role].label}
            </Pill>
          </h3>
          <GeneralSection space={current} />
          {current.kind === 'personal' ? (
            <SettingsGroup title="Members" className="p-4">
              <p className="text-muted-foreground text-sm">
                This Personal space is private to you. Make it Shared above to invite people.
              </p>
            </SettingsGroup>
          ) : (
            <div className="mt-6">
              <MembersSection space={current} />
            </div>
          )}
          <div className="mt-6">
            <LinksSection />
          </div>
          <div className="mt-6">
            <DangerSection space={current} />
          </div>
        </div>
      )}
    </>
  );
}

function SpaceRow({ space, open }: { space: Space; open: boolean }) {
  const people = (space.members ?? []).slice(0, 3).map((member) => ({
    ...personLook(member.username),
    name: member.username,
  }));
  const more = Math.max(0, (space.memberCount ?? people.length) - people.length);
  return (
    <button
      type="button"
      onClick={() => void openSpace(space.id)}
      aria-current={open ? 'true' : undefined}
      className={cn(
        'hover:bg-muted/60 flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-(--duration-fast)',
        open && 'bg-muted/60'
      )}
    >
      <span
        aria-hidden
        className={cn(
          'grid size-8 shrink-0 place-items-center rounded-lg text-sm font-semibold text-white',
          COLORS[space.color]?.dot ?? 'bg-primary'
        )}
      >
        {space.icon || space.name.slice(0, 1).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{space.name}</span>
        <span className="text-muted-foreground block text-xs">
          {space.kind === 'personal' ? 'Only you' : `Shared, ${space.memberCount ?? 1} people`}
        </span>
      </span>
      {space.kind !== 'personal' && people.length > 0 && <AvatarStack people={people} more={more} size={22} />}
      <Pill tone={ROLE[space.role].tone} size="sm">
        {ROLE[space.role].label}
      </Pill>
      {open && (
        <Pill tone="outline" size="sm">
          Open
        </Pill>
      )}
    </button>
  );
}

// A new shared space, opened as soon as it exists.
function NewSpace() {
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
      await openSpace(space.id);
    }
  };
  return (
    <form onSubmit={submit} className="flex items-center gap-2 px-4 py-2.5">
      <Input
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="New shared space, e.g. Science department"
        aria-label="New space name"
        maxLength={80}
        className="h-8"
      />
      <Button type="submit" variant="outline" size="sm" disabled={!name.trim() || busy}>
        <Plus /> Create
      </Button>
    </form>
  );
}

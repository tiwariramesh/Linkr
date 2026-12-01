import { Check, ChevronsUpDown, Lock, Plus, Users } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { navigateMain } from '@/lib/navigation';
import type { Space } from '@/lib/types';
import { cn } from '@/lib/utils';
import { createSpace, useStore } from '@/store/store';
import { openSpaceSettings } from '@/store/ui';

// Personal spaces are private to their owner; Shared ones ('team' on the wire) have members.
export const isShared = (space: Pick<Space, 'kind'> | undefined) => space?.kind === 'team';

// A few round initials for the people in a shared space, then "+n".
export function MemberAvatars({ space, max = 3, className }: { space: Space; max?: number; className?: string }) {
  const members = space.members ?? [];
  const extra = (space.memberCount ?? members.length) - Math.min(max, members.length);
  if (members.length === 0) return null;
  return (
    <span className={cn('flex items-center -space-x-1.5', className)} title={members.map((m) => m.username).join(', ')}>
      {members.slice(0, max).map((member) => (
        <span
          key={member.userId}
          className="bg-muted ring-popover flex size-5 items-center justify-center rounded-full text-[10px] font-semibold uppercase ring-2"
        >
          {member.username[0]}
        </span>
      ))}
      {extra > 0 && <span className="text-muted-foreground pl-2.5 text-xs tabular-nums">+{extra}</span>}
    </span>
  );
}

function SpaceRow({ space, current }: { space: Space; current: boolean }) {
  return (
    <DropdownMenuItem onSelect={() => navigateMain(`/s/${space.id}`)} className="max-md:min-h-10">
      <span className="bg-primary/12 text-primary flex size-5 items-center justify-center rounded text-xs font-semibold">
        {space.icon ?? space.name[0]?.toUpperCase()}
      </span>
      <span className="flex-1 truncate">{space.name}</span>
      {isShared(space) && <MemberAvatars space={space} max={2} />}
      {current && <Check className="size-4" />}
    </DropdownMenuItem>
  );
}

export function NewSpaceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'personal' | 'shared'>('personal');
  const submit = async () => {
    if (!name.trim()) return;
    const space = await createSpace(name.trim(), kind);
    onOpenChange(false);
    setName('');
    if (!space) return;
    navigateMain(`/s/${space.id}`);
    // A shared space is for working with others: straight on to inviting them.
    if (kind === 'shared') requestAnimationFrame(() => openSpaceSettings(true));
  };
  const choices = [
    { value: 'personal', icon: Lock, label: 'Personal', hint: 'Only you. Private, no invitations.' },
    { value: 'shared', icon: Users, label: 'Shared', hint: 'Invite people to edit or view it.' },
  ] as const;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>New space</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Input
            autoFocus
            placeholder={kind === 'personal' ? 'e.g. Research, Home' : 'e.g. Science department'}
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-label="Name"
          />
          <div role="radiogroup" aria-label="Type" className="grid grid-cols-2 gap-2">
            {choices.map(({ value, icon: Icon, label, hint }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={kind === value}
                onClick={() => setKind(value)}
                className={cn(
                  'flex min-h-10 flex-col gap-1 rounded-lg border p-3 text-left text-sm transition-colors duration-(--duration-fast)',
                  kind === value ? 'border-primary bg-primary/5' : 'hover:bg-accent/50'
                )}
              >
                <span className="flex items-center gap-1.5 font-medium">
                  <Icon className="size-4" /> {label}
                </span>
                <span className="text-muted-foreground text-xs">{hint}</span>
              </button>
            ))}
          </div>
          <p className="text-muted-foreground text-xs">You can change this later in the space’s settings.</p>
          <DialogFooter>
            <Button type="submit" disabled={!name.trim()}>
              Create space
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SpaceSwitcher() {
  const { spaceId } = useParams();
  const spaces = useStore((state) => state.spaces);
  const current = spaces.find((space) => space.id === spaceId);
  const [creating, setCreating] = useState(false);
  const personal = spaces.filter((space) => !isShared(space));
  const shared = spaces.filter(isShared);
  const TypeIcon = isShared(current) ? Users : Lock;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="hover:bg-sidebar-accent/60 aria-expanded:bg-sidebar-accent/60 flex w-full items-center gap-2 rounded-lg p-2 text-left transition-colors duration-(--duration-fast)"
          >
            <img src="/logo.svg" alt="" className="size-7 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{current?.name ?? 'Linkr'}</span>
              <span className="text-muted-foreground flex items-center gap-1 text-xs">
                <TypeIcon className="size-3" />
                {isShared(current) ? 'Shared' : 'Personal'}
                {current?.role === 'viewer' && ' · view only'}
              </span>
            </span>
            {/* How many people share it, as one small chip (names on hover). */}
            {current && isShared(current) && (current.memberCount ?? 0) > 0 && (
              <span
                className="bg-muted text-muted-foreground flex h-5 shrink-0 items-center gap-1 rounded-full px-1.5 text-[11px] font-medium tabular-nums"
                title={(current.members ?? []).map((m) => m.username).join(', ')}
                aria-label={`${current.memberCount} ${current.memberCount === 1 ? 'person' : 'people'}`}
              >
                <Users className="size-3" />
                {current.memberCount}
              </span>
            )}
            <ChevronsUpDown className="text-muted-foreground size-4 shrink-0" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          {personal.length > 0 && (
            <DropdownMenuLabel className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
              <Lock className="size-3" /> Personal
            </DropdownMenuLabel>
          )}
          {personal.map((space) => (
            <SpaceRow key={space.id} space={space} current={space.id === spaceId} />
          ))}
          {shared.length > 0 && (
            <DropdownMenuLabel className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
              <Users className="size-3" /> Shared
            </DropdownMenuLabel>
          )}
          {shared.map((space) => (
            <SpaceRow key={space.id} space={space} current={space.id === spaceId} />
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => openSpaceSettings(true)}>
            <Users /> {isShared(current) ? 'People and settings' : 'Space settings'}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setCreating(true)}>
            <Plus /> New space…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <NewSpaceDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}

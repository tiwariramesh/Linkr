import { Lock, Users } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { confirmAction } from '@/components/ConfirmHost';
import { isShared } from '@/components/shell/SpaceSwitcher';
import { api } from '@/lib/api';
import type { Member, PendingInvite, Space } from '@/lib/types';
import { cn } from '@/lib/utils';
import { setSpaceKind, useStore } from '@/store/store';

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

// Space settings › General › Type: Personal (only the owner) or Shared (members and invitations).
// Owners change it; everyone else sees which it is. `onShared` runs after a space becomes Shared,
// e.g. to put the cursor in the invite field.
export function SpaceTypeSetting({ space, onShared }: { space: Space; onShared?: () => void }) {
  const me = useStore((state) => state.user);
  const publicLinks = useStore(
    (state) => Object.values(state.folders).filter((folder) => folder.spaceId === space.id && folder.shareToken).length
  );
  const [busy, setBusy] = useState(false);
  const isOwner = space.role === 'owner';
  const current = isShared(space) ? 'shared' : 'personal';

  const change = async (next: 'personal' | 'shared') => {
    if (next === current || busy) return;
    setBusy(true);
    try {
      if (next === 'personal') {
        const { members, invites } = await api.get<{ members: Member[]; invites: PendingInvite[] }>(
          `/spaces/${space.id}/members`
        );
        const others = members.filter((member) => member.userId !== me?.id);
        const parts = [
          others.length && `remove ${plural(others.length, 'member')}`,
          invites.length && `cancel ${plural(invites.length, 'invitation')}`,
        ].filter(Boolean);
        const names = others.map((member) => member.username).join(', ');
        if (
          !(await confirmAction({
            title: parts.length
              ? `Make “${space.name}” Personal and ${parts.join(' and ')}?`
              : `Make “${space.name}” Personal?`,
            description: [
              others.length ? `${names} will lose access to everything in it.` : 'Only you will have access.',
              publicLinks
                ? `${plural(publicLinks, 'folder')} with a public link keep${publicLinks === 1 ? 's' : ''} it: turn the link off on the folder if it should be private too.`
                : '',
            ]
              .filter(Boolean)
              .join(' '),
            confirmLabel: 'Make Personal',
            destructive: others.length + invites.length > 0,
          }))
        )
          return;
      }
      const result = await setSpaceKind(space.id, next);
      if (!result) return;
      if (next === 'shared') {
        toast.success(`“${space.name}” is now Shared`, { description: 'Invite people below.' });
        onShared?.();
      } else toast.success(`“${space.name}” is now Personal`);
    } catch {
      toast.error('Couldn’t load who’s in this space');
    } finally {
      setBusy(false);
    }
  };

  const choices = [
    { value: 'personal', icon: Lock, label: 'Personal', hint: 'Only you' },
    { value: 'shared', icon: Users, label: 'Shared', hint: 'Members you invite' },
  ] as const;
  return (
    <div className="grid gap-1.5">
      <p id="space-type" className="text-sm font-medium">
        Type
      </p>
      <div role="radiogroup" aria-labelledby="space-type" className="grid grid-cols-2 gap-2">
        {choices.map(({ value, icon: Icon, label, hint }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={current === value}
            disabled={!isOwner || busy}
            onClick={() => void change(value)}
            className={cn(
              'flex min-h-10 items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors duration-(--duration-fast) disabled:cursor-default',
              current === value ? 'border-primary bg-primary/5' : 'hover:bg-accent/50 disabled:opacity-60'
            )}
          >
            <Icon className="size-4 shrink-0" />
            <span className="min-w-0">
              <span className="block font-medium">{label}</span>
              <span className="text-muted-foreground block text-xs">{hint}</span>
            </span>
          </button>
        ))}
      </div>
      {!isOwner && <p className="text-muted-foreground text-xs">Only an owner can change this.</p>}
    </div>
  );
}

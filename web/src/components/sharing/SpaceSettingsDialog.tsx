import { confirmAction } from '@/components/ConfirmHost';
import { Copy, Link2, LogOut, Settings2, Trash2, TriangleAlert, UserPlus, Users } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { navigateMain } from '@/lib/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { SettingsDialogShell, SettingsGroup, SettingsRow, type SectionDef } from '@/components/settings/SettingsLayout';
import { publicUrl } from '@/components/sharing/ShareDialogs';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { api, ApiError } from '@/lib/api';
import type { Member, PendingInvite, Role, Space } from '@/lib/types';
import { createSpace, refreshSpaces, updateSpace, useStore } from '@/store/store';
import { askShareFolder, openSpaceSettings, useUi, type SpaceSettingsSection } from '@/store/ui';

const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  editor: 'Can edit',
  viewer: 'Can view',
};

const failed = (error: unknown) => toast.error(error instanceof ApiError ? error.message : 'Something went wrong');

// A Personal space is private by design; sharing starts with a separate shared space.
function PersonalSpace() {
  const [name, setName] = useState('');
  const create = async (event: FormEvent) => {
    event.preventDefault();
    const space = await createSpace(name.trim());
    if (!space) return;
    openSpaceSettings(false);
    navigateMain(`/s/${space.id}`);
    // Straight on to inviting people.
    requestAnimationFrame(() => openSpaceSettings(true));
  };
  return (
    <div className="grid gap-3">
      <p className="text-muted-foreground text-sm">
        Your Personal space is just for you. To work with others, make a shared space and invite them: each person keeps
        their own account, and everyone sees changes live.
      </p>
      <form onSubmit={create} className="flex gap-2">
        <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Science department" />
        <Button type="submit" disabled={!name.trim()}>
          Create shared space
        </Button>
      </form>
    </div>
  );
}

function MembersSection({ space }: { space: Space }) {
  const me = useStore((state) => state.user);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<PendingInvite[]>([]);
  const [login, setLogin] = useState('');
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const isOwner = space.role === 'owner';

  const load = useCallback(async () => {
    try {
      const result = await api.get<{ members: Member[]; invites: PendingInvite[] }>(`/spaces/${space.id}/members`);
      setMembers(result.members);
      setInvites(result.invites);
    } catch (error) {
      failed(error);
    }
  }, [space.id]);
  useEffect(() => {
    void load();
  }, [load]);

  const invite = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const pending = await api.post<PendingInvite>(`/spaces/${space.id}/invites`, { login: login.trim(), role });
      toast.success(`Invited ${pending.username}`, { description: 'They’ll see the invitation under the bell.' });
      setLogin('');
      await load();
    } catch (error) {
      failed(error);
    }
  };
  const changeRole = async (member: Member, next: Role) => {
    // Handing over the space, or taking editing away, is worth a second look.
    if (
      (next === 'owner' || (member.role !== 'viewer' && next === 'viewer')) &&
      !(await confirmAction({
        title: next === 'owner' ? `Make ${member.username} an owner?` : `Make ${member.username} a viewer?`,
        description:
          next === 'owner'
            ? 'Owners can invite and remove people and change everyone’s role.'
            : 'They’ll be able to read this space but no longer change anything in it.',
        confirmLabel: 'Change role',
        destructive: false,
      }))
    )
      return;
    try {
      const result = await api.patch<{ members: Member[] }>(`/spaces/${space.id}/members/${member.userId}`, {
        role: next,
      });
      setMembers(result.members);
      await refreshSpaces();
    } catch (error) {
      failed(error);
    }
  };
  const remove = (member: Member) =>
    removeMember(space, member.userId, member.username, member.userId === me?.id, load);

  return (
    <div className="grid gap-5">
      {isOwner && (
        <form onSubmit={invite} className="grid gap-1.5">
          <label htmlFor="invite-login" className="text-sm font-medium">
            Invite someone
          </label>
          <div className="flex gap-2">
            <Input
              id="invite-login"
              value={login}
              onChange={(event) => setLogin(event.target.value)}
              placeholder="Their Linkr username or email"
              autoComplete="off"
            />
            <Select value={role} onValueChange={(value) => setRole(value as 'editor' | 'viewer')}>
              <SelectTrigger className="w-32" aria-label="Their role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="editor">Can edit</SelectItem>
                <SelectItem value="viewer">Can view</SelectItem>
              </SelectContent>
            </Select>
            <Button type="submit" disabled={!login.trim()}>
              <UserPlus /> Invite
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">They need an account on this Linkr server first.</p>
        </form>
      )}

      <div className="grid gap-1">
        <p className="text-sm font-medium">People</p>
        <ul className="divide-y rounded-lg border">
          {members.map((member) => {
            const isMe = member.userId === me?.id;
            return (
              <li key={member.userId} className="flex items-center gap-3 px-3 py-2">
                <span className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold uppercase">
                  {member.username[0]}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm">
                  {member.username}
                  {isMe && <span className="text-muted-foreground"> (you)</span>}
                </span>
                {isOwner && !isMe ? (
                  <>
                    <Select value={member.role} onValueChange={(value) => void changeRole(member, value as Role)}>
                      <SelectTrigger size="sm" className="w-28" aria-label={`Role for ${member.username}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(ROLE_LABELS) as Role[]).map((value) => (
                          <SelectItem key={value} value={value}>
                            {ROLE_LABELS[value]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${member.username}`}
                      onClick={() => void remove(member)}
                    >
                      <Trash2 />
                    </Button>
                  </>
                ) : (
                  <span className="text-muted-foreground text-xs">{ROLE_LABELS[member.role]}</span>
                )}
              </li>
            );
          })}
          {invites.map((pending) => (
            <li key={pending.id} className="flex items-center gap-3 px-3 py-2">
              <span className="text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-full border border-dashed text-sm uppercase">
                {pending.username[0]}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm">
                {pending.username}
                <span className="text-muted-foreground"> · invited, {ROLE_LABELS[pending.role].toLowerCase()}</span>
              </span>
              <Button
                variant="ghost"
                size="xs"
                onClick={async () => {
                  await api.delete(`/spaces/${space.id}/invites/${pending.id}`).catch(failed);
                  await load();
                }}
              >
                Cancel
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// Removing someone, or leaving yourself, after a second look.
async function removeMember(space: Space, userId: string, username: string, leaving: boolean, reload: () => unknown) {
  if (
    !(await confirmAction(
      leaving
        ? {
            title: `Leave “${space.name}”?`,
            description: 'You’ll need a new invitation to come back.',
            confirmLabel: 'Leave',
          }
        : {
            title: `Remove ${username} from “${space.name}”?`,
            description: 'They lose access to everything in this space.',
            confirmLabel: 'Remove',
          }
    ))
  )
    return;
  try {
    await api.delete(`/spaces/${space.id}/members/${userId}`);
    if (leaving) {
      openSpaceSettings(false);
      await refreshSpaces();
      navigateMain('/');
    } else await reload();
  } catch (error) {
    failed(error);
  }
}

function GeneralSection({ space }: { space: Space }) {
  const [name, setName] = useState(space.name);
  const isOwner = space.role === 'owner';
  return (
    <SettingsGroup title="Space">
      <SettingsRow
        label="Name"
        htmlFor="space-name"
        help={isOwner ? 'Shown in the space switcher for everyone in it.' : 'Only an owner can rename it.'}
        stacked={isOwner}
      >
        {isOwner ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (name.trim() && name.trim() !== space.name) void updateSpace(space.id, { name: name.trim() });
            }}
          >
            <Input
              id="space-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              onBlur={(event) => event.currentTarget.form?.requestSubmit()}
            />
          </form>
        ) : (
          <span className="text-muted-foreground text-sm">{space.name}</span>
        )}
      </SettingsRow>
      {/* The slot for the space's type (Personal or Shared). */}
      <SettingsRow
        label="Type"
        help={
          space.kind === 'personal'
            ? 'Just for you. To work with others, make a shared space.'
            : 'Shared with the people under Members.'
        }
      >
        <span className="text-muted-foreground text-sm">{space.kind === 'personal' ? 'Personal' : 'Shared'}</span>
      </SettingsRow>
    </SettingsGroup>
  );
}

// Folders in this space with a public, read-only link.
function LinksSection() {
  const folders = useStore((state) => state.folders);
  const shared = useMemo(
    () =>
      Object.values(folders)
        .filter((folder) => folder.shareToken && !folder.deletedAt)
        .sort((a, b) => a.title.localeCompare(b.title)),
    [folders]
  );
  return (
    <SettingsGroup
      title="Public links"
      description="Anyone with one of these links can read that folder, without an account. Share a folder from its menu."
    >
      {shared.length === 0 ? (
        <SettingsRow label="No public links yet" />
      ) : (
        shared.map((folder) => (
          <SettingsRow
            key={folder.id}
            label={<span className="block truncate">{folder.title || 'Untitled folder'}</span>}
            help={folder.shareNotes ? 'Shows the session notes too' : 'Links and notes only'}
          >
            <div className="flex gap-1">
              <Button
                variant="ghost"
                size="icon"
                className="max-sm:size-10"
                aria-label={`Copy the link to ${folder.title}`}
                onClick={() =>
                  void navigator.clipboard
                    .writeText(publicUrl(folder.shareToken!))
                    .then(() => toast.success('Link copied'), failed)
                }
              >
                <Copy />
              </Button>
              <Button variant="outline" size="sm" className="max-sm:h-10" onClick={() => askShareFolder(folder.id)}>
                Manage
              </Button>
            </div>
          </SettingsRow>
        ))
      )}
    </SettingsGroup>
  );
}

function DangerSection({ space }: { space: Space }) {
  const me = useStore((state) => state.user);
  const canDelete = space.role === 'owner' && space.kind !== 'personal';
  const deleteSpace = async () => {
    if (
      !(await confirmAction({
        title: `Delete “${space.name}”?`,
        description: 'Everything in it is deleted for everyone in it. This can’t be undone.',
        confirmLabel: 'Delete space',
      }))
    )
      return;
    try {
      await api.delete(`/spaces/${space.id}`);
      openSpaceSettings(false);
      await refreshSpaces();
      navigateMain('/');
      toast.success(`“${space.name}” deleted`);
    } catch (error) {
      failed(error);
    }
  };
  return (
    <SettingsGroup title="Danger zone">
      {space.kind === 'personal' ? (
        <SettingsRow label="Your Personal space" help="It can’t be left or deleted." />
      ) : (
        <SettingsRow label="Leave this space" help="You’ll need a new invitation to come back.">
          <Button
            variant="outline"
            className="text-destructive max-sm:h-10"
            onClick={() => me && void removeMember(space, me.id, me.username, true, () => {})}
          >
            <LogOut /> Leave
          </Button>
        </SettingsRow>
      )}
      {canDelete && (
        <SettingsRow label="Delete this space" help="Deletes everything in it, for everyone. This can’t be undone.">
          <Button variant="destructive" className="max-sm:h-10" onClick={() => void deleteSpace()}>
            <Trash2 /> Delete
          </Button>
        </SettingsRow>
      )}
    </SettingsGroup>
  );
}

const SECTIONS: SectionDef<SpaceSettingsSection>[] = [
  { id: 'general', label: 'General', description: 'The space’s name and type.', icon: Settings2 },
  { id: 'members', label: 'Members', description: 'Who’s in this space and what they can do.', icon: Users },
  { id: 'links', label: 'Sharing & links', description: 'Folders anyone can read from a link.', icon: Link2 },
  {
    id: 'danger',
    label: 'Danger zone',
    description: 'Leaving or deleting the space.',
    icon: TriangleAlert,
    tone: 'destructive',
  },
];

// Settings for the open space, laid out like Settings. A Personal space opens on Members, where
// sharing starts; others on General (phones: the list of sections).
export function SpaceSettingsDialog() {
  const open = useUi((state) => state.spaceSettingsOpen);
  const space = useStore((state) => state.spaces.find((s) => s.id === state.spaceId));
  const personal = space?.kind === 'personal';
  const picked = useUi((state) => state.spaceSettingsPick);
  const setPicked = (pick: typeof picked) => useUi.setState({ spaceSettingsPick: pick });
  const section = picked?.section ?? (personal ? 'members' : 'general');
  const drilled = picked?.drilled ?? personal;
  if (!space) return null;
  return (
    <SettingsDialogShell
      open={open}
      onOpenChange={openSpaceSettings}
      title={space.name}
      sections={SECTIONS}
      active={section}
      drilled={drilled}
      onSelect={(id) => setPicked({ section: id, drilled: true })}
      onBack={() => setPicked({ section, drilled: false })}
    >
      {section === 'general' && <GeneralSection key={space.id} space={space} />}
      {section === 'members' &&
        (personal ? (
          <SettingsGroup title="Share your work" className="p-4">
            <PersonalSpace />
          </SettingsGroup>
        ) : (
          <MembersSection key={space.id} space={space} />
        ))}
      {section === 'links' && <LinksSection />}
      {section === 'danger' && <DangerSection space={space} />}
    </SettingsDialogShell>
  );
}

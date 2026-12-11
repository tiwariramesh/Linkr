import { useEffect } from 'react';
import { create } from 'zustand';
import { api } from '@/lib/api';
import type { Member } from '@/lib/types';
import { useStore } from '@/store/store';

// The people in each space (2.10), for giving tasks to someone, their avatars and @mentions. Loaded
// once per space and again when the space list changes (someone joined or left).

export const useMembers = create<Record<string, Member[]>>(() => ({}));
const loading = new Set<string>();
// The member count each list was loaded at: a change means someone joined or left.
const loadedAt = new Map<string, number | undefined>();

export async function loadMembers(spaceId: string, force = false) {
  if (loading.has(spaceId) || (!force && useMembers.getState()[spaceId])) return;
  loading.add(spaceId);
  try {
    const { members } = await api.get<{ members: Member[] }>(`/spaces/${spaceId}/members`);
    useMembers.setState({ [spaceId]: members });
  } catch {
    // offline: try again next time
  } finally {
    loading.delete(spaceId);
  }
}

// The open space's members (empty for a Personal space).
export function useSpaceMembers(): Member[] {
  const spaceId = useStore((state) => state.spaceId);
  const space = useStore((state) => state.spaces.find((s) => s.id === state.spaceId));
  const shared = space?.kind === 'team';
  const count = space?.memberCount;
  const members = useMembers((state) => (spaceId ? state[spaceId] : undefined));
  useEffect(() => {
    if (!spaceId || !shared) return;
    const stale = loadedAt.has(spaceId) && loadedAt.get(spaceId) !== count;
    loadedAt.set(spaceId, count);
    void loadMembers(spaceId, stale);
  }, [spaceId, shared, count]);
  return shared ? (members ?? []) : [];
}

export const memberName = (member: Pick<Member, 'name' | 'username'> | undefined) =>
  member ? member.name || member.username : 'Someone';

import { toast } from 'sonner';
import { create } from 'zustand';
import { api, ApiError } from '@/lib/api';
import {
  FEATURES,
  NOTIFY_DEFAULTS,
  TODO_DEFAULTS,
  setFeature,
  setNotifyPrefs,
  setTodoPrefs,
  usePrefs,
  type FeatureName,
  type NotifyPrefs,
  type TodoPrefs,
} from '@/lib/features';
import { setMotion, setTheme, useMotion, useTheme, type Theme } from '@/lib/theme';
import type { Space } from '@/lib/types';
import { loadSession, updateSpace, useStore } from '@/store/store';

// Settings changes wait here (2.9) until Save changes, so changes on several Settings pages are
// applied together; Discard drops them. Actions (inviting, changing a password, deleting) still
// happen at once.

type SpacePatch = Partial<Pick<Space, 'name' | 'shows'>>;
type Draft = {
  todo: Partial<TodoPrefs>;
  notify: Partial<NotifyPrefs>;
  features: Partial<Record<FeatureName, boolean>>;
  theme?: Theme;
  motion?: 'system' | 'full';
  profile: { name?: string; username?: string };
  spaces: Record<string, SpacePatch>;
  saving: boolean;
};

const empty = (): Omit<Draft, 'saving'> => ({ todo: {}, notify: {}, features: {}, profile: {}, spaces: {} });

export const useSettingsDraft = create<Draft>(() => ({ ...empty(), saving: false }));
const set = useSettingsDraft.setState;
const get = useSettingsDraft.getState;

// Keeps only what differs from the saved value, so changing something back clears it.
function patchOf<T extends object>(current: Partial<T>, key: keyof T, value: unknown, saved: unknown): Partial<T> {
  const next = { ...current };
  if (value === saved) delete next[key];
  else (next as Record<keyof T, unknown>)[key] = value;
  return next;
}

// ---- Reading: what the page shows (saved values with the draft on top) ----

export function useDraftTodo(): TodoPrefs {
  const saved = usePrefs((state) => state.todo);
  const draft = useSettingsDraft((state) => state.todo);
  return { ...TODO_DEFAULTS, ...saved, ...draft };
}
export function useDraftNotify(): NotifyPrefs {
  const saved = usePrefs((state) => state.notify);
  const draft = useSettingsDraft((state) => state.notify);
  return { ...NOTIFY_DEFAULTS, ...saved, ...draft };
}
const savedFeature = (name: FeatureName) =>
  usePrefs.getState().features[name] ?? FEATURES.find((f) => f.name === name)?.default ?? true;
export function useDraftFeature(name: FeatureName): boolean {
  const saved = usePrefs((state) => state.features[name] ?? FEATURES.find((f) => f.name === name)?.default ?? true);
  const draft = useSettingsDraft((state) => state.features[name]);
  return draft ?? saved;
}
export function useDraftTheme(): Theme {
  const saved = useTheme((state) => state.theme);
  return useSettingsDraft((state) => state.theme) ?? saved;
}
export function useDraftMotion(): 'system' | 'full' {
  const saved = useMotion((state) => state.motion);
  return useSettingsDraft((state) => state.motion) ?? saved;
}
export function useDraftSpace(space: Space): Space {
  const draft = useSettingsDraft((state) => state.spaces[space.id]);
  return { ...space, ...draft };
}
export function useDraftProfile() {
  const user = useStore((state) => state.user);
  const draft = useSettingsDraft((state) => state.profile);
  return { name: draft.name ?? user?.name ?? '', username: draft.username ?? user?.username ?? '' };
}

// ---- Writing to the draft ----

export function draftTodo(patch: Partial<TodoPrefs>) {
  let todo = get().todo;
  const saved = { ...TODO_DEFAULTS, ...usePrefs.getState().todo };
  for (const [key, value] of Object.entries(patch))
    todo = patchOf(todo, key as keyof TodoPrefs, value, saved[key as keyof TodoPrefs]);
  set({ todo });
}
export function draftNotify(patch: Partial<NotifyPrefs>) {
  let notify = get().notify;
  const saved = { ...NOTIFY_DEFAULTS, ...usePrefs.getState().notify };
  for (const [key, value] of Object.entries(patch))
    notify = patchOf(notify, key as keyof NotifyPrefs, value, saved[key as keyof NotifyPrefs]);
  set({ notify });
}
export const draftFeature = (name: FeatureName, on: boolean) =>
  set({ features: patchOf(get().features, name, on, savedFeature(name)) });
export const draftTheme = (theme: Theme) => set({ theme: theme === useTheme.getState().theme ? undefined : theme });
export const draftMotion = (motion: 'system' | 'full') =>
  set({ motion: motion === useMotion.getState().motion ? undefined : motion });
export function draftProfile(patch: { name?: string; username?: string }) {
  const user = useStore.getState().user;
  let profile = get().profile;
  if (patch.name !== undefined) profile = patchOf(profile, 'name', patch.name, user?.name ?? '');
  if (patch.username !== undefined) profile = patchOf(profile, 'username', patch.username, user?.username ?? '');
  set({ profile });
}
export function draftSpace(space: Space, patch: SpacePatch) {
  let next: SpacePatch = get().spaces[space.id] ?? {};
  for (const [key, value] of Object.entries(patch))
    next = patchOf(next, key as keyof SpacePatch, value, space[key as keyof SpacePatch]);
  const spaces = { ...get().spaces };
  if (Object.keys(next).length) spaces[space.id] = next;
  else delete spaces[space.id];
  set({ spaces });
}

// ---- Saving ----

export function draftCount(draft: Draft = get()): number {
  return (
    Object.keys(draft.todo).length +
    Object.keys(draft.notify).length +
    Object.keys(draft.features).length +
    (draft.theme ? 1 : 0) +
    (draft.motion ? 1 : 0) +
    Object.keys(draft.profile).length +
    Object.values(draft.spaces).reduce((sum, patch) => sum + Object.keys(patch).length, 0)
  );
}

export const discardDraft = () => set({ ...empty() });

// Applies everything; what fails stays in the draft so it can be tried again.
export async function saveDraft() {
  const draft = get();
  if (draft.saving || !draftCount(draft)) return;
  set({ saving: true });
  const failed: string[] = [];
  const left = empty();
  try {
    if (draft.theme) setTheme(draft.theme);
    if (draft.motion) setMotion(draft.motion);
    if (Object.keys(draft.todo).length && !(await setTodoPrefs(draft.todo))) {
      failed.push('To-do');
      left.todo = draft.todo;
    }
    if (Object.keys(draft.notify).length && !(await setNotifyPrefs(draft.notify))) {
      failed.push('Notifications');
      left.notify = draft.notify;
    }
    for (const [name, on] of Object.entries(draft.features)) {
      if (!(await setFeature(name as FeatureName, on!))) {
        failed.push('Features');
        left.features[name as FeatureName] = on;
      }
    }
    for (const [spaceId, patch] of Object.entries(draft.spaces)) {
      await updateSpace(spaceId, patch);
      const now = useStore.getState().spaces.find((s) => s.id === spaceId);
      if (now && Object.entries(patch).some(([key, value]) => now[key as keyof Space] !== value)) {
        failed.push('Spaces');
        left.spaces[spaceId] = patch;
      }
    }
    const { name, username } = draft.profile;
    if (name !== undefined || username !== undefined) {
      try {
        if (name !== undefined) await api.patch('/me/name', { name: name.trim() });
        if (username !== undefined) await api.patch('/me/username', { username: username.trim() });
        await loadSession();
      } catch (error) {
        failed.push(error instanceof ApiError ? error.message : 'Profile');
        left.profile = draft.profile;
      }
    }
  } finally {
    set({ ...left, saving: false });
  }
  if (failed.length) toast.error(`Couldn’t save: ${[...new Set(failed)].join(', ')}. The rest is saved.`);
  else toast.success('Settings saved');
}

import { create } from 'zustand';
import { api } from '@/lib/api';

// Optional parts of the app each person can switch off in Settings › Appearance. Choices are saved
// on the server so they follow the account to every device, and cached here for an instant start.
// A new feature is one entry below (and its name in server/src/lib/prefs.ts).

export type FeatureName = 'dashboard' | 'graph' | 'dailyNotes' | 'todo';

type FeatureDef = {
  name: FeatureName;
  label: string;
  description: string;
  default: boolean;
  // Not offered in Settings yet (still being built); useFeature() still answers for it.
  hidden?: boolean;
};

export const FEATURES: FeatureDef[] = [
  {
    name: 'dashboard',
    label: 'Dashboard',
    description: 'An overview page for each space.',
    default: true,
    hidden: true,
  },
  {
    name: 'todo',
    label: 'To-do',
    description: 'Tasks and lists beside your notes, with a To-do and Notes switch in the sidebar.',
    default: true,
  },
  {
    name: 'graph',
    label: 'Graph',
    description: 'See how your notes link together, for a whole space and beside each page.',
    default: true,
  },
  {
    name: 'dailyNotes',
    label: 'Daily notes',
    description: 'A Today button that opens today’s note in your Daily notes folder.',
    default: true,
  },
];

type Choices = Partial<Record<FeatureName, boolean>>;
// What writing with a text file means, once someone ticked “Remember for …” (lib/document-files.ts).
export type DocFormat = 'md' | 'txt' | 'docx';
export type DocChoice = 'file' | 'copy' | 'beside';
// To-do planning (2.4): minutes in the working day, the week's first day, the longest quick task in
// minutes, and how many days ahead count as urgent.
export type TodoPrefs = {
  capacity: number;
  weekStart: 'mon' | 'sun';
  quick: number;
  urgentDays: number;
  // Where a task written in a note goes: 'inbox' or a list's id.
  noteList: string;
  // Today's note shows the day's tasks.
  dailyTasks: boolean;
  // A [ ] line written in a note becomes a real task.
  checklistTasks: boolean;
  // Finishing the weekly review saves its report as a note in Reviews.
  reviewNotes: boolean;
};
export const TODO_DEFAULTS: TodoPrefs = {
  capacity: 6 * 60,
  weekStart: 'mon',
  quick: 5,
  urgentDays: 2,
  noteList: 'inbox',
  dailyTasks: true,
  checklistTasks: true,
  reviewNotes: true,
};

// What you're told about (2.9): notes changing under your tasks, reminders for tasks with a time,
// and the weekly review. All on unless switched off.
export type NotifyPrefs = { noteChanged: boolean; reminders: boolean; review: boolean };
export const NOTIFY_DEFAULTS: NotifyPrefs = { noteChanged: true, reminders: true, review: true };

export type Prefs = {
  features?: Choices;
  docChoice?: Partial<Record<DocFormat, DocChoice>>;
  todo?: Partial<TodoPrefs>;
  notify?: Partial<NotifyPrefs>;
};

const KEY = 'linkr-prefs';

function readCache(): Prefs {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Prefs;
  } catch {
    return {};
  }
}

function writeCache(features: Choices) {
  try {
    const { docChoice, todo, notify } = usePrefs.getState();
    localStorage.setItem(KEY, JSON.stringify({ features, docChoice, todo, notify }));
  } catch {
    // storage blocked: the server copy still applies on the next visit
  }
}

export const usePrefs = create<{
  features: Choices;
  docChoice: NonNullable<Prefs['docChoice']>;
  todo: Partial<TodoPrefs>;
  notify: Partial<NotifyPrefs>;
}>(() => {
  const cached = readCache();
  return {
    features: cached.features ?? {},
    docChoice: cached.docChoice ?? {},
    todo: cached.todo ?? {},
    notify: cached.notify ?? {},
  };
});

export function useNotifyPrefs(): NotifyPrefs {
  const notify = usePrefs((state) => state.notify);
  return { ...NOTIFY_DEFAULTS, ...notify };
}

export async function setNotifyPrefs(patch: Partial<NotifyPrefs>) {
  const before = usePrefs.getState().notify;
  usePrefs.setState({ notify: { ...before, ...patch } });
  writeCache(usePrefs.getState().features);
  try {
    receivePrefs(await api.patch<Prefs>('/me/prefs', { notify: patch }));
    return true;
  } catch {
    usePrefs.setState({ notify: before });
    writeCache(usePrefs.getState().features);
    return false;
  }
}

// The choices with the defaults filled in. (Selects the stored object, so it re-renders only when it changes.)
export function useTodoPrefs(): TodoPrefs {
  const todo = usePrefs((state) => state.todo);
  return { ...TODO_DEFAULTS, ...todo };
}

export const todoPrefs = (): TodoPrefs => ({ ...TODO_DEFAULTS, ...usePrefs.getState().todo });

// Shown at once; put back if the server refuses.
export async function setTodoPrefs(patch: Partial<TodoPrefs>) {
  const before = usePrefs.getState().todo;
  usePrefs.setState({ todo: { ...before, ...patch } });
  writeCache(usePrefs.getState().features);
  try {
    receivePrefs(await api.patch<Prefs>('/me/prefs', { todo: patch }));
    return true;
  } catch {
    usePrefs.setState({ todo: before });
    writeCache(usePrefs.getState().features);
    return false;
  }
}

const resolve = (features: Choices, name: FeatureName) =>
  features[name] ?? FEATURES.find((feature) => feature.name === name)?.default ?? true;

export function useFeature(name: FeatureName): boolean {
  return usePrefs((state) => resolve(state.features, name));
}

export const isFeatureOn = (name: FeatureName) => resolve(usePrefs.getState().features, name);

// The server's copy (from /me, or after another device changed it) wins over the cache.
export function receivePrefs(prefs: Prefs | undefined) {
  const features = prefs?.features ?? {};
  usePrefs.setState({
    features,
    docChoice: prefs?.docChoice ?? {},
    todo: prefs?.todo ?? {},
    notify: prefs?.notify ?? {},
  });
  writeCache(features);
}

export async function refreshPrefs() {
  try {
    receivePrefs(await api.get<Prefs>('/me/prefs'));
  } catch {
    // offline or signed out: keep what we have
  }
}

// Shown at once; put back if the server refuses.
export async function setFeature(name: FeatureName, on: boolean) {
  const before = usePrefs.getState().features;
  const features = { ...before, [name]: on };
  usePrefs.setState({ features });
  writeCache(features);
  try {
    receivePrefs(await api.patch<Prefs>('/me/prefs', { features: { [name]: on } }));
    return true;
  } catch {
    usePrefs.setState({ features: before });
    writeCache(before);
    return false;
  }
}

export const rememberedDocChoice = (format: DocFormat) => usePrefs.getState().docChoice[format];

// null forgets it. Shown at once; the server's answer settles it.
export async function rememberDocChoice(format: DocFormat, choice: DocChoice | null) {
  const docChoice = { ...usePrefs.getState().docChoice };
  if (choice) docChoice[format] = choice;
  else delete docChoice[format];
  usePrefs.setState({ docChoice });
  writeCache(usePrefs.getState().features);
  try {
    receivePrefs(await api.patch<Prefs>('/me/prefs', { docChoice: { [format]: choice } }));
  } catch {
    // offline: kept on this device for now
  }
}

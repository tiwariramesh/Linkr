import { create } from 'zustand';
import { newId } from '@/lib/ids';
import { parsePlace, pathOnly } from '@/lib/places';

// Tabs, and the optional second pane beside the first. Each space keeps its own set, remembered on
// this device. Pane 0 follows the address bar; pane 1 has a router of its own (see PaneRouter).
//
// Opening something replaces the temporary tab (shown in italics) if there is one, VS Code style, so
// browsing doesn't pile up tabs; editing a tab, or double-clicking it, keeps it.

// Split screen (a second pane beside the first) is switched off for now (2.6): it made the app feel
// busy. Everything that would open a page beside opens it in a new tab instead; flip this to bring
// the second pane back.
export const SPLIT_PANES = false;

export type PaneId = 0 | 1;
export type Tab = { id: string; path: string; temp: boolean };
export type Pane = { tabs: Tab[]; activeId: string | null };

type State = {
  spaceId: string | null;
  panes: [Pane, Pane | null];
  focused: PaneId;
  // Width of pane 0 when split, as a fraction.
  split: number;
  // Recently closed pages, newest last, for "Reopen closed tab".
  closed: string[];
  // A tab being dragged (for the "drop to open beside" target).
  draggingTab: { pane: PaneId; id: string } | null;
};

const emptyPane = (): Pane => ({ tabs: [], activeId: null });

export const useWorkspace = create<State>(() => ({
  spaceId: null,
  panes: [emptyPane(), null],
  focused: 0,
  split: 0.5,
  closed: [],
  draggingTab: null,
}));

const set = useWorkspace.setState;
const get = useWorkspace.getState;

// ---- Remembering tabs per space ----

const storageKey = (spaceId: string) => `linkr-workspace:${spaceId}`;

function save() {
  const { spaceId, panes, focused, split } = get();
  if (!spaceId) return;
  try {
    localStorage.setItem(storageKey(spaceId), JSON.stringify({ panes, focused, split }));
  } catch {
    // storage blocked: tabs last until the page is reloaded
  }
}

let saveTimer: number | undefined;
useWorkspace.subscribe(() => {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(save, 200);
});
// Leaving or reloading the page doesn't wait for the timer.
window.addEventListener('pagehide', save);

const validPane = (pane: unknown, spaceId: string): Pane | null => {
  if (!pane || typeof pane !== 'object' || !Array.isArray((pane as Pane).tabs)) return null;
  const tabs = (pane as Pane).tabs.filter(
    (tab) => typeof tab?.path === 'string' && typeof tab.id === 'string' && parsePlace(tab.path)?.spaceId === spaceId
  );
  const activeId = tabs.some((tab) => tab.id === (pane as Pane).activeId)
    ? (pane as Pane).activeId
    : (tabs[0]?.id ?? null);
  return tabs.length ? { tabs, activeId } : null;
};

// Called when a space opens, before its first page is matched to a tab.
export function loadWorkspace(spaceId: string) {
  if (get().spaceId === spaceId) return;
  let saved: { panes?: unknown[]; focused?: number; split?: number } = {};
  try {
    saved = JSON.parse(localStorage.getItem(storageKey(spaceId)) ?? '{}');
  } catch {
    saved = {};
  }
  const first = validPane(saved.panes?.[0], spaceId) ?? emptyPane();
  const second = SPLIT_PANES ? validPane(saved.panes?.[1], spaceId) : null;
  set({
    spaceId,
    panes: [first, second],
    focused: second && saved.focused === 1 ? 1 : 0,
    split: typeof saved.split === 'number' ? Math.min(0.75, Math.max(0.25, saved.split)) : 0.5,
    closed: [],
  });
}

// ---- Updating panes ----

function updatePane(pane: PaneId, change: (current: Pane) => Pane | null) {
  const panes = [...get().panes] as State['panes'];
  const current = panes[pane];
  if (!current) return;
  const next = change(current);
  if (pane === 0) panes[0] = next ?? emptyPane();
  else panes[1] = next;
  set({ panes });
}

export const activeTab = (pane: PaneId): Tab | undefined => {
  const current = get().panes[pane];
  return current?.tabs.find((tab) => tab.id === current.activeId);
};

const samePage = (a: string, b: string) => pathOnly(a) === pathOnly(b);

// ---- Following each pane's router ----

// Whether the latest click was inside a pane (a card, a subfolder) rather than the sidebar or search.
// Reset on every press, then set by the pane (React's handlers run after this window listener).
let pointerInPane = false;
window.addEventListener('pointerdown', () => (pointerInPane = false), true);
window.addEventListener('keydown', () => (pointerInPane = false), true);
export const notePointerInPane = () => {
  pointerInPane = true;
};

type Intent = 'default' | 'replace' | 'new';
const intents: [Intent | null, Intent | null] = [null, null];
// A pane's router: a path to go to, or a step back (-1) or forward (1) in its history.
type Navigate = (to: string | number) => void;
const navigators: [Navigate | null, Navigate | null] = [null, null];

export function registerNavigator(pane: PaneId, navigate: Navigate | null) {
  navigators[pane] = navigate;
}

// Back and Forward in the browser bar.
export function goHistory(pane: PaneId, delta: number) {
  focusPane(pane);
  navigators[pane]?.(delta);
}

// A pane's router moved to `path`: show it in the right tab.
export function syncLocation(pane: PaneId, path: string) {
  const intent = intents[pane] ?? 'default';
  intents[pane] = null;
  const place = parsePlace(path);
  if (!place || place.kind === 'present') return;
  if (pane === 1 && !get().panes[1]) set({ panes: [get().panes[0], emptyPane()] });
  updatePane(pane, (current) => {
    const tabs = [...current.tabs];
    const active = tabs.findIndex((tab) => tab.id === current.activeId);
    const existing = tabs.findIndex((tab) => samePage(tab.path, path));
    if (intent === 'replace' && active >= 0) {
      if (existing >= 0 && existing !== active) {
        tabs[existing] = { ...tabs[existing], path };
        return { tabs, activeId: tabs[existing].id };
      }
      tabs[active] = { ...tabs[active], path };
      return { tabs, activeId: tabs[active].id };
    }
    if (existing >= 0) {
      tabs[existing] = { ...tabs[existing], path };
      return { tabs, activeId: tabs[existing].id };
    }
    if (intent !== 'new') {
      const temp = tabs.findIndex((tab) => tab.temp);
      // Following a link inside the temporary tab keeps that tab (it led somewhere), and the new
      // page takes a temporary tab of its own.
      if (temp >= 0 && temp === active && pointerInPane) tabs[temp] = { ...tabs[temp], temp: false };
      else if (temp >= 0) {
        tabs[temp] = { ...tabs[temp], path };
        return { tabs, activeId: tabs[temp].id };
      }
    }
    const tab: Tab = { id: newId(), path, temp: intent !== 'new' };
    tabs.splice(active >= 0 ? active + 1 : tabs.length, 0, tab);
    return { tabs, activeId: tab.id };
  });
}

function go(pane: PaneId, path: string, intent: Intent) {
  const navigate = navigators[pane];
  if (!navigate) return;
  intents[pane] = intent;
  navigate(path);
}

// Opens a page: in the pane being worked in, a new tab, or beside it.
export function openPath(path: string, options: { newTab?: boolean; side?: boolean; replace?: boolean } = {}) {
  if (options.side) {
    openBeside(path);
    return;
  }
  const pane: PaneId = get().panes[1] && get().focused === 1 && navigators[1] ? 1 : 0;
  go(pane, path, options.newTab ? 'new' : options.replace ? 'replace' : 'default');
}

// Changes the page shown in a pane's current tab (stepping to the next item, say).
export function openInTab(pane: PaneId, path: string) {
  go(pane, path, 'replace');
}

function openBeside(path: string) {
  if (!SPLIT_PANES) {
    go(0, path, 'new');
    return;
  }
  const { panes } = get();
  if (panes[1] && navigators[1]) {
    set({ focused: 1 });
    go(1, path, 'new');
    return;
  }
  // The second pane starts with this page; its router mounts on it.
  const tab: Tab = { id: newId(), path, temp: false };
  set({ panes: [panes[0], { tabs: [tab], activeId: tab.id }], focused: 1 });
}

// ---- Tab actions ----

export function focusPane(pane: PaneId) {
  if (get().focused !== pane && get().panes[pane]) set({ focused: pane });
}

export function activateTab(pane: PaneId, id: string) {
  const tab = get().panes[pane]?.tabs.find((t) => t.id === id);
  if (!tab) return;
  focusPane(pane);
  updatePane(pane, (current) => ({ ...current, activeId: id }));
  go(pane, tab.path, 'default');
}

export function keepTab(pane: PaneId, id: string) {
  updatePane(pane, (current) => ({
    ...current,
    tabs: current.tabs.map((tab) => (tab.id === id && tab.temp ? { ...tab, temp: false } : tab)),
  }));
}

// Editing a page keeps its tab.
export function keepActiveTab(pane: PaneId) {
  const tab = activeTab(pane);
  if (tab?.temp) keepTab(pane, tab.id);
}

function remember(paths: string[]) {
  set({ closed: [...get().closed, ...paths].slice(-20) });
}

export function closeTabs(pane: PaneId, ids: string[]) {
  const current = get().panes[pane];
  if (!current || !ids.length) return;
  remember(current.tabs.filter((tab) => ids.includes(tab.id)).map((tab) => tab.path));
  const index = current.tabs.findIndex((tab) => tab.id === current.activeId);
  const tabs = current.tabs.filter((tab) => !ids.includes(tab.id));
  const activeClosed = ids.includes(current.activeId ?? '');

  if (!tabs.length) {
    if (pane === 1) {
      set({ panes: [get().panes[0], null], focused: 0 });
      return;
    }
    // The last tab of the first pane: the second pane (if any) takes its place, or the Inbox opens.
    const second = get().panes[1];
    if (second) {
      const next = second.tabs.find((tab) => tab.id === second.activeId) ?? second.tabs[0];
      set({ panes: [second, null], focused: 0 });
      go(0, next.path, 'default');
      return;
    }
    const spaceId = get().spaceId;
    set({ panes: [emptyPane(), null] });
    if (spaceId) go(0, `/s/${spaceId}`, 'default');
    return;
  }
  if (!activeClosed) {
    updatePane(pane, () => ({ tabs, activeId: current.activeId }));
    return;
  }
  const next = tabs[Math.min(index, tabs.length - 1)];
  updatePane(pane, () => ({ tabs, activeId: next.id }));
  go(pane, next.path, 'default');
}

export const closeTab = (pane: PaneId, id: string) => closeTabs(pane, [id]);

export function closeOtherTabs(pane: PaneId, keepId: string) {
  const current = get().panes[pane];
  if (!current) return;
  if (current.activeId !== keepId) activateTab(pane, keepId);
  closeTabs(
    pane,
    current.tabs.filter((tab) => tab.id !== keepId).map((tab) => tab.id)
  );
}

export function closeTabsToRight(pane: PaneId, id: string) {
  const current = get().panes[pane];
  if (!current) return;
  const index = current.tabs.findIndex((tab) => tab.id === id);
  if (current.tabs.findIndex((tab) => tab.id === current.activeId) > index) activateTab(pane, id);
  closeTabs(
    pane,
    current.tabs.slice(index + 1).map((tab) => tab.id)
  );
}

export function reopenClosedTab() {
  const closed = [...get().closed];
  const path = closed.pop();
  if (!path) return;
  set({ closed });
  openPath(path, { newTab: true });
}

// Moves a tab within its pane, or into the other pane (creating it if needed). `before` is the tab it
// lands in front of; null puts it last.
export function moveTab(from: PaneId, id: string, to: PaneId, before: string | null) {
  const source = get().panes[from];
  const tab = source?.tabs.find((t) => t.id === id);
  if (!source || !tab) return;
  if (from === to) {
    updatePane(from, (current) => {
      const tabs = current.tabs.filter((t) => t.id !== id);
      const at = before ? tabs.findIndex((t) => t.id === before) : tabs.length;
      tabs.splice(at < 0 ? tabs.length : at, 0, tab);
      return { ...current, tabs };
    });
    return;
  }
  const kept = { ...tab, temp: false };
  // The first pane always keeps at least one tab.
  if (from === 0 && source.tabs.length === 1) return;
  if (to === 1 && !get().panes[1]) {
    closeTabs(from, [id]);
    set({ closed: get().closed.slice(0, -1) }); // moved, not closed
    openBeside(tab.path);
    return;
  }
  closeTabs(from, [id]);
  set({ closed: get().closed.slice(0, -1) });
  const target = get().panes[to];
  if (!target) return;
  const tabs = target.tabs.filter((t) => !samePage(t.path, kept.path));
  const at = before ? tabs.findIndex((t) => t.id === before) : tabs.length;
  tabs.splice(at < 0 ? tabs.length : at, 0, kept);
  updatePane(to, () => ({ tabs, activeId: kept.id }));
  set({ focused: to });
  go(to, kept.path, 'default');
}

// Opens the current tab of the first pane beside it as well (or closes the split).
export function toggleSplit() {
  if (!SPLIT_PANES) return;
  const { panes } = get();
  if (panes[1]) {
    set({ panes: [panes[0], null], focused: 0 });
    return;
  }
  const tab = activeTab(0);
  if (tab) openBeside(tab.path);
}

export function setSplit(fraction: number) {
  set({ split: Math.min(0.75, Math.max(0.25, fraction)) });
}

// Step through the tabs of the pane being worked in.
export function cycleTab(step: 1 | -1) {
  const pane = get().focused;
  const current = get().panes[pane];
  if (!current?.tabs.length) return;
  const index = current.tabs.findIndex((tab) => tab.id === current.activeId);
  const next = current.tabs[(index + step + current.tabs.length) % current.tabs.length];
  activateTab(pane, next.id);
}

export function activateTabAt(index: number) {
  const pane = get().focused;
  const current = get().panes[pane];
  const tab = index < 0 ? current?.tabs.at(-1) : current?.tabs[index];
  if (tab) activateTab(pane, tab.id);
}

// The page in front of the person: the active tab of the pane they're working in.
export function focusedPath(): string | null {
  return activeTab(get().focused)?.path ?? activeTab(0)?.path ?? null;
}

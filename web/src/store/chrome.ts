import { create } from 'zustand';
import type { LinkMode } from '@/components/preview/Preview';
import type { Item } from '@/lib/types';

// The app frame: the sidebar's state, full screen reading, and each page's Editing/Viewing mode, so
// the browser bar above a page and the page itself agree on them.

export type SidebarState = 'expanded' | 'collapsed' | 'hidden';
// 'write' is Editing, 'read' is Viewing.
export type PageMode = 'read' | 'write';

const SIDEBAR_KEY = 'linkr-sidebar';
const MODES_KEY = 'linkr-item-modes';

function readSidebar(): SidebarState {
  try {
    const saved = localStorage.getItem(SIDEBAR_KEY);
    return saved === 'collapsed' || saved === 'hidden' ? saved : 'expanded';
  } catch {
    return 'expanded';
  }
}

function readModes(): Record<string, PageMode> {
  try {
    return JSON.parse(localStorage.getItem(MODES_KEY) ?? '{}') as Record<string, PageMode>;
  } catch {
    return {};
  }
}

type State = {
  sidebar: SidebarState;
  // Pages' chosen modes by document ("<itemId>" for items, "folder:<id>" for session notes).
  modes: Record<string, PageMode>;
  // Links: the live page or the reader copy, while the page is open.
  linkModes: Record<string, LinkMode>;
  // Full screen: whether the notes card sits beside the page.
  fullscreenNotes: boolean;
  // Whether the page's notes card is on screen in full screen (the page leaves it room).
  fullscreenCard: boolean;
  // Full screen also took the whole display (the browser's Fullscreen API).
  displayFullscreen: boolean;
};

export const useChrome = create<State>(() => ({
  sidebar: readSidebar(),
  modes: readModes(),
  linkModes: {},
  fullscreenNotes: true,
  fullscreenCard: false,
  displayFullscreen: false,
}));

export function setSidebar(sidebar: SidebarState) {
  useChrome.setState({ sidebar });
  try {
    localStorage.setItem(SIDEBAR_KEY, sidebar);
  } catch {
    // storage blocked
  }
}

// Ctrl+\ and the sidebar's own button: open <-> collapsed (a hidden sidebar comes back open).
export const toggleSidebar = () => setSidebar(useChrome.getState().sidebar === 'expanded' ? 'collapsed' : 'expanded');

// Links and files open in Viewing; your own notes open in Editing. Viewers only ever view.
export function defaultMode(kind: Item['kind'] | 'session'): PageMode {
  return kind === 'note' || kind === 'session' ? 'write' : 'read';
}

export function usePageMode(key: string, kind: Item['kind'] | 'session', canEdit: boolean): PageMode {
  const chosen = useChrome((state) => state.modes[key]);
  if (!canEdit) return 'read';
  return chosen ?? defaultMode(kind);
}

// remember: kept for this page on this device (a block link opening the notes isn't a choice).
export function setPageMode(key: string, mode: PageMode, remember = true) {
  useChrome.setState((state) => ({ modes: { ...state.modes, [key]: mode } }));
  if (!remember) return;
  try {
    const modes = readModes();
    delete modes[key];
    modes[key] = mode;
    // Most recent last; old entries fall off.
    localStorage.setItem(MODES_KEY, JSON.stringify(Object.fromEntries(Object.entries(modes).slice(-300))));
  } catch {
    // storage blocked
  }
}

// "Edit as note" on an uploaded .md or .docx file opens Editing (lib/document-files.ts).
window.addEventListener('linkr:item-mode', (event) => {
  const detail = (event as CustomEvent<{ itemId: string; mode: PageMode }>).detail;
  if (detail?.itemId) setPageMode(detail.itemId, detail.mode);
});

export const setLinkMode = (itemId: string, mode: LinkMode) =>
  useChrome.setState((state) => ({ linkModes: { ...state.linkModes, [itemId]: mode } }));

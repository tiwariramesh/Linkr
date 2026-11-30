import { create } from 'zustand';

// The panels on the right of a page (see components/panels). Which one is open, and whether the
// panel column is open at all, is remembered per kind of page on this device.

// 'item-view': an item whose page shows its notes itself (files, links with notes beside them).
export type PanelKind = 'item-read' | 'item-write' | 'item-view' | 'note' | 'session' | 'folder';
export type PanelId =
  | 'notes'
  | 'source'
  | 'outline'
  | 'backlinks'
  | 'highlights'
  | 'ask'
  | 'transcript'
  | 'session'
  | 'draft'
  | 'bookmarks'
  | 'tags'
  | 'history'
  | 'properties'
  | 'graph'
  | 'details';
type Placement = { open: boolean; active: PanelId };

type State = { width: number; byKind: Record<PanelKind, Placement> };

const KEY = 'linkr-panels';
const DEFAULTS: State = {
  width: 380,
  byKind: {
    'item-read': { open: true, active: 'notes' },
    'item-write': { open: true, active: 'source' },
    'item-view': { open: false, active: 'details' },
    note: { open: false, active: 'outline' },
    session: { open: false, active: 'outline' },
    folder: { open: false, active: 'highlights' },
  },
};

function read(): State {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<State> | null;
    return {
      width: typeof saved?.width === 'number' ? saved.width : DEFAULTS.width,
      byKind: { ...DEFAULTS.byKind, ...saved?.byKind },
    };
  } catch {
    return DEFAULTS;
  }
}

export const usePanels = create<State>(read);

usePanels.subscribe((state) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // storage blocked
  }
});

export const MIN_PANEL_WIDTH = 280;
export const MAX_PANEL_WIDTH = 640;

export function setPanelWidth(width: number) {
  usePanels.setState({ width: Math.round(Math.min(MAX_PANEL_WIDTH, Math.max(MIN_PANEL_WIDTH, width))) });
}

export function showPanel(kind: PanelKind, active: PanelId | null) {
  usePanels.setState((state) => ({
    byKind: {
      ...state.byKind,
      [kind]: active ? { open: true, active } : { ...state.byKind[kind], open: false },
    },
  }));
}

// Clicking the open panel's icon closes the column; any other icon opens that panel.
export function togglePanel(kind: PanelKind, id: PanelId) {
  const current = usePanels.getState().byKind[kind];
  showPanel(kind, current.open && current.active === id ? null : id);
}

import { create } from 'zustand';

// The panels on the right of a page (see components/panels). Which one is open, and whether the
// panel column is open at all, is remembered per kind of page on this device.

// 'item-view': an item whose page shows its notes itself (writing beside a link or text file).
// 'item-side': a file or unreadable link: the page fills the body, its notes are a panel card.
export type PanelKind = 'item-read' | 'item-write' | 'item-view' | 'item-side' | 'note' | 'session' | 'folder';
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
// cards: the panels open in the column, top to bottom; collapsed: those showing only their header.
// active: the panel shown on phones (one at a time, in a sheet).
type Placement = { open: boolean; active: PanelId; cards: PanelId[]; collapsed: PanelId[] };

type State = { width: number; byKind: Record<PanelKind, Placement> };

const KEY = 'linkr-panels';
const place = (open: boolean, active: PanelId): Placement => ({ open, active, cards: [active], collapsed: [] });
const DEFAULTS: State = {
  width: 380,
  byKind: {
    'item-read': place(true, 'notes'),
    'item-write': place(true, 'source'),
    note: place(false, 'outline'),
    session: place(false, 'outline'),
    folder: place(false, 'highlights'),
    'item-view': place(false, 'details'),
    'item-side': { open: true, active: 'notes', cards: ['notes', 'details'], collapsed: [] },
  },
};

// Earlier versions kept one panel per kind; it becomes the only card.
function upgrade(saved: Partial<Placement> | undefined, fallback: Placement): Placement {
  if (!saved || typeof saved !== 'object') return fallback;
  const active = saved.active ?? fallback.active;
  return {
    open: saved.open ?? fallback.open,
    active,
    cards: Array.isArray(saved.cards) ? saved.cards : [active],
    collapsed: Array.isArray(saved.collapsed) ? saved.collapsed : [],
  };
}

function read(): State {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<State> | null;
    const byKind = { ...DEFAULTS.byKind };
    for (const kind of Object.keys(byKind) as PanelKind[]) byKind[kind] = upgrade(saved?.byKind?.[kind], byKind[kind]);
    return { width: typeof saved?.width === 'number' ? saved.width : DEFAULTS.width, byKind };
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

function change(kind: PanelKind, update: (current: Placement) => Placement) {
  usePanels.setState((state) => ({ byKind: { ...state.byKind, [kind]: update(state.byKind[kind]) } }));
}

// Opens the column with this panel among its cards (expanded); null closes the column.
export function showPanel(kind: PanelKind, active: PanelId | null) {
  change(kind, (current) =>
    active
      ? {
          ...current,
          open: true,
          active,
          cards: current.cards.includes(active) ? current.cards : [...current.cards, active],
          collapsed: current.collapsed.filter((id) => id !== active),
        }
      : { ...current, open: false }
  );
}

// A panel's button in the rail: shows its card (bringing it forward if it's further down the stack),
// or takes it away if it's the one just brought forward.
export function togglePanel(kind: PanelKind, id: PanelId) {
  const current = usePanels.getState().byKind[kind];
  if (current.open && current.cards.includes(id) && current.active === id) closeCard(kind, id);
  else showPanel(kind, id);
}

export function closeCard(kind: PanelKind, id: PanelId) {
  change(kind, (current) => {
    const cards = current.cards.filter((card) => card !== id);
    return { ...current, cards, open: current.open && cards.length > 0, active: cards[0] ?? current.active };
  });
}

export function collapseCard(kind: PanelKind, id: PanelId, collapsed: boolean) {
  change(kind, (current) => ({
    ...current,
    collapsed: collapsed
      ? [...current.collapsed.filter((c) => c !== id), id]
      : current.collapsed.filter((c) => c !== id),
  }));
}

// The side-panels button in the browser bar: opens or closes the column (with a card in it).
export function toggleColumn(kind: PanelKind, fallback?: PanelId) {
  const current = usePanels.getState().byKind[kind];
  if (current.open) return showPanel(kind, null);
  const first = current.cards[0] ?? fallback ?? current.active;
  showPanel(kind, first);
}

import { createContext, useContext } from 'react';
import { useWorkspace, type PaneId } from '@/store/workspace';

// Which pane a page is in, so keyboard shortcuts act only in the pane being worked in.
export const PaneContext = createContext<PaneId>(0);

export const usePane = () => useContext(PaneContext);

export function useIsFocusedPane() {
  const pane = usePane();
  return useWorkspace((state) => state.focused === pane || !state.panes[1]);
}

// For listeners added outside React's render: is this pane the one being worked in right now?
export const isFocusedPane = (pane: PaneId) => {
  const state = useWorkspace.getState();
  return state.focused === pane || !state.panes[1];
};

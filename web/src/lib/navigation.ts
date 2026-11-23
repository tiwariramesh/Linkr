import { parsePlace } from '@/lib/places';
import { openPath, useWorkspace } from '@/store/workspace';

// Lets code outside components (store actions, helpers, the sidebar) change the page.
// AppShell registers React Router's navigate function here for the address bar; pages in a space
// open through the workspace, in the pane being worked in.
let navigator: (to: string) => void = (to) => window.location.assign(to);

export const setNavigator = (navigate: (to: string) => void) => {
  navigator = navigate;
};

export type OpenOptions = { newTab?: boolean; side?: boolean; replace?: boolean };

export function navigateTo(to: string, options: OpenOptions = {}) {
  const place = parsePlace(to);
  // Another space (or presenting) goes through the address bar; the space's own tabs then load.
  if (!place || place.kind === 'present' || place.spaceId !== useWorkspace.getState().spaceId) navigator(to);
  else openPath(to, options);
}

// Always the address bar: switching spaces, presenting.
export const navigateMain = (to: string) => navigator(to);

// What a click asks for: Ctrl/Cmd or the middle button opens a new tab, Alt opens beside.
export function openOptionsFor(event: {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  button?: number;
}): OpenOptions {
  if (event.altKey) return { side: true };
  if (event.ctrlKey || event.metaKey || event.button === 1) return { newTab: true };
  return {};
}

// For links into a space (the sidebar): a plain click follows the link in the pane being worked in;
// Ctrl/Cmd-click or the middle button opens a new tab, and Alt-click opens it beside.
export function linkHandlers(path: string, after?: () => void) {
  const open = (event: { preventDefault: () => void } & Parameters<typeof openOptionsFor>[0]) => {
    const options = openOptionsFor(event);
    const secondFocused = useWorkspace.getState().focused === 1 && !!useWorkspace.getState().panes[1];
    if (options.newTab || options.side || secondFocused) {
      event.preventDefault();
      navigateTo(path, options);
    }
    after?.();
  };
  return {
    onClick: open,
    onAuxClick: (event: Parameters<typeof open>[0]) => {
      if (event.button === 1) open(event);
    },
  };
}

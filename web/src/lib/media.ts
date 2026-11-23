import { useSyncExternalStore } from 'react';

// Whether a CSS media query matches, kept up to date.
export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false
  );
}

// Tablet width and up: room for the sidebar, split panes and the panel column.
export const useIsDesktop = () => useMediaQuery('(min-width: 768px)');

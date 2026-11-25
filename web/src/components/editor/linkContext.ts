import { createContext } from 'react';

// How links and embeds in a note find what they point at. Inside the app that's the space's store
// (the default, null). A public folder page has only what was shared, so it supplies its own: titles
// and bodies from the shared folder, and links that don't navigate.
export type LinkResolver = {
  title: (target: string) => string | null;
  body: (target: string) => string | null;
};

export const LinkContext = createContext<LinkResolver | null>(null);

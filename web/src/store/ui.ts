import { create } from 'zustand';

export type SpaceSettingsSection = 'general' | 'members' | 'links' | 'danger';
// Settings is a page (2.9): /s/<space>/settings/<section>.
export type SettingsSection =
  | 'profile'
  | 'security'
  | 'notifications'
  | 'spaces'
  | 'appearance'
  | 'todo'
  | 'notes'
  | 'browser'
  | 'ai'
  | 'import'
  | 'about';
export const SETTINGS_SECTIONS: SettingsSection[] = [
  'profile',
  'security',
  'notifications',
  'spaces',
  'appearance',
  'todo',
  'notes',
  'browser',
  'ai',
  'import',
  'about',
];

// Which dialogs are open. Kept apart from the data store so opening a dialog never re-renders lists.
type Ui = {
  editingItemId: string | null;
  movingItemIds: string[] | null;
  // "Move to space…": the folders or items being moved to another space (its dialog is open).
  movingToSpace: { folderIds: string[]; itemIds: string[] } | null;
  mobileNavOpen: boolean;
  // A just-created folder whose title should be focused for typing.
  focusTitleFolderId: string | null;
  // The same for a just-created note.
  focusTitleItemId: string | null;
  paletteOpen: boolean;
  // Focus mode hides the sidebar and panels, leaving the page (Ctrl+.).
  focusMode: boolean;
  // Phones: the list of open pages.
  mobileTabsOpen: boolean;
  // A #tag clicked in a note: the Tags panel shows what uses it.
  tagFocus: string | null;
  // The folder being copied with "Run again" (its dialog is open).
  runAgainFolderId: string | null;
  // Other dialogs: the open space's members and settings, a folder's public link, sending an item.
  spaceSettingsOpen: boolean;
  // The section picked in space settings (null: its default), and whether a phone has drilled into it.
  spaceSettingsPick: { section: SpaceSettingsSection; drilled: boolean } | null;
  shareFolderId: string | null;
  sendItemId: string | null;
  // A highlight to scroll to and flash in the reader view (set from a highlights list).
  focusHighlightId: string | null;
  // Highlights of the open reader copy whose text couldn't be found in it.
  lostHighlightIds: string[];
};

export const useUi = create<Ui>(() => ({
  editingItemId: null,
  movingItemIds: null,
  movingToSpace: null,
  mobileNavOpen: false,
  focusTitleFolderId: null,
  focusTitleItemId: null,
  paletteOpen: false,
  focusMode: false,
  mobileTabsOpen: false,
  tagFocus: null,
  runAgainFolderId: null,
  spaceSettingsOpen: false,
  spaceSettingsPick: null,
  shareFolderId: null,
  sendItemId: null,
  focusHighlightId: null,
  lostHighlightIds: [],
}));

export const editItem = (id: string | null) => useUi.setState({ editingItemId: id });
// Opens the Settings page on a section (Profile when none is given), in the open space.
export function openSettings(section: SettingsSection = 'profile') {
  void Promise.all([import('@/lib/navigation'), import('@/store/store')]).then(([navigation, store]) => {
    const spaceId = store.useStore.getState().spaceId;
    if (!spaceId) return;
    // Already in Settings: that tab moves to the section instead of a new one opening.
    const onSettings = /\/settings(\/|$)/.test(window.location.pathname);
    navigation.navigateTo(`/s/${spaceId}/settings/${section}`, onSettings ? { replace: true } : {});
  });
}
export const askMoveItems = (ids: string[] | null) => useUi.setState({ movingItemIds: ids });
export const askMoveToSpace = (moving: Ui['movingToSpace']) => useUi.setState({ movingToSpace: moving });
export const setMobileNav = (open: boolean) => useUi.setState({ mobileNavOpen: open });
export const focusFolderTitle = (id: string | null) => useUi.setState({ focusTitleFolderId: id });
export const focusItemTitle = (id: string | null) => useUi.setState({ focusTitleItemId: id });
// Opening starts on the default section; closing leaves it be while the dialog fades out.
// The open space's settings live in Settings > Spaces and members.
export const openSpaceSettings = (open: boolean) => {
  if (open) openSettings('spaces');
};
export const askShareFolder = (folderId: string | null) => useUi.setState({ shareFolderId: folderId });
export const askSendItem = (itemId: string | null) => useUi.setState({ sendItemId: itemId });
export const askRunAgain = (folderId: string | null) => useUi.setState({ runAgainFolderId: folderId });
export const focusHighlight = (id: string | null) => useUi.setState({ focusHighlightId: id });
export const openPalette = (open: boolean) => useUi.setState({ paletteOpen: open });
export const setFocusMode = (on: boolean) => useUi.setState({ focusMode: on });

// Which folders are expanded in the sidebar, remembered per browser.
const EXPANDED_KEY = 'linkr-expanded';
function readExpanded(): string[] {
  try {
    return JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? '[]');
  } catch {
    return [];
  }
}
export const useExpanded = create<{ ids: string[] }>(() => ({ ids: readExpanded() }));
export function setExpanded(id: string, open: boolean) {
  const ids = useExpanded.getState().ids.filter((x) => x !== id);
  if (open) ids.push(id);
  useExpanded.setState({ ids });
  try {
    localStorage.setItem(EXPANDED_KEY, JSON.stringify(ids));
  } catch {
    // storage blocked
  }
}

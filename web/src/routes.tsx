import { lazy, Suspense, type ReactNode } from 'react';
import type { RouteObject } from 'react-router';
import { FolderPage } from '@/pages/FolderPage';

// The pages inside a space. Both panes of the workspace use these: the first through the address
// bar, the second through a router of its own (components/workspace/PaneRouter).

const ArchivePage = lazy(() => import('@/pages/ArchivePage').then((m) => ({ default: m.ArchivePage })));
const ItemPage = lazy(() => import('@/pages/ItemPage').then((m) => ({ default: m.ItemPage })));
const SessionNotesPage = lazy(() => import('@/pages/SessionNotesPage').then((m) => ({ default: m.SessionNotesPage })));
const TrashPage = lazy(() => import('@/pages/TrashPage').then((m) => ({ default: m.TrashPage })));
const GraphPage = lazy(() => import('@/pages/GraphPage').then((m) => ({ default: m.GraphPage })));
const SettingsPage = lazy(() => import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const NotificationsPage = lazy(() =>
  import('@/pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage }))
);
const HomePage = lazy(() => import('@/pages/HomePage').then((m) => ({ default: m.HomePage })));
const TodoPage = lazy(() => import('@/pages/TodoPage').then((m) => ({ default: m.TodoPage })));
const TaskPage = lazy(() => import('@/pages/TaskPage').then((m) => ({ default: m.TaskPage })));
const PresentPage = lazy(() => import('@/pages/PresentPage').then((m) => ({ default: m.PresentPage })));

const later = (page: ReactNode) => <Suspense>{page}</Suspense>;

export const spacePages: RouteObject[] = [
  { index: true, element: <FolderPage /> },
  { path: 'f/:folderId', element: <FolderPage /> },
  { path: 'f/:folderId/notes', element: later(<SessionNotesPage />) },
  { path: 'i/:itemId', element: later(<ItemPage />) },
  { path: 'archive', element: later(<ArchivePage />) },
  { path: 'trash', element: later(<TrashPage />) },
  { path: 'graph', element: later(<GraphPage />) },
  { path: 'home', element: later(<HomePage />) },
  { path: 'notifications', element: later(<NotificationsPage />) },
  { path: 'settings', element: later(<SettingsPage />) },
  { path: 'settings/:section', element: later(<SettingsPage />) },
  { path: 'todo', element: later(<TodoPage />) },
  { path: 'todo/:view', element: later(<TodoPage />) },
  { path: 'todo/l/:listId', element: later(<TodoPage />) },
  { path: 'todo/t/:taskId', element: later(<TaskPage />) },
];

// Full screen, outside the tabs: only from the address bar.
export const presentPage: RouteObject = { path: 'present/:folderId', element: later(<PresentPage />) };

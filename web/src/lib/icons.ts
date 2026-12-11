import {
  Bell,
  Users,
  Map as MapIcon,
  ChartColumn,
  Target,
  ArrowUp,
  ListChecks,
  Paperclip,
  Repeat,
  CalendarDays,
  CircleCheckBig,
  Clock,
  Flag,
  House,
  Sun,
  Calendar,
  Columns3,
  Grid2x2,
  Sheet,
  ListTodo,
  SquareCheckBig,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudCheck,
  Ellipsis,
  Eye,
  FileText,
  Folder,
  Highlighter,
  Inbox,
  Link,
  List,
  Maximize,
  Minimize,
  PanelLeft,
  PanelRight,
  PenLine,
  Plus,
  RotateCw,
  Search,
  Settings,
  Share,
  Sparkle,
  Star,
  TriangleAlert,
  Undo2,
  Waypoints,
  X,
  type LucideIcon,
} from 'lucide-react';

// One icon set for the app frame (the bar, sidebar, panels, menus and status bar), by what the
// icon means rather than what it looks like, so the same action always shows the same picture.

export type IconName =
  | 'back'
  | 'forward'
  | 'up'
  | 'reload'
  | 'edit'
  | 'view'
  | 'share'
  | 'more'
  | 'panel'
  | 'sidebar'
  | 'fullscreen'
  | 'exitFull'
  | 'search'
  | 'today'
  | 'inbox'
  | 'graph'
  | 'folder'
  | 'note'
  | 'link'
  | 'close'
  | 'plus'
  | 'chevron'
  | 'outline'
  | 'backlinks'
  | 'ai'
  | 'highlight'
  | 'star'
  | 'check'
  | 'saved'
  | 'alert'
  | 'settings'
  | 'todo'
  | 'sun'
  | 'upcoming'
  | 'allTasks'
  | 'clock'
  | 'flag'
  | 'board'
  | 'matrix'
  | 'table'
  | 'file'
  | 'repeat'
  | 'checklist'
  | 'home'
  | 'people'
  | 'bell'
  | 'itinerary'
  | 'insights'
  | 'review'
  | 'task'
  | 'week';

export const ICONS: Record<IconName, LucideIcon> = {
  file: Paperclip,
  repeat: Repeat,
  checklist: ListChecks,
  todo: SquareCheckBig,
  sun: Sun,
  upcoming: CalendarDays,
  allTasks: ListTodo,
  clock: Clock,
  flag: Flag,
  board: Columns3,
  matrix: Grid2x2,
  table: Sheet,
  back: ChevronLeft,
  forward: ChevronRight,
  up: ArrowUp,
  reload: RotateCw,
  edit: PenLine,
  view: Eye,
  share: Share,
  more: Ellipsis,
  panel: PanelRight,
  sidebar: PanelLeft,
  fullscreen: Maximize,
  exitFull: Minimize,
  search: Search,
  today: Calendar,
  inbox: Inbox,
  graph: Waypoints,
  folder: Folder,
  note: FileText,
  link: Link,
  close: X,
  plus: Plus,
  chevron: ChevronDown,
  outline: List,
  backlinks: Undo2,
  ai: Sparkle,
  highlight: Highlighter,
  star: Star,
  check: Check,
  saved: CloudCheck,
  alert: TriangleAlert,
  settings: Settings,
  home: House,
  people: Users,
  bell: Bell,
  itinerary: MapIcon,
  insights: ChartColumn,
  review: Target,
  task: CircleCheckBig,
  week: CalendarDays,
};

// Sizes by place: bars and menus, the collapsed sidebar rail, tabs, and the status bar.
export const ICON_SIZE = { bar: 16, rail: 18, tab: 14, status: 13 } as const;
export const ICON_STROKE = 1.75;

// Props for an icon in a given place: <Icon {...iconProps('bar')} />.
export const iconProps = (place: keyof typeof ICON_SIZE) => ({
  size: ICON_SIZE[place],
  strokeWidth: ICON_STROKE,
  'aria-hidden': true as const,
});

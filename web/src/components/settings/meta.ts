import {
  ArrowDownUp,
  Bell,
  CircleCheckBig,
  FileText,
  Info,
  Palette,
  Puzzle,
  Shield,
  Sparkles,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { SettingsSection } from '@/store/ui';

// The Settings page's sections, in the order and groups of the mockup.
export type SectionMeta = { id: SettingsSection; label: string; description: string; icon: LucideIcon; group: string };

export const SECTION_META: SectionMeta[] = [
  {
    id: 'profile',
    label: 'Profile',
    description: 'How you appear to people in shared spaces.',
    icon: UserRound,
    group: 'Account',
  },
  {
    id: 'security',
    label: 'Sign-in and security',
    description: 'Your password, and signing out.',
    icon: Shield,
    group: 'Account',
  },
  {
    id: 'notifications',
    label: 'Notifications',
    description: 'What you’re told about, in the bell and on the Notifications page.',
    icon: Bell,
    group: 'Account',
  },
  {
    id: 'spaces',
    label: 'Spaces and members',
    description: 'Personal spaces are only yours. Shared spaces have members.',
    icon: Users,
    group: 'Spaces',
  },
  {
    id: 'appearance',
    label: 'Appearance',
    description: 'Theme and animations, saved on this device.',
    icon: Palette,
    group: 'Preferences',
  },
  {
    id: 'todo',
    label: 'To-do',
    description: 'Saved to your account and used on every device.',
    icon: CircleCheckBig,
    group: 'Preferences',
  },
  {
    id: 'notes',
    label: 'Notes',
    description: 'Daily notes, the graph, and writing with text files.',
    icon: FileText,
    group: 'Preferences',
  },
  {
    id: 'browser',
    label: 'Browser extension',
    description: 'Save pages, selections and tab groups straight from Chrome or Edge.',
    icon: Puzzle,
    group: 'Connections',
  },
  {
    id: 'ai',
    label: 'AI',
    description: 'Summaries, questions and writing help, with the AI provider you choose.',
    icon: Sparkles,
    group: 'Connections',
  },
  {
    id: 'import',
    label: 'Import and export',
    description: 'Bring in bookmarks and notes from elsewhere, or take your notes with you.',
    icon: ArrowDownUp,
    group: 'Connections',
  },
  { id: 'about', label: 'About', description: 'What Linkr is, its version and licence.', icon: Info, group: 'Linkr' },
];

export const sectionMeta = (id: string | undefined) =>
  SECTION_META.find((section) => section.id === id) ??
  // Old links: Settings > Account is Profile now.
  SECTION_META[0];

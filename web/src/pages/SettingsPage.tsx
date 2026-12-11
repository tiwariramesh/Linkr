import { Fragment, type ReactNode } from 'react';
import { NavLink, useParams } from 'react-router';
import { AiSettingsTab } from '@/components/ai/AiSettingsTab';
import { SECTION_META, sectionMeta } from '@/components/settings/meta';
import {
  AboutSection,
  AppearanceSection,
  BrowserSection,
  ImportSection,
  NotesSection,
  NotificationsSection,
  ProfileSection,
  SecuritySection,
} from '@/components/settings/SettingsSections';
import { SpacesSettings } from '@/components/settings/SpacesSettings';
import { TodoSettings } from '@/components/settings/TodoSettings';
import { linkHandlers } from '@/lib/navigation';
import { cn } from '@/lib/utils';
import type { SettingsSection } from '@/store/ui';

// Settings (2.9): one page for the account, its spaces and members, both modes' preferences and the
// connections, with a section list on the left as in the mockups. Opened from your name in the
// sidebar, Ctrl+K, or openSettings(section) anywhere.

const CONTENT: Record<SettingsSection, () => ReactNode> = {
  profile: () => <ProfileSection />,
  security: () => <SecuritySection />,
  notifications: () => <NotificationsSection />,
  spaces: () => <SpacesSettings />,
  appearance: () => <AppearanceSection />,
  todo: () => <TodoSettings />,
  notes: () => <NotesSection />,
  browser: () => <BrowserSection />,
  ai: () => <AiSettingsTab />,
  import: () => <ImportSection />,
  about: () => <AboutSection />,
};

export function SettingsPage() {
  const { spaceId, section } = useParams();
  const current = sectionMeta(section);
  return (
    <div className="flex min-h-0 flex-1 max-md:flex-col">
      <nav
        aria-label="Settings sections"
        className="shrink-0 overflow-y-auto border-r px-2.5 py-5 md:w-56 max-md:flex max-md:gap-1 max-md:overflow-x-auto max-md:border-r-0 max-md:border-b max-md:py-2"
      >
        {SECTION_META.map((meta, index) => {
          const heading = meta.group !== SECTION_META[index - 1]?.group ? meta.group : null;
          const to = `/s/${spaceId}/settings/${meta.id}`;
          const Icon = meta.icon;
          return (
            <Fragment key={meta.id}>
              {heading && (
                <p className="text-muted-foreground mt-4 mb-1 px-2.5 text-xs font-medium first:mt-0 max-md:hidden">
                  {heading}
                </p>
              )}
              <NavLink
                to={to}
                {...linkHandlers(to)}
                aria-current={meta.id === current.id ? 'page' : undefined}
                className={cn(
                  'flex h-[34px] shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] whitespace-nowrap transition-colors duration-(--duration-fast)',
                  meta.id === current.id ? 'bg-muted font-semibold' : 'hover:bg-muted/60'
                )}
              >
                <Icon
                  className={cn('size-4 shrink-0', meta.id === current.id ? 'text-primary' : 'text-muted-foreground')}
                />
                {meta.label}
              </NavLink>
            </Fragment>
          );
        })}
      </nav>
      <div data-tab-scroll className="min-h-0 flex-1 overflow-y-auto">
        <div
          key={current.id}
          className="animate-in fade-in-0 mx-auto w-full max-w-[760px] px-4 pt-7 pb-16 duration-(--duration-base) sm:px-10"
        >
          <h1 className="text-[26px] leading-tight font-semibold tracking-tight">{current.label}</h1>
          <p className="text-muted-foreground mt-1.5 text-sm">{current.description}</p>
          <div className="mt-6">{CONTENT[current.id]()}</div>
        </div>
      </div>
    </div>
  );
}

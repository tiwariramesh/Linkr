import { Fragment, useEffect, type ReactNode } from 'react';
import { NavLink, useParams } from 'react-router';
import { toast } from 'sonner';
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
import { Button } from '@/components/ui/button';
import { usePane } from '@/components/workspace/pane';
import { openOptionsFor } from '@/lib/navigation';
import { discardDraft, draftCount, saveDraft, useSettingsDraft } from '@/store/settingsDraft';
import { openInTab, openPath } from '@/store/workspace';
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
  const pane = usePane();
  // Ctrl+S saves the changes waiting in the bar below.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void saveDraft();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      // Leaving Settings with changes waiting: say so, with a way to save them.
      const waiting = draftCount();
      if (waiting)
        toast(`${waiting === 1 ? '1 settings change' : `${waiting} settings changes`} not saved`, {
          action: { label: 'Save', onClick: () => void saveDraft() },
        });
    };
  }, []);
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
                // Sections change this tab (its label follows); Ctrl-click still opens a new one.
                onClick={(event) => {
                  const options = openOptionsFor(event);
                  event.preventDefault();
                  if (options.newTab || options.side) openPath(to, options);
                  else openInTab(pane, to);
                }}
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
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div data-tab-scroll className="min-h-0 flex-1 overflow-y-auto">
          <div
            key={current.id}
            className="animate-in fade-in-0 w-full max-w-[1040px] px-4 pt-7 pb-10 duration-(--duration-base) sm:px-8"
          >
            <h1 className="text-[26px] leading-tight font-semibold tracking-tight">{current.label}</h1>
            <p className="text-muted-foreground mt-1.5 text-sm">{current.description}</p>
            <div className="mt-6">{CONTENT[current.id]()}</div>
          </div>
        </div>
        <SaveBar />
      </div>
    </div>
  );
}

// Changes on any Settings page wait here until Save changes applies them all at once.
function SaveBar() {
  const draft = useSettingsDraft();
  const count = draftCount(draft);
  return (
    <div className="bg-background flex shrink-0 items-center gap-2 border-t px-4 py-2.5 sm:px-8">
      <p className="text-muted-foreground flex-1 text-[13px]" aria-live="polite">
        {count === 0
          ? 'All changes saved.'
          : `${count === 1 ? '1 change' : `${count} changes`} not saved yet, from any Settings page.`}
      </p>
      <Button variant="ghost" disabled={!count || draft.saving} onClick={discardDraft}>
        Discard
      </Button>
      <Button disabled={!count || draft.saving} onClick={() => void saveDraft()} title="Save changes (Ctrl+S)">
        {draft.saving ? 'Saving…' : 'Save changes'}
      </Button>
    </div>
  );
}

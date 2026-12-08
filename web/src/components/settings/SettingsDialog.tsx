import { confirmAction } from '@/components/ConfirmHost';
import {
  ArrowDownUp,
  CircleCheckBig,
  Info,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Puzzle,
  Sparkles,
  Sun,
  Upload,
  UserRound,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { navigateTo } from '@/lib/navigation';
import { toast } from 'sonner';
import { AiSettingsTab } from '@/components/ai/AiSettingsTab';
import { NotesImport } from '@/components/settings/NotesImport';
import { SettingsDialogShell, SettingsGroup, SettingsRow, type SectionDef } from '@/components/settings/SettingsLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { api, ApiError } from '@/lib/api';
import { FEATURES, setFeature, setTodoPrefs, usePrefs, useTodoPrefs } from '@/lib/features';
import { setMotion, setTheme, useMotion, useTheme, type Theme } from '@/lib/theme';
import { timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';
import { loadSession, logout, openSpace, useStore } from '@/store/store';
import { closeSettings, useUi, type SettingsSection } from '@/store/ui';

// Runs a request and reports the outcome as a toast; returns whether it worked.
async function attempt(action: () => Promise<unknown>, success: string) {
  try {
    await action();
    toast.success(success);
    return true;
  } catch (error) {
    toast.error(error instanceof ApiError ? error.message : 'Something went wrong');
    return false;
  }
}

function AccountSection() {
  const user = useStore((state) => state.user);
  const [username, setUsername] = useState(user?.username ?? '');
  const [passwords, setPasswords] = useState({ current: '', next: '' });
  const [deletePassword, setDeletePassword] = useState('');

  const saveUsername = async (event: FormEvent) => {
    event.preventDefault();
    if (await attempt(() => api.patch('/me/username', { username: username.trim() }), 'Username updated'))
      await loadSession();
  };
  const savePassword = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await attempt(
      () => api.patch('/me/password', { currentPassword: passwords.current, newPassword: passwords.next }),
      'Password changed. Other devices have been signed out.'
    );
    if (ok) setPasswords({ current: '', next: '' });
  };
  const deleteAccount = async (event: FormEvent) => {
    event.preventDefault();
    if (
      !(await confirmAction({
        title: 'Delete your account?',
        description: 'Your account and every space only you belong to are deleted. This can’t be undone.',
        confirmLabel: 'Delete account',
      }))
    )
      return;
    if (await attempt(() => api.delete('/me', { password: deletePassword }), 'Your account has been deleted')) {
      closeSettings();
      await logout();
    }
  };

  return (
    <>
      <SettingsGroup title="Profile">
        <SettingsRow label="Email" help="Used to sign in and to be invited to spaces.">
          <span className="text-muted-foreground text-sm">{user?.email}</span>
        </SettingsRow>
        <SettingsRow
          label="Username"
          help="Letters, numbers, dots and underscores."
          htmlFor="settings-username"
          stacked
        >
          <form onSubmit={saveUsername} className="flex gap-2">
            <Input
              id="settings-username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              aria-label="Username"
            />
            <Button type="submit" variant="outline" disabled={!username.trim() || username.trim() === user?.username}>
              Save
            </Button>
          </form>
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title="Security">
        <SettingsRow label="Password" help="Changing it signs you out on your other devices." stacked>
          <form onSubmit={savePassword} className="grid gap-2">
            <Input
              type="password"
              autoComplete="current-password"
              placeholder="Current password"
              value={passwords.current}
              onChange={(event) => setPasswords({ ...passwords, current: event.target.value })}
            />
            <Input
              type="password"
              autoComplete="new-password"
              placeholder="New password (at least 8 characters)"
              value={passwords.next}
              onChange={(event) => setPasswords({ ...passwords, next: event.target.value })}
            />
            <Button
              type="submit"
              variant="outline"
              className="justify-self-start"
              disabled={!passwords.current || passwords.next.length < 8}
            >
              Change password
            </Button>
          </form>
        </SettingsRow>
        <SettingsRow label="Sign out" help="On this device.">
          <Button variant="outline" className="max-sm:h-10" onClick={() => void logout()}>
            <LogOut /> Sign out
          </Button>
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title="Danger zone">
        <SettingsRow
          label="Delete account"
          help="Deletes your account and every space only you belong to. This can’t be undone."
          stacked
        >
          <form onSubmit={deleteAccount} className="flex gap-2">
            <Input
              type="password"
              autoComplete="current-password"
              placeholder="Your password"
              aria-label="Your password"
              value={deletePassword}
              onChange={(event) => setDeletePassword(event.target.value)}
            />
            <Button type="submit" variant="destructive" disabled={!deletePassword}>
              Delete
            </Button>
          </form>
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}

function AppearanceSection() {
  const theme = useTheme((state) => state.theme);
  const motion = useMotion((state) => state.motion);
  const deviceReduces = useMotion((state) => state.deviceReduces);
  const features = usePrefs((state) => state.features);
  const options: [Theme, string, ReactNode][] = [
    ['light', 'Light', <Sun key="l" />],
    ['dark', 'Dark', <Moon key="d" />],
    ['system', 'System', <Monitor key="s" />],
  ];
  return (
    <>
      <SettingsGroup title="Theme">
        <SettingsRow label="Colour mode" help="System follows your device. Saved on this device.">
          <div role="radiogroup" aria-label="Theme" className="bg-muted flex gap-0.5 rounded-lg p-0.5">
            {options.map(([value, label, icon]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={theme === value}
                aria-label={label}
                onClick={() => setTheme(value)}
                className={cn(
                  'text-muted-foreground flex h-7 items-center gap-1.5 rounded-md px-2.5 text-sm transition-colors duration-(--duration-fast) max-sm:h-10 max-sm:px-3 [&_svg]:size-4',
                  theme === value && 'bg-background text-foreground shadow-xs'
                )}
              >
                {icon}
                <span className="max-sm:hidden">{label}</span>
              </button>
            ))}
          </div>
        </SettingsRow>
        <SettingsRow
          label="Animations"
          help={
            deviceReduces
              ? 'Your device asks apps to reduce motion, so Linkr turns animations off. Choose Always on to keep them.'
              : 'Short, subtle transitions. Saved on this device.'
          }
        >
          <Select value={motion} onValueChange={(value) => setMotion(value as 'system' | 'full')}>
            <SelectTrigger size="sm" className="w-36" aria-label="Animations">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="system">Follow device</SelectItem>
              <SelectItem value="full">Always on</SelectItem>
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup
        title="Features"
        description="Turn off what you don’t use. Your choices follow you to every device."
      >
        {FEATURES.filter((feature) => !feature.hidden).map((feature) => {
          const id = `feature-${feature.name}`;
          return (
            <SettingsRow key={feature.name} label={feature.label} help={feature.description} htmlFor={id}>
              <Switch
                id={id}
                checked={features[feature.name] ?? feature.default}
                onCheckedChange={async (on) => {
                  if (!(await setFeature(feature.name, on))) toast.error('Couldn’t save that. Try again.');
                }}
              />
            </SettingsRow>
          );
        })}
      </SettingsGroup>
    </>
  );
}

type BrowserToken = { id: string; name: string; createdAt: string; lastUsedAt: string | null };

// Browsers connected through the Linkr extension; each has its own token, which can be revoked here.
function BrowserSection() {
  const [tokens, setTokens] = useState<BrowserToken[] | null>(null);
  const load = useCallback(async () => {
    try {
      setTokens(await api.get<BrowserToken[]>('/extension/tokens'));
    } catch {
      setTokens([]);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const disconnect = async (token: BrowserToken) => {
    if (
      !(await confirmAction({
        title: `Disconnect ${token.name}?`,
        description: 'Its Linkr extension stops saving until you connect it again.',
        confirmLabel: 'Disconnect',
      }))
    )
      return;
    if (await attempt(() => api.delete(`/extension/tokens/${token.id}`), `${token.name} disconnected`)) await load();
  };

  return (
    <>
      <SettingsGroup title="Connect a browser" className="p-4">
        <ol className="text-muted-foreground grid list-decimal gap-1 pl-5 text-sm">
          <li>Install the extension (see “Browser extension” in the README).</li>
          <li>Click its icon, enter this Linkr’s address and choose Connect.</li>
          <li>Approve on the Linkr page that opens.</li>
        </ol>
      </SettingsGroup>
      <SettingsGroup title="Connected browsers">
        {tokens === null ? (
          <SettingsRow label="Loading…" />
        ) : tokens.length === 0 ? (
          <SettingsRow label="No browsers connected yet" />
        ) : (
          tokens.map((token) => (
            <SettingsRow
              key={token.id}
              label={
                <span className="flex items-center gap-2">
                  <Puzzle className="text-muted-foreground size-4 shrink-0" />
                  <span className="truncate">{token.name}</span>
                </span>
              }
              help={`Connected ${timeAgo(token.createdAt)}${token.lastUsedAt ? ` · last used ${timeAgo(token.lastUsedAt)}` : ''}`}
            >
              <Button
                variant="outline"
                size="sm"
                className="text-destructive max-sm:h-10"
                onClick={() => void disconnect(token)}
              >
                Disconnect
              </Button>
            </SettingsRow>
          ))
        )}
      </SettingsGroup>
    </>
  );
}

function ImportSection() {
  const spaceId = useStore((state) => state.spaceId);
  const spaceName = useStore((state) => state.spaces.find((space) => space.id === state.spaceId)?.name);
  const [source, setSource] = useState<'browser' | 'raindrop' | 'pocket'>('browser');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file || !spaceId) return;
    setBusy(true);
    const form = new FormData();
    form.append('file', file);
    form.append('source', source);
    try {
      const result = await api.post<{ imported: number; folderId: string }>(
        `/spaces/${spaceId}/import/${source === 'pocket' ? 'pocket' : 'bookmarks'}`,
        form
      );
      await openSpace(spaceId, true);
      toast.success(`Imported ${result.imported} links`);
      closeSettings();
      navigateTo(`/s/${spaceId}/f/${result.folderId}`);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SettingsGroup
        title="Import bookmarks"
        description={`Everything goes into a new folder in “${spaceName}”, keeping your folder structure and dates.`}
      >
        <form onSubmit={submit} className="divide-y">
          <SettingsRow label="From" help="Where the bookmarks come from." stacked>
            <Select value={source} onValueChange={(value) => setSource(value as typeof source)}>
              <SelectTrigger className="w-full" aria-label="From">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="browser">Chrome, Edge, Firefox or Safari (.html)</SelectItem>
                <SelectItem value="raindrop">Raindrop.io (.html)</SelectItem>
                <SelectItem value="pocket">Pocket export (.zip)</SelectItem>
              </SelectContent>
            </Select>
          </SettingsRow>
          <SettingsRow
            label="File"
            htmlFor="import-file"
            help={
              <>
                In your browser, open the bookmark manager and choose <em>Export bookmarks</em>.
              </>
            }
            stacked
          >
            <div className="flex gap-2 max-sm:flex-col">
              <Input
                id="import-file"
                type="file"
                accept={source === 'pocket' ? '.zip' : '.html,.htm'}
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
              <Button type="submit" className="shrink-0 max-sm:h-10" disabled={!file || busy}>
                <Upload /> {busy ? 'Importing…' : 'Import'}
              </Button>
            </div>
          </SettingsRow>
        </form>
      </SettingsGroup>
      <SettingsGroup
        title="Import notes"
        description="Markdown files or an Obsidian vault. Folders, [[links]], #tags and images come with them."
        className="p-4"
      >
        <NotesImport onDone={closeSettings} />
      </SettingsGroup>
      <SettingsGroup title="Export">
        <SettingsRow
          label="Notes and sessions"
          help="Open a note or a folder’s Linked notes and use Download in its tools menu: Markdown, a web page or Word."
        />
      </SettingsGroup>
    </>
  );
}

const DAY_OPTIONS = [240, 300, 360, 420, 480, 540, 600];
const QUICK_OPTIONS = [2, 5, 10, 15];

function TodoSection() {
  const { dayMinutes, quickMinutes } = useTodoPrefs();
  const hours = (m: number) => `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
  return (
    <>
      <SettingsGroup title="Planning">
        <SettingsRow
          label="Working day"
          help="How much you plan to do in a day. Today and Home measure your load against it."
        >
          <Select
            value={String(dayMinutes)}
            onValueChange={(value) => void setTodoPrefs({ dayMinutes: Number(value) })}
          >
            <SelectTrigger size="sm" className="w-32" aria-label="Working day">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[...new Set([...DAY_OPTIONS, dayMinutes])]
                .sort((a, b) => a - b)
                .map((m) => (
                  <SelectItem key={m} value={String(m)}>
                    {hours(m)}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </SettingsRow>
        <SettingsRow label="Quick tasks" help="Tasks due today with an estimate up to this long are grouped first.">
          <Select
            value={String(quickMinutes)}
            onValueChange={(value) => void setTodoPrefs({ quickMinutes: Number(value) })}
          >
            <SelectTrigger size="sm" className="w-32" aria-label="Quick task length">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[...new Set([...QUICK_OPTIONS, quickMinutes])]
                .sort((a, b) => a - b)
                .map((m) => (
                  <SelectItem key={m} value={String(m)}>
                    Up to {m} min
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title="Writing tasks" className="p-4">
        <p className="text-muted-foreground text-sm leading-relaxed">
          In Add task, write the task the way you'd say it: “Send the slides tomorrow 9am p1 30m #Office”. Dates, times,
          priority (p1 to p4), estimates (30m, 1h30) and #list are picked up as you type. In a note, type /task to add a
          task that stays in the note and in To-do.
        </p>
      </SettingsGroup>
    </>
  );
}

function AboutSection() {
  const info = useStore((state) => state.appInfo);
  return (
    <>
      <SettingsGroup className="p-4">
        <div className="flex items-center gap-3">
          <img src="/logo.svg" alt="" className="size-10" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Linkr</p>
            <p className="text-muted-foreground text-sm">Organise your ideas.</p>
          </div>
          <span className="bg-muted rounded-full px-2.5 py-1 text-xs font-medium tabular-nums">
            Version {info?.version ?? '–'}
          </span>
        </div>
        {info?.updateAvailable && (
          <p className="mt-3 text-sm text-amber-600">Version {info.latestVersion} is available on GitHub.</p>
        )}
        <p className="text-muted-foreground mt-4 text-sm leading-relaxed">
          Linkr is a self-hosted hub for the links, files and notes behind your work. Keep them in Personal or Shared
          spaces, sort them into folders and sessions, read and highlight pages and PDFs, and write notes beside them.
          Everything syncs live across your devices and the people you share with.
        </p>
      </SettingsGroup>
      <SettingsGroup title="How to use it" className="p-4">
        <ul className="text-muted-foreground grid list-disc gap-1.5 pl-5 text-sm">
          <li>Paste or drop a link or file anywhere to save it, or use the browser extension.</li>
          <li>Press Ctrl+K to search, jump anywhere or run a command.</li>
          <li>Switch a page between Viewing and Editing from the chip in the top bar.</li>
          <li>Write Linked notes for a folder, and share a space or a read-only folder link.</li>
        </ul>
      </SettingsGroup>
      <SettingsGroup title="Made by" className="p-4">
        <p className="text-muted-foreground text-sm">
          Designed and built by <span className="text-foreground font-medium">Ramesh Tiwari</span>. Free and open source
          under the MIT licence.{' '}
          <a
            className="text-foreground underline underline-offset-4"
            href="https://github.com/tiwariramesh/Linkr"
            target="_blank"
            rel="noopener noreferrer"
          >
            Source code and releases
          </a>
          {' · '}
          <a className="text-foreground underline underline-offset-4" href="/terms" target="_blank">
            Terms
          </a>
          {' · '}
          <a className="text-foreground underline underline-offset-4" href="/privacy" target="_blank">
            Privacy
          </a>
        </p>
      </SettingsGroup>
    </>
  );
}

// Most-used first: connecting the browser and bringing things in. Account, look and AI sit under
// Preferences; About last.
const SECTIONS: SectionDef<SettingsSection>[] = [
  {
    id: 'browser',
    label: 'Browser extension',
    description: 'Save pages, selections and tab groups straight from Chrome or Edge.',
    icon: Puzzle,
    group: 'Get started',
  },
  {
    id: 'import',
    label: 'Import & export',
    description: 'Bring in bookmarks and notes from elsewhere, or take your notes with you.',
    icon: ArrowDownUp,
    group: 'Get started',
  },
  {
    id: 'account',
    label: 'Account',
    description: 'Your profile, password and sign-in.',
    icon: UserRound,
    group: 'Preferences',
  },
  {
    id: 'appearance',
    label: 'Appearance',
    description: 'Theme, and which features Linkr shows.',
    icon: Palette,
    group: 'Preferences',
  },
  {
    id: 'todo',
    label: 'To-do',
    description: 'Your working day and quick tasks. Saved to your account.',
    icon: CircleCheckBig,
    group: 'Preferences',
  },
  {
    id: 'ai',
    label: 'AI',
    description: 'Summaries, questions and writing help, with the AI provider you choose.',
    icon: Sparkles,
    group: 'Preferences',
  },
  { id: 'about', label: 'About', description: 'What Linkr is, its version and licence.', icon: Info, group: 'Linkr' },
];

const CONTENT: Record<SettingsSection, () => ReactNode> = {
  account: () => <AccountSection />,
  appearance: () => <AppearanceSection />,
  todo: () => <TodoSection />,
  ai: () => <AiSettingsTab />,
  browser: () => <BrowserSection />,
  import: () => <ImportSection />,
  about: () => <AboutSection />,
};

// A large dialog rather than a page: it sits over whatever tabs and panes are open, so nothing in
// the workspace moves or gains a tab, and any section opens from anywhere with openSettings(section).
export function SettingsDialog() {
  const open = useUi((state) => state.settingsOpen);
  const section = useUi((state) => state.settingsTab);
  const drilled = useUi((state) => state.settingsDrilled);
  return (
    <SettingsDialogShell
      open={open}
      onOpenChange={(value) => !value && closeSettings()}
      title="Settings"
      sections={SECTIONS}
      active={section}
      drilled={drilled}
      onSelect={(id) => useUi.setState({ settingsTab: id, settingsDrilled: true })}
      onBack={() => useUi.setState({ settingsDrilled: false })}
    >
      {CONTENT[section]()}
    </SettingsDialogShell>
  );
}

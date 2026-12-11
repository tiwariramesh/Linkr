import { confirmAction } from '@/components/ConfirmHost';
import { Check, LogOut, Monitor, Moon, Puzzle, Sun, Upload } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { navigateTo } from '@/lib/navigation';
import { toast } from 'sonner';
import { NotesImport } from '@/components/settings/NotesImport';
import { personLook, Pill } from '@/components/ui/badges';
import { SettingsGroup, SettingsRow } from '@/components/settings/SettingsLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { api, ApiError } from '@/lib/api';
import { COLORS } from '@/lib/colors';
import {
  FEATURES,
  rememberDocChoice,
  setFeature,
  setNotifyPrefs,
  useNotifyPrefs,
  usePrefs,
  type DocChoice,
  type DocFormat,
  type FeatureName,
  type NotifyPrefs,
} from '@/lib/features';
import { setMotion, setTheme, useMotion, useTheme, type Theme } from '@/lib/theme';
import { timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';
import { loadSession, logout, openSpace, useStore } from '@/store/store';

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

// The time zone due times and reminders follow: this device's.
function timeZoneLabel() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const offset = -new Date().getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const h = Math.floor(Math.abs(offset) / 60);
  const m = Math.abs(offset) % 60;
  return `${zone} (GMT${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''})`;
}

const field =
  'border-input bg-background flex h-9 w-full min-w-0 items-center gap-2 rounded-lg border px-3 text-sm shadow-xs';

// Profile: how you appear to people in shared spaces.
export function ProfileSection() {
  const user = useStore((state) => state.user);
  const [name, setName] = useState(user?.name ?? '');
  const [username, setUsername] = useState(user?.username ?? '');
  const [deletePassword, setDeletePassword] = useState('');
  const look = personLook(user?.name || user?.username || '?');
  const changed =
    (name.trim() && name.trim() !== (user?.name ?? '')) || (username.trim() && username.trim() !== user?.username);
  const reset = () => {
    setName(user?.name ?? '');
    setUsername(user?.username ?? '');
  };
  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    let ok = true;
    if (name.trim() && name.trim() !== user?.name) {
      ok = await attempt(() => api.patch('/me/name', { name: name.trim() }), 'Name saved');
    }
    if (ok && username.trim() && username.trim() !== user?.username) {
      ok = await attempt(() => api.patch('/me/username', { username: username.trim() }), 'Username saved');
    }
    await loadSession();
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
      await logout();
    }
  };

  return (
    <>
      <form onSubmit={saveProfile}>
        <SettingsGroup>
          <SettingsRow label="Photo" help="Shown in shared spaces and beside what you change. Made from your name.">
            <span
              aria-hidden
              className={cn(
                'grid size-12 shrink-0 place-items-center rounded-full text-base font-semibold text-white',
                COLORS[look.color].dot
              )}
            >
              {look.initials}
            </span>
          </SettingsRow>
          <SettingsRow label="Name" htmlFor="settings-name">
            <Input
              id="settings-name"
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
              placeholder={user?.username}
            />
          </SettingsRow>
          <SettingsRow label="Username" help="Others can find and invite you by it." htmlFor="settings-username">
            <div className={cn(field, 'focus-within:border-ring focus-within:ring-ring/30 focus-within:ring-3')}>
              <span className="text-muted-foreground">@</span>
              <input
                id="settings-username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                className="min-w-0 flex-1 bg-transparent outline-none"
              />
            </div>
          </SettingsRow>
          <SettingsRow label="Email" help="Used to sign in and to be invited to spaces.">
            <div className={cn(field, 'bg-muted/40')}>
              <span className="min-w-0 flex-1 truncate">{user?.email}</span>
              {user?.emailVerified ? (
                <Pill tone="ok" size="sm" icon={Check}>
                  Verified
                </Pill>
              ) : (
                <Pill tone="muted" size="sm">
                  Not verified
                </Pill>
              )}
            </div>
          </SettingsRow>
          <SettingsRow label="Time zone" help="Due times and reminders follow this device’s time zone.">
            <div className={cn(field, 'bg-muted/40')}>
              <span className="min-w-0 flex-1 truncate">{timeZoneLabel()}</span>
            </div>
          </SettingsRow>
        </SettingsGroup>
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="ghost" disabled={!changed} onClick={reset}>
            Cancel
          </Button>
          <Button type="submit" disabled={!changed}>
            Save changes
          </Button>
        </div>
      </form>

      <section className="mt-10">
        <h2 className="text-destructive text-[15px] font-semibold">Delete account</h2>
        <p className="text-muted-foreground mt-0.5 text-[13px]">
          Deletes your account and every space only you belong to. This can’t be undone.
        </p>
        <form onSubmit={deleteAccount} className="mt-3 flex max-w-md gap-2">
          <Input
            type="password"
            autoComplete="current-password"
            placeholder="Your password"
            aria-label="Your password"
            value={deletePassword}
            onChange={(event) => setDeletePassword(event.target.value)}
          />
          <Button type="submit" variant="outline" className="text-destructive" disabled={!deletePassword}>
            Delete account
          </Button>
        </form>
      </section>
    </>
  );
}

// Sign-in and security: the password, and signing out.
export function SecuritySection() {
  const [passwords, setPasswords] = useState({ current: '', next: '' });
  const savePassword = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await attempt(
      () => api.patch('/me/password', { currentPassword: passwords.current, newPassword: passwords.next }),
      'Password changed. Other devices have been signed out.'
    );
    if (ok) setPasswords({ current: '', next: '' });
  };
  return (
    <SettingsGroup>
      <SettingsRow label="Password" help="Changing it signs you out on your other devices.">
        <form onSubmit={savePassword} className="grid w-full gap-2">
          <Input
            type="password"
            autoComplete="current-password"
            placeholder="Current password"
            aria-label="Current password"
            value={passwords.current}
            onChange={(event) => setPasswords({ ...passwords, current: event.target.value })}
          />
          <Input
            type="password"
            autoComplete="new-password"
            placeholder="New password (at least 8 characters)"
            aria-label="New password"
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
      <SettingsRow label="Sign out" help="On this device. Your notes and tasks stay on the server.">
        <Button variant="outline" onClick={() => void logout()}>
          <LogOut /> Sign out
        </Button>
      </SettingsRow>
    </SettingsGroup>
  );
}

export function AppearanceSection() {
  const theme = useTheme((state) => state.theme);
  const motion = useMotion((state) => state.motion);
  const deviceReduces = useMotion((state) => state.deviceReduces);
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
    </>
  );
}

type BrowserToken = { id: string; name: string; createdAt: string; lastUsedAt: string | null };

// Browsers connected through the Linkr extension; each has its own token, which can be revoked here.
export function BrowserSection() {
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

export function ImportSection() {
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
        <NotesImport onDone={() => {}} />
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

export function AboutSection() {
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

// A feature switch as a settings row (features follow the account to every device).
export function FeatureRow({ name }: { name: FeatureName }) {
  const feature = FEATURES.find((f) => f.name === name)!;
  const on = usePrefs((state) => state.features[name] ?? feature.default);
  const id = `feature-${name}`;
  return (
    <SettingsRow label={feature.label} help={feature.description} htmlFor={id}>
      <Switch
        id={id}
        checked={on}
        onCheckedChange={async (value) => {
          if (!(await setFeature(name, value))) toast.error('Couldn’t save that. Try again.');
        }}
      />
    </SettingsRow>
  );
}

// Notifications: what you're told about, beyond invitations and things sent to you.
export function NotificationsSection() {
  const prefs = useNotifyPrefs();
  const save = async (patch: Partial<NotifyPrefs>) => {
    if (!(await setNotifyPrefs(patch))) toast.error('Couldn’t save that. Try again.');
  };
  const rows: { key: keyof NotifyPrefs; label: string; help: string }[] = [
    {
      key: 'noteChanged',
      label: 'Notes that change under your tasks',
      help: 'When someone else edits a note your open tasks link to. At most once a note every six hours.',
    },
    {
      key: 'reminders',
      label: 'Tasks with a time',
      help: 'From an hour before a task is due, with Start focus and Snooze.',
    },
    {
      key: 'review',
      label: 'Weekly review',
      help: 'On the first two days of the week, until last week’s review is done.',
    },
  ];
  return (
    <>
      <SettingsGroup
        title="Tell me about"
        description="Saved to your account. Invitations and things sent to you always show."
      >
        {rows.map((row) => (
          <SettingsRow key={row.key} label={row.label} help={row.help} htmlFor={`notify-${row.key}`}>
            <Switch
              id={`notify-${row.key}`}
              checked={prefs[row.key]}
              onCheckedChange={(on) => void save({ [row.key]: on })}
            />
          </SettingsRow>
        ))}
      </SettingsGroup>
      <SettingsGroup title="Where">
        <SettingsRow
          label="The bell and the Notifications page"
          help="The bell beside your name shows the latest few. Read ones are kept for 30 days."
        >
          <Button variant="outline" onClick={() => navigateTo(`/s/${useStore.getState().spaceId}/notifications`)}>
            Open Notifications
          </Button>
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}

const DOC_LABEL: Record<DocFormat, string> = { md: 'Markdown files', txt: 'Text files', docx: 'Word documents' };
const CHOICE_LABEL: Record<DocChoice, string> = {
  file: 'Edit the file itself',
  copy: 'Make a new note from it',
  beside: 'Write notes beside it',
};

// Notes: daily notes, the graph, and what writing with a text file does.
export function NotesSection() {
  const docChoice = usePrefs((state) => state.docChoice);
  const remembered = (Object.keys(DOC_LABEL) as DocFormat[]).filter((format) => docChoice[format]);
  return (
    <>
      <SettingsGroup title="Features">
        <FeatureRow name="dailyNotes" />
        <FeatureRow name="graph" />
      </SettingsGroup>
      <SettingsGroup
        title="Writing with text files"
        description="What “Write” does on a Markdown, text or Word file, once you’ve ticked Remember."
      >
        {remembered.length === 0 ? (
          <SettingsRow label="Nothing remembered" help="Linkr asks each time until you tick Remember." />
        ) : (
          remembered.map((format) => (
            <SettingsRow key={format} label={DOC_LABEL[format]} help={CHOICE_LABEL[docChoice[format]!]}>
              <Button variant="outline" size="sm" onClick={() => void rememberDocChoice(format, null)}>
                Ask each time
              </Button>
            </SettingsRow>
          ))
        )}
      </SettingsGroup>
    </>
  );
}

import { Check, ChevronDown, Clock, Moon, Plus, Search, Sun, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import {
  AvatarStack,
  Counter,
  DateBadge,
  EstimateBadge,
  Kbd,
  LinkChip,
  Pill,
  PriorityBadge,
  ProgressBadge,
  StatusBadge,
  TagBadge,
  TrendBadge,
  TypeBadge,
} from '@/components/ui/badges';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { setTheme, useTheme } from '@/lib/theme';

// The design system, live: tokens and components as the app renders them, in either theme.
// The written guide is design/README.md; keep the two in step.

const BRAND = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];
const SEMANTIC = [
  ['background', 'Page'],
  ['card', 'Raised surface'],
  ['popover', 'Floating surface'],
  ['sidebar', 'Sidebar'],
  ['muted', 'Quiet fill'],
  ['accent', 'Hover fill'],
  ['primary', 'Call to action'],
  ['foreground', 'Text'],
  ['muted-foreground', 'Secondary text'],
  ['border', 'Hairlines'],
  ['ring', 'Focus'],
  ['destructive', 'Danger'],
];
const STATUS_COLOURS = [
  ['task', 'Task', 'Task accents'],
  ['note', 'Note', 'Note accents'],
  ['brand-soft', 'Brand tint', 'Today, sessions'],
  ['p1', 'Priority 1', 'Urgent'],
  ['p2', 'Priority 2', 'High'],
  ['p3', 'Priority 3', 'Medium'],
  ['ok', 'Success', 'Done, under capacity'],
  ['warn', 'Warning', 'Near capacity'],
  ['bad', 'Danger', 'Overdue, over capacity'],
];
const TYPE = [
  ['Display', 'text-4xl font-bold tracking-tight', 'Folder and note titles'],
  ['Title', 'text-2xl font-semibold tracking-tight', 'Page headings'],
  ['Heading', 'text-lg font-semibold', 'Dialog titles, sections'],
  ['Body', 'text-sm', 'Everything else'],
  ['Label', 'text-xs font-semibold tracking-wide uppercase text-muted-foreground', 'Group labels'],
  ['Caption', 'text-xs text-muted-foreground', 'Metadata, hints'],
];
const ELEVATION = [
  ['shadow-xs', 'Inputs, outline buttons'],
  ['shadow-sm', 'Cards at rest'],
  ['shadow-md', 'Cards on hover'],
  ['shadow-lg', 'Menus, popovers'],
  ['shadow-xl', 'Dialogs'],
  ['shadow-cta', 'Primary button'],
];

// One kind of badge: what it is for on the left, examples on the right.
function Specimen({ name, use, children }: { name: string; use: string; children: ReactNode }) {
  return (
    <div className="grid items-center gap-3 border-b py-3.5 last:border-b-0 sm:grid-cols-[160px_minmax(0,1fr)]">
      <div>
        <div className="text-sm font-semibold">{name}</div>
        <div className="text-muted-foreground mt-0.5 text-xs leading-snug">{use}</div>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

function Section({ title, note, children, id }: { title: string; note: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="grid scroll-mt-4 gap-4 border-t py-8">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-muted-foreground text-sm">{note}</p>
      </div>
      {children}
    </section>
  );
}

export function StyleguidePage() {
  const resolved = useTheme((state) => state.resolved);
  return (
    <div className="bg-background min-h-svh">
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <header className="flex flex-wrap items-center gap-4 pb-8">
          <img src="/logo.svg" alt="" className="size-12" />
          <div className="min-w-64 flex-1">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Linkr design system</h1>
            <p className="text-muted-foreground">
              Warm, calm surfaces; crisp depth; one brand colour, used with intent.
            </p>
          </div>
          <Button variant="outline" onClick={() => setTheme(resolved === 'dark' ? 'light' : 'dark')}>
            {resolved === 'dark' ? <Sun /> : <Moon />} {resolved === 'dark' ? 'Light' : 'Dark'} theme
          </Button>
        </header>

        <Section
          title="Brand"
          note="The oranges of the Linkr mark. 600 carries white text in light mode, 400 dark text in dark mode."
        >
          <div className="grid grid-cols-6 gap-2 sm:grid-cols-11">
            {BRAND.map((step) => (
              <div key={step} className="grid gap-1">
                <div
                  className="h-12 rounded-lg ring-1 ring-black/5"
                  style={{ background: `var(--color-brand-${step})` }}
                />
                <span className="text-muted-foreground text-xs">{step}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Colour roles" note="Components use roles, never raw colours, so both themes stay right.">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {SEMANTIC.map(([name, use]) => (
              <div key={name} className="grid gap-1.5">
                <div className="h-14 rounded-lg border" style={{ background: `var(--${name})` }} />
                <span className="text-sm font-medium">{name}</span>
                <span className="text-muted-foreground -mt-1 text-xs">{use}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section
          title="Type"
          note="Geist throughout, Geist Mono for numbers and code. Tight tracking on large sizes; one weight step per level."
        >
          <div className="grid gap-3">
            {TYPE.map(([name, classes, use]) => (
              <div key={name} className="grid items-baseline gap-1 sm:grid-cols-[8rem_1fr_14rem]">
                <span className="text-muted-foreground text-xs">{name}</span>
                <span className={classes}>Organise your ideas</span>
                <span className="text-muted-foreground text-xs">{use}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section
          title="Elevation"
          note="Higher things cast longer shadows. In dark mode, higher surfaces are also lighter."
        >
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6">
            {ELEVATION.map(([name, use]) => (
              <div key={name} className={`bg-card grid h-24 content-end gap-0.5 rounded-xl p-3 ${name}`}>
                <span className="text-sm font-medium">{name}</span>
                <span className="text-muted-foreground text-xs">{use}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Buttons" note="One primary action per view. Ghost for toolbars, outline for secondary actions.">
          <div className="flex flex-wrap items-center gap-2">
            <Button>
              <Plus /> New note
            </Button>
            <Button variant="outline">Outline</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">
              <Trash2 /> Delete
            </Button>
            <Button variant="link">Link</Button>
            <Button disabled>Disabled</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="xs">Extra small</Button>
            <Button size="sm">Small</Button>
            <Button>Default</Button>
            <Button size="lg">Large</Button>
            <Button size="icon" variant="ghost" aria-label="Search">
              <Search />
            </Button>
          </div>
        </Section>

        <Section
          title="Status colours"
          note="Tasks take a blue tint and notes violet, so mixed lists read at a glance. Orange stays for actions and where you are."
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {STATUS_COLOURS.map(([name, label, use]) => (
              <div key={name} className="overflow-hidden rounded-lg border">
                <div className="h-10" style={{ background: `var(--${name})` }} />
                <div className="px-2.5 py-2">
                  <span className="block text-sm font-medium">{label}</span>
                  <span className="text-muted-foreground text-xs">{use}</span>
                </div>
              </div>
            ))}
          </div>
        </Section>

        <Section
          id="badges"
          title="Badges"
          note="Badges describe state; chips open something. Every pill shares one height and a line height of 1, so mixed kinds keep one baseline."
        >
          <div className="bg-card rounded-xl border px-4">
            <Specimen name="Tone" use="The plain badge, in each tone.">
              <Pill tone="ok" icon={Check}>
                On track
              </Pill>
              <Pill tone="warn">Near capacity</Pill>
              <Pill tone="bad">2 overdue</Pill>
              <Pill tone="task">Task</Pill>
              <Pill tone="note">Note</Pill>
              <Pill tone="brand">Session</Pill>
              <Pill tone="muted">Draft</Pill>
              <Pill>Outline</Pill>
            </Specimen>
            <Specimen name="Status" use="Where a task or session stands. The dot carries the colour.">
              <StatusBadge status="todo" />
              <StatusBadge status="doing" />
              <StatusBadge status="wait" />
              <StatusBadge status="blocked" />
              <StatusBadge status="done" />
            </Specimen>
            <Specimen name="Priority" use="Set with p1 to p4. Also the colour of the checkbox ring.">
              <PriorityBadge priority={1} />
              <PriorityBadge priority={2} />
              <PriorityBadge priority={3} />
              <PriorityBadge priority={4} />
            </Specimen>
            <Specimen name="Due date" use="Red when overdue, orange for today, blue for the next days.">
              <DateBadge tone="late">Yesterday</DateBadge>
              <DateBadge tone="today">Today, 9:30</DateBadge>
              <DateBadge tone="soon">Thursday</DateBadge>
              <DateBadge>14 Jan</DateBadge>
            </Specimen>
            <Specimen name="Progress" use="Checklists and a session's tasks.">
              <ProgressBadge done={1} total={3} />
              <ProgressBadge done={3} total={5} />
              <ProgressBadge done={5} total={5} />
            </Specimen>
            <Specimen name="Load" use="Planned time against the working day.">
              <Pill tone="ok" icon={Clock}>
                3h 10m of 6h
              </Pill>
              <Pill tone="warn" icon={Clock}>
                5h 40m of 6h
              </Pill>
              <Pill tone="bad" icon={Clock}>
                7h 10m of 6h
              </Pill>
            </Specimen>
            <Specimen name="Trend" use="Change against the previous period, on stat cards.">
              <TrendBadge direction="up">+9%</TrendBadge>
              <TrendBadge direction="down">-4 pts</TrendBadge>
              <TrendBadge direction="flat">0%</TrendBadge>
            </Specimen>
            <Specimen name="Counter" use="Unread notifications and counts on tabs.">
              <Counter value={3} />
              <Counter value={12} />
              <Counter value={140} />
              <Counter value={4} muted />
            </Specimen>
            <Specimen name="Estimate" use="Time a task should take.">
              <EstimateBadge>15 min</EstimateBadge>
              <EstimateBadge>1h 30m</EstimateBadge>
            </Specimen>
            <Specimen name="Tag" use="A list, tag or label with its colour. Removable where editable.">
              <TagBadge color="blue" onRemove={() => {}}>
                Office priorities
              </TagBadge>
              <TagBadge color="green" onRemove={() => {}}>
                Personal
              </TagBadge>
              <TagBadge color="orange">Kyoto trip</TagBadge>
            </Specimen>
            <Specimen name="Type" use="What a row is, in mixed lists like search and Home.">
              <TypeBadge kind="task" />
              <TypeBadge kind="note" />
              <TypeBadge kind="session" />
              <TypeBadge kind="file" />
            </Specimen>
            <Specimen name="Link chip" use="A note, file, folder or link. Opens it.">
              <LinkChip kind="note">Session plan</LinkChip>
              <LinkChip kind="file">slides.pdf</LinkChip>
              <LinkChip kind="link">developer.mozilla.org</LinkChip>
              <LinkChip kind="folder">Week 3</LinkChip>
              <LinkChip kind="gone">A deleted note</LinkChip>
            </Specimen>
            <Specimen name="People" use="Members of a shared space.">
              <AvatarStack
                people={[
                  { initials: 'AL', color: 'blue', name: 'Alex' },
                  { initials: 'MP', color: 'purple', name: 'Mia' },
                  { initials: 'RT', color: 'orange', name: 'Ramesh' },
                ]}
                more={2}
              />
            </Specimen>
            <Specimen name="Shortcut" use="Keys in menus and hints.">
              <Kbd>Ctrl K</Kbd>
              <Kbd>Enter</Kbd>
              <Kbd>/task</Kbd>
            </Specimen>
            <Specimen name="In a row" use="Different kinds next to each other keep one baseline.">
              <StatusBadge status="doing" />
              <PriorityBadge priority={1} />
              <DateBadge tone="today">Today, 9:30</DateBadge>
              <EstimateBadge>30 min</EstimateBadge>
              <ProgressBadge done={1} total={3} />
              <TagBadge color="purple">Week 3</TagBadge>
              <LinkChip kind="note">Session plan</LinkChip>
            </Specimen>
          </div>
        </Section>

        <Section
          title="Fields and controls"
          note="Fields rest on the page with a hairline; focus shows the brand ring."
        >
          <div className="grid max-w-md gap-3">
            <Input placeholder="Paste a link or type to search" />
            <Textarea placeholder="A short description" />
            <label className="flex items-center gap-2 text-sm">
              <Checkbox defaultChecked /> Include session notes
            </label>
            <div className="flex flex-wrap gap-2">
              <Badge>Term 1</Badge>
              <Badge variant="secondary">Article</Badge>
              <Badge variant="outline">Can view</Badge>
              <Badge variant="destructive">Failed</Badge>
            </div>
            <Tabs defaultValue="notes">
              <TabsList>
                <TabsTrigger value="notes">Session notes</TabsTrigger>
                <TabsTrigger value="draft">My draft</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </Section>

        <Section title="Overlays" note="Menus float (shadow-lg); dialogs sit highest (shadow-xl) over a dimmed page.">
          <div className="flex flex-wrap gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  Menu <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-52">
                <DropdownMenuItem>Open</DropdownMenuItem>
                <DropdownMenuItem>Send to someone…</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive">Move to trash</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline">Dialog</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Share a public link</DialogTitle>
                  <DialogDescription>Anyone with the link can view this folder. No account needed.</DialogDescription>
                </DialogHeader>
                <Input readOnly value="https://linkr.example/p/abc123" />
                <DialogFooter>
                  <Button variant="outline">Turn off</Button>
                  <Button>Copy link</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </Section>
      </main>
    </div>
  );
}

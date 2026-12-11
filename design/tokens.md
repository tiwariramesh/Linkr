# Tokens

All tokens live in `web/src/theme.css`. Tailwind exposes the colour roles as `bg-*`, `text-*`,
`border-*` and `ring-*` utilities. `.dark` on `<html>` switches the theme; the user picks light, dark
or system in Settings.

## Brand

These are taken from the four ribbons of the Linkr mark.

| Token          | Hex       | Use                                                  |
| -------------- | --------- | ---------------------------------------------------- |
| `brand-50`     | `#fff7ed` | Tinted backgrounds                                   |
| `brand-100`    | `#ffedd5` |                                                      |
| `brand-200`    | `#fed7aa` | Text selection (light)                               |
| `brand-300`    | `#fdba74` |                                                      |
| `brand-400`    | `#fd8901` | Logo amber. **Primary in dark mode**, with dark text |
| `brand-500`    | `#fc4b01` | Logo orange. Focus ring (light)                      |
| `brand-600`    | `#cc440c` | **Primary in light mode**, with white text (4.8:1)   |
| `brand-700`    | `#b3340a` |                                                      |
| `brand-800`    | `#8f2c0e` |                                                      |
| `brand-900`    | `#74270f` |                                                      |
| `brand-950`    | `#431407` |                                                      |
| `brand-yellow` | `#fcbf01` | Logo ribbon 1: illustrations and charts only         |
| `brand-red`    | `#cb1205` | Logo ribbon 4: illustrations only (never for errors) |

Don't put white text on `brand-400` or `brand-500`: the contrast is 2.4:1 and 3.4:1.

## Colour roles

| Role                 | Light     | Dark      | Use                                        |
| -------------------- | --------- | --------- | ------------------------------------------ |
| `background`         | `#ffffff` | `#09090b` | The page                                   |
| `foreground`         | `#18181b` | `#fafafa` | Body text                                  |
| `card`               | `#ffffff` | `#111113` | Raised surfaces: item cards, panels        |
| `popover`            | `#ffffff` | `#18181b` | Floating surfaces: menus, dialogs          |
| `sidebar`            | `#fafafa` | `#0c0c0e` | The sidebar                                |
| `muted`              | `#f4f4f5` | `#1c1c1f` | Quiet fills: placeholders, tab lists       |
| `muted-foreground`   | `#71717a` | `#a1a1aa` | Secondary text: metadata, hints (≥ 5.5:1)  |
| `accent`             | `#efeff1` | `#232327` | Hover and selected rows in menus and lists |
| `secondary`          | `#f4f4f5` | `#1c1c1f` | Secondary buttons                          |
| `primary`            | brand-600 | brand-400 | The one main action; selected states       |
| `primary-foreground` | `#ffffff` | `#1c0f05` | Text on primary                            |
| `border`             | `#e4e4e7` | white 9%  | Hairlines between and around things        |
| `input`              | `#d9d9de` | white 13% | Field borders                              |
| `ring`               | brand-500 | brand-400 | Focus rings, drawn at 50% opacity          |
| `destructive`        | red       | red       | Deleting and errors only                   |

Neutrals are zinc (cool, nearly grey) since 2.3: they keep the orange as the one colour that stands out, and suit Geist. To-do adds three accents of its own: blue for tasks and dates, violet for notes, and red, orange and blue for priorities 1 to 3.

### Status colours (2.5)

Each has a strong colour for text and icons and a soft tint for the fill behind it; text on the tint passes AA. Use them through the badge components (`web/src/components/ui/badges.tsx`), shown live on the style guide under Badges.

| Role                     | Light                   | Dark      | Use                                   |
| ------------------------ | ----------------------- | --------- | ------------------------------------- |
| `task` / `task-soft`     | `#2563eb`               | `#60a5fa` | Task accents, dates in the next days  |
| `note` / `note-soft`     | `#7c3aed`               | `#a78bfa` | Note accents, links to notes, repeats |
| `brand-soft`/`brand-ink` | `#fff1e8`               | `#2a1806` | Today, sessions                       |
| `ok` / `ok-soft`         | `#15803d`               | `#4ade80` | Done, under capacity, rising trends   |
| `warn` / `warn-soft`     | `#a16207`               | `#facc15` | Near capacity, waiting                |
| `bad` / `bad-soft`       | `#dc2626`               | `#f87171` | Overdue, over capacity, blocked       |
| `p1` to `p4`             | red, orange, blue, zinc | lighter   | Priority flags and checkbox rings     |

Badges describe state; chips (`LinkChip`) open something. Every pill shares one box (a fixed height, centred content, a line height of 1), and an icon inside one carries its own `size-` class, since the note editor resets icons without one.

## Elevation

Use `shadow-*` utilities. Each one switches with the theme:

- **Light:** hairline plus contact and ambient shadows, tinted with the text colour rather than pure black.
- **Dark:** deeper shadows plus a 1px top-edge highlight, and higher surfaces also get a lighter background.

| Utility      | Use                                         |
| ------------ | ------------------------------------------- |
| `shadow-xs`  | Fields, outline buttons, cards at rest      |
| `shadow-sm`  | Small raised controls                       |
| `shadow-md`  | Cards on hover                              |
| `shadow-lg`  | Menus, popovers, selects, floating toolbars |
| `shadow-xl`  | Dialogs and sheets                          |
| `shadow-cta` | Primary buttons only                        |

Behind dialogs, the page dims with `--overlay` (28% ink in light, 55% black in dark) and blurs slightly.

## Shape

`--radius` is 10px.

| Utility              | Size  | Use                        |
| -------------------- | ----- | -------------------------- |
| `rounded-md`         | 8px   | Menu items, small controls |
| `rounded-lg`         | 10px  | Buttons, fields            |
| `rounded-xl`         | 14px  | Cards, dialogs             |
| `rounded-2xl` and up | 18px+ | Covers and large tiles     |

Avatars and badges are fully round.

## Type

Geist Variable throughout, with body text antialiased. Numbers that line up (estimates, totals, counts on To-do) and code use Geist Mono Variable (`font-mono tabular-nums`).

| Level   | Classes                                                               | Use                     |
| ------- | --------------------------------------------------------------------- | ----------------------- |
| Display | `text-4xl font-bold tracking-tight`                                   | Folder and note titles  |
| Title   | `text-2xl font-semibold tracking-tight`                               | Page headings           |
| Heading | `text-lg font-semibold`                                               | Dialog titles, sections |
| Body    | `text-sm`                                                             | Interface text          |
| Label   | `text-xs font-semibold tracking-wide uppercase text-muted-foreground` | Group labels            |
| Caption | `text-xs text-muted-foreground`                                       | Metadata, hints         |

Inside notes, BlockNote headings are 1.75em, 1.4em and 1.15em, so they sit below the note's own title.

## Motion

| Token                        | Value                            | Use                                 |
| ---------------------------- | -------------------------------- | ----------------------------------- |
| `duration-(--duration-fast)` | 120 ms                           | Buttons, hovers                     |
| `duration-(--duration-base)` | 160 ms                           | Cards, menus                        |
| `duration-(--duration-slow)` | 240 ms                           | Sheets, larger moves                |
| `ease-(--ease-out-soft)`     | `cubic-bezier(0.22, 1, 0.36, 1)` | Everything: fast start, gentle stop |

- Buttons scale to 0.98 while pressed.
- Menus and dialogs fade and zoom from 95%.
- Nothing bounces.

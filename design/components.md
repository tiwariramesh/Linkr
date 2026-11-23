# Components

The components live in `web/src/components/ui/`. They are shadcn/ui (style `radix-nova`) on Radix
primitives, restyled with the [tokens](tokens.md). You can see them all at `/styleguide`.

## Buttons (`button.tsx`)

| Variant       | Looks like                                | Use for                                               |
| ------------- | ----------------------------------------- | ----------------------------------------------------- |
| `default`     | Orange, lit from above (`shadow-cta`)     | The one main action in a view: New note, Create, Save |
| `outline`     | Page colour, hairline border, `shadow-xs` | Secondary actions next to a primary: Cancel, Turn off |
| `secondary`   | Quiet fill                                | Secondary actions on their own                        |
| `ghost`       | Nothing until hovered                     | Toolbars, icon buttons, sidebar actions               |
| `destructive` | Red tint                                  | Delete, Remove, Leave: always after a confirmation    |
| `link`        | Orange text                               | Inline actions inside sentences                       |

Sizes:

| Size      | Height | Use                                    |
| --------- | ------ | -------------------------------------- |
| `xs`      | 24px   |                                        |
| `sm`      | 28px   | Compact toolbars                       |
| `default` | 32px   |                                        |
| `lg`      | 36px   | Prominent single actions               |
| `icon*`   |        | Square icon buttons, in the same steps |

**Do**

- Keep labels as short verbs: "Invite", "Copy link".
- Put the primary button last (on the right) in dialogs.
- Give icon-only buttons an `aria-label` and a tooltip.

**Don't**

- Put two primary buttons side by side.
- Use a primary button as decoration.
- Add custom colours or shadows to buttons.

## Fields (`input.tsx`, `textarea.tsx`, `input-group.tsx`, `select.tsx`)

Fields rest on the page: page-coloured background, `input` border and `shadow-xs`. Focus draws the brand ring.

**Do**

- Give every field a visible label, or an `aria-label` if the context makes it obvious.
- Write placeholders as examples ("e.g. Science department"), not as labels.

**Don't**

- Put errors in placeholders. Show them in a toast or under the field, and set `aria-invalid`.

## Menus (`dropdown-menu.tsx`, `context-menu.tsx`, `select.tsx`, `popover.tsx`)

Menus float on `popover` with `shadow-lg` and a hairline ring.

- **Order:** open or view actions first, then edit actions, then a separator, then destructive
  actions (`variant="destructive"`) at the bottom.
- **Ellipsis:** end an item with "…" when it opens a dialog.
- **Focus:** a menu item that opens a dialog must not hand focus back to the menu. Pass
  `keepDialogFocus` to `onCloseAutoFocus`.

## Dialogs (`dialog.tsx`, `alert-dialog.tsx`, `sheet.tsx`)

Dialogs sit highest (`shadow-xl`), over a dimmed, slightly blurred page.

- **Title:** says what happens, e.g. "Share a public link".
- **Description:** one sentence on the consequence.
- **Buttons:** sit at the bottom right, with the primary on the right.
- **Alert dialogs:** use one only for destructive or irreversible steps. Use `confirm()` for small
  ones, the way the app already does.
- **Phones:** use a `sheet` from the bottom or the side instead of a large dialog.

## Cards

Item and subfolder cards use `bg-card`, `rounded-xl` and `border`, with `shadow-xs` at rest and
`shadow-md` on hover. The whole card is clickable, and actions appear on hover or focus.

Don't nest cards inside cards.

## Badges (`badge.tsx`)

- **Variants:** `default` (orange) is for status that matters, such as the current term; `secondary`
  is for kinds and tags; `outline` is for roles such as "Can view"; `destructive` is for failures.
- **Length:** badges hold one or two words.

## Feedback

- **Toasts (sonner):** confirm actions in a few words ("Sent to sam"). Errors give the server's
  message.
- **Viewer mode:** shown once as a quiet banner; the controls are then simply absent, not disabled.
- **Empty states:** one line saying what goes here, plus the action that fills it.

## Tabs (`components/workspace/`)

Each pane has a row of tabs over it (`TabBar`): the page's icon and title, an × to close (always on the
active tab, on hover for the rest), and a dot while changes are saving.

- **The active tab joins the page.** It takes the page's background and border with no bottom edge;
  the others sit on the muted strip. With two panes, the pane being worked in marks its active tab
  with a short primary line on top.
- **Temporary tabs are italic.** Browsing replaces the temporary tab rather than adding one; writing
  in it, double-clicking it, or following a link from inside it keeps it.
- **Phones** show a count of open pages in the top bar that opens them as a list.

## Panels (`components/panels/`)

Tools beside a page live in one column on the right, chosen from a rail of icons (`PanelArea`). A
panel shows only where it applies (Source and Outline while writing, Notes while reading, Ask AI
when AI is on). The column resizes from its left edge and remembers its width and panel per kind of
page. On phones the same panels open in a bottom sheet from a round button. New panels are one
entry in `PANELS`.

## Note page (`components/editor/NoteSurface.tsx`)

Every note is written on the same page: breadcrumbs, an icon in a small card, the title (text-3xl to
2.5rem, bold, tight tracking), then one line of details in muted 12px separated by middots, ending in
the save state. A rule divides the header from the text. The column is reading width (50rem with the
editor's gutter) unless the person widens it. The text is 16px at 1.7 line height. No status bars;
the AI writer floats over the bottom of the page as a card.

## Switch (`switch.tsx`)

For a setting that takes effect at once (turning AI on). Pair it with a visible label in the same
`<label>`. Use a checkbox instead inside forms that are saved with a button.

## Links, tags and embeds in notes (`components/editor/schema.tsx`)

- **Links** read as text in the primary colour, underlined, with a small icon for what they point at
  (a page, a folder, or ↳ for a single block). They always show the target's current title; a link to
  something deleted is struck through in muted text.
- **Tags** are a soft primary pill, `#name`. Clicking one opens the Tags panel on it.
- **Embedded blocks** sit in a muted card with a primary rule on the left and a small "↳ From note" line
  above, so they read as a quotation of the source rather than text of this note.
- Pages opened at a block (`?b=`) flash that block once in a primary tint.

## AI (`components/ai/`)

AI appears only when the account has turned it on and set it up, and then in the places it helps:
an **Ask AI** button in the notes footer, an "Ask AI" item first in the "/" menu and on the
selection toolbar, an **Ask AI** tab beside an item, and **Find resources** beside the add box.

- **Mark it with Sparkles** in the primary colour, and only AI actions get that icon.
- **Draft first.** Generated text appears in a preview (`AiWriter`) and enters the note only when
  the person chooses Insert, Replace selection or Replace note. Typing again revises the draft.
- **Show it working.** Stream the text as it arrives. Give a Stop button while it runs, and keep
  whatever was written if stopped.
- **Quick actions are chips** (rounded-full, outline) above the request box. A chip that needs
  the person's own words prefills the box rather than running.
- **Answers render as Markdown** with the `Markdown` component (sanitised; links open in a new
  tab). Each answer offers "Add to notes".
- **Suggestion cards** (`ResourceFinder`) are swiped: right or → adds, left or ← skips, Backspace
  undoes. The ADD and SKIP stamps fade in with the drag, and the buttons below do the same for
  people who don't swipe.

## Icons

Use [Lucide](https://lucide.dev), at 16px inside buttons (set automatically) and 20px in larger
headers. Icons support labels; they don't replace them, except in well-known toolbars where a
tooltip is given.

## Writing

- Use sentence case everywhere ("New shared space", not "New Shared Space").
- Use British spelling (organise, colour) and curly quotes (’ “ ”).
- Be direct and friendly: "This link isn’t shared any more", not "Error 404: resource not found".

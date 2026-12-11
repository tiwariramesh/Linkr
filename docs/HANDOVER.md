# Linkr handover — 11 December 2026

This file is for the next Claude session working on Linkr. It joins two plans that were made in two separate sessions.

## Read this first

- **GitHub `main` at `85904f8` (Phase 2.6) is the single source of truth.** Run `git fetch` and compare with `origin/main` before you build anything.
- **There are two working copies of the repo on this PC:**
  - `C:\Users\ramesh\Documents\Repositories\Linkr` is the main one. It holds the user's real data in `data/linkr.db` and its backups. The user's live server on port 8080 uses this data.
  - `C:\Users\ramesh\OneDrive - NIT\Documents\App Development Works\Github\Linkr` is a second clone. Session B used it, and it has no `data/` folder.
  - Both are on `main` at `85904f8` with clean trees.
  - The user's standing rule is that repos live in Documents, not OneDrive, because OneDrive syncing breaks `node_modules`. Work in the Documents copy, or ask the user before deleting the OneDrive clone.
- **The release name is 2.0.0.** All `package.json` files and the extension manifest already say 2.0.0. The "Phase 2.3 … 2.6" names are build phases inside the 2.0 release, not version numbers. 2.0.0 is not tagged or released yet, and the CHANGELOG still says "in progress".
- **The user's standing rules:**
  - Commit and push each finished phase with a detailed message; no need to ask.
  - Use subagents sparingly, to save tokens.
  - In plain-language replies, don't use "·" separators or AI-slop styling.
  - Icons and text must line up on one baseline.

## Why there were two plans

Two sessions worked on 2.0 in parallel:

|             | Session A (Documents copy)                                                                                             | Session B (OneDrive copy)                         |
| ----------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Built       | "2.0 first build" `87c2b2f`, merged as `6062db3` on 8 Dec                                                              | Phases 2.3, 2.4 and 2.5 on branch `2.3`, then 2.6 |
| Data model  | Migration 0016 tasks/task_lists: `duration_min`, links as objects, hex list colours, prefs `dayMinutes`/`quickMinutes` | Its own 0016, plus 0017                           |
| Mockup work | Badges screen, plain cards with no cursor glow, one badge/chip box (artifact version 5)                                | Built screens from the same mockup                |

On 11 Dec the user chose to merge the two (`d30c6f9`):

- Session B's newer To-do code was kept.
- **Migration 0017** upgrades databases from the 2.0 first build:
  - `duration_min` becomes `estimate`
  - link objects become `"item:<id>"` strings
  - hex list colours become colour names
  - `dayMinutes`/`quickMinutes` become `capacity`/`quick`
- Most of Session A's 2.0 UI (TodoPage, TodoNav, `parts.tsx`, AddTaskDialog, Session A's HomePage) was replaced by Session B's components. If you find leftovers, check whether they are still imported before you edit them.

**Stale material:**

- The browser test `c24-todo.mjs` in Session A's scratchpad expects the old fields (`durationMin`, the "I have time" button, hex colours). Don't trust it; write new checks against main.
- Session A's memory (`linkr-project.md`) listed Board, Matrix, Calendar and the other screens as "still to build". That is out of date, because 2.4–2.6 built them.

## What is on main now (2.0.0, unreleased)

**To-do mode** (built in 2.3–2.5)

- A To-do / Notes switch. To-do can be switched off in Settings.
- Tasks and task lists per space, synced live. Deleting a list moves its tasks to the Inbox.
- Views: Today (overdue, quick tasks, planned load), Next 7 days (list, or a board of day columns with drag to reschedule), Inbox, All tasks (a table with filter, sort, bulk actions and pages), and coloured lists with manual drag order.
- Priority matrix: urgent comes from the due date, important from the priority.
- Month calendar of tasks and dated Notes sessions, with an Over badge when a day exceeds the working day.
- Quick add reads the day, time, priority, estimate, list and repeat ("every Monday", "daily", "monthly"), and tints each word in place.
- Task page: badges, a checklist, a repeat rule, links to notes, folders and files, the note it came from, and the notes that show the task.
- In Notes:
  - `/task` adds a real task block.
  - A "Tasks due today" block shows the day's tasks.
  - Today's note starts with that block.
  - Folders have a Tasks tab with progress.
- Settings → To-do: working day, week start, quick-task length, urgent window, and "Notes and tasks".

**Shared areas** (built in 2.6)

- Home is shared by both modes: today's tasks by priority, load against the working day, stat cards, recent notes, upcoming sessions and tasks, a focus chart, and open tasks whose linked note changed.
- Insights (week, month, quarter) and Weekly review. Saved reviews go to Notes → Reviews.
- The sidebar has Search and Home at the top, with To-do and Notes tabs.
- Split screen is switched off with the `SPLIT_PANES` flag; "open beside" now opens a new tab.

**Design system**

- Geist and Geist Mono with zinc neutrals (see `design/tokens.md`).
- `web/src/components/ui/badges.tsx` has status, priority, date, progress, trend, counter, tag, type, link chip, avatars and kbd. `stat-card.tsx` and `charts/ColumnChart.tsx` are also there.
- Status colour tokens appear on the style guide.

**Settings:** Profile (display name, `PATCH /me/name`) and Spaces and members now live inside Settings.

**Carried over from 1.0.0**

- Sign-in look A, `/terms` and `/privacy`.
- Optional Google sign-in (`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`).
- Per-account lockout.

## The one plan from here

Ordered by what the user asked for most recently. Confirm the order with the user before starting.

1. **Design-system polish (the user's latest request, partly done).** Check these in the app, not only in the mockup:
   - No cursor-following background or glow anywhere; cards are plain.
   - Every badge and chip uses one box: `inline-flex`, `items-center`, `line-height: 1`, a fixed height and `vertical-align: middle`, so no label sits high or low. Session A verified this in mockup v5 (Badges screen). Session B's `badges.tsx` may not have been checked against it, so take screenshots of the To-do pages, Home and the task page.
   - Small icons next to text must share the text's centre line.
   - Free sources the user approved (all MIT): next-shadcn-admin-dashboard, shadcn-table, keyline-ui, prequelui, minidev-ui. Check the licences of Origin UI, Kibo UI, Magic UI and satnaing/shadcn-admin before copying from them.
2. **Finish 2.0: done** (11 Dec, Phases 2.7 and 2.8)
   - 2.7: focus timer, task activity log, "I have time" (migration 0018: `tasks.spent`, `task_events`).
   - 2.8: itinerary view on list pages, Notifications page and new bell popover (server `noteChanged` notifications, device reminders), `[ ]` in notes becomes a task (pref `todo.checklistTasks`), Run again copies session tasks.
   - 2.9: Settings as one page per the mockup (migration 0019: `spaces.shows`; `notify` prefs; invite Resend). The settings and space-settings dialogs are gone; `openSettings(section)` navigates to `/s/<space>/settings/<section>`.
   - 2.10: task reminder time and assignee (migration 0020), `assigned` and `mention` notifications, @mentions of people in notes, members cache (`store/members.ts`).
   - 2.11: Today filters and Group by time (`?list=`, `?p=`, `?group=time`), repeats every N days or weeks (`days:3`, `weeks:2`), the `doneTasks` block at the end of today's note.
   - Next (user's pick, 11 Dec): 2.12 Read by Friday from the extension, profile photo, time zone; then security Phase 1.
   - Open question for the user: any more 2.0 polish before the release.
3. **Release 2.0.0:**
   - Back up `data/linkr.db` first.
   - Update the CHANGELOG (drop "in progress") and README screenshots or text. The user edits the README on GitHub, so fetch and merge first.
   - Tag `v2.0.0` and push it.
   - The user creates the GitHub release page; `gh` is not installed.
4. **Security** (`docs/security-upgrades.md`, 14 findings in 3 phases). The user hasn't picked a priority yet; Phase 1 (TRUST_PROXY, account+IP lockout, body and zip limits, SSE cap, hono upgrade) is the natural next step after the release.
5. **Older backlog:**
   - Logo switch-over and SVG redraw
   - Cloudflare Tunnel to `linkr.rameshtiwari.com`
   - Chrome Web Store listing
   - Dashboard work parked on branch `2.1-dash`

## Practical notes

- **Install:** `npm install --ignore-scripts`. better-sqlite3 can't compile without Visual Studio, but its win32 prebuilt binary works. The PC has no admin rights.
- **Live server:** the user runs it with `npm start` on port 8080 from the Documents copy. Leave it running; use other ports for tests (8101 for browser checks, random ports in the API tests).
- **Backups in `data/`:**
  - `backup-2026-12-08-before-2.0.db`
  - `backup-2026-12-11-before-2.6.db`
  - Take a new backup before any migration.
- **Stack:** Node 24 TypeScript (type stripping), Hono 4, better-sqlite3 + Drizzle with hand-written SQL migrations plus `meta/_journal.json`. Better Auth, zod 4, Vite 8, React 19, Tailwind 4, shadcn/ui, Zustand, BlockNote 0.56 (MPL core only, no GPL `xl-*` packages).
- **Code conventions:**
  - Server writes go through `mutate()` in `server/src/events.ts`.
  - Client writes go through `save()` in `web/src/store/store.ts`.
  - Positions use `fractional-indexing`.
- **Mockups (the spec):**
  - To-do: https://claude.ai/artifact/PELDJ8a5m853Mpu2KoFjrQ (version 5 has the Badges screen)
  - Sign-in: https://claude.ai/artifact/Qpv45VRGfFBsbJhenynik3
- **Licence:** MIT, keeping Faved's copyright line. The credit stays minimal: one line in the README Licence section, nothing in About.

<p align="center">
  <img src="linkr_icon.svg" width="96" height="96" alt="Linkr logo">
</p>

<h1 align="center">Linkr</h1>

<p align="center"><b>Organise your ideas.</b><br>
A self-hosted home for links, notes and session material: spaces, nested folders and live sync across every device.</p>

---

## What it does

- **Spaces and folders.** Each account starts with a Personal space; add more for courses, teams or clients. Inside, folders nest as deep as you like, with colours, emoji icons and favourites.
- **Sessions.** Give any folder a date and a term (a class, workshop, meeting or recurring topic). Finished terms go to the **Archive**, intact and one click away.
- **Fast capture.** One box: paste a link (or several) or type a note and press Enter. The card appears at once; its title, image and type (page, video, PDF, image) fill in a moment later.
- **Capture anywhere.** Drop files, photos, videos or PDFs anywhere in the app, or onto a folder in the sidebar, to upload them there. Links and text dragged in from other windows are saved too, and Ctrl+V with no text box focused saves whatever is on the clipboard. On a phone, use the paperclip.
- **Split view.** Click any card to open it beside its notes. Videos play (YouTube, Vimeo or uploaded), PDFs and images open in place, and web pages show live when the site allows it, or as a clean reader copy saved when the link was added. Step through a folder with ← and →; Esc goes back.
- **Notion-style notes.** Notes use a block editor (BlockNote): type "/" for headings, lists, checklists, toggles, tables, quotes, code, images, files and videos; drag blocks by their handle; select text to format it. Every note has its own title, and every folder has session notes beside its items. Paste a YouTube or Vimeo link to embed the player, or paste or drop an image to add it. Notes save as you type and update live on your other devices.
- **Folder pages.** Give any folder or subfolder a cover (a gradient or your own photo) and a description. Start a note in it with **New note**; search, sort and view sit together above its items (press "/" to search).
- **Highlights and comments.** In a page's reader view, select text to highlight it in one of five colours, with a comment if you like. Highlights are listed beside the page, and every highlight in a folder gathers in its notes panel as a recap of the session, ready to copy as Markdown. They're stored with their surrounding words, so they find their place again even if the page's layout changes.
- **Across terms.** "Run again" copies a session (or a whole course) for a new date or term, with its links, files, notes and highlights; each copy links back to its original, so you can trace a session's history. Open any link to see where else it's been used, and saving a link that's already in the space tells you where.
- **Presenter mode.** Step through a folder full screen with the arrow keys, with speaker notes (N) beside it.
- **Search everything.** Press Ctrl+K (⌘K on a Mac) to find any item or folder by its words: titles, notes, saved page text, highlights and session notes, with the matching words shown. The same box jumps anywhere, saves a link or note, and uploads files without touching the mouse.
- **Drag and drop.** Drag cards onto any folder in the sidebar, reorder them by hand, and drag folders to nest or reorder them. Select several with Ctrl/Cmd-click and move them together.
- **Live sync.** Open Linkr on your laptop, phone and tablet: a change on one appears on the others in well under a second.
- **Accounts.** Anyone can register on your server (or only you, with `REGISTRATION=closed`). Spaces are private to their members.
- **Shared spaces.** Make a shared space and invite other accounts by username or email, as editors or viewers. Invitations, people joining, and links or notes someone sends you arrive under the bell, live. Viewers see everything but can't change anything. Your Personal space stays yours alone, and each folder has a **My draft** tab only you can see.
- **Public pages.** Share a folder with a read-only link anyone can open without an account, e.g. for students after a session. Your notes about links stay private; session notes appear only if you choose. Turning the link off stops it working.
- **Browser extension.** Linkr for Chrome and Edge saves the page you're on (with a note, and any text you've selected) to any folder, with today's sessions offered first, and tells you if it's already saved. Right-click to save a link, a page or selected text; Alt+Shift+S saves straight to your last folder. Save a tab group or a whole window as a new dated session, and open any session as a coloured tab group; saving that group again adds only its new tabs.
- **AI, if you want it.** Turn it on in **Settings → AI** with your own Claude, OpenAI or OpenRouter key, or a free local model in Ollama. Then:
  - **Write notes with AI.** Under any note, choose **Ask AI** (or type "/ai", or select text): summarise the page, list key takeaways, draft a session plan, or jot down what you learned in a few words and have it written up properly. You see the draft first, then insert it, replace the note, or ask for changes.
  - **Ask about anything you've saved.** Open a link, video or file and use the **Ask AI** tab beside it. Answers come from the saved page, your notes and highlights, and say when they go beyond them. The conversation is private to you and kept until you clear it; any answer can be added to your notes.
  - **Find resources.** Next to the add box in any folder, **Find resources** suggests tutorials, articles, videos and docs on a topic (searching the web with Claude, OpenAI or OpenRouter). Linkr opens each suggestion to check it works, then shows them as cards: swipe right (or press →) to add, left (←) to skip.
- **Trash.** Deleted items and folders can be restored for 30 days.
- **Import.** Bookmarks from Chrome, Edge, Firefox, Safari or Raindrop.io (HTML export), or a Pocket export (.zip). Browser folders become Linkr folders and original dates are kept.

### Roadmap

1. ~~Spaces, folders, sessions, drag and drop, live sync~~ (done)
2. ~~Capture anywhere: drop files and images, paste anywhere, command palette (Ctrl+K)~~ (done)
3. ~~Split view: preview pages, videos and PDFs beside rich session notes~~ (done)
4. ~~Highlights and annotations on saved articles~~ (done)
5. ~~Across terms: "run again" templates, where a link was used before, presenter mode, full-text search~~ (done)
6. ~~Shared spaces with roles, notifications, and read-only pages to share a session with students; Notion-style notes, folder covers and descriptions; a documented design system~~ (done)
7. ~~Chrome extension: save to the current session, tab groups ↔ sessions~~ (done)
8. ~~AI with your choice of Claude, OpenAI, OpenRouter or Ollama: writing notes, asking about a resource, finding resources on a topic~~ (done)

## Run it

Requires [Node.js](https://nodejs.org) 24 or newer. No database server, Docker or admin rights needed: the database is a single SQLite file.

```sh
git clone https://github.com/tiwariramesh/Linkr.git
cd Linkr
npm install
npm run build
npm start
```

Open http://localhost:8080 and create your account.

To change the port, the public address or registration, copy `.env.example` to `.env` and edit it. All settings are optional and explained in that file.

## Reach it from all your devices

Linkr listens only on this computer by default (`HOST=127.0.0.1`). The simplest way to reach it from anywhere, over HTTPS and without opening router ports, is a free [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) on a domain whose DNS is on Cloudflare:

1. Download `cloudflared-windows-amd64.exe` (or the build for your OS) from the [cloudflared releases](https://github.com/cloudflare/cloudflared/releases). It runs without installing.
2. Sign in and create the tunnel:
   ```sh
   cloudflared tunnel login
   cloudflared tunnel create linkr
   cloudflared tunnel route dns linkr linkr.example.com
   ```
3. Run it, pointing at Linkr:
   ```sh
   cloudflared tunnel run --url http://localhost:8080 linkr
   ```
4. In `.env`, set `BASE_URL=https://linkr.example.com` and restart Linkr.

Cloudflare's free plan accepts uploads of up to 100 MB, which is Linkr's default limit (`MAX_UPLOAD_MB`).

The computer running Linkr must stay on and awake for other devices to reach it.

## Browser extension

The extension lives in `extension/` and is built with the app (`npm run build`), into `extension/dist`. To install it in Chrome or Edge:

1. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
2. Choose **Load unpacked** and pick the `extension/dist` folder. Pin Linkr to the toolbar.
3. Click the Linkr icon, enter your Linkr's address (e.g. `linkr.example.com`, or `localhost:8080` on the same computer) and choose **Connect**. Allow access when Chrome asks, then approve on the Linkr page that opens.

Each browser gets its own key, and your password never leaves Linkr. The key can save and read your spaces but can't change your account. **Settings → Browser** lists connected browsers; **Disconnect** stops one at once. After `git pull`, run `npm run build` and click the reload arrow on the extension's card.

Shortcuts: **Alt+Shift+L** opens Linkr, and **Alt+Shift+S** saves the page to your last folder. Change them at `chrome://extensions/shortcuts`. If your organisation's policy blocks Developer mode, the extension can't be installed this way.

## AI

AI is off until each person turns it on in **Settings → AI**, and everyone uses their own provider account:

| Provider   | What you need                                                                         | Finds resources by   |
| ---------- | ------------------------------------------------------------------------------------- | -------------------- |
| Claude     | An API key from [console.anthropic.com](https://console.anthropic.com/settings/keys)  | Searching the web    |
| OpenAI     | An API key from [platform.openai.com](https://platform.openai.com/api-keys)           | Searching the web    |
| OpenRouter | A key from [openrouter.ai](https://openrouter.ai/keys); hundreds of models, some free | Searching the web    |
| Ollama     | [Ollama](https://ollama.com) running with a model pulled, e.g. `ollama pull llama3.2` | What the model knows |

Choose a model from the provider's list, then **Check it works**. Keys are stored encrypted with the server's secret and never sent back to the browser. Nothing reaches the provider until you use an AI action, and then only what that action needs: the page, note or folder you're working on, and your request. With Ollama, nothing leaves your computer.

Ollama usually runs on the same computer as Linkr (`http://localhost:11434`). Only the server's owner (its first account) can point AI at an address on the server's own network; set `AI_LOCAL_MODELS=everyone` to allow every account, or `off` to allow none. Suggested links are always opened by the server, like saved links, to drop any that don't exist.

## Update

```sh
git pull
npm install
npm run build
```

Then restart Linkr. Database changes are applied automatically on start.

## Back up

Everything lives in the `data` folder: the database (`linkr.db`), uploaded files, cached preview images and the generated sign-in secret. Stop Linkr and copy that folder.

## Develop

```sh
npm run dev
```

This starts the API server on port 8080 (restarting on changes) and the web app on http://localhost:5173.

| Folder               | What's in it                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `web/`               | The app: React 19, TypeScript, Vite 8, Tailwind CSS 4, shadcn/ui, Zustand, dnd-kit                                                          |
| `server/`            | Hono API on Node 24, run straight from TypeScript. SQLite via Drizzle ORM, accounts via Better Auth                                         |
| `server/drizzle/`    | Database migrations, applied automatically on start. After editing `server/src/db/schema.ts`, run `npm run db:generate`                     |
| `server/src/lib/ai/` | AI: the provider client (Claude, OpenAI, OpenRouter, Ollama), prompts, what each feature reads, and checking suggested links                |
| `extension/`         | The Chrome/Edge extension (Manifest V3): React popup on the same design system, background worker for right-click, shortcuts and tab groups |
| `server/test/`       | API tests against a real server and a throwaway database                                                                                    |
| `design/`            | The design system (tokens, components, principles) and brand assets. See it live at `/styleguide` in the running app                        |

Before sending a change: `npm run typecheck`, `npm run lint` and `npm test`.

## Credits

The design system draws on the Notion, Precision Light, Lumen Dark and Linear systems in [better-design](https://github.com/marvkr/better-design) (MIT).

Linkr began as a fork of [Faved](https://github.com/denho/faved) by Denis Dvali, and its bookmark importers follow Faved's approach. Both are released under the [MIT licence](LICENSE).

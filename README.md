<p align="center">
  <img src="linkr_icon.svg" width="96" height="96" alt="Linkr logo">
</p>

<h1 align="center">Linkr</h1>

<p align="center"><b>Organise your ideas.</b><br>
A self-hosted home for the links, files and notes behind your work, synced live across your devices.</p>

---

## What you can do

**Collect**

- Paste a link or type a note in the add box. You can also drop files anywhere, or press Ctrl+V with nothing selected. Titles, pictures and page text fill in by themselves.
- Save from the browser with the Chrome/Edge extension: the page, a selection, or a whole tab group as a new session.
- Import bookmarks (Chrome, Edge, Firefox, Safari, Raindrop, Pocket) or Markdown files and Obsidian vaults.

**Organise**

- **Spaces:** a Personal space that only you see, and Shared spaces where people you invite edit or view.
- **Folders** nest as deep as you like, with an icon, colour, cover and description. Give a folder a date and an optional session detail (term, cohort, week) to make it a session. **Run again** copies it for the next time.
- See a folder's items as cards, a list or a table. Filter them by links, notes or files, search and sort them, and drag them into folders.

**Read and write**

- Every page opens in a tab, behind a browser-style bar with back, forward, up to the folder, reload, and previous/next in the folder.
- Switch any page between **Viewing** and **Editing** from the chip in the bar, as in Google Docs.
- Links show live or as a clean reader copy, with highlights and comments. PDFs open in a built-in reader. YouTube videos get a transcript. Word, Markdown and text files show as pages, and you can edit the file or turn it into a note.
- Your notes on a file or link sit in the panel on the right. So do **Linked notes** (shared notes for the whole folder), details, backlinks, history and more.
- Notes use a block editor: headings, lists, tables, callouts, maths, Mermaid diagrams, columns, embeds, templates and daily notes. `@` or `[[` links to any note, item or block, `#` adds a tag, and the Graph shows how notes connect.

**Find and share**

- Ctrl+K searches everything, including page text, notes and highlights, and runs any command.
- Share a space with people, or publish a folder as a read-only link that needs no account.
- Present a folder full screen, with speaker notes.

**Optional AI**

- Bring your own Claude, OpenAI or OpenRouter key, or use a local Ollama model. You can write notes with it, ask about anything you've saved, or find new resources on a topic. AI stays off until you turn it on in Settings.

## Run it

Requires [Node.js](https://nodejs.org) 24 or newer. No database server, Docker or admin rights needed.

```sh
git clone https://github.com/tiwariramesh/Linkr.git
cd Linkr
npm install
npm run build
npm start
```

Open http://localhost:8080 and create your account. To change the port, address or who can register, copy `.env.example` to `.env`. Every setting there is optional and explained in the file.

### Reach it from your other devices

Linkr listens only on its own computer by default. To reach it from anywhere over HTTPS, without opening router ports, use a free [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/):

```sh
cloudflared tunnel login
cloudflared tunnel create linkr
cloudflared tunnel route dns linkr linkr.example.com
cloudflared tunnel run --url http://localhost:8080 linkr
```

Then set `BASE_URL=https://linkr.example.com` in `.env` and restart Linkr. The computer running it must stay on.

### Sign in with Google (optional)

1. In the [Google Cloud console](https://console.cloud.google.com/apis/credentials), create an OAuth client of type **Web application**.
2. Add the redirect URI `BASE_URL/api/auth/callback/google`.
3. Put its ID and secret in `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and restart.

The **Continue with Google** button appears once both are set.

### Browser extension

`npm run build` also builds the extension into `extension/dist`. To install it:

1. In Chrome or Edge, open `chrome://extensions` and turn on **Developer mode**.
2. Choose **Load unpacked** and pick `extension/dist`.
3. Click the Linkr icon, enter your Linkr address and choose **Connect**.

You can see connected browsers, and disconnect them, under **Settings → Browser extension**.

## Security

- Passwords are salted and hashed, and sessions use secure, HTTP-only cookies.
- Sign-in is rate-limited per address. Five wrong passwords lock that account's sign-in for 15 minutes.
- Requests from other websites are refused. Browser-extension keys are hashed, can be revoked, and can't change the account.
- AI keys are encrypted at rest and never sent back to the browser.
- Use HTTPS (for example the tunnel above) whenever Linkr is reachable beyond your own computer.

Report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## Update and back up

```sh
git pull
npm install
npm run build
```

Restart Linkr afterwards; database changes apply on start. Everything Linkr stores lives in the `data` folder. To back up, stop Linkr and copy that folder.

## Develop

`npm run dev` starts the API on port 8080 and the app on http://localhost:5173. Before sending a change, run `npm run typecheck`, `npm run lint` and `npm test`.

| Folder       | What's in it                                                                 |
| ------------ | ---------------------------------------------------------------------------- |
| `web/`       | The app: React 19, TypeScript, Vite, Tailwind CSS 4, shadcn/ui, BlockNote    |
| `server/`    | Hono API on Node 24, SQLite via Drizzle, accounts via Better Auth, and tests |
| `extension/` | The Chrome/Edge extension (Manifest V3)                                      |
| `design/`    | Design tokens, components and brand assets (live at `/styleguide`)           |

## Licence

Linkr is made by Ramesh Tiwari and released under the [MIT licence](LICENSE). It started from [Faved](https://github.com/denho/faved) (MIT).

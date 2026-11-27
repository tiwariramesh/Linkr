import { unzip } from 'fflate';
import { blocksToText, headlessEditor } from '@/components/editor/schema';
import { api, ApiError } from '@/lib/api';
import { newId } from '@/lib/ids';
import type { Item, Tag } from '@/lib/types';
import { useStore } from '@/store/store';

// Imports Markdown files or an Obsidian vault (a .zip, a folder, or loose .md files) into a space.
// It all happens here in the browser, which has the editor that turns Markdown into notes:
//
// 1. Read the files and work out the folders (the vault's own folder structure).
// 2. Turn each note's Markdown into blocks. Obsidian's own syntax is first rewritten as ordinary
//    links to a made-up address, so the Markdown reader keeps it, then picked out of the blocks:
//    [[Note]], [[Note|alias]] and [[Note#Heading]] become references, ![[image.png]] an image (and
//    ![[Note]] a block shown from that note), #tag one of the space's tags.
// 3. Make the missing tags and folders, upload the attachments notes use, and save the notes in
//    batches (server/src/lib/note-import.ts). IDs are chosen here, so every link can be written
//    before the note it points to exists. Links that lead nowhere stay as plain text.

export type VaultFile = { path: string; size: number; lastModified?: number; bytes: () => Promise<Uint8Array> };

export type ImportReport = {
  notes: number;
  folders: number;
  attachments: number;
  tags: number;
  links: number;
  unresolved: string[];
  skipped: { path: string; reason: string }[];
  rootFolderId: string | null;
};

export type Progress = { stage: string; done: number; total: number };

type Json = Record<string, unknown>;
type Block = { id?: string; type: string; props?: Json; content?: unknown; children?: Block[] };
type Inline = { type: string; text?: string; styles?: Json; href?: string; content?: Inline[]; props?: Json };

type Note = {
  path: string;
  dir: string;
  title: string;
  id: string;
  file: VaultFile;
  aliases: string[];
  frontTags: string[];
  blocks: Block[];
  // Heading text and Obsidian block ids (^abc) to block ids, for [[Note#Heading]] and [[Note#^abc]].
  anchors: Map<string, string>;
};
type Attachment = { path: string; dir: string; file: VaultFile; used: boolean; item?: Item };

const NOTE_EXT = /\.(md|markdown)$/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv)$/i;
const AUDIO_EXT = /\.(mp3|wav|ogg|m4a|flac|aac)$/i;
// Where Obsidian syntax is parked while the Markdown is read (".invalid" never resolves).
const PARK = 'https://linkr-import.invalid/';
const BATCH_NOTES = 100;
const BATCH_BYTES = 8 * 1024 * 1024;
const PARALLEL_UPLOADS = 3;

const lower = (value: string) => value.normalize('NFC').toLowerCase();
const dirOf = (path: string) => path.split('/').slice(0, -1).join('/');
const baseOf = (path: string) => path.split('/').pop() ?? path;
const stripExt = (name: string) => name.replace(NOTE_EXT, '');
const anchorKey = (text: string) =>
  lower(text)
    .replace(/[#*_`[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const yieldToBrowser = () => new Promise((resolve) => setTimeout(resolve, 0));

// "a/./b/../c.png" -> "a/c.png"
function normalisePath(path: string): string {
  const out: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

// ---- Reading the files ----

export async function filesFromZip(zip: File): Promise<VaultFile[]> {
  const bytes = new Uint8Array(await zip.arrayBuffer());
  const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
    unzip(bytes, (error, result) => (error ? reject(error) : resolve(result)))
  );
  return Object.entries(entries)
    .filter(([path]) => !path.endsWith('/'))
    .map(([path, data]) => ({ path, size: data.length, bytes: async () => data }));
}

export function filesFromPicker(files: File[]): VaultFile[] {
  return files.map((file) => ({
    path: file.webkitRelativePath || file.name,
    size: file.size,
    lastModified: file.lastModified,
    bytes: async () => new Uint8Array(await file.arrayBuffer()),
  }));
}

// The vault's name, and paths inside it: a .zip or folder usually holds one folder with
// everything in it. Hidden folders (.obsidian, .trash, .git) and macOS leftovers are left out.
export function describeVault(files: VaultFile[], fallbackName: string) {
  const usable = files
    .map((file) => ({ ...file, path: normalisePath(file.path) }))
    .filter((file) => file.path && !file.path.split('/').some((part) => part.startsWith('.') || part === '__MACOSX'));
  const firsts = new Set(usable.map((file) => (file.path.includes('/') ? file.path.split('/')[0] : '')));
  let name = fallbackName.replace(/\.zip$/i, '').trim() || 'Imported notes';
  let inside = usable;
  if (firsts.size === 1 && !firsts.has('')) {
    name = [...firsts][0];
    inside = usable.map((file) => ({ ...file, path: file.path.slice(name.length + 1) }));
  }
  const notes = inside.filter((file) => NOTE_EXT.test(file.path));
  return { name, files: inside, noteCount: notes.length, otherCount: inside.length - notes.length };
}

// ---- Front matter ----

function listValue(yaml: string, key: string): string[] {
  const inline = new RegExp(`^${key}:[ \\t]*(.+)$`, 'mi').exec(yaml);
  if (inline) {
    const value = inline[1].trim().replace(/^\[|\]$/g, '');
    return value
      .split(',')
      .map((part) => part.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean);
  }
  const block = new RegExp(`^${key}:[ \\t]*\\r?\\n((?:[ \\t]*-[^\\n]*\\r?\\n?)+)`, 'mi').exec(yaml);
  if (!block) return [];
  return block[1]
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s*-\s*/, '')
        .trim()
        .replace(/^["']|["']$/g, '')
    )
    .filter(Boolean);
}

function splitFrontMatter(markdown: string) {
  const match = /^﻿?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(markdown);
  if (!match) return { yaml: null, rest: markdown };
  return { yaml: match[1], rest: markdown.slice(match[0].length) };
}

// ---- Parking Obsidian syntax as links ----

const park = (kind: 'w' | 'e' | 't' | 'p' | 'q', value: string) => `${PARK}${kind}/${encodeURIComponent(value)}`;
const escapeText = (text: string) => text.replace(/([\\[\]*_`<>])/g, '\\$1');

// Code (fenced blocks and `inline`) is set aside first, so nothing in it is touched.
function rewrite(markdown: string): string {
  const kept: string[] = [];
  const keep = (text: string) => `\uE000${kept.push(text) - 1}\uE000`;
  let text = markdown.replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\1?\2[ \t]*$|(?![\s\S]))/gm, keep);
  text = text.replace(/(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g, keep);
  // Obsidian comments are left out of the note, as Obsidian does when reading.
  text = text.replace(/%%[\s\S]*?%%/g, '');

  // ![[embed]] and [[link]], with an optional |alias (written \| inside tables).
  text = text.replace(/(!?)\[\[([^\]\n]+?)\]\]/g, (_all, bang: string, inner: string) => {
    const [target, ...aliasParts] = inner.split(/\\?\|/);
    const alias = aliasParts.join('|').trim();
    if (bang) return `![${escapeText(alias)}](${park('e', target.trim())})`;
    const [name, ...anchor] = target.trim().split('#');
    const label = alias || (anchor.length ? `${name || ''} > ${anchor.join(' > ')}`.replace(/^ > /, '') : name);
    return `[${escapeText(label.trim() || target)}](${park('w', target.trim())})`;
  });
  // Ordinary links and images to files in the vault (not web addresses or #anchors).
  text = text.replace(
    /(!?)\[([^\]\n]*)\]\(\s*(<[^>\n]+>|[^)\s]+)(\s+"[^"\n]*")?\s*\)/g,
    (all, bang: string, label: string, dest: string) => {
      const target = dest.replace(/^<|>$/g, '');
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#') || target.startsWith(PARK)) return all;
      return `${bang}[${label}](${park(bang ? 'q' : 'p', target)})`;
    }
  );
  // #tags: letters, digits, _ - and / (nested tags), not only digits, after a space or line start.
  text = text.replace(/(^|[\s(])#([\p{L}\p{N}_\-/]*[\p{L}_\-/][\p{L}\p{N}_\-/]*)/gmu, (_all, before: string, tag) => {
    const name = String(tag).replace(/\/+$/, '');
    return `${before}[#${escapeText(name)}](${park('t', name)})`;
  });
  return text.replace(/\uE000(\d+)\uE000/g, (_all, index: string) => kept[Number(index)]);
}

function unpark(url: unknown): { kind: string; value: string } | null {
  if (typeof url !== 'string' || !url.startsWith(PARK)) return null;
  const [kind, ...rest] = url.slice(PARK.length).split('/');
  try {
    return { kind, value: decodeURIComponent(rest.join('/')) };
  } catch {
    return null;
  }
}

// ---- Walking blocks ----

// Every inline content list in a block (its text, or each table cell), so they can be rewritten.
function mapInline(block: Block, change: (content: Inline[]) => Inline[]) {
  if (Array.isArray(block.content)) block.content = change(block.content as Inline[]);
  else if (block.content && typeof block.content === 'object' && 'rows' in block.content) {
    for (const row of (block.content as { rows: { cells: unknown[] }[] }).rows) {
      row.cells = row.cells.map((cell) => {
        if (Array.isArray(cell)) return change(cell as Inline[]);
        if (cell && typeof cell === 'object' && Array.isArray((cell as Json).content))
          return { ...(cell as Json), content: change((cell as { content: Inline[] }).content) };
        return cell;
      });
    }
  }
}

function eachBlock(blocks: Block[], visit: (block: Block) => void) {
  for (const block of blocks) {
    visit(block);
    if (block.children?.length) eachBlock(block.children, visit);
  }
}

const plainText = (content: Inline[] | undefined) => (content ?? []).map((part) => part.text ?? '').join('');

// ---- The import ----

type Options = {
  spaceId: string;
  // Where the import goes: an existing folder, or null for the top level.
  parentId: string | null;
  // A new folder named after the vault to hold it all (null to import straight into parentId).
  rootTitle: string | null;
  onProgress?: (progress: Progress) => void;
};

export async function importVault(files: VaultFile[], options: Options): Promise<ImportReport> {
  const { spaceId, onProgress = () => {} } = options;
  const report: ImportReport = {
    notes: 0,
    folders: 0,
    attachments: 0,
    tags: 0,
    links: 0,
    unresolved: [],
    skipped: [],
    rootFolderId: null,
  };
  const maxUpload = (useStore.getState().appInfo?.maxUploadMb ?? 100) * 1024 * 1024;

  // 1. Notes, attachments and the names they can be found by.
  const notes: Note[] = [];
  const attachments: Attachment[] = [];
  for (const file of files) {
    if (NOTE_EXT.test(file.path)) {
      notes.push({
        path: file.path,
        dir: dirOf(file.path),
        title: stripExt(baseOf(file.path)).trim().slice(0, 1000) || 'Untitled note',
        id: newId(),
        file,
        aliases: [],
        frontTags: [],
        blocks: [],
        anchors: new Map(),
      });
    } else attachments.push({ path: file.path, dir: dirOf(file.path), file, used: false });
  }
  const notesByPath = new Map(notes.map((note) => [lower(stripExt(note.path)), note]));
  const notesByName = new Map<string, Note[]>();
  for (const note of notes) {
    const key = lower(stripExt(baseOf(note.path)));
    notesByName.set(key, [...(notesByName.get(key) ?? []), note]);
  }
  const attachmentsByPath = new Map(attachments.map((file) => [lower(file.path), file]));
  const attachmentsByName = new Map<string, Attachment[]>();
  for (const file of attachments) {
    const key = lower(baseOf(file.path));
    attachmentsByName.set(key, [...(attachmentsByName.get(key) ?? []), file]);
  }
  const aliases = new Map<string, Note>();

  // Obsidian finds a link by its shortest unique name: the nearest match wins.
  const nearest = <T extends { dir: string; path: string }>(found: T[] | undefined, fromDir: string) =>
    found?.length
      ? (found.find((entry) => entry.dir === fromDir) ??
        [...found].sort((a, b) => a.path.split('/').length - b.path.split('/').length)[0])
      : undefined;
  // A relative path (a Markdown link) is tried from the note's own folder first.
  const findNote = (name: string, fromDir: string, relative = false): Note | undefined => {
    const clean = lower(stripExt(normalisePath(name)));
    if (!clean) return undefined;
    const here = notesByPath.get(lower(stripExt(normalisePath(`${fromDir}/${name}`))));
    return (
      (relative ? here : undefined) ??
      notesByPath.get(clean) ??
      here ??
      (clean.includes('/')
        ? nearest(
            notes.filter((note) => lower(stripExt(note.path)).endsWith(`/${clean}`)),
            fromDir
          )
        : nearest(notesByName.get(clean), fromDir)) ??
      aliases.get(clean)
    );
  };
  const findAttachment = (name: string, fromDir: string, relative: boolean): Attachment | undefined => {
    const clean = normalisePath(name);
    return (
      (relative ? attachmentsByPath.get(lower(normalisePath(`${fromDir}/${clean}`))) : undefined) ??
      attachmentsByPath.get(lower(clean)) ??
      nearest(attachmentsByName.get(lower(baseOf(clean))), fromDir)
    );
  };

  // 2. Markdown to blocks. Converting is quick but not instant; the page gets a moment to breathe
  // every few notes so a large vault doesn't freeze the tab.
  const editor = headlessEditor();
  const tagNames = new Map<string, string>();
  const wantTag = (name: string) => {
    const key = lower(name);
    if (!tagNames.has(key)) tagNames.set(key, name);
  };
  const decoder = new TextDecoder();
  for (const [index, note] of notes.entries()) {
    if (index % 10 === 0) {
      onProgress({ stage: 'Reading notes', done: index, total: notes.length });
      await yieldToBrowser();
    }
    try {
      const { yaml, rest } = splitFrontMatter(decoder.decode(await note.file.bytes()));
      let markdown = rewrite(rest);
      if (yaml !== null) {
        note.aliases = listValue(yaml, 'aliases');
        note.frontTags = [...listValue(yaml, 'tags'), ...listValue(yaml, 'tag')].map((tag) => tag.replace(/^#/, ''));
        note.frontTags.forEach(wantTag);
        // Kept as it was written, at the top of the note.
        markdown = `\`\`\`yaml\n${yaml.replace(/```/g, '`‵`')}\n\`\`\`\n\n${markdown}`;
      }
      note.blocks = editor.tryParseMarkdownToBlocks(markdown) as unknown as Block[];
      eachBlock(note.blocks, (block) => (block.id ||= newId()));
      for (const alias of note.aliases) if (!aliases.has(lower(alias))) aliases.set(lower(alias), note);
      eachBlock(note.blocks, (block) => {
        let text = '';
        mapInline(block, (content) => {
          for (const part of content) {
            const parked = part.type === 'link' ? unpark(part.href) : null;
            if (parked?.kind === 't') wantTag(parked.value);
          }
          // An Obsidian block id ("… ^abc123" at the end) names the block; the marker itself goes.
          const last = content.at(-1);
          if (last?.type === 'text' && last.text) {
            const marker = /\s\^([A-Za-z0-9-]+)\s*$/.exec(last.text);
            if (marker && block.id) {
              note.anchors.set(`^${marker[1].toLowerCase()}`, block.id);
              last.text = last.text.slice(0, marker.index);
            }
          }
          text = plainText(content);
          return content;
        });
        if (block.type === 'heading' && block.id && text.trim()) {
          const key = anchorKey(text);
          if (!note.anchors.has(key)) note.anchors.set(key, block.id);
        }
      });
    } catch {
      report.skipped.push({ path: note.path, reason: 'Couldn’t be read as Markdown' });
      note.blocks = [];
      note.title = '';
    }
  }
  const readable = notes.filter((note) => note.title);

  // Which attachments the notes use (only those are uploaded).
  const embedTarget = (value: string, note: Note) => {
    const [name] = value.split('#');
    if (!NOTE_EXT.test(name) && /\.[A-Za-z0-9]{1,6}$/.test(name)) return findAttachment(name, note.dir, false);
    return findNote(name, note.dir) ? undefined : findAttachment(name, note.dir, false);
  };
  for (const note of readable) {
    eachBlock(note.blocks, (block) => {
      const parked = unpark(block.props?.url);
      const found =
        parked?.kind === 'e'
          ? embedTarget(parked.value, note)
          : parked?.kind === 'q'
            ? findAttachment(safeDecode(parked.value), note.dir, true)
            : undefined;
      if (found) found.used = true;
      mapInline(block, (content) => {
        for (const part of content) {
          const link = part.type === 'link' ? unpark(part.href) : null;
          const file =
            link?.kind === 'w'
              ? embedTarget(link.value, note)
              : link?.kind === 'p'
                ? findAttachment(safeDecode(link.value.split('#')[0]), note.dir, true)
                : undefined;
          if (file) file.used = true;
        }
        return content;
      });
    });
  }
  for (const file of attachments)
    if (!file.used) report.skipped.push({ path: file.path, reason: 'Not used by any note' });

  // 3a. Tags: the space's own, matched by name, and new ones for the rest.
  const tagIds = new Map(Object.values(useStore.getState().tags).map((tag) => [lower(tag.title), tag.id]));
  const missing = [...tagNames.entries()].filter(([key]) => !tagIds.has(key));
  for (const [index, [key, title]] of missing.entries()) {
    onProgress({ stage: 'Adding tags', done: index, total: missing.length });
    try {
      const tag = await api.post<Tag>('/tags', { id: newId(), spaceId, title: title.slice(0, 80) });
      tagIds.set(key, tag.id);
      report.tags++;
    } catch (error) {
      // Made meanwhile (another device), or a name the server won't take: the text stays as it is.
      if (!(error instanceof ApiError)) throw error;
    }
  }

  // 3b. Folders: the vault's own structure, under a new folder named after it if asked.
  const batches: { folders: Json[] }[] = [];
  const folderIds = new Map<string, string | null>();
  let rootId = options.parentId;
  const newFolders: Json[] = [];
  if (options.rootTitle) {
    rootId = newId();
    newFolders.push({ id: rootId, parentId: options.parentId, title: options.rootTitle.slice(0, 200) });
  }
  report.rootFolderId = rootId;
  folderIds.set('', rootId);
  const folderFor = (dir: string): string | null => {
    if (folderIds.has(dir)) return folderIds.get(dir)!;
    const parentId = folderFor(dirOf(dir));
    const id = newId();
    newFolders.push({ id, parentId, title: baseOf(dir).slice(0, 200) || 'Untitled folder' });
    folderIds.set(dir, id);
    return id;
  };
  for (const note of readable) folderFor(note.dir);
  for (const file of attachments) if (file.used) folderFor(file.dir);
  for (let i = 0; i < newFolders.length; i += 500) batches.push({ folders: newFolders.slice(i, i + 500) });
  for (const batch of batches) await api.post(`/spaces/${spaceId}/import/notes`, batch);
  report.folders = newFolders.length;

  // 3c. Attachments, a few at a time, each into its own folder.
  const uploads = attachments.filter((file) => file.used);
  const uploadCount = uploads.length;
  let uploaded = 0;
  const uploadWorker = async () => {
    for (let next = uploads.shift(); next; next = uploads.shift()) {
      onProgress({ stage: 'Uploading attachments', done: uploaded, total: uploadCount });
      if (next.file.size > maxUpload) {
        report.skipped.push({ path: next.path, reason: `Larger than ${maxUpload / 1024 / 1024} MB` });
        next.used = false;
        uploaded++;
        continue;
      }
      try {
        const bytes = await next.file.bytes();
        const name = baseOf(next.path);
        const params = new URLSearchParams({ spaceId, id: newId(), name });
        const folderId = folderFor(next.dir);
        if (folderId) params.set('folderId', folderId);
        const blob = new File([bytes as BlobPart], name, { type: mimeFor(name) });
        next.item = await api.upload<Item>(`/items/upload?${params}`, blob, () => {});
        report.attachments++;
      } catch (error) {
        report.skipped.push({
          path: next.path,
          reason: error instanceof ApiError ? error.message : 'Couldn’t be uploaded',
        });
        next.used = false;
      }
      uploaded++;
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_UPLOADS }, uploadWorker));

  // 4. Links, embeds and tags, now that every note and file has its ID.
  const unresolved = new Set<string>();
  const noteTarget = (target: Note, anchor: string[]) => {
    const key = anchor.length ? anchorKey(anchor[anchor.length - 1]) : '';
    const block = key ? (target.anchors.get(key) ?? null) : null;
    return block ? `item:${target.id}#${block}` : `item:${target.id}`;
  };
  const fileUrl = (file: Attachment) => (file.item?.file ? `/api/files/${file.item.file.id}` : null);
  const resolveLink = (value: string, note: Note, relative: boolean): string | null => {
    const [name, ...anchor] = (relative ? safeDecode(value) : value).split('#');
    const target = name ? findNote(name, note.dir, relative) : note;
    if (target) return noteTarget(target, anchor);
    const file = findAttachment(name, note.dir, relative);
    if (file?.item) return `item:${file.item.id}`;
    return null;
  };

  const resolveInline = (content: Inline[], note: Note): Inline[] =>
    content.flatMap((part): Inline[] => {
      if (part.type !== 'link') return [part];
      const parked = unpark(part.href);
      if (!parked) return [part];
      const label = plainText(part.content);
      if (parked.kind === 't') {
        const tagId = tagIds.get(lower(parked.value));
        return tagId
          ? [{ type: 'tag', props: { tagId, label: parked.value } }]
          : [{ type: 'text', text: `#${parked.value}`, styles: {} }];
      }
      const target = resolveLink(parked.value, note, parked.kind === 'p');
      if (target) {
        report.links++;
        return [{ type: 'ref', props: { target, label } }];
      }
      unresolved.add(parked.kind === 'w' ? `[[${parked.value}]]` : parked.value);
      // Left as the words it showed, in the styles it had.
      return part.content ?? [{ type: 'text', text: label, styles: {} }];
    });

  const resolveBlock = (block: Block, note: Note): Block => {
    const parked = unpark(block.props?.url);
    if (parked && (parked.kind === 'e' || parked.kind === 'q')) {
      const [name, ...anchor] = parked.kind === 'q' ? [safeDecode(parked.value)] : parked.value.split('#');
      const file = parked.kind === 'q' ? findAttachment(name, note.dir, true) : embedTarget(parked.value, note);
      const url = file ? fileUrl(file) : null;
      if (file && url) {
        const fileName = baseOf(file.path);
        const type = IMAGE_EXT.test(fileName)
          ? 'image'
          : VIDEO_EXT.test(fileName)
            ? 'video'
            : AUDIO_EXT.test(fileName)
              ? 'audio'
              : 'file';
        return { ...block, type, props: { ...block.props, url, name: fileName, caption: block.props?.caption ?? '' } };
      }
      const target = parked.kind === 'e' ? findNote(name, note.dir) : undefined;
      if (target) {
        report.links++;
        return { id: block.id, type: 'blockEmbed', props: { target: noteTarget(target, anchor) }, children: [] };
      }
      unresolved.add(parked.kind === 'e' ? `![[${parked.value}]]` : parked.value);
      return {
        id: block.id,
        type: 'paragraph',
        content: [{ type: 'text', text: parked.kind === 'e' ? `![[${parked.value}]]` : parked.value, styles: {} }],
        children: [],
      };
    }
    mapInline(block, (content) => resolveInline(content, note));
    if (block.children?.length) block.children = block.children.map((child) => resolveBlock(child, note));
    return block;
  };

  // 5. Saving, in batches small enough to send quickly.
  let batch: Json[] = [];
  let batchBytes = 0;
  const send = async () => {
    if (!batch.length) return;
    await api.post(`/spaces/${spaceId}/import/notes`, { notes: batch });
    report.notes += batch.length;
    batch = [];
    batchBytes = 0;
  };
  for (const [index, note] of readable.entries()) {
    if (index % 10 === 0) {
      onProgress({ stage: 'Saving notes', done: index, total: readable.length });
      await yieldToBrowser();
    }
    const blocks = note.blocks.map((block) => resolveBlock(block, note));
    const body = JSON.stringify({ type: 'blocks', blocks });
    if (body.length > 2_000_000) {
      report.skipped.push({ path: note.path, reason: 'Too long for one note' });
      continue;
    }
    const tags = [...new Set(note.frontTags.map((tag) => tagIds.get(lower(tag))).filter(Boolean))] as string[];
    const when = note.file.lastModified ? new Date(note.file.lastModified).toISOString() : undefined;
    batch.push({
      id: note.id,
      folderId: folderFor(note.dir),
      title: note.title,
      body,
      notes: blocksToText(blocks as never).slice(0, 200_000),
      tagIds: tags.slice(0, 200),
      ...(when ? { createdAt: when, updatedAt: when } : {}),
    });
    batchBytes += body.length;
    if (batch.length >= BATCH_NOTES || batchBytes >= BATCH_BYTES) await send();
  }
  await send();
  onProgress({ stage: 'Done', done: readable.length, total: readable.length });
  report.unresolved = [...unresolved];
  return report;
}

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  txt: 'text/plain',
  csv: 'text/csv',
};
const mimeFor = (name: string) => MIME[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

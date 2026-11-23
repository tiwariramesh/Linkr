import { blocksToText, headlessEditor, type Block, type PartialBlock } from '@/components/editor/schema';
import { itemPath } from '@/lib/items';
import { navigateTo } from '@/lib/navigation';
import type { Folder, Item } from '@/lib/types';
import { createFolder, createItem, updateItem, useStore } from '@/store/store';

// Note templates: a few built in, plus your own, which are ordinary notes kept in a folder called
// "Templates" (so they sync and can be edited like any note). {{date}}, {{time}}, {{title}} and
// {{folder}} are filled in when a template is used.

export type Template =
  | { id: string; name: string; description: string; source: 'built-in'; markdown: string }
  | { id: string; name: string; description: string; source: 'mine'; item: Item };

const BUILT_IN: Template[] = [
  {
    id: 'session-plan',
    name: 'Session plan',
    description: 'Goals, an outline with timings, activities and follow-up',
    source: 'built-in',
    markdown: `## Goals\n\n- \n\n## Outline\n\n| Time | What | Resources |\n| --- | --- | --- |\n| 10 min | Introduction | |\n| 20 min | | |\n\n## Activities\n\n- \n\n## After the session\n\n- [ ] Share the links\n- [ ] `,
  },
  {
    id: 'lecture',
    name: 'Lecture notes',
    description: 'Key ideas, details, questions and a summary',
    source: 'built-in',
    markdown: `## Key ideas\n\n- \n\n## Details\n\n\n## Questions\n\n- \n\n## Summary\n\n`,
  },
  {
    id: 'reading',
    name: 'Reading notes',
    description: 'One sentence, key points, quotes and what you think',
    source: 'built-in',
    markdown: `**Source:** {{title}}\n\n## In one sentence\n\n\n## Key points\n\n- \n\n## Quotes\n\n> \n\n## What I think\n\n\n## Follow up\n\n- [ ] `,
  },
  {
    id: 'meeting',
    name: 'Meeting notes',
    description: 'Agenda, notes, decisions and actions',
    source: 'built-in',
    markdown: `**Date:** {{date}}\n\n## Agenda\n\n- \n\n## Notes\n\n\n## Decisions\n\n- \n\n## Actions\n\n- [ ] `,
  },
  {
    id: 'daily',
    name: 'Daily note',
    description: 'A plan for the day and what you learned',
    source: 'built-in',
    markdown: `## Plan\n\n- [ ] \n\n## Notes\n\n\n## Learned today\n\n- `,
  },
];

export const TEMPLATES_FOLDER = 'Templates';

export function templatesFolder(folders: Record<string, Folder>): Folder | undefined {
  return Object.values(folders).find(
    (folder) => !folder.deletedAt && folder.title.trim().toLowerCase() === TEMPLATES_FOLDER.toLowerCase()
  );
}

export function listTemplates(): Template[] {
  const { folders, items } = useStore.getState();
  const folder = templatesFolder(folders);
  const mine: Template[] = folder
    ? Object.values(items)
        .filter((item) => item.folderId === folder.id && item.kind === 'note' && !item.deletedAt)
        .sort((a, b) => a.title.localeCompare(b.title))
        .map((item) => ({
          id: `mine-${item.id}`,
          name: item.title,
          description:
            item.notes
              .split('\n')
              .find((line) => line.trim())
              ?.slice(0, 80) ?? 'Your template',
          source: 'mine' as const,
          item,
        }))
    : [];
  return [...mine, ...BUILT_IN];
}

export type TemplateVars = { title?: string; folder?: string };

function fill(text: string, vars: TemplateVars) {
  const now = new Date();
  return text
    .replaceAll(
      '{{date}}',
      now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    )
    .replaceAll('{{time}}', now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))
    .replaceAll('{{title}}', vars.title ?? '')
    .replaceAll('{{folder}}', vars.folder ?? '');
}

// A template's blocks, with fresh ids and its {{variables}} filled in.
export function templateBlocks(template: Template, vars: TemplateVars): PartialBlock[] {
  if (template.source === 'built-in') {
    return headlessEditor().tryParseMarkdownToBlocks(fill(template.markdown, vars)) as PartialBlock[];
  }
  let blocks: unknown[] = [];
  try {
    const parsed = template.item.body ? JSON.parse(template.item.body) : null;
    blocks = parsed?.type === 'blocks' ? parsed.blocks : [];
  } catch {
    blocks = [];
  }
  if (!blocks.length) {
    return template.item.notes.split('\n').map((line) => ({ type: 'paragraph', content: fill(line, vars) }));
  }
  const copy = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(copy);
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, inner] of Object.entries(value)) {
        // Fresh ids: the same template used twice mustn't share block ids (links point at them).
        if (key === 'id') {
          out.id = crypto.randomUUID();
          continue;
        }
        out[key] = key === 'text' && typeof inner === 'string' ? fill(inner, vars) : copy(inner);
      }
      return out;
    }
    return value;
  };
  return copy(blocks) as PartialBlock[];
}

// Saves blocks as a note's body; the editor fills in anything left out when the note opens.
async function writeBody(item: Item, blocks: PartialBlock[]) {
  const list = blocks.length ? blocks : [{ type: 'paragraph' as const }];
  await updateItem(item.id, {
    body: JSON.stringify({ type: 'blocks', blocks: list }),
    notes: blocksToText(list as Block[]),
  });
}

export async function createNoteFromTemplate(folderId: string | null, template: Template, title?: string) {
  const folders = useStore.getState().folders;
  const noteTitle = title ?? (template.source === 'built-in' ? template.name : template.item.title);
  const item = await createItem({ kind: 'note', title: noteTitle, folderId });
  if (!item) return undefined;
  await writeBody(
    item,
    templateBlocks(template, { title: noteTitle, folder: folderId ? folders[folderId]?.title : 'Inbox' })
  );
  return item;
}

// Copies a note into the Templates folder (made on first use).
export async function saveAsTemplate(item: Item) {
  const state = useStore.getState();
  const folder =
    templatesFolder(state.folders) ?? (await createFolder({ parentId: null, title: TEMPLATES_FOLDER, icon: '🧩' }));
  if (!folder) return undefined;
  const copy = await createItem({ kind: 'note', title: item.title, notes: item.notes, folderId: folder.id });
  if (copy && item.body) await updateItem(copy.id, { body: item.body, notes: item.notes });
  return copy;
}

// ---- Daily notes ----

export const DAILY_FOLDER = 'Daily notes';

const dayKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

// Today's note, in the Daily notes folder: opened if it exists, written from the "Daily note"
// template (yours, if you've made one with that name) if not.
export async function openTodaysNote() {
  const state = useStore.getState();
  if (!state.spaceId) return;
  const key = dayKey();
  const weekday = new Date().toLocaleDateString(undefined, { weekday: 'long' });
  let folder = Object.values(state.folders).find(
    (f) => !f.deletedAt && f.parentId === null && f.title.trim().toLowerCase() === DAILY_FOLDER.toLowerCase()
  );
  folder ??= await createFolder({ parentId: null, title: DAILY_FOLDER, icon: '📅' });
  if (!folder) return;
  const existing = Object.values(useStore.getState().items).find(
    (item) => item.folderId === folder.id && item.kind === 'note' && !item.deletedAt && item.title.startsWith(key)
  );
  if (existing) {
    navigateTo(itemPath(existing));
    return;
  }
  const templates = listTemplates();
  const template =
    templates.find((t) => t.source === 'mine' && t.name.trim().toLowerCase() === 'daily note') ??
    templates.find((t) => t.id === 'daily')!;
  const item = await createNoteFromTemplate(folder.id, template, `${key} ${weekday}`);
  if (item) navigateTo(itemPath(item));
}

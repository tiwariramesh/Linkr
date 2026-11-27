import type { BlockNoteEditor } from '@blocknote/core';

// Markdown for a note, including Linkr's own blocks. BlockNote's exporter goes through HTML and would
// escape LaTeX ("\frac" → "\\frac") and lose callouts, so those blocks are swapped for placeholder
// words first, the rest is exported as usual, and the placeholders are then replaced with:
//   maths: $$…$$ and $…$, diagrams: ```mermaid fences, callouts: > [!note] quotes,
//   columns: their blocks one after another, web pages and audio: links.

type AnyEditor = BlockNoteEditor<any, any, any>;
type Json = { type?: string; props?: Record<string, unknown>; content?: unknown; children?: Json[]; text?: string };

const text = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content
          .map((part) => (typeof part === 'string' ? part : ((part as Json).text ?? text((part as Json).content))))
          .join('')
      : '';

export function blocksToMarkdown(editor: AnyEditor, blocks: readonly unknown[]): string {
  const parts: string[] = [];
  const token = (markdown: string) => `LINKRMD${parts.push(markdown) - 1}X`;
  const line = (markdown: string): Json => ({ type: 'paragraph', content: token(markdown), children: [] });

  const inline = (content: unknown): unknown =>
    Array.isArray(content)
      ? content.map((part: Json) =>
          part?.type === 'math' ? { type: 'text', text: token(`$${text(part.content)}$`), styles: {} } : part
        )
      : content;

  const convert = (list: Json[]): Json[] =>
    list.flatMap((block): Json[] => {
      const children = block.children ?? [];
      switch (block.type) {
        case 'math':
          return [line(`$$\n${text(block.content)}\n$$`)];
        case 'mermaid':
          return [line('```mermaid\n' + text(block.content) + '\n```')];
        case 'columnList':
          return children.flatMap((column) => convert(column.children ?? []));
        case 'column':
          return convert(children);
        case 'callout': {
          const body = blocksToMarkdown(editor, [
            { type: 'paragraph', content: block.content, children: [] },
            ...children,
          ]);
          const quoted = body
            .trim()
            .split('\n')
            .map((row) => (row ? `> ${row}` : '>'));
          return [line([`> [!${String(block.props?.variant ?? 'note')}]`, ...quoted].join('\n'))];
        }
        case 'webEmbed': {
          const url = String(block.props?.url ?? '');
          return url ? [line(`[${String(block.props?.title || url).replace(/[[\]]/g, '')}](${url})`)] : [];
        }
        case 'audio': {
          const url = String(block.props?.url ?? '');
          const name = String(block.props?.caption || block.props?.name || 'Audio').replace(/[[\]]/g, '');
          return url ? [line(`[${name}](${url})`)] : [];
        }
        default:
          return [{ ...block, content: inline(block.content), children: convert(children) }];
      }
    });

  const markdown = editor.blocksToMarkdownLossy(convert(blocks as Json[]) as never);
  // A placeholder on a line of its own (perhaps indented in a list) takes its indent onto every line.
  return markdown
    .replace(/^([ \t]*)LINKRMD(\d+)X[ \t]*$/gm, (_, indent: string, n: string) =>
      parts[Number(n)]
        .split('\n')
        .map((row) => (row ? indent + row : row))
        .join('\n')
    )
    .replace(/LINKRMD(\d+)X/g, (_, n: string) => parts[Number(n)]);
}

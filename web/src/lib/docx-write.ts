import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type ParagraphChild,
} from 'docx';

// A note as a Word document, built from its blocks: headings, paragraphs with their styles, line
// breaks and links, lists (nested, numbered, checklists), quotes, code, tables (merged cells too) and
// images. References to other notes are links into the app; #tags are plain text. Nothing here
// imports the app, so tests can run it under Node (lib/note-docx.ts is the app's way in).

export type DocxOptions = {
  // The address a note reference ("item:<id>") opens, or null.
  targetPath: (target: string) => string | null;
  // The app's address, for links into it.
  origin: string;
  // A title paragraph first (exports); a file saved back starts with its own text.
  title?: string;
};

type Json = Record<string, unknown>;
type Inline = { type: string; text?: string; styles?: Json; href?: string; content?: Inline[]; props?: Json };
type Loose = { id?: string; type: string; props?: Json; content?: unknown; children?: Loose[] };
type Out = Paragraph | Table;

const HEADINGS = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
];
const MONO = 'Consolas';
const CODE_FILL = 'F3F4F6';
let options: DocxOptions = { targetPath: () => null, origin: 'http://localhost' };
const absolute = (url: string) => new URL(url, options.origin).href;

// A line break inside a paragraph (Shift+Enter) is a break in Word, not a new paragraph.
const lines = (text: string, make: (text: string, first: boolean) => TextRun) =>
  text.split('\n').map((line, index) => make(line, index === 0));

function runs(content: unknown): ParagraphChild[] {
  if (typeof content === 'string') return lines(content, (text, first) => new TextRun({ text, break: first ? 0 : 1 }));
  if (!Array.isArray(content)) return [];
  return (content as Inline[]).flatMap((part): ParagraphChild[] => {
    if (part.type === 'text') return styled(part.text ?? '', part.styles ?? {});
    if (part.type === 'link' && part.href) {
      return [
        new ExternalHyperlink({
          link: absolute(part.href),
          children: (part.content ?? []).flatMap((inner) => styled(inner.text ?? '', inner.styles ?? {}, true)),
        }),
      ];
    }
    if (part.type === 'ref') {
      const label = String(part.props?.label ?? '') || 'Linked note';
      const path = options.targetPath(String(part.props?.target ?? ''));
      return [
        path ? new ExternalHyperlink({ link: absolute(path), children: styled(label, {}, true) }) : new TextRun(label),
      ];
    }
    if (part.type === 'tag') return [new TextRun(`#${String(part.props?.label ?? '')}`)];
    return part.text ? [new TextRun(part.text)] : [];
  });
}

function styled(text: string, styles: Json, link = false): TextRun[] {
  return lines(
    text,
    (line, first) =>
      new TextRun({
        text: line,
        break: first ? 0 : 1,
        bold: !!styles.bold,
        italics: !!styles.italic,
        underline: styles.underline || link ? {} : undefined,
        strike: !!styles.strike,
        ...(styles.code ? { font: MONO, shading: { type: ShadingType.CLEAR, fill: CODE_FILL, color: 'auto' } } : {}),
        ...(link ? { color: '0563C1' } : {}),
      })
  );
}

// Images go in as PNG (Word can't read WebP or SVG), no wider than the page.
async function imageRun(url: string): Promise<ImageRun | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    const scale = Math.min(1, 600 / bitmap.width);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!png) return null;
    return new ImageRun({
      type: 'png',
      data: new Uint8Array(await png.arrayBuffer()),
      transformation: { width, height },
    });
  } catch {
    return null;
  }
}

export async function blocksDocx(blocks: unknown[], given: DocxOptions): Promise<Blob> {
  options = given;
  const title = given.title;
  const out: Out[] = title ? [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(title)] })] : [];
  // Each numbered list counts from 1.
  let numberedList = 0;
  let previousType = '';

  const walk = async (list: Loose[], level: number, into: Out[]) => {
    for (const block of list) {
      const props = block.props ?? {};
      if (block.type === 'numberedListItem' && previousType !== 'numberedListItem') numberedList++;
      const indent = level ? { left: 720 * level } : undefined;
      switch (block.type) {
        case 'heading':
          into.push(
            new Paragraph({
              heading: HEADINGS[Math.min(6, Math.max(1, Number(props.level) || 1)) - 1],
              children: runs(block.content),
            })
          );
          break;
        case 'bulletListItem':
        case 'toggleListItem':
          into.push(new Paragraph({ bullet: { level: Math.min(level, 8) }, children: runs(block.content) }));
          break;
        case 'numberedListItem':
          into.push(
            new Paragraph({
              numbering: { reference: 'numbered', level: Math.min(level, 8), instance: numberedList },
              children: runs(block.content),
            })
          );
          break;
        case 'checkListItem':
          into.push(
            new Paragraph({
              indent,
              children: [new TextRun(props.checked ? '☑ ' : '☐ '), ...runs(block.content)],
            })
          );
          break;
        case 'quote':
          into.push(
            new Paragraph({
              indent: { left: 360 + 720 * level },
              border: { left: { style: BorderStyle.SINGLE, size: 18, color: 'D0D7DE', space: 12 } },
              children: runs(block.content),
            })
          );
          break;
        case 'codeBlock': {
          const lines = (Array.isArray(block.content) ? (block.content as Inline[]) : [])
            .map((part) => part.text ?? '')
            .join('')
            .split('\n');
          into.push(
            new Paragraph({
              indent,
              shading: { type: ShadingType.CLEAR, fill: CODE_FILL, color: 'auto' },
              children: lines.map((line, index) => new TextRun({ text: line, font: MONO, break: index ? 1 : 0 })),
            })
          );
          break;
        }
        case 'table': {
          const rows = ((block.content as { rows?: { cells: unknown[] }[] })?.rows ?? []).map(
            (row) =>
              new TableRow({
                children: row.cells.map((cell) => {
                  // Merged cells keep their span (Word adds the cells they cover).
                  const span = (Array.isArray(cell) ? {} : ((cell as { props?: Json } | null)?.props ?? {})) as Json;
                  return new TableCell({
                    columnSpan: Number(span.colspan) > 1 ? Number(span.colspan) : undefined,
                    rowSpan: Number(span.rowspan) > 1 ? Number(span.rowspan) : undefined,
                    children: [
                      new Paragraph({
                        children: runs(
                          Array.isArray(cell) ? cell : ((cell as { content?: unknown } | null)?.content ?? [])
                        ),
                      }),
                    ],
                  });
                }),
              })
          );
          if (rows.length) into.push(new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }));
          break;
        }
        case 'image': {
          const image = props.url ? await imageRun(absolute(String(props.url))) : null;
          into.push(
            new Paragraph({
              indent,
              children: image
                ? [image]
                : [
                    new ExternalHyperlink({
                      link: absolute(String(props.url || '#')),
                      children: styled(String(props.name || 'Image'), {}, true),
                    }),
                  ],
            })
          );
          if (props.caption)
            into.push(new Paragraph({ children: [new TextRun({ text: String(props.caption), italics: true })] }));
          break;
        }
        case 'file':
        case 'video':
        case 'audio':
        case 'embed':
          if (props.url)
            into.push(
              new Paragraph({
                indent,
                children: [
                  new ExternalHyperlink({
                    link: absolute(String(props.url)),
                    children: styled(String(props.name || props.url), {}, true),
                  }),
                ],
              })
            );
          break;
        case 'blockEmbed': {
          const path = options.targetPath(String(props.target ?? ''));
          if (path)
            into.push(
              new Paragraph({
                indent,
                children: [
                  new ExternalHyperlink({ link: absolute(path), children: styled('Embedded from Linkr', {}, true) }),
                ],
              })
            );
          break;
        }
        case 'divider':
          into.push(
            new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'D0D7DE', space: 1 } } })
          );
          break;
        default:
          into.push(new Paragraph({ indent, children: runs(block.content) }));
      }
      previousType = block.type;
      if (block.children?.length) {
        const saved = previousType;
        previousType = '';
        await walk(block.children, level + 1, into);
        previousType = saved;
      }
    }
  };
  await walk(blocks as unknown as Loose[], 0, out);

  const doc = new Document({
    creator: 'Linkr',
    title: title ?? '',
    numbering: {
      config: [
        {
          reference: 'numbered',
          levels: Array.from({ length: 9 }, (_, level) => ({
            level,
            format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][level % 3],
            text: `%${level + 1}.`,
            alignment: AlignmentType.START,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
          })),
        },
      ],
    },
    sections: [{ children: out }],
  });
  return Packer.toBlob(doc);
}

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';
import {
  AlignmentType,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  LevelFormat,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
} from 'docx';
import mammoth from 'mammoth';

// The converters behind "Edit as note" and "Save back", run on small files made here. The note
// editor's HTML reader runs on linkedom's document.

const { window } = parseHTML('<!doctype html><html><body></body></html>');
const fresh = () => parseHTML('<!doctype html><html><head><title></title></head><body></body></html>').document;
Object.defineProperty(window.document, 'implementation', { value: { createHTMLDocument: fresh } });
// Browsers reflect the checked attribute as a property; linkedom doesn't.
Object.defineProperty(window.HTMLInputElement.prototype, 'checked', {
  get(this: Element) {
    return this.hasAttribute('checked');
  },
});
const g = globalThis as Record<string, unknown>;
for (const key of ['window', 'document', 'DOMParser', 'Node', 'HTMLElement', 'Element', 'DocumentFragment', 'Text']) {
  if (key === 'window' || key === 'document' || !(key in g))
    g[key] = key === 'window' ? window : (window as never)[key];
}

const { BlockNoteEditor } = await import('@blocknote/core');
const { docxToHtml, finishBlocks, markdownToHtml, prepareForBlocks, textToHtml } =
  await import('../src/lib/doc-convert.ts');
const { blocksDocx } = await import('../src/lib/docx-write.ts');

type B = { type: string; props: Record<string, unknown>; content: unknown; children: B[] };
const editor = BlockNoteEditor.create();
const toBlocks = (html: string) =>
  finishBlocks(editor.tryParseHTMLToBlocks(prepareForBlocks(html, window.document)) as unknown as B[]);
const textOf = (block: B) =>
  Array.isArray(block.content) ? (block.content as { text?: string }[]).map((part) => part.text ?? '').join('') : '';
const flat = (blocks: B[]): B[] => blocks.flatMap((block) => [block, ...flat(block.children ?? [])]);

async function fixtureDocx() {
  const doc = new Document({
    numbering: {
      config: [
        {
          reference: 'steps',
          levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.START }],
        },
      ],
    },
    sections: [
      {
        children: [
          new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Lab protocol')] }),
          new Paragraph({ children: [new TextRun('First line'), new TextRun({ text: 'Second line', break: 1 })] }),
          new Paragraph({ children: [] }),
          new Paragraph({
            children: [
              new TextRun({ text: 'Bold', bold: true }),
              new TextRun(' and '),
              new TextRun({ text: 'underlined', underline: {} }),
              new TextRun(' and '),
              new TextRun({ text: 'italic', italics: true }),
              new TextRun(', with '),
              new ExternalHyperlink({ link: 'https://example.com/', children: [new TextRun('a link')] }),
            ],
          }),
          new Paragraph({ bullet: { level: 0 }, children: [new TextRun('Petri dishes')] }),
          new Paragraph({ bullet: { level: 1 }, children: [new TextRun('Six of them')] }),
          new Paragraph({ bullet: { level: 0 }, children: [new TextRun('E3 medium')] }),
          new Paragraph({ numbering: { reference: 'steps', level: 0 }, children: [new TextRun('Fill the dishes')] }),
          new Paragraph({ numbering: { reference: 'steps', level: 0 }, children: [new TextRun('Add the embryos')] }),
          new Table({
            rows: [
              new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph('Item')] }),
                  new TableCell({ children: [new Paragraph('Amount')] }),
                ],
              }),
              new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph('E3 medium')] }),
                  new TableCell({ children: [new Paragraph('50 ml')] }),
                ],
              }),
              new TableRow({
                children: [new TableCell({ columnSpan: 2, children: [new Paragraph('Keep at 28 °C')] })],
              }),
            ],
          }),
          new Paragraph('After the table.'),
        ],
      },
    ],
  });
  return Buffer.from(await Packer.toBuffer(doc));
}

type Cell = { content: { text?: string }[]; props: { colspan: number } };
const rowsOf = (table: B) => (table.content as { rows: { cells: Cell[] }[] }).rows;

test('a Word file keeps its headings, paragraphs, line breaks, styles, lists and tables', async () => {
  const blocks = toBlocks(await docxToHtml(mammoth, { buffer: await fixtureDocx() }));

  assert.equal(blocks[0].type, 'heading');
  assert.equal(textOf(blocks[0]), 'Lab protocol');
  // A line break stays inside its paragraph; the next paragraph is its own block.
  const lines = blocks.find((b) => textOf(b).startsWith('First line'))!;
  assert.equal(textOf(lines), 'First line\nSecond line');
  // The empty paragraph (spacing) is kept, empty.
  const index = blocks.indexOf(lines);
  assert.equal(blocks[index + 1].type, 'paragraph');
  assert.equal(textOf(blocks[index + 1]), '');
  assert.ok(textOf(blocks[index + 2]).startsWith('Bold and underlined'));

  const styled = blocks[index + 2].content as {
    type: string;
    text?: string;
    styles?: Record<string, boolean>;
    href?: string;
  }[];
  assert.ok(styled.some((part) => part.text === 'Bold' && part.styles?.bold));
  assert.ok(styled.some((part) => part.text === 'underlined' && part.styles?.underline));
  assert.ok(styled.some((part) => part.text === 'italic' && part.styles?.italic));
  assert.ok(styled.some((part) => part.type === 'link' && part.href === 'https://example.com/'));

  const bullets = blocks.filter((b) => b.type === 'bulletListItem');
  assert.deepEqual(bullets.map(textOf), ['Petri dishes', 'E3 medium']);
  assert.equal(bullets[0].children[0]?.type, 'bulletListItem', 'the nested item is a child');
  assert.equal(textOf(bullets[0].children[0]), 'Six of them');
  assert.deepEqual(blocks.filter((b) => b.type === 'numberedListItem').map(textOf), [
    'Fill the dishes',
    'Add the embryos',
  ]);

  const table = flat(blocks).find((b) => b.type === 'table');
  assert.ok(table, 'the table is a table block');
  const rows = rowsOf(table);
  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows[1].cells.map((cell) => cell.content.map((p) => p.text).join('')),
    ['E3 medium', '50 ml']
  );
  assert.equal(rows[2].cells[0].props.colspan, 2, 'the merged cell keeps its span');
  assert.equal(textOf(blocks.at(-1)!), 'After the table.');
});

test('a note saved back to Word keeps its tables, lists and line breaks', async () => {
  const blocks = toBlocks(await docxToHtml(mammoth, { buffer: await fixtureDocx() }));
  const blob = await blocksDocx(blocks, { targetPath: () => null, origin: 'http://localhost' });
  const again = toBlocks(await docxToHtml(mammoth, { buffer: Buffer.from(await blob.arrayBuffer()) }));
  assert.equal(again[0].type, 'heading', 'no title is added in front');
  assert.equal(textOf(again.find((b) => textOf(b).startsWith('First'))!), 'First line\nSecond line');
  assert.deepEqual(again.filter((b) => b.type === 'bulletListItem').map(textOf), ['Petri dishes', 'E3 medium']);
  assert.equal(textOf(again.find((b) => b.type === 'bulletListItem')!.children[0]), 'Six of them');
  assert.equal(again.filter((b) => b.type === 'numberedListItem').length, 2);
  const table = flat(again).find((b) => b.type === 'table');
  assert.ok(table);
  assert.equal(rowsOf(table).length, 3);
  assert.equal(rowsOf(table)[2].cells[0].props.colspan, 2);
});

test('Markdown keeps GitHub tables, task lists, code and nested lists', () => {
  const html = markdownToHtml(
    [
      '# Plan',
      '',
      'One paragraph',
      'still the same one.',
      '',
      '| Item | Amount |',
      '| ---- | ------ |',
      '| Dish | 6      |',
      '',
      '- [x] Book the lab',
      '- [ ] Order medium',
      '',
      'Then:',
      '',
      '- Outer',
      '  - Inner',
      '',
      '```js',
      'const x = 1;',
      '```',
    ].join('\n')
  );
  const blocks = toBlocks(html);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'paragraph');
  assert.ok(flat(blocks).some((b) => b.type === 'table'));
  const tasks = blocks.filter((b) => b.type === 'checkListItem');
  assert.deepEqual(
    tasks.map((b) => [textOf(b), b.props.checked]),
    [
      ['Book the lab', true],
      ['Order medium', false],
    ]
  );
  const outer = blocks.find((b) => textOf(b) === 'Outer')!;
  assert.equal(outer.type, 'bulletListItem');
  assert.equal(textOf(outer.children[0]), 'Inner');
  const code = blocks.find((b) => b.type === 'codeBlock')!;
  assert.equal(textOf(code), 'const x = 1;');
});

test('plain text keeps its paragraphs and line breaks', () => {
  const blocks = toBlocks(textToHtml('Dear lab,\r\nsee you Friday.\n\n\nThanks <3\n'));
  assert.deepEqual(blocks.map(textOf), ['Dear lab,\nsee you Friday.', 'Thanks <3']);
});

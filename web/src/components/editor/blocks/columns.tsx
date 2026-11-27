import { createReactBlockSpec } from '@blocknote/react';

// Columns, built on BlockNote's own layout blocks (core, MIT) rather than the xl-multi-column
// package. A "columnList" holds two or more "column" blocks; each column holds ordinary blocks.
// Both have no text of their own: their frame is a <div> whose slot gets the children, and CSS lays
// the list out as a grid (index.css, .bn-columns). BlockNote keeps the shape valid as you edit: a
// column whose last block is deleted goes, and a list left with one column dissolves into its
// blocks. Blocks can't be outdented out of a column, and Enter on an empty last line leaves it.
// Saved as plain nested blocks: { type: 'columnList', children: [{ type: 'column', children }] }.
// On phones the columns stack.

export const ColumnList = createReactBlockSpec(
  {
    type: 'columnList',
    propSchema: {},
    content: 'none',
    layoutOnly: true,
    children: { allow: ['column'], min: 2 },
  },
  {
    renderFrame: ({ slotRef }) => <div className="bn-columns" ref={slotRef} />,
  }
);

export const Column = createReactBlockSpec(
  { type: 'column', propSchema: {}, content: 'none', layoutOnly: true, placeable: 'namedOnly' },
  {
    renderFrame: ({ slotRef }) => <div className="bn-column" ref={slotRef} />,
  }
);

// What "/2 columns" and "/3 columns" insert: each column starts with an empty line.
export const columnsBlock = (count: number) => ({
  type: 'columnList' as const,
  children: Array.from({ length: count }, () => ({
    type: 'column' as const,
    children: [{ type: 'paragraph' as const }],
  })),
});

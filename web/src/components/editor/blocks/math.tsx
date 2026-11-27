import { createExtension, plainContentToString } from '@blocknote/core';
import { createReactBlockSpec, createReactInlineContentSpec, SourceBlockWithPreview } from '@blocknote/react';
import { SourceInlineContentWithPreview } from '@blocknote/react';
import { InputRule, inputRules } from '@tiptap/pm/inputrules';
import { Sigma } from 'lucide-react';
import { useEffect, useState } from 'react';

// Maths written in LaTeX and drawn with KaTeX: a block equation ("/equation") and maths inside a line
// (type $x^2$ or "/inline maths"). The LaTeX is the block's own text, edited in BlockNote's source
// popup (click the formula), so it is saved, searched and exported like any other text. KaTeX loads
// only when a note shows maths.

type Katex = typeof import('katex').default;
let katex: Katex | null = null;
let loading: Promise<Katex> | null = null;
const loadKatex = () =>
  (loading ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([module]) => {
    katex = module.default;
    return katex;
  }));

function useKatex() {
  const [ready, setReady] = useState(katex);
  useEffect(() => {
    if (!ready) void loadKatex().then(setReady);
  }, [ready]);
  return ready;
}

// The formula as HTML, or the error KaTeX found (shown gently in the source popup).
function renderMath(lib: Katex, source: string, display: boolean): { html?: string; error?: string } {
  try {
    return { html: lib.renderToString(source, { displayMode: display, throwOnError: true, output: 'htmlAndMathml' }) };
  } catch (error) {
    return { error: error instanceof Error ? error.message.replace(/^KaTeX parse error: /, '') : 'Can’t read this' };
  }
}

function useMathPreview({ source, display }: { source: string; display: boolean }) {
  const lib = useKatex();
  if (!lib) return { preview: <span className="text-muted-foreground text-sm">Loading maths…</span> };
  const { html, error } = renderMath(lib, source, display);
  return {
    preview: html ? (
      <span className={display ? 'bn-math-display' : 'bn-math-inline'} dangerouslySetInnerHTML={{ __html: html }} />
    ) : undefined,
    error,
  };
}

export const MathBlock = createReactBlockSpec(
  { type: 'math', propSchema: {}, content: 'plain' },
  {
    meta: { hasPreview: true, code: true },
    render: function MathBlockView({ block, editor, contentRef }) {
      const source = plainContentToString(block.content);
      const { preview, error } = useMathPreview({ source, display: true });
      return (
        <SourceBlockWithPreview
          block={block}
          editor={editor}
          contentRef={contentRef}
          source={source}
          preview={preview}
          error={error}
          emptySourcePlaceholder="Add an equation"
          errorPreview="This equation has a mistake — click to fix it"
          sourcePlaceholder="LaTeX, e.g. E = mc^2"
        />
      );
    },
    // In copies outside the editor (embeds, exports) the formula is drawn when KaTeX is loaded.
    toExternalHTML: ({ block }) => {
      const source = plainContentToString(block.content);
      const html = katex && renderMath(katex, source, true).html;
      return html ? <div dangerouslySetInnerHTML={{ __html: html }} /> : <pre>{`$$\n${source}\n$$`}</pre>;
    },
  }
);

// $…$ typed in a line becomes inline maths. Like Pandoc, the inside may not start or end with a space,
// so prices ("$5 and $10") stay text.
const dollarRule = createExtension({
  key: 'mathDollars',
  prosemirrorPlugins: [
    inputRules({
      rules: [
        new InputRule(/(^|[^\\$\w])\$([^\s$](?:[^$]*[^\s$])?)\$$/, (state, match, start, end) => {
          const type = state.schema.nodes.math;
          if (!type || state.selection.$from.parent.type.spec.code) return null;
          const from = start + match[1].length;
          return state.tr.replaceWith(from, end, type.create(null, state.schema.text(match[2])));
        }),
      ],
    }),
  ],
});

// Inline "plain" content reads as a string, but take the array form too.
const inlineSource = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part: { text?: string }) => part.text ?? '').join('')
      : '';

export const MathInline = createReactInlineContentSpec(
  { type: 'math', propSchema: {}, content: 'plain' },
  {
    meta: { hasPreview: true, code: true },
    render: function MathInlineView({ inlineContent, editor, node, getPos, contentRef }) {
      const source = inlineSource(inlineContent.content);
      const { preview, error } = useMathPreview({ source, display: false });
      return (
        <SourceInlineContentWithPreview
          editor={editor}
          node={node}
          getPos={getPos}
          contentRef={contentRef}
          source={source}
          preview={preview}
          error={error}
          emptySourcePlaceholder={
            <span className="text-muted-foreground inline-flex items-center gap-0.5 text-sm">
              <Sigma className="size-3.5" /> maths
            </span>
          }
          errorPreview="maths with a mistake"
          sourcePlaceholder="LaTeX, e.g. x^2"
        />
      );
    },
    toExternalHTML: ({ inlineContent }) => {
      const source = inlineSource(inlineContent.content);
      const html = katex && renderMath(katex, source, false).html;
      return html ? <span dangerouslySetInnerHTML={{ __html: html }} /> : <code>{`$${source}$`}</code>;
    },
  },
  [dollarRule]
);

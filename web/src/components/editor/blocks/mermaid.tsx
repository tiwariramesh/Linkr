import { plainContentToString } from '@blocknote/core';
import { createReactBlockSpec, SourceBlockWithPreview } from '@blocknote/react';
import { useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme';

// A Mermaid diagram: the source is the block's text (edited in the source popup, Enter makes new
// lines), drawn as an SVG below. Mermaid is large, so it loads only when a note has a diagram, and runs
// with securityLevel "strict" (labels are sanitised, no clicks or scripts). Colours follow the theme.

type Mermaid = typeof import('mermaid').default;
let loading: Promise<Mermaid> | null = null;
const loadMermaid = () => (loading ??= import('mermaid').then((module) => module.default));

// Mermaid's settings are global, so diagrams are drawn one at a time.
let queue: Promise<unknown> = Promise.resolve();
let counter = 0;
function drawDiagram(source: string, dark: boolean): Promise<string> {
  const run = queue.then(async () => {
    const mermaid = await loadMermaid();
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'default' });
    const id = `bn-mermaid-${++counter}`;
    try {
      await mermaid.parse(source);
      return (await mermaid.render(id, source)).svg;
    } finally {
      // A failed render leaves its scratch element behind.
      document.getElementById(id)?.remove();
      document.getElementById(`d${id}`)?.remove();
    }
  });
  queue = run.catch(() => {});
  return run;
}

type Drawn = { source: string; dark: boolean; svg?: string; error?: string };

function useDiagram(source: string) {
  const dark = useTheme((state) => state.resolved) === 'dark';
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const [lastGood, setLastGood] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!source.trim()) return;
    let cancelled = false;
    // A short pause while typing, so each key doesn't redraw.
    const timer = window.setTimeout(() => {
      drawDiagram(source, dark).then(
        (svg) => {
          if (cancelled) return;
          setDrawn({ source, dark, svg });
          setLastGood(svg);
        },
        (error: unknown) => {
          if (cancelled) return;
          const message = error instanceof Error ? error.message : String(error);
          setDrawn({ source, dark, error: message.split('\n').slice(0, 4).join('\n') || 'Can’t read this diagram' });
        }
      );
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [source, dark]);
  const current = drawn?.source === source ? drawn : null;
  return { svg: current?.svg ?? lastGood, error: current?.error, pending: !current };
}

export const MermaidBlock = createReactBlockSpec(
  { type: 'mermaid', propSchema: {}, content: 'plain' },
  {
    meta: { hasPreview: true, code: true },
    experimental_keyboard: { enter: 'line-break' },
    render: function MermaidView({ block, editor, contentRef }) {
      const source = plainContentToString(block.content);
      const { svg, error, pending } = useDiagram(source);
      const preview = svg ? (
        // Mermaid's own sanitised SVG ("strict"), shown as is.
        <div className="bn-mermaid" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : pending && source.trim() ? (
        <div className="text-muted-foreground bn-mermaid py-6 text-center text-sm">Drawing the diagram…</div>
      ) : undefined;
      return (
        <SourceBlockWithPreview
          block={block}
          editor={editor}
          contentRef={contentRef}
          source={source}
          preview={preview}
          error={error && <pre className="text-xs whitespace-pre-wrap">{error}</pre>}
          emptySourcePlaceholder="Add a Mermaid diagram"
          errorPreview="This diagram has a mistake — click to fix it"
          sourcePlaceholder={'graph TD\n  A[Start] --> B[Finish]'}
        />
      );
    },
    toExternalHTML: ({ block }) => (
      <pre>
        <code className="language-mermaid">{plainContentToString(block.content)}</code>
      </pre>
    ),
  }
);

import { useEffect, useMemo, useRef, useState } from 'react';
import ForceGraph2D, { type ForceGraphMethods, type LinkObject, type NodeObject } from 'react-force-graph-2d';
import { api } from '@/lib/api';
import { navigateTo, openOptionsFor } from '@/lib/navigation';
import { notesPath } from '@/lib/places';
import { openTarget } from '@/lib/targets';
import { useTheme } from '@/lib/theme';
import { useStore } from '@/store/store';
import { useUi } from '@/store/ui';

// The graph of a space's notes (server/src/routes/graph.ts), drawn on a canvas with a force
// layout: points are notes (bigger the more they link), lines are links between them. Hovering a
// point lights up its neighbours; clicking opens it (Ctrl for a new tab, Alt beside).

export type GraphNodeData = {
  id: string;
  kind: 'item' | 'folder' | 'tag';
  title: string;
  itemKind?: string;
  folderId: string | null;
};
export type GraphData = {
  nodes: GraphNodeData[];
  edges: { source: string; target: string; count: number }[];
};
type Node = NodeObject<GraphNodeData & { degree: number }>;
type Link = LinkObject<Node, { count: number }>;

// The space's graph (or one note's neighbourhood), fetched again a moment after notes change.
export function useGraph(spaceId: string | undefined, center?: string, depth = 1) {
  const [data, setData] = useState<GraphData | null>(null);
  const [failed, setFailed] = useState(false);
  const seq = useStore((state) => state.seq);
  useEffect(() => {
    if (!spaceId) return;
    let live = true;
    const timer = window.setTimeout(
      () => {
        const query = center ? `?center=${encodeURIComponent(center)}&depth=${depth}` : '';
        api
          .get<GraphData>(`/spaces/${spaceId}/graph${query}`)
          .then((value) => {
            if (!live) return;
            setData(value);
            setFailed(false);
          })
          .catch(() => live && setFailed(true));
      },
      data ? 800 : 0
    );
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // `data` only decides whether to wait; it isn't a reason to fetch again.
  }, [spaceId, center, depth, seq]);
  return { data, failed };
}

// Canvas colours from the theme's tokens (any CSS colour, read back as rgb).
function themeColors() {
  const style = getComputedStyle(document.documentElement);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const rgb = (name: string, fallback: string) => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = fallback;
    ctx.fillStyle = style.getPropertyValue(name).trim() || fallback;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return (alpha = 1) => `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };
  return {
    note: rgb('--muted-foreground', '#71717a'),
    primary: rgb('--primary', '#ea580c'),
    text: rgb('--foreground', '#18181b'),
    line: rgb('--border', '#e5e5e5'),
    background: rgb('--background', '#ffffff'),
  };
}

export function GraphView({
  data,
  spaceId,
  search = '',
  showTags = true,
  showOrphans = true,
  centerId,
  compact = false,
}: {
  data: GraphData;
  spaceId: string;
  search?: string;
  showTags?: boolean;
  showOrphans?: boolean;
  // A point drawn as "you are here" (the local graph's note).
  centerId?: string;
  compact?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const graph = useRef<ForceGraphMethods<Node, Link> | undefined>(undefined);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hover, setHover] = useState<string | null>(null);
  const resolved = useTheme((state) => state.resolved);
  const colors = useMemo(themeColors, [resolved]);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: Math.floor(entry.contentRect.width), height: Math.floor(entry.contentRect.height) })
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The layout mutates nodes and links, so each fetch gets fresh copies; positions carry over.
  const previous = useRef(new Map<string, Node>());
  const graphData = useMemo(() => {
    const edges = data.edges.filter((edge) => showTags || !edge.target.startsWith('tag:'));
    const degree = new Map<string, number>();
    for (const edge of edges) {
      degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
      degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
    }
    const nodes: Node[] = data.nodes
      .filter((node) => (showTags || node.kind !== 'tag') && (showOrphans || degree.has(node.id) || node.id === centerId))
      .map((node) => {
        const before = previous.current.get(node.id);
        return { ...node, degree: degree.get(node.id) ?? 0, x: before?.x, y: before?.y };
      });
    const ids = new Set(nodes.map((node) => node.id));
    previous.current = new Map(nodes.map((node) => [node.id, node]));
    return {
      nodes,
      links: edges
        .filter((edge) => ids.has(edge.source) && ids.has(edge.target))
        .map((edge) => ({ ...edge }) as Link),
    };
  }, [data, showTags, showOrphans, centerId]);

  const neighbours = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const edge of data.edges) {
      if (!map.has(edge.source)) map.set(edge.source, new Set());
      if (!map.has(edge.target)) map.set(edge.target, new Set());
      map.get(edge.source)!.add(edge.target);
      map.get(edge.target)!.add(edge.source);
    }
    return map;
  }, [data]);

  const terms = search.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = useMemo(
    () =>
      terms.length
        ? new Set(
            graphData.nodes
              .filter((node) => terms.every((term) => node.title.toLowerCase().includes(term)))
              .map((node) => node.id)
          )
        : null,
    [graphData, search]
  );
  const lit = hover ? new Set([hover, ...(neighbours.get(hover) ?? [])]) : matches;

  // A search with one clear match goes to it.
  useEffect(() => {
    if (!matches || matches.size !== 1) return;
    const node = graphData.nodes.find((candidate) => matches.has(candidate.id));
    if (node?.x !== undefined && node.y !== undefined) {
      graph.current?.centerAt(node.x, node.y, 400);
      graph.current?.zoom(3, 400);
    }
  }, [matches, graphData]);

  const radius = (node: Node) => (compact ? 2.5 : 3) + Math.sqrt(node.degree) * (compact ? 1.4 : 1.8);
  const open = (node: Node, event: MouseEvent) => {
    if (node.kind === 'tag') {
      useUi.setState({ tagFocus: node.id.slice(4) });
      return;
    }
    const id = node.id.slice(node.id.indexOf(':') + 1);
    // A folder's point stands for its session notes.
    if (node.kind === 'folder') navigateTo(notesPath(spaceId, id), openOptionsFor(event));
    else openTarget(node.id, event);
  };

  return (
    <div ref={box} className="relative size-full overflow-hidden" data-graph={compact ? 'local' : 'space'}>
      {size.width > 0 && (
        <ForceGraph2D<GraphNodeData & { degree: number }, { count: number }>
          ref={graph}
          width={size.width}
          height={size.height}
          graphData={graphData}
          backgroundColor={colors.background()}
          nodeId="id"
          nodeLabel={(node) => node.title}
          nodeVal={(node) => 1 + node.degree}
          cooldownTicks={compact ? 120 : 300}
          d3AlphaDecay={0.03}
          warmupTicks={graphData.nodes.length > 500 ? 30 : 0}
          minZoom={0.1}
          maxZoom={12}
          enableNodeDrag
          onNodeHover={(node) => setHover(node?.id ? String(node.id) : null)}
          onNodeClick={(node, event) => open(node, event)}
          linkColor={(link) => {
            const source = typeof link.source === 'object' ? link.source.id : link.source;
            const target = typeof link.target === 'object' ? link.target.id : link.target;
            if (lit && (lit.has(String(source)) && lit.has(String(target)))) return colors.primary(0.6);
            return colors.note(lit ? 0.08 : 0.25);
          }}
          linkWidth={(link) => Math.min(3, 0.6 + (link.count - 1) * 0.4)}
          nodeCanvasObjectMode={() => 'replace'}
          nodeCanvasObject={(node, ctx, scale) => {
            const r = radius(node);
            const dim = !!lit && !lit.has(node.id);
            const here = node.id === centerId || node.id === hover;
            ctx.beginPath();
            if (node.kind === 'tag') ctx.rect(node.x! - r, node.y! - r, r * 2, r * 2);
            else ctx.arc(node.x!, node.y!, r, 0, 2 * Math.PI);
            ctx.fillStyle =
              node.kind === 'tag'
                ? colors.primary(dim ? 0.15 : 0.55)
                : here || (lit && !dim)
                  ? colors.primary(1)
                  : colors.note(dim ? 0.2 : node.kind === 'folder' ? 0.6 : 0.85);
            ctx.fill();
            if (node.kind === 'folder') {
              ctx.lineWidth = 1 / scale;
              ctx.strokeStyle = colors.background();
              ctx.stroke();
            }
            // Labels when zoomed in, for well-linked notes, and for whatever is lit up.
            const showLabel = here || (lit && !dim) || scale > 1.6 || (node.degree >= 6 && scale > 0.8);
            if (!showLabel || dim) return;
            const fontSize = Math.max(10 / scale, 1.5);
            ctx.font = `${fontSize}px system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            const label = node.kind === 'tag' ? `#${node.title}` : node.title;
            ctx.fillStyle = colors.text(here ? 1 : 0.8);
            ctx.fillText(label.length > 40 ? `${label.slice(0, 38)}…` : label, node.x!, node.y! + r + 1.5 / scale);
          }}
          nodePointerAreaPaint={(node, color, ctx) => {
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(node.x!, node.y!, radius(node) + 2, 0, 2 * Math.PI);
            ctx.fill();
          }}
          onEngineStop={() => {
            if (compact) graph.current?.zoomToFit(300, 20);
          }}
        />
      )}
    </div>
  );
}

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

// Columns over time (days, hours). Thin columns with 4px rounded tops on one baseline, hairline
// grid, a tooltip per column, and the same numbers as a table for screen readers. A column can
// carry a lighter "target" behind it (planned against done) and can be picked out (today).

export type Column = { key: string; label: string; value: number; target?: number; highlight?: boolean };

export function ColumnChart({
  data,
  label,
  format,
  ticks = 3,
  height = 150,
  every = 1,
  valueName = 'Done',
  targetName = 'Planned',
}: {
  data: Column[];
  // What the chart shows, for screen readers and the table's caption.
  label: string;
  format: (value: number) => string;
  ticks?: number;
  height?: number;
  // Label every nth column along the bottom (long ranges).
  every?: number;
  valueName?: string;
  targetName?: string;
}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const hasTarget = data.some((column) => column.target !== undefined);
  const peak = Math.max(1, ...data.map((column) => Math.max(column.value, column.target ?? 0)));
  // Clean steps for the grid.
  const step = niceStep(peak / ticks);
  const top = Math.max(step, Math.ceil(peak / step) * step);
  // Drawn at its real width, so text keeps its size in narrow cards.
  const box = useRef<HTMLElement>(null);
  const [W, setW] = useState(600);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setW(Math.max(200, Math.round(entry.contentRect.width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const H = height;
  const left = 40;
  const bottom = 20;
  const plotW = W - left;
  const plotH = H - bottom - 6;
  const band = plotW / Math.max(1, data.length);
  const barW = Math.min(24, band * 0.62);
  const y = (value: number) => 6 + plotH - (value / top) * plotH;
  const shown = hover === null ? null : data[hover];
  // The picked-out column always gets its label; others near it give way so they don't collide.
  const picked = data.findIndex((column) => column.highlight);
  const labelled = (i: number) =>
    i === picked || (i % every === 0 && (picked < 0 || every === 1 || Math.abs(i - picked) >= Math.ceil(every / 2)));

  return (
    <figure ref={box} className="relative m-0" onMouseLeave={() => setHover(null)}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        className="block max-w-full"
        role="img"
        aria-labelledby={`${id}-t`}
      >
        <title id={`${id}-t`}>{label}</title>
        {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((tick) => (
          <g key={tick}>
            <line x1={left} x2={W} y1={y(tick)} y2={y(tick)} className="stroke-border" strokeWidth={1} />
            <text x={left - 8} y={y(tick) + 3.5} textAnchor="end" className="fill-muted-foreground text-[10px]">
              {format(tick)}
            </text>
          </g>
        ))}
        {data.map((column, i) => {
          const x = left + i * band + (band - barW) / 2;
          return (
            <g key={column.key}>
              {column.target !== undefined && column.target > 0 && (
                <path d={roundTop(x, y(column.target), barW, y(0) - y(column.target))} className="fill-task/25" />
              )}
              {column.value > 0 && (
                <path
                  d={roundTop(x, y(column.value), barW, y(0) - y(column.value))}
                  className={cn(column.highlight ? 'fill-primary' : 'fill-task', hover === i && 'opacity-80')}
                />
              )}
              {labelled(i) && (
                <text
                  x={i === data.length - 1 ? Math.min(W - 1, x + barW / 2 + 8) : x + barW / 2}
                  y={H - 5}
                  textAnchor={i === data.length - 1 && band < 40 ? 'end' : 'middle'}
                  className={cn(
                    'text-[10px]',
                    column.highlight ? 'fill-foreground font-medium' : 'fill-muted-foreground'
                  )}
                >
                  {column.label}
                </text>
              )}
              {/* The hover target is the whole band, bigger than the column. */}
              <rect
                x={left + i * band}
                y={0}
                width={band}
                height={H - bottom}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
              />
            </g>
          );
        })}
      </svg>
      {shown && hover !== null && (
        <div
          role="presentation"
          className="bg-popover text-popover-foreground pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border px-2.5 py-1.5 text-xs whitespace-nowrap shadow-md"
          style={{ left: `${((left + (hover + 0.5) * band) / W) * 100}%` }}
        >
          <div className="font-medium">{shown.label}</div>
          <div className="text-muted-foreground mt-0.5 flex items-center gap-1.5">
            <i className="bg-task block size-2 rounded-[2px]" /> {valueName}{' '}
            <span className="text-foreground font-mono tabular-nums">{format(shown.value)}</span>
          </div>
          {shown.target !== undefined && (
            <div className="text-muted-foreground mt-0.5 flex items-center gap-1.5">
              <i className="bg-task/25 block size-2 rounded-[2px]" /> {targetName}{' '}
              <span className="text-foreground font-mono tabular-nums">{format(shown.target)}</span>
            </div>
          )}
        </div>
      )}
      {hasTarget && (
        <figcaption className="text-muted-foreground mt-2 flex gap-4 text-xs">
          <Key className="bg-task">{valueName}</Key>
          <Key className="bg-task/25">{targetName}</Key>
        </figcaption>
      )}
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">{valueName}</th>
            {hasTarget && <th scope="col">{targetName}</th>}
          </tr>
        </thead>
        <tbody>
          {data.map((column) => (
            <tr key={column.key}>
              <th scope="row">{column.label}</th>
              <td>{format(column.value)}</td>
              {hasTarget && <td>{format(column.target ?? 0)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function Key({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <i className={cn('block size-2.5 rounded-[3px]', className)} />
      {children}
    </span>
  );
}

// A column with a 4px rounded top and a square foot on the baseline.
function roundTop(x: number, top: number, width: number, height: number) {
  const r = Math.min(4, width / 2, height);
  return `M${x},${top + height} V${top + r} Q${x},${top} ${x + r},${top} H${x + width - r} Q${x + width},${top} ${x + width},${top + r} V${top + height} Z`;
}

function niceStep(raw: number) {
  const power = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  const n = raw / power;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * power;
}

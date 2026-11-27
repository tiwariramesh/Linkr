import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { GraphView, useGraph } from '@/components/graph/GraphView';
import { cn } from '@/lib/utils';
import { useStore } from '@/store/store';

// The Graph panel: the notes near this one (linking to it or linked from it), one or two links away.
export function LocalGraph({ docKey }: { docKey: string }) {
  const spaceId = useStore((state) => state.spaceId) ?? undefined;
  const [depth, setDepth] = useState(1);
  const { data, failed } = useGraph(spaceId, docKey, depth);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b px-3 py-1.5 text-xs">
        <span className="text-muted-foreground mr-auto">Links away</span>
        {[1, 2].map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setDepth(value)}
            aria-pressed={depth === value}
            className={cn(
              'rounded-md border px-2 py-0.5 tabular-nums',
              depth === value ? 'border-primary bg-primary/10' : 'text-muted-foreground'
            )}
          >
            {value}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        {data && spaceId ? (
          data.nodes.length > 1 ? (
            <GraphView data={data} spaceId={spaceId} centerId={docKey} compact />
          ) : (
            <p className="text-muted-foreground px-4 pt-8 text-center text-sm">
              Nothing links here yet, and this note links to nothing.
            </p>
          )
        ) : failed ? (
          <p className="text-muted-foreground px-4 pt-8 text-center text-sm">The graph couldn’t be loaded.</p>
        ) : (
          <Loader2 className="text-muted-foreground mx-auto mt-8 size-5 animate-spin" />
        )}
      </div>
    </div>
  );
}

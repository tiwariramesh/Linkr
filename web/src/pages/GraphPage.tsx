import { Loader2, Search, Waypoints } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { GraphView, useGraph } from '@/components/graph/GraphView';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useFeature } from '@/lib/features';
import { openSettings } from '@/store/ui';

// The space's notes as a graph: every note a point, every link a line.
export function GraphPage() {
  return useFeature('graph') ? <SpaceGraph /> : <FeatureOff />;
}

// Opened from an old link or bookmark after Graph was switched off.
function FeatureOff() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <Waypoints className="text-muted-foreground size-6" />
      <p className="text-sm font-medium">Graph is turned off</p>
      <p className="text-muted-foreground max-w-xs text-sm">Turn it on in Settings › Appearance.</p>
      <Button variant="outline" className="max-sm:h-10" onClick={() => openSettings('appearance')}>
        Open Appearance settings
      </Button>
    </div>
  );
}

function SpaceGraph() {
  const { spaceId } = useParams();
  const { data, failed } = useGraph(spaceId);
  const [search, setSearch] = useState('');
  const [showTags, setShowTags] = useState(false);
  const [showOrphans, setShowOrphans] = useState(true);
  const notes = data?.nodes.filter((node) => node.kind !== 'tag').length ?? 0;
  const lines = data?.edges.filter((edge) => !edge.target.startsWith('tag:')).length ?? 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b px-3 py-2">
        <div className="flex items-center gap-2">
          <Waypoints className="size-4" />
          <h1 className="text-sm font-semibold">Graph</h1>
          {data && (
            <span className="text-muted-foreground text-xs tabular-nums">
              {notes} {notes === 1 ? 'note' : 'notes'} · {lines} {lines === 1 ? 'link' : 'links'}
            </span>
          )}
        </div>
        <div className="relative ml-auto w-full max-w-64 sm:w-64">
          <Search className="text-muted-foreground absolute top-1/2 left-2 size-3.5 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Find a note"
            aria-label="Find a note in the graph"
            className="h-8 pl-7"
          />
        </div>
        <label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={showTags} onChange={(event) => setShowTags(event.target.checked)} />
          Tags
        </label>
        <label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={showOrphans} onChange={(event) => setShowOrphans(event.target.checked)} />
          Unlinked notes
        </label>
      </header>
      <div className="min-h-0 flex-1">
        {data && spaceId ? (
          data.nodes.length ? (
            <GraphView data={data} spaceId={spaceId} search={search} showTags={showTags} showOrphans={showOrphans} />
          ) : (
            <p className="text-muted-foreground mt-16 text-center text-sm">
              No notes yet. Write a note and link it to another with [[ to see it here.
            </p>
          )
        ) : failed ? (
          <p className="text-muted-foreground mt-16 text-center text-sm">The graph couldn’t be loaded.</p>
        ) : (
          <Loader2 className="text-muted-foreground mx-auto mt-16 size-5 animate-spin" />
        )}
      </div>
    </div>
  );
}

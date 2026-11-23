import { BookOpen, Globe } from 'lucide-react';
import { useState } from 'react';
import { defaultMode, Preview, type LinkMode } from '@/components/preview/Preview';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { videoEmbedUrl } from '@/lib/embed';
import type { Item } from '@/lib/types';

// While writing: the page, video or file itself, small, beside the note. A video keeps playing.
export function SourcePanel({ item }: { item: Item }) {
  const [mode, setMode] = useState<LinkMode>(() =>
    item.kind === 'link' && !item.frameable ? 'reader' : defaultMode(item)
  );
  const hasModes = item.kind === 'link' && !videoEmbedUrl(item.url);
  return (
    <div className="flex h-full min-h-0 flex-col">
      {hasModes && (
        <div className="flex shrink-0 items-center justify-end border-b px-2 py-1.5">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={mode}
            onValueChange={(value) => value && setMode(value as LinkMode)}
          >
            <ToggleGroupItem value="live" aria-label="Live page" title="Live page">
              <Globe /> Live
            </ToggleGroupItem>
            <ToggleGroupItem value="reader" aria-label="Reader view" title="Reader view">
              <BookOpen /> Reader
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      )}
      <div className="min-h-0 flex-1">
        <Preview item={item} mode={mode} onModeChange={setMode} />
      </div>
    </div>
  );
}

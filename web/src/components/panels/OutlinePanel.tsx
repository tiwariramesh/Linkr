import { ListTree } from 'lucide-react';
import { useEditors } from '@/store/editors';
import { cn } from '@/lib/utils';

// The note's headings; click one to go to it.

type Heading = { id: string; level: number; text: string };
type BlockLike = { id: string; type: string; props?: { level?: number }; content?: unknown; children?: BlockLike[] };

const textOf = (content: unknown): string =>
  Array.isArray(content)
    ? content.map((part: { text?: string; content?: unknown }) => part.text ?? textOf(part.content)).join('')
    : '';

function headingsOf(blocks: BlockLike[]): Heading[] {
  const out: Heading[] = [];
  const walk = (block: BlockLike) => {
    if (block.type === 'heading') {
      const text = textOf(block.content).trim();
      if (text) out.push({ id: block.id, level: block.props?.level ?? 1, text });
    }
    block.children?.forEach(walk);
  };
  blocks.forEach(walk);
  return out;
}

export function OutlinePanel({ docKey }: { docKey: string }) {
  const entry = useEditors((state) => state.entries[docKey]);
  // Re-read the headings whenever the note changes.
  useEditors((state) => state.version[docKey]);
  const headings = entry ? headingsOf(entry.editor.document as BlockLike[]) : [];

  if (!entry || headings.length === 0) {
    return (
      <div className="text-muted-foreground flex flex-col items-center gap-2 px-6 py-10 text-center text-sm">
        <ListTree className="size-5" />
        Headings in the note appear here. Type “/” and choose a heading to add one.
      </div>
    );
  }
  const top = Math.min(...headings.map((heading) => heading.level));
  const go = (id: string) => {
    const element = entry.editor.domElement?.querySelector(`[data-id="${id}"]`);
    element?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    try {
      entry.editor.setTextCursorPosition(id, 'end');
      entry.editor.focus();
    } catch {
      // the block went away meanwhile
    }
  };
  return (
    <nav aria-label="Outline" className="flex flex-col py-2">
      {headings.map((heading) => (
        <button
          key={heading.id}
          type="button"
          onClick={() => go(heading.id)}
          style={{ paddingLeft: 16 + (heading.level - top) * 14 }}
          className={cn(
            'hover:bg-muted truncate py-1.5 pr-4 text-left text-sm transition-colors duration-(--duration-fast)',
            heading.level === top ? 'font-medium' : 'text-muted-foreground'
          )}
        >
          {heading.text}
        </button>
      ))}
    </nav>
  );
}

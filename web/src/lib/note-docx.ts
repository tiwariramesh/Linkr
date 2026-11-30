import type { Block } from '@/components/editor/schema';
import { blocksDocx } from '@/lib/docx-write';
import { targetPath } from '@/lib/targets';

// A note as a Word document (built in lib/docx-write.ts). Exports start with the note's title; a
// file saved back from its notes (title null) starts with its own text, as the file did.
export function noteDocx(blocks: Block[], title: string | null): Promise<Blob> {
  return blocksDocx(blocks, { targetPath, origin: window.location.origin, title: title ?? undefined });
}

import { useMemo } from 'react';
import { markdownHtml } from '@/lib/markdown';
import { cn } from '@/lib/utils';

// An AI answer, rendered from Markdown (sanitised).
export function Markdown({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => markdownHtml(text), [text]);
  return (
    <div
      className={cn(
        'prose prose-sm dark:prose-invert prose-headings:mt-3 prose-headings:mb-1.5 prose-p:my-1.5 prose-ul:my-1.5 prose-ol:my-1.5 prose-li:my-0.5 prose-pre:my-2 max-w-none break-words',
        className
      )}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

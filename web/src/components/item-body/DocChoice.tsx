import { NotebookPen, PenLine, Plus, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { documentFormat, FORMAT_PLURAL, useDocAsk, type DocChoice } from '@/lib/document-files';
import { cn } from '@/lib/utils';

// Asked once when someone starts writing with a text file: what their writing is to the file.

const OPTIONS: { choice: DocChoice; icon: LucideIcon; title: string; text: (name: string) => string }[] = [
  {
    choice: 'file',
    icon: PenLine,
    title: 'Edit the file itself',
    text: (name) => `Change the document in place. Saving updates ${name} (history keeps the old version).`,
  },
  {
    choice: 'copy',
    icon: Plus,
    title: 'Make a new note from it',
    text: () => 'A copy you can rework freely. The file stays as it is, and the note links back to it.',
  },
  {
    choice: 'beside',
    icon: NotebookPen,
    title: 'Add notes beside it',
    text: () => 'Keep the file untouched and write your notes about it, like notes on a link.',
  },
];

export function DocChoiceHost({ itemId }: { itemId: string }) {
  const asking = useDocAsk((state) => (state.asking?.item.id === itemId ? state.asking : null));
  const [choice, setChoice] = useState<DocChoice>('file');
  const [remember, setRemember] = useState(false);
  if (!asking) return null;
  const name = asking.item.file?.name ?? asking.item.title;
  const format = documentFormat(asking.item);
  const close = (answer: { choice: DocChoice; remember: boolean } | null) => {
    useDocAsk.setState({ asking: null });
    asking.resolve(answer);
    setRemember(false);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && close(null)}>
      <DialogContent className="gap-3 sm:max-w-[520px]" aria-describedby="doc-choice-text">
        <div className="flex flex-col gap-1">
          <DialogTitle className="text-lg">Write with “{name}”</DialogTitle>
          <DialogDescription id="doc-choice-text">Choose how your writing relates to the file.</DialogDescription>
        </div>
        <div role="radiogroup" aria-label="What to do" className="flex flex-col gap-2">
          {OPTIONS.map((option) => {
            const on = option.choice === choice;
            return (
              <button
                key={option.choice}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setChoice(option.choice)}
                onDoubleClick={() => close({ choice: option.choice, remember })}
                className={cn(
                  'flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors duration-(--duration-fast)',
                  on ? 'border-primary bg-primary/5 ring-primary ring-1' : 'hover:bg-muted/60'
                )}
              >
                <span
                  className={cn(
                    'flex size-9 shrink-0 items-center justify-center rounded-lg',
                    on ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
                  )}
                >
                  <option.icon className="size-5" />
                </span>
                <span className="flex flex-col gap-0.5">
                  <strong className="text-sm font-semibold">{option.title}</strong>
                  <span className="text-muted-foreground text-[13px] leading-snug">{option.text(name)}</span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {format && (
            <label className="text-muted-foreground mr-auto flex items-center gap-2 text-sm">
              <Checkbox checked={remember} onCheckedChange={(value) => setRemember(value === true)} /> Remember for{' '}
              {FORMAT_PLURAL[format]}
            </label>
          )}
          <Button variant="ghost" onClick={() => close(null)}>
            Cancel
          </Button>
          <Button onClick={() => close({ choice, remember })}>Continue</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

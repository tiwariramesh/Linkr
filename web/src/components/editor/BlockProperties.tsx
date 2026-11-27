import { Plus, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { MAX_KEY, MAX_VALUE } from '@/components/editor/blockAttrs';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { useStore } from '@/store/store';

// Properties of one block: key/value pairs such as "status: done" or "due: Friday", to find blocks by
// later (the Properties panel). Viewers see them without changing them.

type Row = { key: string; value: string };

// Keys already used in the space, offered while typing a new one.
function useKnownKeys(open: boolean) {
  const spaceId = useStore((state) => state.spaceId);
  const [keys, setKeys] = useState<string[]>([]);
  useEffect(() => {
    if (!open || !spaceId) return;
    let cancelled = false;
    api
      .get<{ keys: { key: string }[] }>(`/spaces/${spaceId}/block-properties`)
      .then((found) => !cancelled && setKeys(found.keys.map((k) => k.key)))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, spaceId]);
  return keys;
}

function PropertiesForm({
  pairs,
  editable,
  knownKeys,
  onSave,
  onClose,
}: {
  pairs: Record<string, string>;
  editable: boolean;
  knownKeys: string[];
  onSave: (pairs: Record<string, string>) => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<Row[]>(() => {
    const list = Object.entries(pairs).map(([key, value]) => ({ key, value }));
    return list.length || !editable ? list : [{ key: '', value: '' }];
  });
  const set = (index: number, patch: Partial<Row>) =>
    setRows((list) => list.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    // Blank keys are dropped; a key given twice keeps its last value.
    for (const row of rows) if (row.key.trim()) next[row.key.trim()] = row.value.trim();
    onSave(next);
    onClose();
  };

  if (!editable) {
    return (
      <>
        {rows.length ? (
          <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-x-3 gap-y-1.5 text-sm">
            {rows.map((row) => (
              <div key={row.key} className="contents">
                <dt className="text-muted-foreground truncate">{row.key}</dt>
                <dd className="break-words">{row.value || '—'}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-muted-foreground text-sm">This block has no properties.</p>
        )}
        <DialogFooter>
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      <datalist id="block-property-keys">
        {knownKeys.map((key) => (
          <option key={key} value={key} />
        ))}
      </datalist>
      <div className="grid gap-2">
        {rows.map((row, index) => (
          <div key={index} className="flex items-center gap-2">
            <Input
              value={row.key}
              onChange={(event) => set(index, { key: event.target.value })}
              placeholder="Property (e.g. status)"
              aria-label="Property name"
              maxLength={MAX_KEY}
              list="block-property-keys"
              className="w-2/5"
              autoFocus={index === rows.length - 1 && !row.key}
            />
            <Input
              value={row.value}
              onChange={(event) => set(index, { value: event.target.value })}
              placeholder="Value (e.g. done)"
              aria-label="Value"
              maxLength={MAX_VALUE}
              className="min-w-0 flex-1"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground"
              aria-label={`Remove ${row.key || 'this property'}`}
              title="Remove"
              onClick={() => setRows((list) => list.filter((_, i) => i !== index))}
            >
              <X />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-muted-foreground justify-self-start"
          onClick={() => setRows((list) => [...list, { key: '', value: '' }])}
        >
          <Plus /> Add a property
        </Button>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">Save</Button>
      </DialogFooter>
    </form>
  );
}

export function BlockPropertiesDialog({
  blockId,
  label,
  pairs,
  editable,
  onSave,
  onClose,
}: {
  // The block being looked at; null when the dialog is closed.
  blockId: string | null;
  label: string;
  pairs: Record<string, string>;
  editable: boolean;
  onSave: (pairs: Record<string, string>) => void;
  onClose: () => void;
}) {
  const knownKeys = useKnownKeys(!!blockId && editable);
  return (
    <Dialog open={!!blockId} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Block properties</DialogTitle>
          <DialogDescription className="truncate">{label || 'An empty block'}</DialogDescription>
        </DialogHeader>
        {blockId && (
          <PropertiesForm
            key={blockId}
            pairs={pairs}
            editable={editable}
            knownKeys={knownKeys}
            onSave={onSave}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

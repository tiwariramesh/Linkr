import { History, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { BlockView } from '@/components/editor/BlockEditor';
import { diffNotes, linesOf, type DiffRow, type Line } from '@/components/panels/historyDiff';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, ApiError } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useCanEdit, useStore } from '@/store/store';

// A note's history: earlier versions (kept by the server as the note changes, about one every few
// minutes of writing), each with a preview, what changed since, and a way to put it back.

type Version = {
  id: number;
  savedAt: string;
  reason: 'edit' | 'restore' | 'earlier';
  restoredFrom: number | null;
  kept: boolean;
  author: { id: string; name: string } | null;
  preview: string;
  words: number;
};

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function useDocBody(docKey: string) {
  const [kind, id] = docKey.split(':');
  return useStore((state) => (kind === 'item' ? state.items[id]?.body : state.folders[id]?.body) ?? null);
}

function LineText({ line, className }: { line: Line; className?: string }) {
  return (
    <span className={className}>
      {line.mark && <span className="text-muted-foreground mr-1.5 text-[11px]">{line.mark}</span>}
      {line.text || <span className="text-muted-foreground italic">empty</span>}
      {line.attrs && <span className="text-muted-foreground ml-2 text-[11px]">[{line.attrs}]</span>}
    </span>
  );
}

// What changed, with runs of unchanged blocks folded away.
function Changes({ rows }: { rows: DiffRow[] }) {
  const counts = { added: 0, removed: 0, changed: 0 };
  for (const row of rows) if (row.kind !== 'same') counts[row.kind]++;
  if (!counts.added && !counts.removed && !counts.changed) {
    return <p className="text-muted-foreground py-6 text-center text-sm">No differences.</p>;
  }
  const out: React.ReactNode[] = [];
  let run = 0;
  const flushRun = (key: number) => {
    if (run)
      out.push(
        <li key={`same-${key}`} className="text-muted-foreground py-1 text-center text-[11px]">
          {run} unchanged {run === 1 ? 'block' : 'blocks'}
        </li>
      );
    run = 0;
  };
  rows.forEach((row, index) => {
    if (row.kind === 'same') {
      run++;
      return;
    }
    flushRun(index);
    const indent = { paddingLeft: 8 + row.line.depth * 16 };
    if (row.kind === 'changed') {
      out.push(
        <li key={index} style={indent} className="border-l-2 border-amber-500/70 bg-amber-500/5 py-1 pr-2 text-sm">
          {row.line.mark && <span className="text-muted-foreground mr-1.5 text-[11px]">{row.line.mark}</span>}
          {row.parts.map((part, i) => (
            <span
              key={i}
              className={cn(
                part.added && 'rounded-sm bg-emerald-500/20 text-emerald-900 dark:text-emerald-200',
                part.removed && 'rounded-sm bg-red-500/15 text-red-900 line-through dark:text-red-200'
              )}
            >
              {part.value}
            </span>
          ))}
          {row.before.attrs !== row.line.attrs && (
            <span className="text-muted-foreground ml-2 text-[11px]">
              [{row.before.attrs || 'no properties'} → {row.line.attrs || 'no properties'}]
            </span>
          )}
        </li>
      );
    } else {
      out.push(
        <li
          key={index}
          style={indent}
          className={cn(
            'border-l-2 py-1 pr-2 text-sm',
            row.kind === 'added' ? 'border-emerald-500/70 bg-emerald-500/10' : 'border-red-500/70 bg-red-500/10'
          )}
        >
          <span className="sr-only">{row.kind === 'added' ? 'Added: ' : 'Removed: '}</span>
          <LineText line={row.line} className={row.kind === 'removed' ? 'line-through opacity-80' : undefined} />
        </li>
      );
    }
  });
  flushRun(rows.length);
  return (
    <>
      <p className="text-muted-foreground mb-2 flex gap-3 text-xs">
        <span className="text-emerald-700 dark:text-emerald-300">+{counts.added} added</span>
        <span className="text-red-700 dark:text-red-300">−{counts.removed} removed</span>
        <span className="text-amber-700 dark:text-amber-300">{counts.changed} changed</span>
      </p>
      <ul className="grid gap-0.5" aria-label="Changes">
        {out}
      </ul>
    </>
  );
}

function VersionDialog({
  docKey,
  version,
  previous,
  onClose,
  onRestored,
}: {
  docKey: string;
  version: Version | null;
  previous: Version | null;
  onClose: () => void;
  onRestored: () => void;
}) {
  const [kind, id] = docKey.split(':');
  const canEdit = useCanEdit();
  const current = useDocBody(docKey);
  const [body, setBody] = useState<string | null>(null);
  const [previousBody, setPreviousBody] = useState<string | null>(null);
  const [against, setAgainst] = useState<'now' | 'previous'>('now');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBody(null);
    setPreviousBody(null);
    setAgainst('now');
    if (!version) return;
    let cancelled = false;
    api
      .get<{ body: string }>(`/notes/${kind}/${id}/versions/${version.id}`)
      .then((data) => !cancelled && setBody(data.body))
      .catch(() => !cancelled && toast.error('Couldn’t load that version'));
    if (previous) {
      api
        .get<{ body: string }>(`/notes/${kind}/${id}/versions/${previous.id}`)
        .then((data) => !cancelled && setPreviousBody(data.body))
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [kind, id, version, previous]);

  const rows = useMemo(() => {
    if (body === null) return null;
    const mine = linesOf(body);
    const other = linesOf(against === 'now' ? current : previousBody);
    if (!mine || !other) return [];
    // Against the note now: what restoring would change. Against the version before: what this
    // version changed.
    return against === 'now' ? diffNotes(mine, other) : diffNotes(other, mine);
  }, [body, against, current, previousBody]);

  const restore = async () => {
    if (!version) return;
    setBusy(true);
    try {
      const result = await api.post<{ body: string; notes: string }>(
        `/notes/${kind}/${id}/versions/${version.id}/restore`
      );
      useStore.setState((state) =>
        kind === 'item'
          ? state.items[id]
            ? { items: { ...state.items, [id]: { ...state.items[id], body: result.body, notes: result.notes } } }
            : {}
          : state.folders[id]
            ? { folders: { ...state.folders, [id]: { ...state.folders[id], body: result.body, notes: result.notes } } }
            : {}
      );
      // Open editors take the restored note straight away.
      window.dispatchEvent(new CustomEvent('linkr:restored', { detail: { docKey, body: result.body } }));
      toast.success(`Restored the version from ${when(version.savedAt)}`);
      setConfirming(false);
      onRestored();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Couldn’t restore that version');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!version} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[85svh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Version from {version ? when(version.savedAt) : ''}</DialogTitle>
          <DialogDescription>
            {version?.author ? `By ${version.author.name}` : 'From before history was kept'}
            {version?.reason === 'restore' ? ' · a restored version' : ''}
          </DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="changes" className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TabsList>
              <TabsTrigger value="changes">Compare</TabsTrigger>
              <TabsTrigger value="preview">Preview</TabsTrigger>
            </TabsList>
            {previous && (
              <select
                value={against}
                onChange={(event) => setAgainst(event.target.value as 'now' | 'previous')}
                aria-label="Compare with"
                className="bg-background rounded-md border px-2 py-1 text-xs"
              >
                <option value="now">Compared with the note now</option>
                <option value="previous">Changes since the version before</option>
              </select>
            )}
          </div>
          <TabsContent value="changes" className="min-h-0 flex-1 overflow-y-auto rounded-lg border p-3">
            {rows === null ? (
              <p className="text-muted-foreground text-sm">Loading…</p>
            ) : (
              <>
                {against === 'now' && (
                  <p className="text-muted-foreground mb-2 text-xs">
                    What restoring would do: green is put back, red goes.
                  </p>
                )}
                <Changes rows={rows} />
              </>
            )}
          </TabsContent>
          <TabsContent value="preview" className="min-h-0 flex-1 overflow-y-auto rounded-lg border py-3">
            {body !== null && <BlockView key={version?.id} body={body} />}
          </TabsContent>
        </Tabs>
        <div className="flex items-center justify-end gap-2">
          {!canEdit && <span className="text-muted-foreground mr-auto text-xs">Viewers can look but not restore.</span>}
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {canEdit && (
            <Button onClick={() => setConfirming(true)} disabled={body === null}>
              <RotateCcw /> Restore this version
            </Button>
          )}
        </div>
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Restore this version?</AlertDialogTitle>
              <AlertDialogDescription>
                The note goes back to how it was on {version ? when(version.savedAt) : ''}. The note as it is now stays
                in its history, so you can change your mind.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={busy}
                onClick={(event) => {
                  event.preventDefault();
                  void restore();
                }}
              >
                Restore
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}

export function HistoryPanel({ docKey }: { docKey: string }) {
  const [kind, id] = docKey.split(':');
  const me = useStore((state) => state.user?.id);
  const body = useDocBody(docKey);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const load = useCallback(() => {
    api
      .get<{ versions: Version[] }>(`/notes/${kind}/${id}/versions`)
      .then((data) => setVersions(data.versions))
      .catch(() => setVersions([]));
  }, [kind, id]);
  // Again shortly after the note changes, and when coming back to the window.
  useEffect(() => {
    const timer = window.setTimeout(load, 1500);
    return () => window.clearTimeout(timer);
  }, [load, body]);
  useEffect(() => {
    load();
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);

  if (!versions) return <p className="text-muted-foreground p-4 text-sm">Loading history…</p>;
  if (!versions.length) {
    return (
      <div className="text-muted-foreground flex flex-col items-center gap-2 px-6 py-10 text-center text-sm">
        <History className="size-5" />
        Versions of this note appear here as you write: about one every few minutes.
      </div>
    );
  }
  const index = versions.findIndex((v) => v.id === open);
  return (
    <>
      <ul className="grid gap-1 p-3" aria-label="Versions">
        {versions.map((version, i) => (
          <li key={version.id}>
            <button
              type="button"
              onClick={() => setOpen(version.id)}
              className="hover:bg-muted/60 grid w-full gap-0.5 rounded-lg border px-3 py-2 text-left"
            >
              <span className="flex items-center gap-2 text-sm">
                <span className="font-medium" title={when(version.savedAt)}>
                  {timeAgo(version.savedAt)}
                </span>
                {i === 0 && <span className="bg-primary/10 text-primary rounded px-1.5 text-[11px]">Now</span>}
                {version.reason === 'restore' && <span className="bg-muted rounded px-1.5 text-[11px]">Restored</span>}
                <span className="text-muted-foreground ml-auto truncate text-xs">
                  {version.author ? (version.author.id === me ? 'You' : version.author.name) : 'Earlier'}
                </span>
              </span>
              <span className="text-muted-foreground truncate text-xs">
                {version.preview || 'Empty note'} · {version.words} {version.words === 1 ? 'word' : 'words'}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <VersionDialog
        docKey={docKey}
        version={index >= 0 ? versions[index] : null}
        previous={index >= 0 ? (versions[index + 1] ?? null) : null}
        onClose={() => setOpen(null)}
        onRestored={() => {
          setOpen(null);
          load();
        }}
      />
    </>
  );
}

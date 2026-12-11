import { FileArchive, FileText, FolderOpen, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ApiError } from '@/lib/api';
import { navigateTo } from '@/lib/navigation';
import { folderPath, folderStatus } from '@/lib/tree';
import type { ImportReport, Progress, VaultFile } from '@/lib/vault-import';
import { openSpace, useStore } from '@/store/store';

// Importing Markdown notes or an Obsidian vault (lib/vault-import.ts, loaded when used).

type Picked = { name: string; files: VaultFile[]; noteCount: number; otherCount: number };

const TOP = '__top__';

export function NotesImport({ onDone }: { onDone: () => void }) {
  const spaceId = useStore((state) => state.spaceId);
  const folders = useStore((state) => state.folders);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [dest, setDest] = useState(TOP);
  const [wrap, setWrap] = useState(true);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);

  const destinations = useMemo(
    () =>
      Object.values(folders)
        .filter((folder) => folderStatus(folders, folder.id) === 'active')
        .map((folder) => ({
          id: folder.id,
          label: folderPath(folders, folder.id)
            .map((f) => f.title)
            .join(' / '),
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [folders]
  );

  const pick = (mode: 'zip' | 'folder' | 'files') => {
    const input = document.createElement('input');
    input.type = 'file';
    if (mode === 'zip') input.accept = '.zip';
    if (mode === 'files') {
      input.multiple = true;
      input.accept = '.md,.markdown,text/markdown';
    }
    if (mode === 'folder') input.webkitdirectory = true;
    input.onchange = async () => {
      const files = [...(input.files ?? [])];
      if (!files.length) return;
      setReport(null);
      try {
        const m = await import('@/lib/vault-import');
        const vault = mode === 'zip' ? await m.filesFromZip(files[0]) : m.filesFromPicker(files);
        const described = m.describeVault(vault, mode === 'zip' ? files[0].name : 'Imported notes');
        if (!described.noteCount) {
          toast.error('No Markdown notes (.md files) found there');
          return;
        }
        setPicked(described);
      } catch {
        toast.error('That file couldn’t be opened. Is it a .zip?');
      }
    };
    input.click();
  };

  const start = async () => {
    if (!picked || !spaceId) return;
    setProgress({ stage: 'Starting', done: 0, total: 1 });
    try {
      const m = await import('@/lib/vault-import');
      const result = await m.importVault(picked.files, {
        spaceId,
        parentId: dest === TOP ? null : dest,
        rootTitle: wrap ? picked.name : null,
        onProgress: setProgress,
      });
      await openSpace(spaceId, true);
      setReport(result);
      setPicked(null);
      toast.success(`Imported ${result.notes} ${result.notes === 1 ? 'note' : 'notes'}`);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'The import stopped part way. Some notes may be in.');
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => pick('zip')} disabled={!!progress}>
          <FileArchive /> Vault as .zip
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => pick('folder')} disabled={!!progress}>
          <FolderOpen /> A folder
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => pick('files')} disabled={!!progress}>
          <FileText /> .md files
        </Button>
      </div>
      {picked && (
        <>
          <p className="text-sm">
            <strong>{picked.name}</strong>: {picked.noteCount} {picked.noteCount === 1 ? 'note' : 'notes'}
            {picked.otherCount
              ? `, ${picked.otherCount} other files (images and attachments the notes use come too)`
              : ''}
          </p>
          <div className="grid gap-1.5">
            <Label>Into</Label>
            <Select value={dest} onValueChange={setDest}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TOP}>The top level</SelectItem>
                {destinations.map((folder) => (
                  <SelectItem key={folder.id} value={folder.id}>
                    {folder.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={wrap} onChange={(event) => setWrap(event.target.checked)} />
            Put everything in a new folder called “{picked.name}”
          </label>
          <Button type="button" className="justify-self-start" onClick={() => void start()} disabled={!!progress}>
            <Upload /> {progress ? 'Importing…' : 'Import notes'}
          </Button>
        </>
      )}
      {progress && (
        <div className="grid gap-1" role="status">
          <p className="text-muted-foreground text-xs">
            {progress.stage} {progress.total > 1 ? `${progress.done} of ${progress.total}` : ''}
          </p>
          <div className="bg-muted h-1.5 overflow-hidden rounded-full">
            <div
              className="bg-primary h-full transition-[width]"
              style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }}
            />
          </div>
        </div>
      )}
      {report && (
        <div className="grid gap-2 rounded-lg border p-3 text-sm" data-import-report>
          <p>
            Imported {report.notes} notes, {report.folders} folders, {report.attachments} attachments and {report.tags}{' '}
            new tags, with {report.links} links between them.
          </p>
          {report.unresolved.length > 0 && (
            <details>
              <summary className="cursor-pointer">
                {report.unresolved.length} links point to notes that weren’t in the import (kept as text)
              </summary>
              <ul className="text-muted-foreground mt-1 max-h-40 list-disc overflow-y-auto pl-5 text-xs">
                {report.unresolved.slice(0, 200).map((link) => (
                  <li key={link}>{link}</li>
                ))}
              </ul>
            </details>
          )}
          {report.skipped.length > 0 && (
            <details>
              <summary className="cursor-pointer">{report.skipped.length} files skipped</summary>
              <ul className="text-muted-foreground mt-1 max-h-40 list-disc overflow-y-auto pl-5 text-xs">
                {report.skipped.slice(0, 200).map((file) => (
                  <li key={file.path}>
                    {file.path}: {file.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {report.rootFolderId && spaceId && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="justify-self-start"
              onClick={() => {
                onDone();
                navigateTo(`/s/${spaceId}/f/${report.rootFolderId}`);
              }}
            >
              Open the folder
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

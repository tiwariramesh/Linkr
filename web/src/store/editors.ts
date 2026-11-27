import type { BlockNoteEditor } from '@blocknote/core';
import { create } from 'zustand';

// The notes editors on screen, by document ("item:<id>", "folder:<id>"), so other parts of the
// workspace can work with them: the outline panel lists a note's headings, a toolbar's "Ask AI" opens
// the writer, and tabs show a dot while changes are being saved.

type AnyEditor = BlockNoteEditor<any, any, any>;
// Block properties: key/value pairs by block id, saved beside the blocks in the note body.
export type BlockAttrs = Record<string, Record<string, string>>;
export type EditorEntry = {
  editor: AnyEditor;
  openWriter: (withSelection: boolean) => void;
  // The note's block properties, and changing one block's (null or {} removes them all).
  attrs?: () => BlockAttrs;
  setAttrs?: (blockId: string, pairs: Record<string, string> | null) => void;
};
export type SaveStatus = 'idle' | 'editing' | 'saved';

type State = {
  // The full-page editor of each document (panels show smaller copies, which don't register).
  entries: Record<string, EditorEntry>;
  status: Record<string, SaveStatus>;
  // Bumped on every change, for views that follow the document (the outline).
  version: Record<string, number>;
};

export const useEditors = create<State>(() => ({ entries: {}, status: {}, version: {} }));

export function registerEditor(docKey: string, entry: EditorEntry) {
  useEditors.setState((state) => ({ entries: { ...state.entries, [docKey]: entry } }));
  return () =>
    useEditors.setState((state) => {
      if (state.entries[docKey]?.editor !== entry.editor) return state;
      const entries = { ...state.entries };
      delete entries[docKey];
      return { entries };
    });
}

export function setSaveStatus(docKey: string, status: SaveStatus) {
  if (useEditors.getState().status[docKey] === status) return;
  useEditors.setState((state) => ({ status: { ...state.status, [docKey]: status } }));
}

export function bumpEditor(docKey: string) {
  useEditors.setState((state) => ({ version: { ...state.version, [docKey]: (state.version[docKey] ?? 0) + 1 } }));
}

export const openWriterFor = (docKey: string) => useEditors.getState().entries[docKey]?.openWriter(false);

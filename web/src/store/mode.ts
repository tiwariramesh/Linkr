import { create } from 'zustand';

// Which half of Linkr the sidebar shows: Notes (folders and pages) or To-do (tasks and lists).
// Home belongs to both. Remembered on this device, along with the last page seen in each mode.
export type Mode = 'notes' | 'todo';
const KEY = 'linkr-mode';

type State = { mode: Mode; last: Partial<Record<Mode, string>> };

function read(): State {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<State>;
    return { mode: saved.mode === 'todo' ? 'todo' : 'notes', last: saved.last ?? {} };
  } catch {
    return { mode: 'notes', last: {} };
  }
}

export const useMode = create<State>(read);

export function rememberMode(mode: Mode, path: string) {
  const state = useMode.getState();
  if (state.mode === mode && state.last[mode] === path) return;
  const next = { mode, last: { ...state.last, [mode]: path } };
  useMode.setState(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage blocked: the choice lasts for this visit
  }
}

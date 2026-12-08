import { create } from 'zustand';
import type { TaskRef } from '@/lib/types';

// Whether the Add task dialog is open, and what it starts with (a list, a date, links).
export type AddTaskDefaults = {
  listId?: string | null;
  dueDate?: string | null;
  links?: TaskRef[];
  source?: TaskRef | null;
  // Called with the new task's id, e.g. to put a /task block into the note.
  onCreated?: (taskId: string) => void;
};
export const useAddTask = create<{ open: boolean; used: boolean; defaults: AddTaskDefaults }>(() => ({
  open: false,
  used: false,
  defaults: {},
}));
export const openAddTask = (defaults: AddTaskDefaults = {}) =>
  useAddTask.setState({ open: true, used: true, defaults });

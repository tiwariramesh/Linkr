import { create } from 'zustand';

// Whether the Add task dialog is open (from Ctrl+K or Home), and what a new task starts with.
export type AddTaskDefaults = {
  listId?: string | null;
  dueDate?: string | null;
  // The note it belongs to, as a target ("item:<id>", "folder:<id>").
  source?: string | null;
};
export const useAddTask = create<{ open: boolean; used: boolean; defaults: AddTaskDefaults }>(() => ({
  open: false,
  used: false,
  defaults: {},
}));
export const openAddTask = (defaults: AddTaskDefaults = {}) =>
  useAddTask.setState({ open: true, used: true, defaults });

import { AddTask } from '@/components/todo/AddTask';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useAddTask } from '@/store/addTask';

// Add a task from anywhere (Ctrl+K, Home): the same quick-add box as the To-do pages, in a dialog
// that closes once the task is saved.
export function AddTaskDialog() {
  const { open, defaults } = useAddTask();
  const close = () => useAddTask.setState({ open: false });
  return (
    <Dialog open={open} onOpenChange={(value) => useAddTask.setState({ open: value })}>
      <DialogContent className="gap-3 p-4 sm:max-w-xl" showCloseButton={false}>
        <DialogTitle className="text-base">Add a task</DialogTitle>
        <DialogDescription className="sr-only">
          Write the task. Days, times, p1 to p4, estimates like 30m, repeats and #list are picked up as you type.
        </DialogDescription>
        {open && <AddTask autoFocus defaults={defaults} onCreated={close} onClose={close} />}
      </DialogContent>
    </Dialog>
  );
}

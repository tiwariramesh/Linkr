import { useEffect } from 'react';
import { inlineText, type Editor } from '@/components/editor/schema';
import { todoPrefs, useFeature, useTodoPrefs } from '@/lib/features';
import { parseTask, today } from '@/lib/task-dates';
import { useCanEdit, useStore } from '@/store/store';
import { createTask, updateTask } from '@/store/tasks';

// "[ ]" in a note becomes a task (2.8). A checklist line written in this sitting turns into a real
// task block once the cursor moves on from it (Enter, a click elsewhere): its words are read like
// quick add ("Email Ana tomorrow p1 15m"), it goes to the list chosen in Settings > To-do, and it
// remembers the note. Checklist lines already in the note when it opened are left as they are.

type AnyBlock = { id: string; type: string; content?: unknown; props?: Record<string, unknown>; children?: AnyBlock[] };

export function useChecklistToTasks(editor: Editor, docKey: string | undefined, editable: boolean) {
  const todoOn = useFeature('todo');
  const { checklistTasks } = useTodoPrefs();
  const canEdit = useCanEdit();
  const on = todoOn && checklistTasks && editable && canEdit && !!docKey;

  useEffect(() => {
    if (!on || !docKey) return;
    // What was there before this sitting stays a checklist.
    const known = new Set<string>();
    const walk = (blocks: AnyBlock[]) => {
      for (const block of blocks) {
        known.add(block.id);
        walk(block.children ?? []);
      }
    };
    walk(editor.document as unknown as AnyBlock[]);
    const busy = new Set<string>();
    let current: string | null = null;

    const convert = async (blockId: string) => {
      const block = editor.getBlock(blockId) as unknown as AnyBlock | undefined;
      if (!block || block.type !== 'checkListItem' || known.has(blockId) || busy.has(blockId)) return;
      const text = inlineText(block.content).trim();
      if (!text) return;
      busy.add(blockId);
      const lists = Object.values(useStore.getState().taskLists);
      const parsed = parseTask(text, lists, today());
      const choice = todoPrefs().noteList;
      const fallbackList = choice !== 'inbox' && useStore.getState().taskLists[choice] ? choice : null;
      const task = await createTask({
        title: parsed.title,
        listId: parsed.listId ?? fallbackList,
        priority: parsed.priority ?? 4,
        dueDate: parsed.dueDate,
        dueTime: parsed.dueTime,
        estimate: parsed.estimate,
        repeat: parsed.repeat,
        source: docKey,
      });
      busy.delete(blockId);
      known.add(blockId);
      if (!task) return;
      if (block.props?.checked) await updateTask(task.id, { done: true });
      const still = editor.getBlock(blockId) as unknown as AnyBlock | undefined;
      if (!still) return;
      editor.replaceBlocks([still as never], [
        { type: 'task', props: { taskId: task.id }, children: (still.children ?? []) as never },
      ] as never);
    };

    return editor.onSelectionChange(() => {
      const id = editor.getTextCursorPosition().block.id;
      if (current && id !== current) void convert(current);
      current = id;
    });
  }, [editor, docKey, on]);
}

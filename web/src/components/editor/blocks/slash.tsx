import { insertOrUpdateBlockForSlashMenu } from '@blocknote/core';
import { SourceBlockWithPreviewExtension } from '@blocknote/core/extensions';
import { TextSelection } from '@tiptap/pm/state';
import type { DefaultReactSuggestionItem } from '@blocknote/react';
import {
  CalendarCheck,
  ListChecks,
  Columns2,
  Columns3,
  Globe,
  Info,
  ListTodo,
  Radical,
  Sigma,
  Workflow,
} from 'lucide-react';
import { isFeatureOn } from '@/lib/features';
import { today } from '@/lib/task-dates';
import type { Editor } from '@/components/editor/schema';
import { columnsBlock } from './columns';

// "/" menu items for Linkr's extra blocks, in the groups the standard items use.
export function extraSlashItems(editor: Editor): DefaultReactSuggestionItem[] {
  const insert = (block: object) => insertOrUpdateBlockForSlashMenu(editor, block as never);
  // Opens the source popup of a new maths or diagram block, ready to type.
  const insertSource = (type: 'math' | 'mermaid') => {
    const block = insert({ type });
    window.setTimeout(() => {
      editor.setTextCursorPosition(block, 'end');
      editor
        .getExtension(SourceBlockWithPreviewExtension)
        ?.store.setState((state) => ({ ...state, popupOpen: block.id }));
      editor.focus();
    }, 0);
  };
  const columns = (count: number) => {
    const block = insert(columnsBlock(count));
    const first = editor.getBlock(block.id)?.children[0]?.children[0];
    if (first) editor.setTextCursorPosition(first, 'start');
  };
  // Tasks, when To-do is on: a real task, and a day's tasks shown live.
  const tasks: DefaultReactSuggestionItem[] = isFeatureOn('todo')
    ? [
        {
          title: 'Task',
          subtext: 'A real task, in To-do too. Ticking it here ticks it there',
          aliases: ['task', 'todo', 'to-do', 'action', '[ ]'],
          group: 'Basic blocks',
          icon: <ListTodo size={18} />,
          onItemClick: () => insert({ type: 'task' }),
        },
        {
          title: 'Tasks due today',
          subtext: 'Today’s tasks from To-do, kept up to date',
          aliases: ['today', 'due', 'tasks', 'agenda', 'plan'],
          group: 'Basic blocks',
          icon: <CalendarCheck size={18} />,
          onItemClick: () => insert({ type: 'dueTasks', props: { date: today() } }),
        },
        {
          title: 'Tasks done today',
          subtext: 'What you finished today, filled in as you go',
          aliases: ['done', 'finished', 'log', 'completed', 'tasks'],
          group: 'Basic blocks',
          icon: <ListChecks size={18} />,
          onItemClick: () => insert({ type: 'doneTasks', props: { date: today() } }),
        },
      ]
    : [];
  return [
    ...tasks,
    {
      title: 'Callout',
      subtext: 'A coloured box for a note, tip or warning',
      aliases: ['callout', 'note', 'tip', 'warning', 'danger', 'info', 'alert', 'box'],
      group: 'Basic blocks',
      icon: <Info size={18} />,
      onItemClick: () => insert({ type: 'callout' }),
    },
    {
      title: '2 columns',
      subtext: 'Put blocks side by side',
      aliases: ['columns', 'two columns', 'side by side', 'layout'],
      group: 'Basic blocks',
      icon: <Columns2 size={18} />,
      onItemClick: () => columns(2),
    },
    {
      title: '3 columns',
      subtext: 'Three blocks side by side',
      aliases: ['columns', 'three columns', 'side by side', 'layout'],
      group: 'Basic blocks',
      icon: <Columns3 size={18} />,
      onItemClick: () => columns(3),
    },
    {
      title: 'Equation',
      subtext: 'Maths on its own line, written in LaTeX',
      aliases: ['math', 'maths', 'equation', 'latex', 'katex', 'formula', '$$'],
      group: 'Advanced',
      icon: <Radical size={18} />,
      onItemClick: () => insertSource('math'),
    },
    {
      title: 'Inline maths',
      subtext: 'Maths inside a line (or type $x^2$)',
      aliases: ['math', 'maths', 'inline', 'latex', 'formula', '$'],
      group: 'Advanced',
      icon: <Sigma size={18} />,
      onItemClick: () => {
        const view = editor.prosemirrorView;
        const type = view?.state.schema.nodes.math;
        if (!view || !type) return;
        // An empty maths node with the cursor inside it, which opens its source popup.
        const { from } = view.state.selection;
        const tr = view.state.tr.replaceSelectionWith(type.create(), false);
        tr.setSelection(TextSelection.create(tr.doc, from + 1));
        view.dispatch(tr);
        view.focus();
      },
    },
    {
      title: 'Mermaid diagram',
      subtext: 'Flowcharts, sequences and more, drawn from text',
      aliases: ['mermaid', 'diagram', 'flowchart', 'chart', 'graph', 'sequence'],
      group: 'Advanced',
      icon: <Workflow size={18} />,
      onItemClick: () => insertSource('mermaid'),
    },
    {
      title: 'Web page',
      subtext: 'Show a web page, or a card linking to it',
      aliases: ['web', 'embed', 'iframe', 'website', 'page', 'link card', 'bookmark'],
      group: 'Media',
      icon: <Globe size={18} />,
      onItemClick: () => insert({ type: 'webEmbed' }),
    },
  ];
}

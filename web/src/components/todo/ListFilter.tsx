import { Check, ChevronDown, Inbox } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { ListSwatch } from '@/components/todo/TaskParts';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ICONS, ICON_STROKE } from '@/lib/icons';
import { useStore } from '@/store/store';

// Pick one list, the inbox, or all of them: 'all', 'inbox' or a list's id.
export function ListFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const lists = useStore(
    useShallow((state) => Object.values(state.taskLists).sort((a, b) => (a.position < b.position ? -1 : 1)))
  );
  const current = lists.find((list) => list.id === value);
  const label = value === 'all' ? 'All lists' : value === 'inbox' ? 'Inbox' : (current?.title ?? 'All lists');
  const item = (id: string, text: string, icon: React.ReactNode) => (
    <DropdownMenuItem key={id} onSelect={() => onChange(id)}>
      {icon}
      <span className="truncate">{text}</span>
      {value === id && <Check className="ml-auto" />}
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="border-dashed">
          {current ? <ListSwatch color={current.color} /> : <ICONS.allTasks strokeWidth={ICON_STROKE} />}
          <span className="max-w-40 truncate">{label}</span>
          <ChevronDown className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-56 overflow-y-auto">
        {item('all', 'All lists', <ICONS.allTasks strokeWidth={ICON_STROKE} />)}
        {item('inbox', 'Inbox', <Inbox />)}
        {lists.length > 0 && <DropdownMenuSeparator />}
        {lists.map((list) => item(list.id, list.title, <ListSwatch color={list.color} className="mx-[3px]" />))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

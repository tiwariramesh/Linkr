import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { linkHandlers } from '@/lib/navigation';
import { cn } from '@/lib/utils';
import { setMobileNav } from '@/store/ui';

// A row in the sidebar: an icon, a label and an optional count, highlighted when its page is open.
export function NavItem({
  to,
  icon,
  label,
  count,
  end,
  dropRef,
  highlight,
  dropFolder,
}: {
  to: string;
  icon: ReactNode;
  label: string;
  count?: number;
  end?: boolean;
  dropRef?: (node: HTMLElement | null) => void;
  highlight?: boolean;
  // Files and links dragged in from outside the app land in this folder ('' = Inbox).
  dropFolder?: string;
}) {
  return (
    <NavLink
      ref={dropRef}
      to={to}
      end={end}
      data-drop-folder={dropFolder}
      {...linkHandlers(to, () => setMobileNav(false))}
      className={({ isActive }) =>
        cn(
          'data-[file-over]:bg-primary/10 data-[file-over]:ring-primary flex h-8 items-center gap-2 rounded-md px-2 text-sm transition-colors duration-(--duration-fast) data-[file-over]:ring-2 max-md:h-10',
          isActive ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium' : 'hover:bg-sidebar-accent/60',
          highlight && 'bg-primary/10 ring-primary/40 ring-1'
        )
      }
    >
      {icon}
      <span className="flex-1 truncate" title={label}>
        {label}
      </span>
      {count ? <span className="text-muted-foreground text-xs tabular-nums">{count}</span> : null}
    </NavLink>
  );
}

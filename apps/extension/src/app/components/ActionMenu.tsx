import type { ReactElement, ReactNode } from 'react';
import type { ListItem } from '@/lib/messages';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '@vaulty/ui/primitives/dropdown-menu';
import { actionsFor, type ActionId } from '../lib/actions';

interface Props {
  item: ListItem; onSite: boolean; open: boolean; onOpenChange: (open: boolean) => void;
  onRun: (id: ActionId, item: ListItem) => void; trigger: ReactElement; children: ReactNode;
}

export function ActionMenu({ item, onSite, open, onOpenChange, onRun, trigger, children }: Props) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger render={trigger}>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="w-[272px]">
        <p className="truncate px-2.5 pb-1 pt-0.5 text-xs text-muted-foreground">{item.name}</p>
        {actionsFor(item, onSite).map((a) => (
          <div key={a.id}>
            {a.id === 'edit' && <DropdownMenuSeparator />}
            <DropdownMenuItem variant={a.id === 'trash' ? 'destructive' : 'default'} onClick={() => onRun(a.id, item)}>
              <a.icon /><span className="whitespace-nowrap">{a.label}</span>{a.keys && <DropdownMenuShortcut className="tracking-normal">{a.keys}</DropdownMenuShortcut>}
            </DropdownMenuItem>
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

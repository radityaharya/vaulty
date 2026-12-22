import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowRight, Copy, CreditCard, Eye, Mail, Pencil, Star, Timer, Trash2, User, type LucideIcon } from 'lucide-react';
import { send, type ListItem, type TotpInfo } from '@/lib/messages';
import type { CipherView } from '@vaulty/core/vault/types';
import { toast, toastUndo } from '../components/toast';
import { useCopy } from './use-settings';

export type ActionId = 'fill' | 'open' | 'password' | 'username' | 'code' | 'number' | 'cvv' | 'email' | 'note' | 'edit' | 'favorite' | 'trash';
export interface Action { id: ActionId; label: string; icon: LucideIcon; keys?: string }

const mac = navigator.platform.startsWith('Mac');
export const MOD = mac ? '⌘' : 'Ctrl';
const key = (...k: string[]) => k.join(mac ? '' : '+');

/** Everything that can be done with an item. Menus, key hints and shortcuts all read this list. */
export function actionsFor(item: ListItem, onSite: boolean): Action[] {
  const open: Action = { id: 'open', label: 'Open', icon: Eye, keys: onSite ? key('Shift', '↵') : '↵' };
  if (item.deleted) return [open];
  const out: Action[] = onSite ? [{ id: 'fill', label: 'Fill', icon: ArrowRight, keys: '↵' }, open] : [open];
  if (item.type === 1) {
    out.push({ id: 'password', label: 'Copy password', icon: Copy, keys: key(MOD, 'C') });
    if (item.username) out.push({ id: 'username', label: 'Copy username', icon: User, keys: key(MOD, 'Shift', 'C') });
    if (item.hasTotp) out.push({ id: 'code', label: 'Copy one-time code', icon: Timer, keys: key(MOD, 'Alt', 'C') });
  } else if (item.type === 2) out.push({ id: 'note', label: 'Copy note', icon: Copy, keys: key(MOD, 'C') });
  else if (item.type === 3) {
    out.push({ id: 'number', label: 'Copy card number', icon: CreditCard, keys: key(MOD, 'C') });
    out.push({ id: 'cvv', label: 'Copy security code', icon: Copy, keys: key(MOD, 'Shift', 'C') });
  } else if (item.type === 4) out.push({ id: 'email', label: 'Copy email', icon: Mail, keys: key(MOD, 'C') });
  out.push(
    { id: 'edit', label: 'Edit', icon: Pencil },
    { id: 'favorite', label: item.favorite ? 'Remove from favorites' : 'Add to favorites', icon: Star },
    { id: 'trash', label: 'Move to trash', icon: Trash2 },
  );
  return out;
}

/** The copy action a key press asks for, if the item has one. */
export function copyKey(e: KeyboardEvent | React.KeyboardEvent, item: ListItem): ActionId | null {
  if (!(e.ctrlKey || e.metaKey) || e.code !== 'KeyC') return null;
  const want = key(MOD, ...(e.altKey ? ['Alt'] : e.shiftKey ? ['Shift'] : []), 'C');
  return actionsFor(item, false).find((a) => a.keys === want)?.id ?? null;
}

export async function fillOnSite(id: string) {
  try {
    await send({ t: 'fillTab', id });
    // The popup is in the way of the page it just filled; a side panel or tab stays open.
    if (chrome.extension.getViews({ type: 'popup' }).includes(window)) window.close();
    else toast('Filled');
  } catch (e) { toast(e instanceof Error ? e.message : 'Could not fill'); }
}

const VALUE: Partial<Record<ActionId, [label: string, read: (c: CipherView) => string | undefined]>> = {
  password: ['Password', (c) => c.login?.password],
  username: ['Username', (c) => c.login?.username],
  number: ['Card number', (c) => c.card?.number],
  cvv: ['Security code', (c) => c.card?.code],
  email: ['Email', (c) => c.identity?.email],
  note: ['Note', (c) => c.notes],
};

export function useItemActions() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const copy = useCopy();
  const open = (id: string) => void nav({ to: '/item/$id', params: { id } });

  async function run(id: ActionId, item: ListItem) {
    if (id === 'open') return open(item.id);
    if (id === 'edit') return void nav({ to: '/edit/$id', params: { id: item.id } });
    if (id === 'fill') return item.reprompt ? open(item.id) : fillOnSite(item.id);
    if (id === 'favorite') {
      await send({ t: 'setFavorite', id: item.id, favorite: !item.favorite });
      await qc.invalidateQueries();
      return toast(item.favorite ? 'Removed from favorites' : 'Added to favorites');
    }
    if (id === 'trash') {
      await send({ t: 'deleteCipher', id: item.id, permanent: false });
      await qc.invalidateQueries();
      return toastUndo('Moved to trash', async () => { await send({ t: 'restoreCipher', id: item.id }); await qc.invalidateQueries(); });
    }
    const c = await send<CipherView>({ t: 'cipher', id: item.id });
    if (c.needsPassword && id !== 'username') { open(item.id); return toast('This item asks for your master password'); }
    if (id === 'code') await copy((await send<TotpInfo>({ t: 'totp', id: item.id })).code, 'Code');
    else {
      const [label, read] = VALUE[id]!;
      const value = read(c);
      if (!value) return toast(`No ${label.toLowerCase()} saved`);
      await copy(value, label);
    }
    void send({ t: 'used', id: item.id }).catch(() => {});
  }
  return (id: ActionId, item: ListItem) => void run(id, item).catch((e: Error) => toast(e.message));
}

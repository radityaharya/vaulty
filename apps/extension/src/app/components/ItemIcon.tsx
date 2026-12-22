import { CipherType } from '@vaulty/core/vault/types';
import { useSiteIcon } from '../lib/site-icons';
import { ItemTile, type ItemType } from './vaulty/item-tile';

const KIND: Record<number, ItemType> = {
  [CipherType.Login]: 'login', [CipherType.SecureNote]: 'note', [CipherType.Card]: 'card',
  [CipherType.Identity]: 'identity', [CipherType.SshKey]: 'ssh',
};

export function ItemIcon({ type, name, hosts, size, emphasis, className }: { type: number; name: string; hosts?: string[]; size?: 'sm' | 'md' | 'lg'; emphasis?: boolean; className?: string }) {
  return <ItemTile type={KIND[type] ?? 'login'} name={name || '?'} icon={useSiteIcon(hosts)} size={size} emphasis={emphasis} className={className} />;
}

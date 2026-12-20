import { CipherType } from '@vaulty/core/vault/types';

export const typeLabel = (t: number) =>
  ({ [CipherType.Login]: 'Login', [CipherType.SecureNote]: 'Note', [CipherType.Card]: 'Card', [CipherType.Identity]: 'Identity', [CipherType.SshKey]: 'SSH key' })[t] ?? 'Item';

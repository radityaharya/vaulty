import { CipherType } from '@vaulty/core/vault/types';

export const typeLabel = (t: number) =>
  ({ [CipherType.Login]: 'Login', [CipherType.SecureNote]: 'Note', [CipherType.Card]: 'Card', [CipherType.Identity]: 'Identity', [CipherType.SshKey]: 'SSH key' })[t] ?? 'Item';

export const initials = (name: string) => (name.trim()[0] ?? '?').toUpperCase();

/** Deterministic hue so each item gets a stable tile colour. */
export function hue(name: string): number {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

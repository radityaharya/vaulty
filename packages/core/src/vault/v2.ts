/** What the server reports about an account's keys. Vaultwarden sends it at login, in the profile and with every sync. */
export interface AccountKeysInfo {
  privateKey?: string | null;
  accountKeys?: {
    signatureKeyPair?: unknown; securityState?: unknown;
    publicKeyEncryptionKeyPair?: { wrappedPrivateKey?: string | null } | null;
  } | null;
}

export class UnsupportedEncryptionError extends Error {
  constructor() {
    super('This account uses Bitwarden\'s new V2 encryption, which Vaulty can\'t read or write yet. Use the web vault or the official Bitwarden app for it.');
  }
}

const sealed = (data: unknown): boolean => {
  if (typeof data !== 'string') return !!data && typeof data === 'object' && 'format_version' in data;
  try { return 'format_version' in JSON.parse(data); } catch { return false; }
};

/** V2 accounts wrap their private key with a COSE key (type 7) and have a signing key. Their items may be one sealed block. */
export function usesV2(info: AccountKeysInfo | null | undefined, ciphers: { data?: unknown }[] = []): boolean {
  const k = info?.accountKeys;
  const wrapped = [info?.privateKey, k?.publicKeyEncryptionKeyPair?.wrappedPrivateKey];
  return !!k?.signatureKeyPair || !!k?.securityState || wrapped.some((w) => w?.startsWith('7.')) || ciphers.some((c) => sealed(c.data));
}

/** Vaulty only knows the older format. Anything it wrote to a V2 account would be damaged, so it stops here. */
export function refuseV2(info: AccountKeysInfo | null | undefined, ciphers?: { data?: unknown }[]): void {
  if (usesV2(info, ciphers)) throw new UnsupportedEncryptionError();
}

// Cipher encrypt/decrypt. All primitives come from the SDK (see ../crypto).
import { decryptString, encryptString, unwrapKey, uriChecksum, wrapKey, newCipherKey } from '../crypto';
import {
  CARD_KEYS, CipherType, IDENTITY_KEYS,
  type CipherView, type Fido2View, type WireCipher, type WireFido2, type WireField, type IdentityKey,
} from './types';

export interface KeyRing {
  userKey: Uint8Array;
  orgKeys: Map<string, Uint8Array>;
}

const dec = (v: string | null | undefined, key: Uint8Array): string =>
  v ? decryptString(v, key) : '';
const enc = (v: string | null | undefined, key: Uint8Array): string | null =>
  v ? encryptString(v, key) : null;

/** Key that wraps the cipher's own key (user key or org key). */
export function parentKey(ring: KeyRing, organizationId: string | null): Uint8Array {
  if (!organizationId) return ring.userKey;
  const k = ring.orgKeys.get(organizationId);
  if (!k) throw new Error(`Missing key for organization ${organizationId}`);
  return k;
}

/** Key used to encrypt the cipher's fields (its own key if present). */
export function itemKey(ring: KeyRing, c: Pick<WireCipher, 'key' | 'organizationId'>): Uint8Array {
  const parent = parentKey(ring, c.organizationId);
  return c.key ? unwrapKey(c.key, parent) : parent;
}

function decFido2(f: WireFido2, key: Uint8Array): Fido2View {
  return {
    credentialId: dec(f.credentialId, key),
    keyType: dec(f.keyType, key),
    keyAlgorithm: dec(f.keyAlgorithm, key),
    keyCurve: dec(f.keyCurve, key),
    keyValue: dec(f.keyValue, key),
    rpId: dec(f.rpId, key),
    rpName: dec(f.rpName, key),
    userHandle: dec(f.userHandle, key),
    userName: dec(f.userName, key),
    userDisplayName: dec(f.userDisplayName, key),
    counter: dec(f.counter, key),
    discoverable: dec(f.discoverable, key),
    creationDate: f.creationDate ?? '',
  };
}

const safeDec = (v: string, key: Uint8Array) => { try { return decryptString(v, key); } catch { return '[unreadable name]'; } };

export function decryptCipher(w: WireCipher, ring: KeyRing): CipherView {
  const base = {
    id: w.id,
    organizationId: w.organizationId ?? null,
    folderId: w.folderId ?? null,
    collectionIds: w.collectionIds ?? [],
    type: w.type as CipherType,
    favorite: !!w.favorite,
    reprompt: w.reprompt ?? 0,
    edit: w.edit ?? true,
    viewPassword: w.viewPassword ?? true,
    revisionDate: w.revisionDate,
    creationDate: w.creationDate,
    deletedDate: w.deletedDate ?? null,
  };
  try {
    const key = itemKey(ring, w);
    const view: CipherView = {
      ...base,
      name: dec(w.name, key),
      notes: dec(w.notes, key),
      fields: (w.fields ?? []).map((f) => ({
        name: dec(f.name, key), value: dec(f.value, key), type: f.type, linkedId: f.linkedId ?? null,
      })),
      passwordHistory: (w.passwordHistory ?? []).map((h) => ({
        password: dec(h.password, key), lastUsedDate: h.lastUsedDate,
      })),
      attachments: (w.attachments ?? []).map((a) => ({
        id: a.id,
        fileName: a.fileName ? safeDec(a.fileName, key) : 'attachment',
        size: Number(a.size ?? 0) || 0,
        sizeName: a.sizeName ?? '',
      })),
    };
    if (w.login) {
      view.login = {
        username: dec(w.login.username, key),
        password: dec(w.login.password, key),
        totp: dec(w.login.totp, key),
        uris: (w.login.uris ?? []).map((u) => ({ uri: dec(u.uri, key), match: u.match ?? null })),
        passwordRevisionDate: w.login.passwordRevisionDate ?? null,
        autofillOnPageLoad: w.login.autofillOnPageLoad ?? null,
        fido2Credentials: (w.login.fido2Credentials ?? []).map((f) => decFido2(f, key)),
      };
    }
    if (w.card) {
      view.card = Object.fromEntries(CARD_KEYS.map((k) => [k, dec(w.card![k], key)])) as CipherView['card'];
    }
    if (w.identity) {
      view.identity = Object.fromEntries(
        IDENTITY_KEYS.map((k) => [k, dec(w.identity![k], key)]),
      ) as Record<IdentityKey, string>;
    }
    if (w.sshKey) {
      view.sshKey = {
        privateKey: dec(w.sshKey.privateKey, key),
        publicKey: dec(w.sshKey.publicKey, key),
        keyFingerprint: dec(w.sshKey.keyFingerprint, key),
      };
    }
    return view;
  } catch (e) {
    return { ...base, name: '[decryption failed]', notes: '', fields: [], passwordHistory: [], attachments: [], decryptError: true };
  }
}

/**
 * Encrypt a view back to wire form. New ciphers always get their own cipher key
 * (as the official clients do); existing ones keep theirs, along with any
 * server fields this client does not know about.
 */
export async function encryptCipher(
  v: CipherView,
  ring: KeyRing,
  existing?: Pick<WireCipher, 'key'> & Partial<WireCipher>,
  userId?: string,
): Promise<WireCipher> {
  const parent = parentKey(ring, v.organizationId);
  let wrapped: string | null = existing?.key ?? null;
  let key = parent;
  if (wrapped) key = unwrapKey(wrapped, parent);
  else if (!existing) {
    const ck = newCipherKey();
    wrapped = wrapKey(ck, parent);
    key = ck;
  }

  const out: WireCipher = {
    ...existing,
    id: v.id,
    organizationId: v.organizationId,
    folderId: v.folderId,
    type: v.type,
    name: enc(v.name, key),
    notes: enc(v.notes, key),
    favorite: v.favorite,
    reprompt: v.reprompt,
    key: wrapped,
    encryptedFor: userId ?? null,
    edit: v.edit,
    viewPassword: v.viewPassword,
    revisionDate: v.revisionDate,
    creationDate: v.creationDate,
    deletedDate: v.deletedDate,
    collectionIds: v.collectionIds,
    login: null, card: null, identity: null, secureNote: null, sshKey: null,
    // Boolean custom fields store "true"/"false" encrypted like the rest
    fields: v.fields.map((f): WireField => ({
      name: enc(f.name, key), value: enc(f.value, key), type: f.type, linkedId: f.linkedId ?? null,
    })),
    passwordHistory: v.passwordHistory.map((h) => ({ password: enc(h.password, key), lastUsedDate: h.lastUsedDate })),
  };

  if (v.type === CipherType.Login && v.login) {
    const l = v.login;
    out.login = {
      ...existing?.login,
      username: enc(l.username, key),
      password: enc(l.password, key),
      totp: enc(l.totp, key),
      passwordRevisionDate: l.passwordRevisionDate,
      autofillOnPageLoad: l.autofillOnPageLoad,
      uris: await Promise.all(l.uris.filter((u) => u.uri).map(async (u) => ({ uri: enc(u.uri, key), match: u.match, uriChecksum: enc(await uriChecksum(u.uri), key) }))),
      fido2Credentials: l.fido2Credentials.length
        ? l.fido2Credentials.map((f): WireFido2 => ({
            credentialId: enc(f.credentialId, key), keyType: enc(f.keyType, key),
            keyAlgorithm: enc(f.keyAlgorithm, key), keyCurve: enc(f.keyCurve, key),
            keyValue: enc(f.keyValue, key), rpId: enc(f.rpId, key), rpName: enc(f.rpName, key),
            userHandle: enc(f.userHandle, key), userName: enc(f.userName, key),
            userDisplayName: enc(f.userDisplayName, key), counter: enc(f.counter, key),
            discoverable: enc(f.discoverable, key), creationDate: f.creationDate,
          }))
        : null,
    };
  } else if (v.type === CipherType.SecureNote) {
    out.secureNote = { type: 0 };
  } else if (v.type === CipherType.Card && v.card) {
    out.card = Object.fromEntries(CARD_KEYS.map((k) => [k, enc(v.card![k], key)])) as WireCipher['card'];
  } else if (v.type === CipherType.Identity && v.identity) {
    out.identity = Object.fromEntries(
      IDENTITY_KEYS.map((k) => [k, enc(v.identity![k], key)]),
    ) as WireCipher['identity'];
  } else if (v.type === CipherType.SshKey && v.sshKey) {
    out.sshKey = {
      privateKey: enc(v.sshKey.privateKey, key),
      publicKey: enc(v.sshKey.publicKey, key),
      keyFingerprint: enc(v.sshKey.keyFingerprint, key),
    };
  }
  return out;
}

/** Items with their own key whose URIs lack a checksum: other Bitwarden clients would show them without websites. */
export const needsUriRepair = (w: WireCipher): boolean =>
  !!w.key && !!w.login?.uris?.some((u) => u.uri && !u.uriChecksum);

/** Adds the missing checksums and leaves every other encrypted value as it is. */
export async function repairUris(w: WireCipher, ring: KeyRing): Promise<WireCipher> {
  if (!needsUriRepair(w)) return w;
  const key = itemKey(ring, w);
  const uris = await Promise.all(w.login!.uris!.map(async (u) =>
    u.uri && !u.uriChecksum ? { ...u, uriChecksum: enc(await uriChecksum(decryptString(u.uri, key)), key) } : u));
  return { ...w, login: { ...w.login!, uris } };
}

export const decryptName = (enc: string | null, key: Uint8Array): string => dec(enc, key);
export const encryptName = (plain: string, key: Uint8Array): string => encryptString(plain, key);

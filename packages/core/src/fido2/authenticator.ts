/*
 * Part of Vaulty, GPL-3.0-only.
 * The credential format (GUID credential ids, PKCS#8 keyValue, synced-passkey flags, "none" attestation) follows what
 * Bitwarden clients write, so passkeys stay interoperable. Adapted from the design of
 * libs/common/src/platform/services/fido2/fido2-authenticator.service.ts (GPL-3.0) in bitwarden/clients.
 *
 * Key generation and signing use the platform WebCrypto (ECDSA P-256): the Bitwarden SDK exposes no ES256 signer.
 */
import { fromB64, toB64Url } from '../b64';
import type { Fido2View } from '../vault/types';
import { cbor } from './cbor';

const te = new TextEncoder();
const sha256 = async (d: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', d as BufferSource));
const concat = (...p: Uint8Array[]) => {
  const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of p) { out.set(x, o); o += x.length; }
  return out;
};

/** UP | BE | BS: a user was present; the credential is backup-eligible and synced. */
const FLAGS_BASE = 0x01 | 0x08 | 0x10;
/** Set only when the master password was checked for this request. */
const FLAG_UV = 0x04;
const FLAG_AT = 0x40;
const ES256 = -7;

export function guidToBytes(guid: string): Uint8Array {
  const hex = guid.replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new Error('not a GUID');
  return Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16)));
}
export function bytesToGuid(b: Uint8Array): string {
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const isGuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** The raw credential id as the relying party sees it (base64url). Ids that are not GUIDs are stored with a "b64." prefix. */
export const credentialIdToWire = (stored: string) => toB64Url(isGuid(stored) ? guidToBytes(stored) : fromB64(stored.replace(/^b64\./, '')));

function rawToDer(sig: Uint8Array): Uint8Array {
  const int = (b: Uint8Array) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    let v = b.subarray(i);
    if (v[0]! & 0x80) v = concat(Uint8Array.of(0), v);
    return concat(Uint8Array.of(0x02, v.length), v);
  };
  const body = concat(int(sig.subarray(0, 32)), int(sig.subarray(32, 64)));
  return concat(Uint8Array.of(0x30, body.length), body);
}

const clientData = (type: 'webauthn.create' | 'webauthn.get', challenge: string, origin: string) =>
  te.encode(JSON.stringify({ type, challenge, origin, crossOrigin: false }));

export interface CreateParams {
  rpId: string; rpName: string; origin: string; challenge: string;
  user: { id: string; name: string; displayName: string };
  discoverable: boolean;
  userVerified: boolean;
}
export interface CreateResult {
  credentialId: string; clientDataJSON: string; attestationObject: string; authData: string;
  publicKey: string; publicKeyAlgorithm: number; transports: string[];
}

export async function createPasskey(p: CreateParams): Promise<{ credential: Fido2View; result: CreateResult }> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const x = fromB64(jwk.x!), y = fromB64(jwk.y!);

  const guid = crypto.randomUUID();
  const credId = guidToBytes(guid);
  const cose = cbor.map([[1, 2], [3, ES256], [-1, 1], [-2, x], [-3, y]]);
  const authData = concat(
    await sha256(te.encode(p.rpId)),
    Uint8Array.of(FLAGS_BASE | FLAG_AT | (p.userVerified ? FLAG_UV : 0)),
    new Uint8Array(4), // signature counter: 0 for synced credentials
    new Uint8Array(16), // AAGUID: none, we do not attest
    Uint8Array.of(credId.length >> 8, credId.length & 0xff), credId, cose,
  );
  const attestation = cbor.map([['fmt', 'none'], ['attStmt', cbor.nested(cbor.map([]))], ['authData', authData]]);

  return {
    credential: {
      credentialId: guid, keyType: 'public-key', keyAlgorithm: 'ECDSA', keyCurve: 'P-256', keyValue: toB64Url(pkcs8),
      rpId: p.rpId, rpName: p.rpName, userHandle: p.user.id, userName: p.user.name, userDisplayName: p.user.displayName,
      counter: '0', discoverable: String(p.discoverable), creationDate: new Date().toISOString(),
    },
    result: {
      credentialId: toB64Url(credId),
      clientDataJSON: toB64Url(clientData('webauthn.create', p.challenge, p.origin)),
      attestationObject: toB64Url(attestation),
      authData: toB64Url(authData),
      publicKey: toB64Url(spki),
      publicKeyAlgorithm: ES256,
      transports: ['internal'],
    },
  };
}

export interface AssertParams { credential: Fido2View; rpId: string; origin: string; challenge: string; userVerified: boolean }
export interface AssertResult { credentialId: string; clientDataJSON: string; authenticatorData: string; signature: string; userHandle: string }

export async function assertPasskey(p: AssertParams): Promise<AssertResult> {
  if (p.credential.keyAlgorithm !== 'ECDSA' || p.credential.keyCurve !== 'P-256') throw new Error('Unsupported passkey algorithm');
  const key = await crypto.subtle.importKey('pkcs8', fromB64(p.credential.keyValue) as BufferSource, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const cd = clientData('webauthn.get', p.challenge, p.origin);
  const authData = concat(await sha256(te.encode(p.rpId)), Uint8Array.of(FLAGS_BASE | (p.userVerified ? FLAG_UV : 0)), new Uint8Array(4));
  const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, concat(authData, await sha256(cd)) as BufferSource));
  return {
    credentialId: credentialIdToWire(p.credential.credentialId),
    clientDataJSON: toB64Url(cd),
    authenticatorData: toB64Url(authData),
    signature: toB64Url(rawToDer(raw)),
    userHandle: p.credential.userHandle,
  };
}

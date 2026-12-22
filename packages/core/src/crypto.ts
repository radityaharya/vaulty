// Thin wrappers over the Bitwarden SDK's PureCrypto (WASM). The only primitive
// done outside the SDK is the 1-iteration PBKDF2 server auth hash (WebCrypto).
import { PureCrypto, type Kdf } from '@bitwarden/sdk-internal';
import { fromB64, toB64, utf8 } from './b64';

export type { Kdf };

export interface KdfConfig {
  type: 0 | 1; // 0 = PBKDF2-SHA256, 1 = Argon2id
  iterations: number;
  memory?: number | null; // MiB
  parallelism?: number | null;
}

export function toSdkKdf(k: KdfConfig): Kdf {
  return k.type === 1
    ? { argon2id: { iterations: k.iterations, memory: k.memory ?? 64, parallelism: k.parallelism ?? 4 } }
    : { pBKDF2: { iterations: k.iterations } };
}

/** Encrypted next to each URI. Bitwarden clients drop URIs of items with their own key when it is missing or wrong. */
export async function uriChecksum(uri: string): Promise<string> {
  return toB64(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(uri) as BufferSource)));
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function deriveMasterKey(password: string, email: string, kdf: KdfConfig): Uint8Array {
  return PureCrypto.derive_kdf_material(utf8(password), utf8(normalizeEmail(email)), toSdkKdf(kdf));
}

export async function serverAuthHash(masterKey: Uint8Array, password: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', masterKey as BufferSource, 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: utf8(password) as BufferSource, iterations: 1 },
    key,
    256,
  );
  return toB64(new Uint8Array(bits));
}

/** Throws if the password is wrong (MAC failure). */
export function unlockUserKey(encUserKey: string, password: string, email: string, kdf: KdfConfig): Uint8Array {
  return PureCrypto.decrypt_user_key_with_master_password(encUserKey, password, normalizeEmail(email), toSdkKdf(kdf));
}

export const decryptString = (enc: string, key: Uint8Array): string => PureCrypto.symmetric_decrypt_string(enc, key);
export const encryptString = (plain: string, key: Uint8Array): string => PureCrypto.symmetric_encrypt_string(plain, key);
export const unwrapKey = (wrapped: string, key: Uint8Array): Uint8Array => PureCrypto.unwrap_symmetric_key(wrapped, key);

export function newCipherKey(): Uint8Array {
  return PureCrypto.make_user_key_aes256_cbc_hmac();
}

export const wrapKey = (key: Uint8Array, wrappingKey: Uint8Array): string =>
  PureCrypto.wrap_symmetric_key(key, wrappingKey);

/** Decrypts the user's RSA private key (PKCS8) with the user key. */
export function decryptPrivateKey(encPrivateKey: string, userKey: Uint8Array): Uint8Array {
  return PureCrypto.unwrap_public_key_encryption_private_key(encPrivateKey, userKey);
}

/** Org keys arrive as RSA-OAEP(SHA1) EncStrings: "4.<b64>" (type 3/4/5/6 prefixes also seen). */
export function decryptOrgKey(encOrgKey: string, privateKey: Uint8Array): Uint8Array {
  const body = encOrgKey.includes('.') ? encOrgKey.slice(encOrgKey.indexOf('.') + 1) : encOrgKey;
  return PureCrypto.rsa_decrypt_data(fromB64(body.split('|')[0]!), privateKey);
}

/** Attachment bytes are encrypted with their own key, which is wrapped by the item key (SDK file-data format). */
export const encryptFileData = (plain: Uint8Array, key: Uint8Array): Uint8Array => PureCrypto.symmetric_encrypt_filedata(plain, key);
export const decryptFileData = (enc: Uint8Array, key: Uint8Array): Uint8Array => PureCrypto.symmetric_decrypt_filedata(enc, key);

export const newGuid = (): string => PureCrypto.new_guid();

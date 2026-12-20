import { PureCrypto } from '@bitwarden/sdk-internal';
const k = PureCrypto.make_user_key_aes256_cbc_hmac();
console.log('keylen', k.length);
const e = PureCrypto.symmetric_encrypt_string('hello', k);
console.log(e.slice(0, 12), PureCrypto.symmetric_decrypt_string(e, k));
const ck = PureCrypto.make_user_key_aes256_cbc_hmac();
const w = PureCrypto.wrap_symmetric_key(ck, k);
console.log('wrapped', w.slice(0, 10), PureCrypto.unwrap_symmetric_key(w, k).length);

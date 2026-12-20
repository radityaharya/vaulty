import { loadSdk } from '@/lib/sdk/wasm';
import { PureCrypto } from '@bitwarden/sdk-internal';

export default defineBackground(() => {
  (async () => {
    const t0 = performance.now();
    await loadSdk();
    const t1 = performance.now();
    const kdf = { pBKDF2: { iterations: 600000 } };
    const key = PureCrypto.derive_kdf_material(new TextEncoder().encode('pw'), new TextEncoder().encode('a@b.c'), kdf);
    (globalThis as any).__wasmResult = { ok: true, loadMs: Math.round(t1 - t0), kdfMs: Math.round(performance.now() - t1), keyLen: key.length };
    console.log('[vaulty] wasm ok', (globalThis as any).__wasmResult);
  })().catch((e) => { (globalThis as any).__wasmResult = { ok: false, error: String(e) }; console.error('[vaulty] wasm FAILED', e); });
});

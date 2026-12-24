import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const WASM_FILES = ['bitwarden_wasm_internal_bg.wasm', 'bitwarden_wasm_internal_bg.mvp.wasm'];

/** Copies the SDK wasm into `<publicDir>/sdk/` so the app serves it as a real file (see src/sdk/wasm.ts). */
export function copySdkWasm(publicDir: string): void {
  const pkgDir = dirname(createRequire(import.meta.url).resolve('@bitwarden/sdk-internal/package.json'));
  const out = join(publicDir, 'sdk');
  mkdirSync(out, { recursive: true });
  for (const f of WASM_FILES) {
    const from = join(pkgDir, f), to = join(out, f);
    // The dev server watches this folder and reads the config again on a reload, so an unneeded copy would loop.
    const have = statSync(to, { throwIfNoEntry: false }), want = statSync(from);
    if (have?.size !== want.size || have.mtimeMs < want.mtimeMs) copyFileSync(from, to);
  }
}

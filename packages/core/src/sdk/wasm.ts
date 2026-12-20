/// <reference path="./shims.d.ts" />
// Manual instantiation of the Bitwarden SDK wasm (no bundler wasm plugin).
// The .wasm imports exactly one module, "./bitwarden_wasm_internal_bg.js".
import * as bg from '@bitwarden/sdk-internal/bitwarden_wasm_internal_bg.js';
import { init } from '@bitwarden/sdk-internal/index.js';

// Smallest module using a SIMD opcode (same probe Bitwarden uses).
const SIMD_PROBE = Uint8Array.of(
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b,
  0x03, 0x02, 0x01, 0x00, 0x0a, 0x0a, 0x01, 0x08, 0x00, 0x41, 0x00, 0xfd, 0x0f, 0xfd, 0x62, 0x0b,
);

function simdSupported(): boolean {
  try {
    return new WebAssembly.Instance(new WebAssembly.Module(SIMD_PROBE)) instanceof WebAssembly.Instance;
  } catch {
    return false;
  }
}

let baseUrl: string | undefined;

/** Where the `sdk/*.wasm` files are served from. Defaults to the extension root, or "/" on the web. */
export function configureSdk(opts: { baseUrl: string }) {
  baseUrl = opts.baseUrl.replace(/\/?$/, '/');
}

function wasmUrl(file: string): string {
  const rt = (globalThis as { chrome?: { runtime?: { getURL?: (p: string) => string } } }).chrome?.runtime;
  if (baseUrl) return `${baseUrl}sdk/${file}`;
  return rt?.getURL ? rt.getURL(`/sdk/${file}`) : `/sdk/${file}`;
}

let ready: Promise<void> | null = null;

export function loadSdk(): Promise<void> {
  ready ??= (async () => {
    const url = wasmUrl(simdSupported() ? 'bitwarden_wasm_internal_bg.wasm' : 'bitwarden_wasm_internal_bg.mvp.wasm');
    const res = await fetch(url);
    const bytes = await res.arrayBuffer();
    const { instance } = await WebAssembly.instantiate(bytes, {
      './bitwarden_wasm_internal_bg.js': bg as unknown as WebAssembly.ModuleImports,
    });
    init(instance.exports);
    (instance.exports as { __wbindgen_start?: () => void }).__wbindgen_start?.();
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

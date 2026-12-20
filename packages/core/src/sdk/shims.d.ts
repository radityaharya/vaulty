declare module '@bitwarden/sdk-internal/index.js' {
  export function init(wasmExports: WebAssembly.Exports): void;
}
declare module '@bitwarden/sdk-internal/bitwarden_wasm_internal_bg.js' {
  const bg: Record<string, unknown>;
  export = bg;
}

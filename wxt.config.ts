import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';
import { copyFileSync, mkdirSync } from 'node:fs';

// Ship the SDK wasm as real files (fetched + instantiated manually at runtime).
mkdirSync('public/sdk', { recursive: true });
for (const f of ['bitwarden_wasm_internal_bg.wasm', 'bitwarden_wasm_internal_bg.mvp.wasm']) {
  copyFileSync(`node_modules/@bitwarden/sdk-internal/${f}`, `public/sdk/${f}`);
}

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: 'Vaulty',
    description: 'A fast, lean Vaultwarden client.',
    minimum_chrome_version: '116',
    permissions: ['storage', 'alarms', 'idle', 'contextMenus', 'clipboardWrite', 'sidePanel', 'activeTab', 'scripting', 'offscreen'],
    host_permissions: ['<all_urls>'],
    content_security_policy: {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
    },
  },
});

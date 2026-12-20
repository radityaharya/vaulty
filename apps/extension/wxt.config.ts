import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';
import { copySdkWasm } from '@vaulty/core/vite';

copySdkWasm('public');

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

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
    action: { default_title: 'Vaulty' },
    side_panel: { default_path: 'sidepanel.html' },
    commands: {
      'open-side-panel': { suggested_key: { default: 'Alt+Shift+V' }, description: 'Open Vaulty in the side panel' },
      autofill: { suggested_key: { default: 'Ctrl+Shift+L' }, description: 'Fill the focused field with Vaulty' },
      _execute_action: { suggested_key: { default: 'Alt+Shift+L' }, description: 'Open Vaulty' },
    },
    permissions: ['storage', 'alarms', 'idle', 'contextMenus', 'clipboardWrite', 'sidePanel', 'activeTab', 'scripting', 'offscreen'],
    host_permissions: ['<all_urls>'],
    web_accessible_resources: [{ resources: ['fonts/instrument-sans-*.woff2', 'fonts/bricolage-grotesque.woff2', 'fonts/jetbrains-mono-*.woff2'], matches: ['<all_urls>'] }],
    content_security_policy: {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
    },
  },
});

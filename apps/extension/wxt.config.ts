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
  manifest: ({ command }) => ({
    name: command === 'serve' ? 'Vaulty Dev' : 'Vaulty',
    description: 'A fast, lean Vaultwarden client.',
    minimum_chrome_version: '116',
    action: { default_title: 'Vaulty' },
    side_panel: { default_path: 'sidepanel.html' },
    commands: {
      'open-side-panel': { suggested_key: { default: 'Alt+Shift+V' }, description: 'Open Vaulty in the side panel' },
      autofill: { suggested_key: { default: 'Ctrl+Shift+L' }, description: 'Fill the focused field with Vaulty' },
      _execute_action: { suggested_key: { default: 'Alt+Shift+L' }, description: 'Open Vaulty' },
    },
    permissions: ['storage', 'alarms', 'idle', 'contextMenus', 'clipboardWrite', 'sidePanel', 'offscreen', 'webNavigation'],
    host_permissions: ['http://*/*', 'https://*/*'],
    web_accessible_resources: [{ resources: ['fonts/instrument-sans-*.woff2', 'fonts/bricolage-grotesque.woff2', 'fonts/jetbrains-mono-*.woff2'], matches: ['http://*/*', 'https://*/*'] },
      // The passkey card is this page in a frame. Without the id of a running request it shows nothing.
      { resources: ['passkey.html'], matches: ['http://*/*', 'https://*/*'] }],
    content_security_policy: {
      // Hot reload needs a WebSocket to the dev server. Builds do not allow it.
      extension_pages: `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https: http:${command === 'serve' ? " ws://localhost:*; font-src 'self' http://localhost:*" : ''}; frame-src https: http:; object-src 'none'; base-uri 'none'; form-action 'none'`,
    },
  }),
});

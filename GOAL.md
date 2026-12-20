# Goal

Ship **Vaulty**: a beautiful, fast, fully featured Chrome (MV3) client for Vaultwarden. It should look and feel like 1Password's extension (lean, Linear/Vercel-fresh, keyboard-first) and be a complete replacement for the official Bitwarden extension on a self-hosted server.

Done means every box below is checked, with evidence (test output or screenshots), not just code written.

## Principles
- Crypto is done by the Bitwarden SDK (WASM). No hand-rolled crypto.
- Nothing secret on disk: no master password, no decrypted data. The user key lives only in service-worker memory and/or `chrome.storage.session`.
- Content scripts reach the background only through validated messages. A page never sees secrets except the value being filled.
- shadcn/ui on **Base UI** only (no `@radix-ui/*`). One token set in `theme.css`, light and dark, Geist fonts, lucide icons.
- Be honest about what was and wasn't tested against a live server.

## Milestones

### 1. Core: wasm, crypto, API, auth
- [x] Bitwarden SDK wasm instantiates in the MV3 service worker (verified headless)
- [x] Local Vaultwarden in Docker and a seeded test account with TOTP 2FA
- [x] API client: prelogin, token (password and refresh), sync, with the `Bitwarden-Client-*` headers (prelogin/token/sync e2e-tested; refresh-token path written, not yet exercised)
- [ ] Login with 2FA: authenticator (e2e-tested), remember-device token (written, untested); email/yubikey/duo/webauthn/recovery code: plumbing only, no UI, untested
- [x] Lock and unlock, logout (e2e-tested); lock-timeout alarm arming verified, actual firing and idle-lock not yet observed
- [x] Sync and decrypt the vault: user key + per-cipher keys + legacy items verified on 5 seeded items; org keys written but untested (no org on test server)

### 2. UI shell: popup and side panel
- [ ] Shared React app and routes for popup (~400px) and side panel (same components)
- [ ] Theme tokens, light and dark, system plus manual override
- [ ] Vault list with Fuse.js search, cmd-k style, arrow navigation, skeletons, no layout shift
- [ ] Item detail for login, note, card, identity and SSH key, with copy buttons and clipboard auto-clear
- [ ] Side panel setting (popup or side panel), live lock/unlock/sync state, shortcut and context-menu entry

### 3. Editing, generator, TOTP
- [x] Create, edit, trash, restore, permanent-delete for logins and notes; folder create/rename/delete; favorites. Verified against a real server by `scripts/e2e-m3.ts` (43 checks, each write re-read after a fresh sync). Card/identity editors exist but are not e2e-tested.
- [ ] Orgs and collections: list/scope UI only. Org create/share/collection assignment is untested (no org on the test server)
- [x] Password history (old password recorded on edit, shown in detail; e2e-m3)
- [x] Password and passphrase generator via SDK `GeneratorClient`; `scripts/test-core.ts` (13 checks) plus UI checks in e2e-m3
- [x] TOTP with live countdown ring; code matches an independent node:crypto RFC 6238 generator (600 samples in test-core, live UI and rollover in e2e-m3)
- [ ] Steam TOTP: renders, and the code format is checked, but there is no independent Steam implementation yet

### 4. Page integration
- [x] Content script via WXT `createShadowRootUi` (closed shadow root): inline autofill menu (keyboard + mouse), in-page TOTP, generate-password, save/update prompt. `scripts/e2e-m4.ts` (29 checks) and `scripts/e2e-m4b.ts` (20 checks) run against the real server and four local sites; TOTP is compared with the independent generator.
- [ ] Context-menu entries ("Fill with Vaulty", "Generate password") and the Ctrl+Shift+L shortcut are registered and wired to the content script, but **not exercised**: headless puppeteer cannot click the native context menu or send extension commands.
- [x] Shadow-DOM hardening: no `@property` or `rem` in the shipped content CSS (grep-checked), px sizing, plain-CSS component set with `all: initial`, DOM built without innerHTML (Trusted Types safe), host element pinned with inline `!important` and shown in the top layer (`popover`) so page `filter`/`transform` rules cannot touch it. Base UI portals are N/A: the content UI deliberately does not use Base UI.
- [x] Menu looks identical on 4 sites (normal, hostile global CSS, 10px root, 26px root): computed metrics equal and the menu interior is byte-identical in screenshots. Screenshots: `docs/screenshots/12-inline-menu-*.png`, `13-save-prompt-hostile.png`.
- [ ] Not tested: iframes (`allFrames` is on, but only top-frame pages were tested), sites with a strict CSP or Trusted Types enforced, shadow-DOM login forms on the host page, multi-step logins where the username and password are on different pages.

### 5. Passkeys
- [x] MAIN-world script (`passkey-main.content.ts`) overrides `navigator.credentials.create/get`; an isolated relay forwards validated messages (`parsePkCreate`/`parsePkGet`). The background takes the origin from `sender.url`, rejects an rpId that is not the host or a registrable parent, only handles https or localhost top frames, and falls back to the browser when the setting is off, the vault is logged out, or the user picks "Use another method".
- [x] Credentials are stored on `login.fido2Credentials` in the Bitwarden field format (GUID id, PKCS#8 `keyValue`, ECDSA/P-256) and survive sync and edits. Approval window (`passkey.html`) handles create (choose an existing login or create one), select, unlock, cancel, window close and AbortSignal. Passkeys are listed in the Detail view.
- [x] Works on **webauthn.io** (the real site): registration, then "You're logged in!" (`scripts/e2e-m5-web.ts`, 9 checks). Also `scripts/e2e-m5.ts` (25 checks) against a local relying party that verifies attestation and assertion server-side with `@simplewebauthn/server`, and `scripts/test-fido2.ts` (8 checks, including 200 consecutive signatures). Screenshots: `docs/screenshots/14`–`21`.
- Honest notes: the SDK has no ES256 signer, so P-256 keygen and signing use platform WebCrypto (the Bitwarden clients do the same); this is the one place crypto is not through the SDK WASM. Attestation is `none` and the credential is a synced one (BE/BS flags, counter 0). Not tested: passkeys.dev, conditional UI (stays with Chrome), iframes (fall back to Chrome), a hardware key, ES256-less relying parties (fall back), a user-verification prompt (approval counts as UV).

### 6. Polish
- [x] Options page (`options.html`, opens in a tab): server URL (validated: https, or http for localhost; locked while logged in; enforced in the background, not just the UI), lock timeout, idle lock, clipboard clearing, autofill/save/passkey switches, theme, toolbar surface, shortcuts read from `chrome.commands`. `scripts/e2e-m6.ts` (36 checks) clicks every control and reads the stored setting back. Screenshots `22-options-{light,dark}.png`.
- [x] Real icons: own vector mark (`public/icon.svg`), PNGs rendered by `scripts/make-icons.ts`; the WXT placeholder is removed. Login, 2FA and Unlock share one `AuthShell`, screenshots retaken (`01`, `02`, `05`, `06`, `23`).
- [x] The lock-timeout alarm is exercised for real: a 6 s timeout locks the vault, `touch` restarts the countdown, and `userKey` is gone from `storage.session` afterwards.
- [x] A11y spot checks: every switch, radio and auth control has an accessible name (asserted); keyboard operation of switches; `prefers-reduced-motion` disables the fade-in; keyboard-first lists and the approval window.
- [ ] Not done / not verified: a full screen-reader pass, a contrast audit, empty/error states beyond the vault list and inline errors, idle lock (`chrome.idle` cannot be triggered headless), the real toolbar click and side-panel host.
- [ ] Stretch, only if time allows: Sends, attachments, SSO, login with device

## Acceptance criteria
- [ ] `bun install && bun run build` and `bun run compile` are clean
- [ ] Extension loads unpacked in Chrome with no console errors
- [ ] Real login with TOTP 2FA against the local Vaultwarden, then sync and decrypt
- [ ] Create, edit and delete a login, folder and note against the server
- [ ] Unlock after lock works; lock timeout works
- [ ] Screenshots shown: popup (light and dark), side panel, inline menu, passkey prompt
- [ ] No `@radix-ui/*` in `package.json`; GPL-3.0 `LICENSE` present

## Working rules
- Source of truth: `/home/radityaharya/projects/vaulty` (git). Commit at each milestone.
- Bun only. Chrome only. Never modify `/mnt/v/_ref/bitwarden-clients`.
- Monorepo: `apps/extension`, `packages/core` (platform-agnostic), `packages/ui`. Reference clone: `~/projects/_ref/bitwarden-clients` (GPL-3.0; adapt with a header note, see NOTICE.md).
- Test server: `docker start vw-test` (localhost:8080, created with raised login rate limits; see README). Test credentials are in `scripts/.seed.json` (gitignored).


### Attachments (stretch, done)
- [x] Upload, download and delete attachments on any item. Bytes are encrypted with a per-attachment key through the SDK's `symmetric_encrypt_filedata`, and that key is wrapped by the item key. Uses the `attachment/v2` direct-upload flow, and the bearer token is never sent to a different origin on download. `scripts/e2e-m7.ts` (27 checks) covers: UI upload with a unicode name, the server holding an EncString name and ciphertext bytes (plaintext marker absent), download through Chrome with a sha256 match, a 2 MiB random binary round trip, survival across resync and item edit, UI removal confirmed server-side, and the guards (size, name, trash, unknown ids). Screenshot `24-attachments.png`.
- [ ] Not verified: Azure/cloud upload type (Vaultwarden only uses direct), files near the 25 MB cap, attachments on org items, and a progress bar for big uploads.

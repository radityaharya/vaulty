<p align="center"><img src="apps/extension/public/icon/128.png" width="96" height="96" alt="Vaulty"></p>

<h1 align="center">Vaulty</h1>

A Chrome extension (Manifest V3) for [Vaultwarden](https://github.com/dani-garcia/vaultwarden). It logs in, syncs, decrypts and autofills your vault, creates and uses passkeys, and has no remote code.

## Features

- Login with email and master password, and two-step verification: authenticator app, email, YubiKey OTP, Duo, security key (WebAuthn), recovery code, remember this device
- Vault: logins, cards, secure notes, identities and SSH keys; folders; favorites; trash; attachments; search; password history
- One-time codes (TOTP and Steam) with a countdown
- Autofill: inline menu in login fields, save and update prompts, generated passwords, one-time codes
- Passkeys: create and sign in, stored in your vault
- Health: password strength, reuse and (opt-in) breach check
- Password and passphrase generator
- Popup (one or two panes), side panel, options page; light and dark themes
- Locks on a timeout and when the browser goes idle

Not built: SSO, Sends, organization and collection management, passkey/Windows Hello login to the account itself.

## Security model

- The master password and decrypted data are never written to disk. The user key lives in service-worker memory or `chrome.storage.session`.
- The encrypted sync response is cached in `storage.local` and decrypted on demand.
- All cryptography runs in the `@bitwarden/sdk-internal` WASM. The one exception is passkey ES256 key generation and signing, which use WebCrypto.
- Content scripts talk to the background only through validated messages. The page URL comes from `sender.url`, never from the page.
- The breach check is off by default. When on, only the first 5 characters of each password's SHA-1 hash go to haveibeenpwned.com.

## Build

Requires [bun](https://bun.sh).

```sh
bun install
bun run build      # -> apps/extension/.output/chrome-mv3
bun run compile    # tsc --noEmit
bun run test       # unit tests (URL matching)
```

Load `apps/extension/.output/chrome-mv3` as an unpacked extension.

## Layout

```
apps/extension   the extension (WXT, React, TypeScript)
packages/core    crypto, API client, vault codec, generator, risk (SDK wrappers)
packages/ui      theme.css (design tokens) and shadcn-style primitives on Base UI
scripts          test servers, seeders and the browser test suites
```

## Tests

Every suite drives a real Chrome with the unpacked extension against a local Vaultwarden.

```sh
docker run -d --name vw-test -p 8080:80 -e DOMAIN=http://localhost:8080 -e SIGNUPS_ALLOWED=true \
  -e LOGIN_RATELIMIT_SECONDS=1 -e LOGIN_RATELIMIT_MAX_BURST=1000 vaultwarden/server:latest
bun scripts/seed.ts            # throwaway account with TOTP 2FA -> scripts/.seed.json (gitignored)
bun scripts/seed-vault.ts      # sample items

cd apps/extension
bun ../../scripts/test-core.ts          # crypto, TOTP and codec against independent implementations
bun ../../scripts/test-fido2.ts         # passkey signatures verified by @simplewebauthn/server
bun ../../scripts/e2e-session.ts        # login, sync, decrypt, lock
bun ../../scripts/e2e-popup.ts          # popup, lists, search, side panel
bun ../../scripts/e2e-vault.ts          # item and folder CRUD, generator, TOTP
bun ../../scripts/e2e-autofill.ts       # inline menu on hostile and ordinary pages
bun ../../scripts/e2e-page-prompts.ts   # save and update prompts
bun ../../scripts/e2e-passkeys.ts       # passkey create and sign-in
bun ../../scripts/e2e-passkeys-web.ts   # against webauthn.io (needs internet)
bun ../../scripts/e2e-options.ts        # settings, lock screen, accessibility checks
bun ../../scripts/e2e-attachments.ts    # upload, download, delete
bash ../../scripts/tf-reset.sh && bun ../../scripts/e2e-twofactor.ts   # second server with mock Yubico and SMTP
bun ../../scripts/cleanup-e2e.ts        # remove test items
bun ../../scripts/screenshots.ts        # regenerate docs/screenshots
```

Run them after a fresh `bun run build`, and don't rebuild while one is running.

### Not covered by the tests

Headless Chrome can't exercise these, so they were not tested: the toolbar button and real side-panel opening, native context menus, the keyboard shortcuts, the idle lock, real Duo, and hardware security keys. The WebAuthn 2FA test uses a virtual authenticator.

## Fonts

Bricolage Grotesque, Instrument Sans and JetBrains Mono, self-hosted under the SIL Open Font License (see `apps/extension/public/fonts`).

## License

GPL-3.0 (see `LICENSE` and `NOTICE.md`). `@bitwarden/sdk-internal` is GPL-3.0. No Bitwarden logos or trademarks are used.

<p align="center"><img src="apps/extension/public/icon/128.png" width="96" height="96" alt="Vaulty"></p>

<h1 align="center">Vaulty</h1>

A Chrome extension (Manifest V3) for [Vaultwarden](https://github.com/dani-garcia/vaultwarden). It logs in, syncs, decrypts and autofills your vault, creates and uses passkeys, and has no remote code.

<p align="center">
  <img src="docs/screenshots/vault-light.png" width="260" alt="Popup, light">
  <img src="docs/screenshots/vault-dark.png" width="260" alt="Popup, dark">
  <img src="docs/screenshots/manager-light.png" width="640" alt="The vault in a full tab">
</p>

## Install

```sh
bun install && bun run build
```

Open `chrome://extensions`, turn on Developer mode, choose Load unpacked and pick `apps/extension/.output/chrome-mv3`. Or download the CI build: `gh run download -R radityaharya/vaulty -n vaulty-chrome-mv3`.

### Development

```sh
bun run dev
```

Load `apps/extension/.output/chrome-mv3-dev` once, as "Vaulty Dev", and leave the command running. Changes to the popup, side panel and full tab appear as you save. Changes to the background or to scripts that run in web pages reload the extension. It only works while the command runs, and it has a login of its own. Turn the normal Vaulty off meanwhile, or both will act on every page.

## Features

- Login with email and master password, and two-step verification: authenticator app, email, YubiKey OTP, Duo, security key (WebAuthn), recovery code, remember this device
- Vault: logins, cards, secure notes, identities and SSH keys; folders; favorites; trash; attachments; search; password history
- One-time codes (TOTP and Steam) with a countdown
- Autofill: inline menu in login fields that filters as you type and shows the highlighted login's details, save and update prompts, generated passwords, one-time codes
- Passkeys: create and sign in, stored in your vault
- Health: weak, reused and (opt-in) breached passwords, as a list to work through
- Password and passphrase generator
- Popup (one panel, or two with the item beside the list) and side panel for finding, filling and copying; a full tab for managing the vault; options page; light and dark themes
- Full tab: folders, filters, password health, and moving, trashing, restoring or deleting several items at once
- Locks after a time without activity, after 5 minutes away from the computer, and when the screen locks

### Keyboard, in the popup and side panel

| Key | Does |
| --- | --- |
| Type | Searches the whole vault, even with a filter on |
| Up / Down | Moves through the list |
| Enter | Fills the open site, or opens the item if it is not for this site |
| Shift+Enter, Right | Opens the item |
| Left, Escape | Goes back; Escape also clears the search, then the filter |
| Ctrl+C / Ctrl+Shift+C / Ctrl+Alt+C | Copies the password / username / one-time code |
| Ctrl+K | Shows everything you can do with the item |

**V2 encryption is not supported yet.** Vaultwarden 1.38.0 gives new accounts Bitwarden's V2 encryption, and Bitwarden apps may offer to upgrade existing ones. Vaulty refuses to log in to, sync or write to such an account.

Not built: card and identity autofill, vault export, PIN unlock, SSO, Sends, organization and collection management, passkey/Windows Hello login to the account itself.

## Security model

- The master password and decrypted data are never written to disk. The user key lives in service-worker memory or `chrome.storage.session`.
- To list recent items first, the ids and times of the last 200 items you used are kept in `storage.local`, on this device only. Logging out removes them.
- The encrypted sync response is cached in `storage.local` and decrypted on demand.
- All cryptography runs in the `@bitwarden/sdk-internal` WASM. The exceptions use WebCrypto: passkey ES256 key generation and signing, the login hash sent to the server, and website checksums.
- Content scripts talk to the background only through validated messages. The page URL comes from `sender.url`, never from the page.
- Scripts on a page cannot operate the in-page menu: it ignores scripted events, and clicks while it is hidden, covered or restyled. The menu still lives in the page (in a closed shadow root), not in an extension frame.
- Nothing is filled into sandboxed frames or frames from another site. Logins saved for https are not filled on http pages.
- Items marked "ask for master password" are sent to the UI without their secrets until the background has checked the password.
- Passkeys report user verification only if the master password was typed in the last 15 minutes. Otherwise Vaulty asks for it, unless the site says it is not needed.
- Website icons come from your own Vaultwarden, which looks them up on the web. Vaulty asks for hostnames only, never follows a redirect to another icon service, skips private names and addresses, and keeps the icons encrypted with your user key. Settings → Appearance turns them off and deletes them.
- The breach check is off by default. When on, only the first 5 characters of each password's SHA-1 hash go to haveibeenpwned.com.

## Build

Requires [bun](https://bun.sh).

```sh
bun install
bun run build      # -> apps/extension/.output/chrome-mv3
bun run compile    # tsc --noEmit
bun run test       # unit tests (URL matching, search ranking)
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

Every suite drives a real Chrome with the unpacked extension against a local Vaultwarden. CI runs them on every push and pull request (`.github/workflows/ci.yml`).

```sh
docker run -d --name vw-test -p 8080:80 -e DOMAIN=http://localhost:8080 -e SIGNUPS_ALLOWED=true \
  -e LOGIN_RATELIMIT_SECONDS=1 -e LOGIN_RATELIMIT_MAX_BURST=1000 -e UNAUTHENTICATED_RATELIMIT_SECONDS=1 -e UNAUTHENTICATED_RATELIMIT_MAX_BURST=1000 vaultwarden/server:1.38.0
cd apps/extension
bun ../../scripts/seed.ts        # throwaway account with TOTP 2FA -> scripts/.seed.json (gitignored)
bun ../../scripts/seed-vault.ts  # sample items
bun ../../scripts/test-core.ts   # crypto, TOTP and codec against independent implementations
bun ../../scripts/test-fido2.ts  # passkey signatures verified by @simplewebauthn/server
cd ../.. && bun scripts/run-e2e.ts   # every browser suite, in order
```

`run-e2e.ts` takes `--only=name,name` and `--skip=name,name`. The suites are `e2e-session`, `e2e-icons`, `e2e-passkeys-synced`, `e2e-v2` (needs Vaultwarden 1.38.0), `e2e-popup`, `e2e-vault`, `e2e-flow` (684 items), `e2e-autofill`, `e2e-hostile` (the page is the attacker), `e2e-page-prompts`, `e2e-passkeys`, `e2e-options`, `e2e-attachments` and `e2e-twofactor`, which resets a second Vaultwarden with mock Yubico and SMTP servers (needs docker and openssl). `e2e-passkeys-web` talks to webauthn.io and is run by hand. `bun scripts/screenshots.ts` regenerates `docs/screenshots`. Set `CHROME_PATH` if Chrome is not at `/usr/bin/google-chrome`.

## Releases

Push a tag like `v0.1.0` and `.github/workflows/release.yml` builds the extension, checks the tag against the version in `apps/extension/package.json`, and attaches the zip and its SHA-256 to a GitHub release. `bun run zip` builds the same package locally.

### Not covered by the tests

Headless Chrome can't exercise these, so they were not tested: the toolbar button and real side-panel opening, native context menus, Chrome's own keyboard shortcuts for the extension, the idle lock, real Duo, and hardware security keys. The WebAuthn 2FA test uses a virtual authenticator.

## Fonts

Bricolage Grotesque, Instrument Sans and JetBrains Mono, self-hosted under the SIL Open Font License (see `apps/extension/public/fonts`).

## License

GPL-3.0 (see `LICENSE` and `NOTICE.md`). `@bitwarden/sdk-internal` is GPL-3.0. No Bitwarden logos or trademarks are used.

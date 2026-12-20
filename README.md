# Vaulty

A fast, lean Chrome (MV3) client for [Vaultwarden](https://github.com/dani-garcia/vaultwarden). WXT + React + TypeScript, shadcn/ui on Base UI, Tailwind v4. Crypto is done by the Bitwarden SDK (WASM), not hand-rolled.

## Features

- Two-pane popup (list left, detail right) and a narrow side panel from the same React app; a setting picks which one the toolbar button opens.
- Login with TOTP / email / recovery-code 2FA, lock on timeout and on idle, encrypted cache in `storage.local`. The user key lives only in service-worker memory and `storage.session`.
- Create, edit, delete and restore logins, notes, cards and identities; folders; favourites; trash; password history; password and passphrase generator; TOTP with a countdown.
- Inline autofill menu, in-page TOTP, generate-password and a save/update prompt (closed shadow root, identical on any site).
- Passkeys: creates and uses passkeys stored on the login (`login.fido2Credentials`), with an approval window.
- Options page: server, lock timeout, idle lock, clipboard clearing, page-integration switches, theme, toolbar surface, shortcuts.

## Develop

```sh
bun install
bun run dev        # WXT dev build
bun run build      # production build -> .output/chrome-mv3
bun run compile    # tsc --noEmit
```

Load `.output/chrome-mv3` as an unpacked extension.

## Local test server

```sh
docker run -d --name vw-test -p 8080:80 -e DOMAIN=http://localhost:8080 -e SIGNUPS_ALLOWED=true -e LOGIN_RATELIMIT_SECONDS=1 -e LOGIN_RATELIMIT_MAX_BURST=1000 -v ~/vw-data:/data vaultwarden/server:latest
bun scripts/seed.ts          # creates a throwaway account with TOTP 2FA -> scripts/.seed.json (gitignored)
bun scripts/sw-check.ts      # loads the extension headless and checks the WASM runs in the service worker
```

## Tests

Every suite drives a real Chrome with the unpacked extension against the local server. Run from `apps/extension` after `bun run build`:

```sh
bun ../../scripts/test-core.ts     # crypto/TOTP/codec against independent implementations
bun ../../scripts/test-fido2.ts    # passkey signatures verified by @simplewebauthn/server
bun ../../scripts/e2e-m1.ts        # ...m1, m2, m3, m4, m4b, m5, m5-web (needs internet), m6
```

`GOAL.md` lists what each suite covers and, just as importantly, what is not tested.

## License

GPL-3.0 (see `LICENSE`). `@bitwarden/sdk-internal` is GPL-3.0. No Bitwarden logos or trademarks are used.

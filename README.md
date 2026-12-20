# Vaulty

A fast, lean Chrome (MV3) client for [Vaultwarden](https://github.com/dani-garcia/vaultwarden). WXT + React + TypeScript, shadcn/ui on Base UI, Tailwind v4. Crypto is done by the Bitwarden SDK (WASM), not hand-rolled.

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

## License

GPL-3.0 (see `LICENSE`). `@bitwarden/sdk-internal` is GPL-3.0. No Bitwarden logos or trademarks are used.

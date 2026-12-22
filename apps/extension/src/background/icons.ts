import { parse } from 'tldts';
import { hostsOf } from '@/lib/hosts';
import { getLocal, getSettings, removeLocal, setLocal, setSession } from '@/lib/storage';
import { session } from './session';

/**
 * Website icons, fetched by the user's own Vaultwarden. Which sites someone has accounts on is private, so the cache is
 * encrypted with the user key, Chrome's own disk cache is not used, and redirects to other icon services are not followed.
 */
interface Entry { at: number; img: string } // an empty img means the server has none
type Cache = Record<string, Entry>;

const DAY = 86_400_000;
const KEEP = 30 * DAY, KEEP_MISS = 3 * DAY;
const RETRY = 10 * 60_000;
const SAVE_EVERY = 4_000;
const PARALLEL = 4;
const SIZE = 64;
const MAX_BYTES = 1_000_000;

let cache: Cache | null = null;
let running = false;
/** Goes up when icons must be forgotten, so work that is still running cannot bring them back. */
let turn = 0;
/** Hosts that failed for a passing reason, such as a server that did not answer. */
const failed = new Map<string, number>();

/** Called on lock, logout and when the setting is turned off. */
export async function forgetIcons(stored: boolean) {
  turn++;
  cache = null;
  failed.clear();
  if (stored) await removeLocal('icons');
}

async function load(): Promise<Cache> {
  if (cache) return cache;
  const mine = turn;
  let found: Cache = {};
  try {
    const sealed = await getLocal('icons');
    if (sealed) found = JSON.parse(await session.unseal(sealed)) as Cache;
  } catch { /* another account's, or damaged: start again */ }
  if (mine !== turn) return {};
  return (cache ??= found);
}

/** Icons by hostname, as data URLs. Missing ones are fetched afterwards. */
export async function siteIcons(): Promise<Record<string, string>> {
  if (!(await getSettings()).siteIcons || (await session.status()) !== 'unlocked') return {};
  const have = await load();
  void fill().catch(() => {});
  return Object.fromEntries(Object.entries(have).flatMap(([h, e]) => (e.img ? [[h, e.img]] : [])));
}

/** The server cannot look up private names and addresses, so it is not asked. */
function isPublic(host: string): boolean {
  const p = parse(host);
  return !p.isIp && !!p.domain && (p.isIcann === true || p.isPrivate === true);
}

async function fill() {
  if (running) return;
  running = true;
  const mine = turn;
  try {
    const account = await getLocal('account');
    if (!account) return;
    const { ciphers } = await session.getVault();
    const used = (await getLocal('usage')) ?? {};
    const have = await load();
    const wanted = new Set(ciphers.filter((c) => c.type === 1 && !c.deletedDate)
      .sort((a, b) => (used[b.id] ?? 0) - (used[a.id] ?? 0))
      .flatMap((c) => hostsOf(c.login?.uris).find(isPublic) ?? []));
    const now = Date.now();
    const queue = [...wanted].filter((h) => {
      const e = have[h];
      return (!e || now - e.at > (e.img ? KEEP : KEEP_MISS)) && now - (failed.get(h) ?? 0) > RETRY;
    });
    if (!queue.length) return;

    let changed = false, savedAt = now, inARow = 0;
    const save = async () => {
      if (!changed || mine !== turn) return;
      changed = false; savedAt = Date.now();
      const sealed = await session.seal(JSON.stringify(Object.fromEntries(Object.entries(have).filter(([h]) => wanted.has(h)))));
      if (mine !== turn) return;
      await setLocal('icons', sealed);
      await setSession({ iconsAt: Date.now() });
    };
    const work = async () => {
      for (let host = queue.shift(); host && mine === turn && inARow < 8; host = queue.shift()) {
        const img = await fetchIcon(account.serverUrl, host);
        if (mine !== turn) return;
        if (img === null) { failed.set(host, Date.now()); inARow++; continue; }
        inARow = 0; changed = true;
        have[host] = { at: Date.now(), img };
        if (Date.now() - savedAt > SAVE_EVERY) await save();
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, work));
    await save();
  } finally { running = false; }
}

/** A data URL, '' when there is no usable icon, or null when it is worth trying again later. */
async function fetchIcon(serverUrl: string, host: string): Promise<string | null> {
  let blob: Blob;
  try {
    const res = await fetch(`${serverUrl}/icons/${encodeURIComponent(host)}/icon.png`, {
      credentials: 'omit', cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 404 || res.type === 'opaqueredirect') return '';
    if (!res.ok) return null;
    blob = await res.blob();
  } catch { return null; }
  if (blob.size > MAX_BYTES) return '';
  try { return await shrink(blob); } catch { return ''; }
}

/** Redrawn small, so nothing but pixels from the server's file is kept. */
async function shrink(blob: Blob): Promise<string> {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, SIZE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
  if (Math.max(w, h) < 8) return '';
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const out = await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 });
  const bytes = new Uint8Array(await out.arrayBuffer());
  return `data:image/webp;base64,${btoa(String.fromCharCode(...bytes))}`;
}

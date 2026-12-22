import './overlay.css';
import { allInputs, classify, deepActive, fillLogin, isVisible, newPasswordFields, readSubmitted, setValue, type Kind } from './fields';
import { h, icon } from './dom';
import type { BgToContent, CMatch, CopyField, CPending, CReq, CState } from '@/lib/content-protocol';
import { parseBgToContent } from '@/lib/content-protocol';
import type { TotpInfo } from '@/lib/messages';
import { monogram } from '@/app/lib/monogram';

type R<T> = { ok: boolean; data?: T; error?: string };

/** Content scripts only ever send CReq. The background validates it and uses the sender's real URL. */
async function call<T>(req: CReq): Promise<T> {
  const r = (await chrome.runtime.sendMessage(req)) as R<T> | undefined;
  if (!r?.ok) throw new Error(r?.error ?? 'No response from Vaulty');
  return r.data as T;
}

const FONTS: [family: string, file: string, weight: string][] = [
  ['Instrument Sans', 'instrument-sans-400', '400'],
  ['Instrument Sans', 'instrument-sans-500', '500'],
  ['Instrument Sans', 'instrument-sans-600', '600'],
  ['Bricolage Grotesque', 'bricolage-grotesque', '200 800'],
  ['JetBrains Mono', 'jetbrains-mono-500', '500'],
];

/** Fonts have to be registered on the document: @font-face inside a shadow root is ignored by Chrome. */
async function loadFonts() {
  await Promise.all(FONTS.map(async ([family, file, weight]) => {
    try {
      const face = new FontFace(family, `url(${chrome.runtime.getURL(`fonts/${file}.woff2`)})`, { weight, display: 'swap' });
      document.fonts.add(await face.load());
    } catch { /* strict page CSP: fall back to the system font stack */ }
  }));
}

/**
 * The host element lives in the page's light DOM, so page CSS (`* { ... !important }`) can restyle it, and a
 * `filter`/`transform` on <html> would tint it and become the containing block of our fixed-position UI.
 * Inline !important beats page !important, and the popover top layer ignores ancestor filters/transforms.
 */
function hardenHost(host: HTMLElement) {
  const fixed: Record<string, string> = {
    all: 'initial', position: 'fixed', inset: '0', width: '0', height: '0', overflow: 'visible', display: 'block',
    margin: '0', padding: '0', border: '0', background: 'transparent', opacity: '1', filter: 'none', transform: 'none',
    'pointer-events': 'none', 'z-index': '2147483647',
  };
  for (const [k, v] of Object.entries(fixed)) host.style.setProperty(k, v, 'important');
  try { host.popover = 'manual'; host.showPopover(); } catch { /* old page state: stay in normal flow */ }
}

/**
 * True only while Chrome itself reports the element as fully visible: not transparent, covered, clipped or filtered.
 * Pages can restyle our host element, so a click only counts if the user could see what they clicked.
 */
function watchVisible(el: HTMLElement): () => Promise<boolean> {
  let visible = false;
  const io = new IntersectionObserver((entries) => {
    visible = !!(entries.at(-1) as (IntersectionObserverEntry & { isVisible?: boolean }) | undefined)?.isVisible;
    if (!el.isConnected) io.disconnect();
  }, { threshold: [0, 0.5, 1], trackVisibility: true, delay: 100 } as IntersectionObserverInit);
  io.observe(el);
  // Chrome reports visibility at most every 100 ms, and never while the opening animation runs.
  return async () => {
    for (let i = 0; i < 12 && !visible && el.isConnected; i++) await new Promise((r) => setTimeout(r, 50));
    return visible && el.isConnected;
  };
}

const MENU_W = 288, CARD_W = 256;

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  allFrames: true,
  runAt: 'document_idle',
  cssInjectionMode: 'ui',

  async main(ctx) {
    const ui = await createShadowRootUi(ctx, {
      name: 'vaulty-overlay',
      position: 'inline',
      anchor: document.documentElement,
      append: 'last',
      mode: 'closed',
      isolateEvents: true,
      onMount: (container) => container,
    });
    ui.mount();
    hardenHost(ui.shadowHost);

    // Chrome's visibility tracking can miss a later opacity change, so any edit to the host closes the UI and is undone.
    const guard = new MutationObserver(() => {
      hideAll();
      prompt?.remove(); prompt = null;
      hardenHost(ui.shadowHost);
      guard.takeRecords();
    });
    guard.observe(ui.shadowHost, { attributes: true, attributeFilter: ['style', 'popover', 'hidden', 'class'] });
    const hostIntact = () => {
      const cs = getComputedStyle(ui.shadowHost);
      return ui.shadowHost.matches(':popover-open') && cs.opacity === '1' && cs.filter === 'none' && cs.clipPath === 'none' && cs.visibility === 'visible';
    };

    const root = h('div', 'root');
    ui.uiContainer.append(root);

    const prefersDark = matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = (t: CState['theme']) => root.classList.toggle('dark', t === 'dark' || (t === 'system' && prefersDark.matches));
    let theme: CState['theme'] = 'system';
    let fonts: Promise<void> | null = null;
    const useFonts = () => { fonts ??= loadFonts(); };

    // ---------------------------------------------------------------- inline menu
    let anchor: HTMLInputElement | null = null;
    let kind: Kind | null = null;
    let trigger: HTMLButtonElement | null = null;
    let menu: HTMLElement | null = null;
    let prompt: HTMLElement | null = null;
    let rows: { el: HTMLElement; pick: () => void; match?: CMatch }[] = [];
    /** Details of the highlighted login, beside the menu. */
    let card: HTMLElement | null = null;
    let cardFor: CMatch | null = null;
    let cardVisible = async () => false;
    let cardTimer: ReturnType<typeof setTimeout> | undefined;
    let menuVisible = async () => false;
    let selected = -1;
    /** What the user typed in the username field since focusing it. Text that was already there does not filter. */
    let query = '';
    let dismissed = false;
    let opening = 0;
    let raf = 0;

    const closeCard = () => { clearTimeout(cardTimer); card?.remove(); card = null; cardFor = null; };
    const closeMenu = () => { opening++; closeCard(); menu?.remove(); menu = null; rows = []; selected = -1; anchor?.removeAttribute('aria-expanded'); };
    const removeTrigger = () => { trigger?.remove(); trigger = null; };
    const hideAll = () => { closeMenu(); removeTrigger(); anchor = null; kind = null; query = ''; dismissed = false; };

    function place() {
      if (!anchor) return;
      const r = anchor.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) { hideAll(); return; }
      if (trigger) {
        trigger.style.left = `${Math.round(Math.max(0, r.right - 28))}px`;
        trigger.style.top = `${Math.round(r.top + (r.height - 22) / 2)}px`;
      }
      if (menu) {
        const below = innerHeight - r.bottom;
        const up = below < menu.offsetHeight + 8 && r.top > below;
        menu.classList.toggle('up', up);
        const left = Math.round(Math.min(Math.max(8, r.left), Math.max(8, innerWidth - MENU_W - 8)));
        menu.style.left = `${left}px`;
        if (up) { menu.style.top = ''; menu.style.bottom = `${Math.round(innerHeight - r.top + 4)}px`; }
        else { menu.style.bottom = ''; menu.style.top = `${Math.round(r.bottom + 4)}px`; }
        if (card) {
          const right = left + MENU_W + 8;
          const x = right + CARD_W + 8 <= innerWidth ? right : left - CARD_W - 8;
          const h = card.offsetHeight;
          const y = up ? r.top - 4 - h : r.bottom + 4;
          card.hidden = x < 8 || h > innerHeight - 16; // no room beside the menu: do without
          card.style.left = `${x}px`;
          card.classList.toggle('left', x < left);
          card.style.top = `${Math.round(Math.max(8, Math.min(y, innerHeight - h - 8)))}px`;
        }
      }
    }
    const schedulePlace = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };
    addEventListener('scroll', schedulePlace, true);
    addEventListener('resize', schedulePlace);

    function select(i: number, hovered = false) {
      selected = rows.length ? (i + rows.length) % rows.length : -1;
      rows.forEach((r, n) => r.el.setAttribute('aria-selected', String(n === selected)));
      if (!hovered) rows[selected]?.el.scrollIntoView({ block: 'nearest' });
      clearTimeout(cardTimer);
      const show = () => showCard(rows[selected]?.match ?? null);
      // On the way to the card the pointer crosses other rows, so the card waits until it rests on one.
      if (hovered && card) cardTimer = setTimeout(show, 140); else show();
    }

    function showCard(x: CMatch | null) {
      if (!x) { closeCard(); return; }
      if (x === cardFor) return;
      cardFor = x;
      const el = card ?? h('div', 'card', undefined, { role: 'group' });
      el.setAttribute('aria-label', `Details of ${x.name}`);
      el.replaceChildren();
      const top_ = h('div', 'top');
      const face = avatarOf(x);
      const av = h('span', avatarClass(face));
      av.append(face);
      const title = h('div', 'text');
      title.append(h('span', 'title', x.name), h('span', 'sub', x.host));
      top_.append(av, title);
      const note = h('div', 'toast', undefined, { role: 'alert' }); note.hidden = true;

      const line = (label: string, value: string, field?: CopyField) => {
        const box = h('div', 'line');
        const text = h('div', 'text');
        text.append(h('span', 'lbl', label), h('span', 'val', value));
        box.append(text);
        if (!field) return box;
        const b = h('button', 'copy', undefined, { type: 'button', tabindex: '-1', 'aria-label': `Copy ${label.toLowerCase()}`, title: `Copy ${label.toLowerCase()}` });
        b.append(icon('copy'));
        b.addEventListener('click', async (e) => {
          if (!e.isTrusted || !(await cardVisible()) || !hostIntact()) return;
          note.hidden = true;
          try {
            await call({ c: 'copy', id: x.id, field });
            b.replaceChildren(icon('check')); b.classList.add('done'); b.setAttribute('aria-label', `${label} copied`);
            setTimeout(() => { b.replaceChildren(icon('copy')); b.classList.remove('done'); b.setAttribute('aria-label', `Copy ${label.toLowerCase()}`); }, 1500);
          } catch (err) { note.textContent = err instanceof Error ? err.message : 'Could not copy'; note.hidden = false; place(); }
        });
        box.append(b);
        return box;
      };
      const lines = h('div', 'lines');
      if (x.username) lines.append(line('Username', x.username, 'username'));
      if (x.hasPassword) lines.append(line('Password', '••••••••', x.reprompt ? undefined : 'password'));
      if (x.hasTotp) lines.append(line('One-time code', '••• •••', x.reprompt ? undefined : 'code'));
      if (x.folder) lines.append(line('Folder', x.folder));
      el.append(top_, lines);
      if (x.reprompt) el.append(h('div', 'foot-note', 'Asks for your master password. Open Vaulty to use it.'));
      const day = new Date(x.modified);
      if (!Number.isNaN(+day)) el.append(h('div', 'foot-note', `Changed ${day.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`));
      el.append(note);
      if (!card) {
        card = el;
        el.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the page's field
        el.addEventListener('mouseenter', () => { const n = rows.findIndex((r) => r.match === cardFor); if (n >= 0) select(n, true); clearTimeout(cardTimer); });
        root.append(el);
        cardVisible = watchVisible(el);
      }
      place();
    }

    /** The website's icon, else the item's letter. Drawn on a canvas, because the page's CSP can block images. */
    const avatarOf = (x: CMatch): Node => {
      const letter = monogram(x.name);
      const plain = () => (letter ? document.createTextNode(letter) : icon('key-round'));
      if (!x.icon) return plain();
      const c = h('canvas');
      void (async () => {
        const bytes = Uint8Array.from(atob(x.icon.slice(x.icon.indexOf(',') + 1)), (ch) => ch.charCodeAt(0));
        const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }));
        c.width = bmp.width; c.height = bmp.height;
        c.getContext('2d')!.drawImage(bmp, 0, 0);
      })().catch(() => { c.parentElement?.classList.remove('site'); c.replaceWith(plain()); });
      return c;
    };
    const avatarClass = (n: Node) => (n instanceof HTMLCanvasElement ? 'avatar site' : n instanceof SVGElement ? 'avatar icon' : 'avatar');

    /** The text with the typed part in bold. */
    const marked = (cls: string, text: string) => {
      const el = h('span', cls);
      const i = query ? text.toLowerCase().indexOf(query) : -1;
      if (i < 0) el.append(text);
      else el.append(text.slice(0, i), h('b', undefined, text.slice(i, i + query.length)), text.slice(i + query.length));
      return el;
    };

    const row = (avatar: Node, title: string, sub: string, onPick: () => void, badge?: string, match?: CMatch) => {
      const b = h('button', 'row', undefined, { type: 'button', role: 'option', 'aria-selected': 'false' });
      const av = h('span', avatarClass(avatar));
      av.append(avatar);
      const text = h('span', 'text');
      text.append(marked('name', title), marked('sub', sub));
      b.append(av, text);
      if (badge) b.append(h('span', 'badge', badge));
      return pickable(b, onPick, match);
    };

    const pickable = (b: HTMLButtonElement, onPick: () => void, match?: CMatch) => {
      b.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the page's field
      const pick = () => void menuVisible().then((ok) => { if (ok && hostIntact()) onPick(); });
      b.addEventListener('click', (e) => { if (e.isTrusted) pick(); });
      b.addEventListener('mousemove', () => { const n = rows.findIndex((r) => r.el === b); if (n !== selected) select(n, true); });
      rows.push({ el: b, pick, match });
      return b;
    };

    const footButton = (name: string, label: string, req: CReq) => {
      const b = h('button', 'foot-btn', undefined, { type: 'button', role: 'option', 'aria-selected': 'false' });
      b.append(icon(name), h('span', undefined, label));
      return pickable(b, () => { void call(req).catch(() => {}); closeMenu(); });
    };

    async function openMenu() {
      if (!anchor || !kind) return;
      const a = anchor, k = kind, turn = ++opening;
      let state: CState, matches: CMatch[] = [];
      try { state = await call<CState>({ c: 'state' }); } catch { return; }
      if (state.status === 'unlocked') {
        try { matches = await call<CMatch[]>({ c: 'matches', kind: k === 'otp' ? 'otp' : 'login' }); } catch { /* shown as empty */ }
      }
      if (a !== anchor || turn !== opening) return;
      theme = state.theme; applyTheme(theme);
      if (!state.autofillMenu || state.status === 'loggedOut') return;
      if (query) {
        matches = matches.filter((x) => x.name.toLowerCase().includes(query) || x.username.toLowerCase().includes(query) || x.host.toLowerCase().includes(query));
        if (!matches.length) { closeMenu(); return; } // a new account or a locked vault: stay out of the way while typing
      }

      useFonts();
      // The same element is kept while filtering: it does not animate again and Chrome keeps reporting it as visible.
      const box = menu ?? h('div', 'menu', undefined, { role: 'listbox', 'aria-label': 'Vaulty' });
      const m = h('div', 'list', undefined, { role: 'presentation' });
      closeCard();
      box.replaceChildren(m); rows = []; selected = -1;
      a.setAttribute('aria-expanded', 'true');

      if (state.status === 'locked') {
        m.append(row(icon('lock'), 'Vaulty is locked', 'Unlock to fill this page', () => { void call({ c: 'openVault' }).catch(() => {}); closeMenu(); }));
      } else {
        const newPw = k === 'password' && a.autocomplete === 'new-password';
        const genRow = () => row(icon('wand-sparkles'), 'Generate password', 'Fill a strong, unique password', () => void generate());
        if (newPw) { m.append(genRow()); if (matches.length) m.append(h('div', 'sep')); }
        const groups = [matches.filter((x) => x.exact), matches.filter((x) => !x.exact)] as const;
        for (const [n, group] of groups.entries()) for (const [at, x] of group.entries()) {
          if (at === 0) m.append(h('div', 'head', n === 1 ? `Elsewhere on ${x.site}` : k === 'otp' ? 'One-time codes' : 'Log in as…'));
          const who = x.username || 'No username';
          const sub = n === 1 && x.host && !x.name.toLowerCase().includes(x.host.toLowerCase()) ? `${who} · ${x.host}` : who;
          m.append(row(avatarOf(x), x.name, sub, () => void pick(x), x.reprompt ? 'Locked' : x.hasTotp && k !== 'otp' ? '2FA' : undefined, x));
        }
        if (!matches.length && !newPw) {
          const e = h('div', 'empty');
          e.append(h('div', 'name', k === 'otp' ? 'No authenticator codes' : 'No saved logins'), h('div', 'sub', 'Nothing in your vault matches this site.'));
          m.append(e);
        }
        if (k === 'password' && !newPw) {
          if (matches.length) m.append(h('div', 'sep'));
          m.append(genRow());
        }
        if (window === top) {
          const foot = h('div', 'foot', undefined, { role: 'presentation' });
          if (k !== 'otp') foot.append(footButton('plus', 'New login', { c: 'newLogin' }));
          foot.append(footButton('search', 'Search vault', { c: 'openVault' }));
          box.append(foot);
        }
      }
      if (!menu) {
        menu = box;
        root.append(box);
        box.addEventListener('mousedown', (e) => e.preventDefault()); // a click between rows must not blur the field
        menuVisible = watchVisible(box);
        box.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
      }
      place();
      // With an empty field Enter picks the first login. Once there is text, Enter belongs to the page until an arrow key is used.
      if (rows[0]?.match && !a.value) select(0);
    }

    function toast(msg: string) {
      if (!menu) return;
      menu.querySelector('.toast')?.remove();
      menu.append(h('div', 'toast', msg, { role: 'alert' }));
    }

    async function pick(x: CMatch) {
      const a = anchor;
      if (!a) return;
      try {
        if (kind === 'otp') {
          const t = await call<TotpInfo>({ c: 'totp', id: x.id });
          setValue(a, t.code);
          a.focus({ preventScroll: true });
        } else {
          const c = await call<{ username: string; password: string }>({ c: 'fill', id: x.id });
          fillLogin(a, c);
        }
        closeMenu();
      } catch (e) { toast(e instanceof Error ? e.message : 'Could not fill'); }
    }

    async function generate() {
      const a = anchor;
      if (!a) return;
      try {
        const pw = await call<string>({ c: 'generate' });
        for (const f of newPasswordFields(a)) { setValue(f, pw); typed.set(f, pw); }
        a.focus({ preventScroll: true });
        closeMenu();
      } catch (e) { toast(e instanceof Error ? e.message : 'Could not generate'); }
    }

    async function attach(el: HTMLInputElement, k: Kind, autoOpen: boolean) {
      anchor = el; kind = k;
      removeTrigger();
      let status: CState['status'];
      try {
        const s = await call<CState>({ c: 'state' });
        if (!s.autofillMenu || s.status === 'loggedOut') return;
        status = s.status; theme = s.theme; applyTheme(theme);
      } catch { return; }
      if (anchor !== el) return;
      trigger = h('button', status === 'locked' ? 'trigger locked' : 'trigger', undefined, { type: 'button', 'aria-label': 'Open Vaulty autofill menu', tabindex: '-1' });
      trigger.append(icon('keyhole'));
      trigger.addEventListener('mousedown', (e) => e.preventDefault());
      trigger.addEventListener('click', (e) => {
        if (!e.isTrusted) return;
        if (menu) { closeMenu(); return; }
        query = ''; void openMenu(); // the button always shows every login
      });
      root.append(trigger);
      place();
      if (autoOpen) void openMenu();
    }

    document.addEventListener('focusin', (e) => {
      if (!e.isTrusted) return;
      const el = e.composedPath()[0];
      const k = classify(el as Element);
      if (!k || !(el instanceof HTMLInputElement)) { if (!ui.shadowHost.contains(el as Node)) hideAll(); return; }
      if (el === anchor) return;
      hideAll();
      void attach(el, k, el !== away); // coming back to the window shows the button, not the menu
      away = null;
    }, true);

    // The button is only there while its field has focus.
    let away: HTMLInputElement | null = null;
    document.addEventListener('focusout', (e) => {
      const el = anchor;
      if (!e.isTrusted || !el || e.composedPath()[0] !== el) return;
      setTimeout(() => {
        const still = deepActive() === el;
        if (anchor !== el || (still && document.hasFocus())) return;
        away = still ? el : null;
        hideAll();
      });
    }, true);

    document.addEventListener('keydown', (e) => {
      if (!e.isTrusted || !menu || e.composedPath()[0] !== anchor) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); select(selected + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); select(selected - 1); }
      else if (e.key === 'Enter' && selected >= 0) { e.preventDefault(); e.stopPropagation(); rows[selected]?.pick(); }
      else if (e.key === 'Escape') { e.stopPropagation(); dismissed = true; closeMenu(); }
      else if (e.key === 'Tab') closeMenu();
    }, true);

    // Anything outside the shadow host closes the menu. composedPath() sees through the shadow boundary.
    document.addEventListener('pointerdown', (e) => {
      const path = e.composedPath();
      if (path.includes(ui.shadowHost)) return;
      if (menu && path[0] !== anchor) closeMenu();
    }, true);

    document.addEventListener('input', (e) => {
      if (!anchor || e.composedPath()[0] !== anchor || kind === 'otp') return;
      if (kind === 'username' && e.isTrusted) {
        query = anchor.value.trim().toLowerCase();
        if (!dismissed) void openMenu();
      } else if (anchor.value.length > 0) closeMenu();
    }, true);

    // Re-open via keyboard when the field is already focused (Ctrl+Shift+L, context menu).
    function openForActive() {
      const el = deepActive();
      const k = classify(el);
      if (el instanceof HTMLInputElement && k) { anchor = el; kind = k; void attach(el, k, true); }
    }

    /** Popup "Fill": the focused field, else the first visible password field, else the first username field. */
    async function fillFromPopup(id: string) {
      const active = deepActive();
      const fields = allInputs().filter((i) => isVisible(i) && classify(i));
      const target = (active instanceof HTMLInputElement && classify(active) ? active : null)
        ?? fields.find((i) => i.type === 'password') ?? fields[0];
      if (!target) return false;
      fillLogin(target, await call<{ username: string; password: string }>({ c: 'fill', id }));
      return true;
    }

    chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
      if (sender.id !== chrome.runtime.id) return;
      const m: BgToContent | null = parseBgToContent(raw);
      if (!m) return;
      if (m.v === 'fill-login') {
        fillFromPopup(m.id).then((filled) => sendResponse(filled ? { ok: true } : { ok: false, none: true }), (e) => sendResponse({ ok: false, error: e instanceof Error ? e.message : 'Could not fill' }));
        return true;
      }
      if (m.v === 'passkey') { sendResponse({ ok: showPasskey(m.req) }); return; }
      if (m.v === 'passkey-size') { sizePasskey(m.req, m.height); return; }
      if (m.v === 'passkey-close') { if (passkey?.req === m.req) closePasskey(); return; }
      if (m.v === 'state-changed') refreshState();
      if (m.v === 'open-menu' && document.hasFocus()) openForActive(); // the shortcut reaches every frame
      if (m.v === 'fill-generated') {
        const el = deepActive();
        if (el instanceof HTMLInputElement && el.type === 'password') { anchor = el; kind = 'password'; void generate(); }
      }
    });

    // ---------------------------------------------------------------- passkey card
    // The card is a Vaulty page in a frame, so this page can neither read it nor click in it.
    let passkey: { req: string; frame: HTMLIFrameElement } | null = null;
    function closePasskey() {
      passkey?.frame.remove(); passkey = null;
      root.classList.remove('asking');
    }
    function showPasskey(req: string): boolean {
      // A modal dialog blocks clicks on everything outside it, and that includes the card.
      if (window !== top || document.querySelector(':modal')) return false;
      if (passkey?.req === req) return true;
      closePasskey(); hideAll();
      try { ui.shadowHost.hidePopover(); } catch { /* was not open */ }
      hardenHost(ui.shadowHost); // back on top of anything the page opened since
      const frame = h('iframe', 'passkey', undefined, { title: 'Vaulty passkey', src: chrome.runtime.getURL(`passkey.html?req=${req}`) });
      passkey = { req, frame };
      root.classList.add('asking');
      root.append(frame);
      return true;
    }
    function sizePasskey(req: string, height: number) {
      if (passkey?.req !== req) return;
      const { frame } = passkey, first = !frame.classList.contains('shown');
      frame.style.height = `${height + 2}px`; // its border
      frame.classList.add('shown');
      if (first) frame.focus({ preventScroll: true });
    }

    // ---------------------------------------------------------------- save / update prompt
    let sentFor = '';
    /** Passwords the user really typed (or generated here). A page can prefill a form and submit it, but not fake these. */
    const typed = new WeakMap<EventTarget, string>();
    document.addEventListener('input', (e) => {
      const el = e.composedPath()[0];
      if (e.isTrusted && el instanceof HTMLInputElement && el.type === 'password') typed.set(el, el.value);
    }, true);
    function capture(scope: ParentNode) {
      const s = readSubmitted(scope);
      if (!s || typed.get(s.field) !== s.password) return;
      const sig = `${s.username}\u0000${s.password}`;
      if (sig === sentFor) return;
      sentFor = sig;
      void call({ c: 'captured', username: s.username, password: s.password })
        .then(() => (window === top ? setTimeout(showPending, 900) : undefined)).catch(() => {});
    }
    document.addEventListener('submit', (e) => e.isTrusted && capture((e.target as HTMLFormElement) ?? document), true);
    document.addEventListener('click', (e) => {
      const b = (e.target as Element | null)?.closest?.('button, input[type=submit], [role=button]');
      if (!e.isTrusted || !b || ui.shadowHost.contains(b)) return;
      const form = (b as HTMLButtonElement).form ?? b.closest('form');
      if (form || document.querySelector('input[type=password]')) capture(form ?? document);
    }, true);
    document.addEventListener('keydown', (e) => {
      if (e.isTrusted && e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.type === 'password') capture(e.target.form ?? document);
    }, true);

    async function showPending() {
      if (window !== top || prompt) return;
      let p: CPending | null = null;
      try { p = await call<CPending | null>({ c: 'pending' }); } catch { return; }
      if (!p) return;
      useFonts();
      const state = await call<CState>({ c: 'state' }).catch(() => null);
      if (state) { theme = state.theme; applyTheme(theme); }
      const el = h('div', 'prompt', undefined, { role: 'dialog', 'aria-label': p.mode === 'update' ? 'Update login' : 'Save login' });
      prompt = el;
      const top_ = h('div', 'top');
      const av = h('span', 'avatar', p.host.slice(0, 1).toUpperCase() || '?');
      const title = h('div', 'text');
      title.append(
        h('span', 'title', p.mode === 'update' ? 'Update saved password?' : 'Save this login?'),
        h('span', 'sub', `${p.host} · ${p.username || 'no username'}`),
      );
      const close = h('button', 'close', undefined, { type: 'button', 'aria-label': 'Dismiss' });
      close.append(icon('x'));
      top_.append(av, title, close);
      el.append(top_);
      let nameInput: HTMLInputElement | null = null;
      if (p.mode !== 'update') {
        const wrap = h('div', 'nm');
        const lbl = h('label', 'lbl', 'Name', { for: 'vaulty-save-name' });
        nameInput = h('input', 'field', undefined, { id: 'vaulty-save-name', type: 'text', maxlength: '200', autocomplete: 'off', spellcheck: 'false' }) as HTMLInputElement;
        nameInput.value = p.name;
        wrap.append(lbl, nameInput);
        el.append(wrap);
      }
      const actions = h('div', 'actions');
      const never = h('button', 'btn link', 'Never for this site', { type: 'button' });
      const yes = h('button', 'btn primary grow', p.mode === 'update' ? 'Update' : 'Save', { type: 'button' });
      actions.append(never, yes);
      const err = h('div', 'toast', undefined, { role: 'alert' }); err.hidden = true;
      el.append(actions, err);
      const dismiss = () => { void call({ c: 'dismissPending' }).catch(() => {}); el.remove(); prompt = null; };
      let promptVisible = async () => false;
      close.addEventListener('click', dismiss);
      never.addEventListener('click', () => { void call({ c: 'neverSave' }).catch(() => {}); el.remove(); prompt = null; });
      const save = async () => {
        if (!(await promptVisible()) || !hostIntact()) return;
        yes.disabled = true;
        try { await call({ c: 'savePending', name: nameInput?.value.trim() || undefined }); el.remove(); prompt = null; }
        catch (e) { err.hidden = false; err.textContent = e instanceof Error ? e.message : 'Could not save'; yes.disabled = false; }
      };
      yes.addEventListener('click', (e) => { if (e.isTrusted) void save(); });
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') dismiss();
        else if (e.isTrusted && e.key === 'Enter' && e.target === nameInput) { e.preventDefault(); void save(); }
      });
      root.append(el);
      promptVisible = watchVisible(el);
    }
    if (window === top) void showPending();

    // The state that matters can change while a page is open (lock, setting changes).
    function refreshState() {
      hideAll();
      void call<CState>({ c: 'state' }).then((s) => { theme = s.theme; applyTheme(theme); }).catch(() => {});
    }
    prefersDark.addEventListener('change', () => applyTheme(theme));

    // Pick up fields focused before the script finished loading.
    const active = deepActive();
    const k = classify(active);
    if (active instanceof HTMLInputElement && k) void attach(active, k, true);
  },
});

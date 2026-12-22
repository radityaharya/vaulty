export type Kind = 'username' | 'password' | 'otp';

const OTP_RE = /(otp|totp|2fa|mfa|one[-_ ]?time|verification[-_ ]?code|security[-_ ]?code|auth(?:enticator)?[-_ ]?code)/i;
const USER_RE = /(user|login|email|e-mail|account|identifier)/i;
const TEXTLIKE = new Set(['text', 'email', 'tel', 'number', '']);

export function isVisible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return false;
  const cs = getComputedStyle(el);
  if (cs.visibility === 'hidden' || cs.display === 'none') return false;
  let opacity = 1;
  for (let n: Element | null = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
  return opacity >= 0.2;
}

/** The form, or the document or shadow root the field lives in. */
export const scopeOf = (el: HTMLInputElement): ParentNode => el.form ?? (el.getRootNode() as Document | ShadowRoot);

/** Every input on the page, including those inside open shadow roots. */
export function allInputs(root: ParentNode = document): HTMLInputElement[] {
  return [...root.querySelectorAll('*')].flatMap((e) => (e instanceof HTMLInputElement ? [e] : e.shadowRoot ? allInputs(e.shadowRoot) : []));
}

/** The focused element, looking through open shadow roots. */
export function deepActive(): Element | null {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

export function classify(el: Element | null): Kind | null {
  if (!(el instanceof HTMLInputElement) || el.disabled || el.readOnly) return null;
  if (el.type === 'password') return 'password';
  if (!TEXTLIKE.has(el.type)) return null;
  const hay = [el.name, el.id, el.placeholder, el.getAttribute('aria-label') ?? ''].join(' ');
  const ac = el.autocomplete;
  if (ac === 'one-time-code' || OTP_RE.test(hay)) return 'otp';
  const scope: ParentNode = scopeOf(el);
  if (ac === 'username' || ac === 'email' || el.type === 'email' || USER_RE.test(hay) || scope.querySelector('input[type=password]')) return 'username';
  return null;
}

/** The password field and the username field that belong with `anchor` (same form, or the whole document). */
export function companions(anchor: HTMLInputElement): { username: HTMLInputElement | null; password: HTMLInputElement | null } {
  const scope: ParentNode = scopeOf(anchor);
  const inputs = [...scope.querySelectorAll<HTMLInputElement>('input')].filter(isVisible);
  const password = anchor.type === 'password' ? anchor : inputs.find((i) => i.type === 'password') ?? null;
  const stop = password ? inputs.indexOf(password) : inputs.length;
  const before = anchor.type === 'password' || !password ? inputs.slice(0, anchor.type === 'password' ? inputs.indexOf(anchor) : inputs.length) : inputs.slice(0, stop);
  const username = anchor.type !== 'password' && classify(anchor) === 'username'
    ? anchor
    : [...before].reverse().find((i) => classify(i) === 'username') ?? null;
  return { username, password };
}

/** Set a value the way a user would, so React/Vue-style listeners notice. */
export function setValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (setter) setter.call(el, value); else el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

export function fillLogin(anchor: HTMLInputElement, creds: { username: string; password: string }) {
  const { username, password } = companions(anchor);
  if (username && creds.username) setValue(username, creds.username);
  if (password && creds.password) setValue(password, creds.password);
  (password && anchor.type === 'password' ? password : username ?? password ?? anchor).focus({ preventScroll: true });
}

/** Password fields to fill with a generated password: the focused one plus a confirm field in the same form. */
export function newPasswordFields(anchor: HTMLInputElement): HTMLInputElement[] {
  const scope: ParentNode = scopeOf(anchor);
  const all = [...scope.querySelectorAll<HTMLInputElement>('input[type=password]')].filter(isVisible);
  const i = all.indexOf(anchor);
  return i < 0 ? [anchor] : all.slice(i, i + 2);
}

/** What the user typed, for the "save this login?" prompt. */
export function readSubmitted(scope: ParentNode): { username: string; password: string; field: HTMLInputElement } | null {
  const pws = [...scope.querySelectorAll<HTMLInputElement>('input[type=password]')].filter((i) => isVisible(i) && i.value);
  if (!pws.length) return null;
  const password = (pws.length >= 3 ? pws[1] : pws[0])!;
  const { username } = companions(password);
  return { username: username?.value ?? '', password: password.value, field: password };
}

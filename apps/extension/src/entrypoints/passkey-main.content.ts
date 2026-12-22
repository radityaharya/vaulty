/*
 * Part of Vaulty, GPL-3.0-only. Runs in the page's MAIN world, so it holds no extension APIs and no secrets:
 * it only turns WebAuthn calls into plain messages for the isolated relay and builds the browser objects from the answer.
 * Structure follows apps/browser/src/autofill/fido2/content/fido2-page-script.ts and utils/webauthn-utils.ts in
 * bitwarden/clients (GPL-3.0), rewritten.
 */
export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  world: 'MAIN',
  runAt: 'document_start',
  allFrames: true,
  main() {
    const nav = navigator;
    if (!nav.credentials || typeof PublicKeyCredential === 'undefined') return;

    const native = {
      create: nav.credentials.create.bind(nav.credentials),
      get: nav.credentials.get.bind(nav.credentials),
      available: PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.bind(PublicKeyCredential),
    };

    const toB64u = (b: BufferSource): string => {
      const u = b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
      let s = '';
      for (const x of u) s += String.fromCharCode(x);
      return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    };
    const fromB64u = (s: string): ArrayBuffer => {
      const p = s.replace(/-/g, '+').replace(/_/g, '/');
      const bin = atob(p.padEnd(p.length + ((4 - (p.length % 4)) % 4), '='));
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out.buffer;
    };

    const pending = new Map<string, { resolve: (v: any) => void; reject: (e: unknown) => void }>();
    const newId = () => toB64u(crypto.getRandomValues(new Uint8Array(12)));

    window.addEventListener('message', (e) => {
      if (e.source !== window) return;
      const d = e.data;
      if (!d || d.vaultyPk !== 'res' || typeof d.id !== 'string') return;
      const p = pending.get(d.id);
      if (!p) return;
      pending.delete(d.id);
      if (d.ok) p.resolve(d.data);
      else p.reject(d.error);
    });

    function request(kind: 'create' | 'get' | 'available', opts: Record<string, unknown>, signal?: AbortSignal | null): Promise<any> {
      const id = newId();
      return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(new DOMException('The operation was aborted.', 'AbortError'));
        pending.set(id, { resolve, reject });
        signal?.addEventListener('abort', () => {
          pending.delete(id);
          window.postMessage({ vaultyPk: 'abort', id }, window.origin);
          reject(signal.reason ?? new DOMException('The operation was aborted.', 'AbortError'));
        }, { once: true });
        window.postMessage({ vaultyPk: 'req', kind, id, opts: { ...opts, id } }, window.origin);
      });
    }

    /** The relay reports failures as "pk:<Name>:<message>"; "pk:fallback" means "let the browser handle it". */
    function parseError(err: unknown): { fallback: boolean; error: unknown } {
      const m = typeof err === 'string' ? /^pk:([A-Za-z]+):?(.*)$/.exec(err) : null;
      if (!m) return { fallback: false, error: new DOMException('Something went wrong.', 'NotAllowedError') };
      if (m[1] === 'fallback') return { fallback: true, error: null };
      return { fallback: false, error: new DOMException(m[2] || 'The operation either timed out or was not allowed.', m[1]) };
    }

    const isWebauthn = (o?: CredentialCreationOptions | CredentialRequestOptions) => !!o && 'publicKey' in o && !!o.publicKey;

    async function create(options?: CredentialCreationOptions): Promise<Credential | null> {
      // Conditional creation is meant to be silent, which a prompt window is not.
      if (!isWebauthn(options) || (options as { mediation?: string }).mediation === 'conditional') return native.create(options);
      const k = options!.publicKey!;
      try {
        const res = await request('create', {
          rpId: k.rp.id ?? null,
          rpName: k.rp.name ?? '',
          challenge: toB64u(k.challenge),
          user: { id: toB64u(k.user.id), name: k.user.name, displayName: k.user.displayName ?? '' },
          algs: (k.pubKeyCredParams ?? []).filter((p) => p.type === 'public-key').map((p) => Number(p.alg)),
          exclude: (k.excludeCredentials ?? []).map((c) => toB64u(c.id)),
          residentKey: k.authenticatorSelection?.residentKey ?? null,
          requireResidentKey: k.authenticatorSelection?.requireResidentKey === true,
          userVerification: k.authenticatorSelection?.userVerification ?? null,
        }, options!.signal);
        return buildCreate(res);
      } catch (err) {
        if (err instanceof DOMException) throw err;
        const p = parseError(err);
        if (p.fallback) return native.create(options);
        throw p.error;
      }
    }

    async function get(options?: CredentialRequestOptions): Promise<Credential | null> {
      if (!isWebauthn(options)) return native.get(options);
      // Conditional (autofill-UI) requests stay with the browser: there is no prompt window to show for them.
      if (options!.mediation === 'conditional') return native.get(options);
      const k = options!.publicKey!;
      try {
        const res = await request('get', {
          rpId: k.rpId ?? null,
          challenge: toB64u(k.challenge),
          allow: (k.allowCredentials ?? []).map((c) => toB64u(c.id)),
          userVerification: k.userVerification ?? null,
          conditional: false,
        }, options!.signal);
        return buildGet(res);
      } catch (err) {
        if (err instanceof DOMException) throw err;
        const p = parseError(err);
        if (p.fallback) return native.get(options);
        throw p.error;
      }
    }

    function buildCreate(r: any): PublicKeyCredential {
      const response = {
        clientDataJSON: fromB64u(r.clientDataJSON),
        attestationObject: fromB64u(r.attestationObject),
        getAuthenticatorData: () => fromB64u(r.authData),
        getPublicKey: () => fromB64u(r.publicKey),
        getPublicKeyAlgorithm: () => r.publicKeyAlgorithm,
        getTransports: () => r.transports,
      };
      const cred = {
        id: r.credentialId, rawId: fromB64u(r.credentialId), type: 'public-key', authenticatorAttachment: 'platform', response,
        getClientExtensionResults: () => ({ credProps: { rk: r.discoverable } }),
        toJSON: () => ({
          id: r.credentialId, rawId: r.credentialId, type: 'public-key', authenticatorAttachment: 'platform',
          response: { clientDataJSON: r.clientDataJSON, attestationObject: r.attestationObject, authenticatorData: r.authData, publicKey: r.publicKey, publicKeyAlgorithm: r.publicKeyAlgorithm, transports: r.transports },
          clientExtensionResults: { credProps: { rk: r.discoverable } },
        }),
      };
      Object.setPrototypeOf(response, AuthenticatorAttestationResponse.prototype);
      Object.setPrototypeOf(cred, PublicKeyCredential.prototype);
      return cred as unknown as PublicKeyCredential;
    }

    function buildGet(r: any): PublicKeyCredential {
      const response = {
        authenticatorData: fromB64u(r.authenticatorData), clientDataJSON: fromB64u(r.clientDataJSON),
        signature: fromB64u(r.signature), userHandle: r.userHandle ? fromB64u(r.userHandle) : null,
      };
      const cred = {
        id: r.credentialId, rawId: fromB64u(r.credentialId), type: 'public-key', authenticatorAttachment: 'platform', response,
        getClientExtensionResults: () => ({}),
        toJSON: () => ({
          id: r.credentialId, rawId: r.credentialId, type: 'public-key', authenticatorAttachment: 'platform',
          response: { clientDataJSON: r.clientDataJSON, authenticatorData: r.authenticatorData, signature: r.signature, userHandle: r.userHandle },
          clientExtensionResults: {},
        }),
      };
      Object.setPrototypeOf(response, AuthenticatorAssertionResponse.prototype);
      Object.setPrototypeOf(cred, PublicKeyCredential.prototype);
      return cred as unknown as PublicKeyCredential;
    }

    try {
      nav.credentials.create = create;
      nav.credentials.get = get;
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = async () =>
        (await request('available', {}).catch(() => false)) === true || (await native.available?.()) === true;
    } catch { /* frozen by the page: leave the browser's implementation alone */ }
  },
});

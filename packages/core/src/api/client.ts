import type { KdfConfig } from '../crypto';

export const CLIENT_NAME = 'browser';
export const CLIENT_VERSION = '2026.10.1';
export const DEVICE_TYPE_CHROME_EXTENSION = '2';

export enum TwoFactorProvider {
  Authenticator = 0,
  Email = 1,
  Duo = 2,
  Yubikey = 3,
  OrganizationDuo = 6,
  Remember = 5,
  WebAuthn = 7,
  RecoveryCode = 8,
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public body?: any,
  ) {
    super(message);
  }
}

export class TwoFactorRequiredError extends Error {
  constructor(
    public providers: TwoFactorProvider[],
    public providerData: Record<string, any>,
  ) {
    super('Two-factor authentication required');
  }
}

const TIMEOUT_MS = 30_000;

async function request(url: string, init: RequestInit): Promise<Response> {
  try { return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }); }
  catch (e) { throw new Error(e instanceof DOMException && e.name === 'TimeoutError' ? 'The server took too long to answer' : 'Could not reach the server'); }
}

export class InvalidGrantError extends ApiError {}

export interface TwoFactorInput {
  provider: TwoFactorProvider;
  token: string;
  remember?: boolean;
}

export interface TokenResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  key: string | null;
  privateKey: string | null;
  kdf: KdfConfig;
  twoFactorToken: string | null;
  raw: any;
}

const pick = <T>(o: any, ...keys: string[]): T | undefined => {
  for (const k of keys) if (o?.[k] !== undefined) return o[k];
  return undefined;
};

export class ApiClient {
  constructor(public serverUrl: string) {
    this.serverUrl = serverUrl.replace(/\/+$/, '');
  }

  get apiUrl() { return `${this.serverUrl}/api`; }
  get identityUrl() { return `${this.serverUrl}/identity`; }

  static headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      'Bitwarden-Client-Name': CLIENT_NAME,
      'Bitwarden-Client-Version': CLIENT_VERSION,
      'Device-Type': DEVICE_TYPE_CHROME_EXTENSION,
      Accept: 'application/json',
      ...extra,
    };
  }

  private async json(res: Response): Promise<any> {
    const text = await res.text();
    if (!text) return null;
    try { return JSON.parse(text); } catch { return text; }
  }

  private errorMessage(body: any, fallback: string): string {
    if (typeof body === 'string') return body || fallback;
    return (
      pick<string>(body, 'error_description', 'ErrorModel')?.toString() ||
      body?.ErrorModel?.Message ||
      body?.errorModel?.message ||
      body?.message || body?.Message ||
      fallback
    );
  }

  async prelogin(email: string): Promise<KdfConfig> {
    const res = await request(`${this.identityUrl}/accounts/prelogin`, {
      method: 'POST',
      headers: ApiClient.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ email }),
    });
    const body = await this.json(res);
    if (!res.ok) throw new ApiError(this.errorMessage(body, 'Could not reach server'), res.status, body);
    return {
      type: (pick<number>(body, 'kdf', 'Kdf') ?? 0) as 0 | 1,
      iterations: pick<number>(body, 'kdfIterations', 'KdfIterations') ?? 600000,
      memory: pick<number | null>(body, 'kdfMemory', 'KdfMemory') ?? null,
      parallelism: pick<number | null>(body, 'kdfParallelism', 'KdfParallelism') ?? null,
    };
  }

  private async tokenRequest(form: Record<string, string>): Promise<TokenResponse> {
    const res = await request(`${this.identityUrl}/connect/token`, {
      method: 'POST',
      headers: ApiClient.headers({ 'Content-Type': 'application/x-www-form-urlencoded' }),
      body: new URLSearchParams(form).toString(),
    });
    const body = await this.json(res);
    if (res.ok) {
      return {
        accessToken: body.access_token,
        refreshToken: body.refresh_token,
        expiresIn: body.expires_in,
        key: pick<string>(body, 'Key', 'key') ?? null,
        privateKey: pick<string>(body, 'PrivateKey', 'privateKey') ?? null,
        kdf: {
          type: (pick<number>(body, 'Kdf', 'kdf') ?? 0) as 0 | 1,
          iterations: pick<number>(body, 'KdfIterations', 'kdfIterations') ?? 600000,
          memory: pick<number | null>(body, 'KdfMemory', 'kdfMemory') ?? null,
          parallelism: pick<number | null>(body, 'KdfParallelism', 'kdfParallelism') ?? null,
        },
        twoFactorToken: pick<string>(body, 'TwoFactorToken') ?? null,
        raw: body,
      };
    }
    if (res.status === 400 && body && typeof body === 'object') {
      const providers = pick<(string | number)[]>(body, 'TwoFactorProviders', 'twoFactorProviders');
      if (providers && body.error === 'invalid_grant' && /two factor/i.test(body.error_description ?? 'Two factor')) {
        throw new TwoFactorRequiredError(
          providers.map(Number),
          pick<Record<string, any>>(body, 'TwoFactorProviders2', 'twoFactorProviders2') ?? {},
        );
      }
      if (body.error === 'invalid_grant') {
        throw new InvalidGrantError(this.errorMessage(body, 'Invalid credentials'), res.status, body);
      }
    }
    throw new ApiError(this.errorMessage(body, `Request failed (${res.status})`), res.status, body);
  }

  passwordLogin(opts: {
    email: string;
    authHash: string;
    deviceId: string;
    deviceName: string;
    twoFactor?: TwoFactorInput;
  }): Promise<TokenResponse> {
    const form: Record<string, string> = {
      grant_type: 'password',
      client_id: CLIENT_NAME,
      scope: 'api offline_access',
      username: opts.email,
      password: opts.authHash,
      deviceIdentifier: opts.deviceId,
      deviceName: opts.deviceName,
      deviceType: DEVICE_TYPE_CHROME_EXTENSION,
    };
    if (opts.twoFactor) {
      form.twoFactorProvider = String(opts.twoFactor.provider);
      form.twoFactorToken = opts.twoFactor.token;
      form.twoFactorRemember = opts.twoFactor.remember ? '1' : '0';
    }
    return this.tokenRequest(form);
  }

  refresh(refreshToken: string): Promise<TokenResponse> {
    return this.tokenRequest({ grant_type: 'refresh_token', client_id: CLIENT_NAME, refresh_token: refreshToken });
  }

  /** Ask the server to email a 2FA code. */
  async sendEmailLogin(email: string, authHash: string, deviceId: string): Promise<void> {
    const res = await request(`${this.apiUrl}/two-factor/send-email-login`, {
      method: 'POST',
      headers: ApiClient.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ email, masterPasswordHash: authHash, deviceIdentifier: deviceId }),
    });
    if (!res.ok) {
      const body = await this.json(res);
      throw new ApiError(this.errorMessage(body, 'Could not send email code'), res.status, body);
    }
  }

  async authed<T = any>(
    accessToken: string,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; data: T }> {
    const res = await request(`${this.apiUrl}${path}`, {
      method,
      headers: ApiClient.headers({
        Authorization: `Bearer ${accessToken}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      }),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await this.json(res);
    if (!res.ok) throw new ApiError(this.errorMessage(data, `Request failed (${res.status})`), res.status, data);
    return { status: res.status, data: data as T };
  }
}

import { sdkClient } from './sdk/client';

export interface TotpCode { code: string; period: number }

/** `key` may be a base32 secret, an otpauth:// URI or a steam:// URI. Handled by the SDK. */
export function generateTotp(key: string, timeMs?: number): TotpCode {
  const r = sdkClient().vault().totp().generate_totp(key.trim(), timeMs ?? null);
  return { code: r.code, period: r.period };
}

export const isSteam = (key: string) => key.trim().toLowerCase().startsWith('steam://');

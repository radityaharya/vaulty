import { sdkClient } from './sdk/client';

export interface RiskInput { id: string; password: string; username?: string }
export interface Risk {
  id: string;
  /** zxcvbn score from the SDK: 0 (weakest) to 4. */
  strength: number;
  /** Number of items sharing this password (1 = unique). */
  reuse: number;
  /** Breach count from Have I Been Pwned, or null when not checked or the lookup failed. */
  exposed: number | null;
}

/** Strength, reuse and (optionally) breach exposure for login passwords, computed by the SDK. HIBP sees only a hash prefix. */
export async function assessRisk(items: RiskInput[], checkExposed: boolean): Promise<Risk[]> {
  const details = items.filter((i) => i.password).map((i) => ({ id: i.id, password: i.password, username: i.username || undefined }));
  if (!details.length) return [];
  const client = sdkClient().vault().cipher_risk();
  const passwordMap = client.password_reuse_map(details as never);
  const res = await client.compute_risk(details as never, { passwordMap, checkExposed });
  return res.map((r) => ({
    id: r.id as unknown as string,
    strength: r.password_strength,
    reuse: r.reuse_count ?? 1,
    exposed: r.exposed_result.type === 'Found' ? r.exposed_result.value : null,
  }));
}

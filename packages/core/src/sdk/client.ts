import { ManagedSettingsClient, PasswordManagerClient } from '@bitwarden/sdk-internal';

let client: PasswordManagerClient | null = null;

/** Stateless SDK handle used for TOTP and generators. Never authenticated, so it holds no secrets. */
export function sdkClient(): PasswordManagerClient {
  client ??= new PasswordManagerClient(async () => '', null, new ManagedSettingsClient());
  return client;
}

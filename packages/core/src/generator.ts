import { sdkClient } from './sdk/client';

export interface PasswordOptions {
  length: number; lowercase: boolean; uppercase: boolean; numbers: boolean; special: boolean;
  avoidAmbiguous: boolean; minNumber: number; minSpecial: number;
}
export interface PassphraseOptions { numWords: number; wordSeparator: string; capitalize: boolean; includeNumber: boolean }

export const DEFAULT_PASSWORD: PasswordOptions = {
  length: 20, lowercase: true, uppercase: true, numbers: true, special: true, avoidAmbiguous: false, minNumber: 1, minSpecial: 1,
};
export const DEFAULT_PASSPHRASE: PassphraseOptions = { numWords: 4, wordSeparator: '-', capitalize: false, includeNumber: false };

export function generatePassword(o: PasswordOptions): string {
  return sdkClient().generator().password({
    lowercase: o.lowercase, uppercase: o.uppercase, numbers: o.numbers, special: o.special,
    length: o.length, avoidAmbiguous: o.avoidAmbiguous,
    minLowercase: undefined, minUppercase: undefined,
    minNumber: o.numbers ? o.minNumber : undefined, minSpecial: o.special ? o.minSpecial : undefined,
  });
}

export function generatePassphrase(o: PassphraseOptions): string {
  return sdkClient().generator().passphrase({ ...o, wordSeparator: o.wordSeparator || '-' });
}

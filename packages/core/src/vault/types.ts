import type { AccountKeysInfo } from './v2';

export enum CipherType {
  Login = 1,
  SecureNote = 2,
  Card = 3,
  Identity = 4,
  SshKey = 5,
}

export enum FieldType { Text = 0, Hidden = 1, Boolean = 2, Linked = 3 }
export enum UriMatch { Domain = 0, Host = 1, StartsWith = 2, Exact = 3, RegEx = 4, Never = 5 }

// ---- Wire (encrypted) shapes, as returned by /api/sync ----
export interface WireUri { uri: string | null; match: number | null; uriChecksum?: string | null }
export interface WireFido2 {
  credentialId: string | null; keyType: string | null; keyAlgorithm: string | null; keyCurve: string | null;
  keyValue: string | null; rpId: string | null; rpName: string | null; userHandle: string | null;
  userName: string | null; userDisplayName: string | null; counter: string | null; discoverable: string | null;
  creationDate: string | null;
}
export interface WireField { name: string | null; value: string | null; type: number; linkedId?: number | null }
export interface WireCipher {
  id: string;
  organizationId: string | null;
  folderId: string | null;
  type: number;
  name: string | null;
  notes: string | null;
  favorite: boolean;
  reprompt: number;
  key: string | null;
  /** User id the cipher was encrypted for; required by current Vaultwarden on writes. */
  encryptedFor?: string | null;
  edit: boolean;
  viewPassword: boolean;
  organizationUseTotp?: boolean;
  revisionDate: string;
  creationDate: string;
  deletedDate: string | null;
  archivedDate?: string | null;
  collectionIds: string[];
  login: null | {
    username: string | null; password: string | null; passwordRevisionDate: string | null; totp: string | null;
    autofillOnPageLoad: boolean | null; uris: WireUri[] | null; fido2Credentials: WireFido2[] | null;
  };
  card: null | Record<'cardholderName' | 'brand' | 'number' | 'expMonth' | 'expYear' | 'code', string | null>;
  identity: null | Record<IdentityKey, string | null>;
  secureNote: null | { type: number };
  sshKey: null | { privateKey: string | null; publicKey: string | null; keyFingerprint: string | null };
  fields: WireField[] | null;
  passwordHistory: { password: string | null; lastUsedDate: string }[] | null;
  attachments?: WireAttachment[] | null;
  /** The server's copy of the fields above, or one sealed block on a V2 account. */
  data?: unknown;
}
export interface WireAttachment { id: string; fileName: string | null; key: string | null; size?: string | number | null; sizeName?: string | null; url?: string | null }
export interface AttachmentView { id: string; fileName: string; size: number; sizeName: string }
export interface WireFolder { id: string; name: string | null; revisionDate: string }
export interface WireCollection {
  id: string; organizationId: string; name: string | null; externalId?: string | null;
  readOnly?: boolean; hidePasswords?: boolean; manage?: boolean;
}
export interface WireOrg { id: string; name: string; key: string | null; enabled: boolean; status: number; type: number }
export interface WireSync {
  profile: {
    id: string; email: string; name: string | null; key: string | null; privateKey: string | null;
    organizations: WireOrg[]; premium?: boolean; accountKeys?: AccountKeysInfo['accountKeys'];
  };
  folders: WireFolder[];
  collections: WireCollection[];
  ciphers: WireCipher[];
}

export type IdentityKey =
  | 'title' | 'firstName' | 'middleName' | 'lastName' | 'address1' | 'address2' | 'address3' | 'city'
  | 'state' | 'postalCode' | 'country' | 'company' | 'email' | 'phone' | 'ssn' | 'username'
  | 'passportNumber' | 'licenseNumber';

export const IDENTITY_KEYS: IdentityKey[] = [
  'title', 'firstName', 'middleName', 'lastName', 'address1', 'address2', 'address3', 'city', 'state',
  'postalCode', 'country', 'company', 'email', 'phone', 'ssn', 'username', 'passportNumber', 'licenseNumber',
];
export const CARD_KEYS = ['cardholderName', 'brand', 'number', 'expMonth', 'expYear', 'code'] as const;

// ---- Decrypted views (live only in memory) ----
export interface UriView { uri: string; match: number | null }
export interface Fido2View {
  credentialId: string; keyType: string; keyAlgorithm: string; keyCurve: string; keyValue: string;
  rpId: string; rpName: string; userHandle: string; userName: string; userDisplayName: string;
  counter: string; discoverable: string; creationDate: string;
}
export interface FieldView { name: string; value: string; type: number; linkedId?: number | null }

export interface CipherView {
  id: string;
  organizationId: string | null;
  folderId: string | null;
  collectionIds: string[];
  type: CipherType;
  name: string;
  notes: string;
  favorite: boolean;
  reprompt: number;
  edit: boolean;
  viewPassword: boolean;
  revisionDate: string;
  creationDate: string;
  deletedDate: string | null;
  login?: {
    username: string; password: string; totp: string; uris: UriView[];
    passwordRevisionDate: string | null; autofillOnPageLoad: boolean | null; fido2Credentials: Fido2View[];
  };
  card?: Record<(typeof CARD_KEYS)[number], string>;
  identity?: Record<IdentityKey, string>;
  sshKey?: { privateKey: string; publicKey: string; keyFingerprint: string };
  fields: FieldView[];
  passwordHistory: { password: string; lastUsedDate: string }[];
  attachments: AttachmentView[];
  /** The item asks for the master password and has not been opened yet, so its secrets were left out. */
  needsPassword?: boolean;
  /** True if decryption failed for this item. */
  decryptError?: boolean;
}

export interface FolderView { id: string; name: string; revisionDate: string }
export interface CollectionView { id: string; organizationId: string; name: string; readOnly: boolean }
export interface OrgView { id: string; name: string }

export interface VaultView {
  ciphers: CipherView[];
  folders: FolderView[];
  collections: CollectionView[];
  orgs: OrgView[];
  syncedAt: number;
}

const hostOf = (u: string) => { try { return new URL(u.includes('://') ? u : `https://${u}`).hostname; } catch { return ''; } };

/** The hostnames of an item's websites. */
export const hostsOf = (uris: { uri: string }[] | undefined): string[] => (uris ?? []).map((u) => hostOf(u.uri.trim())).filter(Boolean);

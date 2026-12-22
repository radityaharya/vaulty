/**
 * The letter that stands for an item, or null when an icon says more (IP addresses, names without letters or digits).
 * A leading tag is skipped, so "[Work] GitLab" and "[Work] VPN" get G and V.
 */
export function monogram(name: string): string | null {
  if (/^\s*\d{1,3}(\.\d{1,3}){3}\b/.test(name)) return null;
  const rest = name.replace(/^\s*(\[[^\]]*\]|\([^)]*\))/, '');
  const first = /[\p{L}\p{N}]/u;
  return (first.exec(rest) ?? first.exec(name))?.[0].toUpperCase() ?? null;
}

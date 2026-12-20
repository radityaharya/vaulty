/* Part of Vaulty, GPL-3.0-only. Minimal CBOR encoder: only what a COSE key and a "none" attestation object need. */

/** A value that is already CBOR (a nested map), as opposed to a Uint8Array, which encodes as a byte string. */
export class Nested { constructor(readonly bytes: Uint8Array) {} }
type Item = number | string | Uint8Array | Nested;

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of parts) { out.set(x, o); o += x.length; }
  return out;
};

function head(major: number, n: number): Uint8Array {
  const m = major << 5;
  if (n < 24) return Uint8Array.of(m | n);
  if (n < 0x100) return Uint8Array.of(m | 24, n);
  if (n < 0x10000) return Uint8Array.of(m | 25, n >> 8, n & 0xff);
  throw new Error('cbor: length too large');
}

function enc(v: Item): Uint8Array {
  if (v instanceof Nested) return v.bytes;
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === 'string') { const b = new TextEncoder().encode(v); return concat([head(3, b.length), b]); }
  return concat([head(2, v.length), v]);
}

export const cbor = {
  /** Entries are written in the given order, so callers control canonical (CTAP2) key order. */
  map(entries: [number | string, Item][]): Uint8Array {
    return concat([head(5, entries.length), ...entries.flatMap(([k, v]) => [enc(k), enc(v)])]);
  },
  nested: (bytes: Uint8Array) => new Nested(bytes),
};

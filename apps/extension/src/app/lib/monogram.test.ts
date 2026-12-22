import { expect, test } from 'bun:test';
import { monogram } from './monogram';

test.each([
  ['GitHub', 'G'], ['[AEON] Gitlab', 'G'], ['[AEON] VPN', 'V'], ['(old) mail', 'M'], ['[AEON]', 'A'], ['  "quoted"', 'Q'],
  ['1Password', '1'], ['écran', 'É'], ['10.123.38.171', null], ['10.0.0.1:8080 admin', null], ['???', null], ['', null],
] as const)('%s -> %s', (name, want) => expect(monogram(name)).toBe(want));

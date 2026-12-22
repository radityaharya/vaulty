import { expect, test } from 'bun:test';
import { anyMatches, isFillable, sameHost, uriMatches } from './match';

const m = (uri: string, page: string, match: number | null = null) => uriMatches({ uri, match }, page);

test('domain match: subdomains of the same registrable domain', () => {
  expect(m('https://github.com/login', 'https://gist.github.com/x')).toBe(true);
  expect(m('github.com', 'https://www.github.com/')).toBe(true);
  expect(m('https://foo.co.uk', 'https://bar.foo.co.uk')).toBe(true);
});
test('domain match: look-alikes and different registrable domains do not match', () => {
  expect(m('https://github.com', 'https://github.com.evil.com')).toBe(false);
  expect(m('https://github.com', 'https://evilgithub.com')).toBe(false);
  expect(m('https://foo.co.uk', 'https://bar.co.uk')).toBe(false);
  expect(m('https://a.github.io', 'https://b.github.io')).toBe(false); // private suffix list: github.io is a public suffix
});
test('localhost and IPs match by hostname only', () => {
  expect(m('http://localhost:3000', 'http://localhost:8080')).toBe(true);
  expect(m('http://127.0.0.1', 'http://127.0.0.2')).toBe(false);
  expect(m('http://site-a.localhost:1', 'http://site-b.localhost:1')).toBe(false);
});
test('host match compares hostname and port', () => {
  expect(m('https://a.example.com:8443', 'https://a.example.com:8443/x', 1)).toBe(true);
  expect(m('https://a.example.com', 'https://b.example.com', 1)).toBe(false);
  expect(m('https://a.example.com:1', 'https://a.example.com:2', 1)).toBe(false);
});
test('startsWith, exact, regex, never', () => {
  expect(m('https://example.com/app', 'https://example.com/app/login', 2)).toBe(true);
  expect(m('https://example.com/app', 'https://example.com/other', 2)).toBe(false);
  expect(m('https://example.com/a', 'https://example.com/a', 3)).toBe(true);
  expect(m('https://example.com/a', 'https://example.com/a/b', 3)).toBe(false);
  expect(m('^https://[a-z]+\\.example\\.com/', 'https://x.example.com/p', 4)).toBe(true);
  expect(m('(', 'https://x.example.com/', 4)).toBe(false); // invalid regex never matches, never throws
  expect(m('https://example.com', 'https://example.com', 5)).toBe(false);
});
test('non-web pages never match', () => {
  expect(isFillable('chrome://settings')).toBe(false);
  expect(isFillable('file:///etc/passwd')).toBe(false);
  expect(isFillable('chrome-extension://abc/popup.html')).toBe(false);
  expect(m('https://example.com', 'file:///x')).toBe(false);
  expect(anyMatches([{ uri: '', match: null }], 'https://example.com')).toBe(false);
});
test('same host: subdomains and ports are told apart, www is not', () => {
  const same = (uri: string, page: string) => sameHost({ uri, match: null }, page);
  expect(same('https://vault.example.com', 'https://vault.example.com/login')).toBe(true);
  expect(same('example.com', 'https://www.example.com/')).toBe(true);
  expect(same('https://chat.example.com', 'https://vault.example.com/')).toBe(false);
  expect(same('http://10.0.0.1:3000', 'http://10.0.0.1:8080/')).toBe(false);
  expect(same('', 'https://example.com')).toBe(false);
});

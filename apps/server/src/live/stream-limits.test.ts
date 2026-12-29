import { expect, it } from 'vitest';
import { StreamLimits } from './stream-limits.js';

it('allows 20 streams per address and gives places back once', () => {
  const limits = new StreamLimits();
  const releases = Array.from({ length: 20 }, () => limits.take('203.0.113.9'));
  expect(limits.take('203.0.113.9')).toBe('address');
  expect(limits.take('203.0.113.10')).toBeTypeOf('function');
  const [first] = releases;
  if (typeof first !== 'function') throw new Error('no place');
  first();
  first();
  expect(limits.take('203.0.113.9')).toBeTypeOf('function');
  expect(limits.take('203.0.113.9')).toBe('address');
});

it('allows 200 streams in total', () => {
  const limits = new StreamLimits();
  for (let i = 0; i < 200; i++) expect(limits.take(`203.0.113.${i}`)).toBeTypeOf('function');
  expect(limits.take('198.51.100.1')).toBe('total');
});

it('counts an IPv6 network as one address and unwraps IPv4', () => {
  const limits = new StreamLimits();
  for (let i = 0; i < 20; i++) limits.take(`2001:db8:1:2::${i.toString(16)}`);
  expect(limits.take('2001:db8:1:2:ffff::1')).toBe('address');
  expect(limits.take('2001:db8:1:3::1')).toBeTypeOf('function');
  for (let i = 0; i < 20; i++) limits.take('::ffff:203.0.113.9');
  expect(limits.take('203.0.113.9')).toBe('address');
  expect(limits.take('::ffff:203.0.113.10')).toBeTypeOf('function');
});

import { randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { phonesIn } from './phones-in';

describe('phonesIn', () => {
  it.each([
    '+919876543210',
    '919876543210',
    '9876543210',
    '09876543210',
    '98765 43210',
    '+91 98765 43210',
    '+91-98765-43210',
    '91 98765 43210',
    '%2B919876543210',
    // The old pattern took any ten digits after 91, so this one still counts.
    '911234567890',
  ])('finds %s in a sentence, a field and a link', (n) => {
    expect(phonesIn({ note: `Call ${n} for keys` })).not.toEqual([]);
    expect(phonesIn({ phone: n })).not.toEqual([]);
    expect(phonesIn({ url: `https://wa.me/${n}?text=hello` })).not.toEqual([]);
  });

  it('finds a known number even joined to other characters', () => {
    const known = ['+919876543210'];
    expect(phonesIn({ a: 'id9876543210x' }, known)).toEqual(['9876543210']);
    expect(phonesIn({ a: 'x98765 43210x' }, known)).toEqual(['9876543210']);
    expect(phonesIn({ a: 'nothing here' }, known)).toEqual([]);
  });

  it('is not set off by the digits inside an id, a signature, a time or a size', () => {
    expect(
      phonesIn({
        id: 'aaaaaaaa-bbbb-4ccc-8ddd-919876543210',
        url: '/api/v1/files/x/content?exp=1797491784&sig=c3d919876543210fa0b',
        at: '2026-12-17T07:14:47.898Z',
        width: 1600,
      }),
    ).toEqual([]);
    for (let i = 0; i < 5000; i++)
      expect(phonesIn({ id: randomUUID(), sig: randomBytes(32).toString('hex') })).toEqual([]);
  });
});

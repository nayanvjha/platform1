import { describe, expect, it } from 'vitest';
import { cityName, nearbyCities } from './places';

describe('cityName', () => {
  it('reads a city slug as a name', () => {
    expect(cityName('gurugram')).toBe('Gurugram');
    expect(cityName('new-delhi')).toBe('New Delhi');
    expect(cityName('')).toBe('');
  });
});

describe('nearbyCities (INT-03 FR-8)', () => {
  it('names the other cities of the same metropolitan area, both ways, and never the city itself', () => {
    expect(nearbyCities('gurugram')).toContain('faridabad');
    expect(nearbyCities('faridabad')).toContain('gurugram');
    expect(nearbyCities('gurugram')).not.toContain('gurugram');
    expect(nearbyCities('mumbai')).not.toContain('gurugram');
  });
  it('has nothing to offer for a city it does not know', () => {
    expect(nearbyCities('indore')).toEqual([]);
  });
});

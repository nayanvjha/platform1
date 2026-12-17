import { describe, expect, it } from 'vitest';
import { cityName } from './places';

describe('cityName', () => {
  it('reads a city slug as a name', () => {
    expect(cityName('gurugram')).toBe('Gurugram');
    expect(cityName('new-delhi')).toBe('New Delhi');
    expect(cityName('')).toBe('');
  });
});

import { describe, expect, it } from 'vitest';
import {
  cityInSearch,
  cityMatches,
  cityNamed,
  citySlug,
  nobodyInCity,
  nobodyInCityLine,
} from './city-search';
import { cityName } from './places';

const city = (slug: string) => ({ slug, name: cityName(slug) });

describe('cityMatches (PT-01 FR-2)', () => {
  it('finds a city by its name, in any case, and by nothing typed at all', () => {
    expect(cityMatches(city('gurugram'), ' GURU ')).toBe(true);
    expect(cityMatches(city('gurugram'), '')).toBe(true);
    expect(cityMatches(city('gurugram'), 'pune')).toBe(false);
  });

  it.each([
    ['gurugram', 'गुरु'],
    ['gurugram', 'गुड़गांव'],
    ['gurugram', 'Gurgaon'],
    ['new-delhi', 'दिल्ली'],
    ['mumbai', 'मुंबई'],
    ['bengaluru', 'बैंगलोर'],
    ['varanasi', 'बनारस'],
  ])('finds %s by another name for it: %s', (slug, typed) => {
    expect(cityMatches(city(slug), typed)).toBe(true);
  });

  it('reads a letter with and without its dot as the same letter', () => {
    expect(cityMatches(city('gurugram'), 'गुडगांव')).toBe(true);
    expect(cityMatches(city('faridabad'), 'फरीदाबाद')).toBe(true);
    // One letter with a built-in dot (U+095C) and the pair (U+0921 U+093C).
    expect(cityMatches(city('gurugram'), 'गु\u095cगांव')).toBe(true);
  });

  it('a city with no other names is still found by its name', () => {
    expect(cityMatches(city('brand-new-town'), 'new town')).toBe(true);
  });
});

describe('cityNamed', () => {
  const list = [city('new-delhi'), city('gurugram'), city('pune')];
  it('takes a whole name in either language, never a part of one', () => {
    expect(cityNamed(list, 'गुरुग्राम')?.slug).toBe('gurugram');
    expect(cityNamed(list, ' gurgaon ')?.slug).toBe('gurugram');
    expect(cityNamed(list, 'gur')).toBeUndefined();
    expect(cityNamed(list, '')).toBeUndefined();
  });
});

describe('citySlug (INT-01 FR-6)', () => {
  it.each([
    ['Indore', 'indore'],
    [' Gurgaon ', 'gurugram'],
    ['गुरुग्राम', 'gurugram'],
    ['New Delhi', 'new-delhi'],
    ['Delhi', 'delhi'],
    ['Indore, Madhya Pradesh', 'indore'],
    ['Brand New Town', 'brand-new-town'],
  ])('%s is %s', (typed, slug) => {
    expect(citySlug(typed)).toBe(slug);
  });

  it('gives nothing for words that hold no name it could filter by', () => {
    expect(citySlug('')).toBeNull();
    expect(citySlug('  ,  ')).toBeNull();
    expect(citySlug('मेरा शहर')).toBeNull();
    expect(citySlug('a'.repeat(61))).toBeNull();
  });
});

describe('cityInSearch', () => {
  it.each([
    ['plumber Noida', ['noida'], 'plumber'],
    ['plumber in greater noida', ['greater-noida'], 'plumber'],
    ['Gurgaon carpenter', ['gurugram'], 'carpenter'],
    ['carpenter, Bangalore', ['bengaluru'], 'carpenter'],
    ['नोएडा में plumber', ['noida'], 'plumber'],
    ['architect new delhi', ['new-delhi', 'delhi'], 'architect'],
    ['Pune', ['pune'], ''],
  ])('%s', (typed, slugs, rest) => {
    expect(cityInSearch(typed)).toEqual({ slugs, rest });
  });
  it.each(['plumber', 'goan tiles', 'home in a hurry', ''])('no city in "%s"', (typed) => {
    expect(cityInSearch(typed)).toBeNull();
  });
});

describe('nobodyInCityLine', () => {
  it('finds the line that says a city was left out, and only that', () => {
    const line = nobodyInCity('Noida');
    expect(nobodyInCityLine(['City: Pune', line])).toBe(line);
    expect(nobodyInCityLine(['City: Noida'])).toBeNull();
  });
});

import type { Idea } from '@tatva/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { bandsFrom, feedPath, readCities } from '@/lib/web-ideas';
import { BandLinks, IdeasGrid, ideasHref, projectAsked, WEB_IDEAS_COPY } from './IdeasGrid';

const idea: Idea = {
  id: '00000000-0000-4000-8000-000000000001',
  project_id: '00000000-0000-4000-8000-000000000101',
  project_title: 'Warm living',
  professional: { id: 'p', slug: 'meera', display_name: 'Meera Shah', verified: true },
  image: {
    file_id: 'f',
    display: 'https://x/d',
    thumb: null,
    w400: 'https://x/w400',
    w800: null,
    width: 800,
    height: 600,
    placeholder_hash: null,
    alt: 'Living room by Meera Shah',
  },
  room_type: 'living',
  styles: [],
  caption: null,
  is_main: true,
  pair: null,
  published_at: '2026-11-01T00:00:00.000Z',
  is_sample: true,
};

describe('EC-I-10 web Ideas (EC-007)', () => {
  it('keeps the project the member came from, so a save there proposes its board (PT-04 FR-1)', () => {
    const P = '00000000-0000-4000-8000-0000000000aa';
    expect([
      projectAsked(P),
      projectAsked('x"'),
      projectAsked([P]),
      projectAsked(undefined),
    ]).toEqual([P, null, null, null]);
    expect(renderToStaticMarkup(<IdeasGrid ideas={[idea]} project={P} />)).toContain(
      `href="/ideas/${idea.id}?project=${P}"`,
    );
    const filters = renderToStaticMarkup(<BandLinks bands={{}} project={P} />);
    expect(filters.match(/href="/g)!.length).toBe(filters.split(`project=${P}"`).length - 1);
  });

  it('cards show the photo, who made it and Sample; never a price or product', () => {
    const out = renderToStaticMarkup(<IdeasGrid ideas={[idea]} />);
    expect(out).toContain('href="/ideas/00000000-0000-4000-8000-000000000001"');
    expect(out).toContain('alt="Living room by Meera Shah"');
    expect(out).toContain('By Meera Shah');
    // As on the phone, the card names the room under the photo.
    expect(out).toContain('>Warm living<');
    expect(out).toContain(WEB_IDEAS_COPY.sample);
    expect(out).not.toMatch(/₹|\bRs\b|price|buy/i);
  });

  it("PT-03 FR-3: the maker's name opens their profile, apart from the link to the idea", () => {
    const out = renderToStaticMarkup(<IdeasGrid ideas={[{ ...idea, place: 'Sector 56' }]} />);
    const links = [...out.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/g)];
    expect(links.map((l) => l[1])).toEqual([`/ideas/${idea.id}`, '/professionals/meera']);
    expect(links[0]![2]).not.toContain('Meera Shah<');
    expect(links[1]![2]).toBe('By Meera Shah');
    expect(out).toContain('</a>, Sector 56');
  });

  it('PT-03 AC-7: every one of 20 sampled cards has image alt text and its caption', () => {
    const rooms = ['living', 'kitchen', 'bedroom', 'dining'] as const;
    const sample: Idea[] = Array.from({ length: 20 }, (_, n) => ({
      ...idea,
      id: `00000000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`,
      project_title: `Fixture home ${n}`,
      room_type: rooms[n % rooms.length]!,
      // As the server writes it: the room, then the maker.
      image: { ...idea.image, alt: `${rooms[n % rooms.length]} ${n} by Meera Shah` },
      is_sample: n % 2 === 0,
    }));
    const cards = renderToStaticMarkup(<IdeasGrid ideas={sample} />)
      .split('<li')
      .slice(1);
    expect(cards).toHaveLength(20);
    cards.forEach((card, n) => {
      expect(card, `card ${n}`).toContain(`alt="${sample[n]!.image.alt}"`);
      expect(card, `card ${n}`).toContain(`>Fixture home ${n}<`);
      expect(card, `card ${n}`).toContain('By Meera Shah');
    });
  });

  it('reads only known tags from the address and builds the API path', () => {
    expect(bandsFrom({ home_type: '2bhk', budget: 'cheap', room_size: ['a', 'b'] })).toEqual({
      home_type: '2bhk',
    });
    expect(feedPath({ budget: 'comfort' }, undefined)).toBe('/ideas?limit=24&budget=comfort');
    expect(feedPath({}, 'x'.repeat(3000))).toBe('/ideas?limit=24');
    expect(ideasHref({ room_size: 'compact' }, 'abc')).toBe('/ideas?room_size=compact&cursor=abc');
  });

  describe('SMC-07 city', () => {
    const cities = [
      { slug: 'gurugram', name: 'Gurugram', idea_count: 9 },
      { slug: 'new-delhi', name: 'New Delhi', idea_count: 2 },
    ];
    it('is read from the address only when the server lists it', () => {
      expect(bandsFrom({ city: 'new-delhi', budget: 'comfort' }, cities)).toEqual({
        city: 'new-delhi',
        budget: 'comfort',
      });
      expect(bandsFrom({ city: 'mumbai' }, cities)).toEqual({});
      expect(bandsFrom({ city: 'new-delhi' })).toEqual({});
      expect(feedPath({ city: 'new-delhi' }, undefined)).toBe('/ideas?limit=24&city=new-delhi');
    });
    it('is a group of links with two cities and absent with fewer', () => {
      const out = renderToStaticMarkup(
        <BandLinks bands={{ city: 'new-delhi', home_type: '2bhk' }} cities={cities} />,
      );
      expect(out).toContain('aria-label="City"');
      expect(out).toContain('href="/ideas?home_type=2bhk&amp;city=gurugram"');
      // The chosen city links to the feed without it, and the other filters keep it.
      expect(out).toContain('href="/ideas?home_type=2bhk"');
      expect(out).toContain('href="/ideas?home_type=3bhk&amp;city=new-delhi"');
      for (const few of [[], cities.slice(0, 1)])
        expect(renderToStaticMarkup(<BandLinks bands={{}} cities={few} />)).not.toContain('City');
    });
    it('the page asks the server which cities there are, and offers none below two', async () => {
      const answer = (data: unknown) =>
        vi.stubGlobal(
          'fetch',
          vi.fn(() => Promise.resolve(new Response(JSON.stringify(data), { status: 200 }))),
        );
      vi.stubEnv('API_INTERNAL_URL', 'http://api.test');
      vi.stubEnv('WEB_FORWARD_SECRET', '');
      answer({ data: cities });
      expect((await readCities()).map((c) => c.slug)).toEqual(['gurugram', 'new-delhi']);
      expect(vi.mocked(fetch).mock.calls[0]![0]).toBe('http://api.test/api/v1/taxonomy/cities');
      answer({ data: cities.slice(0, 1) });
      expect(await readCities()).toEqual([]);
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    });
  });

  it('filter links toggle one choice per group and mark the chosen one', () => {
    const out = renderToStaticMarkup(<BandLinks bands={{ home_type: '2bhk' }} />);
    expect(out).toContain('aria-current="true"');
    // The chosen chip links to the feed without it; another chip replaces it.
    expect(out).toContain('href="/ideas"');
    expect(out).toContain('href="/ideas?home_type=3bhk"');
    expect(out).toContain('href="/ideas?home_type=2bhk&amp;budget=essential"');
  });
});

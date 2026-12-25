import { describe, expect, it } from 'vitest';
import { containsLink, screenContact, screenPublic, screenText } from './text-screen';
import { containsAddress } from './address-screen';

describe('screenText (TC-6a, D-TC-92)', () => {
  it('holds phone numbers in the shapes people type', () => {
    for (const t of ['Call 98765 43210', 'ring +91 98765-43210 please', '09876543210']) {
      expect(screenText(t), t).toBe('phone');
    }
  });

  it('holds links: schemes, www addresses and short links', () => {
    for (const t of [
      'see https://example.com/board',
      'HTTP://EXAMPLE.COM',
      'www.example.in has more',
      'my shop bit.ly/abc',
      'message me wa.me/919876543210',
      '(tinyurl.com/xyz)',
    ]) {
      expect(screenText(t), t).not.toBeNull();
    }
    expect(screenText('www.example.in')).toBe('link');
  });

  it('lets ordinary descriptions through', () => {
    for (const t of [
      'Warm oak, lime plaster and brass for the 2BHK in Sector 57',
      'Budget 4.5 lakh, 12 x 14 ft room, done by March 2027',
      'Terracotta and teal. Not too busy.',
      'Ideas from habit.lyrics and robot.co', // words that only look like hosts, no slash
      '',
    ]) {
      expect(screenText(t), t).toBeNull();
    }
  });

  it('is quick on long text', () => {
    const long = 'a.'.repeat(5000) + 'www';
    const start = performance.now();
    expect(containsLink(long)).toBe(false);
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe('screenContact (PT-09)', () => {
  it.each([
    'Write to me at riya.sharma@example.com',
    'riya @ example . com please',
    'riya(at)example.com',
  ])('holds an email address: %s', (text) => {
    expect(screenContact(text)).toBe('email');
  });

  it('keeps the phone and link answers, and lets ordinary words through', () => {
    expect(screenContact('Call 98765 43210')).toBe('phone');
    expect(screenContact('See www.example.com')).toBe('link');
    expect(screenContact('Is this stone 600 x 600 @ Rs 90 a sq ft?')).toBeNull();
    expect(screenContact('Which paint shade is on the back wall?')).toBeNull();
  });
});

describe('screenPublic (HZ-05 AC-6, PT-08 AC-5)', () => {
  it.each([
    'Flat 402, Lotus Apartments',
    'House No. 4, MG Road',
    'Plot number 88, Sector 56',
    'H.No 23 Shanti Nagar',
    'Green Park Colony 452001',
    'B block, wing B-12, Palm Society',
    'Door #7, Station Street, 452 001',
    '12 MG Road, Indore',
    '12, MG Road, Pune',
    'come to 12 mg road',
    'Her home is 45 Station Street',
    'Flat 12, Green Heights',
    'Flat 302, Prestige Heights, Whitefield',
    'Flat 12, Baner',
    'B-204 Green Heights, Whitefield',
    'B-402, Lotus Apartments, Baner',
    'A-14 Vasant Vihar, New Delhi',
    '#45, 3rd Cross, Indiranagar, Bengaluru',
    '2nd floor, 14/3 Residency Road, Bengaluru',
    '12/3, 4th Cross, Indiranagar',
    'Lives at 21, 4th Cross, Indiranagar 560038',
    'Tower 5, DLF Phase 2',
    '221B Baker Street',
    '45 Anna Salai, Chennai',
    'SCF 12, Phase 7, Mohali',
    'Flat 7, Shanti Kunj, Borivali West',
    'C 14, Sector 50, Noida',
    'House 221, Sector 15A, Faridabad',
    '3rd floor, Sai Krupa Building, FC Road, Pune',
    'They live at 402 Lodha Palava, Dombivli',
    'A/12 Ganga Society, Satellite, Ahmedabad',
    '8-2-293/82, Road No. 10, Banjara Hills',
    'Address: 77 Model Town, Ludhiana',
    'Ground floor, 5 Hauz Khas Village',
    'E-9/14 Vasant Vihar',
    '22 Civil Lines, Jaipur',
    'C-45 Greater Kailash, New Delhi',
    'Flat no. 1203, Tower B, Godrej Woods',
    'Flat 5B, Silver Oaks, Powai',
    'Villa 23 Palm Meadows, Whitefield',
    'H.No. 1-8-303/34, Begumpet, Hyderabad',
    'SCO 45, Sector 29, Gurugram',
    '12 station road, indore',
    'Flat-402, Baner, Pune',
    'Lotus Apartments, flat 402',
    'House no 4, behind the temple, mg road',
    'My home is in Indore 452001',
    'फ्लैट 12, एमजी रोड',
  ])('holds a postal address: %s', (text) => {
    expect(screenPublic(text)).toBe('address');
  });

  it('keeps the phone, link and email answers', () => {
    expect(screenPublic('Call 98765 43210')).toBe('phone');
    expect(screenPublic('See www.example.com')).toBe('link');
    expect(screenPublic('asha@example.com')).toBe('email');
  });

  it.each([
    'They finished our 3 BHK flat in Sector 57 two weeks early',
    'The road outside is noisy, so they fitted double glazing',
    'Phase 2 took longer than phase 1, but the kitchen is lovely',
    'It cost Rs 450000 in all, as quoted',
    'Rs 4,50,000 for the house, 2 bathrooms',
    'A 30 by 40 feet plot, 2 floors',
    'Block 1 of the work was painting',
    'They repaired 3 broken street lights',
    'A 12 ft road runs past the plot',
    'Done in 4 weeks, the road was dug up all along',
    'In 2024 MG Road was dug up and they still came',
    'They have built 2 bedroom apartments like ours before',
    '3/4 of the house layout changed, all for the better',
    'For plot 40, Rahul drew three options',
    'Used C-17 fittings, very neat',
    'Rated 5, they deserve it. Lovely team',
    'We paid 650000 for our 2 BHK apartment',
    'Budget was 500000 for the apartment',
    'The project in Sector 57 cost 850000 in total',
    'Phase 1 cost 450000 and phase 2 was free',
    'They did our house 2 times and the street noise is gone',
    'Our block 3 apartment looks new',
    'Shade A-12 suits our apartment',
    'We picked laminate #45 for the society clubhouse',
    '#1 designer in our society',
    'Finished 4 Bedroom Apartments on time',
    'We live in Sector 57, flat 3 BHK',
    'Paid 650000. Worth it',
    'Our flat on the 12th floor gets sun, and Priya used that well',
    'Wardrobe W-2 and unit K-14 were remade free',
    'Painted with Asian Paints 8292, a warm grey',
    'They know Indiranagar and HSR Layout well',
    'Took 45 days. Sharma ji checked daily',
    'Plot 40 is north facing, so they moved the kitchen',
    'Final bill was Rs 7,45,000 against a quote of 7,20,000',
    'हमारा घर 2 महीने में तैयार हुआ',
  ])('lets an ordinary review through: %s', (text) => {
    expect(screenPublic(text)).toBeNull();
  });

  it('reads addresses inside a long review, and is quick on hostile text', () => {
    const talk = 'The team was kind and the kitchen is lovely. We had 3 visits in all. '.repeat(40);
    expect(screenPublic(talk)).toBeNull();
    expect(screenPublic(`${talk}Come to 12 MG Road, Indore. ${talk}`)).toBe('address');
    for (const bit of ['12 Aa ', 'Flat 1', 'A-1 ', '#1,', '12,', 'Aa 452 ', 'flat no. ', 'घर 1 ']) {
      const start = performance.now();
      containsAddress(bit.repeat(Math.ceil(20_000 / bit.length)));
      expect(performance.now() - start, bit).toBeLessThan(200);
    }
  });
});

import { expect, test } from '@playwright/test';

/**
 * PT-03 on the stub: a guest opens an idea and sees where its picture came from, the maker with the
 * area, related ideas with their own labels, the widened-rail line, and a way to the professional.
 */
const PUBLIC = 'http://localhost:3000';
const IDEA = '00000000-0000-4000-8000-0000000d0301';
const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#b9a88c"/></svg>`;

test.describe('idea detail with source labels (PT-03)', () => {
  test.beforeEach(({ page }) =>
    page.route(/said-photo\.jpg|\/images\//, (r) =>
      r.fulfill({ contentType: 'image/svg+xml', body: PICTURE }),
    ),
  );

  test('a guest sees the label, the maker and area, and the related rail', async ({ page }) => {
    await page.goto(`${PUBLIC}/ideas/${IDEA}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Courtyard kitchen');
    const detail = page.locator('section').first();
    await expect(detail.getByTestId('idea-source')).toHaveText('Real project');
    // The SMC-07 line is not repeated when the source label is there.
    await expect(page.getByTestId('declared-ai')).toHaveCount(0);
    await expect(page.getByText('By Stub Studio, Sector 56.')).toBeVisible();
    const related = page.locator('section[aria-labelledby="related"]');
    await expect(
      related.getByText('Only a few ideas share this room so far', { exact: false }),
    ).toBeVisible();
    await expect(related.getByTestId('idea-source')).toHaveText([
      'Real project',
      'Made with Tatva AI',
    ]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });

  test('the professional link goes to their profile', async ({ page }) => {
    await page.goto(`${PUBLIC}/ideas/${IDEA}`);
    const link = page.getByRole('link', { name: 'See the professional' });
    await expect(link).toHaveAttribute('href', '/professionals/stub-studio');
  });
});

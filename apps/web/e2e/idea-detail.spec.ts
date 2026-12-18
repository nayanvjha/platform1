import { expect, test } from '@playwright/test';

/**
 * PT-03 on the stub (section 14): a guest opens an idea the server labels. The page says where the
 * picture came from once, names the maker with the project's area, links to the professional, and
 * the related rail says it widened (fewer than 4 ideas share the room) with each tile's own label.
 * The labels come from the server only while `mvx_idea_source_labels` is on; the stub sends them.
 */
const PUBLIC = 'http://localhost:3000';
const IDEA = '00000000-0000-4000-8000-0000000d0801';
/** A plain picture, so nothing waits on the network. */
const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#b9a88c"/></svg>`;

test.describe('idea detail source labels (PT-03)', () => {
  test.beforeEach(({ page }) =>
    page.route(/said-photo\.jpg|\/images\//, (r) =>
      r.fulfill({ contentType: 'image/svg+xml', body: PICTURE }),
    ),
  );

  test('a guest sees the label, the maker and area, and the widened related rail', async ({
    page,
  }) => {
    await page.goto(`${PUBLIC}/ideas/${IDEA}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Terrace living room');
    const main = page.locator('article').first();
    // The detail's own label, said once (the SMC-07 line is not repeated beside it).
    const labels = main.getByTestId('idea-source');
    await expect(labels.first()).toHaveText('Real project');
    await expect(main.getByTestId('declared-ai')).toHaveCount(0);
    await expect(main.getByText('By Stub Studio, Indiranagar')).toBeVisible();

    const related = page.getByRole('region', { name: 'Related ideas' });
    await expect(
      related.getByText(
        'Only a few ideas share this room so far, so these also share a style, trade or area.',
      ),
    ).toBeVisible();
    await expect(related.getByTestId('idea-source')).toHaveText('Licensed photograph');
    // A related idea with no area names the maker only.
    await expect(related.getByText('By Stub Studio', { exact: true })).toBeVisible();

    await main.getByRole('link', { name: 'See the professional' }).click();
    await expect(page).toHaveURL(/\/professionals\/stub-studio$/);
  });
});

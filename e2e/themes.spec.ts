import { expect, test } from '@playwright/test';

const EXPECTED_CANVAS: Record<string, string> = {
  'white-blue': 'rgb(244, 248, 252)',
  'navy-gold': 'rgb(8, 16, 32)',
  'black-silver': 'rgb(6, 7, 9)',
  'green-orange': 'rgb(7, 20, 17)',
};

for (const [theme, expectedBg] of Object.entries(EXPECTED_CANVAS)) {
  test(`renders official Liquid Glass theme "${theme}" with exact canvas color`, async ({
    page,
  }) => {
    await page.addInitScript((selectedTheme: string) => {
      window.localStorage.setItem('samaan.prefs.v1', JSON.stringify({ theme: selectedTheme }));
    }, theme);

    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bodyBg).toBe(expectedBg);
  });
}

test('Outdoor Sunlight High-Contrast overrides any dark theme to pure white with zero blur', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'samaan.prefs.v1',
      JSON.stringify({ theme: 'navy-gold', sunlight: true }),
    );
  });

  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('data-sunlight', 'on');

  const styles = await page.evaluate(() => {
    const glass = document.querySelector('.glass');
    return {
      bodyBg: getComputedStyle(document.body).backgroundColor,
      backdrop: glass ? getComputedStyle(glass).backdropFilter : 'none',
    };
  });

  expect(styles.bodyBg).toBe('rgb(255, 255, 255)');
  expect(styles.backdrop).toBe('none');
});

test('1-click Glass OFF mode removes backdrop-filter completely', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'samaan.prefs.v1',
      JSON.stringify({ theme: 'white-blue', glassEnabled: false }),
    );
  });

  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('data-glass', 'off');

  const backdrop = await page.evaluate(() => {
    const glass = document.querySelector('.glass');
    return glass ? getComputedStyle(glass).backdropFilter : 'none';
  });
  expect(backdrop).toBe('none');
});

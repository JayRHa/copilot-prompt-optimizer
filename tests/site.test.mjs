import { chromium } from '@playwright/test';
import test from 'node:test';
import assert from 'node:assert/strict';

test('walkthrough switches real screenshots without sending the sample to a provider', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const external = [];
  page.on('request', r => { if (/^https?:/.test(r.url())) external.push(r.url()); });
  await page.goto(new URL('../docs/index.html', import.meta.url).href);
  await page.click('#after');
  assert.equal(await page.locator('#shot').getAttribute('src'), 'work-result.webp');
  await page.click('#preview');
  assert.ok(await page.locator('dialog').isVisible());
  await page.keyboard.press('Escape');
  await page.click('#undo');
  assert.equal(await page.locator('#shot').getAttribute('src'), 'work-filled.webp');
  for (const width of [320, 390, 870, 1440]) {
    await page.setViewportSize({width, height: 900});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
  assert.deepEqual(external, []);
});

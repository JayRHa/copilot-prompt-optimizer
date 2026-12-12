import { chromium, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const example = JSON.parse(
  readFileSync(new URL('../deployment/organization.example.json', import.meta.url)),
);
test('managed Entra connection locks fields and requires a fresh sign-in after changes', async (t) => {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging'],
    viewport: { width: 1250, height: 1040 },
    deviceScaleFactor: 2,
  });
  t.after(() => context.close());
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', {
    path: process.env.EXTENSION_DIR || fileURLToPath(new URL('../extension', import.meta.url)),
  });
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const url = 'chrome-extension://' + id + '/options.html';
  await context.route('**/*', (route) => {
    const dest = new URL(route.request().url());
    if (dest.protocol !== 'https:') return route.continue();
    if (
      dest.origin === 'https://login.microsoftonline.com' &&
      dest.pathname === '/' + example.TenantId + '/oauth2/v2.0/token'
    )
      return route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { token_type: 'Bearer', expires_in: 3600, access_token: 'test-session-value' },
      });
    if (
      dest.origin === example.Endpoint &&
      route.request().headers().authorization === 'Bearer test-session-value'
    ) {
      return route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { choices: [{ finish_reason: 'stop', message: { content: 'Example' } }] },
      });
    }
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'authorization,content-type',
        },
      });
    return route.abort();
  });
  await worker.evaluate((policy) => {
    chrome.storage.managed.get = async () => policy;
    chrome.permissions.contains = async () => true;
  }, example);
  await page.addInitScript((policy) => {
    chrome.storage.managed.get = async () => policy;
    chrome.permissions.request = async () => true;
    chrome.identity.launchWebAuthFlow = async ({ url }) => {
      const query = new URL(url).searchParams;
      return query.get('redirect_uri') + '?code=example&state=' + query.get('state');
    };
  }, example);
  await page.goto(url);
  await expect(page.locator('#managed')).toContainText('Browserrichtlinie');
  for (const k of ['endpoint', 'deployment', 'auth'])
    await expect(page.locator('#' + k)).toBeDisabled();
  await expect(page.locator('#secret')).toBeHidden();
  await expect(page.locator('#remember')).toBeHidden();
  await expect(page.locator('#redirect')).toContainText(id);
  if (process.env.MANAGED_CAPTURE)
    await page.locator('main').screenshot({ path: process.env.MANAGED_CAPTURE });
  await page.getByRole('button', { name: 'Mit Microsoft anmelden' }).click();
  const status = page.getByRole('status');
  await expect(status).toContainText('Gespeichert');
  assert.equal(
    await worker.evaluate(async () =>
      Boolean((await chrome.storage.local.get('config')).config.secret),
    ),
    false,
  );
  await page.locator('#test').click();
  await expect(status).toContainText('erfolgreich');
  await worker.evaluate(
    (policy) => (chrome.storage.managed.get = async () => ({ ...policy, Deployment: 'another' })),
    example,
  );
  await page.locator('#test').click();
  await expect(status).toContainText('zuerst');
  await page.locator('#forget').click();
  await expect(page.locator('#endpoint')).toHaveValue(example.Endpoint);
  await expect(page.locator('#test')).toBeDisabled();
});

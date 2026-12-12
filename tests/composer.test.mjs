import { chromium, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// Standalone DOM tests on local HTML. No extension installation or live network.
const manifest = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url)));
const script = fileURLToPath(new URL('../extension/copilot.js', import.meta.url));

test('chat and task composer behavior with a simulated runtime', async (t) => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chromium' });
  t.after(() => browser.close());
  t.diagnostic(browser.version());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<form style="display:flex"><textarea maxlength="12" id="userInput"></textarea><button type="submit">Send</button></form>',
    }),
  );
  await page.goto('https://copilot.microsoft.com/chats');
  await page.evaluate((data) => {
    window.chrome.runtime = {
      getManifest: () => data,
      sendMessage: async (message) => ({ text: message.prompt + ' <b>Text</b>' }),
    };
    document.querySelector('form').onsubmit = (event) => {
      event.preventDefault();
      document.body.dataset.sent = 'true';
    };
  }, manifest);
  await page.addScriptTag({ path: script });
  const star = page.getByRole('button', { name: /Foundry/ });
  const input = page.locator('#userInput');
  await input.fill('Windows');
  await star.click();
  await expect(page.getByRole('status')).toContainText('passt nicht');
  await expect(input).toHaveValue('Windows');
  await expect(page.getByRole('textbox', { name: 'Vorschlag zum Kopieren' })).toHaveValue(
    'Windows <b>Text</b>',
  );
  await expect(page.getByRole('button', { name: /wiederherstellen/ })).toHaveCount(0);
  await input.evaluate((el) => el.removeAttribute('maxlength'));
  await star.click();
  await expect(input).toHaveValue('Windows <b>Text</b>');
  await page.getByRole('button', { name: /wiederherstellen/ }).click();
  await expect(input).toHaveValue('Windows');
  await input.evaluate((el) => {
    history.pushState(null, '', '/cowork');
    const editable = document.createElement('div');
    editable.contentEditable = 'true';
    editable.className = 'ProseMirror';
    editable.style.minWidth = '160px';
    editable.setAttribute('role', 'textbox');
    el.replaceWith(editable);
  });
  const task = page.getByRole('textbox');
  await task.fill('Task');
  await star.click();
  await expect(task).toHaveText('Task <b>Text</b>');
  await expect(task.locator('b')).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveAttribute('data-sent', 'true');
});

test('keeps the star in the visible toolbar of the empty Cowork home editor', async (t) => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chromium' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<div>
      <div><div><span><span style="display:block;min-height:32px" contenteditable="true" role="textbox"
        aria-label="Start a task"><p><br></p></span></span></div></div>
      <div id="actions" style="display:flex;width:514px">
        <button role="radio" aria-label="Cowork" aria-checked="true">Cowork</button>
        <div style="display:contents"><button>Auto</button></div>
        <div style="display:contents"><button aria-label="Start dictation">Mic</button></div>
        <div style="display:grid;width:0;overflow:hidden"><div style="display:flex;width:0">
          <button aria-label="Send" disabled>Send</button>
        </div></div>
      </div>
    </div>`,
    }),
  );
  await page.goto('https://copilot.com/home');
  await page.evaluate((data) => {
    window.chrome.runtime = {
      getManifest: () => data,
      sendMessage: async (message) => ({ text: message.prompt + ' revised' }),
    };
  }, manifest);
  await page.addScriptTag({ path: script });
  const star = page.getByRole('button', { name: /Foundry/ });
  await expect(star).toBeVisible();
  await expect(star).toBeDisabled();
  await expect(
    page.locator('#actions > span').getByRole('button', { name: /Foundry/ }),
  ).toBeInViewport();
  const task = page.getByRole('textbox');
  await task.fill('Example\u200b\u200c');
  await star.click();
  await expect(task).toHaveText('Example revised');
  await task.evaluate((input) => input.setAttribute('aria-label', 'Message Copilot'));
  await expect(star).toHaveCount(1);
});

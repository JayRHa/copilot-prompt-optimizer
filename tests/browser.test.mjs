import { chromium, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';

const extension =
  process.env.EXTENSION_DIR || fileURLToPath(new URL('../extension', import.meta.url));
const origin = 'https://test-optimizer.services.ai.azure.com';
const draft = 'Fasse das Meeting zusammen';
const result = 'Fasse das Meeting in drei Stichpunkten zusammen.\nNenne die nächsten Schritte.';
const fixture = `<!DOCTYPE html><html lang="de"><head><style>
  body { margin: 20px; font: 16px system-ui; }
  form { display:flex; align-items:center; gap:8px; max-width:620px; border: 1px solid #bbb;
    border-radius: 22px; padding: 14px; }
  textarea,[contenteditable] { font:inherit; flex:1; white-space: pre-wrap; min-width:0; }
  textarea { resize:none; border:none; }
</style></head>
<body><textarea placeholder="Feedback zu Copilot"></textarea>
<form><textarea id="userInput" data-testid="composer-input" placeholder="Nachricht an Copilot"></textarea>
<button type="submit" data-testid="submit-button">Senden</button></form>
<script>
  document.querySelector('form').addEventListener('submit', event => {
    event.preventDefault();
    document.body.dataset.sent = 'true';
  });
  document.addEventListener('input', event => {
    document.body.dataset.input = event.target.value ?? event.target.innerText;
  });
</script></body></html>`;

test('unpacked add-on in Chromium', { timeout: 60000 }, async (t) => {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging'],
  });
  t.after(() => context.close());
  context.setDefaultTimeout(5000);
  // Branded Chrome and Edge no longer reliably support --load-extension.
  // Install only in this throwaway profile using the browser's testing API.
  const browser = context.browser();
  t.diagnostic(browser.version());
  const session = await browser.newBrowserCDPSession();
  await session.send('Extensions.loadUnpacked', { path: extension });
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
  const id = new URL(worker.url()).hostname;
  const calls = [];
  let reply = (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { choices: [{ finish_reason: 'stop', message: { content: result } }] },
    });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      if (route.request().method() === 'OPTIONS')
        return route.fulfill({
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Headers': 'api-key,content-type',
          },
        });
      calls.push(route.request().postDataJSON());
      return reply(route);
    }
    if (url.protocol === 'https:')
      return route.fulfill({ contentType: 'text/html', body: fixture });
    return route.continue();
  });
  const settings =
    context.pages().find((p) => p.url().startsWith('chrome-extension://')) ||
    (await context.newPage());
  await settings.goto('chrome-extension://' + id + '/options.html');
  // Headless Chromium cannot confirm a native optional permission prompt.
  // Grant only the intercepted test host in the two extension contexts.
  await settings.evaluate((host) => {
    chrome.permissions.request = async (spec) =>
      spec.origins.length === 1 && spec.origins[0] === host + '/*';
  }, origin);
  await worker.evaluate((host) => {
    chrome.permissions.contains = async (spec) =>
      spec.origins.length === 1 && spec.origins[0] === host + '/*';
  }, origin);
  const page = await context.newPage();
  await page.goto('https://copilot.microsoft.com/');
  const editor = page.locator('#userInput');
  const improve = page.getByRole('button', { name: 'Prompt mit Microsoft Foundry optimieren' });
  const undo = page.getByRole('button', { name: /Ursprünglichen Entwurf/ });
  await t.test(
    'credits the author in settings and the tooltip without changing the accessible button name',
    async () => {
      await expect(settings.getByRole('link', { name: 'by jannikreinhard.com' })).toHaveAttribute(
        'href',
        'https://jannikreinhard.com/',
      );
      await expect(improve).toHaveAttribute('title', /by jannikreinhard\.com$/);
    },
  );
  await t.test('stays idle until clicked and never handles synthetic clicks', async () => {
    await expect(improve).toHaveCount(1);
    await expect(improve).toBeDisabled();
    await editor.fill(draft);
    await expect(improve).toBeEnabled();
    await improve.evaluate((button) => button.click());
    await expect(page.getByRole('status')).toHaveCount(0);
    await improve.click();
    await expect(page.getByRole('status')).toContainText('zuerst');
    assert.equal(calls.length, 0);
    await expect(editor).toHaveValue(draft);
  });

  await settings.bringToFront();
  await settings.locator('#endpoint').fill(origin);
  await settings.locator('#deployment').fill('my-model');
  await settings.locator('#secret').fill('fictional-test-value');
  await settings.getByRole('button', { name: 'Speichern' }).click();
  await expect(settings.getByRole('status')).toContainText('Gespeichert');
  await t.test('keeps secrets out of the page and persistent storage by default', async () => {
    assert.equal(await settings.locator('#secret').inputValue(), '');
    assert.equal(
      await worker.evaluate(async () =>
        JSON.stringify(await chrome.storage.local.get(null)).includes('fictional-test-value'),
      ),
      false,
    );
    await settings.locator('#test').click();
    await expect(settings.getByRole('status')).toContainText('erfolgreich');
    assert.equal(calls.length, 1);
    assert.ok(!JSON.stringify(calls[0]).includes(draft));
  });

  await page.bringToFront();
  await t.test(
    'replaces a textarea draft, triggers input, supports undo and never submits',
    async () => {
      await improve.click();
      await expect(editor).toHaveValue(result);
      assert.equal(calls.at(-1).messages[1].content, draft);
      await expect(page.locator('body')).toHaveAttribute('data-input', result);
      await undo.click();
      await expect(editor).toHaveValue(draft);
      await expect(page.locator('body')).not.toHaveAttribute('data-sent', 'true');
    },
  );
  await t.test(
    'supports the Copilot consumer composer on copilot.microsoft.com/chats',
    async () => {
      await page.goto('https://copilot.microsoft.com/chats');
      await editor.evaluate((input) => {
        input.removeAttribute('id');
        input.placeholder = 'Ask anything';
      });
      const composer = page.getByTestId('composer-input');
      await composer.fill(draft);
      await improve.click();
      await expect(composer).toHaveValue(result);
      await expect(page.locator('body')).not.toHaveAttribute('data-sent', 'true');
      await page.goto('https://copilot.microsoft.com/');
      await editor.fill(draft);
    },
  );
  await t.test('preserves edits made while a response is pending', async () => {
    const success = reply;
    const pending = Promise.withResolvers();
    reply = (route) => pending.resolve(route);
    await improve.click();
    const route = await pending.promise;
    await expect(improve).toBeDisabled();
    await editor.fill('Neuer Entwurf');
    await success(route);
    reply = success;
    await expect(improve).toBeEnabled();
    await expect(editor).toHaveValue('Neuer Entwurf');
    await expect(undo).toHaveCount(0);
  });
  await t.test('does not apply an answer to another chat with the same draft', async () => {
    const success = reply;
    const pending = Promise.withResolvers();
    reply = (route) => pending.resolve(route);
    await improve.click();
    const route = await pending.promise;
    await page.evaluate(() => history.pushState(null, '', '/chat/other'));
    await success(route);
    reply = success;
    await expect(improve).toBeEnabled();
    await expect(editor).toHaveValue('Neuer Entwurf');
    await expect(undo).toHaveCount(0);
  });
  await t.test('follows Send into a newly mounted toolbar without duplicates', async () => {
    await page.goto('https://copilot.com/chat');
    await page.locator('form').evaluate((form) => {
      form.querySelector('button').remove();
      const actions = document.createElement('div');
      actions.className = 'toolbar';
      actions.style.display = 'flex';
      const send = document.createElement('button');
      send.setAttribute('aria-label', 'Senden');
      actions.append(send);
      form.append(actions);
    });
    await expect(page.locator('.toolbar').getByRole('button', { name: /Foundry/ })).toHaveCount(1);
    await expect(improve).toHaveCount(1);
  });
  await t.test('remounts once for a rich editor, preserves embedded objects', async () => {
    await editor.evaluate((input) => {
      const editable = document.createElement('span');
      editable.contentEditable = 'true';
      editable.id = 'm365-chat-editor-target-element';
      editable.setAttribute('role', 'textbox');
      input.replaceWith(editable);
    });
    const rich = page.locator('#m365-chat-editor-target-element');
    await rich.fill(draft);
    await expect(improve).toHaveCount(1);
    await improve.click();
    await expect.poll(() => rich.innerText()).toBe(result);
    await undo.click();
    await expect(rich).toHaveText(draft);
    await rich.evaluate((el) => {
      const item = document.createElement('span');
      item.contentEditable = 'false';
      item.textContent = '@Anna';
      el.appendChild(item);
    });
    const count = calls.length;
    await improve.click();
    await expect(page.getByRole('status')).toContainText('eingebettete');
    assert.equal(calls.length, count);
    await expect(rich).toContainText('@Anna');
    await expect(page.locator('body')).not.toHaveAttribute('data-sent', 'true');
  });
  await t.test('rewrites a Cowork task without starting it or reading attachments', async () => {
    await page.goto('https://copilot.com/cowork');
    await editor.evaluate((input) => {
      input.removeAttribute('id');
      input.removeAttribute('data-testid');
      input.placeholder = 'Describe your task';
      const attachment = document.createElement('span');
      attachment.textContent = 'PrivateAttachment.docx';
      input.before(attachment);
    });
    const task = page.getByPlaceholder('Describe your task');
    await task.fill('Draft an agenda. Do not send it.');
    await improve.click();
    await expect(task).toHaveValue(result);
    assert.equal(calls.at(-1).messages[1].content, 'Draft an agenda. Do not send it.');
    assert.ok(!JSON.stringify(calls.at(-1)).includes('PrivateAttachment'));
    await expect(page.locator('body')).not.toHaveAttribute('data-sent', 'true');
    await undo.click();
    await expect(task).toHaveValue('Draft an agenda. Do not send it.');
  });
  await t.test(
    'enables the star after a nested editor paste without a native input event',
    async () => {
      await page.goto('https://copilot.cloud.microsoft/home');
      await editor.evaluate((input) => {
        const field = document.createElement('div');
        field.contentEditable = 'true';
        field.setAttribute('role', 'textbox');
        field.setAttribute('aria-label', 'Start a task');
        field.innerHTML = '<p><br></p>';
        input.replaceWith(field);
      });
      const task = page.getByRole('textbox', { name: 'Start a task' });
      await expect(improve).toBeDisabled();
      const before = calls.length;
      await task.evaluate((el) => {
        const span = document.createElement('span');
        span.textContent = 'Summarize the meeting';
        el.querySelector('p').replaceChildren(span);
      });
      await expect(improve).toBeEnabled({ timeout: 1500 });
      await task.evaluate((el) => {
        el.querySelector('span').firstChild.data = '\u200b';
      });
      await expect(improve).toBeDisabled({ timeout: 1500 });
      assert.equal(calls.length, before);
    },
  );
  await t.test('tracks the Cowork toggle with a rich task editor on the same page', async () => {
    await page.goto('https://copilot.cloud.microsoft/');
    await editor.evaluate((input) => {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.setAttribute('aria-label', 'Cowork');
      toggle.setAttribute('aria-selected', 'false');
      const field = document.createElement('div');
      field.contentEditable = 'true';
      field.setAttribute('role', 'textbox');
      field.setAttribute('aria-label', 'Aufgabe beschreiben');
      input.replaceWith(toggle, field);
    });
    await expect(improve).toHaveCount(0);
    const mode = page.getByRole('button', { name: 'Cowork' });
    await mode.evaluate((el) => el.setAttribute('aria-selected', 'true'));
    const task = page.getByRole('textbox', { name: 'Aufgabe beschreiben' });
    await task.fill(draft);
    await improve.click();
    await expect.poll(() => task.innerText()).toBe(result);
    await mode.evaluate((el) => el.setAttribute('aria-selected', 'false'));
    await expect(improve).toHaveCount(0);
  });
  await t.test(
    'a provider error leaves text intact and never displays the server payload',
    async () => {
      await page.goto('https://copilot.cloud.microsoft/chat');
      reply = (route) =>
        route.fulfill({
          headers: { 'Access-Control-Allow-Origin': '*' },
          status: 401,
          body: 'private error text',
        });
      await editor.fill(draft);
      await improve.click();
      await expect(page.getByRole('status')).toContainText('ungültig');
      await expect(page.getByRole('status')).not.toContainText('private error text');
      await expect(editor).toHaveValue(draft);
      await expect(improve).toBeEnabled();
    },
  );
  await t.test(
    'encrypts on opt-in, locks across sessions and checks permissions before replacing the key',
    async () => {
      await settings.bringToFront();
      const save = settings.getByRole('button', { name: 'Speichern' });
      const password = 'my local test phrase';
      await settings.locator('#remember').check();
      await settings.locator('#password').fill(password);
      await settings.locator('#confirm').fill('this is different');
      await save.click();
      await expect(settings.getByRole('status')).toContainText('stimmen nicht');
      await settings.locator('#confirm').fill(password);
      await save.click();
      await expect(settings.getByRole('status')).toContainText('Gespeichert');
      const stored = () =>
        worker.evaluate(async () => (await chrome.storage.local.get('config')).config);
      const saved = await stored();
      assert.equal(saved.vault.version, 1);
      assert.ok(!JSON.stringify(saved).includes('fictional-test-value'));
      assert.ok(!JSON.stringify(saved).includes(password));
      assert.ok(
        !JSON.stringify(await worker.evaluate(() => chrome.storage.session.get(null))).includes(
          password,
        ),
      );
      await expect(settings.locator('#password')).toHaveValue('');
      await settings.locator('#lock').click();
      const unlock = settings.getByRole('button', { name: 'Entsperren' });
      await expect(unlock).toBeVisible();
      await expect(settings.locator('#endpoint')).toBeDisabled();
      await expect(settings.locator('#secret')).toBeHidden();
      await settings.locator('#password').fill('this is incorrect');
      await unlock.click();
      await expect(settings.getByRole('status')).toContainText('fehlgeschlagen');
      assert.deepEqual(await stored(), saved);
      assert.deepEqual(await worker.evaluate(() => chrome.storage.session.get(null)), {});
      await settings.locator('#password').fill(password);
      await unlock.click();
      await expect(settings.getByRole('status')).toContainText('entsperrt');
      assert.equal(
        await worker.evaluate(
          async () => (await chrome.storage.session.get('session')).session.secret,
        ),
        'fictional-test-value',
      );
      await worker.evaluate(async () => chrome.storage.session.clear());
      await settings.reload();
      await expect(unlock).toBeVisible();
      await settings.locator('#password').fill(password);
      await unlock.click();
      await expect(settings.getByRole('status')).toContainText('entsperrt');
      await settings.evaluate((host) => {
        chrome.permissions.request = async (spec) => spec.origins[0] === host + '/*';
      }, origin);
      await settings.locator('#remember').uncheck();
      await save.click();
      await expect(settings.getByRole('status')).toContainText('Gespeichert');
      assert.equal((await stored()).vault, undefined);
      await settings.locator('#endpoint').fill('https://elsewhere.services.ai.azure.com');
      await expect(settings.locator('#secret')).toHaveJSProperty('required', true);
      await settings.locator('#secret').fill('other');
      await save.click();
      await expect(settings.getByRole('status')).toContainText('Zugriff');
      assert.equal(
        await worker.evaluate(
          async () => (await chrome.storage.local.get('config')).config.endpoint,
        ),
        origin,
      );
      await settings.locator('#endpoint').fill(origin);
      await settings.locator('#auth').selectOption('token');
      await expect(settings.locator('#remember')).toBeHidden();
      await expect(settings.locator('#secret')).toHaveValue('');
      await settings.locator('#secret').fill('temporary-example');
      await save.click();
      await expect(settings.getByRole('status')).toContainText('Gespeichert');
      assert.equal((await stored()).secret, undefined);
      assert.equal((await stored()).vault, undefined);
      await worker.evaluate(async () => chrome.storage.session.clear());
      await page.goto('https://m365.cloud.microsoft/chat');
      await editor.fill(draft);
      await improve.click();
      await expect(page.getByRole('status')).toContainText('zuerst');
    },
  );
  await t.test('moves legacy plaintext keys out of local storage on first read', async () => {
    await worker.evaluate(async (endpoint) => {
      await chrome.storage.local.set({
        config: {
          endpoint,
          deployment: 'demo',
          auth: 'key',
          id: 'legacy',
          remember: true,
          secret: 'example-old',
        },
      });
    }, origin);
    await settings.reload();
    await expect(settings.getByRole('status')).toContainText('unverschlüsselte');
    const config = await worker.evaluate(
      async () => (await chrome.storage.local.get('config')).config,
    );
    assert.ok(!JSON.stringify(config).includes('example-old'));
    assert.equal(config.remember, false);
    assert.equal(
      await worker.evaluate(
        async () => (await chrome.storage.session.get('session')).session.secret,
      ),
      'example-old',
    );
  });
  await t.test('only runs on Copilot and supports resetting the configuration', async () => {
    await page.goto('https://example.com/');
    await expect(improve).toHaveCount(0);
    await settings.locator('#forget').click();
    await expect(settings.getByRole('status')).toContainText('gelöscht');
    assert.equal(
      await worker.evaluate(async () => Object.keys(await chrome.storage.session.get(null)).length),
      0,
    );
  });
});

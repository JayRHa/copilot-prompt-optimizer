import { chromium, expect } from '@playwright/test';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const original = 'Schreib eine Mail zum Windows-Update. Nur als Entwurf.';
const rewritten = 'Formuliere einen Entwurf zum Windows-Update. Sende die E-Mail nicht.';
const fixture = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
  import {createEditor, $getRoot, $createParagraphNode, $createTextNode} from 'lexical';
  import {registerPlainText} from '@lexical/plain-text';
  import {registerRichText} from '@lexical/rich-text';
  const editor=createEditor({namespace:'local-test',onError:err=>{throw err}});
  const root=document.querySelector('[role=textbox]');
  editor.setRootElement(root);
  if(location.search.includes('rich'))registerRichText(editor);
  else registerPlainText(editor);
  window.stateText=()=>editor.getEditorState().read(()=>$getRoot().getTextContent());
  editor.update(()=>{
    const content=$createTextNode(${JSON.stringify(original)});
    const marker=$createTextNode('\\u200b\\u200c').toggleUnmergeable();
    $getRoot().clear().append($createParagraphNode().append(content,marker));
    content.selectEnd();
  },{discrete:true});
  root.querySelectorAll('[data-lexical-text]')[1]?.setAttribute('aria-hidden','true');
`,
  },
  define: { 'process.env.NODE_ENV': '"production"' },
  bundle: true,
  format: 'iife',
  write: false,
});

test('round trip in the real Lexical editor used for task input', async (t) => {
  const standalone = process.env.BROWSER_CHANNEL;
  const context = await chromium.launchPersistentContext(
    '',
    standalone
      ? { channel: standalone, headless: true }
      : {
          channel: 'chromium',
          executablePath: process.env.CHROMIUM_PATH,
          headless: true,
          ignoreDefaultArgs: ['--disable-extensions'],
          args: ['--enable-unsafe-extension-debugging'],
        },
  );
  t.after(() => context.close());
  let worker;
  if (!standalone) {
    const cdp = await context.browser().newBrowserCDPSession();
    await cdp.send('Extensions.loadUnpacked', {
      path: process.env.EXTENSION_DIR || fileURLToPath(new URL('../extension', import.meta.url)),
    });
    worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
  }
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const sent = [];
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.protocol !== 'https:') return route.continue();
    if (url.hostname === 'copilot.cloud.microsoft')
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="UTF-8"><div><span role="textbox" aria-label="Start a task" contenteditable="true"></span><div style="display:flex"><button aria-label="Start dictation">Mic</button></div></div>',
      });
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'api-key,content-type',
        },
      });
    sent.push(route.request().postDataJSON().messages.at(-1).content);
    return route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { choices: [{ finish_reason: 'stop', message: { content: rewritten } }] },
    });
  });
  if (standalone) {
    await page.exposeFunction('testResponse', (prompt) => {
      sent.push(prompt);
      return { text: rewritten };
    });
    await page.addInitScript(
      (manifest) => {
        window.chrome.runtime = {
          getManifest: () => manifest,
          sendMessage: (msg) => window.testResponse(msg.prompt),
        };
      },
      JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url))),
    );
  } else
    await worker.evaluate(async () => {
      chrome.permissions.contains = async () => true;
      await chrome.storage.local.set({
        config: {
          id: 'fixture',
          auth: 'key',
          endpoint: 'https://test-optimizer.openai.azure.com',
          deployment: 'test-model',
        },
      });
      await chrome.storage.session.set({ session: { id: 'fixture', secret: 'test-only' } });
    });
  for (const type of ['plain', 'rich']) {
    await t.test(type + ' editor model and visible text both change and undo', async () => {
      await page.goto('https://copilot.cloud.microsoft/home?' + type);
      await page.addScriptTag({ content: fixture.outputFiles[0].text });
      if (standalone)
        await page.addScriptTag({
          path: fileURLToPath(new URL('../extension/copilot.js', import.meta.url)),
        });
      const input = page.getByRole('textbox');
      const star = page.getByRole('button', { name: /Prompt mit Microsoft/ });
      const undo = page.getByRole('button', { name: /wiederherstellen/ });
      await expect(input).toContainText(original);
      await star.click();
      await expect(undo).toBeVisible({ timeout: 2000 });
      assert.equal(sent.at(-1), original);
      const getText = () =>
        page.evaluate(() => window.stateText().replace(/[\u200b\u200c]+$/g, ''));
      assert.equal(await getText(), rewritten);
      await expect(input).toContainText(rewritten);
      await undo.click();
      await expect.poll(getText, { timeout: 1500 }).toBe(original);
      await expect(input).toContainText(original);
      await expect(undo).toBeHidden();
    });
  }
});

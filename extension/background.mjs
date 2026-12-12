import { optimize, SetupError, endpointFor } from './foundry.mjs';
import { readSettings, permissionFor } from './settings.mjs';

const copilotOrigins = chrome.runtime
  .getManifest()
  .content_scripts[0].matches.map((match) => new URL(match).origin);
const openSettings = () => chrome.runtime.openOptionsPage();
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'managed') {
    // Drop old credentials even when a policy is removed or later restored.
    void Promise.all([
      chrome.storage.local.remove('config'),
      chrome.storage.session.remove('session'),
    ]);
  }
});
chrome.action.onClicked.addListener(openSettings);
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') void openSettings();
  if (reason === 'update')
    void readSettings().catch(() => console.warn('Einstellungen konnten nicht geladen werden.'));
});

async function handle(message) {
  if (message.type === 'settings') {
    await openSettings();
    return {};
  }
  const config = await readSettings();
  if (config?.vault && !config.secret)
    return { error: 'Entsperre deinen API-Schlüssel in den Einstellungen.', setup: true };
  if (
    !config?.secret ||
    !(await chrome.permissions.contains(
      permissionFor(endpointFor(config.endpoint, config.deployment)),
    ))
  ) {
    return { error: 'Bitte richte zuerst die Verbindung zu Foundry ein.', setup: true };
  }
  const test = message.type === 'test';
  const text = await optimize(
    config.auth === 'entra' ? { ...config, auth: 'token' } : config,
    test ? 'Schreibe eine kurze Einladung zum Teammeeting.' : message.prompt,
  );
  return test ? { ok: true } : { text };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  const options = sender.url === chrome.runtime.getURL('options.html');
  const fromSettings = options && message?.type === 'test';
  const fromCopilot =
    copilotOrigins.includes(sender.origin) && ['optimize', 'settings'].includes(message?.type);
  if (!fromSettings && !fromCopilot) return;

  handle(message).then(respond, (error) =>
    respond({
      error:
        error instanceof SetupError ? error.message : 'Bitte prüfe deine Foundry-Einstellungen.',
      setup: true,
    }),
  );
  return true;
});

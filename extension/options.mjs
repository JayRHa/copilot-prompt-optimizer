import { SetupError } from './foundry.mjs';
import { readSettings, saveSettings, forgetSettings } from './settings.mjs';

const form = document.querySelector('form');
const status = document.querySelector('[role=status]');
const endpoint = document.querySelector('#endpoint');
const deployment = document.querySelector('#deployment');
const auth = document.querySelector('#auth');
const secret = document.querySelector('#secret');
const remember = document.querySelector('#remember');
const test = document.querySelector('#test');
const forget = document.querySelector('#forget');

let saved;
function update() {
  const token = auth.value === 'token';
  const reuse =
    saved?.ready && saved.endpoint === endpoint.value.trim() && saved.auth === auth.value;
  secret.required = !reuse;
  secret.placeholder = reuse ? 'Gespeichert · leer lassen zum Beibehalten' : 'Hier einfügen';
  document.querySelector('#secretLabel').textContent = token ? 'Zugriffstoken' : 'API-Schlüssel';
  remember.closest('label').hidden = token;
  document.querySelector('#lifetime').textContent = token
    ? 'Nur für diese Browsersitzung. Nach Ablauf des Tokens musst du es erneuern.'
    : remember.checked
      ? 'Der Schlüssel wird unverschlüsselt im lokalen Browserprofil gespeichert.'
      : 'Der Schlüssel bleibt nur bis zum Neustart des Browsers in der Erweiterung.';
  forget.hidden = !saved;
  test.disabled = !(
    reuse &&
    !secret.value &&
    saved.deployment === deployment.value.trim() &&
    saved.remember === (!token && remember.checked)
  );
}

async function load() {
  const config = await readSettings();
  form.reset();
  saved = null;
  if (config) {
    endpoint.value = config.endpoint;
    deployment.value = config.deployment;
    auth.value = config.auth;
    remember.checked = config.remember;
    saved = {
      endpoint: config.endpoint,
      auth: config.auth,
      deployment: config.deployment,
      ready: Boolean(config.secret),
      remember: config.remember,
    };
  }
  update();
}

async function run(action) {
  status.classList.remove('error');
  status.textContent = '';
  for (const button of form.querySelectorAll('button')) button.disabled = true;
  try {
    await action();
  } catch (error) {
    status.textContent =
      error instanceof SetupError ? error.message : 'Bitte lade die Erweiterung neu.';
    status.classList.add('error');
  } finally {
    for (const button of form.querySelectorAll('button')) button.disabled = false;
    update();
  }
}

form.addEventListener('input', () => {
  status.textContent = '';
  update();
});
auth.addEventListener('change', () => {
  secret.value = '';
  remember.checked = false;
  update();
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  void run(async () => {
    status.textContent = 'Bestätige die Zugriffsanfrage, falls dein Browser sie anzeigt.';
    await saveSettings({
      endpoint: endpoint.value.trim(),
      deployment: deployment.value.trim(),
      auth: auth.value,
      remember: remember.checked,
      value: secret.value.trim(),
    });
    await load();
    status.textContent = 'Gespeichert. Du kannst jetzt in Copilot den Stern anklicken.';
  });
});
test.addEventListener('click', () =>
  run(async () => {
    status.textContent = 'Teste Verbindung …';
    const result = await chrome.runtime.sendMessage({ type: 'test' });
    if (!result?.ok) throw new SetupError(result?.error || 'Test fehlgeschlagen.');
    status.textContent = 'Verbindung erfolgreich. Dein Modell hat geantwortet.';
  })
);
forget.addEventListener('click', () =>
  run(async () => {
    await forgetSettings();
    await load();
    status.textContent = 'Einstellungen und Zugangsdaten gelöscht.';
  })
);

await run(load);

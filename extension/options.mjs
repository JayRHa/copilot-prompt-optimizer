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
let policy;
let invalid = true;
const managed = document.querySelector('#managed');
const save = form.querySelector('[type=submit]');
const redirect = document.querySelector('#redirect');
function update() {
  const entra = auth.value === 'entra';
  const locked = Boolean(policy) || invalid;
  endpoint.disabled = deployment.disabled = auth.disabled = locked;
  secret.hidden = document.querySelector('#secretLabel').hidden = entra;
  secret.disabled = entra || invalid;
  managed.hidden = !policy;
  document.querySelector('#hint').hidden = locked;
  managed.textContent =
    policy?.source === 'policy'
      ? 'Von deiner Organisation verwaltet. Die Verbindung ist per Browserrichtlinie festgelegt.'
      : 'Von deiner Organisation vorkonfiguriert. Die Verbindung ist in diesem Paket festgelegt.';
  redirect.hidden = !entra;
  if (entra)
    redirect.textContent =
      'Umleitungs-URI für deine IT: ' + chrome.identity.getRedirectURL('foundry');
  save.disabled = invalid;
  save.textContent = entra
    ? saved?.ready
      ? 'Erneut anmelden'
      : 'Mit Microsoft anmelden'
    : 'Speichern';
  const token = auth.value === 'token';
  const reuse =
    saved?.ready && saved.endpoint === endpoint.value.trim() && saved.auth === auth.value;
  secret.required = !reuse && !entra;
  secret.placeholder = reuse ? 'Gespeichert · leer lassen zum Beibehalten' : 'Hier einfügen';
  document.querySelector('#secretLabel').textContent = token ? 'Zugriffstoken' : 'API-Schlüssel';
  remember.closest('label').hidden = token || locked;
  document.querySelector('#lifetime').textContent = entra
    ? 'Du meldest dich mit deinem Organisationskonto an. Nach Ablauf der Sitzung meldest du dich erneut an.'
    : token
      ? 'Nur für diese Browsersitzung. Nach Ablauf des Tokens musst du es erneuern.'
      : remember.checked
        ? 'Der Schlüssel wird unverschlüsselt im lokalen Browserprofil gespeichert.'
        : 'Der Schlüssel bleibt nur bis zum Neustart des Browsers in der Erweiterung.';
  forget.hidden = !saved || (locked && !saved.id);
  forget.textContent = policy ? 'Zugangsdaten löschen' : 'Zurücksetzen';
  test.disabled = !(
    !invalid &&
    reuse &&
    !secret.value &&
    saved.deployment === deployment.value.trim() &&
    saved.remember === (!token && remember.checked)
  );
}

async function load() {
  invalid = true;
  form.reset();
  policy = saved = null;
  const config = await readSettings();
  policy = config?.source ? config : null;
  invalid = false;
  if (config) {
    endpoint.value = config.endpoint;
    deployment.value = config.deployment;
    auth.value = config.auth;
    remember.checked = config.remember;
    saved = {
      id: config.id,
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
      policy,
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
  }),
);
forget.addEventListener('click', () =>
  run(async () => {
    await forgetSettings();
    await load();
    status.textContent = policy
      ? 'Zugangsdaten gelöscht. Die Vorgaben bleiben erhalten.'
      : 'Einstellungen und Zugangsdaten gelöscht.';
  }),
);

chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'managed') void run(load);
});
await run(load);

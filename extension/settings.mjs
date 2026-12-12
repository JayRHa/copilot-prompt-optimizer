import { credential, endpointFor, SetupError } from './foundry.mjs';
import { organization, sameDestination } from './organization.mjs';
import { decryptKey, encryptKey } from './vault.mjs';
import { loginHost, signIn } from './entra.mjs';

const restricted = Promise.all(
  [chrome.storage.local, chrome.storage.managed].map((area) =>
    area.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
  ),
);
export function permissionFor(endpoint) {
  return { origins: [new URL(endpoint).origin + '/*'] };
}

async function startSession(config, secret, expires) {
  const { id, endpoint, deployment, auth, source, tenant, client } = config;
  await chrome.storage.session.set({
    session: { id, endpoint, deployment, auth, source, tenant, client, secret, expires },
  });
}

export async function readSettings() {
  await restricted;
  let { config } = await chrome.storage.local.get('config');
  // Older releases stored opted-in keys directly in the profile. Move them
  // to the current session once. Only the user can choose an unlock password.
  if (config && Object.hasOwn(config, 'secret')) {
    const { secret, ...clean } = config;
    config = { ...clean, remember: false, migrated: true };
    if (clean.auth === 'key' && clean.remember && !clean.source && secret)
      await startSession(config, secret);
    await chrome.storage.local.set({ config });
  }
  const policy = await organization();
  if (!sameDestination(policy, config) && (policy || config?.source)) {
    return policy ? { ...policy, remember: false } : null;
  }
  if (!config) return null;
  const { session } = await chrome.storage.session.get('session');
  const secret =
    session &&
    session.id === config.id &&
    sameDestination(session, config) &&
    (!session.expires || session.expires > Date.now())
      ? session.secret
      : undefined;
  return { ...config, secret };
}

export async function unlockSettings(id, password) {
  const config = await readSettings();
  const changed = 'Die Verbindung hat sich geändert. Öffne die Einstellungen erneut.';
  if (!config?.vault || config.id !== id || config.source || config.auth !== 'key')
    throw new SetupError(changed);
  const secret = credential(await decryptKey(config, password), 'key');
  const latest = await readSettings();
  if (latest?.id !== id || !sameDestination(latest, config)) throw new SetupError(changed);
  await startSession(config, secret);
}

export async function lockSettings() {
  await chrome.storage.session.remove('session');
}

async function release(config, next) {
  if (!config) return;
  const origins = [];
  if (!next || new URL(config.endpoint).origin !== new URL(next.endpoint).origin) {
    origins.push(...permissionFor(config.endpoint).origins);
  }
  if (config.auth === 'entra' && next?.auth !== 'entra') origins.push(loginHost + '/*');
  const fixed = chrome.runtime.getManifest().host_permissions ?? [];
  const optional = origins.filter((origin) => !fixed.includes(origin));
  if (optional.length) await chrome.permissions.remove({ origins: optional });
}

export async function saveSettings({
  endpoint,
  deployment,
  auth,
  remember,
  value,
  policy,
  password,
}) {
  const url = endpointFor(endpoint, deployment);
  const permission = permissionFor(url);
  if (auth === 'entra') permission.origins.push(loginHost + '/*');
  // Request the selected destination from the Save user gesture.
  if (!(await chrome.permissions.request(permission))) {
    throw new SetupError('Der Browser benötigt Zugriff auf diese Foundry-Ressource.');
  }
  const changed = 'Die Vorgaben haben sich geändert. Bitte öffne die Einstellungen erneut.';
  const current = await organization();
  if (
    !sameDestination(current, policy) ||
    (current && !sameDestination(current, { ...policy, endpoint, deployment, auth }))
  )
    throw new SetupError(changed);
  const previous = await readSettings();
  const reuse = previous?.endpoint === endpoint && previous.auth === auth;
  const login = auth === 'entra' ? await signIn(current) : null;
  const secret = credential(
    login?.value || value || (reuse && previous.secret) || '',
    login ? 'token' : auth,
  );
  const config = {
    ...current,
    id: crypto.randomUUID(),
    endpoint,
    deployment,
    auth,
    remember: Boolean(!current && remember && auth === 'key'),
  };
  if (config.remember) {
    if (!value && !password && previous?.vault && sameDestination(config, previous))
      config.vault = previous.vault;
    else config.vault = await encryptKey(config, secret, password);
  }
  if (!sameDestination(current, await organization())) throw new SetupError(changed);
  const old = (await chrome.storage.local.get('config')).config;
  await startSession(config, secret, login?.expires);
  await chrome.storage.local.set({ config });
  await release(old, config);
}

export async function forgetSettings() {
  const { config } = await chrome.storage.local.get('config');
  await Promise.all([
    chrome.storage.local.remove('config'),
    chrome.storage.session.remove('session'),
  ]);
  await release(config);
}

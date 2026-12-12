import { credential, endpointFor, SetupError } from './foundry.mjs';

const restricted = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

export function permissionFor(endpoint) {
  return { origins: [new URL(endpoint).origin + '/*'] };
}

export async function readSettings() {
  await restricted;
  const { config } = await chrome.storage.local.get('config');
  if (!config) return null;
  const { session } = await chrome.storage.session.get('session');
  // A stale session secret must never follow a change of destination.
  const secret = config.remember
    ? config.secret
    : session?.id === config.id
      ? session.secret
      : undefined;
  return { ...config, secret };
}

export async function saveSettings({ endpoint, deployment, auth, remember, value }) {
  const url = endpointFor(endpoint, deployment);
  const permission = permissionFor(url);
  // Request just this resource, while the options form still has user activation.
  if (!(await chrome.permissions.request(permission))) {
    throw new SetupError('Der Browser benötigt Zugriff auf diese Foundry-Ressource.');
  }
  const previous = await readSettings();
  const reuse = previous?.endpoint === endpoint && previous.auth === auth;
  const secret = credential(value || (reuse && previous.secret) || '', auth);
  const config = {
    id: crypto.randomUUID(),
    endpoint,
    deployment,
    auth,
    remember: remember && auth === 'key',
  };
  if (config.remember) {
    config.secret = secret;
    await chrome.storage.session.remove('session');
  } else {
    await chrome.storage.session.set({ session: { id: config.id, secret } });
  }
  await chrome.storage.local.set({ config });
  if (previous && new URL(previous.endpoint).origin !== new URL(url).origin) {
    await chrome.permissions.remove(permissionFor(previous.endpoint));
  }
}

export async function forgetSettings() {
  const previous = await readSettings();
  await Promise.all([
    chrome.storage.local.remove('config'),
    chrome.storage.session.remove('session'),
  ]);
  if (previous) await chrome.permissions.remove(permissionFor(previous.endpoint));
}

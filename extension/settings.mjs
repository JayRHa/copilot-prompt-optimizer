import { credential, endpointFor, SetupError } from './foundry.mjs';
import { organization, sameDestination } from './organization.mjs';
import { loginHost, signIn } from './entra.mjs';

const restricted = Promise.all(
  [chrome.storage.local, chrome.storage.managed].map((area) =>
    area.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
  ),
);
export function permissionFor(endpoint) {
  return { origins: [new URL(endpoint).origin + '/*'] };
}

export async function readSettings() {
  await restricted;
  const policy = await organization();
  const { config } = await chrome.storage.local.get('config');
  if (!sameDestination(policy, config) && (policy || config?.source)) {
    return policy ? { ...policy, remember: false } : null;
  }
  if (!config) return null;
  const { session } = await chrome.storage.session.get('session');
  const secret =
    config.remember && !policy
      ? config.secret
      : session?.id === config.id && (!session.expires || session.expires > Date.now())
        ? session.secret
        : undefined;
  return { ...config, secret };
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

export async function saveSettings({ endpoint, deployment, auth, remember, value, policy }) {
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
  if (!sameDestination(current, await organization())) throw new SetupError(changed);
  const config = {
    ...current,
    id: crypto.randomUUID(),
    endpoint,
    deployment,
    auth,
    remember: Boolean(!current && remember && auth === 'key'),
  };
  const old = (await chrome.storage.local.get('config')).config;
  if (config.remember) {
    config.secret = secret;
    await chrome.storage.session.remove('session');
  } else {
    await chrome.storage.session.set({
      session: { id: config.id, secret, ...(login ? { expires: login.expires } : {}) },
    });
  }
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

import { endpointFor, SetupError } from './foundry.mjs';

const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export const policyError =
  'Die Organisationsrichtlinie ist unvollständig oder ungültig. Bitte informiere deine IT.';

// The same validator protects policy reads and the offline package builder.
// Fail closed on partial policies. Never accept credentials or arbitrary URLs here.
export function parsePolicy(input) {
  if (!input || input.constructor !== Object) throw new SetupError(policyError);
  const fields = Object.keys(input);
  if (!fields.length) return null;
  const { Endpoint, Deployment, Authentication, TenantId, ClientId } = input;
  const signIn = Authentication === 'entra';
  const required = ['Endpoint', 'Deployment', 'Authentication'];
  if (signIn) required.push('TenantId', 'ClientId');
  if (
    fields.length !== required.length ||
    required.some(
      (k) =>
        !Object.hasOwn(input, k) ||
        typeof input[k] !== 'string' ||
        !input[k] ||
        input[k] !== input[k].trim(),
    ) ||
    !['token', 'key', 'entra'].includes(Authentication) ||
    (signIn && (!guid.test(TenantId) || !guid.test(ClientId)))
  ) {
    throw new SetupError(policyError);
  }
  endpointFor(Endpoint, Deployment);
  return {
    endpoint: Endpoint,
    deployment: Deployment,
    auth: Authentication,
    ...(signIn ? { tenant: TenantId, client: ClientId } : {}),
  };
}

let bundled;
export async function organization() {
  const values = await chrome.storage.managed.get(null);
  if (Object.keys(values).length) return { ...parsePolicy(values), source: 'policy' };
  bundled ??= fetch(chrome.runtime.getURL('organization.json')).then(async (r) => {
    if (!r.ok) throw new SetupError(policyError);
    const parsed = parsePolicy(await r.json());
    return parsed && { ...parsed, source: 'package' };
  });
  return bundled;
}

export function sameDestination(a, b) {
  return ['endpoint', 'deployment', 'auth', 'tenant', 'client', 'source'].every(
    (k) => a?.[k] === b?.[k],
  );
}

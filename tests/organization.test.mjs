import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parsePolicy, sameDestination } from '../extension/organization.mjs';
import { signIn } from '../extension/entra.mjs';
import { SetupError } from '../extension/foundry.mjs';

const full = JSON.parse(
  readFileSync(new URL('../deployment/organization.example.json', import.meta.url)),
);
const base = { Endpoint: full.Endpoint, Deployment: full.Deployment, Authentication: 'key' };

test('accepts empty settings or a complete connection and rejects secrets and partial policies', () => {
  assert.equal(parsePolicy({}), null);
  for (const bad of [
    { Endpoint: base.Endpoint },
    null,
    [],
    { ...base, Secret: 'example' },
    { ...base, ApiKey: 'example' },
    { ...base, Endpoint: 'http://contoso.openai.azure.com' },
    { ...base, Deployment: 'unsafe/' },
    { ...full, TenantId: 'common' },
    { ...full, ClientId: 'invalid' },
    { ...base, Authentication: 'entra' },
    { ...base, Endpoint: 'https://contoso.openai.azure.com/?access_token=example' },
  ]) {
    assert.throws(() => parsePolicy(bad), SetupError);
  }
  for (const policy of [base, full, { ...base, Authentication: 'token' }]) {
    assert.equal(parsePolicy(policy).auth, policy.Authentication);
  }
});

test('connection identity includes policy source, client, tenant and deployment', () => {
  const config = { ...parsePolicy(full), source: 'policy' };
  for (const k of Object.keys(config))
    assert(!sameDestination(config, { ...config, [k]: 'changed' }));
  assert(sameDestination(config, { ...config, remember: false }));
});

function fakeStorage(t) {
  let current = base;
  const local = {},
    session = {};
  const area = (data) => ({
    setAccessLevel: async () => {},
    get: async () => structuredClone(data),
    set: async (v) => Object.assign(data, structuredClone(v)),
    remove: async (key) => delete data[key],
  });
  globalThis.chrome = {
    runtime: { getURL: (name) => 'chrome-extension://example/' + name, getManifest: () => ({}) },
    permissions: { request: async () => true, remove: async () => true },
    storage: {
      local: area(local),
      session: area(session),
      managed: { setAccessLevel: async () => {}, get: async () => current },
    },
  };
  t.after(() => delete globalThis.chrome);
  return { local, session, change: (policy) => (current = policy) };
}

test('policy overrides a package, never carries over credentials and survives reset', async (t) => {
  const store = fakeStorage(t);
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ ...base, Deployment: 'packaged' }),
  );
  const { readSettings, saveSettings, forgetSettings } = await import('../extension/settings.mjs');
  const policy = await readSettings();
  assert.equal(policy.source, 'policy');
  await saveSettings({ ...policy, policy, value: 'session-test', remember: true });
  assert.equal(store.local.config.secret, undefined);
  assert.equal((await readSettings()).secret, 'session-test');
  store.change({ ...base, Deployment: 'new' });
  assert.equal((await readSettings()).secret, undefined);
  await assert.rejects(saveSettings({ ...policy, policy, value: 'other' }), SetupError);
  store.change({ ...base, Endpoint: 'https://other.openai.azure.com' });
  assert.equal((await readSettings()).secret, undefined);
  store.change({ Deployment: 'broken' });
  await assert.rejects(readSettings(), SetupError);
  store.change({});
  assert.equal((await readSettings()).source, 'package');
  assert.equal((await readSettings()).secret, undefined);
  await forgetSettings();
  assert.equal((await readSettings()).deployment, 'packaged');
  assert.deepEqual(store.local, {});
  assert.deepEqual(store.session, {});
});

test('sign-in binds the code to a fresh verifier, browser redirect and tenant', async (t) => {
  const redirect = 'https://example.chromiumapp.org/foundry';
  const config = parsePolicy(full);
  let authorize, fail;
  globalThis.chrome = {
    identity: {
      getRedirectURL: () => redirect,
      launchWebAuthFlow: async ({ url }) => {
        authorize = new URL(url);
        if (fail === 'url') return 'https://other.invalid/foundry?code=example';
        const cb = new URL(redirect);
        cb.searchParams.set('code', 'test-code');
        cb.searchParams.set(
          'state',
          fail === 'state' ? 'changed' : authorize.searchParams.get('state'),
        );
        return cb.href;
      },
    },
  };
  t.after(() => delete globalThis.chrome);
  const exchange = t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(url, 'https://login.microsoftonline.com/' + config.tenant + '/oauth2/v2.0/token');
    assert.equal(request.body.get('code'), 'test-code');
    assert.equal(request.body.get('redirect_uri'), redirect);
    assert.equal(request.body.get('client_secret'), null);
    assert.equal(request.redirect, 'error');
    assert.equal(
      authorize.searchParams.get('code_challenge'),
      createHash('sha256').update(request.body.get('code_verifier')).digest('base64url'),
    );
    return Response.json({
      token_type: 'Bearer',
      expires_in: fail === 'expiry' ? 15 : 3600,
      access_token: 'session-test',
    });
  });
  assert.equal((await signIn(config)).value, 'session-test');
  for (const bad of ['url', 'state', 'expiry']) {
    fail = bad;
    await assert.rejects(signIn(config), SetupError);
  }
  assert.equal(exchange.mock.calls.length, 2);
});

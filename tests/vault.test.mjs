import assert from 'node:assert/strict';
import test from 'node:test';
import { encryptKey, decryptKey } from '../extension/vault.mjs';
import { SetupError } from '../extension/foundry.mjs';

const config = { endpoint: 'https://demo.openai.azure.com', auth: 'key', deployment: 'test' };
const password = 'a unique test passphrase';
const secret = 'fixture-value-only';

test('each encrypted API key has a fresh salt and IV and is bound to the connection', async () => {
  const vault = await encryptKey(config, secret, password);
  const second = await encryptKey(config, secret, password);
  assert.notDeepEqual(vault.salt, second.salt);
  assert.notDeepEqual(vault.iv, second.iv);
  assert.notDeepEqual(vault.data, second.data);
  const saved = { ...config, vault };
  assert.equal(await decryptKey(saved, password), secret);
  await assert.rejects(decryptKey(saved, 'wrong passphrase'), SetupError);
  await assert.rejects(decryptKey({ ...saved, deployment: 'other' }, password), SetupError);
  await assert.rejects(
    decryptKey({ ...saved, endpoint: 'https://other.openai.azure.com' }, password),
    SetupError,
  );
  vault.data[0] ^= 1;
  await assert.rejects(decryptKey(saved, password), SetupError);
});

test('rejects short passwords, key reuse and persistence for tokens or policies', async () => {
  await assert.rejects(encryptKey(config, secret, 'short'), SetupError);
  await assert.rejects(encryptKey(config, secret, secret), SetupError);
  for (const change of [
    { auth: 'token' },
    { auth: 'entra' },
    { source: 'policy' },
    { source: 'package' },
  ])
    await assert.rejects(encryptKey({ ...config, ...change }, secret, password), SetupError);
});

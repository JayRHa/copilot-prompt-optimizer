import { SetupError } from './foundry.mjs';

const encoder = new TextEncoder();

// v1 fixes the derivation parameters. Never accept a work factor from storage.
async function derive(password, salt) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600_000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function cipher(config, iv) {
  // Authenticate the destination as well as the key. An encrypted credential
  // copied into a different connection must not unlock there.
  const { endpoint, deployment, auth } = config;
  const additionalData = encoder.encode(
    JSON.stringify(['copilot-key-v1', endpoint, deployment, auth]),
  );
  return { name: 'AES-GCM', iv, additionalData };
}

export async function encryptKey(config, secret, password) {
  if (config.auth !== 'key' || config.source || !(password?.trim().length >= 12))
    throw new SetupError('Wähle ein separates Passwort mit mindestens 12 Zeichen.');
  if (password.trim() === secret)
    throw new SetupError('Verwende ein anderes Passwort als den API-Schlüssel.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await derive(password, salt);
  const bytes = await crypto.subtle.encrypt(cipher(config, iv), key, encoder.encode(secret));
  return { version: 1, salt: [...salt], iv: [...iv], data: [...new Uint8Array(bytes)] };
}

export async function decryptKey(config, password) {
  try {
    const { version, salt, iv, data } = config.vault;
    if (version !== 1 || salt.length !== 16 || iv.length !== 12 || data.length <= 16)
      throw new Error();
    const key = await derive(password, new Uint8Array(salt));
    const bytes = await crypto.subtle.decrypt(
      cipher(config, new Uint8Array(iv)),
      key,
      new Uint8Array(data),
    );
    return new TextDecoder().decode(bytes);
  } catch {
    throw new SetupError(
      'Entsperren fehlgeschlagen. Prüfe das Passwort oder setze die Verbindung zurück.',
    );
  }
}

import { SetupError } from './foundry.mjs';

export const loginHost = 'https://login.microsoftonline.com';
const error =
  'Microsoft-Anmeldung fehlgeschlagen. Prüfe App-Registrierung, Umleitungs-URI und Berechtigungen.';
const encode = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));

// Only used by the options page after an explicit sign-in. No client secret,
// implicit flow, refresh token or access token in a redirect URL.
export async function signIn(config) {
  if (config?.auth !== 'entra') throw new SetupError(error);
  try {
    const base = loginHost + '/' + config.tenant + '/oauth2/v2.0/';
    const redirect = chrome.identity.getRedirectURL('foundry');
    const verifier = random();
    const state = random();
    const challenge = encode(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
    );
    const common = {
      client_id: config.client,
      redirect_uri: redirect,
      scope: 'https://cognitiveservices.azure.com/.default',
    };
    const query = new URLSearchParams({
      ...common,
      state,
      response_type: 'code',
      response_mode: 'query',
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });
    const callback = new URL(
      await chrome.identity.launchWebAuthFlow({
        url: base + 'authorize?' + query,
        interactive: true,
      }),
    );
    const code = callback.searchParams.get('code');
    if (
      callback.origin + callback.pathname !== redirect ||
      callback.hash ||
      callback.searchParams.has('error') ||
      callback.searchParams.get('state') !== state ||
      !code
    )
      throw new Error();
    const response = await fetch(base + 'token', {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(20000),
      body: new URLSearchParams({
        ...common,
        code,
        grant_type: 'authorization_code',
        code_verifier: verifier,
      }),
    });
    if (!response.ok) throw new Error();
    const token = await response.json();
    if (
      typeof token.access_token !== 'string' ||
      !token.access_token ||
      token.token_type?.toLowerCase() !== 'bearer' ||
      !Number.isFinite(token.expires_in) ||
      token.expires_in <= 60
    )
      throw new Error();
    return { value: token.access_token, expires: Date.now() + (token.expires_in - 60) * 1000 };
  } catch {
    throw new SetupError(error);
  }
}

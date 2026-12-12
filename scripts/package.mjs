import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
  copyFileSync,
  mkdtempSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { parsePolicy } from '../extension/organization.mjs';

const files = [
  'manifest.json',
  'background.mjs',
  'copilot.js',
  'foundry.mjs',
  'icon.png',
  'options.css',
  'options.html',
  'options.mjs',
  'settings.mjs',
  'vault.mjs',
  'managed-schema.json',
  'organization.json',
  'organization.mjs',
  'entra.mjs',
];
const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--organization')) {
  throw Error('Usage: npm run package [-- --organization path/to/policy.json]');
}
const org = args.length > 0;
const input = JSON.parse(readFileSync(org ? args[1] : 'extension/organization.json', 'utf8'));
const config = parsePolicy(input);
if (Boolean(config) !== org)
  throw Error('Use an empty {} in the source tree and supply private settings via --organization.');
mkdirSync('dist', { recursive: true });
const target = resolve(
  'dist',
  'copilot-prompt-optimizer-' + manifest.version + (org ? '-organization' : '') + '.zip',
);
const staging = target + '.' + process.pid + '.zip';
const folder = mkdtempSync(resolve('dist', org ? 'org-' : 'public-'));
for (const file of files) copyFileSync('extension/' + file, folder + '/' + file);
if (org) {
  manifest.host_permissions = [new URL(config.endpoint).origin + '/*'];
  if (config.auth === 'entra')
    manifest.host_permissions.push('https://login.microsoftonline.com/*');
  writeFileSync(folder + '/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
  writeFileSync(folder + '/organization.json', JSON.stringify(input, null, 2) + '\n');
}
execFileSync('zip', ['-X', '-q', staging, ...files], { cwd: folder });
renameSync(staging, target);
console.log(target);
console.log('Unpacked:', folder);

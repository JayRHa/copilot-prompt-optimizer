import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';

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
];
const { version } = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
const target = resolve('dist', 'copilot-prompt-optimizer-' + version + '.zip');
mkdirSync('dist', { recursive: true });
const staging = target + '.' + process.pid + '.zip';
execFileSync('zip', ['-X', '-q', staging, ...files], { cwd: 'extension' });
renameSync(staging, target);
console.log(target);

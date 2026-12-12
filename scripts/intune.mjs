import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parsePolicy } from '../extension/organization.mjs';
const [browser, id, source, ...extra] = process.argv.slice(2);
if (
  !['Edge', 'Chrome'].includes(browser) ||
  !/^[a-p]{32}$/.test(id ?? '') ||
  !source ||
  extra.length
) {
  throw Error(
    'Usage: node scripts/intune.mjs Chrome|Edge <extension-id> <path/to/organization.json>',
  );
}
const input = JSON.parse(readFileSync(source, 'utf8'));
const config = parsePolicy(input);
if (
  !config ||
  new URL(config.endpoint).pathname !== '/' ||
  new URL(config.endpoint).origin !== config.endpoint.replace(/\/$/, '')
) {
  throw Error('Use a Foundry HTTPS resource origin for this Windows policy script.');
}
// Use a data payload so values are never interpreted as PowerShell syntax.
const payload = Buffer.from(JSON.stringify(input), 'utf8').toString('base64');
const command = readFileSync(
  new URL('../deployment/Configure-Optimizer.ps1', import.meta.url),
  'utf8',
);
const script = `# Intune platform script generated from a validated, non-secret connection.
[CmdletBinding(SupportsShouldProcess)]
param()
function Set-OptimizerPolicy {
${command}
}
$Json = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${payload}'))
$Values = ConvertFrom-Json -InputObject $Json
$Parameters = @{ Browser = '${browser}'; ExtensionId = '${id}' }
foreach ($Property in $Values.PSObject.Properties) {
    $Parameters[$Property.Name] = $Property.Value
}
Set-OptimizerPolicy @Parameters -WhatIf:$WhatIfPreference
`;
mkdirSync('dist', { recursive: true });
const target = 'dist/Configure-Optimizer-' + browser + '-' + id + '.ps1';
writeFileSync(target, script);
console.log(target);

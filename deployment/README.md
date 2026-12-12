# Deploy the optimizer to a team

The browser installs the extension. A separate policy chooses the Foundry connection. For a pilot you can also build a ZIP with those connection settings. Do not put an API key, client secret, refresh token or access token into any of these files. Every recipient can read extension assets and browser policy.

## 1. Choose how users authenticate

| Authentication | What the user does | Values to supply |
| --- | --- | --- |
| `entra` | Click **Mit Microsoft anmelden** and sign in with their own account | Endpoint, Deployment, Authentication, TenantId, ClientId |
| `token` | Paste a personal Entra access token for this session | Endpoint, Deployment, Authentication |
| `key` | Enter a key in the extension for this session | Endpoint, Deployment, Authentication |

For teams, use **entra**. It requires an Entra application and individual access to the Foundry deployment. Selecting a resource does not grant users access to it.

1. Choose a stable extension ID for each target browser. Store listings can have different IDs. An unpacked extension ID can depend on its installation path.
2. In your tenant, use a public client app registration with a [single-page application redirect URI](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow). Register the exact **Umleitungs-URI** displayed in the extension settings for each managed browser. The extension gets this value from [identity.getRedirectURL](https://developer.chrome.com/docs/extensions/reference/api/identity) with path `foundry`. Never use the ID in the screenshot or a wildcard.
3. Configure delegated permissions for Azure Cognitive Services and follow your tenant’s consent process. The extension requests [the Azure OpenAI scope](https://learn.microsoft.com/en-us/azure/foundry/openai/latest) `https://cognitiveservices.azure.com/.default`. Check [Foundry data access](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/configure-entra-id) for the pilot users at the intended resource. The extension does not assign roles.
4. Copy [organization.example.json](organization.example.json) to `dist/organization.json`. Replace the example GUIDs with the tenant and application (client) IDs. Use the actual deployment name, which can differ from the model name. Use an Azure OpenAI or Foundry HTTPS resource origin.

The extension uses an interactive authorization code flow with PKCE. It keeps the access token in session storage. It does not request offline access. Sign in again after expiration or browser restart. The browser test uses a simulated identity provider. Verify the app registration and consent flow with a pilot account before rollout.

<img src="../docs/managed-example.png" width="510" alt="The German extension settings in a Chrome test with a simulated managed policy, a locked example resource and a Microsoft sign-in button">

## 2. Install through an approved channel

Use a private listing or another signed deployment channel supported by your managed environment. See [Chrome distribution](https://developer.chrome.com/docs/extensions/how-to/distribute/install-extensions) and [Edge extension policy](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-policies/extensionsettings). Assign that listing or approved update URL with the stable ID via your existing browser management service. A GitHub release ZIP is for unpacked installation or as input for your packaging process. It cannot serve as a force-install update URL.

To preconfigure a private package for a pilot, run this from a checkout with Node.js 22.12+ and the zip command. Place the private JSON in `dist/`, which is ignored by Git.

```sh
npm run package -- --organization dist/organization.json
```

The generated `*-organization.zip` contains the connection and declares the exact Foundry host as a required permission. In Entra mode it also declares the Microsoft login host. Keep this archive internal. The public ZIP has no customer configuration and requests host access at setup time.

## 3. Apply policy from Intune on Windows

For central updates, distribute the public build or your private build and set [managed storage policy](https://developer.chrome.com/docs/extensions/reference/manifest/storage). The browser policy overrides the complete package profile. Omitted values never inherit settings from another profile. Use the same JSON as above. Specify the actual 32-letter extension ID from your managed installation for each browser.

```sh
node scripts/intune.mjs Chrome <chrome-extension-id> dist/organization.json
node scripts/intune.mjs Edge <edge-extension-id> dist/organization.json
```

The generator emits one Windows PowerShell script per browser under `dist/`. The scripts contain the validated connection as a Base64-encoded JSON payload, which is readable by anyone. They take no deployment arguments. Review the script, test it with `-WhatIf`, sign according to your requirements and add it as an [Intune platform script](https://learn.microsoft.com/en-us/intune/device-management/tools/run-powershell-scripts-windows). Run it in system context with the 64-bit PowerShell host. Assign to a small device group first.

For GPO or your own packaging workflow, [Configure-Optimizer.ps1](Configure-Optimizer.ps1) accepts the same settings as parameters. It sets string values under the following per-extension keys.

- Chrome uses `HKLM\SOFTWARE\Policies\Google\Chrome\3rdparty\extensions\<id>\policy`.
- Edge uses `HKLM\SOFTWARE\Policies\Microsoft\Edge\3rdparty\extensions\<id>\policy`.

These scripts configure the connection only. They leave the installation policy untouched. On other platforms use your browser management system to supply the equivalent [extension policy](https://www.chromium.org/administrators/configuring-policy-for-extensions/).

## 4. Verify and roll back

1. Reload browser policy on `chrome://policy` or `edge://policy`. Look for the correct extension ID and the settings above.
2. In the extension, verify the managed notice and locked fields. Sign in and run **Verbindung testen**. This sends a short example to Foundry and can incur a charge.
3. Open Copilot, test a non-sensitive draft, and restore it using the curved arrow. Verify a change of endpoint requires fresh credentials.
4. To roll back, restore the previous policy values or remove only the values this script deployed. Unassigning a one-time platform script does not undo its registry writes. When policy is removed the packaged configuration takes effect again, or individual setup becomes available in the public build. Manage removal of the extension separately.

This is client configuration. Enforce data access, budget and network restrictions in Azure. The extension never distributes a shared credential to your team.

<!-- jr-brand:start -->
<p align="center">
  <a href="https://jannikreinhard.com/">
    <img src="https://raw.githubusercontent.com/JayRHa/.github/main/assets/readme/brand-header.png" alt="Jannik Reinhard — I help enterprises ship secure AI agents" width="100%">
  </a>
</p>
<p align="center">
  <a href="https://jannikreinhard.com/">Website</a> ·
  <a href="https://www.linkedin.com/in/jannik-r/">LinkedIn</a> ·
  <a href="https://x.com/jannik_reinhard">X</a> ·
  <a href="https://www.youtube.com/@jannikreinhard">YouTube</a>
</p>
<!-- jr-brand:end -->

# Copilot Prompt Optimizer

**Type:** Tool or application · **Status:** Community project

## Overview

Rewrite a draft in Microsoft Copilot Chat or Cowork with your own Microsoft Foundry deployment. Click the purple star, review the new wording in the same box and decide when to send. The extension never presses Send or starts a task.

**[Try the interactive comparison](https://jayrha.github.io/copilot-prompt-optimizer/)** · [Download v1.3.0 for Chrome and Edge](https://github.com/JayRHa/copilot-prompt-optimizer/releases/download/v1.3.0/copilot-prompt-optimizer-1.3.0.zip) · [Watch the short demo](https://raw.githubusercontent.com/JayRHa/copilot-prompt-optimizer/main/docs/walkthrough.mp4)

[![A Windows update email draft and the star beside the microphone in Copilot Chat](docs/work-chat.webp)](https://jayrha.github.io/copilot-prompt-optimizer/)

Start with a [sample draft](https://jayrha.github.io/copilot-prompt-optimizer/#examples). For reusable workflows, browse the [Copilot Catalog](https://jayrha.github.io/copilot-catalog/) or [Microsoft 365 Agent Toolkit](https://github.com/JayRHa/m365-agent-toolkit).

[Release notes](https://github.com/JayRHa/copilot-prompt-optimizer/releases/tag/v1.3.0) · [Data handling](#data-handling) · [Intune deployment](deployment/README.md)

## Requirements

- A current desktop version of Chrome or Edge (Chromium 123 or later) with permission to install the extension.
- Access to Copilot Chat or Cowork and an approved Microsoft Foundry deployment.

## Quickstart

1. [Install the extension](#install). If your organization manages your browser, check the [deployment options](#for-organizations) first.
2. [Connect to your deployment](#connect-your-deployment). The extension sends the draft to that resource when you request a rewrite. Use sample text for the first test.
3. In Copilot, type *Draft a short message about a Windows update. Do not send it.* Select the purple star. Look for the revised wording in the editor and use Undo to restore your original text.

For an illustrated walkthrough, see [Try it in Chat and Cowork](#try-it-in-chat-and-cowork).

## For organizations

[Preconfigure the connection and deploy it with Intune](deployment/README.md). Set the endpoint, deployment and authentication mode centrally via managed browser policy or generate a private ZIP. The managed profile supports interactive Microsoft sign-in through a tenant app registration. No shared key is included. The public download still supports individual setup.

## Install

1. Extract the release ZIP to a folder you can keep. The folder should contain `manifest.json`. If you cloned this repository, select its `extension` folder instead.
2. Open `chrome://extensions` in [Google Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) or `edge://extensions` in [Microsoft Edge](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading). Use a current desktop version (Chromium 123 or later).
3. Enable **Developer mode**, choose **Load unpacked** and select that folder.
4. Reload any Copilot tabs you already had open. After updating the files in place, click **Reload** on the extension card first.

![Chrome with Developer mode enabled, Load unpacked at the top and version 1.1.2 installed](docs/installed.webp)

If your organization blocks unpacked extensions, ask your administrator about approved deployment options. [This is what the managed Edge settings look like](docs/edge-extensions.png). The ZIP is for manual installation. It has no automatic updater.

## Connect your deployment

Click the extension icon in the browser toolbar to reopen settings. The settings are in German. The rewrite instructions ask the model to keep the draft's language.

1. **Foundry-Endpunkt** — Paste the HTTPS resource URL or a supported deployment target URI. An example is `https://contoso.services.ai.azure.com`. Use a resource you trust and are allowed to send the draft to.
2. **Deployment-Name** — Enter the exact deployment name you chose in [Microsoft Foundry](https://learn.microsoft.com/en-us/azure/foundry/how-to/integrate-with-other-apps). This can differ from the model name. Copilot's own model selection is independent.
3. **Anmeldung** — Choose an API key or a Microsoft Entra access token valid for the endpoint. Paste it in the extension settings. Tokens are not renewed automatically.
4. Choose **Speichern** (Save) and grant access to the selected resource. **Verbindung testen** sends a short example to that deployment. Both tests and rewrites can incur usage charges.

<img src="docs/setup.png" alt="Example settings with the credential field empty" width="510">

The default API is `/openai/v1/chat/completions`. For Responses, paste the full `/openai/v1/responses` URL. For Claude, use the Foundry resource's `/anthropic/v1/messages` URL. A bare services.ai.azure.com resource with a deployment name starting with `claude-` also selects Messages. Choose a deployment and authentication method that support the API you use.

## Try it in Chat and Cowork

- Open [Copilot](https://copilot.microsoft.com/) or [Microsoft 365 Copilot](https://copilot.cloud.microsoft/). The extension also recognizes `copilot.com` and `m365.cloud.microsoft`.
- In Cowork, look beside the microphone in the **Start a task** toolbar. The star is disabled while the box is empty. Type a plain-text instruction such as *Draft an email about the Windows update. Do not send it.*
- Click the star. Check the suggested wording, especially any approval or draft-only instructions. Use the curved arrow to restore your original before editing further. The extension discards the response if you edit the draft while waiting.
- If the star is missing, verify access to the current Copilot site, reload the tab and focus the editor. Microsoft may change the layout. [Report an issue](https://github.com/JayRHa/copilot-prompt-optimizer/issues) with the hostname, browser version, mode and field label. Omit credentials, chat content and tenant identifiers.

### Where to look in Cowork

These screenshots show the extension running in Google Chrome in a signed-in Microsoft 365 test tenant. The extension adds a star between Auto and the microphone even when Send is hidden.

![Cowork with the star visible and disabled until a draft is entered](docs/work-empty.webp)

After you type a task, the star becomes active. Clicking the star sends the draft to your configured Foundry deployment. If you have not connected yet, the extension offers a link to settings.

![The active purple star in the Cowork toolbar with an unsent sample draft](docs/work-filled.webp)

## An example with a live deployment

Here is the same Cowork task after clicking the star in a signed-in work account. The prompt now asks for a subject, greeting and closing. It tells Copilot to include timing, impact and next steps only if known, mark missing details in brackets and keep the email unsent. The curved arrow restored the original draft. Copilot never received a submission.

![The real Foundry suggestion in Cowork with Undo next to the star](docs/work-result.webp)

This is the same control in the public Copilot composer.

![A live German rewrite keeps the email as a draft. The undo arrow sits between the star and Send.](docs/live-chat.png)

## Data handling

Only clicking the star sends the current draft and fixed editing instructions directly to the configured Foundry endpoint. The extension does not collect chat history, read attachments, save drafts to disk or use an intermediary service. It skips editors containing detected embedded objects such as mention chips. Plain text in the draft, including any pasted confidential data, goes to Foundry. Review your organization's rules before using it.

The extension asks Foundry to make the objective, audience, length and format clear when useful. It asks for assumptions to be explicit and missing facts to be omitted or marked. The suggestion can still be wrong. Check it before submitting, especially any approvals or instructions to keep an email in drafts.

### Saving a key

By default, the extension keeps credentials in [browser session storage](https://developer.chrome.com/docs/extensions/reference/api/storage). Restarting the browser or reloading the extension clears them. Entra access tokens and credentials for managed connections always stay session-only.

For an individual API key, select **Schlüssel verschlüsselt auf diesem Gerät speichern**, choose a unique password of at least 12 characters and confirm it. Click **Speichern**. The extension stores the encrypted key locally and keeps the password out of its storage and requests. After a restart, open settings and choose **Entsperren** with your password. **Sperren** locks the key again. If you forget the password, use **Zurücksetzen** and configure the connection again.

<img src="docs/protected.png" alt="Optional password and confirmation in the German settings" width="370">
<img src="docs/unlock.png" alt="Unlock the saved API key for this session" width="370">

**Security note.** Protection covers the saved copy. Someone with access to an unlocked session can still use the connection. The endpoint and deployment remain visible. Use a strong password. The extension uses Web Crypto with [PBKDF2-HMAC-SHA-256](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2) (600,000 iterations, random 16-byte salt) and [AES-256-GCM](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) with a fresh 12-byte IV and authenticated connection details.

On upgrade, an API key previously saved in plaintext moves to the current session on first settings access. The extension removes the plaintext entry from its settings. Enable encrypted storage before closing the browser if you want to keep it. This cannot remove copies from older profile backups. **Zurücksetzen** clears the configuration and releases the optional resource permission.

## Development

Use Node.js 22.12+ and a system with the `zip` command for packaging.

```sh
npm ci
npx playwright install chromium
npm test
npm run package
```

The package contains only the runtime files in `extension/`. Browser tests use temporary profiles, local composer fixtures and simulated Foundry responses. To run the standalone editor tests in an installed Edge browser, use `BROWSER_CHANNEL=msedge node --test tests/composer.test.mjs tests/lexical.test.mjs`.

A live Chrome test in a signed-in work account verified the new rewriting instructions in Cowork, including Undo. The packaged extension tests use dummy credentials and intercepted model responses. Automated tests also check that the underlying Lexical editor state actually changed. The managed Edge device allowed editor tests but blocked unpacked installation. The Entra browser flow and managed policy were simulated, and the generated Intune scripts were checked with PowerShell -WhatIf. Check the actual consent, policy delivery and installation with your pilot group.

## License

[MIT](LICENSE)

<!-- jr-brand-footer:start -->
---

[Articles and guides](https://jannikreinhard.com/) · [Repository index](https://github.com/JayRHa/.github/blob/main/REPOSITORIES.md)
<!-- jr-brand-footer:end -->

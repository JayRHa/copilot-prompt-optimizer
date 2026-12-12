# Copilot Prompt Optimizer

Rewrite a draft in Microsoft Copilot Chat or Cowork with your own Microsoft Foundry deployment. Click the purple star, review the new wording in the same box and decide when to send. The extension never presses Send or starts a task.

![A Windows update email draft and the star to the left of Send in Copilot](docs/chat.png)

[Download the extension for Chrome and Edge](https://github.com/JayRHa/copilot-prompt-optimizer/releases/download/v1.1.0/copilot-prompt-optimizer-1.1.0.zip) · [Release notes](https://github.com/JayRHa/copilot-prompt-optimizer/releases/tag/v1.1.0)

## For organizations

[Preconfigure the connection and deploy it with Intune](deployment/README.md). Set the endpoint, deployment and authentication mode centrally via managed browser policy or generate a private ZIP. The managed profile supports interactive Microsoft sign-in through a tenant app registration. No shared key is included. The public download still supports individual setup.

## Install

1. Extract the release ZIP to a folder you can keep. The folder should contain `manifest.json`. If you cloned this repository, select its `extension` folder instead.
2. Open `chrome://extensions` in [Google Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) or `edge://extensions` in [Microsoft Edge](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading). Use a current desktop version (Chromium 123 or later).
3. Enable **Developer mode**, choose **Load unpacked** and select that folder.
4. Reload any Copilot tabs you already had open. After updating the files in place, click **Reload** on the extension card first.

![Chrome with Developer mode enabled, Load unpacked at the top and the installed extension](docs/chrome-extensions.png)

If your organization blocks unpacked extensions, ask your administrator about approved deployment options. [This is what the managed Edge settings look like](docs/edge-extensions.png). The ZIP is for manual installation. It has no automatic updater.

## Connect your deployment

Click the extension icon in the browser toolbar to reopen settings. Version 1.1 has a German interface. The rewrite instructions ask the model to keep the draft's language.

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

These two screenshots show the released extension running in Chrome against a local test page that reproduces the Cowork toolbar. The page hides Send when the editor is empty. The reply is a fixed example used to check the undo button. No live task was started.

![Local test showing the disabled star between Auto and the microphone in an empty task field](docs/cowork-test-empty.png)

![Local test after a simulated rewrite showing the curved arrow to the right of the star](docs/cowork-test-result.png)

## An example with a live deployment

Here is the actual response from a Foundry chat deployment in the public Copilot input box in Chrome. The purple curved arrow restored the original wording before the draft was cleared.

![A live German rewrite keeps the email as a draft. The undo arrow sits between the star and Send.](docs/live-chat.png)

## Data handling

Only clicking the star sends the current draft and fixed editing instructions directly to the configured Foundry endpoint. The extension does not collect chat history, read attachments, save drafts to disk or use an intermediary service. It skips editors containing detected embedded objects such as mention chips. Plain text in the draft, including any pasted confidential data, goes to Foundry. Review your organization's rules before using it.

Connection settings stay in the local browser profile. By default, the credential is held in [extension session storage](https://developer.chrome.com/docs/extensions/reference/api/storage) and needs to be entered again after a browser restart. **Schlüssel auf diesem Gerät behalten** stores an API key in local extension storage without application-level encryption. Tokens always stay in session storage. **Zurücksetzen** clears the configuration and removes the configured resource permission.

## Development

Use Node.js 22.12+ and a system with the `zip` command for packaging.

```sh
npm ci
npx playwright install chromium
npm test
npm run package
```

The package contains only the runtime files in `extension/`. Browser tests use temporary profiles, local composer fixtures and simulated Foundry responses. To run the standalone editor tests in an installed Edge browser, use `BROWSER_CHANNEL=msedge node --test tests/composer.test.mjs`.

Version 1.1 was tested in Google Chrome with a live Foundry API key on the public Copilot composer. The packaged configuration was checked in a dedicated test profile. The signed-in Cowork layout was checked separately and then tested locally with the extension. The managed Edge device allowed editor tests but blocked unpacked installation. The Entra browser flow and managed policy were simulated, and the generated Intune scripts were checked with PowerShell -WhatIf. Check the actual consent, policy delivery and installation with your pilot group.

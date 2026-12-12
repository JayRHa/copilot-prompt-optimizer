(() => {
  const origins = chrome.runtime
    .getManifest()
    .content_scripts[0].matches.map((match) => new URL(match).origin);
  if (
    !origins.includes(location.origin) ||
    Array.from(location.ancestorOrigins).some((origin) => !origins.includes(origin))
  )
    return;

  const field =
    ':is(textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"])';
  const excluded = `:not(
    [role="searchbox"], [aria-label*="feedback" i], [placeholder*="feedback" i],
    [aria-label*="search" i], [aria-label*="suchen" i], [role="search"] *
  )`;
  const editorSelector =
    field +
    excluded +
    `:is(
    #m365-chat-editor-target-element, #userInput, #userInputTextbox, #copilot-chat-textarea,
    #unauth-prompt-input, [data-testid="composer-input"], [data-testid="chat-input"],
    [aria-label*="copilot" i], [placeholder*="copilot" i], [data-placeholder*="copilot" i],
    [aria-placeholder*="copilot" i], #m365-chat-editor-target-element [role="textbox"],
    [data-testid="composer"] textarea, [data-testid="composer"] [role="textbox"],
    [data-testid="composer-input"] [role="textbox"],
    [aria-label*="cowork" i], [placeholder*="cowork" i], [data-placeholder*="cowork" i],
    [role="textbox"][aria-label="Start a task" i], [role="textbox"][aria-label="Aufgabe starten" i],
    #cowork-chat-input, [data-testid="cowork-composer"] *, [data-testid="cowork-input"]
  )`;
  const taskSelector =
    field +
    excluded +
    `:is(
    [placeholder*="task" i], [aria-label*="task" i], [data-placeholder*="task" i],
    [placeholder*="Aufgabe" i], [aria-label*="Aufgabe" i], [data-placeholder*="Aufgabe" i],
    [data-lexical-editor="true"], .ProseMirror, [aria-multiline="true"], form textarea
  ):not([role="dialog"] *, [role="search"] *)`;
  const candidates = editorSelector + ', ' + taskSelector;
  function isComposer(editor) {
    if (editor.matches(editorSelector)) return true;
    if (!editor.matches(taskSelector)) return false;
    // Cowork can be a route or a mode selected in the same single-page application.
    return (
      /(?:^|[/?#=&])cowork(?:$|[/?#=&])/i.test(
        location.pathname + location.search + location.hash,
      ) ||
      Boolean(
        document.querySelector(`
        :is([aria-selected="true"], [aria-pressed="true"], [aria-checked="true"]):is(
          [aria-label*="cowork" i], [data-testid*="cowork" i], [value="cowork" i]
        )`),
      )
    );
  }
  const micSelector = 'button:is([aria-label="Start dictation" i],[aria-label*="Diktier" i])';
  const sendSelector = `button:is(
    [type="submit"], [data-testid="sendButton"], [data-testid="send-button"],
    [data-testid="submit-button"], [aria-label^="Send" i], [aria-label*="senden" i],
    [aria-label*="abschicken" i], [aria-label="Submit message" i]
  )`;
  const tools = new Map();

  // Copilot appends transient, invisible caret markers to a rich draft.
  function withoutMarkers(text) {
    return text.replace(/[\u200b\u200c\u200e\u200f\ufeff]+$/u, '');
  }

  function read(editor) {
    if (editor instanceof HTMLTextAreaElement) return editor.value;
    // Lexical's rich-text paste creates one paragraph per newline. innerText
    // adds a second newline between paragraphs, which breaks verification and
    // can multiply blank lines each time the draft is restored.
    if (editor.matches('[data-lexical-editor=true]') && editor.children.length > 1) {
      const blocks = Array.from(editor.childNodes);
      if (blocks.every((block) => block.nodeName === 'P')) {
        const lines = blocks.map((block) => {
          const line = block.innerText;
          return line === '\n' ? '' : line;
        });
        return withoutMarkers(lines.join('\n'));
      }
    }
    return withoutMarkers(editor.innerText);
  }

  function hasObjects(editor) {
    return Boolean(
      editor.querySelector(
        '[contenteditable="false"], [data-mention], [data-lexical-decorator], img, a[href], [role="button"]',
      ),
    );
  }

  function writable(editor) {
    return (
      editor.isConnected &&
      isComposer(editor) &&
      editor.getClientRects().length &&
      !editor.matches(':disabled, [readonly], [aria-disabled="true"], [aria-readonly="true"]')
    );
  }

  const settle = () =>
    new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

  function normalize(value) {
    return withoutMarkers(value)
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .trim();
  }

  function selectDraft(editor) {
    const selection = document.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    // Lexical keeps a separate invisible text node after the last visible character.
    // Set endpoints on actual text nodes so its selection maps to model offsets.
    if (editor.matches('[data-lexical-editor=true]')) {
      const nodes = Array.from(editor.querySelectorAll('[data-lexical-text]')).filter(
        // An insertion can reuse the old caret node for real text.
        (el) => el.firstChild?.nodeType === Node.TEXT_NODE && withoutMarkers(el.textContent),
      );
      if (nodes.length) {
        const last = nodes.at(-1).firstChild;
        range.setStart(nodes[0].firstChild, 0);
        range.setEnd(last, last.length);
      }
    }
    selection.removeAllRanges();
    selection.addRange(range);
  }

  async function replace(editor, text, canApply) {
    if (editor instanceof HTMLTextAreaElement) {
      if (editor.maxLength >= 0 && text.length > editor.maxLength) return false;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(
        editor,
        text,
      );
      editor.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          composed: true,
          inputType: 'insertReplacementText',
          data: text,
        }),
      );
      editor.focus({ preventScroll: true });
      editor.setSelectionRange(text.length, text.length);
    } else {
      editor.focus({ preventScroll: true });
      selectDraft(editor);
      if (editor.matches('[data-lexical-editor=true]')) {
        // The editor owns its document. Wait for its selectionchange listener, then
        // ask it to commit plain text through the controlled insertion handler.
        await settle();
        const selection = document.getSelection();
        if (
          !canApply() ||
          !editor.contains(selection.anchorNode) ||
          !editor.contains(selection.focusNode) ||
          normalize(selection.toString()).replace(/\n/g, '') !==
            normalize(read(editor)).replace(/\n/g, '')
        )
          return false;
        const transfer = new DataTransfer();
        transfer.setData('text/plain', text);
        const handled = !editor.dispatchEvent(
          new InputEvent('beforeinput', {
            inputType: 'insertReplacementText',
            bubbles: true,
            composed: true,
            cancelable: true,
            data: text,
            dataTransfer: transfer,
          }),
        );
        if (handled) await settle();
        if (canApply() && normalize(text) !== normalize(read(editor))) {
          editor.dispatchEvent(
            new ClipboardEvent('paste', {
              bubbles: true,
              cancelable: true,
              composed: true,
              clipboardData: transfer,
            }),
          );
        }
      } else {
        document.execCommand('insertText', false, text);
      }
    }
    // A successful browser command does not mean the host kept the edit.
    await settle();
    return writable(editor) && normalize(read(editor)) === normalize(text);
  }
  function horizontal(element) {
    const style = getComputedStyle(element);
    return style.display.includes('flex') && style.flexDirection.startsWith('row');
  }

  function place(editor, host) {
    // Look for the local action row, including when Copilot wraps Send in a tooltip.
    let row;
    let child = editor;
    for (let depth = 0; depth < 6; depth++) {
      const parent = child.parentElement;
      if (!parent || parent.matches('body, main, section, [role=main]')) break;
      const send = parent.matches('.unauth-prompt-input-border')
        ? parent.lastElementChild
        : parent.querySelector(micSelector) || parent.querySelector(sendSelector);
      if (send && !editor.contains(send)) {
        // Cowork keeps Send inside a zero-width grid until typing starts.
        // Walk past clipped wrappers to the persistent model / microphone row.
        let anchor = send;
        while (anchor.parentElement !== parent) {
          const container = anchor.parentElement;
          if (horizontal(container) && container.getBoundingClientRect().width > 0) break;
          anchor = container;
        }
        if (!horizontal(anchor.parentElement)) anchor = send;
        if (anchor !== host && host.nextElementSibling !== anchor) anchor.before(host);
        return;
      }
      if (!row && horizontal(parent)) row = child;
      if (parent.matches('form, [role=group]')) break;
      child = parent;
    }
    if (!host.isConnected) (row || editor).after(host);
  }

  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    :host {
      all: initial; display: inline-flex; align-items: center; vertical-align: middle;
      flex: 0 0 auto; align-self: center; margin-inline: 3px; gap: 2px; color-scheme: light dark;
    }
    button {
      font: 500 14px/1 system-ui, sans-serif; cursor: pointer; color: inherit;
      border: none; background: transparent; padding: 0;
    }
    .icon {
      width: 32px; height: 32px; display: grid; place-items:center; border-radius: 50%;
      color: light-dark(#5040c8, #c0b9ff); background: light-dark(#f0eeff, #383358);
    }
    .icon:hover:enabled { color: white; background: #5145cd; }
    .icon:disabled { opacity: .48; cursor: default; }
    .icon[aria-busy=true] { opacity: 1; cursor: progress; }
    [aria-busy=true] svg { animation: turn 1.4s linear infinite; }
    @keyframes turn { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { [aria-busy=true] svg { animation: none; } }
    button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
    [popover] {
      position: fixed; inset: auto; margin: 0; box-sizing: border-box;
      max-width: min(340px, calc(100vw - 24px)); padding: 10px 14px;
      background: #222638; color: white; border-radius: 12px; border: 0;
      box-shadow: 0 6px 20px #0002; font: 14px/1.45 system-ui, sans-serif;
    }
    [popover] button { text-decoration: underline; margin-left: 8px; line-height: 1.5; }
    [hidden] { display: none; }
  `);

  function button(label, path) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'icon';
    element.title = label;
    element.setAttribute('aria-label', label);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '19');
    svg.setAttribute('height', '19');
    svg.setAttribute('aria-hidden', 'true');
    const shape = document.createElementNS(svg.namespaceURI, 'path');
    shape.setAttribute('d', path);
    shape.setAttribute('fill', 'none');
    shape.setAttribute('stroke', 'currentColor');
    shape.setAttribute('stroke-width', '1.8');
    shape.setAttribute('stroke-linejoin', 'round');
    shape.setAttribute('stroke-linecap', 'round');
    svg.append(shape);
    element.append(svg);
    return element;
  }

  function mount(editor) {
    const host = document.createElement('span');
    const root = host.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [sheet];
    const improve = button(
      'Prompt mit Microsoft Foundry optimieren',
      'M10 4Q11 12 18 13Q11 14 10 22Q9 14 2 13Q9 12 10 4Z M19 2V8M16 5H22',
    );
    improve.title += ' · by jannikreinhard.com';
    const undo = button(
      'Ursprünglichen Entwurf wiederherstellen',
      'M9 5L3 11L9 17M3 11H15A6 6 0 0 1 21 17V19',
    );
    const notice = document.createElement('div');
    notice.popover = 'manual';
    notice.setAttribute('role', 'status');
    const setup = document.createElement('button');
    setup.type = 'button';
    setup.textContent = 'Einstellungen';
    root.append(improve, undo, notice);
    place(editor, host);

    let previous;
    let busy = false;
    let version = 0;
    let timer;
    function announce(text, settings = false) {
      if (!host.isConnected) return;
      clearTimeout(timer);
      notice.textContent = text;
      if (settings) notice.append(setup);
      notice.showPopover();
      const bounds = improve.getBoundingClientRect();
      notice.style.left =
        Math.max(
          12,
          Math.min(bounds.right - notice.offsetWidth, innerWidth - notice.offsetWidth - 12),
        ) + 'px';
      notice.style.top =
        (bounds.top > notice.offsetHeight + 14
          ? bounds.top - notice.offsetHeight - 8
          : bounds.bottom + 8) + 'px';
      timer = setTimeout(() => notice.hidePopover(), settings ? 10000 : 4000);
    }
    function refresh() {
      const content =
        editor instanceof HTMLTextAreaElement ? editor.value : withoutMarkers(editor.textContent);
      improve.disabled = busy || !writable(editor) || !content.trim();
      improve.setAttribute('aria-busy', String(busy));
      undo.hidden = busy || !previous;
    }
    function edited() {
      version++;
      previous = null;
      notice.hidePopover();
      refresh();
    }
    function current(draft, url) {
      return (
        host.isConnected &&
        writable(editor) &&
        location.href === url &&
        read(editor) === draft &&
        !hasObjects(editor)
      );
    }
    async function optimize() {
      const original = read(editor);
      if (busy || !original.trim() || !writable(editor)) return;
      if (hasObjects(editor)) {
        announce(
          'Der Entwurf enthält eingebettete Elemente. Nur reiner Text lässt sich sicher ersetzen.',
        );
        return;
      }
      const url = location.href;
      const start = version;
      busy = true;
      refresh();
      notice.hidePopover();
      try {
        const response = await chrome.runtime.sendMessage({ type: 'optimize', prompt: original });
        if (start !== version || !current(original, url)) {
          announce('Der Entwurf hat sich geändert und bleibt erhalten.');
        } else if (response?.error) {
          announce(response.error, response.setup);
        } else if (!response?.text?.trim() || response.text === original) {
          announce('Keine Änderung vorgeschlagen.');
        } else if (
          (await replace(
            editor,
            response.text,
            () => start === version && current(original, url),
          )) &&
          location.href === url &&
          host.isConnected
        ) {
          previous = { original, result: read(editor), url };
          announce('Prompt optimiert. Mit dem Pfeil kannst du die Änderung rückgängig machen.');
        } else {
          if (current(original, url)) {
            announce(
              'Der Vorschlag passt nicht automatisch in dieses Eingabefeld. Du kannst den Text kopieren.',
            );
            clearTimeout(timer);
            const field = document.createElement('textarea');
            field.setAttribute('aria-label', 'Vorschlag zum Kopieren');
            field.readOnly = true;
            field.value = response.text;
            field.rows = 4;
            field.style.cssText =
              'display:block;width:100%;margin-top:8px;box-sizing:border-box;font:inherit;';
            const close = document.createElement('button');
            close.type = 'button';
            close.textContent = 'Schließen';
            close.addEventListener('click', () => notice.hidePopover(), { once: true });
            notice.append(field, close);
            notice.style.top =
              (improve.getBoundingClientRect().top > notice.offsetHeight + 12
                ? improve.getBoundingClientRect().top - notice.offsetHeight - 8
                : improve.getBoundingClientRect().bottom + 8) + 'px';
            field.focus();
            field.select();
          } else announce('Der Entwurf hat sich geändert. Bitte prüfe den Text.');
        }
      } catch {
        announce('Bitte lade die Copilot-Seite neu und versuche es noch einmal.');
      } finally {
        busy = false;
        refresh();
      }
    }
    // Keep focus in the editor. Do not let a parent form interpret clicks or Enter as Send.
    root.addEventListener('mousedown', (event) => {
      if (event.target.closest('button')) event.preventDefault();
    });
    root.addEventListener('keydown', (event) => event.stopPropagation());
    root.addEventListener('click', async (event) => {
      event.stopPropagation();
      if (!event.isTrusted) return;
      const action = event.target.closest('button');
      if (action === improve) void optimize();
      if (action === setup) void chrome.runtime.sendMessage({ type: 'settings' });
      if (action === undo && previous && current(previous.result, previous.url)) {
        const { original, result, url } = previous;
        const start = version;
        busy = true;
        refresh();
        try {
          if (await replace(editor, original, () => start === version && current(result, url)))
            edited();
          else announce('Der ursprüngliche Entwurf konnte nicht eingesetzt werden.');
        } finally {
          busy = false;
          refresh();
        }
      }
    });
    // Lexical can commit a paste or a clear inside a paragraph without a
    // native input event. Watch just this composer, not the conversation.
    const changes = new MutationObserver(() => {
      if (previous && read(editor) !== previous.result) previous = null;
      refresh();
    });
    if (editor.isContentEditable)
      changes.observe(editor, { childList: true, characterData: true, subtree: true });
    editor.addEventListener('input', edited);
    refresh();
    return {
      host,
      refresh,
      destroy() {
        clearTimeout(timer);
        changes.disconnect();
        editor.removeEventListener('input', edited);
        host.remove();
      },
    };
  }

  function attach(editor) {
    if (!tools.has(editor) && isComposer(editor) && editor.getClientRects().length)
      tools.set(editor, mount(editor));
  }
  function prune() {
    for (const [editor, control] of tools) {
      if (!editor.isConnected || !control.host.isConnected || !isComposer(editor)) {
        control.destroy();
        tools.delete(editor);
      }
    }
  }
  function scan() {
    prune();
    for (const [editor, control] of tools) {
      // Some layouts add Send only after the first character is typed.
      place(editor, control.host);
      control.refresh();
    }
    document.querySelectorAll(candidates).forEach(attach);
  }

  // Copilot replaces its composer on client-side navigation. Coalesce structural
  // updates and skip streamed text nodes. Also handle focus in open shadow trees.
  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      scan();
    });
  }
  const relevant = [candidates, sendSelector, micSelector].join(', ');
  new MutationObserver((records) => {
    if (pending) return;
    for (const [editor, control] of tools) {
      if (!editor.isConnected || !control.host.isConnected) return schedule();
    }
    for (const record of records) {
      if (
        tools.has(record.target) ||
        record.target.matches?.(candidates) ||
        record.target.matches?.('[aria-label*="cowork" i], [data-testid*="cowork" i]')
      )
        return schedule();
      for (const node of record.addedNodes) {
        if (
          node.nodeType === Node.ELEMENT_NODE &&
          (node.matches(relevant) || node.querySelector(relevant))
        ) {
          return schedule();
        }
      }
    }
  }).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      'contenteditable',
      'disabled',
      'readonly',
      'aria-disabled',
      'aria-readonly',
      'hidden',
      'aria-label',
      'placeholder',
      'aria-selected',
      'aria-pressed',
      'aria-checked',
    ],
  });
  document.addEventListener('focusin', (event) => {
    const editor = event.composedPath().find((node) => node.matches?.(candidates));
    if (editor) {
      // Focus can arrive before the scheduled scan following a composer swap.
      prune();
      attach(editor);
    }
  });
  window.navigation?.addEventListener('navigatesuccess', schedule);
  scan();
})();

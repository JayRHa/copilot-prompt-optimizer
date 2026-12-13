'use strict';
const get = id => document.getElementById(id);
function select(rewritten) {
    get('before').setAttribute('aria-pressed', !rewritten);
    get('after').setAttribute('aria-pressed', rewritten);
    get('shot').src = rewritten ? 'work-result.webp' : 'work-filled.webp';
    get('shot').alt = rewritten ? 'Cowork with the rewritten request and Undo' : 'Original draft for a Windows update email';
    get('caption').textContent = rewritten
        ? 'The new prompt asks for a subject, marks unknown details and keeps the email unsent.'
        : 'A short German request for an unsent Windows update email.';
}
get('after').onclick = () => select(true);
get('before').onclick = get('undo').onclick = () => select(false);
get('preview').onclick = () => {
    get('large').src = get('shot').src;
    get('large').alt = get('shot').alt;
    get('zoom').showModal();
};
get('close').onclick = () => get('zoom').close();
for (const el of document.querySelectorAll('article button')) el.onclick = async () => {
    const text = el.parentElement.querySelector('p').textContent;
    try {
        await navigator.clipboard.writeText(text);
        el.textContent = 'Copied ✓';
        setTimeout(() => { el.textContent = 'Copy draft'; }, 1800);
    } catch { window.prompt('Copy this draft', text); }
};

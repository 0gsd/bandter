// Entry editor niceties: a tiny Markdown toolbar and a live preview.
// The form works without any of this.

(() => {
  const source = document.querySelector('[data-preview-source]');
  const preview = document.querySelector('[data-preview]');
  const toolbar = document.querySelector('[data-toolbar-for]');
  if (!source) return;

  /* ---- toolbar: wrap or prefix the selection ---- */

  const WRAP = { bold: ['**', '**', 'bold'], italic: ['*', '*', 'italic'] };
  const PREFIX = { quote: '> ', list: '- ' };

  function apply(kind) {
    const { selectionStart: start, selectionEnd: end, value } = source;
    const selected = value.slice(start, end);
    let replacement;
    if (WRAP[kind]) {
      const [open, close, placeholder] = WRAP[kind];
      replacement = `${open}${selected || placeholder}${close}`;
    } else if (PREFIX[kind]) {
      replacement = (selected || 'text').split('\n').map((line) => PREFIX[kind] + line).join('\n');
    } else if (kind === 'link') {
      replacement = `[${selected || 'link text'}](https://)`;
    } else {
      return;
    }
    source.setRangeText(replacement, start, end, 'select');
    source.focus();
    source.dispatchEvent(new Event('input', { bubbles: true }));
  }

  toolbar?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-md]');
    if (button) apply(button.dataset.md);
  });

  /* ---- live preview: the server renders, so preview == what gets published ---- */

  if (!preview) return;
  let timer;
  let latest = 0;

  async function refresh() {
    const ticket = (latest += 1);
    if (!source.value.trim()) {
      preview.innerHTML = '';
      return;
    }
    try {
      const res = await fetch('/api/preview', { method: 'POST', body: new URLSearchParams({ body: source.value }) });
      if (!res.ok || ticket !== latest) return;
      preview.innerHTML = (await res.json()).html; // sanitized by the server
    } catch {
      // Offline or signed out: leave the last preview in place.
    }
  }

  source.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(refresh, 400);
  });
  if (source.value.trim()) refresh();
})();

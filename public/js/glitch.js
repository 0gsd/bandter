/* glitch.js -- bandter.org progressive enhancement. No dependencies.
 *
 * Everything on the site works with this file missing. It adds four small
 * things, each attached through data-* attributes (see design/README.md):
 *
 *   1. [data-md-editor]   Markdown toolbar + live preview on the entry editor
 *   2. [data-slug-source] fills the slug field from the band name as you type
 *   3. [data-clapometer]  keeps the "You gave this N claps" readout in sync
 *   4. [data-glitch]      an occasional extra twitch on glitchy elements
 *                         (skipped under prefers-reduced-motion)
 */
(function () {
  'use strict';

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function each(sel, root, fn) {
    Array.prototype.forEach.call((root || document).querySelectorAll(sel), fn);
  }

  /* ---- 1. Markdown editor --------------------------------------------- */

  function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Inline Markdown on already-escaped text. Links are http(s) only.
  function inline(s) {
    return s
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" rel="nofollow noopener">$1</a>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/(^|[\s(])_([^_\s][^_]*)_(?=$|[\s).,!?;:])/g, '$1<em>$2</em>');
  }

  // A deliberately small Markdown subset, good enough for a *preview*:
  // paragraphs, #-headings, > quotes, - / 1. lists, ---, and the inline bits
  // above. The server's renderer is the source of truth for the saved entry;
  // give the editor a data-md-preview-url to use it for the preview too.
  function miniMarkdown(src) {
    var lines = esc(src.replace(/\r\n?/g, '\n')).split('\n');
    var out = [], para = [], list = null, quote = [];
    function flushPara() { if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } }
    function flushList() { if (list) { out.push('<' + list.tag + '><li>' + list.items.map(inline).join('</li><li>') + '</li></' + list.tag + '>'); list = null; } }
    function flushQuote() { if (quote.length) { out.push('<blockquote><p>' + inline(quote.join(' ')) + '</p></blockquote>'); quote = []; } }
    function flushAll() { flushPara(); flushList(); flushQuote(); }
    lines.forEach(function (line) {
      var m;
      if (/^\s*$/.test(line)) { flushAll(); }
      else if ((m = /^(#{1,4})\s+(.*)$/.exec(line))) { flushAll(); var h = Math.min(m[1].length + 1, 4); out.push('<h' + h + '>' + inline(m[2]) + '</h' + h + '>'); }
      else if (/^(-{3,}|\*{3,})\s*$/.test(line)) { flushAll(); out.push('<hr>'); }
      else if ((m = /^&gt;\s?(.*)$/.exec(line))) { flushPara(); flushList(); quote.push(m[1]); }
      else if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) { flushPara(); flushQuote(); if (!list || list.tag !== 'ul') { flushList(); list = { tag: 'ul', items: [] }; } list.items.push(m[1]); }
      else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) { flushPara(); flushQuote(); if (!list || list.tag !== 'ol') { flushList(); list = { tag: 'ol', items: [] }; } list.items.push(m[1]); }
      else { flushList(); flushQuote(); para.push(line); }
    });
    flushAll();
    return out.join('\n');
  }

  // Toolbar actions: wrap the selection, or prefix the selected lines.
  var WRAP = { bold: ['**', '**', 'bold'], italic: ['*', '*', 'italic'] };
  var PREFIX = { quote: '> ', ul: '- ', ol: '1. ', heading: '### ' };

  function applyFormat(ta, kind) {
    var a = ta.selectionStart, b = ta.selectionEnd, v = ta.value, sel = v.slice(a, b), rep, selA, selB;
    if (WRAP[kind]) {
      var w = WRAP[kind], text = sel || w[2];
      rep = w[0] + text + w[1]; selA = a + w[0].length; selB = selA + text.length;
    } else if (kind === 'link') {
      var label = sel || 'link text';
      rep = '[' + label + '](https://)'; selA = a + label.length + 3; selB = selA + 8;
    } else if (PREFIX[kind]) {
      var start = v.lastIndexOf('\n', a - 1) + 1;           // widen to whole lines
      var block = v.slice(start, b) || '';
      rep = block.split('\n').map(function (l, i) {
        return (kind === 'ol' ? (i + 1) + '. ' : PREFIX[kind]) + l;
      }).join('\n');
      a = start; selA = start; selB = start + rep.length;
    } else { return; }
    ta.value = v.slice(0, a) + rep + v.slice(b);
    ta.focus();
    ta.setSelectionRange(selA, selB);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }

  each('[data-md-editor]', document, function (editor) {
    var ta = editor.querySelector('[data-md-input]');
    var preview = editor.querySelector('[data-md-preview]');
    if (!ta) return;
    each('button[data-md]', editor, function (btn) {
      btn.addEventListener('click', function () { applyFormat(ta, btn.getAttribute('data-md')); });
    });
    if (!preview) return;
    var url = editor.getAttribute('data-md-preview-url'), timer = null, seq = 0;
    function render() {
      if (!ta.value.trim()) { preview.innerHTML = '<p class="preview__empty">Nothing to preview yet.</p>'; return; }
      if (!url) { preview.innerHTML = miniMarkdown(ta.value); return; }
      var mine = ++seq;                                    // server-rendered preview
      fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: ta.value })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
        .then(function (html) { if (mine === seq) preview.innerHTML = html; })
        .catch(function () { if (mine === seq) preview.innerHTML = miniMarkdown(ta.value); });
    }
    ta.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(render, url ? 400 : 120); });
    render();
  });

  /* ---- 2. Slug suggestion ---------------------------------------------- */

  function slugify(s) {
    if (s.normalize) s = s.normalize('NFKD').replace(/[̀-ͯ]/g, '');
    return s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  }

  each('[data-slug-source]', document, function (source) {
    var form = source.form || document;
    var slug = form.querySelector('[data-slug-input]');
    if (!slug || slug.readOnly) return;
    var touched = slug.value !== '';                       // never overwrite what is there
    slug.addEventListener('input', function () { touched = true; });
    source.addEventListener('input', function () { if (!touched) slug.value = slugify(source.value); });
  });

  /* ---- 3. Clap-o-meter readout ------------------------------------------ */

  each('[data-clapometer]', document, function (form) {
    var out = form.querySelector('[data-clap-output]');
    if (!out) return;
    form.addEventListener('change', function (e) {
      if (e.target && e.target.name === 'claps') out.textContent = e.target.value;
    });
  });

  /* ---- 4. Occasional twitch ---------------------------------------------- */

  // Share buttons for pictures (the setlist square): shown only where the
  // browser can share a file, which is mostly phones. Everyone gets "Download".
  each('[data-share-image]', document, function (button) {
    if (!navigator.share || !navigator.canShare) return;
    var probe = new File([''], 'x.png', { type: 'image/png' });
    if (!navigator.canShare({ files: [probe] })) return;
    button.hidden = false;
    button.addEventListener('click', function () {
      fetch(button.getAttribute('data-share-image'))
        .then(function (res) { return res.blob(); })
        .then(function (blob) {
          var file = new File([blob], button.getAttribute('data-share-name') || 'setlist.png', { type: 'image/png' });
          return navigator.share({ files: [file], title: button.getAttribute('data-share-title') || '', url: location.href.split('#')[0] });
        })
        .catch(function () { /* cancelled, or not allowed: the download link is right there */ });
    });
  });

  // Lightbox: the full-size flier is a :target and needs no script, but Esc
  // should close it like everywhere else.
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && document.querySelector('.lightbox:target')) location.hash = '#flier';
  });

  if (!reduceMotion) {
    var twitchy = document.querySelectorAll('[data-glitch]');
    if (twitchy.length) {
      (function twitch() {
        var el = twitchy[Math.floor(Math.random() * twitchy.length)];
        el.classList.add('is-glitching');
        setTimeout(function () { el.classList.remove('is-glitching'); }, 400);
        setTimeout(twitch, 2500 + Math.random() * 6000);
      })();
    }
  }
})();

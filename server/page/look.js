// What an assistant works with on a page: its words in reading order, with a number for everything that can be used.
// Called as (script)(step, args) in a world of its own, so the site neither sees nor changes any of it.
(function (step, args) {
  var USE = 'a[href],button,input:not([type="hidden"]),textarea,select,summary,[role="button"],[role="link"],[role="checkbox"],[role="radio"],[role="switch"],[role="tab"],[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"],[role="option"],[role="combobox"],[role="textbox"],[role="searchbox"],[role="slider"],[contenteditable=""],[contenteditable="true"],[onclick]';
  var SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|HEAD|OBJECT|EMBED)$/i;
  var s = window.__mmLook || (window.__mmLook = { numbers: new WeakMap(), things: {}, marks: {} });
  function squeeze(t, max) { t = (t || '').replace(/\s+/g, ' ').trim(); return t.length > max ? t.slice(0, max) + '…' : t; }

  // Where an element is in the window, also when it is in a frame of the same site.
  function place(el) {
    var r = el.getBoundingClientRect(), x = r.left, y = r.top;
    for (var w = el.ownerDocument.defaultView; w && w !== window; w = w.parent) {
      var f = w.frameElement;
      if (!f) break;
      var b = f.getBoundingClientRect();
      x += b.left + f.clientLeft; y += b.top + f.clientTop;
    }
    return { x: x, y: y, w: r.width, h: r.height };
  }
  function drawn(el) {
    var c = getComputedStyle(el);
    return c.display !== 'none' && c.visibility !== 'hidden' && c.opacity !== '0';
  }
  function field(el) { return /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName); }
  function name(el) {
    var by = (el.getAttribute('aria-labelledby') || '').split(/\s+/).map(function (id) { var o = id && el.getRootNode().getElementById && el.getRootNode().getElementById(id); return o ? o.textContent : ''; }).join(' ').trim();
    var label = field(el) && el.labels && el.labels[0] ? el.labels[0].innerText : '';
    var button = el.tagName === 'INPUT' && /^(submit|button|reset)$/.test(el.type) ? el.value : '';
    var image = el.querySelector && el.querySelector('img[alt]:not([alt=""]),svg[aria-label],[aria-label]');
    return squeeze(el.getAttribute('aria-label') || by || label || button || (field(el) ? '' : el.innerText) || el.placeholder || el.getAttribute('data-placeholder') || el.title
      || (image && (image.alt || image.getAttribute('aria-label'))) || el.name || '', 90);
  }
  function kind(el) {
    var t = el.tagName, role = el.getAttribute('role');
    if (t === 'SELECT') return 'pilihan';
    if (t === 'INPUT' && /^(checkbox|radio)$/.test(el.type)) return 'centang';
    if (t === 'INPUT' && el.type === 'file') return 'berkas';
    if (t === 'INPUT' && el.type === 'password') return 'kata sandi';
    if (t === 'TEXTAREA' || el.isContentEditable || (t === 'INPUT' && !/^(submit|button|reset|image|range|color)$/.test(el.type)) || /^(textbox|searchbox)$/.test(role)) return 'isian';
    if (/^(checkbox|radio|switch)$/.test(role)) return 'centang';
    return t === 'A' && (!role || role === 'link') ? 'tautan' : 'tombol';
  }
  function more(el, k) {
    var out = [];
    // What is in a password field stays there.
    if (k === 'kata sandi') out.push(el.value ? 'terisi' : 'kosong');
    else if (k === 'isian') { var v = squeeze(el.value !== undefined ? el.value : el.textContent, 80); out.push(v ? 'isi: ' + v : 'kosong'); }
    else if (k === 'pilihan') out.push('terpilih: ' + squeeze(el.selectedOptions[0] && el.selectedOptions[0].text, 40) + ', ada: ' + squeeze(Array.prototype.slice.call(el.options, 0, 20).map(function (o) { return squeeze(o.text, 25); }).join(', '), 300));
    else if (k === 'centang') out.push(el.checked || el.getAttribute('aria-checked') === 'true' ? 'aktif' : 'tidak aktif');
    if (el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-current') === 'page') out.push('sedang dipilih');
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') out.push('tidak bisa dipakai');
    return out.length ? ' (' + out.join(', ') + ')' : '';
  }
  function find(n) {
    var el = s.things[n];
    return el && el.isConnected ? el : null;
  }
  function scroller() {
    var el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    for (; el; el = el.parentElement) if (el.scrollHeight > el.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
    return document.scrollingElement || document.documentElement;
  }

  if (step === 'state') return JSON.stringify({ ready: document.readyState, size: document.body ? document.body.getElementsByTagName('*').length + document.body.textContent.length : 0, url: location.href,
    off: document.querySelectorAll('button:disabled,input:disabled,select:disabled,textarea:disabled,[aria-disabled="true"]').length });

  if (step === 'look') {
    var twice = {}, lines = [], line = '', length = 0, count = 0, next = args.next, full = false, bottom = innerHeight * 1.25;
    var flush = function () { line = squeeze(line, 600); if (line && line !== lines[lines.length - 1]) { lines.push(line); length += line.length + 1; } line = ''; if (length > args.max) full = true; };
    var seen = function (el) { var p = place(el); return p.w > 2 && p.h > 2 && p.y + p.h > 0 && p.y < bottom && p.x + p.w > 0 && p.x < innerWidth; };
    var walk = function (node) {
      if (full) return;
      if (node.nodeType === 3) {
        if (!node.nodeValue.trim()) return;
        var up = node.parentElement;
        if (up && drawn(up) && seen(up)) line += ' ' + node.nodeValue;
        return;
      }
      if (node.nodeType !== 1 || SKIP.test(node.tagName)) return;
      var c = getComputedStyle(node);
      if (c.display === 'none' || c.opacity === '0' && !field(node) || node.getAttribute('aria-hidden') === 'true' && !node.querySelector(USE)) return;
      if (node.tagName === 'IFRAME') {
        var inside = null;
        try { inside = node.contentDocument; } catch (e) { /* another site's */ }
        if (inside && inside.body) walk(inside.body);
        else if (seen(node) && node.offsetWidth > 60 && node.offsetHeight > 30) { flush(); line = '(bingkai dari situs lain: ' + squeeze(node.title || node.src, 80) + '; lihat dengan gambar)'; flush(); }
        return;
      }
      var use = node.matches(USE) || (c.cursor === 'pointer' && node.tabIndex >= 0 && !node.closest('a,button'));
      if (use && c.visibility !== 'hidden' && (seen(node) || field(node) && node.labels && node.labels[0] && seen(node.labels[0]))) {
        var n = s.numbers.get(node);
        var k = kind(node), says = name(node);
        // Many sites put a new element in place of the old one at every change. The same thing in the same place keeps its number.
        var mark = k + '|' + says + '|' + squeeze(node.parentElement && node.parentElement.textContent, 80), was = s.marks[mark];
        if (!n) { n = was && !twice[mark] && !(s.things[was] && s.things[was].isConnected) ? was : next++; s.numbers.set(node, n); }
        s.marks[mark] = twice[mark] ? 0 : n; twice[mark] = true;
        s.things[n] = node;
        var holds = k !== 'isian' && node.querySelector(USE);
        flush();
        if (says || k !== 'tautan' && !holds) { line = '[' + n + '] ' + k + ' "' + (holds ? squeeze(says, 50) : says) + '"' + more(node, k); flush(); if (++count >= 120) full = true; }
        if (!holds) return;
      }
      var block = !/^(inline|contents)/.test(c.display);
      if (block) flush();
      var kids = node.shadowRoot ? node.shadowRoot.childNodes : node.tagName === 'SLOT' && node.assignedNodes().length ? node.assignedNodes() : node.childNodes;
      for (var i = 0; i < kids.length && !full; i++) walk(kids[i]);
      if (block) flush();
    };
    // Something over the whole page is all that can be used until it is closed.
    var over = Array.prototype.filter.call(document.querySelectorAll('[aria-modal="true"],dialog[open]'), function (d) { return (d.tagName !== 'DIALOG' || d.matches(':modal') || d.getAttribute('aria-modal')) && drawn(d) && seen(d); }).pop();
    // Others do not say so, but lie on a sheet that covers all the rest.
    if (!over) over = Array.prototype.filter.call(document.querySelectorAll('[role="dialog"],[role="alertdialog"]'), function (d) {
      if (!drawn(d) || !seen(d)) return false;
      var b = d.getBoundingClientRect();
      return [[3, innerHeight / 2], [innerWidth - 4, innerHeight / 2], [innerWidth / 2, 3], [innerWidth / 2, innerHeight - 4]].some(function (at) {
        if (at[0] >= b.left && at[0] <= b.right && at[1] >= b.top && at[1] <= b.bottom) return false;
        var h = document.elementFromPoint(at[0], at[1]);
        if (!h || getComputedStyle(h).position !== 'fixed') return false;
        var r = h.getBoundingClientRect();
        return r.width * r.height > innerWidth * innerHeight * 0.9 && (h.contains(d) || !h.querySelector(USE));
      });
    }).pop();
    if (over) { line = '(yang tampil di atas halaman:)'; flush(); }
    if (over || document.body) walk(over || document.body);
    // A list that was opened in it may be drawn beside it.
    if (over) Array.prototype.forEach.call(document.querySelectorAll('[role="menu"],[role="listbox"],[role="alert"]'), function (d) { if (!over.contains(d) && !d.closest('[aria-hidden="true"]') && drawn(d) && seen(d)) walk(d); });
    flush();
    if (over && !count) { lines = []; length = 0; full = false; walk(document.body); flush(); }
    var box = scroller(), left = Math.max(0, box.scrollHeight - box.clientHeight - box.scrollTop);
    return JSON.stringify({ url: location.href, title: document.title, text: lines.join('\n').slice(0, args.max + 600), next: next, above: Math.round(box.scrollTop / Math.max(1, box.clientHeight) * 10) / 10, below: Math.round(left / Math.max(1, box.clientHeight) * 10) / 10, full: full });
  }

  if (step === 'find') {
    var el = find(args.n);
    if (!el) return JSON.stringify({ gone: true });
    var p = place(el);
    if (p.y < 60 || p.y + p.h > innerHeight - 60 || p.x < 0 || p.x + p.w > innerWidth) el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    p = place(el);
    // A link over several lines has its middle beside its words.
    var r = el.getClientRects()[0], all = el.getBoundingClientRect();
    if (r && el.getClientRects().length > 1) { p.x += r.left - all.left; p.y += r.top - all.top; p.w = r.width; p.h = r.height; }
    var x = Math.min(innerWidth - 2, Math.max(1, p.x + p.w / 2)), y = Math.min(innerHeight - 2, Math.max(1, p.y + p.h / 2)), root = el.getRootNode();
    var here = el.ownerDocument === document ? (root.elementFromPoint ? root : document).elementFromPoint(x, y) : el;
    // In this same tab: a new one would come up in front of what the user is looking at.
    var link = el.closest('a[target]');
    if (args.use && link && !/^_(self|top|parent)$/.test(link.target)) link.target = '_self';
    return JSON.stringify({ x: x, y: y, name: name(el), kind: kind(el), free: !!here && (el.contains(here) || here.contains(el) || !!(el.labels && Array.prototype.some.call(el.labels, function (l) { return l.contains(here); }))), off: !!el.disabled || el.getAttribute('aria-disabled') === 'true' });
  }
  if (step === 'press') { var b = find(args.n); if (b) b.click(); return JSON.stringify({ ok: !!b }); }
  if (step === 'under') { var u = document.elementFromPoint(args.x, args.y), t = u && u.closest(USE); return JSON.stringify({ name: t ? name(t) : '' }); }
  if (step === 'focus') {
    var f = find(args.n), d = f.ownerDocument;
    f.focus();
    if (f.select) f.select();
    else if (f.isContentEditable && f.textContent.trim()) { var range = d.createRange(); range.selectNodeContents(f); var sel = d.defaultView.getSelection(); sel.removeAllRanges(); sel.addRange(range); }
    return JSON.stringify({ ok: true, had: !!(f.value !== undefined ? f.value : f.textContent.trim()) });
  }
  if (step === 'choose') {
    var list = find(args.n), want = args.text.trim().toLowerCase(), options = Array.prototype.slice.call(list.options);
    var pick = options.find(function (o) { return o.text.trim().toLowerCase() === want || o.value.toLowerCase() === want; }) || options.find(function (o) { return want && o.text.toLowerCase().indexOf(want) >= 0; });
    if (!pick) return JSON.stringify({ ok: false });
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(list, pick.value);
    list.dispatchEvent(new Event('input', { bubbles: true }));
    list.dispatchEvent(new Event('change', { bubbles: true }));
    return JSON.stringify({ ok: true });
  }
  return JSON.stringify({ width: innerWidth, height: innerHeight, scroll: scroller().scrollTop });
})

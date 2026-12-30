// Reads the conversation on the page. Called as (script)(needle): finds the message that was sent and what came after it.
(function (needle) {
  function norm(x) { return (x || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
  function shown(el) {
    var r = el.getBoundingClientRect();
    if (r.width < 12 || r.height < 10) return false;
    var s = getComputedStyle(el);
    return s.display !== 'none' && s.visibility !== 'hidden';
  }
  var OUTSIDE = 'nav, aside, header, footer, form, [contenteditable="true"], textarea, [role="dialog"], [role="navigation"]';
  function outermost(list) { return list.filter(function (n) { return !list.some(function (o) { return o !== n && o.contains(n); }); }); }
  function pick(selector, whole) {
    var list = Array.prototype.filter.call(document.querySelectorAll(selector), function (n) { return !n.closest(OUTSIDE) && shown(n) && !(n.querySelector(selector) && !whole); });
    return outermost(list);
  }
  var nodes = pick('[data-message-author-role], [data-role="user"], [data-role="assistant"]', true);
  if (nodes.length < 2) nodes = pick('[data-testid="message-bubble"], [data-testid="message-text"], [data-testid*="chat-message" i], [data-testid*="message-item" i], article', true);
  if (nodes.length < 2) nodes = pick('[role="row"], [role="listitem"]', false);
  if (nodes.length < 2) nodes = pick('[dir="auto"], [class*="markdown" i], [class*="prose" i]', true);

  var left = Infinity, right = -Infinity;
  nodes.forEach(function (n) { var r = n.getBoundingClientRect(); left = Math.min(left, r.left); right = Math.max(right, r.right); });
  function role(n) {
    var said = (n.getAttribute('data-message-author-role') || n.getAttribute('data-role') || '').toLowerCase();
    if (/user|human/.test(said)) return 'user';
    if (said) return 'muse';
    var id = (n.getAttribute('data-testid') || '').toLowerCase();
    if (/(^|[-_])(user|human|outgoing|self)($|[-_])/.test(id)) return 'user';
    if (/(^|[-_])(assistant|bot|incoming|muse|ai)($|[-_])/.test(id)) return 'muse';
    // Without a mark: the user's own messages hug the right edge.
    var r = n.getBoundingClientRect();
    if (r.left - left >= 56 && right - r.right <= 42) return 'user';
    for (var el = n, i = 0; el && i < 4; i++, el = el.parentElement) {
      var s = getComputedStyle(el), p = el.parentElement && getComputedStyle(el.parentElement);
      if (/end$/.test(s.alignSelf) || (p && /flex/.test(p.display) && !/column/.test(p.flexDirection) && /end$/.test(p.justifyContent))) return 'user';
    }
    return 'muse';
  }
  var NOISE = /^(copy|copy code|salin|share|bagikan|retry|regenerate|coba lagi|edit|like|dislike|suka|balas|reply|read|dibaca|delivered|terkirim|more|lainnya)$/i;
  var items = nodes.map(function (n) {
    var text = (n.innerText || '').split('\n').filter(function (l) { return !NOISE.test(l.trim()); }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    return { role: role(n), text: text };
  }).filter(function (m) { return m.text; });

  var want = norm(needle), at = -1, matches = 0;
  if (want) {
    items.forEach(function (m, i) {
      var t = norm(m.text);
      if (m.role === 'user' ? t.indexOf(want) >= 0 : t.indexOf(want) === 0) { at = i; matches++; }
    });
  }
  var reply = at < 0 ? '' : items.slice(at + 1).filter(function (m) { return m.role !== 'user'; }).map(function (m) { return m.text; }).join('\n\n');
  // Whether the end of the conversation is in view; pages leave out what is far from it.
  var bottom = true;
  for (var up = nodes.length ? nodes[nodes.length - 1].parentElement : null; up; up = up.parentElement) {
    if (up.scrollHeight > up.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(up).overflowY)) { var gap = up.scrollHeight - up.clientHeight; bottom = /reverse/.test(getComputedStyle(up).flexDirection) ? Math.abs(up.scrollTop) < 400 : gap - up.scrollTop < 400; break; }
  }
  // A window that is minimised may stop being drawn, and what Muse gets then does not show. Asked for at one look, seen at the next.
  var draw = window.__museDraw || (window.__museDraw = { since: 0 }), frozen = draw.since > 0 && Date.now() - draw.since > 1000;
  if (!draw.since) { draw.since = Date.now(); requestAnimationFrame(function () { draw.since = 0; }); }
  return JSON.stringify({ frozen: frozen, bottom: bottom, url: location.href, title: document.title, matches: matches, reply: reply.slice(0, 60000), messages: want ? [] : items.slice(-60) });
})

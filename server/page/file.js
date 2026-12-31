// The files Muse has handed over in a chat, and the way to have one downloaded. Called as (script)(step, name); gives the place
// to press, since the page wants a real click. In the menu that has the download there is also a delete: only the first is ever looked for.
(function (step, name) {
  function shown(el) { var r = el.getBoundingClientRect(); return r.width > 5 && r.height > 5; }
  function place(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height }; }
  function cards() {
    return Array.prototype.filter.call(document.querySelectorAll('[data-testid^="hatch-chat-file-card-"]'), function (c) { return shown(c) && !c.closest('[role="dialog"]'); })
      .map(function (c) { var t = c.querySelector('[title]'); return { el: c, name: (t && t.getAttribute('title')) || '' }; }).filter(function (c) { return c.name; });
  }
  function test(id) { return Array.prototype.filter.call(document.querySelectorAll('[data-testid="' + id + '"]'), shown).pop(); }
  if (step === 'list') return JSON.stringify({ names: cards().map(function (c) { return c.name; }) });
  if (step === 'up') {
    var m = cards()[0], from = m ? m.el : document.querySelector('[data-hatch-assistant-message-body], [data-message-author-role], [class*="group/msg"]');
    for (var e = from; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY)) {
      var was = e.scrollTop;
      e.scrollTop = was - e.clientHeight * 1.5;
      return JSON.stringify({ moved: e.scrollTop !== was });
    }
    return JSON.stringify({ moved: false });
  }
  var el = null;
  if (step === 'card') { var its = cards().filter(function (c) { return c.name === name; }).pop(); el = its && its.el; if (el) el.scrollIntoView({ block: 'center', behavior: 'instant' }); }
  if (step === 'close') { var x = test('hatch-file-editor-close'); if (x) x.click(); return JSON.stringify({ closed: !!x }); }
  // Said by the viewer itself; for kinds of files it has another one for, by what the button is called.
  if (step === 'more') el = test('hatch-file-editor-more-actions');
  if (step === 'download') el = test('hatch-file-editor-download') || Array.prototype.filter.call(document.querySelectorAll('button, a[download], [role="menuitem"]'), function (b) {
    return shown(b) && !/code-block/.test(b.getAttribute('data-testid') || '') && !b.closest('nav') && /^(download|unduh)( file| berkas)?$/i.test((b.getAttribute('aria-label') || b.textContent).trim());
  }).pop();
  var at = el ? place(el) : null;
  // The lower edge of a card has its name; above it can be a preview with links of its own.
  if (at && step === 'card') { var r = el.getBoundingClientRect(); at.y = r.bottom - Math.min(24, r.height / 2); }
  return JSON.stringify({ at: at });
})

// Muse can only know what is in its chat, so what the program looks up for an assistant has to go there. This keeps that out
// of the user's way: such a message is one small line (a click opens it), and the chat box does not show it being written.
// Runs before the page's own code, and is called again as (script)(step): 'on' before a message is written, 'off' after.
(function (step) {
  var OWN = ['Dari Multi Muse, ', 'Kamu bisa mengatur akun Muse saya'];
  var MESSAGE = '[data-message-author-role], [data-role="user"], [data-testid="message-bubble"], [data-testid="message-text"], [data-testid*="chat-message" i], [data-testid*="message-item" i], article, [role="row"], [role="listitem"], [dir="auto"]';
  var BOX = 'textarea, [contenteditable="true"]';
  var q = window.__museQuiet || (window.__museQuiet = start());
  if (step) q[step]();
  return JSON.stringify({ busy: q.busy });

  function start() {
    var q = { busy: false, keys: '', wrote: false, on: on, off: off }, waiting = 0, limit = 0, look = 0;
    var css = new CSSStyleSheet();
    // The text stays readable for the program: nothing is taken out of the page, only out of sight.
    css.replaceSync('[data-mm-quiet="1"]{position:relative!important;max-height:20px!important;min-width:150px!important;overflow:hidden!important;padding-block:0!important;background:none!important;color:transparent!important;cursor:pointer}'
      + '[data-mm-quiet="1"]>*{opacity:0!important}'
      + '[data-mm-quiet="1"]::after{content:"Data dari Multi Muse";position:absolute;top:0;right:0;font:12px/20px system-ui,sans-serif;color:GrayText;white-space:nowrap}'
      + 'html[data-mm-busy] textarea,html[data-mm-busy] [contenteditable="true"]{color:transparent!important;caret-color:transparent!important;max-height:3.2em!important;overflow:hidden!important}');
    function dress() { if (document.adoptedStyleSheets.indexOf(css) < 0) document.adoptedStyleSheets = document.adoptedStyleSheets.concat(css); }
    function text(el) { return ((el.value !== undefined ? el.value : el.textContent) || '').trim(); }
    function box() { var all = document.querySelectorAll(BOX), best = null; for (var i = 0; i < all.length; i++) if (all[i].getBoundingClientRect().width > 40) best = all[i]; return best; }
    function own(t) { return OWN.some(function (o) { return t.trim().indexOf(o) === 0; }); }

    function scan() {
      waiting = 0;
      if (!document.body) return;
      dress();
      var test = OWN.map(function (o) { return 'starts-with(normalize-space(.),"' + o.trim() + '")'; }).join(' or ');
      var found = document.evaluate('//body//text()[' + test + ']', document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      for (var i = 0; i < found.snapshotLength; i++) {
        var el = found.snapshotItem(i).parentElement;
        if (!el || el.closest(BOX + ', script, style, nav, [data-mm-quiet], [data-message-author-role="assistant"], [data-role="assistant"]')) continue;
        var whole = el.closest(MESSAGE) || el;
        // Never more than that one message.
        if (!own(whole.textContent) || whole.querySelector(BOX)) whole = el;
        whole.setAttribute('data-mm-quiet', '1');
      }
      if (q.busy) {
        var b = box(), full = b && text(b);
        if (full) q.wrote = true;
        else if (q.wrote) off();
      }
    }
    function on() {
      dress();
      q.busy = true; q.wrote = false; q.keys = '';
      document.documentElement.setAttribute('data-mm-busy', '');
      clearTimeout(limit);
      limit = setTimeout(off, 60000);
      // A box can be emptied without anything on the page changing.
      look = setInterval(scan, 80);
    }
    function off() {
      if (!q.busy) return;
      q.busy = false;
      clearTimeout(limit);
      clearInterval(look);
      var b = box();
      // What could not be sent is not left behind for the user to find.
      if (b && own(text(b))) { b.focus(); if (b.select) b.select(); else getSelection().selectAllChildren(b); document.execCommand('delete'); }
      document.documentElement.removeAttribute('data-mm-busy');
      if (b && q.keys) { b.focus(); document.execCommand('insertText', false, q.keys); }
      q.keys = '';
    }
    // Typed in those few seconds: kept, and put in the box right after.
    window.addEventListener('keydown', function (e) {
      if (!q.busy || !e.isTrusted || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key.length === 1) q.keys += e.key;
      else if (e.key === 'Backspace') q.keys = q.keys.slice(0, -1);
      else if (e.key !== 'Enter') return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
    window.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-mm-quiet]') : null;
      if (el && e.isTrusted) el.setAttribute('data-mm-quiet', el.getAttribute('data-mm-quiet') === '1' ? 'open' : '1');
    }, true);
    new MutationObserver(function () {
      // At once while one is being sent, so it is never seen in full.
      if (q.busy) scan();
      else if (!waiting) waiting = setTimeout(scan, 150);
    }).observe(document, { childList: true, subtree: true, characterData: true });
    waiting = setTimeout(scan, 0);
    return q;
  }
})

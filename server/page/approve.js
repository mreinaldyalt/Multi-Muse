// Finds permission cards (an approve button next to a deny button) and, when asked, approves one.
(function (step, args) {
  var APPROVE = ['allow', 'allow once', 'allow this time', 'approve', 'approve once', 'allow access', 'allow this site', 'allow command', 'allow tool',
    'authorize', 'grant access', 'use browser', 'use tool', 'run command', 'run tool', 'run once', 'izinkan', 'izinkan situs ini', 'izinkan akses', 'izinkan sekali', 'setujui', 'setuju'];
  var DENY = ['deny', 'dont allow', 'do not allow', 'reject', 'decline', 'block', 'not now', 'dont use', 'do not use', 'tolak', 'jangan izinkan', 'tidak izinkan'];
  // Muse adds what it covers, for example "Selalu izinkan situs ini", so only the start is fixed.
  var ALWAYS = /^(always allow|allow always|selalu izinkan|izinkan selalu)\b|^(always|selalu)$/;
  // The small arrow beside "Allow once" carries no text, or only a name like these.
  var MORE = /^$|more|option|menu|chevron|expand|lain|opsi/;
  var BUTTONS = 'button, [role="button"], input[type="button"], input[type="submit"]';
  var FIELDS = 'textarea:not([readonly]), select, input:not([type="button"]):not([type="submit"]):not([type="hidden"]):not([readonly]), [contenteditable]:not([contenteditable="false"])';

  // Only ever acts on the site the server expects (muse.ai; the tests use a local stand-in).
  if (location.origin !== args.origin) {
    return JSON.stringify({ cards: [], ok: false });
  }

  function clean(text) { return (text || '').replace(/\s+/g, ' ').trim(); }
  function label(el) {
    return clean(el.innerText || el.value || el.getAttribute('aria-label')).replace(/['’]/g, '').toLowerCase();
  }
  function usable(el) {
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    var rect = el.getBoundingClientRect();
    var style = getComputedStyle(el);
    return rect.width > 4 && rect.height > 4 && style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
  }
  function details(card) {
    var parts = [card.textContent];
    Array.prototype.forEach.call(card.querySelectorAll('input, textarea'), function (box) { parts.push(box.value); });
    var nodes = card.querySelectorAll('[title], [aria-label], [href], [alt], [data-command]');
    for (var i = 0; i < nodes.length; i++) {
      ['title', 'aria-label', 'href', 'alt', 'data-command'].forEach(function (name) {
        var value = nodes[i].getAttribute(name);
        if (value) parts.push(value);
      });
    }
    return clean(parts.join(' '));
  }

  var passed = [];
  function pass(why, el) {
    var around = el.parentElement && el.parentElement.parentElement || el;
    passed.push({ why: why, text: clean(around.innerText).slice(0, 300) });
  }

  function find() {
    var buttons = Array.prototype.filter.call(document.querySelectorAll(BUTTONS), usable);
    var approvers = buttons.filter(function (b) { return APPROVE.indexOf(label(b)) >= 0; });
    var deniers = buttons.filter(function (b) { return DENY.indexOf(label(b)) >= 0; });
    function approversIn(node) { return approvers.filter(function (a) { return node.contains(a); }).length; }
    function page(node) { return node === document.body || node.matches('main, [role="main"], html'); }
    var cards = [];
    approvers.forEach(function (button) {
      var card = button.parentElement;
      var depth = 0;
      while (card && depth < 10 && !page(card) && !deniers.some(function (d) { return card.contains(d); })) {
        card = card.parentElement;
        depth++;
      }
      if (!card || depth >= 10 || page(card)) return pass('no-deny', button);
      if (approversIn(card) !== 1) return pass('two-buttons', button);
      // Widen until the question itself is inside: a title left out could hide what is being asked.
      // More text can only make the decision stricter.
      while (depth < 14) {
        var now = clean(card.innerText);
        if (now.length >= 40 && now.indexOf('?') >= 0) break;
        var parent = card.parentElement;
        if (!parent || page(parent) || approversIn(parent) !== 1 || clean(parent.innerText).length > 1500) break;
        card = parent;
        depth++;
      }
      if (card.querySelector(FIELDS)) return pass('has-input', button);
      var text = clean(card.innerText);
      var everything = details(card);
      if (text.length < 12 || text.length > 1500 || everything.length > 6000) return pass('size', button);
      if (!button.getAttribute('data-muse-card')) {
        window.__museCard = (window.__museCard || 0) + 1;
        button.setAttribute('data-muse-card', String(Date.now()) + '-' + window.__museCard);
      }
      cards.push({ id: button.getAttribute('data-muse-card'), text: text, detail: everything, button: button });
    });
    return cards.filter(function (c) { return !c.button.hasAttribute('data-muse-done'); });
  }

  function alwaysIn(card) {
    return Array.prototype.filter.call(card.querySelectorAll(BUTTONS), function (b) {
      return usable(b) && ALWAYS.test(label(b));
    })[0];
  }
  // Looks only right next to the approve button, never past a wrapper that also holds "Deny".
  function arrowOf(button) {
    function arrow(el) {
      return el !== button && el.matches(BUTTONS) && usable(el) && MORE.test(label(el));
    }
    var node = button;
    for (var depth = 0; depth < 3 && node.parentElement; depth++) {
      var next = node.nextElementSibling;
      if (next) {
        var found = arrow(next) ? next : Array.prototype.filter.call(next.querySelectorAll(BUTTONS), arrow)[0];
        if (found) return found;
      }
      node = node.parentElement;
      var denies = Array.prototype.some.call(node.querySelectorAll(BUTTONS), function (b) { return DENY.indexOf(label(b)) >= 0; });
      if (denies) break;
    }
    return null;
  }

  // Work that goes on behind the chat asks in a panel, which has to be opened first.
  function review() {
    return Array.prototype.filter.call(document.querySelectorAll('[data-pel-click="chat_background_approval_review"],[data-hatch-background-approval-surface] button'), function (b) {
      return usable(b) && /^(review|tinjau|lihat|periksa)\b/.test(label(b));
    })[0];
  }
  function writing() {
    return Array.prototype.some.call(document.querySelectorAll('textarea,[contenteditable="true"]'), function (el) { return usable(el) && clean(el.value || el.innerText); });
  }
  // The menu behind the arrow is drawn elsewhere on the page, and says which button it belongs to.
  function alwaysOf(arrow) {
    var menus = Array.prototype.filter.call(document.querySelectorAll('[role="menu"],[role="listbox"]'), function (m) {
      return m.id && m.id === arrow.getAttribute('aria-controls') || arrow.id && m.getAttribute('aria-labelledby') === arrow.id;
    });
    return menus[0] && Array.prototype.filter.call(menus[0].querySelectorAll('[role^="menuitem"],[role="option"],' + BUTTONS), function (b) { return usable(b) && ALWAYS.test(label(b)); })[0];
  }
  // Such menus open when the mouse goes down, others when it is clicked.
  function press(el) {
    var how = { bubbles: true, cancelable: true, composed: true, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    el.dispatchEvent(new PointerEvent('pointerdown', how));
    if (el.getAttribute('aria-expanded') !== 'true' && !el.hasAttribute('aria-haspopup')) el.click();
  }

  if (step === 'review') {
    var open = review();
    if (!open || writing()) return JSON.stringify({ ok: false });
    open.click();
    return JSON.stringify({ ok: true });
  }
  if (step === 'close') {
    var panel = Array.prototype.filter.call(document.querySelectorAll('[role="dialog"]'), usable).pop();
    var shut = panel && Array.prototype.filter.call(panel.querySelectorAll(BUTTONS), function (b) { return usable(b) && /^(close|tutup)\b/.test(clean(b.getAttribute('aria-label') || b.innerText).toLowerCase()); })[0];
    if (shut) shut.click();
    else if (panel) panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
    return JSON.stringify({ ok: !!panel });
  }

  var cards = find();
  if (step === 'click') {
    var match = cards.filter(function (c) { return c.id === args.id && c.text === args.text && c.detail === args.detail; })[0];
    if (!match) return JSON.stringify({ ok: false });
    var target = match.button;
    if (args.always) {
      var card = match.button.parentElement;
      while (card && clean(card.innerText) !== match.text) card = card.parentElement;
      var lasting = card && alwaysIn(card);
      if (lasting) {
        target = lasting;
      } else if (!args.expand) {
        var opened = arrowOf(match.button), item = opened && alwaysOf(opened);
        if (item) target = item;
      } else {
        var arrow = arrowOf(match.button);
        if (arrow) {
          press(arrow);
          return JSON.stringify({ ok: false, how: 'expand' });
        }
      }
    }
    match.button.setAttribute('data-muse-done', '1');
    target.click();
    return JSON.stringify({ ok: true, how: target === match.button ? 'once' : 'always' });
  }
  return JSON.stringify({ cards: cards.map(function (c) { return { id: c.id, text: c.text, detail: c.detail }; }), passed: passed, review: !cards.length && !!review() && !writing() });
})

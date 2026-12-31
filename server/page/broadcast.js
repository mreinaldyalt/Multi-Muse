// Finds the chat composer, types into it, sends, and looks for proof that it was sent.
// Called as (script)(step, args); always returns a JSON string and leaves nothing on the page.
(function (step, args) {
  var COMPOSERS = [
    'textarea[data-testid*="composer" i]', 'textarea[placeholder*="pesan" i]',
    'textarea[placeholder*="message" i]', 'textarea[placeholder*="tulis" i]',
    'textarea[placeholder*="tanya" i]', 'textarea[placeholder*="ask" i]',
    'textarea[aria-label*="pesan" i]', 'textarea[aria-label*="message" i]',
    '[contenteditable="true"][data-testid*="composer" i]', '[contenteditable="true"][role="textbox"]',
    '[contenteditable="true"][aria-label*="pesan" i]', '[contenteditable="true"][aria-label*="message" i]'
  ];
  var BUTTONS = 'button,[role="button"],input[type="submit"]';

  function shown(el, minW, minH) {
    if (!el) return false;
    var r = el.getBoundingClientRect();
    if (r.width < minW || r.height < minH) return false;
    var s = window.getComputedStyle(el);
    return s.display !== 'none' && s.visibility !== 'hidden';
  }
  // What is said in the chat, a file in it and the editor such a file opens in: nothing there is ever typed into or pressed,
  // however much a button there may talk of sending.
  var TALK = '[class*="group/msg"], [data-message-author-role], [data-testid^="hatch-chat-file-card-"], [data-testid^="hatch-file-editor"]';
  function visible(el) { return shown(el, 40, 10) && !el.closest(TALK); }

  // Without a labelled match, the visible editor lowest on screen is the chat box.
  function lowest(selector) {
    var list = document.querySelectorAll(selector), best = null, top = -1;
    for (var i = 0; i < list.length; i++) {
      if (!visible(list[i])) continue;
      var y = list[i].getBoundingClientRect().top;
      if (y > top) { top = y; best = list[i]; }
    }
    return best;
  }
  function composer() {
    for (var i = 0; i < COMPOSERS.length; i++) {
      var list = document.querySelectorAll(COMPOSERS[i]);
      for (var j = 0; j < list.length; j++) if (visible(list[j])) return list[j];
    }
    return lowest('textarea') || lowest('[contenteditable="true"]');
  }
  function isLogin() {
    var path = (location.pathname || '').toLowerCase();
    if (/login|signin|sign-in|\/auth/.test(path)) return true;
    if (document.querySelector('input[type="password"]')) return true;
    var nodes = document.querySelectorAll('a,button');
    for (var i = 0; i < nodes.length; i++) {
      var t = (nodes[i].textContent || '').trim().toLowerCase();
      if (t === 'masuk' || t === 'login' || t === 'log in' || t === 'sign in') return true;
    }
    return false;
  }
  function textOf(el) {
    if (!el) return '';
    return (el.value !== undefined && el.value !== null) ? el.value : (el.textContent || '');
  }
  function norm(x) { return (x || '').replace(/\s+/g, ' ').trim(); }
  function enabled(b) { return !b.disabled && b.getAttribute('aria-disabled') !== 'true'; }
  function buttonsIn(scope) { return Array.prototype.filter.call(scope.querySelectorAll(BUTTONS), function (b) { return !b.closest(TALK); }); }
  function label(b) {
    return ['aria-label', 'title', 'data-testid', 'name'].map(function (a) { return b.getAttribute(a) || ''; })
      .join(' ').concat(' ', (b.textContent || '').trim().slice(0, 40)).toLowerCase();
  }
  function scopesAround(comp, depth) {
    var scopes = [];
    var form = comp.closest('form');
    if (form) scopes.push(form);
    var node = comp.parentElement;
    for (var i = 0; i < depth && node; i++) { scopes.push(node); node = node.parentElement; }
    return scopes;
  }

  // Muse shows a box before its own code is there; what is typed into that one is lost, and so is what is typed while the
  // conversation is still being put in place. Should its marks ever change, some waiting has to do.
  function settled(comp) {
    if (!comp.hasAttribute('data-hatch-composer-prehydration-input')) return true;
    var now = Date.now(), was = window.__museSettled || (window.__museSettled = { first: now, since: now });
    var alive = Object.keys(comp).some(function (k) { return k.indexOf('__react') === 0; });
    var count = document.querySelectorAll('[class*="group/msg"]').length;
    if (was.comp !== comp || was.count !== count || was.alive !== alive) { was.comp = comp; was.count = count; was.alive = alive; was.since = now; }
    return now - was.since >= (alive ? 1500 : 12000);
  }

  function sendState(comp) {
    var scopes = comp ? scopesAround(comp, 6) : [document];
    var disabled = false;
    for (var s = 0; s < scopes.length; s++) {
      var buttons = buttonsIn(scopes[s]);
      for (var i = 0; i < buttons.length; i++) {
        var b = buttons[i], l = label(b);
        if (!(/send|kirim/.test(l) || b.getAttribute('type') === 'submit') || !shown(b, 1, 1)) continue;
        if (enabled(b)) return 'enabled';
        disabled = true;
      }
    }
    return disabled ? 'disabled' : 'missing';
  }

  var out = { step: step, url: location.href };
  try {
    if (step === 'detect') {
      var c = composer();
      out.state = 'unknown';
      if (c && !c.disabled && !c.readOnly && c.getAttribute('aria-disabled') !== 'true') out.state = settled(c) ? 'composer' : 'loading';
      else if (isLogin()) out.state = 'login';

    } else if (step === 'insert') {
      var el = composer();
      out.ok = false;
      if (!el) { out.reason = 'nocomposer'; return JSON.stringify(out); }
      el.focus();
      var text = args.text;
      var fire = function (node) {
        try {
          node.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
        } catch (e) { node.dispatchEvent(new Event('input', { bubbles: true })); }
      };
      if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
        var proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        var desc = Object.getOwnPropertyDescriptor(proto, 'value');
        if (desc && desc.set) desc.set.call(el, text); else el.value = text;
        fire(el);
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        var done = false;
        try {
          var selection = window.getSelection(), range = document.createRange();
          range.selectNodeContents(el);
          selection.removeAllRanges();
          selection.addRange(range);
          done = document.execCommand('insertText', false, text);
        } catch (e) { /* fall back below */ }
        if (!done) { el.textContent = text; fire(el); }
      }
      out.ok = norm(textOf(el)).indexOf(norm(text)) >= 0;
      if (!out.ok) out.reason = 'notapplied';

    } else if (step === 'check') {
      var box = composer();
      out.step = 'insertcheck';
      out.ok = !!box && norm(textOf(box)).indexOf(norm(args.text)) >= 0;
      if (!out.ok) out.reason = box ? 'notapplied' : 'nocomposer';

    } else if (step === 'filestart') {
      drop();
      window.__museUpload = { parts: [] };
      out.ok = true;

    } else if (step === 'filechunk') {
      out.ok = !!window.__museUpload;
      if (out.ok) window.__museUpload.parts.push(args.data);

    } else if (step === 'attach') {
      attach(composer());

    } else if (step === 'send') {
      send(composer());

    } else if (step === 'verify') {
      verify(composer());
    }
  } catch (e) {
    out.reason = 'error';
    out.err = '' + e;
  }
  return JSON.stringify(out);

  function pressEnter(comp) {
    comp.focus();
    var opts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    ['keydown', 'keypress', 'keyup'].forEach(function (type) { comp.dispatchEvent(new KeyboardEvent(type, opts)); });
  }
  function done(via) { out.ok = true; out.clicked = via !== 'already'; out.via = via; }

  // --- attachments ------------------------------------------------------------

  // The part of the page around the chat box, where an attachment shows up.
  function area(comp) {
    var node = comp;
    for (var i = 0; node && i < 5 && node.parentElement && node.parentElement !== document.body; i++) node = node.parentElement;
    return node || document.body;
  }

  // What would change if the file were on the message. The chat box's own text does not count.
  function evidence(name, comp) {
    var low = name.toLowerCase();
    var keys = low.length > 20 ? [low.substring(0, 16)] : [low];
    var parts = [], node;
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while ((node = walker.nextNode())) {
      var parent = node.parentNode;
      if (/^(SCRIPT|STYLE|TEXTAREA)$/.test(parent.nodeName)) continue;
      if (comp && (parent === comp || comp.contains(node))) continue;
      parts.push(node.nodeValue);
    }
    var named = document.querySelectorAll('[title],[aria-label],[alt]');
    for (var i = 0; i < named.length; i++) {
      parts.push((named[i].getAttribute('title') || '') + ' ' + (named[i].getAttribute('aria-label') || '') + ' ' +
        (named[i].getAttribute('alt') || ''));
    }
    var text = parts.join(' ').toLowerCase(), names = 0;
    keys.forEach(function (key) { names += text.split(key).length - 1; });
    var near = area(comp);
    var removers = 0, buttons = near.querySelectorAll(BUTTONS);
    for (var j = 0; j < buttons.length; j++) if (/remove|hapus|delete/.test(label(buttons[j]))) removers++;
    return { names: names, media: near.querySelectorAll('img[src^="blob:"],img[src^="data:"],video').length, removers: removers };
  }
  function shows(now, before) {
    return now.names > before.names || now.media > before.media || now.removers > before.removers;
  }
  function uploading(comp) {
    var list = area(comp).querySelectorAll('progress,[role="progressbar"],[aria-busy="true"]');
    for (var i = 0; i < list.length; i++) if (shown(list[i], 2, 2)) return true;
    return false;
  }

  function accepts(input, file) {
    var list = (input.getAttribute('accept') || '').toLowerCase().split(',')
      .map(function (x) { return x.trim(); }).filter(Boolean);
    if (!list.length) return true;
    var name = file.name.toLowerCase(), type = (file.type || '').toLowerCase();
    return list.some(function (rule) {
      if (rule.charAt(0) === '.') return name.slice(-rule.length) === rule;
      if (rule.slice(-2) === '/*') return type.indexOf(rule.slice(0, -1)) === 0;
      return type === rule;
    });
  }

  // The upload field that takes this file and sits closest to the chat box.
  function field(comp, file) {
    var scopes = comp ? scopesAround(comp, 6) : [];
    scopes.push(document);
    for (var s = 0; s < scopes.length; s++) {
      var list = scopes[s].querySelectorAll('input[type=file]');
      for (var i = 0; i < list.length; i++) if (!list[i].disabled && accepts(list[i], file)) return list[i];
    }
    return null;
  }

  function carrier(file) {
    var transfer = new DataTransfer();
    transfer.items.add(file);
    return transfer;
  }

  function give(input, file) {
    input.files = carrier(file).files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // While the page's own menu is tried, an upload field it opens is kept instead of showing a picker.
  function hook(u) {
    if (u.click) return;
    var proto = window.HTMLInputElement.prototype;
    u.click = proto.click;
    u.picker = proto.showPicker;
    var catching = function (original) {
      return function () {
        if (this.type === 'file') { u.captured = this; return; }
        return original.apply(this, arguments);
      };
    };
    proto.click = catching(u.click);
    if (u.picker) proto.showPicker = catching(u.picker);
  }

  function drop() {
    var u = window.__museUpload;
    if (u && u.click) {
      window.HTMLInputElement.prototype.click = u.click;
      if (u.picker) window.HTMLInputElement.prototype.showPicker = u.picker;
    }
    delete window.__museUpload;
  }

  function attachButton(comp) {
    if (!comp) return null;
    var scopes = scopesAround(comp, 5), box = comp.getBoundingClientRect();
    // Whole words only: "profile" is not "file" and "address" is not "add".
    var named = /\b(attach\w*|upload\w*|unggah\w*|lampir\w*|files?|berkas|tambah(kan)?|add|plus)\b|^\+$/;
    var other = /send|kirim|submit|voice|suara|mic|chat|obrolan|percakapan|room|ruang/;
    var icon = null;
    for (var s = 0; s < scopes.length; s++) {
      var buttons = buttonsIn(scopes[s]);
      for (var i = 0; i < buttons.length; i++) {
        var b = buttons[i], l = label(b).trim();
        if (!visible(b) && !shown(b, 16, 16)) continue;
        if (other.test(l) || !enabled(b) || b.getAttribute('type') === 'submit') continue;
        if (named.test(l)) return b;
        var r = b.getBoundingClientRect();
        // An unlabelled icon at the left of the chat box is usually the plus.
        if (!icon && !l && r.width <= 72 && r.right <= box.left + 60 && r.bottom >= box.top - 12 && r.top <= box.bottom + 60) icon = b;
      }
    }
    return icon;
  }

  function menuEntry(except) {
    var wanted = /\b(upload\w*|unggah\w*|lampir\w*|attach\w*|berkas|files?|dokumen|documents?|foto|photos?|gambar|images?|perangkat|device|komputer)\b/;
    var list = document.querySelectorAll('[role="menuitem"],[role="option"],li,button,[role="button"]');
    for (var i = 0; i < list.length; i++) {
      var l = label(list[i]);
      if (list[i] !== except && !list[i].closest(TALK) && wanted.test(l) && !/camera|kamera|drive|remove|hapus/.test(l) && shown(list[i], 24, 16)) return list[i];
    }
    return null;
  }

  /**
   * One step of putting the file on the message, called again and again until ok or impossible:
   * the page's upload field, then pasting, then dropping, then its plus menu.
   */
  function attach(comp) {
    out.ok = false;
    var u = window.__museUpload;
    if (!u) { out.reason = 'nofile'; return; }
    var now = Date.now();
    if (!u.file) {
      var chunks = u.parts.map(function (part) {
        var raw = atob(part), bytes = new Uint8Array(raw.length);
        for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        return bytes;
      });
      u.parts = [];
      u.file = new File(chunks, args.name, { type: args.type || 'application/octet-stream' });
      u.before = evidence(u.file.name, comp);
      u.stage = 'field';
    }
    out.before = u.before;
    if (u.stage !== 'field') {
      var seen = evidence(u.file.name, comp);
      // A page may take a paste or drop without saying so: then only its name appearing counts.
      if (!u.via && seen.names > u.before.names) u.via = u.tried;
      u.seen = !!u.via && shows(seen, u.before);
    }
    out.via = u.via || null;
    if (u.seen) {
      if (uploading(comp)) { out.reason = 'uploading'; return; }
      out.ok = true;
      drop();
      return;
    }
    var short = args.patience || 8000, long = args.longPatience || 45000;
    var waited = now - (u.since || now);
    var next = function (stage) { u.stage = stage; u.since = now; };
    var input = field(comp, u.file);

    if (u.stage === 'field') {
      if (input) { give(input, u.file); u.via = 'input'; next('given'); }
      else next('paste');
    } else if (u.stage === 'given') {
      // The page's own field was used; waiting is all that is left, so the file is never added twice.
      if (waited > long && !uploading(comp)) return impossible();
    } else if (u.stage === 'paste') {
      var paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: carrier(u.file) });
      if (comp) comp.focus();
      var taken = !!comp && !comp.dispatchEvent(paste);
      u.tried = 'paste';
      if (taken) u.via = 'paste';
      next(taken ? 'pasted' : 'drop');
    } else if (u.stage === 'pasted') {
      if (waited > short && !uploading(comp)) next('drop');
    } else if (u.stage === 'drop') {
      var data = carrier(u.file), target = comp || document.body, used = false;
      ['dragenter', 'dragover', 'drop'].forEach(function (type) {
        var event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data });
        if (!target.dispatchEvent(event) && type === 'drop') used = true;
      });
      u.tried = 'drop';
      if (used) u.via = 'drop';
      next(used ? 'dropped' : 'menu');
    } else if (u.stage === 'dropped') {
      if (waited > short && !uploading(comp)) next('menu');
    } else if (u.stage === 'menu') {
      var button = attachButton(comp);
      if (!button) return impossible();
      hook(u);
      u.button = button;
      button.click();
      next('opened');
    } else if (u.stage === 'opened' || u.stage === 'chosen') {
      var found = u.captured || input;
      if (found) { give(found, u.file); u.via = 'menu'; next('given'); return; }
      if (u.stage === 'opened' && waited > Math.min(500, short / 2)) {
        var entry = menuEntry(u.button);
        if (entry) { entry.click(); next('chosen'); return; }
      }
      if (waited > short) return impossible();
    }
    out.via = u.via || null;

    function impossible() {
      out.reason = 'impossible';
      out.via = u.via || null;
      drop();
    }
  }

  function send(comp) {
    out.ok = false; out.via = null; out.clicked = false;
    var stillHasText = !!comp && norm(textOf(comp)).indexOf(norm(args.needle)) >= 0;
    if (args.clickedBefore && !stillHasText) { done('already'); return; }
    if (args.alternate && !stillHasText) { out.reason = 'textgone'; return; }
    // Never press send while the file is missing or still going up.
    if (args.files && args.files.length && args.allowClick) {
      for (var f = 0; f < args.files.length; f++) {
        if (!shows(evidence(args.files[f].name, comp), args.files[f].before)) { out.reason = 'nofile'; return; }
      }
      if (uploading(comp)) { out.reason = 'uploading'; return; }
    }

    if (args.alternate && args.allowClick) {
      var form = comp ? comp.closest('form') : null;
      if (form && form.requestSubmit) {
        try { form.requestSubmit(); done('form'); return; } catch (e) { /* press Enter instead */ }
      }
      pressEnter(comp); done('enter'); return;
    }

    var scopes = comp ? scopesAround(comp, 5) : [];
    scopes.push(document);
    var near = comp ? comp.getBoundingClientRect() : null;
    var best = null, bestScore = -1, disabledSeen = false;
    var excluded = /remove|hapus|delete|close|tutup|attach|upload|unggah|lampiran|microphone|voice|suara|dictat|model|tools|alat|search|cari|plus|tambah|emoji|sticker|stop|berhenti|cancel|batal/;
    for (var s = 0; s < scopes.length; s++) {
      var buttons = buttonsIn(scopes[s]);
      for (var i = 0; i < buttons.length; i++) {
        var b = buttons[i], l = label(b);
        if (excluded.test(l)) continue;
        var submit = b.getAttribute('type') === 'submit';
        var score = -1;
        if (/send|kirim|submit/.test(l) || submit) {
          score = 100 - s * 8 + (submit ? 10 : 0);
        } else if (comp && s < scopes.length - 1) {
          // An unlabelled icon button sitting at the right edge of the composer.
          var r = b.getBoundingClientRect();
          var besideRight = r.left >= near.right - 90 && r.left <= near.right + 70;
          var level = r.bottom >= near.top - 12 && r.top <= near.bottom + 24;
          var iconSized = r.width >= 24 && r.width <= 72 && r.height >= 24 && r.height <= 72;
          if (besideRight && level && iconSized) score = 60 - s * 5;
        }
        if (score < 0) continue;
        if (visible(b) && enabled(b)) {
          if (score > bestScore) { bestScore = score; best = b; }
        } else if (comp && s < scopes.length - 1 && visible(b)) {
          disabledSeen = true;
        }
      }
    }
    if (best && args.allowClick) { best.click(); done('button'); return; }
    if (best) { out.reason = 'stillready'; return; }
    if (disabledSeen) { out.reason = 'notready'; return; }
    if (comp && args.allowClick) { pressEnter(comp); done('enter'); }
    else out.reason = comp ? 'stillready' : 'nocomposer';
  }

  function verify(comp) {
    var lower = function (x) { return norm(x).toLowerCase(); };
    var needle = lower(args.needle);
    var current = lower(comp ? textOf(comp) : '');
    out.composerPresent = !!comp;
    out.length = current.length;
    out.composerClear = !!comp && current === '';
    out.composerHasText = !!comp && needle !== '' && current.indexOf(needle) >= 0;
    out.composerTextGone = !!comp && (needle === '' || current.indexOf(needle) < 0);
    out.sendState = sendState(comp);
    out.isLogin = isLogin();
    out.found = false;
    if (!needle || !document.body) return;
    var parts = [], node;
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while ((node = walker.nextNode())) {
      if (comp && (node.parentNode === comp || comp.contains(node))) continue;
      if (node.nodeValue) parts.push(node.nodeValue);
    }
    var page = lower(parts.join(' '));
    out.found = [needle, needle.substring(0, 80), needle.substring(0, 48)]
      .some(function (p) { return p && page.indexOf(p) >= 0; });
  }
})

// One step of walking the site to its Usage page: menu -> Settings -> General -> Usage.
// Called every tick as (script)(tick). Returns the page text once Usage is on screen.
(function (tick) {
  var W = window.innerWidth || 0, H = window.innerHeight || 0;
  var text = '';
  try { text = document.body ? (document.body.innerText || '') : ''; } catch (e) { /* empty */ }
  var lower = text.toLowerCase();
  var facts = {
    len: text.length, tick: tick,
    fS: +(text.indexOf('Settings') >= 0), fG: +(text.indexOf('General') >= 0), fU: +(text.indexOf('Usage') >= 0),
    fP: +(text.indexOf('plan') >= 0), fPct: +(text.indexOf('% used') >= 0)
  };
  function reply(result) {
    for (var key in facts) result[key] = facts[key];
    return JSON.stringify(result);
  }
  function acted(what, extra) {
    var result = extra || {};
    result.state = 'acted';
    result.what = what;
    result.url = location.href;
    return reply(result);
  }
  function visible(el) {
    if (!el) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return false;
    var s = window.getComputedStyle(el);
    return s.display !== 'none' && s.visibility !== 'hidden';
  }
  function clean(s, n) { return (s || '').replace(/\s+/g, ' ').trim().substring(0, n); }
  function describe(el, rect) {
    return 'label=<' + clean(el.getAttribute('aria-label') || el.getAttribute('title') || '', 40) + '> text=<' +
      clean(el.innerText || el.textContent || '', 30) + '> rect=<' + Math.round(rect.left) + ',' +
      Math.round(rect.top) + ',' + Math.round(rect.width) + ',' + Math.round(rect.height) + '>';
  }
  function each(selector, fn) {
    var list = document.querySelectorAll(selector);
    for (var i = 0; i < list.length; i++) if (visible(list[i])) fn(list[i], list[i].getBoundingClientRect());
  }

  // The first tick records what was clickable, for the diagnostics screen.
  if (tick === 1) {
    var survey = [];
    each('button,a,[role="button"]', function (el, r) { if (survey.length < 80) survey.push(describe(el, r)); });
    facts.survey = survey;
  }

  var onUsage = lower.indexOf('usage') >= 0 && (lower.indexOf(' plan') >= 0 ||
    lower.indexOf('weekly limit resets on') >= 0 || lower.indexOf('additional tokens') >= 0 ||
    lower.indexOf('% used') >= 0);
  if (onUsage) return reply({ state: 'found', url: location.href, text: text.substring(0, 24000) });

  function click(el) {
    var target = el;
    for (var up = 0; up < 5 && target; up++) {
      var role = target.getAttribute('role');
      if (target.tagName === 'BUTTON' || target.tagName === 'A' || role === 'button' || role === 'menuitem') break;
      target = target.parentElement;
    }
    try { (target || el).click(); } catch (e) { try { el.click(); } catch (e2) { /* ignore */ } }
  }
  // The smallest element whose whole text is the word, so containers are not clicked.
  function clickRow(word) {
    var best = null, area = 1e18;
    each('a,button,[role="button"],[role="menuitem"],[role="tab"],[role="link"],li,div,span', function (el, r) {
      if ((el.textContent || '').trim().toLowerCase() !== word) return;
      if (r.width * r.height < area) { area = r.width * r.height; best = el; }
    });
    if (best) click(best);
    return !!best;
  }
  function findDialog() {
    var dialogs = document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog[open]');
    for (var i = 0; i < dialogs.length; i++) if (visible(dialogs[i])) return dialogs[i];
    var best = null;
    each('div,section,aside', function (el, r) {
      if (window.getComputedStyle(el).position !== 'fixed') return;
      if (r.width >= W * 0.5 && r.height >= H * 0.25 && r.width * r.height < W * H * 0.98 &&
        (el.textContent || '').trim().length > 0) best = el;
    });
    return best;
  }
  function headingOf(dialog) {
    var headings = dialog.querySelectorAll('h1,h2,h3,[role="heading"]');
    for (var i = 0; i < headings.length; i++) {
      var h = clean(headings[i].textContent || '', 30);
      if (h) return h;
    }
    return clean((dialog.innerText || '').split('\n')[0] || '', 30);
  }
  // Close button first, then Escape, then a click on the backdrop.
  function dismiss(dialog, heading) {
    var controls = dialog.querySelectorAll('button,a,[role="button"]');
    for (var i = 0; i < controls.length; i++) {
      var c = controls[i];
      if (!visible(c)) continue;
      var label = (c.getAttribute('aria-label') || '') + ' ' + (c.getAttribute('title') || '');
      var caption = (c.textContent || '').trim();
      if (/close|tutup/i.test(label) || caption === '×' || caption === '✕' || caption === '✖') {
        window.__museEsc = null;
        click(c);
        return 'closebtn';
      }
    }
    if (window.__museEsc !== heading) {
      window.__museEsc = heading;
      var ev = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true });
      document.dispatchEvent(ev);
      window.dispatchEvent(ev);
      return 'escape';
    }
    var r = dialog.getBoundingClientRect(), x = W * 0.5, y = H * 0.04;
    if (r.left <= 4) { x = W * 0.95; y = H * 0.5; }
    else if (r.bottom >= H - 4) { x = W * 0.5; y = H * 0.04; }
    else if (r.right >= W - 4) { x = W * 0.05; y = H * 0.5; }
    var point = document.elementFromPoint(Math.round(x), Math.round(y));
    if (point) point.click();
    window.__museEsc = null;
    return 'scrim';
  }

  var onSettingsPath = text.indexOf('Settings') >= 0 || text.indexOf('General') >= 0 || text.indexOf('Usage') >= 0;
  if (!onSettingsPath) {
    var dialog = findDialog();
    if (dialog) {
      var heading = headingOf(dialog);
      return acted('closedialog', { dlg: heading, dm: dismiss(dialog, heading) });
    }
  }
  if (clickRow('general')) return acted('general');
  if (clickRow('settings')) return acted('settings');

  // Opening the menu: rightmost item of a bottom bar, a labelled menu button, the header, the bottom-left corner.
  var candidates = [];
  each('button,a,[role="button"],[role="tab"],div,span', function (el, r) {
    if (r.bottom >= H * 0.9 && r.width <= W * 0.22 && r.height <= H * 0.1) candidates.push({ el: el, r: r });
  });
  if (candidates.length) {
    var floor = Math.max.apply(null, candidates.map(function (c) { return c.r.bottom; }));
    var pick = null;
    candidates.forEach(function (c) {
      if (c.r.bottom < floor - 16) return;
      if (!pick || c.r.left > pick.r.left || (c.r.left === pick.r.left && c.r.width > pick.r.width)) pick = c;
    });
    if (pick) {
      var description = describe(pick.el, pick.r);
      click(pick.el);
      return acted('menubottomnav', { mel: description });
    }
  }
  var labelled = null;
  each('button,a,[role="button"]', function (el) {
    var l = (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('title') || '');
    if (!labelled && /menu|tabs|navigasi|navigation/i.test(l)) labelled = el;
  });
  if (labelled) { click(labelled); return acted('menulabel'); }

  var header = null, left = 1e18;
  each('button,[role="button"]', function (el, r) {
    if (r.top < H * 0.15 && r.left < left) { left = r.left; header = el; }
  });
  if (header) { click(header); return acted('menuheader'); }

  var zone = [];
  each('button,[role="button"]', function (el, r) {
    if (r.bottom > H * 0.7 && r.left < W * 0.35) zone.push({ el: el, left: r.left });
  });
  zone.sort(function (a, b) { return a.left - b.left; });
  if (zone.length) {
    var index = tick % zone.length;
    click(zone[index].el);
    return acted('menuzone' + index);
  }
  return reply({ state: 'idle', url: location.href });
})

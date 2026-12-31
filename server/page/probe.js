// One cheap look at the page: signed in or not, a draft in the box, a reply being written.
(function () {
  function shown(el, w, h) {
    var r = el.getBoundingClientRect();
    if (r.width < w || r.height < h) return false;
    var s = getComputedStyle(el);
    return s.display !== 'none' && s.visibility !== 'hidden';
  }
  var out = { state: 'unknown', draft: false, busy: false, tasks: 0, url: location.href, ready: document.readyState };
  var path = location.pathname.toLowerCase();
  var boxes = document.querySelectorAll('textarea, [contenteditable="true"]');
  var box = null;
  for (var i = 0; i < boxes.length; i++) if (shown(boxes[i], 40, 10)) box = boxes[i];
  if (/^\/blocked\b/.test(path)) { out.state = 'blocked'; return JSON.stringify(out); }
  var asks = /\/(login|signin|sign-in|signup|auth)\b/.test(path) || !!document.querySelector('input[type="password"]');
  var buttons = document.querySelectorAll('button, a, [role="button"]');
  for (var j = 0; j < buttons.length; j++) {
    var text = (buttons[j].textContent || '').trim().toLowerCase();
    if (/^(masuk|login|log in|sign in|continue with (facebook|google|meta|email|instagram).*|lanjutkan dengan .*)$/.test(text) && shown(buttons[j], 20, 10)) asks = true;
    // What runs in the background has a stop of its own in the list at the side, which stays long after the answer is there.
    if (/status_activity/.test(buttons[j].getAttribute('data-pel-click') || '') || /^(stop|hentikan) (task|tugas)$/i.test(buttons[j].getAttribute('aria-label') || '')) { if (shown(buttons[j], 5, 5)) out.tasks++; continue; }
    var label = ((buttons[j].getAttribute('aria-label') || '') + ' ' + (buttons[j].getAttribute('data-testid') || '')).toLowerCase();
    if (/\b(stop|berhenti|hentikan)\b/.test(label) && shown(buttons[j], 10, 10)) out.busy = true;
  }
  // The front page signs in with one box for a number or an email.
  if (!box && /log in or create an account|masuk atau buat akun/i.test(document.body ? document.body.innerText.slice(0, 3000) : '')) asks = true;
  // Only without a chat box: in a conversation the same words are just talk.
  if (!box && /your account (has been|is|was) (temporarily |permanently )?(suspended|disabled|deactivated|restricted|locked|banned)|we.{0,6} (suspended|disabled|locked|restricted) your account|akun anda (telah |sedang )?(ditangguhkan|dinonaktifkan|dibatasi|dikunci)/i.test(document.body ? document.body.innerText.slice(0, 2000) : '')) {
    out.state = 'blocked';
    return JSON.stringify(out);
  }
  if (asks) out.state = 'login';
  else if (box) {
    out.state = 'composer';
    // Muse says so under a message its server never answered for; such a message is gone once the page is loaded again.
    var alerts = document.querySelectorAll('main [role="alert"], [class*="group/msg"] [role="alert"]');
    var last = alerts[alerts.length - 1];
    if (last && /delivery not confirmed|not delivered|(belum|tidak) (terkonfirmasi|terkirim)/i.test(last.textContent) && shown(last, 5, 5)) {
      var whole = last.closest('[class*="group/msg"], [data-message-author-role], [data-role]') || last.parentElement;
      var all = document.querySelectorAll('[class*="group/msg"], [data-message-author-role], [data-role]');
      if (!all.length || whole.contains(all[all.length - 1]) || all[all.length - 1].contains(whole)) out.lost = whole.querySelector('img, video, [data-testid*="attach" i]') ? 'files' : 'text';
    }
    out.draft = ((box.value !== undefined ? box.value : box.textContent) || '').trim() !== '';
  }
  return JSON.stringify(out);
})

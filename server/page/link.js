// The card and the dialogs with which Muse asks for the key of a connector. Called as (script)(name): says what is there and
// where to press. The key itself is typed by the program, only into that dialog's own box.
(function (name) {
  function at(el) { if (!el) return null; el.scrollIntoView({ block: 'center' }); var r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
  function called(root, words) {
    var all = Array.prototype.filter.call(root.querySelectorAll('button, a, [role="button"], span'), function (e) { return words.test((e.innerText || '').trim()) && e.getBoundingClientRect().width > 5; });
    return all.filter(function (e) { return !all.some(function (o) { return o !== e && e.contains(o); }); });
  }
  function card(e) { for (var el = e, i = 0; el && i < 8; i++, el = el.parentElement) if ((el.innerText || '').indexOf(name) >= 0) return (el.innerText || '').length < 200; return false; }
  var dialog = Array.prototype.filter.call(document.querySelectorAll('[role="dialog"]'), function (d) { return (d.innerText || '').indexOf(name) >= 0; }).pop();
  if (dialog) {
    var box = dialog.querySelector('input:not([type="checkbox"]):not([type="radio"])');
    if (box) box.focus();
    return JSON.stringify({ cards: 0, dialog: box ? 'key' : 'ask', length: box ? box.value.length : 0, focused: !!box && document.activeElement === box, press: at(called(dialog, box ? /^(add|tambah|tambahkan|save|simpan|connect|hubungkan)$/i : /^(continue|lanjut|lanjutkan)$/i).pop()) });
  }
  var cards = called(document.body, /^(connect|hubungkan|sambungkan)$/i).filter(card);
  return JSON.stringify({ cards: cards.length, dialog: '', length: 0, focused: false, press: at(cards[cards.length - 1]) });
})

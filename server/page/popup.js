// A new tab would bring the minimised window up over the user's work, so its address is handed over instead.
// Called as (script)(mark) before the page's own code. The address travels as a question the program answers itself,
// marked so it is never shown; the usual channel for this needs a setting that sites can notice.
(function (mark) {
  var ask = window.prompt;
  function hand(address) {
    var url;
    try { url = new URL(address || 'about:blank', location.href); } catch (e) { return false; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    ask.call(window, mark + url.href);
    return true;
  }
  // In a window that is in use a new tab simply opens there; one that nobody sees has no frame around its page.
  var real = window.open;
  function used() { return window.outerHeight > window.innerHeight + 40; }
  window.open = function (address) {
    if (used()) return real.apply(window, arguments);
    if (!address || address === 'about:blank') {
      // Opened empty and given its address later.
      var place = {};
      Object.defineProperty(place, 'href', { set: hand, get: function () { return 'about:blank'; } });
      place.assign = place.replace = hand;
      var made = { closed: false, close: function () {}, focus: function () {}, blur: function () {}, postMessage: function () {} };
      Object.defineProperty(made, 'location', { get: function () { return place; }, set: hand });
      return made;
    }
    return hand(address) ? { closed: false, close: function () {}, focus: function () {}, blur: function () {}, postMessage: function () {} } : null;
  };
  window.addEventListener('click', function (e) {
    var link = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (used() || !link || e.defaultPrevented || link.hasAttribute('download')) return;
    var elsewhere = link.target && !/^_(self|top|parent)$/.test(link.target);
    if ((elsewhere || e.ctrlKey || e.shiftKey || e.metaKey) && hand(link.href)) e.preventDefault();
  });
})

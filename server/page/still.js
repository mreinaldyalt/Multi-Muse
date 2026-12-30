// For a page nobody sees: the silent loops Muse plays for decoration are stopped, as they cost a weak computer the most.
// Runs before the page's own code. Anything with sound, or that does not loop, is left alone.
(function () {
  document.addEventListener('playing', function (e) {
    var v = e.target;
    if (v && v.tagName === 'VIDEO' && v.loop && v.muted) v.pause();
  }, true);
})

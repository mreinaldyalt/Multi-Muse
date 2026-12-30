// The worker of video.js: packs the pictures of the tab as film. mm.next() waits for pieces ("K" or "D" for whole or changed
// picture, then base64); mm.show() starts over with a whole picture and mm.hide() rests.
var pieces = [], wake = null, whole = true, failed = '', shape = '', away = false, late = null;
function ring() { if (wake) wake(); }
function fail(e) { failed = failed || String(e && e.message || e || 'ended'); ring(); }
function shoot(frame) { encoder.encode(frame, { keyFrame: whole }); }
var encoder = new VideoEncoder({
  error: fail,
  output: function (piece) {
    // Nobody fetched them for a while: start over with a whole picture instead of running behind.
    if (pieces.length > 12) { pieces = []; whole = true; }
    if (late && encoder.encodeQueueSize < 2) { var last = late; late = null; shoot(last); last.close(); }
    if (whole && piece.type !== 'key') return;
    whole = false;
    var bytes = new Uint8Array(piece.byteLength), text = '';
    piece.copyTo(bytes);
    for (var i = 0; i < bytes.length; i += 8192) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    pieces.push((piece.type === 'key' ? 'K' : 'D') + btoa(text));
    ring();
  },
});
async function run(reader) {
  for (;;) {
    var got = await reader.read();
    if (got.done) return fail();
    var frame = got.value, w = frame.visibleRect.width & ~1, h = frame.visibleRect.height & ~1;
    try {
      if (away) continue;
      if (shape !== w + 'x' + h) {
        shape = w + 'x' + h;
        whole = true;
        encoder.configure({
          codec: 'avc1.640032', width: w, height: h, framerate: 60, bitrate: 25e6, latencyMode: 'realtime',
          hardwareAcceleration: 'prefer-hardware', avc: { format: 'annexb' },
        });
      }
      if (late) { late.close(); late = null; }
      // Kept for when there is room: it may be the last one before the page goes still.
      if (encoder.encodeQueueSize < 3) shoot(frame); else late = frame.clone();
    } finally { frame.close(); }
  }
}
self.onmessage = function (e) { run(e.data.getReader()).catch(fail); };
self.mm = {
  next: async function () {
    if (!pieces.length && !failed) await new Promise(function (r) { wake = r; setTimeout(r, 2000); });
    wake = null;
    if (failed) throw new Error(failed);
    return pieces.splice(0).join(' ');
  },
  hide: function () { away = true; pieces = []; ring(); return 'ok'; },
  show: function () { pieces = []; whole = true; away = false; return failed ? 'gone' : 'ok'; },
};

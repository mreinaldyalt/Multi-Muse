// Films this tab with the graphics card. Runs in a world of its own that the page cannot see.
// Called as (script)(width, height, source of film.js). The work itself is done in a worker, so it goes on while the page is busy.
(async function (width, height, source) {
  if (window.mm) window.mm.stop();
  var stream = await navigator.mediaDevices.getDisplayMedia({
    // Without the second one Chrome looks over every monitor first and stands still for three seconds.
    preferCurrentTab: true, monitorTypeSurfaces: 'exclude', surfaceSwitching: 'exclude', audio: false,
    video: { frameRate: { max: 60 }, width: { max: width }, height: { max: height } },
  });
  var track = stream.getVideoTracks()[0], frames = new MediaStreamTrackProcessor({ track: track, maxBufferSize: 2 }).readable;
  var address = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  var worker = new Worker(address, { name: 'mm-film' });
  worker.postMessage(frames, [frames]);
  window.mm = {
    // A new size only matters together with the speed, and both are asked for at once.
    rate: function (n, w, h) {
      if (w) { width = w; height = h; }
      track.applyConstraints({ frameRate: { max: n }, width: { max: width }, height: { max: height } }).catch(function () {});
      return track.readyState;
    },
    stop: function () { track.stop(); worker.terminate(); URL.revokeObjectURL(address); },
  };
  return 'ok';
})

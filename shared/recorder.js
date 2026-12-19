/*
 * shared/recorder.js — StudyRecorder
 * Shared microphone recording + playback for the Study apps (vocab/, pteex/).
 * Uses the browser's built-in MediaRecorder (free, runs on the phone, nothing
 * is uploaded anywhere). Recordings live only in memory as Blobs.
 *
 * Usage:  <script src="../shared/recorder.js"></script>
 *   StudyRecorder.start(opts)   -> Promise<Recording>   (resolves when recording ends)
 *       opts.maxMs       hard limit, default 40000 (PTE RA = 40 s, RS = 15 s ...)
 *       opts.silenceMs   stop after this much silence once speech was heard (0 = off, default)
 *       opts.noSpeechMs  stop if no speech at all within this time (0 = off, default)
 *       opts.threshold   speech level 0..1, default 0.06
 *       opts.keepMic     keep the microphone open afterwards for quick re-recording
 *                        (call release() when done). Default false.
 *       opts.onStart()            recording really started (after mic permission)
 *       opts.onLevel(level 0..1)  ~20x per second, for a volume meter
 *       opts.onTick(elapsedMs)    ~4x per second, for a timer / progress bar
 *   Recording = { blob, url, mime, durationMs, reason, heardSpeech }
 *       reason: "stop" | "max" | "silence" | "nospeech" | "cancel"
 *       url is an object URL; call StudyRecorder.discard(rec) when no longer needed.
 *   StudyRecorder.stop()        finish now (promise resolves with reason "stop")
 *   StudyRecorder.cancel()      finish now, reason "cancel" (blob still returned)
 *   StudyRecorder.isRecording() -> boolean
 *   StudyRecorder.play(rec | url) -> Promise<boolean>  true when playback ended normally
 *   StudyRecorder.stopPlayback()
 *   StudyRecorder.discard(rec)  revoke the object URL
 *   StudyRecorder.release()     close the microphone (only needed with keepMic)
 *   StudyRecorder.supported     boolean
 *
 * Errors: start() rejects with an Error whose .code is
 *   "unsupported" (no MediaRecorder / not https), "denied" (permission refused),
 *   "nomic" (no microphone found), "busy" (already recording), or "failed".
 *
 * Notes
 * - Call start() directly inside a tap/click handler (iOS needs a user gesture
 *   for both the microphone and the audio level meter).
 * - iOS Safari records audio/mp4, Chrome/Android audio/webm (opus); both play
 *   back fine in the same browser that recorded them.
 * - The level meter / silence detection use Web Audio. If it is unavailable,
 *   recording still works; only silenceMs / noSpeechMs / onLevel are skipped.
 */
(function (global) {
  'use strict';
  var nav = global.navigator || {};
  var supported = !!(nav.mediaDevices && nav.mediaDevices.getUserMedia && global.MediaRecorder);

  var stream = null, keep = false;
  var actx = null;
  var cur = null;      // the active session
  var player = null;   // the active Audio element

  function err(code, msg) { var e = new Error(msg || code); e.code = code; return e; }

  function pickMime() {
    var list = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
    try {
      if (typeof MediaRecorder.isTypeSupported === 'function') {
        for (var i = 0; i < list.length; i++) if (MediaRecorder.isTypeSupported(list[i])) return list[i];
      }
    } catch (e) {}
    return '';
  }

  function liveStream() {
    if (!stream) return false;
    var t = stream.getAudioTracks();
    return t.length > 0 && t[0].readyState === 'live';
  }

  function closeMic() {
    if (stream) { try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} }
    stream = null;
  }

  function getAudioContext() {
    var AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return null;
    try {
      if (!actx || actx.state === 'closed') actx = new AC();
      if (actx.state === 'suspended' && actx.resume) actx.resume().catch(function () {});
      return actx;
    } catch (e) { return null; }
  }

  function start(opts) {
    opts = opts || {};
    if (!supported) return Promise.reject(err('unsupported', 'Recording is not supported in this browser'));
    if (cur) return Promise.reject(err('busy', 'Already recording'));

    var maxMs = opts.maxMs > 0 ? opts.maxMs : 40000;
    var silenceMs = opts.silenceMs > 0 ? opts.silenceMs : 0;
    var noSpeechMs = opts.noSpeechMs > 0 ? opts.noSpeechMs : 0;
    var threshold = opts.threshold > 0 ? opts.threshold : 0.06;
    keep = !!opts.keepMic;

    // Created synchronously inside the user gesture (iOS requirement).
    var ctx = (opts.onLevel || silenceMs || noSpeechMs) ? getAudioContext() : null;

    var s = cur = { finishing: false, reason: null, timers: [], raf: 0, cleanup: [] };

    return new Promise(function (resolve, reject) {
      var micP = liveStream() ? Promise.resolve(stream) : nav.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      micP.then(function (st) {
        stream = st;
        if (s.reason === 'cancel' || s.reason === 'stop') { // stopped before mic came up
          if (cur === s) cur = null;
          if (!keep) closeMic();
          return reject(err('failed', 'Stopped before recording started'));
        }
        var mime = pickMime(), rec;
        try { rec = mime ? new MediaRecorder(st, { mimeType: mime }) : new MediaRecorder(st); }
        catch (e) { try { rec = new MediaRecorder(st); } catch (e2) { cur = null; if (!keep) closeMic(); return reject(err('failed', String(e2))); } }
        s.rec = rec;
        var chunks = [], t0 = 0, heard = false, lastLoud = 0;

        rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onstop = function () {
          s.timers.forEach(clearInterval); s.timers.forEach(clearTimeout);
          if (s.raf) clearInterval(s.raf);
          s.cleanup.forEach(function (f) { try { f(); } catch (e) {} });
          if (!keep) closeMic();
          if (cur === s) cur = null;
          var type = rec.mimeType || mime || (chunks[0] && chunks[0].type) || 'audio/webm';
          var blob = new Blob(chunks, { type: type });
          resolve({
            blob: blob,
            url: URL.createObjectURL(blob),
            mime: type,
            durationMs: t0 ? Date.now() - t0 : 0,
            reason: s.reason || 'stop',
            heardSpeech: heard
          });
        };
        rec.onerror = function () { finish('stop'); };

        // Level meter + silence detection
        if (ctx) {
          try {
            var src = ctx.createMediaStreamSource(st);
            var an = ctx.createAnalyser();
            an.fftSize = 1024;
            src.connect(an);
            s.cleanup.push(function () { src.disconnect(); });
            var buf = new Float32Array(an.fftSize);
            s.raf = setInterval(function () {
              if (an.getFloatTimeDomainData) an.getFloatTimeDomainData(buf);
              else { var b8 = new Uint8Array(an.fftSize); an.getByteTimeDomainData(b8); for (var j = 0; j < b8.length; j++) buf[j] = (b8[j] - 128) / 128; }
              var sum = 0;
              for (var i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
              var level = Math.min(1, Math.sqrt(sum / buf.length) * 4);
              var now = Date.now();
              if (level >= threshold) { heard = true; lastLoud = now; }
              if (opts.onLevel) { try { opts.onLevel(level); } catch (e) {} }
              if (silenceMs && heard && now - lastLoud >= silenceMs) finish('silence');
              else if (noSpeechMs && !heard && now - t0 >= noSpeechMs) finish('nospeech');
            }, 50);
          } catch (e) { /* meter unavailable: recording still works */ }
        }

        rec.start(250);
        t0 = lastLoud = Date.now();
        if (opts.onStart) { try { opts.onStart(); } catch (e) {} }
        s.timers.push(setTimeout(function () { finish('max'); }, maxMs));
        if (opts.onTick) s.timers.push(setInterval(function () { try { opts.onTick(Date.now() - t0); } catch (e) {} }, 250));
      }).catch(function (e) {
        if (cur === s) cur = null;
        var n = e && e.name;
        if (n === 'NotAllowedError' || n === 'SecurityError') reject(err('denied', 'Microphone permission was refused'));
        else if (n === 'NotFoundError' || n === 'OverconstrainedError') reject(err('nomic', 'No microphone found'));
        else reject(err('failed', String(e && e.message || e)));
      });
    });
  }

  function finish(reason) {
    var s = cur;
    if (!s || s.finishing) return;
    s.reason = s.reason || reason;
    if (!s.rec) return; // mic not ready yet: start() handles it
    s.finishing = true;
    try { if (s.rec.state !== 'inactive') s.rec.stop(); } catch (e) {}
  }

  function stopPlayback() {
    if (player) { try { player.pause(); } catch (e) {} if (player._done) player._done(false); player = null; }
  }

  function play(rec) {
    var url = typeof rec === 'string' ? rec : rec && rec.url;
    stopPlayback();
    if (!url) return Promise.resolve(false);
    return new Promise(function (resolve) {
      var a = new Audio(url), done = false;
      function end(ok) { if (done) return; done = true; if (player === a) player = null; resolve(ok); }
      a._done = end;
      a.onended = function () { end(true); };
      a.onerror = function () { end(false); };
      player = a;
      var p = a.play();
      if (p && p.catch) p.catch(function () { end(false); });
    });
  }

  global.StudyRecorder = {
    start: start,
    stop: function () { finish('stop'); },
    cancel: function () { finish('cancel'); },
    isRecording: function () { return !!cur; },
    play: play,
    stopPlayback: stopPlayback,
    discard: function (rec) { if (rec && rec.url) { try { URL.revokeObjectURL(rec.url); } catch (e) {} } },
    release: function () { keep = false; if (!cur) closeMic(); },
    supported: supported
  };
})(typeof window !== 'undefined' ? window : this);

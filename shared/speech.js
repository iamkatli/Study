/*
 * shared/speech.js — StudySpeech
 * Shared text-to-speech for the Study apps (vocab/, pteex/).
 * Uses the browser's built-in speechSynthesis (free, runs on the phone).
 *
 * Usage:  <script src="../shared/speech.js"></script>
 *   StudySpeech.speak(text, { rate, accent, voice })  -> Promise<boolean>
 *       resolves true when finished, false if stopped / failed / unsupported
 *   StudySpeech.stop()
 *   StudySpeech.voices(accent)        -> [{ name, lang, local }]
 *   StudySpeech.prefs()               -> { acc, voice, rate }   (localStorage "study.speech")
 *   StudySpeech.setPrefs({ acc, voice, rate })  -> merged prefs
 *   StudySpeech.onVoices(cb)          -> called when the voice list loads/changes
 *   StudySpeech.supported             -> boolean
 *
 * Notes
 * - Call speak() directly inside a tap/click handler; iOS refuses speech that
 *   does not start from a user gesture. speak() never awaits before starting.
 * - Long text is split into sentence-sized chunks (<= ~220 chars) because some
 *   phones stop or never fire "end" on very long utterances.
 * - accent: "en-GB" | "en-US" | "en-AU" (any BCP-47 English tag works).
 */
(function (global) {
  'use strict';
  var KEY = 'study.speech', OLD_KEY = 'vocab.prefs';
  var DEFAULTS = { acc: 'en-GB', voice: '', rate: 0.95 };
  var MAX_CHUNK = 220;
  var synth = null;
  try { synth = global.speechSynthesis || null; } catch (e) { synth = null; }

  /* ---------- prefs ---------- */
  function read(k) { try { var v = global.localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function write(k, v) { try { global.localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function clean(p) {
    var o = {};
    o.acc = typeof p.acc === 'string' && p.acc ? p.acc : DEFAULTS.acc;
    o.voice = typeof p.voice === 'string' ? p.voice : '';
    var r = Number(p.rate);
    o.rate = isFinite(r) && r >= 0.3 && r <= 2 ? r : DEFAULTS.rate;
    return o;
  }
  function prefs() {
    var p = read(KEY);
    if (!p) {                                   // one-time migration from the old vocab key
      var old = read(OLD_KEY);
      p = old ? { acc: old.acc, voice: old.voice, rate: old.rate } : {};
      p = clean(p); write(KEY, p);
      return p;
    }
    return clean(p);
  }
  function setPrefs(patch) {
    var p = clean(Object.assign({}, prefs(), patch || {}));
    write(KEY, p);
    return p;
  }

  /* ---------- voices ---------- */
  var cache = [], listeners = [];
  function norm(lang) { return String(lang || '').replace('_', '-'); }
  function refresh() {
    try { cache = synth ? synth.getVoices().filter(function (v) { return /^en-/i.test(norm(v.lang)); }) : []; }
    catch (e) { cache = []; }
    listeners.forEach(function (cb) { try { cb(); } catch (e) {} });
  }
  if (synth) {
    refresh();
    try {
      if (synth.addEventListener) synth.addEventListener('voiceschanged', refresh);
      else synth.onvoiceschanged = refresh;
    } catch (e) {}
  }
  function voices(accent) {
    if (!cache.length) refresh();
    var a = (accent || prefs().acc).toLowerCase();
    var m = cache.filter(function (v) { return norm(v.lang).toLowerCase() === a; });
    var list = m.length ? m : cache;
    return list.map(function (v) { return { name: v.name, lang: norm(v.lang), local: !!v.localService }; });
  }
  function pickVoice(accent, name) {
    if (!cache.length) refresh();
    var a = accent.toLowerCase();
    var same = cache.filter(function (v) { return norm(v.lang).toLowerCase() === a; });
    if (name) {
      var byName = cache.filter(function (v) { return v.name === name; })[0];
      if (byName && norm(byName.lang).toLowerCase() === a) return byName;   // chosen voice only if it matches the accent
    }
    return same.filter(function (v) { return /enhanced|premium|natural|neural/i.test(v.name); })[0] || same[0] || null;
  }

  /* ---------- chunking ---------- */
  function chunk(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return [];
    if (t.length <= MAX_CHUNK) return [t];
    var parts = t.match(/[^.!?;:]+[.!?;:]+["')\]]*\s*|[^.!?;:]+$/g) || [t];
    var out = [], buf = '';
    parts.forEach(function (s) {
      s = s.trim(); if (!s) return;
      if (s.length > MAX_CHUNK) {                 // very long sentence: split between words
        if (buf) { out.push(buf); buf = ''; }
        var piece = '';
        s.split(/\s+/).forEach(function (w) {
          if ((piece + ' ' + w).trim().length > MAX_CHUNK && piece) { out.push(piece); piece = w; }
          else piece = (piece + ' ' + w).trim();
        });
        if (piece) out.push(piece);
        return;
      }
      if ((buf + ' ' + s).trim().length > MAX_CHUNK && buf) { out.push(buf); buf = s; }
      else buf = (buf + ' ' + s).trim();
    });
    if (buf) out.push(buf);
    return out;
  }

  /* ---------- speak / stop ---------- */
  var run = 0, pending = null;
  function finish(val) { if (pending) { var r = pending; pending = null; r(val); } }
  function stop() {
    run++;
    finish(false);
    try { if (synth) synth.cancel(); } catch (e) {}
  }
  function speak(text, opts) {
    opts = opts || {};
    stop();
    var my = run;
    if (!synth || typeof global.SpeechSynthesisUtterance !== 'function') return Promise.resolve(false);
    var p = prefs();
    var accent = opts.accent || p.acc;
    var rate = Number(opts.rate) > 0 ? Number(opts.rate) : p.rate;
    var voice = pickVoice(accent, opts.voice !== undefined ? opts.voice : p.voice);
    var parts = chunk(text);
    if (!parts.length) return Promise.resolve(true);

    return new Promise(function (resolve) {
      pending = resolve;
      var i = 0;
      function next() {
        if (my !== run) return;                         // stopped or superseded
        if (i >= parts.length) { finish(true); return; }
        var u = new global.SpeechSynthesisUtterance(parts[i++]);
        u.lang = accent; u.rate = rate;
        if (voice) u.voice = voice;
        var done = false, guard;
        function step(ok) {
          if (done) return; done = true; clearTimeout(guard);
          if (my !== run) return;
          if (!ok) { finish(false); return; }
          next();
        }
        u.onend = function () { step(true); };
        u.onerror = function (e) { step(e && (e.error === 'interrupted' || e.error === 'canceled') ? false : true); };
        // safety net: some engines never fire onend. ~ 60ms per char at rate 1, plus margin.
        guard = setTimeout(function () { step(true); }, 4000 + (u.text.length * 90) / rate);
        try { synth.speak(u); } catch (e) { step(false); }
      }
      next();
    });
  }

  global.StudySpeech = {
    speak: speak, stop: stop, voices: voices,
    prefs: prefs, setPrefs: setPrefs,
    onVoices: function (cb) { if (typeof cb === 'function') listeners.push(cb); },
    supported: !!synth,
    _chunk: chunk
  };
})(window);

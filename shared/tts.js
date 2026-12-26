/*
 * shared/tts.js — StudyTTS
 * Speaks IPA directly with a Piper voice running on the phone (onnxruntime-web, free,
 * works offline after the first download). Because it reads phonemes, not words, it can
 * say a single syllable ("sɪɡ"), one sound, or a mispronunciation ("sɪn.nəl").
 *
 * Usage:  <script src="../shared/tts.js"></script>
 *   StudyTTS.voices                    -> { gb_f: {label, mb, accent, path, sid?}, gb_m, us_f, us_m }
 *   StudyTTS.load({ voice, onProgress(p, msg) }) -> Promise   (first time downloads ~60 MB)
 *   StudyTTS.isLoaded(voice) / StudyTTS.isCached(voice) -> boolean / Promise<boolean>
 *       (voices sharing a file count as loaded/cached together; load() then switches speaker instantly)
 *   StudyTTS.voice()                   -> the loaded voice name, or null
 *   StudyTTS.unlock()                  -> call inside a tap before an await (Android/iOS audio)
 *   StudyTTS.say(ipa, { slow, onStart }) -> Promise (resolves when playback ends, or at once if a newer say() took over)
 *       ipa: dictionary IPA ("/ˈsɪɡ.nəl/") or a syllable ("nəl"); slow: true = about 1.7x longer
 *   StudyTTS.stop()
 *   StudyTTS.prefetch([ipa, ...], { slow }) -> synthesize in the background so later taps play at once
 *   StudyTTS.syllables(ipa)            -> ["ˈsɪɡ", "nəl"]   (split at the dictionary's dots / stress marks)
 *   StudyTTS.heardIpa(result, ipa)     -> IPA of what StudyPron heard, with the dictionary's stress
 *   StudyTTS.sounds(syllable)          -> [{ show: "ɪə", ipa }]   each sound of a syllable (diphthongs kept whole)
 *   StudyTTS.phoneIpa(ph)              -> a StudyPron phone ("ɹ", "ʤ", "ɝ") as something speakable alone
 *   StudyTTS.normalize(ipa, accent)    -> the phoneme string sent to the model
 *
 * Voices (Piper, rhasspy/piper-voices on Hugging Face; datasets with free licences):
 *   gb_f  en_GB cori            Hi-Fi TTS reader 92 (NVIDIA), CC BY 4.0
 *   gb_m  en_GB vctk, speaker p243   VCTK corpus (University of Edinburgh), CC BY 4.0
 *   us_f  en_US arctic, speaker clb  CMU ARCTIC, CMU licence (any use)
 *   us_m  en_US arctic, speaker bdl  CMU ARCTIC, same file as us_f
 * Storage: Cache Storage "study-tts" (voice files).
 */
(function (global) {
  'use strict';
  var HF = 'https://huggingface.co/';
  var ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.wasm.bundle.min.mjs';
  var REPO = 'rhasspy/piper-voices/resolve/main/en/';
  var VOICES = {
    gb_f: { label: '英式女聲（61 MB）', accent: 'GB', mb: 61, path: 'en_GB/cori/medium/en_GB-cori-medium' },
    gb_m: { label: '英式男聲（77 MB）', accent: 'GB', mb: 77, path: 'en_GB/vctk/medium/en_GB-vctk-medium', sid: 81 },        // VCTK p243
    us_f: { label: '美式女聲（77 MB，和美式男聲共用）', accent: 'US', mb: 77, path: 'en_US/arctic/medium/en_US-arctic-medium', sid: 4 },   // CMU ARCTIC clb
    us_m: { label: '美式男聲（77 MB，和美式女聲共用）', accent: 'US', mb: 77, path: 'en_US/arctic/medium/en_US-arctic-medium', sid: 7 }    // CMU ARCTIC bdl
  };
  var SLOW = 1.7;
  var st = { name: null, sess: null, ort: null, cfg: null, loading: null, ctx: null, src: null, mem: {}, memKeys: [], q: Promise.resolve(), ticket: 0 };
  var MEM_MAX = 80;   // synthesized clips kept in memory

  function urls(name, host) {
    var b = (host || HF) + REPO + VOICES[name].path;
    return { model: b + '.onnx', cfg: b + '.onnx.json' };   // voices sharing a file share the download
  }

  function cachedFetch(url, onp, asText) {
    var cacheP = global.caches ? global.caches.open('study-tts').catch(function () { return null; }) : Promise.resolve(null);
    return cacheP.then(function (cache) {
      return (cache ? cache.match(url) : Promise.resolve(null)).then(function (hit) {
        if (hit) return hit.arrayBuffer();
        return fetch(url).then(function (r) {
          if (!r.ok) throw new Error('下載失敗 ' + r.status);
          var total = +r.headers.get('content-length') || 0, got = 0, parts = [];
          if (!r.body || !r.body.getReader) return r.arrayBuffer();
          var rd = r.body.getReader();
          return (function pump() {
            return rd.read().then(function (x) {
              if (x.done) {
                var buf = new Uint8Array(got), o = 0;
                parts.forEach(function (c) { buf.set(c, o); o += c.length; });
                return buf.buffer;
              }
              parts.push(x.value); got += x.value.length;
              if (onp) onp(got, total || got);
              return pump();
            });
          })();
        }).then(function (buf) {
          if (!cache) return buf;
          return cache.put(url, new Response(buf.slice(0), { headers: { 'content-type': 'application/octet-stream' } }))
            .catch(function () {}).then(function () { return buf; });
        });
      });
    });
  }

  function load(opts) {
    opts = opts || {};
    var name = opts.voice && VOICES[opts.voice] ? opts.voice : 'gb_f';
    if (st.name === name && st.sess) return Promise.resolve();
    if (st.sess && st.path === VOICES[name].path) { st.name = name; st.mem = {}; st.memKeys = []; return Promise.resolve(); }   // same file, other speaker
    if (st.loading && st.loading.name === name) return st.loading.p;
    var u = urls(name, opts.host), onp = opts.onProgress;
    var p = Promise.all([
      import(opts.ort || ORT),
      cachedFetch(u.cfg).then(function (b) { return JSON.parse(new TextDecoder().decode(b)); }),
      cachedFetch(u.model, function (l, t) { if (onp) onp(l / t, '下載聲音 ' + Math.round(l / 1048576) + ' / ' + Math.round(t / 1048576) + ' MB'); })
    ]).then(function (r) {
      var ort = r[0];
      ort.env.wasm.numThreads = global.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
      if (opts.ortWasm) ort.env.wasm.wasmPaths = opts.ortWasm;
      if (onp) onp(1, '載入聲音…');
      // free the previous voice first: two 60-77 MB models in the WASM heap make phones slow
      var old = st.sess; st.sess = null; st.name = null; st.path = null; st.mem = {}; st.memKeys = [];
      return (old && old.release ? old.release().catch(function () {}) : Promise.resolve()).then(function () {
        return ort.InferenceSession.create(new Uint8Array(r[2]), { executionProviders: ['wasm'] }).then(function (sess) {
        st.name = name; st.path = VOICES[name].path; st.sess = sess; st.ort = ort; st.cfg = r[1]; st.mem = {}; st.memKeys = []; st.loading = null;
        if (onp) onp(1, '聲音已載入');
      });
      });
    }).catch(function (e) { st.loading = null; throw e; });
    st.loading = { name: name, p: p };
    return p;
  }

  function isCached(name) {
    if (!global.caches || !VOICES[name]) return Promise.resolve(false);
    return global.caches.open('study-tts').then(function (c) { return c.match(urls(name).model); })
      .then(function (r) { return !!r; }).catch(function () { return false; });
  }

  /* ---------- IPA -> espeak-style phonemes the voice was trained on ---------- */
  function normalize(ipa, accent) {
    var us = (accent || (st.name && VOICES[st.name].accent)) === 'US';   // phoneme style: en-us or en-gb
    var s = String(ipa || '').normalize('NFD').split(/[,;]/)[0];
    s = s.replace(/\([^)]*\)/g, '').replace(/ʳ/g, '').replace(/ᵊ/g, 'ə').replace(/(\S)\u0329/g, 'ə$1')   // syllabic l/n = əl/ən
         .replace(/[\/\[\]\u0361.-]/g, '').replace(/'/g, 'ˈ').trim();
    s = s.replace(/[td]\u032C/g, 'ɾ').replace(/\u032C/g, '');
    s = s.replace(/r/g, 'ɹ').replace(/g/g, 'ɡ').replace(/ʤ/g, 'dʒ').replace(/ʧ/g, 'tʃ');
    s = s.replace(/e(?![ɪə])/g, 'ɛ');                 // Cambridge "e" (bed) = espeak "ɛ"; keep eɪ, eə
    s = s.replace(/ɝː?/g, 'ɜː');                       // espeak writes the NURSE vowel as ɜː in both accents
    if (us) s = s.replace(/əʊ/g, 'oʊ'); else s = s.replace(/oʊ/g, 'əʊ');
    s = s.replace(/([ɑɔɜ])(?![ːɪʊə])/g, '$1ː');
    if (us) s = s.replace(/ɜːɹ/g, 'ɜː').replace(/(aɪ|aʊ)ɹ(?![aeiouæɑɒɔəɚɛɜɪʊʌɐ])/g, '$1ɚ');   // en-us: NURSE without r, fire = aɪɚ
    if (!us) {   // en-gb-x-rp: non-rhotic, near = iə, happy = ɪ, final schwa = ɐ
      s = s.replace(/ɹ(?![aeiouæɑɒɔəɚɛɜɪʊʌɐ])/g, '').replace(/(^|[^aeɔo])ɪə/g, '$1iə')
           .replace(/i(?![ːə])(?=\s|$)/g, 'ɪ').replace(/([^aeiouæɑɒɔəɚɛɜɪʊʌɐː])ə(?=\s|$)/g, '$1ɐ');
    }
    // espeak puts the stress mark right before the stressed vowel, not at the start of the syllable
    s = s.replace(/([ˈˌ])([^aeiouæɑɒɔəɚɛɜɪʊʌɐ\s]*)/g, '$2$1');
    s = s.split(' ').map(function (w) { return /ˈ/.test(w) ? w : w.replace(/[aeiouæɑɒɔəɚɛɜɪʊʌɐ]/, 'ˈ$&'); }).join(' ');
    return s.replace(/\s+/g, ' ');
  }

  function ids(phon) {
    var map = st.cfg.phoneme_id_map, out = [].concat(map['^'], map['_']);
    Array.from(phon + '.').forEach(function (ch) {          // trailing "." gives a natural falling ending
      if (map[ch]) out.push.apply(out, map[ch].concat(map['_']));
    });
    return out.concat(map['$']);
  }

  // one inference at a time (the WASM backend is single-threaded); results are cached
  function synth(ipa, slow) {
    var phon = normalize(ipa), key = st.name + '|' + phon + (slow ? '|s' : '');
    if (st.mem[key]) return Promise.resolve(st.mem[key]);
    var p = st.q.then(function () { return st.mem[key] || run(phon, slow, key); });
    st.q = p.catch(function () {});
    return p;
  }
  function run(phon, slow, key) {
    if (!st.sess) return Promise.reject(new Error('聲音未載入'));
    var inf = st.cfg.inference || {}, x = ids(phon), T = st.ort.Tensor;
    var feeds = {
      input: new T('int64', BigInt64Array.from(x.map(BigInt)), [1, x.length]),
      input_lengths: new T('int64', BigInt64Array.from([BigInt(x.length)]), [1]),
      scales: new T('float32', Float32Array.from([inf.noise_scale || 0.667, (inf.length_scale || 1) * (slow ? SLOW : 1), inf.noise_w || 0.8]), [3])
    };
    if (st.sess.inputNames.indexOf('sid') >= 0) feeds.sid = new T('int64', BigInt64Array.from([BigInt(VOICES[st.name].sid || 0)]), [1]);
    return st.sess.run(feeds).then(function (o) {
      var pcm = o[st.sess.outputNames[0]].data;
      st.mem[key] = pcm; st.memKeys.push(key);
      if (st.memKeys.length > MEM_MAX) delete st.mem[st.memKeys.shift()];
      return pcm;
    });
  }

  function ctx() {
    if (!st.ctx) { var A = global.AudioContext || global.webkitAudioContext; if (!A) return null; st.ctx = new A(); }
    if (st.ctx.state === 'suspended') st.ctx.resume();
    return st.ctx;
  }
  function unlock() { ctx(); }
  // background synthesis, one clip at a time, so a tap never waits behind more than one prefetched clip
  var pre = [], pumping = false;
  function prefetch(list, opts) {
    if (!st.sess) return;
    pre = (list || []).map(function (ipa) { return [ipa, !!(opts && opts.slow)]; });   // replaces the old list
    if (!pumping) pump();
  }
  function pump() {
    var x = pre.shift();
    if (!x || !st.sess) { pumping = false; return; }
    pumping = true;
    synth(x[0], x[1]).catch(function () {}).then(function () { setTimeout(pump, 30); });
  }
  function stop() { if (st.src) { try { st.src.onended = null; st.src.stop(); } catch (e) {} st.src = null; } }

  function say(ipa, opts) {
    opts = opts || {};
    var c = ctx();
    if (!st.sess) return Promise.reject(new Error('聲音未載入'));
    var my = ++st.ticket;                       // a newer tap wins: an older clip that finishes later is not played
    stop();
    return synth(ipa, opts.slow).then(function (pcm) {
      if (!c || my !== st.ticket) return;
      stop();
      var rate = (st.cfg.audio && st.cfg.audio.sample_rate) || 22050;
      var buf = c.createBuffer(1, pcm.length, rate); buf.getChannelData(0).set(pcm);
      var src = c.createBufferSource(); src.buffer = buf; src.connect(c.destination); st.src = src;
      return new Promise(function (res) { src.onended = function () { if (st.src === src) st.src = null; res(); }; src.start(); if (opts.onStart) opts.onStart(); });
    });
  }

  /* ---------- helpers for the UI ---------- */
  // "/ˈsɪɡ.nəl/" -> ["ˈsɪɡ", "nəl"]; a stress mark also starts a syllable ("kənˈtɪn" -> "kən", "ˈtɪn")
  function syllables(ipa) {
    var s = String(ipa || '').split(/[,;]/)[0].replace(/[\/\[\]\s]/g, '').replace(/\([^)]*\)/g, '');
    return s.replace(/([ˈˌ])/g, '.$1').split('.').filter(function (x) { return x && !/^[ˈˌ]$/.test(x); });
  }

  // a dictionary syllable -> its sounds, keeping diphthongs, long vowels and tʃ/dʒ together:
  // "pɪə" -> [{show:"p", ipa:"pə"}, {show:"ɪə", ipa:"ɪə"}]   (ipa = something speakable alone)
  var UNITS = ['aɪə', 'aʊə', 'eɪ', 'aɪ', 'ɔɪ', 'aʊ', 'əʊ', 'oʊ', 'ɪə', 'eə', 'ʊə', 'tʃ', 'dʒ', 't̬', 'ɝː', 'ɜː', 'iː', 'uː', 'ɑː', 'ɔː'];
  var ALONE_STOP = { p: 1, b: 1, t: 1, d: 1, k: 1, 'ɡ': 1, g: 1, 'tʃ': 1, 'dʒ': 1, 't̬': 1, w: 1, j: 1, h: 1, r: 1 };
  var ALONE_HOLD = { s: 1, z: 1, f: 1, v: 1, 'θ': 1, 'ð': 1, 'ʃ': 1, 'ʒ': 1, m: 1, n: 1, 'ŋ': 1, l: 1 };
  function sounds(syl) {
    var s = String(syl || '').normalize('NFC').replace(/[\/\[\]ˈˌ.\s()ʳᵊ\u0329]/g, ''), out = [], i = 0;
    outer: while (i < s.length) {
      for (var u = 0; u < UNITS.length; u++) {
        if (s.substr(i, UNITS[u].length) === UNITS[u]) { out.push(UNITS[u]); i += UNITS[u].length; continue outer; }
      }
      out.push(s[i++]);
    }
    return out.map(function (x) {
      return { show: x, ipa: x === 't̬' ? 'ɾə' : x + (ALONE_STOP[x] ? 'ə' : ALONE_HOLD[x] ? 'ː' : '') };
    });
  }

  // StudyPron phones -> IPA the voice understands
  var PH = { 'ɹ': 'ɹ', 'ʤ': 'dʒ', 'ʧ': 'tʃ', 'ɝ': 'ɜː', 'g': 'ɡ', 'i': 'iː', 'u': 'uː', 'ɑ': 'ɑː', 'ɾ': 't' };
  function ph2ipa(p) { return PH[p] || p; }
  var STOPS = { p: 1, b: 1, t: 1, d: 1, k: 1, g: 1, 'ɾ': 1, 'ʧ': 1, 'ʤ': 1, w: 1, j: 1, h: 1 };
  // a sound alone: stops and glides cannot be said alone, so add a weak vowel ("ɡ" -> "ɡə")
  var HOLD = { s: 1, z: 1, f: 1, v: 1, 'θ': 1, 'ð': 1, 'ʃ': 1, m: 1, n: 1, 'ŋ': 1, l: 1, 'ɹ': 1 };
  function phoneIpa(p) { return ph2ipa(p) + (STOPS[p] ? 'ə' : HOLD[p] ? 'ː' : ''); }   // hold s, m, l ... a little longer

  // what StudyPron heard, laid out like the expected word, with the dictionary stress on the same syllable
  function heardIpa(res, ipa) {
    var P = global.StudyPron, stressAt = -1;
    var first = String(ipa || '').split(/[,;]/)[0], k = first.indexOf('ˈ');
    if (k >= 0 && P) stressAt = P.toPhones(first.slice(0, k)).length;
    var out = '', ei = 0;
    (res.ops || []).forEach(function (o) {
      var at = o.ei != null ? o.ei : ei;
      if (o.exp != null && at === stressAt && out.indexOf('ˈ') < 0) out += 'ˈ';
      if (o.op === 'ok' || o.op === 'minor') { if (o.exp != null) out += ph2ipa(o.exp); else if (o.got) out += ph2ipa(o.got); }
      else if (o.op === 'sub' || o.op === 'ins') out += ph2ipa(o.got);
      if (o.exp != null) ei = at + 1;
    });
    return out;
  }

  global.StudyTTS = {
    voices: VOICES, load: load, isCached: isCached, isLoaded: function (v) { return !!st.sess && !!VOICES[v] && st.path === VOICES[v].path; },
    voice: function () { return st.sess ? st.name : null; }, unlock: unlock, say: say, stop: stop, prefetch: prefetch,
    syllables: syllables, sounds: sounds, heardIpa: heardIpa, phoneIpa: phoneIpa, normalize: normalize, _synth: synth
  };
})(typeof window !== 'undefined' ? window : this);

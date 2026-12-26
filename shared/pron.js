/*
 * shared/pron.js — StudyPron   (EXPERIMENT)
 * Phoneme-level pronunciation check that runs entirely in the browser.
 * Free: the model is downloaded once from Hugging Face, cached on the phone,
 * and run locally (onnxruntime-web, WASM). No paid API.
 *
 * Two engines (pick with load({ engine })):
 *   "lapwing" (default) GersonHMG/lapwing-small, whisper-base encoder + CTC phone head trained on
 *             learner English (L2-ARCTIC, speechocean762). int8 ONNX, 38 MB, run with onnxruntime-web.
 *             The expected phones are force-aligned to the CTC output and each gets a GOP score.
 *             Licence CC BY-NC 4.0: personal / non-commercial use only.
 *   "speako"  robg/speako-phoneme-recognizer, wav2vec2 XLS-R 300M fine-tuned on TIMIT, int8 ONNX,
 *             355 MB, Apache-2.0, run with transformers.js. Free recognition + edit-distance comparison.
 * Both output the 39 American-English TIMIT/ARPAbet phonemes (written here in IPA).
 *
 * Usage:  <script src="../shared/pron.js"></script>
 *   StudyPron.load({ engine, onProgress(fraction 0..1, text) })  -> Promise (downloads/caches the model)
 *       (testing only: opts.ort / opts.lib = library URLs, opts.host = Hugging Face mirror ending in /)
 *   StudyPron.engines             -> { lapwing: { label, repo, mb }, speako: {...} }
 *   StudyPron.engine()            -> current engine name
 *   StudyPron.isLoaded(engine?)
 *   StudyPron.isCached(engine?)  -> Promise<boolean>  model already downloaded (no big download needed)
 *   StudyPron.check(audio, ipa)   -> Promise<Result>
 *       audio: Blob (e.g. StudyRecorder result .blob) or Float32Array @16 kHz mono
 *       ipa:   dictionary IPA such as "/ˈkæn.jən/" (Cambridge style, US preferred)
 *   StudyPron.recognize(audio)    -> Promise<{ phones, conf, ms }>   (no comparison)
 *   StudyPron.toPhones(ipa, shows?) -> ["k","æ","n","j","ə","n"]     (dictionary IPA -> model phones)
 *       shows (optional array) is filled with the dictionary form where it differs ("ɪə" for model "ɪ"), else null
 *   StudyPron.compare(expected[], heard[]) -> Result (edit distance, no audio)
 *
 *   Result = {
 *     expected: [...phones], heard: [...phones (greedy)],
 *     ops: [{ op: "ok"|"minor"|"sub"|"del"|"ins", exp, expShow?, got, hint, gop?, peak? }],
 *       expShow: the dictionary form when the model phone is simpler (exp "ɪ", expShow "ɪə"); show this to the user
 *     score: 0..100,   // share of expected phones said correctly ("minor" counts as correct)
 *     gate?, wrongWord?  // lapwing: per-frame CTC log-likelihood of the expected phones; wrongWord when it is below -0.374 (and score < 70), nothing was heard, or score < 40
 *     engine, ms
 *   }
 *
 * Storage: lapwing is cached in Cache Storage "study-pron"; transformers.js (speako) uses "transformers-cache".
 */
(function (global) {
  'use strict';
  var MODEL = 'robg/speako-phoneme-recognizer';
  var LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';

  /* ---------- dictionary IPA -> model phones ---------- */
  var MULTI = [ // longest first
    ['t̬', 'ɾ'], ['d̬', 'ɾ'],
    ['eɪ', 'eɪ'], ['aɪ', 'aɪ'], ['aʊ', 'aʊ'], ['oʊ', 'oʊ'], ['əʊ', 'oʊ'], ['ɔɪ', 'ɔɪ'],
    ['eə', 'ɛ'], ['ɛə', 'ɛ'], ['ɪə', 'ɪ'], ['ʊə', 'ʊ'],
    ['dʒ', 'ʤ'], ['tʃ', 'ʧ'], ['ɚ', 'ɝ'], ['ɜr', 'ɝ'], ['ɝr', 'ɝ']
  ];
  var SINGLE = {
    'e': 'ɛ', 'ɛ': 'ɛ', 'æ': 'æ', 'a': 'æ', 'ɑ': 'ɑ', 'ɒ': 'ɑ', 'ɔ': 'ɑ', 'ʌ': 'ə', 'ə': 'ə', 'ɐ': 'ə',
    'ɜ': 'ɝ', 'ɝ': 'ɝ', 'ɪ': 'ɪ', 'i': 'i', 'ɨ': 'ɪ', 'ᵻ': 'ɪ', 'ʊ': 'ʊ', 'u': 'u', 'o': 'oʊ',
    'r': 'ɹ', 'ɹ': 'ɹ', 'ɾ': 'ɾ', 'ɡ': 'g', 'g': 'g', 'ʒ': 'ʃ', 'ʃ': 'ʃ', 'ʤ': 'ʤ', 'ʧ': 'ʧ', 'ɫ': 'l',
    'p': 'p', 'b': 'b', 't': 't', 'd': 'd', 'k': 'k', 'f': 'f', 'v': 'v', 'θ': 'θ', 'ð': 'ð',
    's': 's', 'z': 'z', 'h': 'h', 'm': 'm', 'n': 'n', 'ŋ': 'ŋ', 'l': 'l', 'w': 'w', 'j': 'j'
  };
  // the model has no British centring diphthongs (ɪə eə ʊə) and writes əʊ as oʊ: remember the dictionary form for display
  var KEEP_SHOW = { 'əʊ': 1, 'eə': 1, 'ɛə': 1, 'ɪə': 1, 'ʊə': 1 };
  function toPhones(ipa, shows) {
    var s = String(ipa || '').normalize('NFD').split(/[,;]/)[0];            // first variant only
    s = s.replace(/\([^)]*\)/g, '').replace(/[ᵊʳ]/g, '')                     // optional sounds
         .replace(/[\/\[\].ˈˌ'ːˑ\s\u0329\u0361-]/g, '');                    // stress, length, syllabic marks
    s = s.replace(/t\u032C/g, 't̬').replace(/d\u032C/g, 'd̬');
    var out = [], i = 0;
    outer: while (i < s.length) {
      for (var m = 0; m < MULTI.length; m++) {
        var k = MULTI[m][0];
        if (s.substr(i, k.length) === k) { out.push(MULTI[m][1]); if (shows) shows.push(KEEP_SHOW[k] ? k : null); i += k.length; continue outer; }
      }
      var ch = s[i++];
      if (SINGLE[ch]) { out.push(SINGLE[ch]); if (shows) shows.push(null); }
    }
    return out;
  }

  /* ---------- comparison ---------- */
  var SAME = [['ɾ', 't', 'd'], ['ɑ', 'ɔ'], ['ɝ', 'ɹ']];
  var MINOR_SUB = [['ə', 'ɪ'], ['ə', 'ʊ'], ['ə', 'ɛ'], ['ə', 'ɑ'], ['ɪ', 'i'], ['ɝ', 'ə'], ['ʃ', 'ʒ']];
  function pairIn(list, a, b) {
    for (var i = 0; i < list.length; i++) if (list[i].indexOf(a) >= 0 && list[i].indexOf(b) >= 0) return true;
    return false;
  }
  var VOWELS = { 'i': 1, 'ɪ': 1, 'ɛ': 1, 'æ': 1, 'ɑ': 1, 'ə': 1, 'ɝ': 1, 'ʊ': 1, 'u': 1, 'eɪ': 1, 'aɪ': 1, 'aʊ': 1, 'oʊ': 1, 'ɔɪ': 1 };
  var GLIDES = [['j', 'i'], ['j', 'ɪ'], ['w', 'u'], ['w', 'ʊ']];
  function subCost(a, b) {
    if (a === b || pairIn(SAME, a, b)) return 0;
    if (pairIn(MINOR_SUB, a, b)) return 0.4;
    if (pairIn(GLIDES, a, b)) return 0.4;
    if (!VOWELS[a] !== !VOWELS[b]) return 2.5;   // keep vowels aligned with vowels, consonants with consonants
    return 1;
  }
  function gapCost(p) { return p === 'ə' || p === 'ɾ' ? 0.4 : 1; }

  var HINTS = {
    'θ>s': '/θ/ 讀成 /s/：舌尖輕放在上下門牙之間，送氣，不是「s」。',
    'θ>f': '/θ/ 讀成 /f/：用舌尖而不是下唇，舌尖放在上下門牙之間。',
    'θ>t': '/θ/ 讀成 /t/：舌尖要伸到牙齒之間並持續送氣，不要爆出來。',
    'ð>d': '/ð/ 讀成 /d/：舌尖放在上下門牙之間，聲帶振動，持續發聲。',
    'ð>z': '/ð/ 讀成 /z/：舌尖要伸到牙齒之間。',
    'ð>f': '/ð/ 讀成 /f/：用舌尖而不是嘴唇，聲帶要振動。',
    'v>w': '/v/ 讀成 /w/：上門牙輕咬下唇，聲帶振動，不要圓唇。',
    'v>f': '/v/ 讀成 /f/：上門牙咬下唇時聲帶要振動（喉嚨有震感）。',
    'v>b': '/v/ 讀成 /b/：上門牙輕咬下唇，不要雙唇合上。',
    'z>s': '/z/ 讀成 /s/：聲帶要振動，像蜜蜂「zzz」聲。',
    'ʃ>s': '/ʃ/ 讀成 /s/：嘴唇稍向前突，舌頭向後一點，像「噓」。',
    'ʤ>ʧ': '/dʒ/ 讀成 /tʃ/：聲帶要振動。',
    'ʤ>z': '/dʒ/ 讀成 /z/：舌頭先貼上牙齦後面再放開，像「之」再加振動。',
    'ɹ>l': '/r/ 讀成 /l/：舌尖不要碰上顎，向後捲起，嘴唇稍圓。',
    'ɹ>w': '/r/ 讀成 /w/：舌尖要向後捲起，不只是圓唇。',
    'l>n': '/l/ 讀成 /n/：舌尖貼上牙齦，氣從舌頭兩邊出，不從鼻出。',
    'n>l': '/n/ 讀成 /l/：氣要從鼻子出，可以捏鼻子檢查。',
    'n>ŋ': '/n/ 讀成 /ŋ/：舌尖要貼上牙齦，不是舌根。',
    'ŋ>n': '/ŋ/ 讀成 /n/：用舌根貼軟顎，像粵語「冷」的韻尾。',
    'æ>ɛ': '/æ/ 讀成 /e/：嘴巴張大一點，下巴向下，像「Ah」和「e」之間。',
    'ɛ>æ': '/e/ 讀成 /æ/：嘴巴不用張那麼大。',
    'i>ɪ': '長音 /iː/ 讀成短音 /ɪ/：嘴角向兩邊拉，聲音拉長。',
    'ɪ>i': '短音 /ɪ/ 讀成長音 /iː/：放鬆一點、短一點。',
    'u>ʊ': '長音 /uː/ 讀成短音 /ʊ/：嘴唇更圓，聲音拉長。',
    'ʊ>u': '短音 /ʊ/ 讀成長音 /uː/：放鬆一點、短一點。',
    'eɪ>ɛ': '/eɪ/ 讀成 /e/：要滑到 /ɪ/，像「A」。',
    'oʊ>ɑ': '/oʊ/ 讀成 /ɔ/：要由 /o/ 滑到 /ʊ/，嘴唇收圓。',
    'ɝ>ɑ': '/ɜː/ 讀成 /ɑ/：嘴巴半開放鬆，像「呃」。'
  };
  var VOICELESS_FINAL = { 't': 1, 'd': 1, 'k': 1, 'g': 1, 'p': 1, 'b': 1, 's': 1, 'z': 1, 'v': 1, 'f': 1, 'l': 1 };

  // Cambridge-style symbol for messages when shared/phonemes.js is loaded (ɹ -> r, ʤ -> dʒ, ɝ -> ɜː)
  function disp(ph) { var P = global.StudyPhonemes; return P ? P.show(ph).slice(1, -1) : ph; }
  function hintFor(op, exp, got, isLast) {
    if (op === 'sub') return HINTS[exp + '>' + got] || ('/' + disp(exp) + '/ 讀成了 /' + disp(got) + '/。');
    if (op === 'del') {
      if (isLast && VOICELESS_FINAL[exp]) return '漏了字尾的 /' + disp(exp) + '/：粵語的字尾子音不會完整讀出，英文要輕輕讀出來。';
      return '漏了 /' + disp(exp) + '/。';
    }
    if (op === 'ins') {
      if (got === 'ə') return '多了一個 /ə/：子音之間或字尾不要加元音。';
      return '多了 /' + disp(got) + '/。';
    }
    return '';
  }

  function compare(exp, got) {
    var n = exp.length, m = got.length, D = [], i, j;
    for (i = 0; i <= n; i++) { D.push(new Array(m + 1)); }
    D[0][0] = 0;
    for (i = 1; i <= n; i++) D[i][0] = D[i - 1][0] + gapCost(exp[i - 1]);
    for (j = 1; j <= m; j++) D[0][j] = D[0][j - 1] + gapCost(got[j - 1]);
    for (i = 1; i <= n; i++) for (j = 1; j <= m; j++) {
      D[i][j] = Math.min(D[i - 1][j - 1] + subCost(exp[i - 1], got[j - 1]),
                         D[i - 1][j] + gapCost(exp[i - 1]),
                         D[i][j - 1] + gapCost(got[j - 1]));
    }
    var ops = []; i = n; j = m;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && Math.abs(D[i][j] - (D[i - 1][j - 1] + subCost(exp[i - 1], got[j - 1]))) < 1e-9) {
        var c = subCost(exp[i - 1], got[j - 1]);
        ops.push({ op: c === 0 ? 'ok' : c < 0.5 ? 'minor' : 'sub', exp: exp[i - 1], got: got[j - 1], ei: i - 1 }); i--; j--;
      } else if (i > 0 && Math.abs(D[i][j] - (D[i - 1][j] + gapCost(exp[i - 1]))) < 1e-9) {
        ops.push({ op: gapCost(exp[i - 1]) < 1 ? 'minor' : 'del', exp: exp[i - 1], got: null, ei: i - 1 }); i--;
      } else {
        ops.push({ op: gapCost(got[j - 1]) < 1 && exp.length ? 'minor' : 'ins', exp: null, got: got[j - 1], ei: i }); j--;
      }
    }
    ops.reverse();
    var good = 0;
    ops.forEach(function (o) {
      if (o.exp && (o.op === 'ok' || o.op === 'minor')) good++;
      o.hint = hintFor(o.op, o.exp, o.got, o.ei === n - 1);
      delete o.ei;
    });
    return { expected: exp, heard: got, ops: ops, score: n ? Math.round(good / n * 100) : 0 };
  }

  /* ---------- audio ---------- */
  function toPcm16k(blob) {
    return blob.arrayBuffer().then(function (buf) {
      var AC = global.AudioContext || global.webkitAudioContext;
      var ctx = new AC();
      return new Promise(function (res, rej) { ctx.decodeAudioData(buf, res, rej); })
        .then(function (ab) {
          try { ctx.close(); } catch (e) {}
          var len = Math.max(1, Math.ceil(ab.duration * 16000));
          var OAC = global.OfflineAudioContext || global.webkitOfflineAudioContext;
          var off = new OAC(1, len, 16000);
          var src = off.createBufferSource(); src.buffer = ab; src.connect(off.destination); src.start();
          return off.startRendering();
        })
        .then(function (r) { return r.getChannelData(0); });
    });
  }

  /* ---------- engines ---------- */
  // speako: free phoneme recognition, then edit-distance comparison (transformers.js, 355 MB)
  // lapwing: CTC forced alignment of the expected phones + GOP score per phone (onnxruntime-web, 38 MB)
  var ENGINES = {
    lapwing: { label: 'lapwing-small（38 MB，GOP 打分）', repo: 'GersonHMG/lapwing-small', mb: 38 },
    speako: { label: 'speako（355 MB，直接辨識）', repo: MODEL, mb: 355 }
  };
  var ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.wasm.bundle.min.mjs';
  var HF = 'https://huggingface.co/';
  var ARPA = ['<blk>', 'AA', 'AE', 'AH', 'AO', 'AW', 'AY', 'B', 'CH', 'D', 'DH', 'EH', 'ER', 'EY', 'F', 'G', 'HH', 'IH', 'IY', 'JH',
    'K', 'L', 'M', 'N', 'NG', 'OW', 'OY', 'P', 'R', 'S', 'SH', 'T', 'TH', 'UH', 'UW', 'V', 'W', 'Y', 'Z', 'ZH'];
  var ARPA_IPA = { AA: 'ɑ', AE: 'æ', AH: 'ə', AO: 'ɑ', AW: 'aʊ', AY: 'aɪ', B: 'b', CH: 'ʧ', D: 'd', DH: 'ð', EH: 'ɛ', ER: 'ɝ', EY: 'eɪ',
    F: 'f', G: 'g', HH: 'h', IH: 'ɪ', IY: 'i', JH: 'ʤ', K: 'k', L: 'l', M: 'm', N: 'n', NG: 'ŋ', OW: 'oʊ', OY: 'ɔɪ', P: 'p', R: 'ɹ',
    S: 's', SH: 'ʃ', T: 't', TH: 'θ', UH: 'ʊ', UW: 'u', V: 'v', W: 'w', Y: 'j', Z: 'z', ZH: 'ʃ' };
  // which model phones count as "the expected phone" (accent / weak-form tolerance)
  var ACCEPT = { 'ɑ': ['AA', 'AO'], 'ɾ': ['T', 'D'], 't': ['T'], 'd': ['D'], 'ʃ': ['SH', 'ZH'], 'ə': ['AH', 'IH'], 'ɝ': ['ER'] };
  function acceptIds(ph) {
    var names = ACCEPT[ph];
    if (!names) { names = []; for (var k in ARPA_IPA) if (ARPA_IPA[k] === ph) names.push(k); }
    return names.map(function (n) { return ARPA.indexOf(n); }).filter(function (x) { return x > 0; });
  }
  var GATE = -0.374;          // lapwing gate.json: per-frame CTC log-likelihood below this = probably a different word
  var GOP_OK = -1.0, GOP_BAD = -3.0;   // NOT calibrated (see lab/pron/README.md)
  var PEAK_OK = 0.3, PEAK_MIN = 0.1;
  var WRONG_SCORE = 40;               // score below this also counts as "probably another word"   // highest posterior of the expected phone within its frames

  var st = { engine: null, loading: null, lapwing: null, speako: null };

  function prog(opts, files) {
    return function (p) {
      if (!opts.onProgress || !p) return;
      if (p.status === 'progress' && p.total) {
        files[p.file] = [p.loaded, p.total];
        var l = 0, t = 0; for (var f in files) { l += files[f][0]; t += files[f][1]; }
        opts.onProgress(t ? l / t : 0, '下載模型 ' + Math.round(l / 1048576) + ' / ' + Math.round(t / 1048576) + ' MB');
      } else if (p.status === 'ready') opts.onProgress(1, '模型已載入');
    };
  }

  // fetch with progress + Cache Storage ("study-pron"), so the model downloads only once
  function cachedFetch(url, onp) {
    var cacheP = global.caches ? global.caches.open('study-pron').catch(function () { return null; }) : Promise.resolve(null);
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
              if (onp) onp({ status: 'progress', file: url, loaded: got, total: total || got });
              return pump();
            });
          })();
        }).then(function (buf) {
          if (cache) cache.put(url, new Response(buf.slice(0), { headers: { 'content-type': 'application/octet-stream' } })).catch(function () {});
          return buf;
        });
      });
    });
  }

  function loadLapwing(opts) {
    var files = {}, onp = prog(opts, files), host = opts.host || HF, base = host + ENGINES.lapwing.repo + '/resolve/main/';
    return import(opts.ort || ORT).then(function (ort) {
      ort.env.wasm.numThreads = global.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
      if (opts.ortWasm) ort.env.wasm.wasmPaths = opts.ortWasm;
      return cachedFetch(base + 'model.int8.onnx', onp).then(function (buf) {
        return ort.InferenceSession.create(new Uint8Array(buf), { executionProviders: ['wasm'] });
      }).then(function (sess) {
        if (opts.onProgress) opts.onProgress(1, '模型已載入');
        st.lapwing = { ort: ort, sess: sess };
      });
    });
  }

  function loadSpeako(opts) {
    return import(opts.lib || LIB).then(function (L) {
      if (opts.host && L.env) L.env.remoteHost = opts.host;   // testing / self-hosted mirror
      if (L.env && L.env.backends && L.env.backends.onnx && L.env.backends.onnx.wasm) {
        L.env.backends.onnx.wasm.numThreads = global.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
      }
      return Promise.all([
        L.AutoProcessor.from_pretrained(MODEL),
        L.AutoModelForCTC.from_pretrained(MODEL, { dtype: 'q8', device: 'wasm', progress_callback: prog(opts, {}) }),
        fetch((opts.host || HF) + MODEL + '/resolve/main/vocab.json').then(function (r) { return r.json(); })
      ]);
    }).then(function (r) {
      var id2tok = {}; for (var k in r[2]) id2tok[r[2][k]] = k;
      st.speako = { processor: r[0], model: r[1], id2tok: id2tok };
    });
  }

  function load(opts) {
    opts = opts || {};
    var eng = opts.engine || st.engine || 'lapwing';
    if (!ENGINES[eng]) return Promise.reject(new Error('unknown engine ' + eng));
    st.engine = eng;
    if (st[eng]) return Promise.resolve();
    if (st.loading && st.loading.eng === eng) return st.loading.p;
    var p = (eng === 'lapwing' ? loadLapwing(opts) : loadSpeako(opts)).catch(function (e) { st.loading = null; throw e; });
    st.loading = { eng: eng, p: p };
    return p;
  }

  /* ---------- speako: greedy recognition ---------- */
  function recognizeSpeako(pcm) {
    var m = st.speako;
    return m.processor(pcm).then(function (inputs) { return m.model(inputs); }).then(function (out) {
      var lg = out.logits, dims = lg.dims, T = dims[1], V = dims[2], data = lg.data;
      var phones = [], conf = [], prev = -1, run = null;
      for (var t = 0; t < T; t++) {
        var best = 0, bv = -Infinity, sum = 0, o = t * V, v;
        for (v = 0; v < V; v++) if (data[o + v] > bv) { bv = data[o + v]; best = v; }
        for (v = 0; v < V; v++) sum += Math.exp(data[o + v] - bv);
        var p = 1 / sum, tok = m.id2tok[best];
        if (best !== prev) {
          if (tok && tok !== '[PAD]' && tok !== '[UNK]' && tok !== '|' && tok !== ' ') { run = [p]; phones.push(tok); conf.push(run); }
          else run = null;
        } else if (run) run.push(p);
        prev = best;
      }
      conf = conf.map(function (a) { return Math.round(a.reduce(function (x, y) { return x + y; }, 0) / a.length * 100) / 100; });
      return { phones: phones, conf: conf };
    });
  }

  /* ---------- lapwing: log-probs, greedy, forced alignment, GOP ---------- */
  function lapwingLogProbs(pcm) {
    var L = st.lapwing, feeds = {};
    feeds[L.sess.inputNames[0]] = new L.ort.Tensor('float32', pcm, [1, pcm.length]);
    return L.sess.run(feeds, ['log_probs']).then(function (out) {
      var lp = out.log_probs; return { T: lp.dims[1], V: lp.dims[2], d: lp.data };
    });
  }
  function greedy(lp) {
    var ph = [], prev = -1;
    for (var t = 0; t < lp.T; t++) {
      var b = 0, bv = -Infinity;
      for (var v = 0; v < lp.V; v++) if (lp.d[t * lp.V + v] > bv) { bv = lp.d[t * lp.V + v]; b = v; }
      if (b !== prev && b !== 0) ph.push(ARPA_IPA[ARPA[b]] || ARPA[b]);
      prev = b;
    }
    return ph;
  }
  function lse(a, b) { if (a === -Infinity) return b; if (b === -Infinity) return a; var m = a > b ? a : b; return m + Math.log(Math.exp(a - m) + Math.exp(b - m)); }

  // emission of target k at frame t = log-sum of its accepted ids
  function emis(lp, t, ids) { var o = t * lp.V, e = -Infinity; for (var i = 0; i < ids.length; i++) e = lse(e, lp.d[o + ids[i]]); return e; }

  function forcedAlign(lp, targets) {
    var T = lp.T, K = targets.length, S = 2 * K + 1, NEG = -Infinity;
    var ids = targets.map(acceptIds);
    function em(t, s) { return s % 2 === 0 ? lp.d[t * lp.V] : emis(lp, t, ids[(s - 1) >> 1]); }
    var vit = new Float64Array(S).fill(NEG), fw = new Float64Array(S).fill(NEG), back = [];
    vit[0] = fw[0] = em(0, 0); if (S > 1) { vit[1] = fw[1] = em(0, 1); }
    back.push(new Int32Array(S).fill(-1));
    for (var t = 1; t < T; t++) {
      var nv = new Float64Array(S).fill(NEG), nf = new Float64Array(S).fill(NEG), bk = new Int32Array(S).fill(-1);
      for (var s = 0; s < S; s++) {
        var best = vit[s], bs = s, f = fw[s];
        if (s > 0) { if (vit[s - 1] > best) { best = vit[s - 1]; bs = s - 1; } f = lse(f, fw[s - 1]); }
        if (s > 1 && s % 2 === 1 && targets[(s - 1) >> 1] !== targets[(s - 3) >> 1]) {
          if (vit[s - 2] > best) { best = vit[s - 2]; bs = s - 2; } f = lse(f, fw[s - 2]);
        }
        if (best === NEG) continue;
        var e = em(t, s); nv[s] = best + e; nf[s] = f + e; bk[s] = bs;
      }
      vit = nv; fw = nf; back.push(bk);
    }
    var end = S > 1 && vit[S - 2] > vit[S - 1] ? S - 2 : S - 1;
    var ll = S > 1 ? lse(fw[S - 1], fw[S - 2]) : fw[0];
    var segs = targets.map(function () { return []; }), s2 = end;
    for (var t2 = T - 1; t2 >= 0; t2--) { if (s2 % 2 === 1) segs[(s2 - 1) >> 1].push(t2); s2 = back[t2][s2]; if (s2 < 0) break; }
    return { segs: segs, ll: ll, ids: ids };
  }

  function gopCompare(exp, lp) {
    var heard = greedy(lp);
    if (!exp.length) return { expected: exp, heard: heard, ops: [], score: 0, gate: -Infinity };
    var fa = forcedAlign(lp, exp), ops = [], good = 0;
    exp.forEach(function (ph, k) {
      var fr = fa.segs[k], ids = fa.ids[k], gop = 0, peak = 0, cPeak = 0, cId = 0;
      fr.forEach(function (t) {
        var o = t * lp.V, mx = -Infinity, cm = -Infinity, ca = 0;
        for (var v = 1; v < lp.V; v++) {
          var x = lp.d[o + v];
          if (x > mx) mx = x;
          if (ids.indexOf(v) < 0 && x > cm) { cm = x; ca = v; }
        }
        var e = emis(lp, t, ids);
        gop += Math.min(0, e - mx);
        if (Math.exp(e) > peak) peak = Math.exp(e);
        if (Math.exp(cm) > cPeak) { cPeak = Math.exp(cm); cId = ca; }
      });
      gop = fr.length ? gop / fr.length : -10;
      var got = cId ? ARPA_IPA[ARPA[cId]] : null;
      // ok: the expected phone clearly wins; minor: it is there but weak; otherwise a competitor or nothing
      var op;
      if (gop >= GOP_OK && peak >= PEAK_OK) op = 'ok';
      else if (gop >= GOP_BAD && peak >= PEAK_MIN) op = 'minor';
      else if (cPeak >= PEAK_OK) op = subCost(ph, got) < 0.5 ? 'minor' : 'sub';
      else op = 'del';
      if (op === 'ok' || op === 'minor') good++;
      ops.push({ op: op, exp: ph, got: op === 'del' ? null : (op === 'sub' ? got : ph), gop: Math.round(gop * 100) / 100, peak: Math.round(peak * 100) / 100,
                 hint: hintFor(op, ph, got, k === exp.length - 1) });
    });
    var gate = fa.ll / lp.T, score = Math.round(good / exp.length * 100);
    // gate is per frame, so silence around a short word can hide a wrong word: also use the score.
    // A low gate with a high score usually means extra speech or noise in the recording, not a wrong word.
    return { expected: exp, heard: heard, ops: ops, score: score,
             gate: Math.round(gate * 1000) / 1000, wrongWord: (gate < GATE && score < 70) || !heard.length || score < WRONG_SCORE };
  }

  /* ---------- public ---------- */
  function pcmOf(audio) { return audio instanceof Float32Array ? Promise.resolve(audio) : toPcm16k(audio); }

  function recognize(audio) {
    var t0 = Date.now();
    return load().then(function () { return pcmOf(audio); }).then(function (pcm) {
      if (st.engine === 'speako') return recognizeSpeako(pcm);
      return lapwingLogProbs(pcm).then(function (lp) { return { phones: greedy(lp), conf: [] }; });
    }).then(function (r) { r.ms = Date.now() - t0; return r; });
  }

  function check(audio, ipa) {
    var t0 = Date.now(), shows = [], exp = toPhones(ipa, shows);
    return load().then(function () { return pcmOf(audio); }).then(function (pcm) {
      if (st.engine === 'speako') {
        return recognizeSpeako(pcm).then(function (r) { var res = compare(exp, r.phones); res.conf = r.conf; return res; });
      }
      return lapwingLogProbs(pcm).then(function (lp) { return gopCompare(exp, lp); });
    }).then(function (res) {
      var j = 0;
      res.ops.forEach(function (o) {
        if (o.exp == null) return;
        var sh = shows[j++];
        if (sh) { o.expShow = sh; if (o.hint) o.hint = o.hint.split('/' + disp(o.exp) + '/').join('/' + sh + '/'); }
      });
      res.ms = Date.now() - t0; res.engine = st.engine; return res;
    });
  }

  // has this engine's model been downloaded before? (so it can be loaded without a big download)
  function isCached(eng) {
    eng = eng || st.engine || 'lapwing';
    if (st[eng]) return Promise.resolve(true);
    if (!global.caches) return Promise.resolve(false);
    if (eng === 'lapwing') {
      return global.caches.open('study-pron').then(function (c) { return c.match(HF + ENGINES.lapwing.repo + '/resolve/main/model.int8.onnx'); })
        .then(function (r) { return !!r; }).catch(function () { return false; });
    }
    return global.caches.has('transformers-cache').then(function (has) {
      if (!has) return false;
      return global.caches.open('transformers-cache').then(function (c) { return c.keys(); }).then(function (ks) {
        return ks.some(function (r) { return r.url.indexOf(MODEL) >= 0 && /\.onnx/.test(r.url); });
      });
    }).catch(function () { return false; });
  }

  global.StudyPron = {
    engines: ENGINES,
    isCached: isCached,
    load: load,
    engine: function () { return st.engine; },
    isLoaded: function (eng) { return !!st[eng || st.engine]; },
    check: check,
    recognize: recognize,
    toPhones: toPhones,
    compare: compare
  };
})(typeof window !== 'undefined' ? window : this);

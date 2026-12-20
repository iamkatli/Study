/*
 * shared/pron.js — StudyPron   (EXPERIMENT, branch pron-experiment)
 * Phoneme-level pronunciation check that runs entirely in the browser.
 * Free: the model is downloaded once from Hugging Face, cached on the phone,
 * and run locally with transformers.js (onnxruntime-web, WASM). No paid API.
 *
 * Model: robg/speako-phoneme-recognizer (wav2vec2 XLS-R 300M fine-tuned on
 * TIMIT, int8 ONNX, ~355 MB, Apache-2.0). Output = 39 American-English
 * phonemes (TIMIT set) written in IPA.
 *
 * Usage:  <script src="../shared/pron.js"></script>
 *   StudyPron.load({ onProgress(fraction 0..1, text) })   -> Promise  (downloads/caches the model)
 *       (testing only: opts.lib = transformers.js URL, opts.host = Hugging Face mirror URL ending in /)
 *   StudyPron.isLoaded()
 *   StudyPron.check(audio, ipa)   -> Promise<Result>
 *       audio: Blob (e.g. StudyRecorder result .blob) or Float32Array @16 kHz mono
 *       ipa:   dictionary IPA such as "/ˈkæn.jən/" (Cambridge style, US preferred)
 *   StudyPron.recognize(audio)    -> Promise<{ phones, conf, ms }>   (no comparison)
 *   StudyPron.toPhones(ipa)       -> ["k","æ","n","j","ə","n"]       (dictionary IPA -> model phones)
 *   StudyPron.compare(expected[], heard[]) -> Result (without timing)
 *
 *   Result = {
 *     expected: [...phones], heard: [...phones], conf: [...0..1 per heard phone],
 *     ops: [{ op: "ok"|"minor"|"sub"|"del"|"ins", exp, got, hint }],
 *     score: 0..100,   // share of expected phones said correctly ("minor" counts as correct)
 *     ms: inference time
 *   }
 *
 * Storage: transformers.js keeps the model in Cache Storage "transformers-cache".
 */
(function (global) {
  'use strict';
  var MODEL = 'robg/speako-phoneme-recognizer';
  var LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
  var lib = null, processor = null, model = null, loading = null, id2tok = null;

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
  function toPhones(ipa) {
    var s = String(ipa || '').normalize('NFD').split(/[,;]/)[0];            // first variant only
    s = s.replace(/\([^)]*\)/g, '').replace(/[ᵊʳ]/g, '')                     // optional sounds
         .replace(/[\/\[\].ˈˌ'ːˑ\s\u0329\u0361-]/g, '');                    // stress, length, syllabic marks
    s = s.replace(/t\u032C/g, 't̬').replace(/d\u032C/g, 'd̬');
    var out = [], i = 0;
    outer: while (i < s.length) {
      for (var m = 0; m < MULTI.length; m++) {
        var k = MULTI[m][0];
        if (s.substr(i, k.length) === k) { out.push(MULTI[m][1]); i += k.length; continue outer; }
      }
      var ch = s[i++];
      if (SINGLE[ch]) out.push(SINGLE[ch]);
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

  function hintFor(op, exp, got, isLast) {
    if (op === 'sub') return HINTS[exp + '>' + got] || ('/' + exp + '/ 讀成了 /' + got + '/。');
    if (op === 'del') {
      if (isLast && VOICELESS_FINAL[exp]) return '漏了字尾的 /' + exp + '/：粵語的字尾子音不會完整讀出，英文要輕輕讀出來。';
      return '漏了 /' + exp + '/。';
    }
    if (op === 'ins') {
      if (got === 'ə') return '多了一個 /ə/：子音之間或字尾不要加元音。';
      return '多了 /' + got + '/。';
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

  /* ---------- model ---------- */
  function load(opts) {
    opts = opts || {};
    if (model) return Promise.resolve();
    if (loading) return loading;
    var files = {};
    function prog(p) {
      if (!opts.onProgress || !p) return;
      if (p.status === 'progress' && p.total) {
        files[p.file] = [p.loaded, p.total];
        var l = 0, t = 0; for (var f in files) { l += files[f][0]; t += files[f][1]; }
        opts.onProgress(t ? l / t : 0, '下載模型 ' + Math.round(l / 1048576) + ' / ' + Math.round(t / 1048576) + ' MB');
      } else if (p.status === 'ready') opts.onProgress(1, '模型已載入');
    }
    loading = import(opts.lib || LIB).then(function (L) {
      lib = L;
      if (opts.host && L.env) { L.env.remoteHost = opts.host; }   // testing / self-hosted mirror
      if (L.env && L.env.backends && L.env.backends.onnx && L.env.backends.onnx.wasm) {
        L.env.backends.onnx.wasm.numThreads = global.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
      }
      return Promise.all([
        L.AutoProcessor.from_pretrained(MODEL),
        L.AutoModelForCTC.from_pretrained(MODEL, { dtype: 'q8', device: 'wasm', progress_callback: prog }),
        fetch((opts.host || 'https://huggingface.co/') + MODEL + '/resolve/main/vocab.json').then(function (r) { return r.json(); })
      ]);
    }).then(function (r) {
      processor = r[0]; model = r[1];
      id2tok = {}; for (var k in r[2]) id2tok[r[2][k]] = k;
    }).catch(function (e) { loading = null; throw e; });
    return loading;
  }

  function recognize(audio) {
    var t0 = Date.now();
    return load().then(function () {
      return audio instanceof Float32Array ? audio : toPcm16k(audio);
    }).then(function (pcm) {
      return processor(pcm);
    }).then(function (inputs) {
      return model(inputs);
    }).then(function (out) {
      var lg = out.logits, dims = lg.dims, T = dims[1], V = dims[2], data = lg.data;
      var phones = [], conf = [], prev = -1, run = null;
      for (var t = 0; t < T; t++) {
        var best = 0, bv = -Infinity, sum = 0, o = t * V, v;
        for (v = 0; v < V; v++) if (data[o + v] > bv) { bv = data[o + v]; best = v; }
        for (v = 0; v < V; v++) sum += Math.exp(data[o + v] - bv);
        var p = 1 / sum, tok = id2tok[best];
        if (best !== prev) {
          if (tok && tok !== '[PAD]' && tok !== '[UNK]' && tok !== '|' && tok !== ' ') { run = [p]; phones.push(tok); conf.push(run); }
          else run = null;
        } else if (run) run.push(p);
        prev = best;
      }
      conf = conf.map(function (a) { return Math.round(a.reduce(function (x, y) { return x + y; }, 0) / a.length * 100) / 100; });
      return { phones: phones, conf: conf, ms: Date.now() - t0 };
    });
  }

  function check(audio, ipa) {
    return recognize(audio).then(function (r) {
      var res = compare(toPhones(ipa), r.phones);
      res.conf = r.conf; res.ms = r.ms;
      return res;
    });
  }

  global.StudyPron = {
    load: load,
    isLoaded: function () { return !!model; },
    check: check,
    recognize: recognize,
    toPhones: toPhones,
    compare: compare,
    model: MODEL
  };
})(typeof window !== 'undefined' ? window : this);

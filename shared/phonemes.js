/*
 * shared/phonemes.js — StudyPhonemes
 * A small table of the 39 English phonemes used by shared/pron.js: how to say
 * each one (written for Cantonese speakers), example words, and minimal pairs
 * (two words that differ in one sound, e.g. think / sink) to hear the difference.
 * Plain data, no network, no storage.
 *
 * Usage:  <script src="../shared/phonemes.js"></script>
 *   StudyPhonemes.info(ph)     -> { ph, show, name, how, words: [...] } or null
 *       ph: a phone as shared/pron.js writes it ("θ", "ɹ", "ʤ", "ɝ", ...)
 *       show: the symbol as Cambridge writes it ("/θ/", "/r/", "/dʒ/", "/ɜː/")
 *   StudyPhonemes.pairs(a, b)  -> [["think","sink"], ...]   minimal pairs, a-word first ([] if none)
 *   StudyPhonemes.show(ph)     -> "/r/"
 *   StudyPhonemes.all()        -> every entry, in chart order
 */
(function (global) {
  'use strict';
  // ph, show, name, how, example words
  var T = [
    // vowels
    ['i', 'iː', '長音 ee', '嘴角向兩邊拉，像微笑，舌頭前高，聲音拉長。像粵語「衣」但更長。', ['see', 'eat', 'machine']],
    ['ɪ', 'ɪ', '短音 i', '比 /iː/ 放鬆、短促，嘴巴微開。像粵語「色」的元音。', ['sit', 'big', 'think']],
    ['ɛ', 'e', '短音 e', '嘴巴半開，嘴角稍向兩邊。像粵語「鏡」的元音，但短一點。', ['bed', 'ten', 'very']],
    ['æ', 'æ', '扁口 a', '嘴巴張大、下巴向下，嘴角向兩邊拉。介乎「Ah」和「e」之間。', ['cat', 'bad', 'canyon']],
    ['ɑ', 'ɑː', '長音 ah', '嘴巴張大，舌頭放低向後，像看醫生時「啊」。', ['father', 'hot', 'car']],
    ['ə', 'ə', '弱讀 schwa', '完全放鬆，嘴巴微開，短而輕，像「呃」。英文最常見的弱讀音。', ['about', 'signal', 'sofa']],
    ['ɝ', 'ɜː', '長音 er', '嘴巴半開放鬆，舌頭中間；美式會捲舌。像拉長的「呃」。', ['bird', 'work', 'journal']],
    ['ʊ', 'ʊ', '短音 oo', '嘴唇稍圓，放鬆、短促。', ['book', 'put', 'good']],
    ['u', 'uː', '長音 oo', '嘴唇收圓向前，聲音拉長。像粵語「烏」。', ['food', 'blue', 'two']],
    ['eɪ', 'eɪ', '雙元音 ay', '由 /e/ 滑到 /ɪ/，像英文字母「A」。', ['day', 'make', 'radio']],
    ['aɪ', 'aɪ', '雙元音 eye', '由 /a/ 滑到 /ɪ/，像英文字母「I」。', ['my', 'right', 'time']],
    ['ɔɪ', 'ɔɪ', '雙元音 oy', '由 /ɔ/ 滑到 /ɪ/，像粵語「愛」但開頭圓唇。', ['boy', 'choice', 'noise']],
    ['aʊ', 'aʊ', '雙元音 ow', '由 /a/ 滑到 /ʊ/，嘴唇最後收圓，像粵語「拗」。', ['now', 'house', 'outward']],
    ['oʊ', 'əʊ', '雙元音 oh', '由 /o/（英式 /ə/）滑到 /ʊ/，嘴唇收圓，像英文字母「O」。', ['go', 'home', 'promote']],
    // British centring diphthongs: not model phones (shared/pron.js checks them as ɪ / e / ʊ), used for display only
    ['ɪə', 'ɪə', '雙元音 ear', '由 /ɪ/ 滑到 /ə/，嘴巴由微開到放鬆，英式 near、here。美式讀成 /ɪr/。', ['near', 'here', 'idea']],
    ['eə', 'eə', '雙元音 air', '由 /e/ 滑到 /ə/，英式 hair、care。美式讀成 /er/。', ['hair', 'care', 'where']],
    ['ʊə', 'ʊə', '雙元音 oor', '由 /ʊ/ 滑到 /ə/，英式 tour、pure；很多英國人現在讀成 /ɔː/。', ['tour', 'pure', 'cure']],
    // consonants
    ['p', 'p', 'p', '雙唇合上再爆開，送氣。字尾也要輕輕讀出。', ['pen', 'happy', 'stop']],
    ['b', 'b', 'b', '雙唇合上再爆開，聲帶振動。', ['bed', 'rabbit', 'job']],
    ['t', 't', 't', '舌尖貼上牙齦再放開，送氣。字尾要輕輕讀出，不要吞掉。', ['ten', 'water', 'right']],
    ['d', 'd', 'd', '舌尖貼上牙齦再放開，聲帶振動。', ['day', 'ladder', 'world']],
    ['ɾ', 't', '美式閃音 t', '美式英語元音之間的 t，舌尖輕輕一彈，聽起來像輕的 /d/。', ['water', 'better', 'city']],
    ['k', 'k', 'k', '舌根貼軟顎再放開，送氣。字尾要輕輕讀出。', ['cat', 'take', 'think']],
    ['g', 'ɡ', 'g', '舌根貼軟顎再放開，聲帶振動。', ['go', 'bigger', 'big']],
    ['f', 'f', 'f', '上門牙輕咬下唇，吹氣，聲帶不振動。', ['fan', 'coffee', 'life']],
    ['v', 'v', 'v', '上門牙輕咬下唇，吹氣同時聲帶振動（摸喉嚨有震感）。粵語沒有這個音。', ['very', 'river', 'five']],
    ['θ', 'θ', '無聲 th', '舌尖輕放在上下門牙之間，吹氣，聲帶不振動。粵語沒有這個音。', ['think', 'three', 'bath']],
    ['ð', 'ð', '有聲 th', '舌尖輕放在上下門牙之間，吹氣同時聲帶振動。', ['this', 'mother', 'breathe']],
    ['s', 's', 's', '舌尖接近上牙齦，從中間吹氣，像蛇聲「sss」。', ['see', 'city', 'bus']],
    ['z', 'z', 'z', '和 /s/ 一樣，但聲帶振動，像蜜蜂「zzz」。', ['zoo', 'easy', 'propose']],
    ['ʃ', 'ʃ', 'sh', '嘴唇稍向前突，舌頭比 /s/ 向後，像「噓」。', ['she', 'nation', 'fish']],
    ['ʧ', 'tʃ', 'ch', '舌頭先貼牙齦後面，再放開成 /ʃ/。比粵語「出」更圓唇。', ['chair', 'teacher', 'watch']],
    ['ʤ', 'dʒ', 'j', '和 /tʃ/ 一樣，但聲帶振動。', ['job', 'journal', 'strategy']],
    ['h', 'h', 'h', '輕輕呼氣，像對著鏡子呵氣。', ['hat', 'ahead', 'holistic']],
    ['m', 'm', 'm', '雙唇合上，氣從鼻子出。', ['man', 'summer', 'time']],
    ['n', 'n', 'n', '舌尖貼上牙齦，氣從鼻子出（可以捏鼻子檢查）。不要讀成 /l/。', ['no', 'money', 'canyon']],
    ['ŋ', 'ŋ', 'ng', '舌根貼軟顎，氣從鼻子出，像粵語「冷」「硬」的韻尾。', ['sing', 'think', 'long']],
    ['l', 'l', 'l', '舌尖貼上牙齦，氣從舌頭兩邊出。字尾的 l 舌尖也要碰到牙齦。', ['light', 'yellow', 'world']],
    ['ɹ', 'r', 'r', '舌尖向後捲起但不碰上顎，嘴唇稍圓。不要讀成 /l/ 或 /w/。', ['right', 'very', 'three']],
    ['w', 'w', 'w', '嘴唇收圓向前，然後放開。', ['we', 'away', 'world']],
    ['j', 'j', 'y', '舌頭前部抬高接近上顎，像很短的「衣」。', ['yes', 'canyon', 'music']]
  ];
  var BY = {}, LIST = T.map(function (r) {
    var o = { ph: r[0], show: '/' + r[1] + '/', name: r[2], how: r[3], words: r[4] };
    BY[r[0]] = o; return o;
  });

  // minimal pairs, keyed "a|b" (either order works)
  var P = {
    'θ|s': [['think', 'sink'], ['thick', 'sick'], ['path', 'pass']],
    'θ|f': [['three', 'free'], ['thin', 'fin'], ['thought', 'fought']],
    'θ|t': [['three', 'tree'], ['thank', 'tank'], ['thin', 'tin']],
    'ð|d': [['they', 'day'], ['then', 'den'], ['breathe', 'breed']],
    'ð|z': [['breathe', 'breeze'], ['clothing', 'closing']],
    'v|w': [['vest', 'west'], ['vine', 'wine'], ['very', 'wary']],
    'v|f': [['van', 'fan'], ['vine', 'fine'], ['save', 'safe']],
    'v|b': [['very', 'berry'], ['vote', 'boat'], ['vest', 'best']],
    'z|s': [['zip', 'sip'], ['eyes', 'ice'], ['prize', 'price']],
    'ʃ|s': [['she', 'see'], ['shell', 'sell'], ['ship', 'sip']],
    'ʤ|ʧ': [['jeep', 'cheap'], ['joke', 'choke'], ['ridge', 'rich']],
    'ʤ|z': [['jealous', 'zealous'], ['jest', 'zest']],
    'ɹ|l': [['right', 'light'], ['rice', 'lice'], ['road', 'load']],
    'ɹ|w': [['right', 'white'], ['red', 'wed'], ['ring', 'wing']],
    'l|n': [['light', 'night'], ['line', 'nine'], ['low', 'no']],
    'n|ŋ': [['sin', 'sing'], ['thin', 'thing'], ['ban', 'bang']],
    'æ|ɛ': [['bad', 'bed'], ['man', 'men'], ['sat', 'set']],
    'i|ɪ': [['sheep', 'ship'], ['leave', 'live'], ['seat', 'sit']],
    'u|ʊ': [['pool', 'pull'], ['fool', 'full'], ['Luke', 'look']],
    'eɪ|ɛ': [['late', 'let'], ['main', 'men'], ['taste', 'test']],
    'oʊ|ɑ': [['coat', 'cot'], ['road', 'rod'], ['note', 'not']],
    'ɝ|ɑ': [['bird', 'bard'], ['heard', 'hard'], ['firm', 'farm']],
    'ɝ|ɛ': [['bird', 'bed'], ['word', 'wed'], ['hurt', 'head']],
    'æ|ɑ': [['cat', 'cot'], ['hat', 'hot'], ['map', 'mop']],
    'k|g': [['back', 'bag'], ['coat', 'goat'], ['pick', 'pig']],
    't|d': [['bet', 'bed'], ['ten', 'den'], ['write', 'ride']],
    'p|b': [['pear', 'bear'], ['cap', 'cab'], ['pie', 'buy']],
    'ʧ|ʃ': [['chair', 'share'], ['cheap', 'sheep'], ['watch', 'wash']],
    'aɪ|ɪ': [['bite', 'bit'], ['fine', 'fin'], ['ride', 'rid']],
    'n|m': [['nine', 'mine'], ['sun', 'sum'], ['night', 'might']],
    't|k': [['tea', 'key'], ['bat', 'back'], ['light', 'like']]
  };

  function pairs(a, b) {
    if (P[a + '|' + b]) return P[a + '|' + b];
    if (P[b + '|' + a]) return P[b + '|' + a].map(function (x) { return [x[1], x[0]]; });
    return [];
  }

  global.StudyPhonemes = {
    info: function (ph) { return BY[ph] || null; },
    show: function (ph) { return BY[ph] ? BY[ph].show : '/' + ph + '/'; },
    pairs: pairs,
    all: function () { return LIST.slice(); }
  };
})(typeof window !== 'undefined' ? window : this);

/*
 * shared/pron-ui.js — StudyPronUI
 * Shows a StudyPron.check() result: score, one box per expected phone
 * (green ok / yellow minor / red wrong or missing / dashed extra), hints,
 * and for each mistake a comparison card (how to say both sounds + minimal
 * pairs to listen to). Needs shared/phonemes.js for the cards; works without it.
 *
 * Usage:  <script src="../shared/phonemes.js"></script>
 *         <script src="../shared/pron-ui.js"></script>
 *   StudyPronUI.render(element, result, { say(text) })
 *       say: called when a 🔊 word button is tapped (e.g. StudySpeech.speak)
 *   StudyPronUI.show(ph) -> Cambridge-style symbol without slashes ("ɹ" -> "r")
 *
 * Styles are injected once and scoped to .spui. Colours use the page's CSS
 * variables when present (--line, --bg, --mute, --ok), with fallbacks.
 */
(function (global) {
  'use strict';
  var CSS = [
    '.spui{margin-top:10px}',
    '.spui .top{display:flex;align-items:baseline;justify-content:space-between;gap:8px}',
    '.spui .score{font-size:24px;font-weight:700}',
    '.spui .meta{font-size:12px;color:var(--mute,#678)}',
    '.spui .phs{margin-top:6px}',
    '.spui .ph{display:inline-flex;flex-direction:column;align-items:center;margin:3px;padding:4px 7px;border-radius:8px;border:1px solid var(--line,#ccd);min-width:34px}',
    '.spui .ph b{font-size:19px}.spui .ph small{font-size:12px;color:var(--mute,#678)}',
    '.spui .ph.ok{border-color:var(--ok,#1f9d6b)}.spui .ph.minor{border-color:#d99a00}',
    '.spui .ph.sub,.spui .ph.del{border-color:#e0445c;background:color-mix(in srgb,#e0445c 12%,transparent)}',
    '.spui .ph.ins{border-style:dashed;border-color:#e0445c}',
    '.spui .warn{color:#e0445c;margin:8px 0 0}',
    '.spui ul{padding-left:18px;margin:8px 0 0}.spui li{margin:4px 0}',
    '.spui .legend{font-size:12px;color:var(--mute,#678);margin:4px 0 0}',
    '.spui .cmp{border:1px solid var(--line,#ccd);border-radius:12px;padding:10px;margin:10px 0}',
    '.spui .two{display:flex;gap:8px}.spui .two>div{flex:1;border-radius:10px;padding:8px;background:var(--bg,transparent)}',
    '.spui .two>.exp{border:1px solid var(--ok,#1f9d6b)}.spui .two>.got{border:1px solid #e0445c}',
    '.spui .sym{font-size:22px;font-weight:700}.spui .how{font-size:13px;margin-top:4px}',
    '.spui .vs{font-size:12px;color:var(--mute,#678);margin-top:8px}',
    '.spui .say{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}',
    '.spui .say button{flex:1 1 40%;padding:8px 10px;border-radius:10px;border:1px solid var(--line,#ccd);background:transparent;color:inherit;font:inherit;cursor:pointer}'
  ].join('\n');
  var injected = false;
  function inject() {
    if (injected || !global.document) return;
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); injected = true;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function P() { return global.StudyPhonemes || null; }
  function show(ph) { return P() ? P().show(ph).slice(1, -1) : ph; }

  function side(ph, cls, label, sym) {
    var i = P() && (sym && P().info(sym) || P().info(ph));
    if (!i) return '<div class="' + cls + '"><b>' + label + '</b><div class="sym">/' + esc(sym || ph) + '/</div></div>';
    return '<div class="' + cls + '"><b>' + label + '</b><div class="sym">' + esc(i.show) + '</div><div class="how">' + esc(i.how) + '</div></div>';
  }
  function sayBtns(words) {
    return '<div class="say">' + words.map(function (w) { return '<button type="button" data-spui-say="' + esc(w) + '">🔊 ' + esc(w) + '</button>'; }).join('') + '</div>';
  }
  function card(o) {
    var a = o.exp, b = o.op === 'sub' ? o.got : null;
    var h = '<div class="cmp"><div class="two">' + side(a, 'exp', '應讀', o.expShow) + (b ? side(b, 'got', '你讀成') : '') + '</div>';
    var pr = b && P() ? P().pairs(a, b) : [];
    if (pr.length) {
      h += '<div class="vs">只差一個音的字，輪流聽聽分別（左邊是 ' + esc(show(a)) + '，右邊是 ' + esc(show(b)) + '）：</div>';
      h += pr.map(function (p) { return sayBtns(p); }).join('');
    } else {
      var ia = P() && (o.expShow && P().info(o.expShow) || P().info(a)), ib = b && P() && P().info(b);
      if (ia) h += '<div class="vs">有 ' + esc(o.expShow || show(a)) + ' 的字：</div>' + sayBtns(ia.words);
      if (ib) h += '<div class="vs">有 ' + esc(show(b)) + ' 的字：</div>' + sayBtns(ib.words);
    }
    return h + '</div>';
  }

  function render(el, res, opts) {
    opts = opts || {};
    inject();
    var h = '<div class="spui"><div class="top"><span class="score">' + res.score + ' 分</span>' +
      '<span class="meta">分析 ' + (res.ms / 1000).toFixed(1) + ' 秒</span></div>';
    if (res.wrongWord) h += '<p class="warn">聽起來不太像這個字，可能讀了另一個字，或錄音不清楚。</p>';
    h += '<div class="phs">' + res.ops.map(function (o) {
      return '<span class="ph ' + o.op + '"><b>' + esc(o.exp ? (o.expShow || show(o.exp)) : '＋') + '</b><small>' + esc(o.got ? show(o.got) : '—') + '</small></span>';
    }).join('') + '</div>';
    h += '<p class="legend">上排：應讀的音；下排：聽到的音。綠＝正確，黃＝輕微，紅＝讀錯或漏讀。</p>';
    var errs = res.ops.filter(function (o) { return o.op === 'sub' || o.op === 'del' || o.op === 'ins'; });
    h += '<ul>' + (errs.length ? errs.map(function (o) { return '<li>' + esc(o.hint) + '</li>'; }).join('') : '<li>沒有發現明顯錯誤 👍</li>') + '</ul>';
    h += res.ops.filter(function (o) { return o.op === 'sub' || o.op === 'del'; }).map(card).join('');
    h += '</div>';
    el.innerHTML = h;
    el.onclick = function (e) {
      var b = e.target.closest && e.target.closest('[data-spui-say]');
      if (b && opts.say) { e.stopPropagation(); opts.say(b.getAttribute('data-spui-say')); }
    };
  }

  global.StudyPronUI = { render: render, show: show };
})(typeof window !== 'undefined' ? window : this);

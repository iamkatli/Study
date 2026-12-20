/* PTE 練習室 — phase 1: reading & listening objective tasks; phase 2: writing (SWT, WE, SST).
   Data: an imported bank.json (tools/merge.py) kept in IndexedDB 'pte'; otherwise sample/bank.json.
   Progress: append-only events behind Store (swap Store's internals later for sync). */
{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const normW = w => String(w).toLowerCase().replace(/[’‘`]/g, "'").replace(/[^a-z0-9'-]/g, '').replace(/^'+|'+$/g, '');
const READY_MODES = new Set(['blanks_select', 'blanks_bank', 'blanks_type', 'order', 'choice_single', 'choice_multi', 'highlight', 'dictation', 'write']);
const LISTENING = new Set(['FIBL', 'HIW', 'WFD', 'LMCM', 'LMCS', 'HCS', 'SMW', 'SST', 'RS', 'RL', 'ASQ']);
const SECTION_ZH = { reading: '閱讀', listening: '聽力', speaking: '口語', writing: '寫作' };
const SECTION_ORDER = ['reading', 'listening', 'speaking', 'writing'];

/* ------------------------------------------------------------------ Store (progress) */
const Store = (() => {
  const K = 'pte.v1.events', DK = 'pte.v1.device', SK = 'pte.v1.settings', DRK = 'pte.v1.drafts';
  let ok = true;
  const rd = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { ok = false; return null; } };
  const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { ok = false; } };
  let events = rd(K) || [];
  const settings = Object.assign({ rate: 1, latestOnly: false, newOnly: false, showIncomplete: false }, rd(SK) || {});
  let dev = rd(DK); if (!dev) { dev = Math.random().toString(36).slice(2, 8); wr(DK, dev); }
  let cache = null;
  function add(ev) {
    ev.id = dev + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    ev.t = Date.now(); ev.dev = dev;
    events.push(ev); wr(K, events); cache = null;
    return ev;
  }
  function state() {
    if (cache) return cache;
    const last = {}, tries = {}, stars = {}, byUid = {};
    for (const e of events) {
      if (e.type === 'attempt') { last[e.uid] = e; tries[e.uid] = (tries[e.uid] || 0) + 1; (byUid[e.uid] ||= []).push(e); }
      else if (e.type === 'star') stars[e.uid] = !!e.on;
    }
    return cache = { last, tries, stars, byUid };
  }
  return {
    saveAttempt: (uid, task, score, max, extra) => add(Object.assign({}, extra, { type: 'attempt', uid, task, score, max })),
    // unsent writing answers, one per question, so a reload or a slip of the finger loses nothing
    draft: uid => (rd(DRK) || {})[uid] || '',
    setDraft(uid, text) {
      const d = rd(DRK) || {};
      if (text.trim()) d[uid] = text; else delete d[uid];
      const keys = Object.keys(d); if (keys.length > 30) delete d[keys[0]];
      wr(DRK, d);
    },
    setStar: (uid, on) => add({ type: 'star', uid, on }),
    state,
    settings: () => settings,
    saveSettings(p) { Object.assign(settings, p); wr(SK, settings); },
    exportData: () => ({ format: 'pte-progress', version: 1, exported: new Date().toISOString(), events }),
    importData(obj) {
      if (!obj || obj.format !== 'pte-progress' || !Array.isArray(obj.events)) throw new Error('format');
      const have = new Set(events.map(e => e.id)); let n = 0;
      for (const e of obj.events) if (e && e.id && !have.has(e.id) && (e.type === 'attempt' || e.type === 'star')) { events.push(e); n++; }
      events.sort((a, b) => a.t - b.t); wr(K, events); cache = null; return n;
    },
    persistent: () => ok,
    count: () => events.length,
  };
})();

/* ------------------------------------------------------------------ Voice */
const Voice = (() => {
  let tts = null, playing = false, listeners = [], tok = 0;
  (async () => { try { tts = await window.claude?.use?.('tts'); } catch (e) { tts = null; } })();
  const set = v => { playing = v; listeners.forEach(f => f(v)); };
  function chunks(text) {
    const parts = text.match(/[^.!?]+[.!?]+["'”’)\]]*\s*|[^.!?]+$/g) || [text];
    const out = []; let cur = '';
    for (const p of parts) { if ((cur + p).length > 900 && cur) { out.push(cur.trim()); cur = p; } else cur += p; }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  function stop() { tok++; try { tts?.stop(); } catch (e) {} try { speechSynthesis.cancel(); } catch (e) {} set(false); }
  async function speak(text) {
    stop(); const my = ++tok; set(true);
    const rate = Store.settings().rate;
    try {
      if (tts) {
        await tts.speak(chunks(text).map(t => ({ text: t, rate, language: 'en' })));
      } else if ('speechSynthesis' in window) {
        const vs = speechSynthesis.getVoices();
        const voice = vs.find(v => /en-(AU|GB)/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang));
        for (const c of chunks(text)) {
          if (my !== tok || !playing) break;
          await new Promise((res, rej) => {
            const u = new SpeechSynthesisUtterance(c);
            u.lang = voice?.lang || 'en-GB'; if (voice) u.voice = voice; u.rate = rate;
            u.onend = res; u.onerror = rej; speechSynthesis.speak(u);
          });
        }
      } else throw { code: 'none' };
    } catch (e) { if (e && e.code === 'none') { set(false); return false; } }
    if (my === tok) set(false); return true;
  }
  return { speak, stop, onChange: f => listeners.push(f), available: () => !!tts || 'speechSynthesis' in window, isPlaying: () => playing };
})();

/* ------------------------------------------------------------------ data + app state */
let META, Q = [], BY_UID = {}, TASK = {};   // filled by useBank()
const S = { view: 'home', task: null, uids: [], idx: 0, filter: 'all', search: '' };

/* ------------------------------------------------------------------ Bank: imported bank in IndexedDB, else the sample */
// IndexedDB 'pte': v1 store 'kv' (the bank), v2 adds 'photos' (handwriting photos keyed by attempt event id)
const idbOpen = () => new Promise((res, rej) => {
  const r = indexedDB.open('pte', 2);
  r.onupgradeneeded = () => { const db = r.result;
    if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos'); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const idbTx = async (st, mode, f) => { const db = await idbOpen(); return new Promise((res, rej) => {
  const t = db.transaction(st, mode), req = f(t.objectStore(st));
  t.oncomplete = () => res(req?.result); t.onerror = () => rej(t.error); }); };
const Photos = {
  put: (id, blob) => idbTx('photos', 'readwrite', s => s.put(blob, id)),
  async get(id) { try { return await idbTx('photos', 'readonly', s => s.get(id)); } catch (e) { return null; } },
};
const Bank = (() => {
  const ST = 'kv', KEY = 'bank';
  const tx = (mode, f) => idbTx(ST, mode, f);
  const KEEP = ['uid', 'task', 'bank_id', 'title', 'aliases', 'flags', 'content', 'answer', 'notes', 'explanation', 'in_latest', 'first_seen', 'last_seen'];
  // accept a bank.json made by tools/merge.py (schema v1); keep only what the app uses
  function normalize(b, origin) {
    if (!b || b.schema_version !== 1 || !Array.isArray(b.questions) || !Array.isArray(b.task_types)) throw new Error('format');
    return {
      origin, imported_at: origin === 'imported' ? new Date().toISOString() : null,
      meta: { latest_source: b.latest_source, updated_at: b.updated_at, task_types: b.task_types,
              sources: (b.sources || []).map(x => ({ id: x.id, period: x.period, file: x.file })) },
      questions: b.questions.map(q => Object.fromEntries(KEEP.map(k => [k, q[k] ?? null]))),
    };
  }
  return {
    async saved() { try { return await tx('readonly', s => s.get(KEY)) || null; } catch (e) { return null; } },
    async save(b) { await tx('readwrite', s => s.put(b, KEY)); },
    async clear() { try { await tx('readwrite', s => s.delete(KEY)); } catch (e) {} },
    normalize,
  };
})();
let BANK = null;   // { origin: 'sample'|'imported', imported_at, meta, questions }

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.status);
  const reader = res.body?.getReader();
  if (!reader) return res.text();
  const dec = new TextDecoder(); let got = 0, text = '';
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    got += value.length; text += dec.decode(value, { stream: true });
    const el = $('#loadp'); if (el) el.textContent = (got / 1048576).toFixed(1) + ' MB';
  }
  return text + dec.decode();
}
function useBank(b) {
  BANK = b; META = b.meta; Q = b.questions; TASK = {}; BY_UID = {};
  for (const t of META.task_types) TASK[t.code] = t;
  for (const q of Q) BY_UID[q.uid] = q;
}
async function load() {
  const saved = await Bank.saved();
  useBank(saved || Bank.normalize(JSON.parse(await fetchText('sample/bank.json')), 'sample'));
}
async function importBank(file) {
  const msg = $('#qmsg'); msg.textContent = '讀取中…';
  let b;
  try { b = Bank.normalize(JSON.parse(await file.text()), 'imported'); }
  catch (e) { msg.textContent = '匯入失敗：這不是題庫檔案（需要 merge.py 產生的 bank.json）。'; return; }
  try { await Bank.save(b); }
  catch (e) { useBank(b); renderHome(); $('#qmsg').textContent = '已載入，但這個瀏覽器不能保存題庫，關閉頁面後要重新匯入。'; return; }
  useBank(b); renderHome();
  $('#qmsg').textContent = `匯入完成：${b.questions.length} 題。之前的作答紀錄都保留。`;
}

const isIncomplete = q => (q.flags || []).includes('incomplete');
const isNew = q => (q.flags || []).some(f => f === 'new_prediction' || f === 'new_question');
const ready = code => READY_MODES.has(TASK[code]?.answer_mode);
function visible(q) {
  const st = Store.settings();
  if (st.latestOnly && !q.in_latest) return false;
  if (st.newOnly && !isNew(q)) return false;
  if (!st.showIncomplete && isIncomplete(q)) return false;
  return true;
}
function status(uid) {
  const a = Store.state().last[uid];
  if (!a) return null;
  return a.score >= a.max ? 'ok' : 'bad';
}
function label(q) {
  const c = q.content || {};
  const t = q.title || c.text || c.question || '';
  if (t) return t;
  const body = c.passage || c.transcript || (c.paragraphs || [])[0] || q.notes || '';
  return body.replace(/\{\{\d+\}\}|\[\[\d+\]\]/g, '___').split(/\s+/).slice(0, 10).join(' ') + '…';
}

/* ------------------------------------------------------------------ header */
function header({ title, back, count, star }) {
  $('#ttl').textContent = title;
  $('#back').hidden = !back;
  $('#cnt').textContent = count || '';
  const s = $('#star'); s.hidden = !star;
  if (star) { const on = !!Store.state().stars[star]; s.textContent = on ? '★' : '☆'; s.classList.toggle('on', on); s.dataset.uid = star; }
}

/* ------------------------------------------------------------------ home */
function renderHome() {
  S.view = 'home'; Voice.stop(); snap();
  header({ title: 'PTE 練習室' });
  const st = Store.settings(), state = Store.state();
  const pool = Q.filter(q => ready(q.task));
  const done = pool.filter(q => state.last[q.uid]);
  let sc = 0, mx = 0; done.forEach(q => { sc += state.last[q.uid].score; mx += state.last[q.uid].max; });
  const wrong = done.filter(q => status(q.uid) === 'bad').length;
  const starred = Object.values(state.stars).filter(Boolean).length;
  const src = META.sources[META.sources.length - 1];
  const chip = (k, txt) => `<button class="chipf" data-set="${k}" aria-pressed="${!!st[k]}">${txt}</button>`;
  let html = `<section class="hero"><div class="wrap">
    <h2>今天練哪一題？</h2>
    <p>${BANK.origin === 'sample' ? `目前是樣本題目（${Q.length} 題）· 請在下方匯入完整題庫` : `題庫 ${Q.length} 題 · 最新來源 ${esc(src?.period || '')}`}</p>
    <div class="kpis">
      <div class="kpi"><b>${done.length}</b><span>已做題目</span></div>
      <div class="kpi"><b>${mx ? Math.round(sc / mx * 100) + '%' : '–'}</b><span>得分率</span></div>
      <div class="kpi"><b>${wrong}</b><span>錯題</span></div>
    </div>
    <div class="quick">
      <button class="btn" data-go="WRONG" ${wrong ? '' : 'disabled'}>錯題本 (${wrong})</button>
      <button class="btn" data-go="STAR" ${starred ? '' : 'disabled'}>收藏 (${starred})</button>
    </div></div></section>
  <div class="wrap"><div class="filters">
    ${chip('latestOnly', '只看最新一期')}${chip('newOnly', '只看新題／新預測')}${chip('showIncomplete', '顯示不完整題目')}
  </div>`;
  for (const sec of SECTION_ORDER) {
    const types = META.task_types.filter(t => t.section === sec);
    if (!types.length) continue;
    const anyReady = types.some(t => ready(t.code));
    html += `<h2 class="sec-h">${SECTION_ZH[sec] || esc(sec)}${anyReady ? '' : ' <small>下一階段推出</small>'}</h2><div class="tasks">`;
    for (const t of types) {
      const qs = Q.filter(q => q.task === t.code && visible(q));
      const all = Q.filter(q => q.task === t.code);
      if (!all.length) continue;
      if (!ready(t.code)) {
        html += `<button class="task" disabled><b>${esc(t.name_zh)}</b><span class="num"><strong>${all.length}</strong>題</span><span class="en">${esc(t.name)} · <span class="soon">即將推出</span></span></button>`;
        continue;
      }
      const d = qs.filter(q => state.last[q.uid]);
      const okN = d.filter(q => status(q.uid) === 'ok').length;
      const pct = qs.length ? Math.round(d.length / qs.length * 100) : 0;
      html += `<button class="task" data-go="${esc(t.code)}" ${qs.length ? '' : 'disabled'}>
        <b>${esc(t.name_zh)}</b><span class="num"><strong>${d.length}/${qs.length}</strong>${d.length ? '全對 ' + okN : '未開始'}</span>
        <span class="en">${esc(t.name)}</span><span class="bar"><i style="width:${pct}%"></i></span></button>`;
    }
    html += `</div>`;
  }
  const imp = BANK.origin === 'imported';
  html += `<section class="backup"><h3>題庫</h3>
    <div class="mute">${imp ? `已匯入 ${Q.length} 題，來源 ${esc(META.sources.map(x => x.period).join('、'))}，匯入於 ${esc(new Date(BANK.imported_at).toLocaleDateString())}。新一期題庫合併後，再匯入一次就會更新。`
      : '現在顯示的是自編樣本題目。選擇用 merge.py 產生的 bank.json 匯入完整題庫，題庫只會存在這部裝置。'}</div>
    <div class="row"><label class="btn ${imp ? 'sec' : 'pri'}">${imp ? '匯入新題庫' : '匯入題庫'}<input type="file" id="impBank" accept=".json,application/json" hidden></label>
    ${imp ? '<button class="btn sec" id="delBank">刪除題庫，改回樣本</button>' : ''}</div>
    <div id="qmsg" class="mute" style="margin-top:8px"></div></section>
  <section class="backup"><h3>紀錄備份</h3>
    <div class="mute">${Store.persistent() ? '作答紀錄只存在這部裝置的瀏覽器。清除瀏覽器資料、或長時間沒打開，紀錄都可能被刪掉，建議定期匯出備份。' : '這個瀏覽器不能保存紀錄，關閉頁面後紀錄會消失。請定期匯出。'}</div>
    <div class="row"><button class="btn sec" id="exp">匯出紀錄</button>
    <label class="btn sec">匯入紀錄<input type="file" id="imp" accept=".json,application/json" hidden></label></div>
    <div id="bmsg" class="mute" style="margin-top:8px"></div></section>
    <p class="foot">不完整的題目預設隱藏；聽力題用語音朗讀文字稿代替原音檔。手寫相片不包括在匯出紀錄裡。</p></div>`;
  $('#app').innerHTML = html;
  window.scrollTo(0, 0);
}

/* ------------------------------------------------------------------ list */
function listFor(code) {
  const state = Store.state();
  if (code === 'WRONG') return Q.filter(q => ready(q.task) && status(q.uid) === 'bad');
  if (code === 'STAR') return Q.filter(q => ready(q.task) && state.stars[q.uid]);
  return Q.filter(q => q.task === code && visible(q));
}
function renderList(code) {
  if (S.task !== code) { S.filter = 'all'; S.search = ''; }
  S.view = 'list'; S.task = code; Voice.stop(); snap();
  const title = code === 'WRONG' ? '錯題本' : code === 'STAR' ? '收藏' : TASK[code].name_zh;
  header({ title, back: true });
  const tabs = /^(WRONG|STAR)$/.test(code) ? [] : [['all', '全部'], ['todo', '未做'], ['bad', '錯題'], ['star', '收藏']];
  $('#app').innerHTML = `<div class="wrap"><div class="lhead">
    <input class="search" id="q" type="search" placeholder="搜尋標題、題號或內容" value="${esc(S.search)}" autocomplete="off">
    ${tabs.length ? `<div class="filters" style="padding:0">${tabs.map(([k, t]) => `<button class="chipf" data-filter="${k}" aria-pressed="${S.filter === k}">${t}</button>`).join('')}</div>` : ''}
    <div class="lbtns"><button class="btn pri" id="startSeq">按順序開始</button><button class="btn sec" id="startRnd">隨機開始</button></div>
  </div><div class="rows" id="rows"></div></div>`;
  drawRows();
  window.scrollTo(0, 0);
}
function filteredList() {
  const state = Store.state();
  let qs = listFor(S.task);
  if (S.filter === 'todo') qs = qs.filter(q => !state.last[q.uid]);
  if (S.filter === 'bad') qs = qs.filter(q => status(q.uid) === 'bad');
  if (S.filter === 'star') qs = qs.filter(q => state.stars[q.uid]);
  const s = S.search.trim().toLowerCase();
  if (s) qs = qs.filter(q => String(q.bank_id) === s.replace('#', '') || JSON.stringify([q.title, q.content, q.aliases]).toLowerCase().includes(s));
  return qs;
}
function drawRows() {
  const qs = filteredList();
  $('#startSeq').disabled = $('#startRnd').disabled = !qs.length;
  if (!qs.length) { $('#rows').innerHTML = `<div class="empty">沒有符合的題目</div>`; return; }
  $('#rows').innerHTML = qs.map((q, i) => {
    const s = status(q.uid);
    const pill = s === 'ok' ? '<span class="pill ok">全對</span>' : s === 'bad' ? '<span class="pill bad">錯</span>' : isNew(q) ? '<span class="pill new">新</span>' : '';
    const pre = S.task === 'WRONG' || S.task === 'STAR' ? esc(q.task) + ' ' : '';
    return `<button class="qrow" data-i="${i}"><span class="id">${pre}#${esc(q.bank_id ?? '')}</span><span class="t">${esc(label(q))}</span>${pill}</button>`;
  }).join('');
}

/* ------------------------------------------------------------------ practice */
let CUR = null;   // { q, r (renderer), done }
function start(uids, idx) { S.uids = uids; S.idx = idx; renderPractice(); }
function renderPractice() {
  const q = BY_UID[S.uids[S.idx]];
  if (!q) return renderHome();
  S.view = 'practice'; Voice.stop(); snap();
  const t = TASK[q.task];
  header({ title: t.name_zh, back: true, count: `${S.idx + 1} / ${S.uids.length}`, star: q.uid });
  const r = isIncomplete(q) || !RENDER[t.answer_mode] ? notesRenderer(q) : RENDER[t.answer_mode](q);
  CUR = { q, r, done: false };
  const tags = [q.bank_id ? '#' + q.bank_id : '', isNew(q) ? '新' : '', ...(q.aliases || [])].filter(Boolean);
  const tries = Store.state().tries[q.uid] || 0;
  const audio = r.audio ? `<div class="play"><button class="btn pri" id="playBtn">▶ 播放</button>
      <select id="rate" aria-label="語速">${[0.8, 0.9, 1, 1.1, 1.2].map(v => `<option value="${v}" ${v == Store.settings().rate ? 'selected' : ''}>語速 ${v}×</option>`).join('')}</select>
      <span class="mute" id="plays"></span></div>` : '';
  $('#app').innerHTML = `<div class="wrap prac">
    <div class="meta">${tags.map(esc).join(' · ')}${tries ? ` · 已做 ${tries} 次` : ''}</div>
    ${q.title && !['RS', 'WFD', 'ASQ'].includes(q.task) ? `<h2 class="qtitle">${esc(q.title)}</h2>` : ''}
    ${audio}
    <div id="qbody">${r.html}</div>
    <div id="after"></div>
  </div>
  <div class="act"><div class="wrap" id="actbar"></div></div>`;
  r.mount?.($('#qbody'));
  if (r.audio && !Voice.available()) $('#plays').textContent = '這個瀏覽器不支援朗讀';
  CUR.plays = 0;
  actions();
  window.scrollTo(0, 0);
}
function actions() {
  const last = S.idx >= S.uids.length - 1;
  if (!CUR.r.check) {
    $('#actbar').innerHTML = `<button class="btn sec" id="prevQ" ${S.idx ? '' : 'disabled'}>上一題</button><button class="btn pri" id="nextQ" ${last ? 'disabled' : ''}>下一題 →</button>`;
  } else if (!CUR.done) {
    $('#actbar').innerHTML = `<button class="btn sec" id="skipQ" ${last ? 'disabled' : ''}>跳過</button><button class="btn pri" id="submit">提交答案</button>`;
  } else {
    $('#actbar').innerHTML = `<button class="btn sec" id="redo">重做</button><button class="btn pri" id="nextQ" ${last ? 'disabled' : ''}>${last ? '已是最後一題' : '下一題 →'}</button>`;
  }
}
function submit() {
  const { q, r } = CUR;
  const { score, max, extra, banner } = r.check($('#qbody'));
  CUR.done = true; Voice.stop();
  const ev = Store.saveAttempt(q.uid, q.task, score, max, extra);
  r.saved?.(ev);
  const full = score >= max;
  let html = banner || `<div class="result ${full ? 'ok' : 'bad'}">得分 ${score} / ${max}${full ? ' · 全對' : ''}</div>`;
  if (r.reveal) html += r.reveal();
  if (q.notes) html += `<details class="more"><summary>要點</summary><div class="body">${esc(q.notes)}</div></details>`;
  if (q.explanation) html += `<details class="more"><summary>解析</summary><div class="body">${esc(q.explanation)}</div></details>`;
  $('#after').innerHTML = html;
  actions();
  $('#after').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/* ------------------------------------------------------------------ renderers
   each returns { html, mount(root)?, check(root)->{score,max}?, reveal()->html?, audio?: text } */
const fillBlanks = (text, blanks) => text.replace(/\{\{(\d+)\}\}/g, (_, n) => blanks[n - 1]?.answer || '');
const splitBlanks = (text, f) => text.split(/\{\{(\d+)\}\}/).map((p, i) => i % 2 ? f(+p - 1) : esc(p)).join('');
const mark = (el, ok, ans) => {
  el.classList.add(ok ? 'ok-m' : 'bad-m');
  if (!ok) el.insertAdjacentHTML('afterend', `<span class="fix">→ ${esc(ans)}</span>`);
};

function notesRenderer(q) {
  const c = q.content || {};
  const body = c.text || c.passage || c.transcript || c.question || '';
  return { html: `<div class="card"><p class="mute" style="margin-top:0">這一題的原始資料不完整，只能當作複習筆記。</p>
    ${q.notes ? `<div class="notes">${esc(q.notes)}</div>` : ''}${body ? `<p>${esc(body.replace(/\{\{\d+\}\}|\[\[\d+\]\]/g, '___'))}</p>` : ''}</div>` };
}

const RENDER = {
  blanks_select(q) {   // FIBRW
    const B = q.content.blanks;
    return {
      html: `<div class="card passage">${splitBlanks(q.content.passage, i =>
        `<select class="bl" data-i="${i}" aria-label="空格 ${i + 1}"><option value="">（${i + 1}）</option>${(B[i]?.options || []).map(o => `<option>${esc(o)}</option>`).join('')}</select>`)}</div>`,
      check(root) {
        let s = 0;
        root.querySelectorAll('select.bl').forEach(el => { const b = B[el.dataset.i]; const ok = el.value === b.answer; s += ok; mark(el, ok, b.answer); el.disabled = true; });
        return { score: s, max: B.length };
      },
    };
  },

  blanks_bank(q) {     // FIBR: tap a blank, then tap a word (or word first)
    const B = q.content.blanks, words = shuffle(q.content.word_bank);
    const fill = new Array(B.length).fill(null); let cur = 0, locked = false;
    return {
      html: `<div class="card passage">${splitBlanks(q.content.passage, i => `<button class="slot" data-i="${i}" aria-label="空格 ${i + 1}"></button>`)}</div>
        <div class="bank">${words.map((w, i) => `<button class="wchip" data-w="${i}">${esc(w)}</button>`).join('')}</div>`,
      mount(root) {
        const draw = () => {
          root.querySelectorAll('.slot').forEach(el => { const i = +el.dataset.i; el.textContent = fill[i] ?? ''; el.classList.toggle('cur', !locked && i === cur); });
          const used = new Set(fill.filter(v => v != null));
          root.querySelectorAll('.wchip').forEach(el => el.classList.toggle('used', used.has(words[el.dataset.w])));
        };
        root.addEventListener('click', e => {
          if (locked) return;
          const sl = e.target.closest('.slot'), ch = e.target.closest('.wchip');
          if (sl) { const i = +sl.dataset.i; if (fill[i] != null && cur === i) fill[i] = null; cur = i; }
          if (ch && !ch.classList.contains('used')) {
            fill[cur] = words[ch.dataset.w];
            const nxt = fill.findIndex((v, k) => v == null && k > cur); cur = nxt >= 0 ? nxt : Math.max(0, fill.indexOf(null));
          }
          draw();
        });
        draw();
        this._lock = () => { locked = true; draw(); };
      },
      check(root) {
        this._lock(); let s = 0;
        root.querySelectorAll('.slot').forEach(el => { const b = B[el.dataset.i]; const ok = fill[el.dataset.i] === b.answer; s += ok; mark(el, ok, b.answer); });
        return { score: s, max: B.length };
      },
    };
  },

  blanks_type(q) {     // FIBL
    const B = q.content.blanks;
    return {
      audio: fillBlanks(q.content.transcript, B),
      html: `<div class="card passage">${splitBlanks(q.content.transcript, i =>
        `<input class="ti" data-i="${i}" aria-label="空格 ${i + 1}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">`)}</div>`,
      check(root) {
        let s = 0;
        root.querySelectorAll('input.ti').forEach(el => { const b = B[el.dataset.i]; const ok = normW(el.value) === normW(b.answer); s += ok; mark(el, ok, b.answer); el.disabled = true; });
        return { score: s, max: B.length };
      },
    };
  },

  order(q) {           // RO: up/down buttons; PTE scores adjacent correct pairs
    const P = q.content.paragraphs; let ord;
    do { ord = shuffle(P.map((_, i) => i)); } while (P.length > 1 && ord.every((v, i) => v === i));
    const letters = 'ABCDEFGH';
    const tag = ord.slice();   // letter for each paragraph = its shuffled starting position
    let locked = false;
    return {
      html: `<div class="ro" id="ro"></div>`,
      mount(root) {
        const box = root.querySelector('#ro');
        const draw = () => {
          box.innerHTML = ord.map((p, k) => `<div class="roi" data-k="${k}"><div><span class="lt">${letters[tag.indexOf(p)]}</span>${esc(P[p])}</div>
            ${locked ? '' : `<div class="mv"><button data-mv="-1" data-k="${k}" ${k ? '' : 'disabled'} aria-label="上移">↑</button><button data-mv="1" data-k="${k}" ${k < ord.length - 1 ? '' : 'disabled'} aria-label="下移">↓</button></div>`}</div>`).join('');
        };
        box.addEventListener('click', e => {
          const b = e.target.closest('[data-mv]'); if (!b || locked) return;
          const k = +b.dataset.k, j = k + +b.dataset.mv;
          [ord[k], ord[j]] = [ord[j], ord[k]]; draw();
          box.querySelectorAll('[data-mv]')[j * 2 + (+b.dataset.mv > 0 ? 1 : 0)]?.focus();
        });
        draw();
        this._fin = () => {
          locked = true; draw();
          box.querySelectorAll('.roi').forEach((el, k) => {
            const ok = (k > 0 && ord[k - 1] + 1 === ord[k]) || (k < ord.length - 1 && ord[k] + 1 === ord[k + 1]);
            el.classList.add(ok ? 'ok-m' : 'bad-m');
          });
        };
      },
      check() {
        let s = 0; for (let k = 0; k < ord.length - 1; k++) if (ord[k] + 1 === ord[k + 1]) s++;
        this._fin(); return { score: s, max: P.length - 1 };
      },
      reveal: () => `<details class="more" open><summary>正確順序</summary><div class="body">${P.map((p, i) => `${i + 1}. ${letters[tag.indexOf(i)]}`).join('　')}</div></details>`,
    };
  },

  write(q) { return writeTask(q); },
  choice_single(q) { return choice(q, false); },
  choice_multi(q) { return choice(q, true); },

  highlight(q) {       // HIW: tap words that differ from the audio
    const W = q.content.wrong_words;
    const toks = q.content.transcript.split(/(\s+)/);
    let n = 0;
    const html = toks.map(t => {
      if (!t.trim()) return t;
      const m = t.match(/\[\[(\d+)\]\]/);
      const shown = m ? t.replace(m[0], W[m[1] - 1]?.shown || '') : t;
      return `<span class="w" role="button" tabindex="0" data-n="${n++}" ${m ? `data-wid="${m[1]}"` : ''}>${esc(shown)}</span>`;
    }).join('');
    let locked = false;
    return {
      audio: q.content.transcript.replace(/\[\[(\d+)\]\]/g, (_, i) => W[i - 1]?.correct || ''),
      html: `<div class="card passage">${html}</div>`,
      mount(root) {
        const tog = e => { const w = e.target.closest('.w'); if (w && !locked) w.classList.toggle('on'); };
        root.addEventListener('click', tog);
        root.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tog(e); } });
      },
      check(root) {
        locked = true; let s = 0;
        root.querySelectorAll('.w').forEach(el => {
          const on = el.classList.contains('on'), wid = el.dataset.wid;
          el.classList.remove('on');
          if (wid && on) { s++; el.classList.add('hit'); }
          else if (wid) el.classList.add('miss');
          else if (on) { s--; el.classList.add('false'); }
          if (wid) el.insertAdjacentHTML('afterend', `<span class="fix">→ ${esc(W[wid - 1].correct)}</span>`);
        });
        return { score: Math.max(0, s), max: W.length };
      },
    };
  },

  dictation(q) {       // WFD: one point per correct word
    const ans = q.content.text;
    let result = null;
    return {
      audio: ans,
      html: `<textarea class="dict" id="dict" placeholder="聽完後在這裡輸入整句" autocomplete="off" autocapitalize="sentences" spellcheck="false"></textarea>`,
      check(root) {
        const el = root.querySelector('#dict'); el.disabled = true;
        const target = ans.split(/\s+/).map(normW).filter(Boolean);
        const pool = {}; el.value.split(/\s+/).map(normW).filter(Boolean).forEach(w => pool[w] = (pool[w] || 0) + 1);
        result = ans.split(/\s+/).map(w => { const k = normW(w); const hit = k && pool[k] > 0; if (hit) pool[k]--; return [w, hit]; });
        return { score: result.filter(r => r[1]).length, max: target.length };
      },
      reveal: () => `<div class="card passage" style="margin-top:12px">${result.map(([w, h]) => `<span class="w ${h ? 'hit' : 'miss'}">${esc(w)}</span>`).join(' ')}</div>`,
    };
  },
};

function choice(q, multi) {
  const c = q.content, keys = q.answer.keys || [];
  const listen = LISTENING.has(q.task);
  const text = c.passage || c.transcript || '';
  const picked = new Set(); let locked = false;
  return {
    audio: listen && text ? text : null,
    html: `${!listen && text ? `<div class="card passage" style="font-size:16px;line-height:1.7">${esc(text)}</div>` : ''}
      ${c.question ? `<p style="font-weight:700;margin:14px 0 0">${esc(c.question)}</p>` : ''}
      <p class="mute" style="margin:4px 0 0;font-size:14px">${multi ? '可選多個答案；選錯會扣分' : '只選一個答案'}</p>
      <div class="opts">${c.options.map(o => `<button class="opt" data-k="${esc(o.key)}" aria-pressed="false"><span class="k">${esc(o.key)}</span><span>${esc(o.text)}</span></button>`).join('')}</div>`,
    mount(root) {
      root.addEventListener('click', e => {
        const b = e.target.closest('.opt'); if (!b || locked) return;
        const k = b.dataset.k;
        if (multi) picked.has(k) ? picked.delete(k) : picked.add(k); else { picked.clear(); picked.add(k); }
        root.querySelectorAll('.opt').forEach(el => el.setAttribute('aria-pressed', picked.has(el.dataset.k)));
      });
    },
    check(root) {
      locked = true;
      root.querySelectorAll('.opt').forEach(el => {
        const k = el.dataset.k, right = keys.includes(k);
        if (right) el.classList.add('ok-m'); else if (picked.has(k)) el.classList.add('bad-m');
      });
      if (!multi) return { score: keys.includes([...picked][0]) ? 1 : 0, max: 1 };
      let s = 0; picked.forEach(k => s += keys.includes(k) ? 1 : -1);
      return { score: Math.max(0, s), max: keys.length };
    },
    reveal: () => listen && text ? `<details class="more"><summary>文字稿</summary><div class="body">${esc(text)}</div></details>` : '',
  };
}

/* ------------------------------------------------------------------ writing (SWT, WE, SST)
   Not machine-scored: a form check (word range, one sentence for SWT) is saved as score/max,
   the text rides along in the attempt event, and an optional handwriting photo goes to IndexedDB 'photos'. */
const WRITE_RULES = {
  SWT: { min: 5, max: 75, secs: 600, oneSentence: true, hint: '用一句話總結，5–75 字，10 分鐘' },
  SST: { min: 50, max: 70, secs: 600, hint: '總結聽到的內容，50–70 字，10 分鐘' },
  WE: { min: 200, max: 300, secs: 1200, hint: '寫一篇 200–300 字的文章，20 分鐘' },
};
const countWords = s => (s.match(/\S+/g) || []).filter(w => /[A-Za-z0-9]/.test(w)).length;
const countSentences = s => (s.trim().match(/[.!?]+(?=["'”’)]*(\s+["'“‘(]?[A-Z]|\s*$))/g) || []).length;
// text copied from Live Text / Google Lens breaks at every line: rejoin lines, keep blank-line paragraphs
const tidyPasted = s => s.replace(/\r\n?/g, '\n').replace(/([A-Za-z])-\n(?=[a-z])/g, '$1')
  .split(/\n\s*\n/).map(p => p.replace(/\s*\n\s*/g, ' ').replace(/[ \t]{2,}/g, ' ').trim()).filter(Boolean).join('\n\n');
async function shrinkPhoto(file) {   // ~1600px JPEG keeps a page readable at a few hundred KB
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(res => c.toBlob(b => res(b || file), 'image/jpeg', 0.82));
  } catch (e) { return file; }
}
const fmtTime = n => `${n < 0 ? '-' : ''}${Math.floor(Math.abs(n) / 60)}:${String(Math.abs(n) % 60).padStart(2, '0')}`;

function writeTask(q) {
  const R = WRITE_RULES[q.task] || { min: 1, max: 9999, secs: 1200, hint: '' };
  const c = q.content || {}, listen = q.task === 'SST';
  const prompt = c.passage || c.prompt || '';
  const sample = q.answer?.sample || '';
  const prev = (Store.state().byUid[q.uid] || []).filter(e => e.text != null).slice(-5).reverse();
  let photo = null, sent = null, timer = null;
  const urls = [];
  const words = () => countWords($('#wtxt')?.value || '');
  return {
    audio: listen ? c.transcript : null,
    html: `<p class="mute" style="margin:0 0 10px;font-size:14px">${esc(R.hint)}</p>
      ${!listen && prompt ? `<div class="card passage" style="font-size:16px;line-height:1.7">${esc(prompt)}</div>` : ''}
      <div class="wbar"><span id="tmr" class="tmr">${fmtTime(R.secs)}</span><span id="wc" class="wc">0 字</span></div>
      <textarea class="dict wtxt" id="wtxt" placeholder="在這裡打字，或者貼上從手寫相片複製的文字" autocapitalize="sentences" spellcheck="false"></textarea>
      <div class="wtools">
        <button class="btn sec" id="wtidy" type="button">整理貼上的文字</button>
        <label class="btn sec">${'📷'} 附上手寫相片<input type="file" id="wphoto" accept="image/*" hidden></label>
      </div>
      <div id="wpv"></div>
      <details class="more"><summary>手寫怎樣轉成文字？</summary><div class="body">拍下手寫的答案，在相片裡長按文字（iPhone 的「原況文字」，Android 用 Google Lens），全選後複製，再貼到上面的格子，按「整理貼上的文字」合併斷行。辨識後請檢查一次有沒有認錯的字。</div></details>`,
    mount(root) {
      const ta = root.querySelector('#wtxt'), wc = root.querySelector('#wc'), tm = root.querySelector('#tmr');
      ta.value = Store.draft(q.uid);
      const upd = () => {
        const n = words(); wc.textContent = `${n} 字`;
        wc.className = 'wc ' + (n === 0 ? '' : n < R.min || n > R.max ? 'warn' : 'good');
      };
      ta.addEventListener('input', () => { upd(); Store.setDraft(q.uid, ta.value); });
      upd();
      const t0 = Date.now();
      timer = setInterval(() => {
        if (!document.body.contains(tm) || CUR?.done) return clearInterval(timer);
        const left = R.secs - Math.floor((Date.now() - t0) / 1000);
        tm.textContent = fmtTime(left); tm.classList.toggle('over', left < 0);
      }, 1000);
      this._t0 = t0;
      root.addEventListener('click', e => {
        if (e.target.closest('#wtidy')) { ta.value = tidyPasted(ta.value); upd(); Store.setDraft(q.uid, ta.value); }
        if (e.target.closest('#wphotoDel')) { photo = null; root.querySelector('#wpv').innerHTML = ''; }
      });
      root.addEventListener('change', async e => {
        if (e.target.id !== 'wphoto' || !e.target.files[0]) return;
        photo = await shrinkPhoto(e.target.files[0]); e.target.value = '';
        const u = URL.createObjectURL(photo); urls.push(u);
        root.querySelector('#wpv').innerHTML = `<div class="wphoto"><img src="${u}" alt="手寫相片"><button class="btn sec" id="wphotoDel" type="button">移除相片</button></div>`;
      });
    },
    check(root) {
      clearInterval(timer);
      const ta = root.querySelector('#wtxt'), text = ta.value.trim(); ta.disabled = true;
      root.querySelector('.wtools').hidden = true; root.querySelector('#wphotoDel')?.remove();
      const n = countWords(text), secs = Math.round((Date.now() - this._t0) / 1000);
      const checks = [[n >= R.min && n <= R.max, `字數 ${n}（要求 ${R.min}–${R.max}）`]];
      if (R.oneSentence) { const k = countSentences(text); checks.push([k === 1, k === 1 ? '只有一句' : `有 ${k} 句，應該只有一句`]); }
      checks.push([secs <= R.secs, `用時 ${fmtTime(secs)}（限時 ${fmtTime(R.secs)}）`]);
      const score = checks.filter(x => x[0]).length;
      sent = text;
      Store.setDraft(q.uid, '');
      return {
        score, max: checks.length,
        extra: { text, words: n, secs, photo: !!photo },
        banner: `<div class="result ${score === checks.length ? 'ok' : 'bad'}">格式檢查 ${score} / ${checks.length}</div>
          <ul class="wchk">${checks.map(([ok, t]) => `<li class="${ok ? 'ok' : 'bad'}">${ok ? '✓' : '✗'} ${esc(t)}</li>`).join('')}</ul>
          <p class="mute" style="font-size:14px;margin:4px 0 0">內容和文法不會自動評分，請對照下面的範文自己檢查。</p>`,
      };
    },
    saved(ev) {
      if (photo) Photos.put(ev.id, photo).catch(() => { const m = $('#after'); if (m) m.insertAdjacentHTML('afterbegin', '<p class="mute">這個瀏覽器不能保存相片。</p>'); });
    },
    reveal() {
      let h = '';
      if (sample) h += `<details class="more" open><summary>範文</summary><div class="body">${esc(sample)}<div class="mute" style="margin-top:6px;font-size:13px">${countWords(sample)} 字</div></div></details>`;
      if (listen && c.transcript) h += `<details class="more"><summary>文字稿</summary><div class="body">${esc(c.transcript)}</div></details>`;
      if (prev.length) {
        h += `<details class="more" id="wprev"><summary>之前的作答（${prev.length}）</summary><div class="body">${prev.map(e =>
          `<div class="wold"><div class="mute" style="font-size:13px">${esc(new Date(e.t).toLocaleString())} · ${e.words ?? countWords(e.text)} 字</div>
           <div>${esc(e.text) || '<span class="mute">（沒有文字）</span>'}</div>${e.photo ? `<div class="wph" data-pid="${esc(e.id)}"></div>` : ''}</div>`).join('')}</div></details>`;
        setTimeout(() => document.querySelectorAll('.wph[data-pid]').forEach(async el => {
          const b = await Photos.get(el.dataset.pid);
          if (!b) { el.innerHTML = '<span class="mute" style="font-size:13px">（相片不在這部裝置上）</span>'; return; }
          const u = URL.createObjectURL(b); urls.push(u); el.innerHTML = `<img src="${u}" alt="之前的手寫相片">`;
        }), 0);
      }
      return h;
    },
  };
}

/* ------------------------------------------------------------------ backup */
async function doExport() {
  const data = JSON.stringify(Store.exportData());
  const name = `pte-progress-${new Date().toLocaleDateString('sv')}.json`;
  try {
    const dl = window.claude?.use ? await window.claude.use('downloads') : null;
    if (dl) await dl.save({ filename: name, data });
    else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = name;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    $('#bmsg').textContent = `已匯出 ${Store.count()} 筆紀錄。`;
  } catch (e) {
    $('#bmsg').innerHTML = `不能直接下載。請複製以下內容，存成 .json 檔：<textarea readonly id="expTxt"></textarea><button class="btn sec" id="copyExp" style="margin-top:8px">複製</button>`;
    $('#expTxt').value = data;
  }
}
async function doImport(file) {
  try {
    const n = Store.importData(JSON.parse(await file.text()));
    renderHome(); $('#bmsg').textContent = `匯入完成：新增 ${n} 筆紀錄（重複的已略過）。`;
  } catch (e) { $('#bmsg').textContent = '匯入失敗：檔案不是這個 app 匯出的紀錄。'; }
}

/* ------------------------------------------------------------------ events */
document.addEventListener('click', e => {
  const t = e.target;
  const go = t.closest('[data-go]'); if (go && !go.disabled) return renderList(go.dataset.go);
  const set = t.closest('[data-set]');
  if (set) { const k = set.dataset.set; Store.saveSettings({ [k]: !Store.settings()[k] }); return renderHome(); }
  const f = t.closest('[data-filter]'); if (f) { S.filter = f.dataset.filter; document.querySelectorAll('[data-filter]').forEach(b => b.setAttribute('aria-pressed', b === f)); drawRows(); snap(); return; }
  const row = t.closest('.qrow'); if (row) return start(filteredList().map(q => q.uid), +row.dataset.i);
  switch (t.closest('button')?.id) {
    case 'back': return S.view === 'practice' ? renderList(S.task) : renderHome();
    case 'star': { const u = $('#star').dataset.uid; Store.setStar(u, !Store.state().stars[u]); header({ title: $('#ttl').textContent, back: true, count: $('#cnt').textContent, star: u }); return; }
    case 'startSeq': return start(filteredList().map(q => q.uid), 0);
    case 'startRnd': return start(shuffle(filteredList().map(q => q.uid)), 0);
    case 'submit': return submit();
    case 'skipQ': case 'nextQ': if (S.idx < S.uids.length - 1) { S.idx++; renderPractice(); } return;
    case 'prevQ': if (S.idx > 0) { S.idx--; renderPractice(); } return;
    case 'redo': return renderPractice();
    case 'playBtn': {
      if (Voice.isPlaying()) return Voice.stop();
      CUR.plays++; $('#plays').textContent = `已播放 ${CUR.plays} 次`;
      Voice.speak(CUR.r.audio).then(ok => { if (ok === false) $('#plays').textContent = '這個瀏覽器不支援朗讀'; });
      return;
    }
    case 'exp': return doExport();
    case 'delBank': {
      const b = $('#delBank');
      if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '再按一次確認刪除'; return; }
      Bank.clear().then(async () => { useBank(Bank.normalize(JSON.parse(await fetchText('sample/bank.json')), 'sample')); renderHome(); $('#qmsg').textContent = '已刪除題庫。作答紀錄仍然保留。'; });
      return;
    }
    case 'copyExp': navigator.clipboard?.writeText($('#expTxt').value).then(() => $('#bmsg').firstChild.textContent = '已複製。', () => $('#expTxt').select()); return;
  }
});
document.addEventListener('change', e => {
  if (e.target.id === 'rate') Store.saveSettings({ rate: +e.target.value });
  if (e.target.id === 'imp' && e.target.files[0]) doImport(e.target.files[0]);
  if (e.target.id === 'impBank' && e.target.files[0]) importBank(e.target.files[0]);
});
document.addEventListener('input', e => { if (e.target.id === 'q') { S.search = e.target.value; drawRows(); } });
Voice.onChange(p => { const b = $('#playBtn'); if (b) b.textContent = p ? '■ 停止' : '▶ 播放'; });

/* ------------------------------------------------------------------ boot (+ restore view after a republish) */
function snap() { try { window.claude?.hot?.snapshot(() => ({ view: S.view, task: S.task, uids: S.uids, idx: S.idx, filter: S.filter })); } catch (e) {} }
async function boot(saved) {
  try { await load(); }
  catch (e) { $('#app').innerHTML = `<div class="wrap empty">題庫載入失敗，請重新整理頁面。</div>`; console.error(e); return; }
  saved = saved || {};
  if (saved.view === 'practice' && saved.uids?.length && BY_UID[saved.uids[saved.idx]]) { S.task = saved.task; start(saved.uids, saved.idx); }
  else if (saved.view === 'list' && saved.task && (TASK[saved.task] || /WRONG|STAR/.test(saved.task))) { S.task = saved.task; S.filter = saved.filter || 'all'; renderList(saved.task); }
  else renderHome();
}
const hot = window.claude?.hot;
hot?.ready ? hot.ready(boot) : boot(hot?.data);
}

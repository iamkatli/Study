// Service worker for vocab/. Scope = this folder.
// The whole Study site shares one origin, so caches are shared too:
// only ever touch caches whose name starts with "vocab-".
const PREFIX = 'vocab-';
const C = PREFIX + 'v6';
const SHELL = ['./', 'index.html', 'words.json', 'manifest.json', 'icon-192.png', 'icon-512.png', '../shared/speech.js', '../shared/recorder.js',
  '../shared/phonemes.js', '../shared/pron.js', '../shared/pron-ui.js', '../shared/tts.js'];

self.addEventListener('install', e => {
  // add files one by one so a single missing file does not break installation
  e.waitUntil(caches.open(C).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== C).map(k => caches.delete(k)))));
  self.clients.claim();
});

// Network first (so updates show up when online), cache as offline fallback.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // only this site's own files: the pronunciation model and its library (Hugging Face, jsDelivr)
  // are cached by shared/pron.js itself, so do not store a second copy here
  if (new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(r => { if (r && (r.ok || r.type === 'opaque')) { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); } return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

// gnARly service worker: network-first, offline fallback. Bump VERSION on every release.
// AR/3D model files (.usdz, .glb) are never intercepted, so Quick Look and Scene Viewer
// always fetch them straight from the server.
const VERSION = 'gnarly-v0.8.2-r3';
const FILES = ['./', './index.html', './lab.html', './presenter.html', './app.css', './main.js', './sim.js', './plus/lab-plus.js', './plus/lab-plus.css', './plus/stab-worker.js', './plus/stab-grid-default.json', './walker.js',
  './lessons.json', './lesson-1.html', './lesson-2.html', './lesson-3.html', './lesson-4.html', './lesson-5.html', './lesson-6.html', './learn.css', './learn.js', './recall.js', './warminski.js', './config.json', './parts.json', './three.module.js', './three.core.js', './OrbitControls.js',
  './model-viewer.min.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './hero.png', './fastrunner.png', './avian-biomechanics.png',
  './os-fig55-composite.jpg', './os-fig55-ostrich-leg.jpg', './os-fig56-swing-amplitude.jpg', './wm-fig46-tendons.jpg', './wm-fig47-shells.jpg', './wm-fig48-slow-walk.jpg', './wm-fig50-throttle-low.jpg', './wm-fig51-disturbance.jpg', './wm-fig52-wilberforce.jpg', './wm-fig53-period2.jpg', './wm-fig54-tuning.jpg', './wm-fig58-prototype.jpg', './wm-fig58-throttle-steps.jpg', './wm-fig62-resonant-runner.jpg',
  './avian-wing-emulator.jpg', './avian-emulator-linkage.png', './xoprk-knee.jpg', './exo-study.jpg'];
self.addEventListener('install', (e) => {
  // tolerant: one missing file must not break install
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(FILES.map((f) => c.add(f).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || /\.(usdz|glb|reality|mp4|webm|m4v)$/i.test(url.pathname)) return; // let the browser handle large media
  e.respondWith(fetch(req, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
    return r;
  }).catch(() => caches.match(req)));
});

import * as THREE from 'three';
import { OrbitControls } from './OrbitControls.js';
import { resonantRunnerParams, withLegLength, findGaitB, swingPendulumPeriod, RobotRunner, makeGround, bodyGeom, potentialPerStep, padHalfOf, SHAPE } from './sim.js';
import { buildWalker, poseWalker, buildRamp, applyPartAssets, buildMarkers, updateMarkers, buildMarkerLabels, updateMarkerLabels, ghostifyWalker } from './walker.js';
import { mountLabPlus } from './plus/lab-plus.js';

const $ = (id) => document.getElementById(id);

// ---------- params & gait ----------
// ResonantRunner body: CG forward of the hip, metacenter above both (sim.js BODY_DEFAULTS).
// Quick experiments: lab.html?cg=0.08&cgup=0.06&meta=1.8 (fractions of leg length; meta = metacenter/CG height)
let params = resonantRunnerParams();
{
  const q = new URLSearchParams(location.search), num = (k) => (q.has(k) && Number.isFinite(+q.get(k)) ? +q.get(k) : null);
  if (num('cg') !== null) params.body.cgForward = num('cg');
  if (num('cgup') !== null) params.body.cgUp = num('cgup');
  if (num('meta') !== null) params.body.metaRatio = num('meta');
}
let gait = null, lastGuess = null, lastL = params.l;
const ui = { playing: true, speed: 0.5, knees: true, follow: true, markers: true };

function solveGait() {
  let guess = lastGuess && Math.abs(lastL - params.l) < 1e-9 ? lastGuess : null;
  let g = findGaitB(params, guess || undefined);
  if (!g.ok && guess) g = findGaitB(params);
  if (g.ok) { lastGuess = g.x; lastL = params.l; }
  gait = g;
  return g;
}

// ---------- three.js scene ----------
const canvas = $('three');
const markerLabels = buildMarkerLabels(canvas);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.xr.enabled = true;
const scene = new THREE.Scene();
const bgColor = new THREE.Color(0x0b1530);
scene.background = bgColor;
const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 50);
camera.position.set(0.25, 0.35, 0.9);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0.2, 0.1, 0); controls.enableDamping = true;

scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x30203a, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(1, 2, 1.2); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2 });
scene.add(sun);
const grid = new THREE.GridHelper(6, 60, 0x2a3a72, 0x16224a); grid.position.y = -0.6; scene.add(grid);
// the floor the robot lands on when it runs off the ramp (desktop only; in AR it's your real floor)
const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 6).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x101c3e, roughness: 1 }));
floor.receiveShadow = true; scene.add(floor);

// "world" holds ramp + walker so AR can place it as one unit
const world = new THREE.Group(); scene.add(world);
let ramp = null, walker = null, markers = null, ground = null;
const RAMP_LEN = 2.0;

function rebuild() {
  if (ramp) world.remove(ramp);
  if (walker) world.remove(walker);
  if (markers) world.remove(markers);
  ground = makeGround(params.gammaDeg, RAMP_LEN);
  ramp = buildRamp(params.gammaDeg, RAMP_LEN, Math.max(0.25, params.l * 0.9), ground.thick);
  walker = buildWalker(params.l, params);
  markers = buildMarkers(params.l); markers.visible = ui.markers;
  world.add(ramp, walker, markers);
  applyPartAssets(walker).then((r) => { if (r.swapped.length) toast(`Loaded real parts: ${r.swapped.join(', ')}`); });
}

// ---------- runner ----------
let runner = null, phaseOfA = true, fellAt = 0, snapNext = false;
const CAM_Y = 0.75; // camera aims this far up the leg length (1 = hip)
function restart() {
  const g = solveGait();
  rebuild();
  const gam = (params.gammaDeg * Math.PI) / 180;
  const start = g.ok ? g.state : [-0.2, 2 * gam + 0.2, gam, 1.0 / Math.sqrt(params.l), 0.4 / Math.sqrt(params.l), 0];
  runner = new RobotRunner(params, start, ground, { knees: ui.knees, period: g.ok ? g.period : 0.4 * Math.sqrt(params.l / 0.25) });
  runner.onStep = () => { phaseOfA = !phaseOfA; };
  phaseOfA = true; fellAt = 0;
  // fit the camera for this leg length (desktop only)
  if (!renderer.xr.isPresenting) {
    const L = params.l;
    // frame the whole robot plus its metacenter marker
    controls.target.set(0, CAM_Y * L, 0);
    const far = camera.aspect < 1 ? 1.6 : 1; // portrait phones: step back so the metacenter fits
    camera.position.set(0.7 * L * far, (CAM_Y + (1.2 - CAM_Y) * far) * L, 3.3 * L * far);
  }
  grid.position.y = ground.floorY + 0.0005; floor.position.y = ground.floorY;
  updateReadouts();
  if (window.__labPlus) window.__labPlus.onRestart();
}

function setStatus(t) { $('status').textContent = t; const a = $('ar-status'); if (a) a.textContent = t; }
function updateReadouts() {
  const g = gait;
  const half = swingPendulumPeriod(params) / 2;
  $('r-pend').textContent = `${half.toFixed(3)} s`;
  if (!g || !g.ok) {
    ['r-freq', 'r-period', 'r-res', 'r-len', 'r-rho', 'r-rho2'].forEach((id) => { if ($(id)) $(id).textContent = '–'; });
    setStatus('No periodic gait found for these settings: watch it fall');
    return;
  }
  $('r-period').textContent = `${g.period.toFixed(3)} s`;
  $('r-freq').textContent = `${(1 / g.period).toFixed(2)} Hz`;
  const match = 100 * (1 - Math.abs(g.period - half) / half);
  $('r-res').textContent = `${match.toFixed(0)} %`;
  $('r-len').textContent = `${(g.stepLength * 100).toFixed(1)} cm`;
  $('r-rho').textContent = g.rho.toFixed(2);
  if ($('r-rho2')) $('r-rho2').textContent = (g.rho2 != null ? g.rho2 : g.rho * g.rho).toFixed(2);
  const rho2 = g.rho2 != null ? g.rho2 : g.rho * g.rho;
  setStatus(g.stable
    ? `Stable gait ✓ (1-step |λ| = ${g.rho.toFixed(2)} < 1, 2-step |λ| = ${rho2.toFixed(2)})`
    : (rho2 < 1
      ? `Period-1 map unstable (|λ|₁ = ${g.rho.toFixed(2)} > 1) but 2-step |λ| = ${rho2.toFixed(2)} < 1: may be a two-pass orbit (Vol. 2)`
      : `Unstable period-1 gait (|λ|₁ = ${g.rho.toFixed(2)} > 1, |λ|₂ = ${rho2.toFixed(2)}): expect period doubling, chaos or a fall`));
}

// ---------- phase portrait ----------
const pc = $('phase'), px = pc.getContext('2d');
function drawPhase() {
  const W = pc.width, H = pc.height;
  px.fillStyle = '#050a18'; px.fillRect(0, 0, W, H);
  px.strokeStyle = '#1d2a52'; px.beginPath(); px.moveTo(0, H / 2); px.lineTo(W, H / 2); px.moveTo(W / 2, 0); px.lineTo(W / 2, H); px.stroke();
  const h = runner.history; if (h.length < 2) return;
  const wmax = 3.4 / Math.sqrt(params.l / 0.25);
  const X = (t) => W / 2 + (t / 0.4) * (W / 2), Y = (w) => H / 2 - (w / wmax) * (H / 2) * 0.9;
  const n = h.length;
  for (let i = Math.max(1, n - 2500); i < n; i++) {
    const a = (i - (n - 2500)) / 2500;
    px.strokeStyle = `rgba(${Math.round(80 + 150 * a)},${Math.round(120 + 60 * a)},255,${0.25 + 0.75 * a})`;
    px.beginPath(); px.moveTo(X(h[i - 1][0]), Y(h[i - 1][1])); px.lineTo(X(h[i][0]), Y(h[i][1])); px.stroke();
  }
  const last = h[n - 1]; px.fillStyle = '#ff4fa8'; px.beginPath(); px.arc(X(last[0]), Y(last[1]), 4, 0, 7); px.fill();
  px.fillStyle = '#8fa0c8'; px.font = '12px system-ui'; px.fillText('θ stance →', W - 70, H / 2 - 4); px.fillText('θ̇', W / 2 + 4, 12);
}

// ---------- animate ----------
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 1 / 20);
  if (ui.playing && runner) {
    runner.advance(dt * ui.speed);
  }
  if (runner && runner.fell) {
    // real falls: the robot tips over as one rigid body, lands and stays down until Reset
    const msg = runner.resting ? `Fell: ${runner.fallReason}. Press Reset to stand it back up.` : `Falling: ${runner.fallReason}…`;
    if (fellAt !== msg) { fellAt = msg; setStatus(msg); }
  }
  if (runner && walker) {
    const L = params.l;
    const pose = runner.pose();
    const hip = pose.hip;
    poseWalker(walker, pose, phaseOfA);
    if (markers) { markers.visible = ui.markers; if (ui.markers) updateMarkers(markers, runner.markers()); }
    // desktop camera follows the walker down the ramp
    if (!renderer.xr.isPresenting && ui.follow) {
      const k = snapNext ? 1 : 0.08; snapNext = false;
      const dx = (hip[0] - controls.target.x) * k, dy = (hip[1] + (CAM_Y - 1) * L - controls.target.y) * k;
      controls.target.x += dx; camera.position.x += dx; controls.target.y += dy; camera.position.y += dy;
    }
  }
  if (!renderer.xr.isPresenting) { controls.update(); drawPhase(); }
  else updateAR();
  if (markers) updateMarkerLabels(markerLabels, markers, camera, canvas, renderer.xr.isPresenting);
  if (window.__labPlus) window.__labPlus.tick();
  renderer.render(scene, camera);
}
renderer.setAnimationLoop(frame);

function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false); camera.aspect = r.width / r.height; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
addEventListener('orientationchange', () => setTimeout(resize, 250));
if ('ResizeObserver' in window) new ResizeObserver(() => resize()).observe(canvas.parentElement);

// ---------- UI wiring ----------
function bindSlider(id, valId, get, set, fmt = (v) => v) {
  const el = $(id); el.value = get(); $(valId).textContent = fmt(get());
  el.addEventListener('input', () => { $(valId).textContent = fmt(+el.value); });
  el.addEventListener('change', () => { set(+el.value); });
}
bindSlider('gamma', 'gval', () => params.gammaDeg, (v) => { params.gammaDeg = v; syncAR(); restart(); }, (v) => (+v).toFixed(1));
bindSlider('leglen', 'lval', () => Math.round(params.l * 100), (v) => { params = withLegLength(params, v / 100); restart(); });
bindSlider('massr', 'mval', () => params.mh / params.m, (v) => { params.mh = params.m * v; restart(); }, (v) => (+v).toFixed(1));
bindSlider('speed', 'sval', () => ui.speed, (v) => { ui.speed = v; }, (v) => (+v).toFixed(2));
$('speed').addEventListener('input', (e) => (ui.speed = +e.target.value));
function togglePlay() { ui.playing = !ui.playing; $('play').textContent = $('ar-play').textContent = ui.playing ? 'Pause' : 'Play'; }
$('play').onclick = togglePlay; $('ar-play').onclick = togglePlay;
function push() { if (runner && !runner.fell) { runner.s[3] *= 1.12; runner.s[4] += 0.4 / Math.sqrt(params.l / 0.25); } }
$('push').onclick = push; $('ar-push').onclick = push;
$('reset').onclick = restart; if ($('ar-reset')) $('ar-reset').onclick = restart;
$('knees').onchange = (e) => { ui.knees = e.target.checked; if (runner) runner.opts.knees = ui.knees; };
$('markers').onchange = (e) => { ui.markers = e.target.checked; $('legend').classList.toggle('off', !ui.markers); };
function setSliders() {
  $('gamma').value = params.gammaDeg; $('gval').textContent = params.gammaDeg.toFixed(1);
  $('leglen').value = Math.round(params.l * 100); $('lval').textContent = Math.round(params.l * 100);
  $('massr').value = params.mh / params.m; $('mval').textContent = (params.mh / params.m).toFixed(1);
  syncAR();
}
function syncAR() { $('ar-gamma').value = params.gammaDeg; $('ar-gval').textContent = params.gammaDeg.toFixed(1); }
$('ar-gamma').addEventListener('input', (e) => ($('ar-gval').textContent = (+e.target.value).toFixed(1)));
$('ar-gamma').addEventListener('change', (e) => { params.gammaDeg = +e.target.value; setSliders(); restart(); });

document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => showView(b.dataset.view)));
function showView(v) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === v));
  document.querySelectorAll('.view').forEach((s) => s.classList.toggle('active', s.id === `view-${v}`));
  if (v === 'lab') requestAnimationFrame(resize);
}

let toastTimer;
function toast(msg) { $('status').textContent = msg; clearTimeout(toastTimer); toastTimer = setTimeout(updateReadouts, 3000); }

// ---------- lessons ----------
async function loadLessons() {
  const data = await (await fetch('lessons.json')).json();
  const list = $('lesson-list');
  list.innerHTML = `<div class="card"><h2>Resonant robots: passive dynamic walking</h2><p><b>Level:</b> ${data.level}</p><p class="muted">${data.note}</p></div>`;
  for (const L of data.lessons) {
    const c = document.createElement('div'); c.className = 'card';
    c.innerHTML = `<h3>${L.title}</h3><p class="muted">${L.minutes} min · ${L.objectives.join(' · ')}</p><p>${L.body}</p>${L.grad ? `<p class="grad"><b>Graduate exercise.</b> ${L.grad}</p>` : ''}
      ${L.curriculum ? `<p class="ph"><b>From the curriculum.</b> ${L.curriculum}</p>` : ''}
      <div class="quiz"><b>Check:</b> ${L.quiz.q}${L.quiz.options.map((o, i) => `<button data-i="${i}">${o}</button>`).join('')}</div>
      <p><button class="primary try">Try it in the Walker Lab →</button></p>`;
    c.querySelectorAll('.quiz button').forEach((b) => (b.onclick = () => { b.classList.add(+b.dataset.i === L.quiz.answer ? 'right' : 'wrong'); }));
    c.querySelector('.try').onclick = () => {
      params = withLegLength({ ...params, gammaDeg: L.tryIt.gammaDeg }, L.tryIt.legLength);
      params.mh = params.m * L.tryIt.massRatio; lastGuess = null;
      setSliders(); restart();
      $('prompt').textContent = `${L.title}: ${L.tryIt.prompt}`; $('prompt').classList.add('on');
      showView('lab');
    };
    list.appendChild(c);
  }
  if (data.roadmap && data.roadmap.length) {
    const r = document.createElement('div');
    r.className = 'card coming-lab';
    r.innerHTML = `<h2>Coming next</h2>` + data.roadmap.map((F) =>
      `<div class="tool-mini"><h3>${F.title}</h3><p>${F.blurb}</p><p class="muted">${F.tool} · ${F.price} · <a href="${F.bridge}">Open the bridge</a> · <a href="${F.url}" target="_blank" rel="noopener">Cults3D</a></p></div>`
    ).join('');
    list.appendChild(r);
  }
}

// ---------- AR (WebXR, Android Chrome + ARCore) ----------
let xrHitSource = null, reticle = null, placed = false;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
async function initAR() {
  const btn = $('btn-ar');
  if (isIOS) {
    // iPhone/iPad: Safari has no WebXR; use Apple AR Quick Look with the posed 12-in USDZ
    btn.hidden = true; $('btn-ql').hidden = false;
    return;
  }
  const ok = navigator.xr && (await navigator.xr.isSessionSupported('immersive-ar').catch(() => false));
  if (!ok) {
    const native = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    // Android WebView (the APK) has no WebXR: live AR runs from the hosted web version in Chrome.
    const cfg = await fetch('config.json').then((r) => r.json()).catch(() => ({}));
    if (native && cfg.webUrl) { btn.disabled = false; btn.textContent = 'Live AR: open in Chrome'; btn.onclick = () => window.open(cfg.webUrl, '_system'); }
    else btn.textContent = native ? 'Live AR needs the web version in Chrome (see README)' : 'Live AR: use Chrome on an ARCore Android phone';
    return;
  }
  btn.disabled = false; btn.textContent = 'Start AR (live physics)';
  btn.onclick = startAR;
}
async function startAR() {
  const session = await navigator.xr.requestSession('immersive-ar', {
    requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay', 'local-floor'], domOverlay: { root: $('ar-overlay') },
  });
  renderer.xr.setReferenceSpaceType('local');
  await renderer.xr.setSession(session);
  scene.background = null; grid.visible = false; floor.visible = false; world.visible = false; placed = false;
  $('ar-overlay').classList.add('on'); $('ar-hint').style.display = 'flex';
  if (!reticle) {
    reticle = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.065, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2f7bff }));
    reticle.matrixAutoUpdate = false; scene.add(reticle);
  }
  reticle.visible = false;
  const viewer = await session.requestReferenceSpace('viewer');
  xrHitSource = await session.requestHitTestSource({ space: viewer });
  session.addEventListener('select', () => {
    if (!reticle.visible) return;
    // put the top of the ramp at the reticle; raise the world so the ramp's lowest end sits on the surface
    const p = new THREE.Vector3().setFromMatrixPosition(reticle.matrix);
    // floor of the sim = the real surface, so a robot that runs off the end lands on it
    world.position.set(p.x, p.y - ground.floorY, p.z);
    const cam = renderer.xr.getCamera(); const yaw = Math.atan2(cam.position.x - p.x, cam.position.z - p.z);
    world.rotation.set(0, yaw + Math.PI / 2, 0); // walker walks across the user's view
    world.visible = true; placed = true; $('ar-hint').style.display = 'none';
  });
  session.addEventListener('end', () => {
    xrHitSource = null; scene.background = bgColor; grid.visible = true; floor.visible = true; world.visible = true;
    world.position.set(0, 0, 0); world.rotation.set(0, 0, 0); $('ar-overlay').classList.remove('on'); resize(); restart();
  });
  $('ar-exit').onclick = () => session.end();
}
function updateAR() {
  const f = renderer.xr.getFrame(); if (!f || !xrHitSource || placed) { if (reticle && placed) reticle.visible = false; return; }
  const hits = f.getHitTestResults(xrHitSource);
  if (hits.length) { const pose = hits[0].getPose(renderer.xr.getReferenceSpace()); reticle.visible = true; reticle.matrix.fromArray(pose.transform.matrix); }
  else reticle.visible = false;
}

// "View model in your space": <model-viewer> -> Scene Viewer (Android) / Quick Look (iOS)
$('btn-viewer').onclick = () => $('viewer-dlg').showModal();

// ---------- boot ----------
setSliders();
resize();
restart();
initAR();
loadLessons().then(() => { if (location.hash === '#lessons') showView('lessons'); });
if (location.hash === '#throttle') showView('throttle');
if (location.hash === '#about' || location.hash === '#family-tree') showView('about');
window.__gnarly = {
  THREE, scene, camera, ui, restart, bodyGeom, snapCamera() { snapNext = true; },
  get walker() { return walker; }, get params() { return params; }, get gait() { return gait; }, get runner() { return runner; }, get ground() { return ground; },
  // test hook: set ramp (deg), leg (cm), mass ratio and restart
  set(gammaDeg, legCm, ratio) { params = withLegLength({ ...params, gammaDeg }, legCm / 100); params.mh = params.m * ratio; lastGuess = null; setSliders(); restart(); },
};
window.__labPlus = mountLabPlus({
  THREE, scene, world, camera, renderer, controls, showView,
  getParams: () => params,
  setParams: (p) => { params = p; },
  setLastGuess: (g) => { lastGuess = g; },
  getRunner: () => runner,
  getWalker: () => walker,
  getGait: () => gait,
  getUi: () => ui,
  getGround: () => ground,
  getPhaseOfA: () => phaseOfA,
  restart, rebuild, setSliders, updateReadouts,
  buildWalker, poseWalker, buildRamp, ghostifyWalker,
  makeGround, findGaitB, withLegLength, resonantRunnerParams, bodyGeom, RobotRunner, potentialPerStep, padHalfOf, SHAPE, RAMP_LEN,
});
if (location.hash === '#resonance') showView('resonance');

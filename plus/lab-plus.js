// RB-12 lab tools: stability map, ghost what-if, Socratic guide, share (beta), design challenges.
// Teaching-model software; not a measured result from a printed ResonantRunner.

import * as THREE from 'three';
import { RobotRunner, makeGround, findGaitB, withLegLength, potentialPerStep, padHalfOf, SHAPE, bodyGeom } from '../sim.js';

const GHOST_Z = 0.26;
const MAP = { origin: [0.15, 0, -0.72], size: [0.70, 0.28, 0.42], cap: 2.2 };

function $(id) { return document.getElementById(id); }
function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

function injectCss() {
  if (document.querySelector('link[data-plus]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.dataset.plus = '1';
  l.href = new URL('./lab-plus.css', import.meta.url).href;
  document.head.appendChild(l);
}

function packSetup(p) {
  return {
    g: +p.gammaDeg.toFixed(2),
    l: +p.l.toFixed(4),
    r: +(p.mh / p.m).toFixed(3),
    cg: +p.body.cgForward.toFixed(4),
    cu: +p.body.cgUp.toFixed(4),
    meta: +p.body.metaRatio.toFixed(3),
    pad: +padHalfOf(p).toFixed(4),
  };
}
function applySetup(p, s, withLegLengthFn) {
  let q = withLegLengthFn({ ...p, gammaDeg: s.g }, s.l);
  q.mh = q.m * s.r;
  q.body = { ...q.body, cgForward: s.cg, cgUp: s.cu, metaRatio: s.meta };
  if (s.pad != null) q.padHalf = s.pad;
  return q;
}

function rhoColor(rho) {
  if (rho == null || !Number.isFinite(rho)) return [0.12, 0.14, 0.22];
  if (rho < 1) {
    const t = Math.max(0, Math.min(1, rho)); // 0..1 greener when more stable
    return [0.08, 0.45 + 0.35 * (1 - t), 0.32];
  }
  const t = Math.max(0, Math.min(1, (rho - 1) / 1.2));
  return [0.85, 0.22 + 0.3 * (1 - t), 0.45];
}

export function mountLabPlus(api) {
  injectCss();
  const root = injectUI();
  const map = makeMap(api, root);
  const ghost = makeGhost(api, root);
  const tutor = makeTutor(api, root, { map, ghost });
  const design = makeDesign(api, root);
  const share = makeShare(api, root);
  mountResonance(api);
  parseIncoming(api);
  map.loadDefault();
  const ctl = {
    tick() { ghost.tick(); map.tick(); tutor.tick(); },
    onRestart() { ghost.onRestart(); map.onRestart(); tutor.onRestart(); design.onRestart(); share.onRestart(); },
  };
  ctl.onRestart();
  return ctl;
}

function injectUI() {
  const panel = $('panel');
  const box = el(`<div class="plus-tools" id="plus-tools">
    <div class="plus-tabs" role="tablist">
      <button type="button" data-plus="guide" class="on">Guide</button>
      <button type="button" data-plus="whatif">What-if</button>
      <button type="button" data-plus="map">Map</button>
      <button type="button" data-plus="design">Design</button>
      <button type="button" data-plus="share">Share <small>beta</small></button>
    </div>
    <div class="plus-pane on" data-pane="guide">
      <p class="plus-banner">Built-in lab guide — a rule-based tutor, not a cloud AI. It reads the live teaching-model state (CG / hip / metacenter, slope, |λ|, falls) and asks questions instead of giving answers.</p>
      <div class="tutor-q" id="tutor-q">Looking at the walker…</div>
      <div class="plus-row">
        <button type="button" id="tutor-next">Another question</button>
      </div>
      <div class="tutor-log" id="tutor-log"></div>
    </div>
    <div class="plus-pane" data-pane="whatif">
      <h3>Ghost what-if</h3>
      <p class="plus-note">The live walker keeps its current settings. The translucent ghost starts from the <b>same state</b> and takes the next steps with one change. Same teaching-model physics; the ghost is offset beside the ramp so it does not occupy the same space.</p>
      <label>What-if CG forward <b id="wif-cg-v"></b><input id="wif-cg" type="range" min="0" max="0.18" step="0.005"></label>
      <label>What-if slope <b id="wif-g-v"></b><input id="wif-g" type="range" min="0.5" max="7" step="0.1"></label>
      <label>What-if righting “spring” (metacenter ratio) <b id="wif-k-v"></b><input id="wif-k" type="range" min="0.6" max="2.6" step="0.05"></label>
      <div class="plus-row">
        <button type="button" class="primary" id="wif-run">Replay from this state</button>
        <button type="button" id="wif-clear">Clear ghost</button>
      </div>
      <p class="plus-note" id="wif-status">Set a slider, then replay.</p>
    </div>
    <div class="plus-pane" data-pane="map">
      <h3>Stability map</h3>
      <p class="plus-note">A 3D |λ| landscape over CG offset × ramp angle, computed from the same compass-gait solver as this lab (teaching model, not a hardware measurement). Green valleys are 1-step stable (|λ|₁ &lt; 1). You can orbit it in the 3D view; in WebXR it sits with the ramp so you can walk around it.</p>
      <label class="chk"><input type="checkbox" id="map-show" checked> Show map in 3D / AR view</label>
      <div class="plus-row">
        <button type="button" id="map-l1" class="primary">|λ|₁ (1-step)</button>
        <button type="button" id="map-l2">|λ|₂ (2-step)</button>
        <button type="button" id="map-frame">Look at map</button>
        <button type="button" id="map-recompute">Recompute for these settings</button>
      </div>
      <p class="map-status" id="map-status">Loading default grid…</p>
    </div>
    <div class="plus-pane" data-pane="design">
      <h3>Virtual design + challenges</h3>
      <p class="plus-banner">Scores come from this teaching-model simulation. Hardware verification with a printed ResonantRunner comes later.</p>
      <label>CG forward (× leg length) <b id="des-cg-v"></b><input id="des-cg" type="range" min="0" max="0.18" step="0.005"></label>
      <label>Foot pad half-length (× leg length) <b id="des-pad-v"></b><input id="des-pad" type="range" min="0.04" max="0.16" step="0.005"></label>
      <p class="plus-note">Leg length uses the slider above. A larger foot is more likely to catch the deck in this teaching model (trip).</p>
      <div class="plus-row">
        <button type="button" class="primary" id="ch-long">Challenge: longest walk on 3°</button>
        <button type="button" id="ch-energy">Challenge: lowest energy/step on 3°</button>
      </div>
      <p class="plus-score" id="ch-score"></p>
      <p class="plus-note">Local leaderboard (this browser only):</p>
      <ol class="lb-list" id="ch-lb"></ol>
    </div>
    <div class="plus-pane" data-pane="share">
      <h3>Shared lab <small>beta</small></h3>
      <p class="plus-banner">Beta: devices share the <b>walker setup</b> (slope, CG, length, foot), not a fused AR world coordinate system. A public PeerJS broker is used when the network allows it; otherwise copy a state link. No accounts and no personal data. Do not type names into the room code.</p>
      <div class="plus-row"><span class="share-code" id="share-code">————</span></div>
      <div class="plus-row">
        <button type="button" class="primary" id="share-host">Create room</button>
        <button type="button" id="share-copy">Copy room link</button>
        <button type="button" id="share-state">Copy setup link</button>
      </div>
      <p class="plus-note">Join: open a room link, or enter a code:</p>
      <div class="plus-row">
        <input id="share-join" placeholder="Room code" style="flex:1;min-width:8em;padding:6px 8px;border-radius:8px;border:1px solid #2a3a72;background:#121c3c;color:#fff">
        <button type="button" id="share-go">Join</button>
      </div>
      <canvas id="share-qr" width="132" height="132" hidden></canvas>
      <p class="plus-note" id="share-status">Not connected. You can still copy a setup link.</p>
    </div>
  </div>`);
  const phase = panel.querySelector('.phase');
  panel.insertBefore(box, phase || null);
  box.querySelectorAll('.plus-tabs button').forEach((b) => {
    b.onclick = () => {
      box.querySelectorAll('.plus-tabs button').forEach((x) => x.classList.toggle('on', x === b));
      box.querySelectorAll('.plus-pane').forEach((p) => p.classList.toggle('on', p.dataset.pane === b.dataset.plus));
    };
  });
  return box;
}

function parseIncoming(api) {
  const q = new URLSearchParams(location.search);
  const hash = new URLSearchParams((location.hash || '').replace(/^#/, ''));
  const setup = q.get('setup') || hash.get('setup');
  if (setup) {
    try {
      const s = JSON.parse(atob(setup.replace(/-/g, '+').replace(/_/g, '/')));
      api.setParams(applySetup(api.getParams(), s, withLegLength));
      api.setLastGuess(null);
      api.setSliders();
      api.restart();
    } catch (err) { console.warn('setup link', err); }
  }
}

/* ---------------- stability map ---------------- */
function makeMap(api, root) {
  const { THREE: T, world } = api;
  const group = new T.Group(); group.name = 'stability-map'; group.visible = true;
  world.add(group);
  const state = { grid: null, mode: 'rho', mesh: null, plane: null, dot: null, axes: [], recomputing: false };

  const status = () => $('map-status');
  function keyOf(p) {
    return [p.l.toFixed(3), (p.mh / p.m).toFixed(3), p.body.cgUp, p.body.metaRatio, p.body.metaDamping].join('|');
  }

  function buildMesh(grid) {
    group.clear();
    state.mesh = null; state.plane = null; state.dot = null;
    const { gams, cgs, rho, rho2 } = grid;
    const nx = gams.length, ny = cgs.length;
    const vals = state.mode === 'rho2' ? rho2 : rho;
    const [ox, oy, oz] = MAP.origin, [sx, sy, sz] = MAP.size;
    const cap = MAP.cap;
    const pos = [], col = [], idx = [];
    const height = (v) => (v == null ? 0 : Math.min(cap, Math.max(0, v)) / cap) * sy;
    const X = (i) => ox + (i / (nx - 1)) * sx;
    const Z = (j) => oz + (j / (ny - 1)) * sz;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const v = vals[j * nx + i];
        pos.push(X(i), oy + height(v), Z(j));
        const c = rhoColor(v);
        col.push(c[0], c[1], c[2]);
      }
    }
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new T.Mesh(geo, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, flatShading: true }));
    mesh.name = 'lambda-surface';
    group.add(mesh);
    const wire = new T.LineSegments(new T.WireframeGeometry(geo), new T.LineBasicMaterial({ color: 0x0b1530, transparent: true, opacity: 0.25 }));
    group.add(wire);
    // |λ| = 1 plane
    const y1 = oy + (1 / cap) * sy;
    const plane = new T.Mesh(
      new T.PlaneGeometry(sx, sz),
      new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, side: T.DoubleSide, depthWrite: false })
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(ox + sx / 2, y1, oz + sz / 2);
    group.add(plane);
    const dot = new T.Mesh(new T.SphereGeometry(0.018, 16, 12), new T.MeshBasicMaterial({ color: 0xffd23f }));
    dot.name = 'map-current';
    group.add(dot);
    // simple axis ticks as thin bars + a title plate
    const title = makeLabelSprite('CG offset × slope  →  |λ|', 0xff5fb8);
    title.position.set(ox + sx / 2, oy + sy + 0.06, oz + sz / 2);
    group.add(title);
    const lx = makeLabelSprite('slope →', 0x8fa0c8);
    lx.position.set(ox + sx, oy + 0.02, oz - 0.02);
    group.add(lx);
    const lz = makeLabelSprite('↑ CG', 0x8fa0c8);
    lz.position.set(ox - 0.04, oy + 0.02, oz + sz);
    group.add(lz);
    state.mesh = mesh; state.plane = plane; state.dot = dot; state.grid = grid;
    placeDot();
  }

  function makeLabelSprite(text, color) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const x = c.getContext('2d');
    x.clearRect(0, 0, 512, 96);
    x.fillStyle = 'rgba(5,10,24,0.0)';
    x.fillRect(0, 0, 512, 96);
    x.font = '700 36px system-ui, sans-serif';
    x.fillStyle = '#' + color.toString(16).padStart(6, '0');
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(text, 256, 48);
    const tex = new T.CanvasTexture(c);
    const mat = new T.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const s = new T.Sprite(mat);
    s.scale.set(0.36, 0.07, 1);
    s.renderOrder = 8;
    return s;
  }

  function placeDot() {
    if (!state.dot || !state.grid) return;
    const p = api.getParams();
    const g = api.getGait();
    const { gams, cgs } = state.grid;
    const vals = state.mode === 'rho2' ? state.grid.rho2 : state.grid.rho;
    const nx = gams.length;
    const u = (p.gammaDeg - gams[0]) / (gams[gams.length - 1] - gams[0]);
    const v = (p.body.cgForward - cgs[0]) / (cgs[cgs.length - 1] - cgs[0]);
    const [ox, oy, oz] = MAP.origin, [sx, sy, sz] = MAP.size;
    const rhoNow = g && g.ok ? (state.mode === 'rho2' ? g.rho2 : g.rho) : null;
    const y = oy + ((rhoNow == null ? 0 : Math.min(MAP.cap, Math.max(0, rhoNow)) / MAP.cap) * sy) + 0.02;
    state.dot.position.set(ox + Math.min(1, Math.max(0, u)) * sx, y, oz + Math.min(1, Math.max(0, v)) * sz);
    state.dot.material.color.setHex(rhoNow != null && rhoNow < 1 ? 0x7dffb0 : 0xffd23f);
  }

  async function loadDefault() {
    try {
      const r = await fetch(new URL('./stab-grid-default.json', import.meta.url));
      const grid = await r.json();
      buildMesh(grid);
      status().textContent = 'Default grid (standard 25 cm lab settings). ' + grid.n + ' points. Recompute after you change mass, length, or metacenter ratio.';
    } catch (e) {
      status().textContent = 'Default grid missing — use Recompute.';
    }
  }

  function recompute() {
    if (state.recomputing) return;
    state.recomputing = true;
    status().textContent = 'Computing |λ| grid in a background worker…';
    const p = api.getParams();
    const nx = 13, ny = 9;
    const gams = Array.from({ length: nx }, (_, i) => 0.5 + i * (6.5 / (nx - 1)));
    const cgs = Array.from({ length: ny }, (_, i) => 0 + i * (0.18 / (ny - 1)));
    const worker = new Worker(new URL('./stab-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const d = e.data;
      if (d.type === 'progress') status().textContent = 'Computing |λ| grid… ' + d.done + ' / ' + d.total;
      if (d.type === 'grid') {
        buildMesh(d);
        status().textContent = 'Grid updated for this mass, length, and body setting. Teaching model, not hardware.';
        state.recomputing = false;
        worker.terminate();
      }
    };
    worker.onerror = (err) => {
      status().textContent = 'Worker failed — still showing the previous grid.';
      state.recomputing = false;
      worker.terminate();
      console.warn(err);
    };
    const body = { ...p.body };
    worker.postMessage({ l: p.l, m: p.m, mh: p.mh, a: p.a, b: p.b, body, cgs, gams });
  }

  $('map-show').onchange = () => { group.visible = $('map-show').checked; };
  $('map-l1').onclick = () => { state.mode = 'rho'; $('map-l1').classList.add('primary'); $('map-l2').classList.remove('primary'); if (state.grid) buildMesh(state.grid); };
  $('map-l2').onclick = () => { state.mode = 'rho2'; $('map-l2').classList.add('primary'); $('map-l1').classList.remove('primary'); if (state.grid) buildMesh(state.grid); };
  $('map-recompute').onclick = recompute;
  $('map-frame').onclick = () => {
    const { camera, controls } = api;
    controls.target.set(MAP.origin[0] + MAP.size[0] / 2, MAP.origin[1] + 0.1, MAP.origin[2] + MAP.size[2] / 2);
    camera.position.set(MAP.origin[0] + 0.3, 0.55, MAP.origin[2] + 0.85);
    api.getUi().follow = false;
  };

  return {
    loadDefault, placeDot,
    tick() { placeDot(); },
    onRestart() { placeDot(); },
    currentRho() { const g = api.getGait(); return g && g.ok ? { rho: g.rho, rho2: g.rho2 } : null; },
  };
}

/* ---------------- ghost what-if ---------------- */
function makeGhost(api, root) {
  const st = { runner: null, walker: null, ramp: null, ground: null, snap: null, phaseOfA: true, status: $('wif-status') };
  const p0 = api.getParams();
  $('wif-cg').value = p0.body.cgForward;
  $('wif-g').value = p0.gammaDeg;
  $('wif-k').value = p0.body.metaRatio;
  const syncLabels = () => {
    $('wif-cg-v').textContent = (+$('wif-cg').value).toFixed(3) + ' × l';
    $('wif-g-v').textContent = (+$('wif-g').value).toFixed(1) + '°';
    $('wif-k-v').textContent = (+$('wif-k').value).toFixed(2);
  };
  syncLabels();
  ['wif-cg', 'wif-g', 'wif-k'].forEach((id) => $(id).addEventListener('input', syncLabels));

  function clear() {
    const { world } = api;
    if (st.walker) world.remove(st.walker);
    if (st.ramp) world.remove(st.ramp);
    st.walker = st.ramp = st.runner = st.ground = null;
    st.status.textContent = 'Ghost cleared.';
  }

  function snapshot() {
    const R = api.getRunner();
    if (!R || R.mode !== 'walk') return null;
    return {
      s: R.s.slice(),
      foot: R.foot.slice(),
      t: R.t,
      flex: R.flex,
      steps: R.steps,
      period: R.opts.period,
      knees: R.opts.knees,
      phaseOfA: api.getPhaseOfA(),
    };
  }

  function run() {
    const R = api.getRunner();
    if (!R) { st.status.textContent = 'No walker yet.'; return; }
    const snap = snapshot();
    if (!snap) { st.status.textContent = 'The live walker is not mid-step (it may have fallen). Reset, walk, then replay.'; return; }
    st.snap = snap;
    const base = api.getParams();
    let p = { ...base, body: { ...base.body }, gammaDeg: +$('wif-g').value };
    p.body = { ...p.body, cgForward: +$('wif-cg').value, metaRatio: +$('wif-k').value };
    p._bg = undefined;
    const gnd = makeGround(p.gammaDeg, api.RAMP_LEN);
    st.ground = gnd;
    const g = findGaitB(p);
    const period = g.ok ? g.period : snap.period;
    st.runner = new RobotRunner(p, snap.s, gnd, { knees: snap.knees, period });
    st.runner.foot = snap.foot.slice();
    st.runner.t = snap.t;
    st.runner.flex = snap.flex;
    st.phaseOfA = snap.phaseOfA;
    st.runner.onStep = () => { st.phaseOfA = !st.phaseOfA; };
    const { world, buildWalker, ghostifyWalker, buildRamp, poseWalker } = api;
    if (st.walker) world.remove(st.walker);
    if (st.ramp) world.remove(st.ramp);
    st.ramp = buildRamp(p.gammaDeg, api.RAMP_LEN, Math.max(0.25, p.l * 0.9), gnd.thick);
    st.ramp.position.z = GHOST_Z;
    st.ramp.traverse((o) => {
      if (o.isMesh && o.material) {
        o.material = o.material.clone();
        o.material.transparent = true;
        o.material.opacity = 0.45;
        o.material.depthWrite = false;
      }
    });
    st.walker = ghostifyWalker(buildWalker(p.l, p), 0.42);
    st.walker.position.z = GHOST_Z;
    world.add(st.ramp, st.walker);
    poseWalker(st.walker, st.runner.pose(), st.phaseOfA);
    const bits = [];
    if (Math.abs(p.gammaDeg - base.gammaDeg) > 1e-6) bits.push('slope ' + p.gammaDeg.toFixed(1) + '°');
    if (Math.abs(p.body.cgForward - base.body.cgForward) > 1e-6) bits.push('CG ' + p.body.cgForward.toFixed(3));
    if (Math.abs(p.body.metaRatio - base.body.metaRatio) > 1e-6) bits.push('metacenter ratio ' + p.body.metaRatio.toFixed(2));
    st.status.textContent = 'Ghost running with ' + (bits.join(', ') || 'the same settings') + ' from the captured state.';
  }

  $('wif-run').onclick = run;
  $('wif-clear').onclick = clear;
  // dragging also arms a replay on change (not on every input, to avoid storms)
  ['wif-cg', 'wif-g', 'wif-k'].forEach((id) => $(id).addEventListener('change', run));

  return {
    tick() {
      if (!st.runner || !st.walker) return;
      const ui = api.getUi();
      if (ui.playing) st.runner.advance((1 / 60) * ui.speed); // clock is consumed by the main loop; use a stable step
      api.poseWalker(st.walker, st.runner.pose(), st.phaseOfA);
      if (st.runner.fell && st.status && !st.status.dataset.fell) {
        st.status.dataset.fell = '1';
        st.status.textContent = 'Ghost fell: ' + (st.runner.fallReason || 'lost balance') + '. The live walker is unchanged.';
      }
    },
    onRestart() {
      // keep ghost unless the live reset should clear it — keep, but drop the fell flag so a new replay can talk
      if (st.status) delete st.status.dataset.fell;
    },
    clear,
    isRunning() { return !!(st.runner && !st.runner.fell); },
    lastFall() { return st.runner && st.runner.fell ? st.runner.fallReason : ''; },
  };
}

/* ---------------- Socratic guide ---------------- */
function makeTutor(api, root, ctx) {
  const qEl = $('tutor-q'), logEl = $('tutor-log');
  const seen = new Set();
  const log = [];
  let lastAsk = 0, lastFall = '', lastMode = 'walk', idx = 0;
  const questions = [];

  function say(id, text, force) {
    if (!force && seen.has(id)) return false;
    seen.add(id);
    qEl.textContent = text;
    log.unshift(text);
    if (log.length > 8) log.pop();
    logEl.innerHTML = log.slice(1).map((t) => '<div>' + t + '</div>').join('');
    lastAsk = performance.now();
    return true;
  }

  function consider(force) {
    const R = api.getRunner();
    const p = api.getParams();
    const g = api.getGait();
    const now = performance.now();
    if (!force && now - lastAsk < 4000) return;
    const pool = [];
    if (!R) { say('boot', 'The walker is a compass-gait teaching model. Before you change anything: where do you expect the CG to sit relative to the hip?', force); return; }

    if (R.fell && R.fallReason !== lastFall) {
      lastFall = R.fallReason;
      pool.push(['fall-' + R.fallReason, 'It fell — the sim says “' + R.fallReason + '”. Which marker would you check first, the CG or the metacenter, and why?']);
    } else if (!R.fell) {
      lastFall = '';
    }
    const bg = R.bg || bodyGeom(p);
    if (bg.hMeta <= bg.cu + 1e-6) {
      pool.push(['m-below', 'Look at the pink MC and the yellow CG. If M is not above the CG, what happens to the “righting” moment in this teaching model?']);
    }
    if (g && g.ok) {
      if (g.rho >= 1 && g.rho2 < 1) pool.push(['p2', '|λ|₁ is at or above 1, but |λ|₂ is still under 1. What kind of gait does Volume 2 warn you to look for?']);
      else if (g.rho >= 1) pool.push(['unst', '|λ|₁ is ' + g.rho.toFixed(2) + ', which is not less than 1. What should you watch for in the next few steps — and what would you change first, slope or CG?']);
      else if (g.rho < 0.7) pool.push(['stable', '|λ|₁ is ' + g.rho.toFixed(2) + '. That looks like a stable valley on the map. What do you think happens to this number if you steepen the ramp one degree?']);
    } else {
      pool.push(['nogaid', 'The solver did not find a periodic gait for this setting. Is that the same thing as “it will definitely fall this step,” or not?']);
    }
    if (p.gammaDeg >= 6) pool.push(['steep', 'You are on a ' + p.gammaDeg.toFixed(1) + '° slope. Where do you expect today’s CG to sit on the stability map — in a green valley, or up the red side?']);
    if (p.body.cgForward < 0.02) pool.push(['cg0', 'CG offset is almost zero. In the ResonantRunner layout the deck CG is supposed to sit forward of the hip. What does “forward” do for a downhill walker?']);
    if (p.body.metaRatio < 1) pool.push(['meta1', 'Metacenter ratio is under 1, so M is not above the CG. Before you press Reset: which way should the deck pitch if it is disturbed?']);
    if (ctx.ghost && ctx.ghost.lastFall()) pool.push(['ghost', 'The ghost fell with the what-if settings, and the live walker is still going. What was the one change you made, and why might that have left the stable valley?']);
    if (padHalfOf(p) > 0.12) pool.push(['foot', 'That is a long foot pad in this teaching model. If it trips, is the cause more likely a stability |λ| problem, or a swing-foot clearance problem?']);

    if (!pool.length) {
      pool.push(['open', 'The three labels — CG, HIP, MC — move with the walker. If you paused right now, how would you explain the dashed line that connects them?']);
    }
    // rotate through unused, then any
    const fresh = pool.filter((x) => !seen.has(x[0]));
    const pick = (fresh.length ? fresh : pool)[idx % (fresh.length ? fresh.length : pool.length)];
    idx++;
    say(pick[0], pick[1], force || !seen.has(pick[0]));
  }

  $('tutor-next').onclick = () => consider(true);
  setTimeout(() => say('hello', 'Hi — I am a built-in lab guide, not a cloud model. I can see the teaching-model CG, hip, metacenter, slope, |λ|, and falls. I’ll ask questions; I will not solve the lab for you. What is the walker doing right now?', true), 600);

  return {
    tick() { consider(false); },
    onRestart() { consider(false); },
  };
}

/* ---------------- design + challenges ---------------- */
const LB_KEY = 'gnarly-challenges-v1';

function makeDesign(api, root) {
  const sync = () => {
    const p = api.getParams();
    $('des-cg').value = p.body.cgForward;
    $('des-cg-v').textContent = p.body.cgForward.toFixed(3);
    const pad = padHalfOf(p);
    $('des-pad').value = pad;
    $('des-pad-v').textContent = pad.toFixed(3);
    renderLb();
  };
  sync();
  $('des-cg').addEventListener('input', () => { $('des-cg-v').textContent = (+$('des-cg').value).toFixed(3); });
  $('des-pad').addEventListener('input', () => { $('des-pad-v').textContent = (+$('des-pad').value).toFixed(3); });
  function applyDesign() {
    const p = api.getParams();
    p.body = { ...p.body, cgForward: +$('des-cg').value };
    p.padHalf = +$('des-pad').value;
    api.setParams(p);
    api.setLastGuess(null);
    api.setSliders();
    api.restart();
  }
  $('des-cg').addEventListener('change', applyDesign);
  $('des-pad').addEventListener('change', applyDesign);

  function loadLb() {
    try { return JSON.parse(localStorage.getItem(LB_KEY) || '[]'); } catch { return []; }
  }
  function saveLb(rows) { localStorage.setItem(LB_KEY, JSON.stringify(rows.slice(0, 40))); }
  function renderLb() {
    const rows = loadLb();
    $('ch-lb').innerHTML = rows.slice(0, 8).map((r) =>
      '<li><span>' + r.kind + ' · ' + r.score + '</span><span>' + r.note + '</span></li>'
    ).join('') || '<li>No scores yet in this browser.</li>';
  }

  function runChallenge(kind) {
    const live = api.getParams();
    let p = withLegLength({ ...live, body: { ...live.body }, padHalf: padHalfOf(live), gammaDeg: 3 }, live.l);
    p.mh = live.mh; p.m = live.m;
    const RAMP = 8.0; // longer virtual ramp so "longest walk" is not always the board end
    const gnd = makeGround(3, RAMP);
    const g = findGaitB(p);
    $('ch-score').textContent = 'Running the 3° challenge in the teaching model…';
    const start = g.ok ? g.state : (api.getRunner() ? api.getRunner().s.slice() : [-0.2, 0.2, 3 * Math.PI / 180, 1, 0.4, 0]);
    const R = new RobotRunner(p, start, gnd, { knees: true, period: g.ok ? g.period : 0.4 * Math.sqrt(p.l / 0.25) });
    const t0 = performance.now();
    function stepChunk() {
      for (let i = 0; i < 400 && !R.resting; i++) R.advance(1 / 120);
      if (!R.resting && performance.now() - t0 < 4000) { requestAnimationFrame(stepChunk); return; }
      const dist = Math.hypot(R.foot[0], R.foot[1]);
      const steps = R.steps;
      const stepLen = g.ok ? g.stepLength : (steps ? dist / steps : 0);
      const e = potentialPerStep(p, stepLen);
      let score, note, good;
      if (kind === 'long') {
        score = (dist * 100).toFixed(1) + ' cm / ' + steps + ' steps';
        note = 'l=' + Math.round(p.l * 100) + 'cm CG=' + p.body.cgForward.toFixed(3);
        good = dist;
        $('ch-score').textContent = 'Longest walk on 3°: ' + score + (R.fell ? ' — then fell (' + R.fallReason + ').' : ' — reached the end of the 8 m virtual ramp.') + ' Simulation only.';
      } else {
        if (!g.ok || steps < 2) {
          $('ch-score').textContent = 'Energy/step: no stable gait to score (the walker did not take two clean steps). Simulation only.';
          return;
        }
        score = e.toFixed(4) + ' J/step';
        note = 'step ' + (stepLen * 100).toFixed(1) + ' cm · l=' + Math.round(p.l * 100) + 'cm';
        good = -e; // lower energy is better
        $('ch-score').textContent = 'Lowest energy per step on 3°: ' + score + ' (gravitational potential given up per step, mg Δh). Teaching estimate, not a measured motor cost.';
      }
      const rows = loadLb();
      rows.unshift({ kind: kind === 'long' ? 'Long walk @3°' : 'Energy/step @3°', score, note, t: Date.now(), good });
      rows.sort((a, b) => (b.good || 0) - (a.good || 0));
      saveLb(rows);
      renderLb();
    }
    requestAnimationFrame(stepChunk);
  }
  $('ch-long').onclick = () => runChallenge('long');
  $('ch-energy').onclick = () => runChallenge('energy');
  return { onRestart: sync };
}

/* ---------------- share (beta) ---------------- */
function encodeSetup(p) {
  const s = JSON.stringify(packSetup(p));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function roomId() {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += a[Math.floor(Math.random() * a.length)];
  return s;
}
function labUrl(extra) {
  const u = new URL(location.href);
  u.hash = '';
  // keep path to lab.html
  if (!/lab\.html/.test(u.pathname)) u.pathname = u.pathname.replace(/\/?$/, '/') + 'lab.html';
  u.search = '';
  if (extra) Object.entries(extra).forEach(([k, v]) => u.searchParams.set(k, v));
  return u.toString();
}

function makeShare(api, root) {
  const st = { peer: null, conns: [], id: null, applying: false };
  const status = (t) => { $('share-status').textContent = t; };

  function broadcast() {
    if (st.applying || !st.conns.length) return;
    const msg = JSON.stringify({ t: 'setup', s: packSetup(api.getParams()) });
    st.conns.forEach((c) => { try { c.send(msg); } catch {} });
  }
  function onData(raw) {
    try {
      const m = JSON.parse(raw);
      if (m.t !== 'setup' || !m.s) return;
      st.applying = true;
      api.setParams(applySetup(api.getParams(), m.s, withLegLength));
      api.setLastGuess(null);
      api.setSliders();
      api.restart();
      st.applying = false;
      status('Applied a setup from the room.');
    } catch {}
  }
  function hookConn(c) {
    st.conns.push(c);
    c.on('data', onData);
    c.on('close', () => { st.conns = st.conns.filter((x) => x !== c); });
    c.on('open', () => { broadcast(); status('Connected in room ' + st.id + '. Setup will sync both ways.'); });
  }

  async function loadPeer() {
    if (window.Peer) return window.Peer;
    await new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
      s.onload = res; s.onerror = () => rej(new Error('PeerJS CDN blocked'));
      document.head.appendChild(s);
    });
    return window.Peer;
  }

  async function host() {
    try {
      const Peer = await loadPeer();
      const id = roomId();
      const peer = new Peer(id, { debug: 0 });
      st.peer = peer; st.id = id;
      $('share-code').textContent = id;
      peer.on('open', () => {
        status('Room open on the public PeerJS broker. Share the room link. This is beta and may fail on some networks.');
        showQr(labUrl({ room: id }));
      });
      peer.on('connection', hookConn);
      peer.on('error', (e) => status('Peer error: ' + (e.type || e.message) + '. Use a setup link instead.'));
    } catch (e) {
      status('Could not reach the public broker. Use “Copy setup link” instead.');
    }
  }

  async function join(id) {
    id = (id || '').trim().toUpperCase();
    if (!id) return;
    try {
      const Peer = await loadPeer();
      const peer = new Peer({ debug: 0 });
      st.peer = peer; st.id = id;
      $('share-code').textContent = id;
      peer.on('open', () => {
        const c = peer.connect(id, { reliable: true });
        hookConn(c);
        status('Joining ' + id + '…');
      });
      peer.on('error', (e) => status('Join failed: ' + (e.type || e.message) + '. Try a setup link.'));
    } catch (e) {
      status('Could not reach the public broker. Ask for a setup link instead.');
    }
  }

  (function loadQrious() {
    if (window.QRious || document.querySelector('script[data-qrious]')) return;
    const s = document.createElement('script');
    s.dataset.qrious = '1';
    s.src = 'https://unpkg.com/qrious@4.0.2/dist/qrious.min.js';
    s.onerror = () => {};
    document.head.appendChild(s);
  })();
  function showQr(url) {
    const c = $('share-qr');
    c.hidden = false;
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 132, 132);
    x.fillStyle = '#111';
    x.font = '10px ui-monospace, monospace';
    // Tiny fallback "QR": draw a labelled box; optional QRious if present
    if (window.QRious) {
      try { new window.QRious({ element: c, value: url, size: 132, background: '#fff', foreground: '#0b1530' }); return; } catch {}
    }
    x.fillText('Scan / open:', 8, 18);
    const words = url.split(/(.{18})/).filter(Boolean);
    words.slice(0, 8).forEach((w, i) => x.fillText(w, 8, 36 + i * 12));
  }

  $('share-host').onclick = host;
  $('share-go').onclick = () => join($('share-join').value);
  $('share-copy').onclick = async () => {
    const id = st.id || $('share-code').textContent;
    if (!id || id === '————') { status('Create a room first, or just copy a setup link.'); return; }
    const url = labUrl({ room: id });
    try { await navigator.clipboard.writeText(url); status('Room link copied.'); } catch { status(url); }
    showQr(url);
  };
  $('share-state').onclick = async () => {
    const url = labUrl({ setup: encodeSetup(api.getParams()) });
    try { await navigator.clipboard.writeText(url); status('Setup link copied. Anyone who opens it gets these sliders, no broker needed.'); } catch { status(url); }
    showQr(url);
  };

  // broadcast on restart (param changes)
  const orig = api.restart;
  // we cannot wrap api.restart (it's already the live function); onRestart in the controller calls share? 
  // Hook via Mutation: call broadcast from onRestart of the top-level by adding here:
  const iv = setInterval(() => { if (st.conns.length) broadcast(); }, 2500);

  const q = new URLSearchParams(location.search);
  if (q.get('room')) join(q.get('room'));

  return { onRestart() { broadcast(); }, _iv: iv };
}

/* ---------------- resonance thread ---------------- */
function mountResonance(api) {
  const nav = document.querySelector('header nav');
  if (!nav || nav.querySelector('[data-view="resonance"]')) return;
  const btn = document.createElement('button');
  btn.className = 'tab';
  btn.dataset.view = 'resonance';
  btn.textContent = 'Resonance';
  const about = nav.querySelector('[data-view="about"]');
  if (about) nav.insertBefore(btn, about);
  else nav.appendChild(btn);
  const sec = el(`<section id="view-resonance" class="view">
    <h2>Resonance thread</h2>
    <p class="muted">One spring–mass oscillator, then the same numbers mapped onto a leg swing, a wing stroke, and a knee lock. Natural frequency ω₀ = √(k/m). This panel is a teaching model. The wing and knee maps are analogies to the Avian Wing Emulator and the passive exoskeleton knee-lock bridges, not flight tests or clinical results.</p>
    <div class="res-grid">
      <canvas id="res-canvas" width="800" height="420" aria-label="Spring-mass oscillator"></canvas>
      <div>
        <div class="res-modes">
          <button type="button" data-mode="free" class="on">Spring–mass</button>
          <button type="button" data-mode="leg">Leg swing</button>
          <button type="button" data-mode="wing">Wing stroke</button>
          <button type="button" data-mode="knee">Knee lock</button>
        </div>
        <label>Stiffness k <b id="res-k-v"></b><input id="res-k" type="range" min="5" max="400" step="1" value="80"></label>
        <label>Mass m <b id="res-m-v"></b><input id="res-m" type="range" min="0.05" max="5" step="0.05" value="0.5"></label>
        <label>Damping c <b id="res-c-v"></b><input id="res-c" type="range" min="0" max="8" step="0.05" value="0.4"></label>
        <div class="plus-row">
          <button type="button" id="res-nudge">Nudge</button>
          <button type="button" id="res-reset">Reset displacement</button>
        </div>
        <div class="res-read">
          <div><small>Natural frequency ω₀</small><b id="res-w0">–</b></div>
          <div><small>Period</small><b id="res-T">–</b></div>
          <div><small>Damping ratio ζ</small><b id="res-z">–</b></div>
          <div><small>Energy ½kx²+½mv²</small><b id="res-E">–</b></div>
        </div>
        <p class="plus-note" id="res-explain"></p>
      </div>
    </div>
  </section>`);
  document.querySelector('main').appendChild(sec);
  btn.onclick = () => api.showView('resonance');

  const st = { mode: 'free', x: 0.25, v: 0, last: performance.now(), running: false };
  const explain = {
    free: 'A free spring–mass–damper. Tune k and m and watch ω₀ and the energy decay. This is the same idea as elastic storage in the lessons: put energy in at the right frequency, not by fighting the spring.',
    leg: 'Teaching map: treat the swing leg as this oscillator. The lab’s pendulum ½-period is 2π√(b/g)/2. Here you can match ω₀ to a chosen swing and see the energy in the “tendon.” Not a fitted model of the printed walker.',
    wing: 'Teaching map to the Avian Wing Emulator bridge (Lesson 4): the same (k, m, c) as a flapping oscillator. Archive notes propose a nonlinear elastic elbow; this panel stays linear on purpose. Not a flight test and not a claim about lift.',
    knee: 'Teaching map to the passive knee-lock bridge (Lesson 6): high k is “stance lock,” low k is “swing free.” A quasi-passive exo idea, not a measured result for the Chance Robotics knee-lock part and not a clinical claim.',
  };

  const canvas = () => $('res-canvas');
  function labels() {
    const k = +$('res-k').value, m = +$('res-m').value, c = +$('res-c').value;
    $('res-k-v').textContent = k.toFixed(0) + ' N/m';
    $('res-m-v').textContent = m.toFixed(2) + ' kg';
    $('res-c-v').textContent = c.toFixed(2) + ' N·s/m';
    const w0 = Math.sqrt(k / m);
    const z = c / (2 * Math.sqrt(k * m));
    const T = 2 * Math.PI / w0;
    $('res-w0').textContent = w0.toFixed(2) + ' rad/s  ·  ' + (w0 / (2 * Math.PI)).toFixed(2) + ' Hz';
    $('res-T').textContent = T.toFixed(3) + ' s';
    $('res-z').textContent = z.toFixed(3) + (z < 1 ? ' (underdamped)' : z === 1 ? ' (critical)' : ' (overdamped)');
    const E = 0.5 * k * st.x * st.x + 0.5 * m * st.v * st.v;
    $('res-E').textContent = E.toFixed(3) + ' J';
    $('res-explain').textContent = explain[st.mode];
    return { k, m, c, w0, z, T, E };
  }

  function step(dt) {
    const { k, m, c } = labels();
    const n = Math.max(1, Math.round(dt / 0.002));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = (-c * st.v - k * st.x) / m;
      st.v += a * h;
      st.x += st.v * h;
    }
  }

  function draw() {
    const c = canvas(); if (!c) return;
    const x = c.getContext('2d');
    const W = c.width, H = c.height;
    x.fillStyle = '#070d22'; x.fillRect(0, 0, W, H);
    const midY = st.mode === 'free' ? H * 0.55 : H * 0.62;
    const amp = Math.min(W * 0.28, 180);
    const px = W * 0.5 + st.x * amp * 2;
    const { k } = labels();
    // spring + mass
    if (st.mode === 'free' || st.mode === 'knee') {
      x.strokeStyle = '#8fa0c8'; x.lineWidth = 2;
      const x0 = 80, y0 = midY;
      x.beginPath(); x.moveTo(40, y0 - 40); x.lineTo(40, y0 + 40); x.stroke();
      // zigzag spring
      x.strokeStyle = st.mode === 'knee' && k > 200 ? '#7dffb0' : '#2f7bff';
      x.beginPath(); x.moveTo(40, y0);
      const segs = 10, x1 = px - 30;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        x.lineTo(40 + (x1 - 40) * t, y0 + ((i % 2 ? 1 : -1) * (st.mode === 'knee' && k > 200 ? 6 : 16)));
      }
      x.stroke();
      x.fillStyle = st.mode === 'knee' && k > 200 ? '#7dffb0' : '#ffd23f';
      x.beginPath(); x.arc(px, midY, 22, 0, 7); x.fill();
      x.fillStyle = '#8fa0c8'; x.font = '13px system-ui';
      x.fillText(st.mode === 'knee' ? (k > 200 ? 'stance lock (high k)' : 'swing free (lower k)') : 'mass m', px - 40, midY + 44);
    }
    if (st.mode === 'leg') {
      const hipX = W * 0.5, hipY = 80;
      const ang = -0.15 + st.x * 1.4;
      const L = 200;
      x.strokeStyle = '#d62828'; x.lineWidth = 10; x.lineCap = 'round';
      x.beginPath(); x.moveTo(hipX, hipY); x.lineTo(hipX + L * Math.sin(ang), hipY + L * Math.cos(ang)); x.stroke();
      x.fillStyle = '#1f4fd8'; x.beginPath(); x.arc(hipX, hipY, 14, 0, 7); x.fill();
      x.fillStyle = '#8fa0c8'; x.font = '13px system-ui'; x.fillText('swing leg (teaching map)', 20, H - 16);
    }
    if (st.mode === 'wing') {
      const rootX = W * 0.28, rootY = H * 0.5;
      const ang = -0.6 + st.x * 1.2;
      x.strokeStyle = '#1f4fd8'; x.lineWidth = 8;
      x.beginPath(); x.moveTo(rootX - 30, rootY); x.lineTo(rootX, rootY); x.stroke();
      x.fillStyle = '#00b4ff'; x.fillRect(rootX - 54, rootY - 8, 28, 16);
      x.strokeStyle = '#222'; x.lineWidth = 6;
      const tipX = rootX + 220 * Math.cos(ang), tipY = rootY + 220 * Math.sin(ang);
      x.beginPath(); x.moveTo(rootX, rootY); x.lineTo(tipX, tipY); x.stroke();
      x.fillStyle = 'rgba(90,50,30,0.85)';
      x.beginPath(); x.moveTo(rootX, rootY);
      x.lineTo(rootX + 200 * Math.cos(ang + 0.25), rootY + 160 * Math.sin(ang + 0.25));
      x.lineTo(tipX, tipY); x.closePath(); x.fill();
      x.fillStyle = '#8fa0c8'; x.font = '13px system-ui'; x.fillText('wing stroke (teaching map, not the CAD lift claim)', 20, H - 16);
    }
    // energy bar
    const E = 0.5 * (+$('res-k').value) * st.x * st.x + 0.5 * (+$('res-m').value) * st.v * st.v;
    const eMax = 0.5 * (+$('res-k').value) * 0.35 * 0.35 + 0.05;
    x.fillStyle = '#1d2a52'; x.fillRect(W - 28, 20, 10, H - 40);
    x.fillStyle = '#ff5fb8';
    const eh = Math.min(H - 40, (E / eMax) * (H - 40));
    x.fillRect(W - 28, 20 + (H - 40) - eh, 10, eh);
  }

  function loop(ts) {
    const vis = $('view-resonance') && $('view-resonance').classList.contains('active');
    const dt = Math.min(0.04, (ts - st.last) / 1000); st.last = ts;
    if (vis) { step(dt); draw(); }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
  ['res-k', 'res-m', 'res-c'].forEach((id) => $(id).addEventListener('input', labels));
  sec.querySelectorAll('.res-modes button').forEach((b) => {
    b.onclick = () => {
      st.mode = b.dataset.mode;
      sec.querySelectorAll('.res-modes button').forEach((x) => x.classList.toggle('on', x === b));
      labels();
    };
  });
  $('res-nudge').onclick = () => { st.v += 1.2; };
  $('res-reset').onclick = () => { st.x = 0.25; st.v = 0; };
  labels();
}

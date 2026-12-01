// Procedural ResonantRunner-style walker + ramp, with an STL->GLB asset-swap hook.
// Colours follow the photos on the Cults3D listing: blue hip frame, red legs.
import * as THREE from 'three';
import { SHAPE } from './sim.js';

export const COLORS = { pelvis: 0x1f4fd8, leg: 0xd62828, foot: 0xd62828, cord: 0x222222, ramp: 0xc9b38a, knee: 0xeeeeee };

function mat(c, opts = {}) { return new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.05, ...opts }); }

// One leg = hip pivot group -> thigh -> knee group -> shank -> foot.
// Pivot at the hip; leg hangs along -Y; total length = l.
function makeLeg(l, side, padHalf = SHAPE.padHalf) {
  const hip = new THREE.Group(); hip.name = `leg_${side}`;
  const w = l * 0.09, d = l * 0.06;
  const thigh = new THREE.Mesh(new THREE.BoxGeometry(w, l / 2, d), mat(COLORS.leg));
  thigh.position.y = -l / 4; thigh.name = 'thigh'; thigh.castShadow = true;
  const knee = new THREE.Group(); knee.position.y = -l / 2; knee.name = `knee_${side}`;
  const kneeCap = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.45, w * 0.45, d * 1.4, 16), mat(COLORS.knee));
  kneeCap.rotation.x = Math.PI / 2;
  const pt = SHAPE.padThick * l, sh = l / 2 - pt * 1.4;
  const shank = new THREE.Mesh(new THREE.BoxGeometry(w * 0.85, sh, d), mat(COLORS.leg));
  shank.position.y = -sh / 2; shank.name = 'shank'; shank.castShadow = true;
  // foot pad on an ankle pin at the sole: lies flat on the ramp (matches sim.js SHAPE)
  const ankle = new THREE.Group(); ankle.position.y = -l / 2; ankle.name = `ankle_${side}`;
  const foot = new THREE.Mesh(new THREE.BoxGeometry(2 * padHalf * l, pt, d * 1.8), mat(COLORS.foot));
  foot.position.y = pt / 2; foot.name = 'foot'; foot.castShadow = true;
  ankle.add(foot);
  knee.add(kneeCap, shank, ankle);
  hip.add(thigh, knee);
  hip.userData = { thigh, knee, shank, foot, ankle };
  return hip;
}

export function buildWalker(l = 0.25, p = null) {
  const padHalf = (p && p.padHalf != null) ? p.padHalf : SHAPE.padHalf;
  const root = new THREE.Group(); root.name = 'ResonantRunner';
  const hipAxle = new THREE.Group(); hipAxle.name = 'hip'; root.add(hipAxle);
  const half = l * 0.16; // lateral half-spacing of legs
  // pelvis "frame": a U-shaped box frame like the blue printed hip on the listing
  const pelvis = new THREE.Group(); pelvis.name = 'pelvis';
  const bar = new THREE.Mesh(new THREE.BoxGeometry(l * 0.12, l * 0.05, half * 2.6), mat(COLORS.pelvis)); bar.position.y = l * 0.03;
  const sideA = new THREE.Mesh(new THREE.BoxGeometry(l * 0.22, l * 0.09, l * 0.03), mat(COLORS.pelvis)); sideA.position.set(0, l * 0.06, half * 1.3);
  const sideB = sideA.clone(); sideB.position.z = -half * 1.3;
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(l * 0.012, l * 0.012, half * 2.8, 12), mat(0x999999, { metalness: 0.8, roughness: 0.3 }));
  axle.rotation.x = Math.PI / 2;
  pelvis.add(bar, sideA, sideB, axle);
  pelvis.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  hipAxle.add(pelvis);
  const legA = makeLeg(l, 'A', padHalf); legA.position.z = half;
  const legB = makeLeg(l, 'B', padHalf); legB.position.z = -half;
  hipAxle.add(legA, legB);
  // elastic "bungee" cords (visual): pelvis to each knee
  const cordMat = new THREE.LineBasicMaterial({ color: COLORS.cord });
  const cords = [legA, legB].map((leg) => {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const line = new THREE.Line(g, cordMat); line.name = 'cord'; root.add(line); return { line, leg };
  });
  root.userData = { l, hipAxle, pelvis, legA, legB, cords };
  return root;
}

// Pose the walker from a sim.js pose {hip, deck, legs:[{th, flex, pad}]}.
// th = leg angle from vertical, flex = knee fold (shank swings back), pad = foot
// pad angle (clockwise from level), deck = hip-deck pitch. aIsLeg0: leg A is legs[0].
export function poseWalker(w, pose, aIsLeg0 = true) {
  const { hipAxle, pelvis, legA, legB, cords } = w.userData;
  hipAxle.position.set(pose.hip[0], pose.hip[1], 0);
  const [gA, gB] = aIsLeg0 ? pose.legs : [pose.legs[1], pose.legs[0]];
  for (const [leg, g] of [[legA, gA], [legB, gB]]) {
    leg.rotation.z = -g.th;
    leg.userData.knee.rotation.z = -g.flex;
    leg.userData.ankle.rotation.z = g.th + g.flex - g.pad;
  }
  pelvis.rotation.z = -pose.deck;
  const tmp = new THREE.Vector3();
  w.updateMatrixWorld(true);
  for (const c of cords) {
    const pos = c.line.geometry.attributes.position;
    const a = new THREE.Vector3(0, w.userData.l * 0.08, c.leg.position.z).applyMatrix4(hipAxle.matrix);
    c.leg.userData.knee.getWorldPosition(tmp); w.worldToLocal(tmp);
    pos.setXYZ(0, a.x, a.y, a.z); pos.setXYZ(1, tmp.x, tmp.y, tmp.z); pos.needsUpdate = true;
  }
}

// Markers: hip axle (white), CG (yellow), metacenter (pink), GRF lines (green) through M.
export const MARKER_COLORS = { hip: 0xffffff, cg: 0xffd23f, meta: 0xff4fa8, grf: 0x5ee0a0 };
export function buildMarkers(l) {
  const grp = new THREE.Group(); grp.name = 'markers'; grp.renderOrder = 10;
  const z = l * 0.16 * 2.2, r = l * 0.022;
  const dot = (c, rr = r) => { const m = new THREE.Mesh(new THREE.SphereGeometry(rr, 16, 12), new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true, opacity: 0.95 })); m.renderOrder = 11; grp.add(m); return m; };
  const lineMat = new THREE.LineDashedMaterial({ color: MARKER_COLORS.meta, dashSize: l * 0.03, gapSize: l * 0.02, depthTest: false, transparent: true, opacity: 0.8 });
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]), lineMat); line.renderOrder = 10; grp.add(line);
  const grfMat = new THREE.LineBasicMaterial({ color: MARKER_COLORS.grf, depthTest: false, transparent: true, opacity: 0.9 });
  const grf = [0, 1, 2, 3].map(() => {
    const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), grfMat.clone());
    ln.renderOrder = 10; ln.visible = false; grp.add(ln); return ln;
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.7, r * 0.22, 8, 20), new THREE.MeshBasicMaterial({ color: MARKER_COLORS.meta, depthTest: false, transparent: true, opacity: 0.95 }));
  ring.renderOrder = 11; grp.add(ring);
  grp.userData = { z, hip: dot(MARKER_COLORS.hip), cg: dot(MARKER_COLORS.cg), meta: dot(MARKER_COLORS.meta, r * 1.15), line, grf, ring };
  return grp;
}
export function updateMarkers(grp, m) {
  const { z, hip, cg, meta, line, grf, ring } = grp.userData;
  hip.position.set(m.hip[0], m.hip[1], z); cg.position.set(m.cg[0], m.cg[1], z); meta.position.set(m.meta[0], m.meta[1], z);
  ring.position.set(m.meta[0], m.meta[1], z);
  const pos = line.geometry.attributes.position;
  pos.setXYZ(0, m.meta[0], m.meta[1], z); pos.setXYZ(1, m.cg[0], m.cg[1], z); pos.setXYZ(2, m.hip[0], m.hip[1], z);
  pos.needsUpdate = true; line.computeLineDistances(); line.geometry.computeBoundingSphere();
  const pads = m.pads || [];
  grf.forEach((ln, i) => {
    if (i < pads.length) {
      ln.visible = true;
      const gp = ln.geometry.attributes.position;
      gp.setXYZ(0, pads[i][0], pads[i][1], z);
      gp.setXYZ(1, m.meta[0], m.meta[1], z);
      gp.needsUpdate = true;
      ln.geometry.computeBoundingSphere();
    } else ln.visible = false;
  });
}


// Floating CG / HIP / MC labels: HTML overlays that hover above the markers and
// follow them each frame (screen-projected, so they stay sharp on phone and desktop).
const _labPos = new THREE.Vector3();
export function buildMarkerLabels(canvas) {
  const host = canvas.parentElement;
  const old = host.querySelector('.marker-labels');
  if (old) old.remove();
  const layer = document.createElement('div');
  layer.className = 'marker-labels';
  layer.setAttribute('aria-hidden', 'true');
  const make = (key, text) => {
    const s = document.createElement('span');
    s.className = 'marker-label';
    s.dataset.for = key;
    s.textContent = text;
    layer.appendChild(s);
    return s;
  };
  host.appendChild(layer);
  return { layer, hip: make('hip', 'HIP'), cg: make('cg', 'CG'), meta: make('meta', 'MC') };
}
export function updateMarkerLabels(labels, grp, camera, canvas, xrPresenting) {
  if (!labels) return;
  const show = !!(grp && grp.visible) && !xrPresenting;
  labels.layer.style.display = show ? '' : 'none';
  if (!show) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const place = (el, obj) => {
    obj.getWorldPosition(_labPos);
    const r = (obj.geometry && obj.geometry.parameters && obj.geometry.parameters.radius) || 0.01;
    _labPos.y += r * 2.2;
    _labPos.project(camera);
    if (_labPos.z < -1 || _labPos.z > 1) { el.style.visibility = 'hidden'; return; }
    const x = (_labPos.x * 0.5 + 0.5) * w;
    const y = (-_labPos.y * 0.5 + 0.5) * h;
    if (x < -40 || x > w + 40 || y < -20 || y > h + 20) { el.style.visibility = 'hidden'; return; }
    el.style.visibility = 'visible';
    el.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-115%)';
  };
  place(labels.hip, grp.userData.hip);
  place(labels.cg, grp.userData.cg);
  place(labels.meta, grp.userData.meta);
}

export function buildRamp(gammaDeg, length = 3, width = 0.4, thick = 0.02) {
  const g = (gammaDeg * Math.PI) / 180;
  const grp = new THREE.Group(); grp.name = 'ramp';
  const board = new THREE.Mesh(new THREE.BoxGeometry(length, thick, width), mat(COLORS.ramp, { roughness: 0.9 }));
  board.receiveShadow = true;
  // board top surface passes through the origin, sloping down toward +x
  board.position.set(length / 2 - 0.3, -thick / 2, 0);
  const pivot = new THREE.Group(); pivot.rotation.z = -g; pivot.add(board);
  // stripes every 10 cm to read step length
  for (let x = -0.3; x < length - 0.3; x += 0.1) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.001, width), mat(0x8a7350)); s.position.set(x, 0.0006, 0); pivot.add(s);
  }
  grp.add(pivot); grp.userData = { length, gamma: g };
  return grp;
}

// ---------------- Asset swap ----------------
// parts.json maps part names to GLB files produced by tools/stl_to_glb.py.
// Each GLB must already be in metres, Y-up, with its origin at the part's joint
// pivot (hip for pelvis/thigh, knee for shank). Any part with "file": null keeps
// the procedural placeholder.
export async function applyPartAssets(walker, manifestUrl = './parts.json') {
  let manifest;
  try { manifest = await (await fetch(manifestUrl)).json(); } catch { return { swapped: [] }; }
  const parts = manifest.parts || {};
  const want = Object.entries(parts).filter(([, v]) => v && v.file);
  if (!want.length) return { swapped: [] };
  const { GLTFLoader } = await import('./GLTFLoader.js');
  const loader = new GLTFLoader();
  const swapped = [];
  for (const [name, cfg] of want) {
    try {
      const gltf = await loader.loadAsync(new URL(cfg.file, new URL(manifestUrl, location.href)).href);
      const targets = [];
      const { pelvis, legA, legB } = walker.userData;
      if (name === 'pelvis') targets.push([pelvis, null]);
      if (name === 'thigh') targets.push([legA, 'thigh'], [legB, 'thigh']);
      if (name === 'shank') targets.push([legA.userData.knee, 'shank'], [legB.userData.knee, 'shank']);
      if (name === 'foot') targets.push([legA.userData.ankle, 'foot'], [legB.userData.ankle, 'foot']);
      for (const [parent, childName] of targets) {
        const model = gltf.scene.clone(true);
        if (cfg.mirrorForLegB && parent === legB) model.scale.z *= -1;
        if (cfg.offset) model.position.fromArray(cfg.offset);
        if (cfg.rotationDeg) model.rotation.set(...cfg.rotationDeg.map((d) => (d * Math.PI) / 180));
        if (cfg.color) model.traverse((o) => { if (o.isMesh) o.material = mat(new THREE.Color(cfg.color)); });
        model.traverse((o) => { if (o.isMesh) o.castShadow = true; });
        if (childName) { const old = parent.userData[childName] || parent.getObjectByName(childName); if (old) old.visible = false; }
        else parent.children.forEach((c) => (c.visible = false));
        parent.add(model);
      }
      swapped.push(name);
    } catch (e) { console.warn('asset swap failed for', name, e); }
  }
  return { swapped };
}

// Translucent copy for the what-if ghost (same geometry, offset in Z by the caller).
export function ghostifyWalker(root, opacity = 0.38) {
  root.name = 'ghost-walker';
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    o.material = o.material.clone();
    o.material.transparent = true;
    o.material.opacity = opacity;
    o.material.depthWrite = false;
    o.castShadow = false;
    o.receiveShadow = false;
  });
  return root;
}

// gnARly: the running leg as a Warmiński pendulum oscillator (interactive).
// A reduced one-degree-of-freedom teaching model with the ingredients named in
// Johnny Godowski - Robot Science, "The Running Leg as Warmiński Pendulum Oscillator":
//   * IT-band spring above the hip  -> bistable switch (two attractors either side of vertical)
//   * adductor spring below the hip -> hardening, mono-stable restraint toward the range limits
//   * throttle = negative damping on the driver springs (adds energy)
//   * velocity-dependent losses of higher order than the drive -> one strong attractor per throttle
// Equation (angle th in rad, w = dth/dt):
//   th'' = W^2 (th - th^3 / thw^2) - S (c0 + throttle + beta w^2 / W^2) w
// The documented spring settings from Johnny Godowski - Robot Science are shown in the lesson for reference;
// the geometry and scaling here are illustrative, not fitted.
const W0 = 2 * Math.PI * 0.9, THW = 0.25, C0 = 0.03, BETA = 0.9, S = 14.0;
const acc = (x, v, thr) => W0 * W0 * (x - (x * x * x) / (THW * THW)) - S * (C0 + thr + (BETA * v * v) / (W0 * W0)) * v;

export function mountWarminski(root) {
  const q = (s) => root.querySelector(s);
  const c = q('canvas'), ctx = c.getContext('2d');
  const thrEl = q('[data-k="thr"]'), thrOut = q('[data-k="thr-v"]');
  const out = (k, v) => { const e = q(`[data-k="${k}"]`); if (e) e.textContent = v; };
  let thr = -0.07, x = THW * 1.02, v = 0.5, t = 0, lastTs = 0;
  let shells = [], cur = [], trace = [], lastUp = null, period = 0, ampMax = 0, ampMin = 0, vPeak = 0, crossCount = 0, lastSign = Math.sign(x);
  const fit = () => {
    const w = c.clientWidth || 320;
    let h = Math.round(w / (w < 560 ? 0.9 : 1.75));
    const maxH = Math.max(260, innerHeight * 0.72); if (h > maxH) h = maxH;
    c.style.height = h + 'px';
    const r = Math.min(devicePixelRatio || 1, 2);
    c.width = Math.round(w * r); c.height = Math.round(h * r); ctx.setTransform(r, 0, 0, r, 0, 0);
    c._w = w; c._h = h;
  };
  fit(); addEventListener('resize', fit);
  if ('ResizeObserver' in window) new ResizeObserver(() => { if (c.clientWidth && c.clientWidth !== c._w) fit(); }).observe(c);
  const setThr = (val) => {
    thr = val; thrEl.value = val; thrOut.textContent = (val <= 0 ? '−' : '+') + Math.abs(val).toFixed(3);
    q('[data-k="presets"]') && root.querySelectorAll('[data-thr]').forEach((b) => b.classList.toggle('on', Math.abs(+b.dataset.thr - val) < 1e-6));
    if (cur.length > 40) { shells.push({ pts: cur, thr: prevThr }); if (shells.length > 7) shells.shift(); }
    cur = []; prevThr = val;
  };
  let prevThr = thr;
  thrEl.addEventListener('input', () => setThr(+thrEl.value));
  root.querySelectorAll('[data-thr]').forEach((b) => b.addEventListener('click', () => setThr(+b.dataset.thr)));
  const kick = (f) => { v *= f; if (Math.abs(v) < 0.2 && f > 1) v += 0.8 * Math.sign(v || 1); };
  q('[data-k="down"]').addEventListener('click', () => kick(0.45));
  q('[data-k="up"]').addEventListener('click', () => kick(1.7));
  q('[data-k="reset"]').addEventListener('click', () => { x = THW * 1.02; v = 0.5; shells = []; cur = []; trace = []; ampMax = ampMin = vPeak = 0; period = 0; });
  setThr(thr);

  const visible = () => { const r = c.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; };
  function step(dt) {
    const n = 8, h = dt / n;
    for (let i = 0; i < n; i++) {
      const a1 = acc(x, v, thr), xm = x + v * h / 2, vm = v + a1 * h / 2, a2 = acc(xm, vm, thr);
      const xo = x; x += vm * h; v += a2 * h; t += h;
      if (xo < 0 && x >= 0) { if (lastUp !== null) period = t - lastUp; lastUp = t; }
      const sgn = Math.sign(x); if (sgn && sgn !== lastSign) { crossCount++; lastSign = sgn; }
    }
  }
  let ampWinMax = -9, ampWinMin = 9, vWin = 0, winT = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    const dt = lastTs ? Math.min(0.05, Math.max(0, (ts - lastTs) / 1000)) : 1 / 60; lastTs = ts;
    if (!visible()) return;
    step(dt);
    ampWinMax = Math.max(ampWinMax, x); ampWinMin = Math.min(ampWinMin, x); vWin = Math.max(vWin, Math.abs(v)); winT += dt;
    if (winT > 3) { ampMax = ampWinMax; ampMin = ampWinMin; vPeak = vWin; ampWinMax = -9; ampWinMin = 9; vWin = 0; winT = 0; if (period && t - (lastUp || 0) > 6) period = 0; }
    cur.push([x, v]); if (cur.length > 900) cur.shift();
    trace.push(x); if (trace.length > 600) trace.shift();
    draw();
  }
  function spring(x0, y0, x1, y1, col, coils, amp) {
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
    ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0, y0);
    for (let i = 1; i < coils * 2; i++) { const s = i / (coils * 2), o = (i % 2 ? 1 : -1) * amp; ctx.lineTo(x0 + dx * s + nx * o, y0 + dy * s + ny * o); }
    ctx.lineTo(x1, y1); ctx.stroke();
  }
  function draw() {
    const Wd = c._w, H = c._h; ctx.clearRect(0, 0, Wd, H);
    const narrow = Wd < 560;
    // panel rects
    const P = narrow ? { x: 0, y: 0, w: Wd * 0.42, h: H * 0.62 } : { x: 0, y: 0, w: Wd * 0.34, h: H * 0.78 };
    const F = narrow ? { x: Wd * 0.42, y: 0, w: Wd * 0.58, h: H * 0.62 } : { x: Wd * 0.34, y: 0, w: Wd * 0.66, h: H * 0.78 };
    const T = narrow ? { x: 0, y: H * 0.64, w: Wd, h: H * 0.36 } : { x: 0, y: H * 0.8, w: Wd, h: H * 0.2 };
    // --- pendulum (leg) ---
    const cx = P.x + P.w / 2, cy = P.y + P.h * 0.26, R = Math.min(P.w, P.h) * 0.62, disc = R * 0.34;
    const th = x * 1.9; // drawn angle exaggerated 1.9x so small swings read on a phone
    const sx = Math.sin(th), cyy = Math.cos(th);
    const pt = (r) => [cx + r * sx, cy + r * cyy];
    ctx.fillStyle = 'rgba(200,180,140,.18)'; ctx.beginPath(); ctx.arc(cx, cy, disc, 0, 7); ctx.fill();
    // range-of-motion arc
    ctx.strokeStyle = 'rgba(255,80,80,.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R, Math.PI / 2 - 1.05, Math.PI / 2 + 1.05); ctx.stroke();
    // driver springs (white) at hip level, anchored left/right
    const [dxp, dyp] = pt(disc * 0.95);
    spring(P.x + 4, cy + disc * 0.95, dxp, dyp, 'rgba(235,240,255,.85)', 7, 3);
    spring(P.x + P.w - 4, cy + disc * 0.95, dxp, dyp, 'rgba(235,240,255,.85)', 7, 3);
    // arm
    const [ax, ay] = pt(R);
    ctx.strokeStyle = '#d9b44a'; ctx.lineWidth = Math.max(8, R * 0.11); ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ax, ay); ctx.stroke(); ctx.lineCap = 'butt';
    // springs: blue anchored ABOVE the hip, red anchored BELOW the hip, both to a point low on the arm
    const [bx, by] = pt(R * 0.68), [rx, ry] = pt(R * 0.62);
    spring(cx, cy - disc * 0.9, bx, by, '#3f7dff', 14, 4);
    spring(cx - disc * 0.12, cy + disc * 0.45, rx, ry, '#ff3f7a', 10, 4);
    ctx.fillStyle = '#ff2d6f'; ctx.beginPath(); ctx.arc(ax, ay, Math.max(6, R * 0.07), 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy, 4, 0, 7); ctx.fill();
    ctx.fillStyle = '#9aa9cf'; ctx.font = '11px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('hip', cx + disc + 12, cy + 4);
    ctx.fillStyle = '#7fa8ff'; ctx.fillText('IT band (above hip)', cx, P.y + 12);
    ctx.fillStyle = '#ff6f9a'; ctx.fillText('adductor (below hip)', cx, Math.min(P.y + P.h - 4, ay + 26));
    ctx.textAlign = 'left';
    // --- phase portrait ---
    const pad = 22, X0 = F.x + pad, X1 = F.x + F.w - 6, Y0 = F.y + 8, Y1 = F.y + F.h - pad;
    const xr = 0.55, vr = 2.6;
    const PX = (xx) => X0 + (xx + xr) / (2 * xr) * (X1 - X0), PY = (vv) => (Y0 + Y1) / 2 - vv / vr * (Y1 - Y0) / 2;
    ctx.strokeStyle = '#24356c'; ctx.lineWidth = 1; ctx.strokeRect(X0, Y0, X1 - X0, Y1 - Y0);
    ctx.beginPath(); ctx.moveTo(PX(0), Y0); ctx.lineTo(PX(0), Y1); ctx.moveTo(X0, PY(0)); ctx.lineTo(X1, PY(0)); ctx.stroke();
    ctx.fillStyle = '#9aa9cf'; ctx.fillText('leg angle →', X1 - 70, Y1 + 14); ctx.save(); ctx.translate(F.x + 11, (Y0 + Y1) / 2 + 40); ctx.rotate(-Math.PI / 2); ctx.fillText('angular velocity', 0, 0); ctx.restore();
    // attractor markers
    ctx.fillStyle = 'rgba(255,201,77,.9)'; [-THW, THW].forEach((a) => { ctx.beginPath(); ctx.arc(PX(a), PY(0), 3.5, 0, 7); ctx.fill(); });
    shells.forEach((s, i) => { ctx.strokeStyle = `rgba(190,150,255,${0.18 + 0.5 * (i + 1) / shells.length})`; ctx.lineWidth = 1.2; ctx.beginPath(); s.pts.forEach((p, j) => (j ? ctx.lineTo(PX(p[0]), PY(p[1])) : ctx.moveTo(PX(p[0]), PY(p[1])))); ctx.stroke(); });
    ctx.strokeStyle = '#ff5fb8'; ctx.lineWidth = 2; ctx.beginPath(); cur.forEach((p, j) => (j ? ctx.lineTo(PX(p[0]), PY(p[1])) : ctx.moveTo(PX(p[0]), PY(p[1])))); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(PX(x), PY(v), 4, 0, 7); ctx.fill();
    ctx.fillStyle = '#cfd9f7'; ctx.fillText(narrow ? 'phase portrait' : 'phase portrait (nested shells = throttle settings)', X0 + 4, Y0 + 13);
    // --- time trace ---
    const tx0 = T.x + 6, tx1 = T.x + T.w - 6, ty0 = T.y + 4, ty1 = T.y + T.h - 4, my = (ty0 + ty1) / 2;
    ctx.strokeStyle = '#24356c'; ctx.beginPath(); ctx.moveTo(tx0, my); ctx.lineTo(tx1, my); ctx.stroke();
    ctx.strokeStyle = '#5be37d'; ctx.lineWidth = 1.6; ctx.beginPath();
    trace.forEach((xx, j) => { const px = tx0 + (j / 600) * (tx1 - tx0), py = my - xx / xr * (ty1 - ty0) / 2; j ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }); ctx.stroke();
    ctx.fillStyle = '#9aa9cf'; ctx.fillText('leg angle vs time', tx0 + 2, ty0 + 11);
    // readouts
    const crossing = ampMin < 0 && ampMax > 0;
    out('amp', crossing ? ((ampMax - ampMin) / 2 * 180 / Math.PI).toFixed(0) + '°' : '—');
    out('freq', crossing && period ? (1 / period).toFixed(2) + ' Hz' : '—');
    out('vel', (vPeak * 180 / Math.PI).toFixed(0) + '°/s');
    out('state', crossing ? (period > 1.6 ? 'slow cycle (walk-like)' : 'faster cycle (run-like)') : 'held in an attractor');
  }
  requestAnimationFrame(frame);
  return { setThrottle: setThr };
}

// auto-mount anywhere the widget markup appears (lesson page and Walker Lab)
document.querySelectorAll('[data-widget="warminski"]').forEach((el) => {
  if (el._wm) return;
  try { el._wm = mountWarminski(el); } catch (e) { console.error(e); el.insertAdjacentHTML('beforeend', '<p class="status-bad">This interactive could not start on this device.</p>'); }
});

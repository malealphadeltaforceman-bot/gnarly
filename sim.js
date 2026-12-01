// Compass-gait passive dynamic walker (Goswami et al. 1998 / McGeer 1990 family).
// Planar, two straight legs, point masses: hip mass mh, each leg mass m located
// a from the foot (= b from the hip), leg length l. Walks down a slope gamma.
// q = [th1 (stance), th2 (swing)], angles from vertical (gravity), positive = leaning
// downhill (+x). Stance foot at origin; hip = l(sin th1, cos th1);
// swing foot = hip - l(sin th2, cos th2). Heel strike: th1 + th2 - 2*gamma crosses 0 upward with th1 > th2 (swing foot ahead reaches the slope).
// Derivation of M, Coriolis and gravity terms is in docs/SCIENCE_MODEL.md.
//
// This is a teaching model, not a model of the real ResonantRunner (which has knees,
// elastic cords and 3D rocking). See README "Model limits".

export const G = 9.81;

export function defaultParams() {
  return {
    gammaDeg: 3.0,  // ramp angle (deg)
    l: 0.25,        // leg length (m) - tabletop scale; real ResonantRunner value TBD from David's STLs
    a: 0.125,       // foot -> leg center of mass (m)
    b: 0.125,       // hip -> leg center of mass (m)
    mh: 0.10,       // hip mass (kg)  (mass ratio mh/m = 2, Goswami's classic case)
    m: 0.05,        // each leg mass (kg)
  };
}

// Scale a/b with leg length so the "leg length" slider keeps proportions.
export function withLegLength(p, l) {
  const r = l / p.l;
  return { ...p, l, a: p.a * r, b: p.b * r };
}

function deriv(p, s) {
  const [t1, t2, w1, w2] = s;
  const { l, a, b, mh, m } = p;
  const c12 = Math.cos(t1 - t2), S = m * l * b * Math.sin(t1 - t2);
  const M11 = m * a * a + mh * l * l + m * l * l;
  const M12 = -m * l * b * c12;
  const M22 = m * b * b;
  const r1 = S * w2 * w2 + G * (m * a + mh * l + m * l) * Math.sin(t1);
  const r2 = -S * w1 * w1 - G * m * b * Math.sin(t2);
  const det = M11 * M22 - M12 * M12;
  return [w1, w2, (M22 * r1 - M12 * r2) / det, (-M12 * r1 + M11 * r2) / det];
}

export function rk4(p, s, h) {
  const k1 = deriv(p, s);
  const k2 = deriv(p, s.map((v, i) => v + 0.5 * h * k1[i]));
  const k3 = deriv(p, s.map((v, i) => v + 0.5 * h * k2[i]));
  const k4 = deriv(p, s.map((v, i) => v + h * k3[i]));
  return s.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
}

// Point positions (stance foot at origin) and velocities for state s.
export function points(p, s) {
  const [t1, t2, w1, w2] = s;
  const { l, a, b } = p;
  const s1 = Math.sin(t1), c1 = Math.cos(t1), s2 = Math.sin(t2), c2 = Math.cos(t2);
  return {
    hip: [l * s1, l * c1], vhip: [l * c1 * w1, -l * s1 * w1],
    m1: [a * s1, a * c1], v1: [a * c1 * w1, -a * s1 * w1],
    m2: [l * s1 - b * s2, l * c1 - b * c2],
    v2: [l * c1 * w1 - b * c2 * w2, -l * s1 * w1 + b * s2 * w2],
    foot2: [l * (s1 - s2), l * (c1 - c2)],
  };
}

const cross = (r, v) => r[0] * v[1] - r[1] * v[0];
const sub = (u, v) => [u[0] - v[0], u[1] - v[1]];

// Heel-strike impact: conserve (1) whole-system angular momentum about the new
// stance foot and (2) the trailing leg's angular momentum about the hip.
export function impact(p, s) {
  const { m, mh } = p;
  const pre = points(p, s);
  const f = pre.foot2;
  const Ltot = m * cross(sub(pre.m1, f), pre.v1) + mh * cross(sub(pre.hip, f), pre.vhip) + m * cross(sub(pre.m2, f), pre.v2);
  const Lhip = m * cross(sub(pre.m1, pre.hip), pre.v1);
  const qn = [s[1], s[0]];
  const mom = (u) => {
    const P = points(p, [qn[0], qn[1], u[0], u[1]]); // new frame: new stance foot at origin
    const LT = m * cross(P.m1, P.v1) + mh * cross(P.hip, P.vhip) + m * cross(P.m2, P.v2);
    const LH = m * cross(sub(P.m2, P.hip), P.v2);
    return [LT, LH];
  };
  const A = mom([1, 0]), B = mom([0, 1]);
  const det = A[0] * B[1] - B[0] * A[1];
  const u1 = (Ltot * B[1] - B[0] * Lhip) / det;
  const u2 = (A[0] * Lhip - A[1] * Ltot) / det;
  return { state: [qn[0], qn[1], u1, u2], stepVec: f };
}

const MIN_SPLIT = 0.05; // ignore foot scuffing near mid-stance (rad)

// Integrate one full step from just-after-impact state. Returns post-impact
// state of next step, step time, or {fell:true}.
export function step(p, s0, h = 0.001, record = null) {
  const gam = (p.gammaDeg * Math.PI) / 180;
  let s = s0.slice(), t = 0;
  const g = (x) => x[0] + x[1] - 2 * gam;
  let prev = g(s);
  for (let i = 0; i < 6000; i++) {
    const sn = rk4(p, s, h);
    const gn = g(sn);
    if (record) record.push(sn);
    // fell: hip below ~ horizontal
    if (Math.abs(sn[0]) > 1.2) return { fell: true, t: t + h };
    if (prev < 0 && gn >= 0 && sn[0] - sn[1] > MIN_SPLIT) {
      // refine with linear interpolation
      const frac = prev / (prev - gn);
      let sh = s.map((v, k) => v + frac * (sn[k] - v));
      const r = impact(p, sh);
      return { state: r.state, t: t + frac * h, stepVec: r.stepVec };
    }
    prev = gn; s = sn; t += h;
  }
  return { fell: true, t };
}

// Poincare map on [th1, w1, w2] (th2 = 2*gamma - th1 right after impact is the
// switching surface constraint); we use the 3 free coordinates.
function P(p, x) {
  const gam = (p.gammaDeg * Math.PI) / 180;
  const s = [x[0], 2 * gam - x[0], x[1], x[2]];
  const r = step(p, s, 0.002);
  if (r.fell) return null;
  return [r.state[0], r.state[2], r.state[3]];
}

function solve3(A, bv) {
  const M = A.map((r, i) => [...r, bv[i]]);
  for (let c = 0; c < 3; c++) {
    let piv = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < 3; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[3] / r[i]);
}

function eig3abs(J) {
  // spectral radius via power-ish approach: characteristic polynomial roots
  const a = -(J[0][0] + J[1][1] + J[2][2]);
  const b = J[0][0] * J[1][1] - J[0][1] * J[1][0] + J[0][0] * J[2][2] - J[0][2] * J[2][0] + J[1][1] * J[2][2] - J[1][2] * J[2][1];
  const c = -(J[0][0] * (J[1][1] * J[2][2] - J[1][2] * J[2][1]) - J[0][1] * (J[1][0] * J[2][2] - J[1][2] * J[2][0]) + J[0][2] * (J[1][0] * J[2][1] - J[1][1] * J[2][0]));
  // roots of x^3 + a x^2 + b x + c via Durand-Kerner (complex)
  let z = [[0.4, 0.9], [-0.65, 0.72], [0.3, -0.5]];
  const mul = (u, v) => [u[0] * v[0] - u[1] * v[1], u[0] * v[1] + u[1] * v[0]];
  const div = (u, v) => { const d = v[0] * v[0] + v[1] * v[1]; return [(u[0] * v[0] + u[1] * v[1]) / d, (u[1] * v[0] - u[0] * v[1]) / d]; };
  const f = (x) => { const x2 = mul(x, x), x3 = mul(x2, x); return [x3[0] + a * x2[0] + b * x[0] + c, x3[1] + a * x2[1] + b * x[1]]; };
  for (let it = 0; it < 200; it++) z = z.map((zi, i) => { let d = [1, 0]; z.forEach((zj, j) => { if (j !== i) d = mul(d, [zi[0] - zj[0], zi[1] - zj[1]]); }); const q = div(f(zi), d); return [zi[0] - q[0], zi[1] - q[1]]; });
  return z.map((v) => Math.hypot(v[0], v[1]));
}

// Find the periodic gait (fixed point of the step-to-step map) by Newton's method.
// Returns {ok, x, state, period, stepLength, rho (max |eigenvalue|), stable, eig}
export function findGait(p, guess) {
  // default guess = the 1 m / 3 deg Goswami gait, velocities rescaled by sqrt(1/l)
  if (!guess) { const k = Math.sqrt(1 / p.l); guess = [-0.2187, 1.0924 * k, 0.3774 * k]; }
  let x = guess.slice();
  for (let it = 0; it < 30; it++) {
    const fx = P(p, x);
    if (!fx) return { ok: false };
    const r = fx.map((v, i) => v - x[i]);
    const err = Math.hypot(...r);
    const J = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const eps = 1e-6;
    for (let j = 0; j < 3; j++) {
      const xp = x.slice(); xp[j] += eps;
      const fp = P(p, xp); if (!fp) return { ok: false };
      for (let i = 0; i < 3; i++) J[i][j] = (fp[i] - fx[i]) / eps;
    }
    if (err < 1e-9) {
      const eig = eig3abs(J);
      const rho = Math.max(...eig);
      const gam = (p.gammaDeg * Math.PI) / 180;
      const state = [x[0], 2 * gam - x[0], x[1], x[2]];
      const r1 = step(p, state, 0.001);
      return { ok: true, x, state, period: r1.t, stepLength: Math.hypot(...r1.stepVec), rho, eig, stable: rho < 1 };
    }
    const A = J.map((row, i) => row.map((v, j) => v - (i === j ? 1 : 0)));
    const dx = solve3(A, r.map((v) => -v));
    let lam = 1; const nd = Math.hypot(...dx); if (nd > 0.2) lam = 0.2 / nd;
    x = x.map((v, i) => v + lam * dx[i]);
  }
  return { ok: false };
}

// Natural (small-swing) period of the free swing leg as a pendulum hanging from the hip.
export function swingPendulumPeriod(p) { return 2 * Math.PI * Math.sqrt(p.b / G); }

// Real-time runner used by the app: advances the walker with fixed substeps and
// handles heel strikes. Keeps a world-frame stance-foot position.
export class Runner {
  constructor(p, state) { this.reset(p, state); }
  reset(p, state) {
    this.p = { ...p };
    this.s = state.slice();
    this.t = 0;            // time since last heel strike
    this.steps = 0;
    this.foot = [0, 0];    // world x,y of stance foot
    this.fell = false;
    this.lastPeriod = null;
    this.history = [];     // [th_stance, w_stance] for phase portrait
    this.onStep = null;
  }
  get gamma() { return (this.p.gammaDeg * Math.PI) / 180; }
  advance(dt, h = 0.0005) {
    if (this.fell) return;
    const n = Math.max(1, Math.round(dt / h));
    const hh = dt / n;
    for (let i = 0; i < n; i++) {
      const g0 = this.s[0] + this.s[1] - 2 * this.gamma;
      const sn = rk4(this.p, this.s, hh);
      const g1 = sn[0] + sn[1] - 2 * this.gamma;
      if (Math.abs(sn[0]) > 1.2 || this.t > 4) { this.fell = true; this.s = sn; return; }
      if (g0 < 0 && g1 >= 0 && sn[0] - sn[1] > MIN_SPLIT) {
        const frac = g0 / (g0 - g1);
        const sh = this.s.map((v, k) => v + frac * (sn[k] - v));
        const r = impact(this.p, sh);
        this.foot = [this.foot[0] + r.stepVec[0], this.foot[1] + r.stepVec[1]];
        this.s = r.state;
        this.lastPeriod = this.t + frac * hh;
        this.t = 0; this.steps++;
        if (this.onStep) this.onStep(this);
      } else { this.s = sn; this.t += hh; }
      this.history.push([this.s[0], this.s[2]]);
      if (this.history.length > 4000) this.history.splice(0, 1000);
    }
  }
}

// ===========================================================================
// ResonantRunner body model (used by the Walker Lab and live AR).
// The lessons keep the classic compass-gait teaching model so their published
// numbers stay put; the Lab adds the ResonantRunner's layout on top of it:
//
//  * CG forward of the hip. The hip mass mh is a rigid hip deck that pivots on
//    the hip axle. Its centre of gravity sits CG_FORWARD ahead of the axle
//    (downhill, walking direction) and CG_UP above it.
//  * Metacenter above both (Dave's rule). Volume 4 (Morphological Control)
//    documents the idea: if the ground-reaction-force pattern converges at a
//    point M above the centre of mass, a pitch (or roll) disturbance can shift
//    the force line and produce a restoring moment. Roll is the same idea in
//    the lateral plane; this lab is planar, so roll is not simulated.
//  * Teaching model (Vol. 0: a teaching simplification, not a measured contact
//    patch). The stance foot is still a pin, so a force at the contact does no
//    virtual work. We take the resultant GRF as the ramp-normal load acting
//    through a body-fixed M (same forward offset as the CG, higher than both
//    the hip and the CG). The moment about the CG is then mh g GM sin(α),
//    where α is the angle of (M − G) from the ramp normal and GM is the height
//    of M above the CG. Heel and toe GRF lines are drawn through M. Put M
//    below the CG (?meta < 1) and the deck tips over and the robot falls.
//  * Volume 2 notes that a coupled-mode gait may be a two-pass (period-2)
//    orbit, so a one-step Poincaré map can mis-label it. findGaitB reports
//    both 1-step |λ| and 2-step |λ|. The default 3° compass-gait teaching
//    model is a period-1 orbit.
//
// q = [th1 stance, th2 swing, phi deck pitch]; all angles from vertical,
// positive = leaning downhill. State = [th1, th2, phi, w1, w2, wphi].
// ===========================================================================

// Tunable constants (fractions of leg length l unless noted). Override in the
// Lab with ?cg=0.08&cgup=0.06&meta=1.8 for quick experiments.
export const BODY_DEFAULTS = {
  cgForward: 0.08,       // body CG ahead of the hip axle  (x l)
  cgUp: 0.06,            // body CG above the hip axle      (x l)
  metaRatio: 1.8,        // metacenter height / CG height, both above the ground
  deckGyration: 0.10,    // hip-deck radius of gyration about its CG (x l)
  metaDamping: 0.7,      // damping ratio of the GRF-through-M righting motion
};

// Teaching estimate: gravitational potential given up over one step on the slope.
export function potentialPerStep(p, stepLength) {
  const M = p.mh + 2 * p.m;
  return M * G * stepLength * Math.sin((p.gammaDeg * Math.PI) / 180);
}

export function resonantRunnerParams() { return { ...defaultParams(), body: { ...BODY_DEFAULTS } }; }

export function bodyGeom(p) {
  const B = p.body, l = p.l;
  const cf = B.cgForward * l, cu = B.cgUp * l;
  const hMeta = B.metaRatio * (l + cu) - l;           // metacenter above the hip axle
  const Id = p.mh * (B.deckGyration * l) ** 2;
  const Ihip = Id + p.mh * (cf * cf + cu * cu);
  const kNet = p.mh * G * (hMeta - cu);                // teaching: mh g GM, moment about the CG
  const kM = kNet;                                     // alias (older ship-about-axle stiffness retired)
  const cM = 2 * B.metaDamping * Math.sqrt(Math.max(kNet, 1e-9) * Ihip);
  return { cf, cu, hMeta, GM: hMeta - cu, kM, kNet, Id, cM };
}

// point masses as sums of terms L*(sin(q_i+psi), cos(q_i+psi)), stance foot at origin
function bodyTerms(p, bg) {
  return [
    { m: p.m, t: [[0, p.a, 0]] },                                        // stance-leg mass
    { m: p.m, t: [[0, p.l, 0], [1, -p.b, 0]] },                           // swing-leg mass
    { m: p.mh, t: [[0, p.l, 0], [2, bg.cf, Math.PI / 2], [2, bg.cu, 0]] }, // hip-deck CG
  ];
}

function solveN(A, bv) {
  const n = bv.length, M = A.map((r, i) => [...r, bv[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}

export function derivB(p, s) {
  const bg = p._bg || bodyGeom(p);
  const q = [s[0], s[1], s[2]], qd = [s[3], s[4], s[5]];
  const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], rhs = [0, 0, 0];
  for (const pt of bodyTerms(p, bg)) {
    const Jx = [0, 0, 0], Jy = [0, 0, 0]; let ax = 0, ay = 0;
    for (const [i, L, psi] of pt.t) {
      const an = q[i] + psi, sn = Math.sin(an), cs = Math.cos(an);
      Jx[i] += L * cs; Jy[i] -= L * sn;
      ax -= L * sn * qd[i] * qd[i]; ay -= L * cs * qd[i] * qd[i];
    }
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) M[i][j] += pt.m * (Jx[i] * Jx[j] + Jy[i] * Jy[j]);
      rhs[i] -= pt.m * (Jx[i] * ax + Jy[i] * ay) + pt.m * G * Jy[i];
    }
  }
  M[2][2] += bg.Id;
  // Teaching model of Vol. 4 GRF convergence: resultant load through body-fixed
  // M, ramp-normal, moment mh g GM sin(α) about the CG, applied on the deck.
  // α = deck angle minus the ramp angle, because G–M is the deck normal.
  const gam = (p.gammaDeg * Math.PI) / 180;
  const e = q[2] - gam, ed = qd[2];
  rhs[2] -= bg.kNet * Math.sin(e) + bg.cM * ed;
  const acc = solveN(M, rhs);
  return [qd[0], qd[1], qd[2], acc[0], acc[1], acc[2]];
}

function rk4B(p, s, h) {
  const k1 = derivB(p, s);
  const k2 = derivB(p, s.map((v, i) => v + 0.5 * h * k1[i]));
  const k3 = derivB(p, s.map((v, i) => v + 0.5 * h * k2[i]));
  const k4 = derivB(p, s.map((v, i) => v + h * k3[i]));
  return s.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
}

// positions/velocities of the three masses (stance foot at origin)
export function pointsB(p, s) {
  const bg = p._bg || bodyGeom(p);
  const q = [s[0], s[1], s[2]], qd = [s[3], s[4], s[5]];
  const out = bodyTerms(p, bg).map((pt) => {
    let x = 0, y = 0, vx = 0, vy = 0;
    for (const [i, L, psi] of pt.t) { const an = q[i] + psi; x += L * Math.sin(an); y += L * Math.cos(an); vx += L * Math.cos(an) * qd[i]; vy -= L * Math.sin(an) * qd[i]; }
    return { m: pt.m, r: [x, y], v: [vx, vy] };
  });
  const hip = [p.l * Math.sin(q[0]), p.l * Math.cos(q[0])], vhip = [p.l * Math.cos(q[0]) * qd[0], -p.l * Math.sin(q[0]) * qd[0]];
  const foot2 = [p.l * (Math.sin(q[0]) - Math.sin(q[1])), p.l * (Math.cos(q[0]) - Math.cos(q[1]))];
  return { pts: out, hip, vhip, foot2, Id: bg.Id };
}

// Heel strike: conserve angular momentum of (1) the whole robot about the new
// stance foot, (2) the trailing leg about the hip, (3) the hip deck about the hip.
// Spin terms use -Id*wphi because phi is measured clockwise.
export function impactB(p, s) {
  const pre = pointsB(p, s), f = pre.foot2;
  const [P1, P2, PD] = pre.pts;
  const Ltot = P1.m * cross(sub(P1.r, f), P1.v) + P2.m * cross(sub(P2.r, f), P2.v) + PD.m * cross(sub(PD.r, f), PD.v) - pre.Id * s[5];
  const Lleg = P1.m * cross(sub(P1.r, pre.hip), P1.v);
  const Ldeck = PD.m * cross(sub(PD.r, pre.hip), PD.v) - pre.Id * s[5];
  const qn = [s[1], s[0], s[2]];
  const mom = (u) => {
    const P = pointsB(p, [...qn, ...u]); const [a, b, d] = P.pts;
    return [
      a.m * cross(a.r, a.v) + b.m * cross(b.r, b.v) + d.m * cross(d.r, d.v) - P.Id * u[2],
      b.m * cross(sub(b.r, P.hip), b.v),
      d.m * cross(sub(d.r, P.hip), d.v) - P.Id * u[2],
    ];
  };
  const cols = [mom([1, 0, 0]), mom([0, 1, 0]), mom([0, 0, 1])];
  const A = [0, 1, 2].map((i) => cols.map((c) => c[i]));
  const u = solveN(A, [Ltot, Lleg, Ldeck]);
  return { state: [...qn, ...u], stepVec: f };
}

const FALL_TH = 1.2, FALL_PITCH = 1.0;
export function stepB(p, s0, h = 0.001) {
  const gam = (p.gammaDeg * Math.PI) / 180;
  let s = s0.slice(), t = 0;
  const g = (x) => x[0] + x[1] - 2 * gam;
  let prev = g(s);
  for (let i = 0; i < 6000; i++) {
    const sn = rk4B(p, s, h);
    const gn = g(sn);
    if (Math.abs(sn[0]) > FALL_TH || Math.abs(sn[2] - (p.gammaDeg * Math.PI) / 180) > FALL_PITCH || !Number.isFinite(gn)) return { fell: true, t: t + h };
    if (prev < 0 && gn >= 0 && sn[0] - sn[1] > MIN_SPLIT) {
      const frac = prev / (prev - gn);
      const sh = s.map((v, k) => v + frac * (sn[k] - v));
      const r = impactB(p, sh);
      return { state: r.state, t: t + frac * h, stepVec: r.stepVec };
    }
    prev = gn; s = sn; t += h;
  }
  return { fell: true, t };
}

export function PB(p, x) {
  const gam = (p.gammaDeg * Math.PI) / 180;
  const r = stepB(p, [x[0], 2 * gam - x[0], x[1], x[2], x[3], x[4]], 0.002);
  if (r.fell) return null;
  return [r.state[0], r.state[2], r.state[3], r.state[4], r.state[5]];
}

// spectral radius by Gelfand's formula rho = lim ||J^n||^(1/n), n = 2^12
function spectralRadius(J) {
  let A = J.map((r) => r.slice()), logScale = 0;
  const n = A.length, K = 12;
  for (let k = 0; k < K; k++) {
    const B = A.map((r, i) => r.map((_, j) => { let s = 0; for (let m = 0; m < n; m++) s += A[i][m] * A[m][j]; return s; }));
    let nm = 0; B.forEach((r) => r.forEach((v) => (nm = Math.max(nm, Math.abs(v)))));
    if (nm === 0) return 0;
    logScale = 2 * logScale + Math.log(nm);
    A = B.map((r) => r.map((v) => v / nm));
  }
  let nm = 0; A.forEach((r) => (nm = Math.max(nm, r.reduce((s, v) => s + Math.abs(v), 0))));
  return Math.exp((logScale + Math.log(nm)) / 2 ** K);
}

export function newtonB(p, x0) {
  let x = x0.slice();
  for (let it = 0; it < 30; it++) {
    const fx = PB(p, x); if (!fx) return null;
    const r = fx.map((v, i) => v - x[i]);
    const J = x.map(() => new Array(5).fill(0)), eps = 1e-6;
    for (let j = 0; j < 5; j++) {
      const xp = x.slice(); xp[j] += eps; const fp = PB(p, xp); if (!fp) return null;
      for (let i = 0; i < 5; i++) J[i][j] = (fp[i] - fx[i]) / eps;
    }
    if (Math.hypot(...r) < 1e-9) return { x, J };
    const A = J.map((row, i) => row.map((v, j) => v - (i === j ? 1 : 0)));
    const dx = solveN(A, r.map((v) => -v));
    let lam = 1; const nd = Math.hypot(...dx); if (nd > 0.2) lam = 0.2 / nd;
    x = x.map((v, i) => v + lam * dx[i]);
  }
  return null;
}

// Periodic gait of the body model. Without a guess it continues from the classic
// compass gait, growing the CG offset from 0 to its set value.
export function findGaitB(p, guess) {
  const gam = (p.gammaDeg * Math.PI) / 180;
  let sol = null;
  if (guess && guess.length === 5) sol = newtonB({ ...p, _bg: bodyGeom(p) }, guess);
  if (!sol) {
    const c = findGait({ ...p, body: undefined });
    if (!c.ok) return { ok: false };
    let x = [c.x[0], gam, c.x[1], c.x[2], 0.5 * (c.x[1] + c.x[2])];
    for (let k = 0; k <= 10; k++) {
      const f = k / 10, pf = { ...p, body: { ...p.body, cgForward: p.body.cgForward * f, cgUp: p.body.cgUp * f } };
      pf._bg = bodyGeom(pf);
      const r = newtonB(pf, x); if (!r) return { ok: false };
      x = r.x; sol = r;
    }
  }
  const x = sol.x, rho = spectralRadius(sol.J);
  const rho2 = spectralRadius(matMul(sol.J, sol.J));   // 2-step map; for a period-1 orbit, ≈ ρ²
  const state = [x[0], 2 * gam - x[0], x[1], x[2], x[3], x[4]];
  const r1 = stepB({ ...p, _bg: bodyGeom(p) }, state, 0.001);
  if (r1.fell) return { ok: false };
  return { ok: true, x, state, period: r1.t, stepLength: Math.hypot(...r1.stepVec), rho, rho2, stable: rho < 1, stable2: rho2 < 1 };
}

// Square product of two n×n matrices (used for the two-step monodromy J²).
function matMul(A, B) {
  const n = A.length, C = A.map(() => new Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) C[i][j] += A[i][k] * B[k][j];
  return C;
}

// Two-step Poincaré map P∘P and its Newton search. Volume 2: a coupled-mode
// gait may repeat every two contacts; a one-step map can then look unstable
// or non-repeating when the two-step map is the right test. For a period-1
// orbit, a 2-step fixed point is the same state and |λ|₂ ≈ |λ|₁².
export function PB2(p, x) {
  const y = PB(p, x); return y ? PB(p, y) : null;
}
export function newtonB2(p, x0) {
  let x = x0.slice();
  for (let it = 0; it < 30; it++) {
    const fx = PB2(p, x); if (!fx) return null;
    const r = fx.map((v, i) => v - x[i]);
    const J = x.map(() => new Array(5).fill(0)), eps = 1e-6;
    for (let j = 0; j < 5; j++) {
      const xp = x.slice(); xp[j] += eps; const fp = PB2(p, xp); if (!fp) return null;
      for (let i = 0; i < 5; i++) J[i][j] = (fp[i] - fx[i]) / eps;
    }
    if (Math.hypot(...r) < 1e-9) return { x, J, rho: spectralRadius(J) };
    const A = J.map((row, i) => row.map((v, j) => v - (i === j ? 1 : 0)));
    const dx = solveN(A, r.map((v) => -v));
    let lam = 1; const nd = Math.hypot(...dx); if (nd > 0.2) lam = 0.2 / nd;
    x = x.map((v, i) => v + lam * dx[i]);
  }
  return null;
}

// ---------------- the world: ramp + floor ----------------
// Ramp top passes through the origin and slopes down toward +x; it starts
// `start` m uphill of the origin. The floor is level with the bottom of the
// ramp's low end. Everything is planar (x downhill, y up).
export function makeGround(gammaDeg, rampLen = 2.0, start = 0.3, thick = 0.02) {
  const g = (gammaDeg * Math.PI) / 180, tg = Math.tan(g), cg = Math.cos(g), sg = Math.sin(g);
  const xs = -start * cg, xe = (rampLen - start) * cg;
  const floorY = -(rampLen - start) * sg - thick * cg;
  const nR = [sg, cg];
  // contact for point P: {depth (>0 = inside), n}. clearance = -depth.
  function contact(P) {
    const [x, y] = P;
    if (x >= xs && x <= xe) {
      const d = (y + x * tg) * cg;                   // distance above the ramp top
      if (d >= 0) return { depth: -d, n: nR };
      // inside the board: leave by the nearest face
      const opts = [{ depth: -d, n: nR }, { depth: xe - x, n: [1, 0] }, { depth: x - xs, n: [-1, 0] }];
      return opts.reduce((a, b) => (b.depth < a.depth ? b : a));
    }
    return { depth: floorY - y, n: [0, 1] };
  }
  return { gamma: g, gammaDeg, rampLen, start, thick, xs, xe, floorY, contact, clearance: (P) => -contact(P).depth };
}

// ---------------- robot geometry shared with walker.js ----------------
// Thigh = l/2 hip->knee, shank = l/2 knee->sole. The foot pad hangs on an ankle
// pin at the sole and lies flat on whatever it touches (along the ramp while
// walking). Deck box spans DECK.x forward/back of the axle, DECK.y0..y1 above it.
export const SHAPE = { padHalf: 0.09, padThick: 0.03, deckX: 0.11, deckY0: 0.015, deckY1: 0.105, kneeMax: 1.3 };
export function padHalfOf(p) { return (p && p.padHalf != null) ? p.padHalf : SHAPE.padHalf; }
const rotCW = (v, a) => [v[0] * Math.cos(a) + v[1] * Math.sin(a), -v[0] * Math.sin(a) + v[1] * Math.cos(a)];
const add = (u, v) => [u[0] + v[0], u[1] + v[1]];
const scl = (u, k) => [u[0] * k, u[1] * k];

// pose = {hip, deck (pitch, cw), legs:[{th, flex, pad}], meta, cg}
// returns named world points of the robot's outline
export function posePoints(pose, l, bg, padHalf = SHAPE.padHalf) {
  const pts = [];
  const H = pose.hip; pts.push(['hip', H]);
  const deckPt = (dx, dy) => add(H, rotCW([dx, dy], pose.deck));
  for (const dx of [-SHAPE.deckX, SHAPE.deckX]) for (const dy of [SHAPE.deckY0, SHAPE.deckY1]) pts.push(['deck', deckPt(dx * l, dy * l)]);
  if (bg) pts.push(['cg', deckPt(bg.cf, bg.cu)]);
  pose.legs.forEach((g, i) => {
    const K = add(H, scl([Math.sin(g.th), Math.cos(g.th)], -l / 2));
    const S = add(K, scl([Math.sin(g.th + g.flex), Math.cos(g.th + g.flex)], -l / 2));
    pts.push([`knee${i}`, K], [`thigh${i}`, scl(add(H, K), 0.5)], [`shank${i}`, scl(add(K, S), 0.5)], [`sole${i}`, S]);
    const u = [Math.cos(g.pad), -Math.sin(g.pad)], n = [Math.sin(g.pad), Math.cos(g.pad)];
    for (const k of [-1, 1]) {
      const c = add(S, scl(u, k * padHalf * l));
      pts.push([`pad${i}`, c], [`padtop${i}`, add(c, scl(n, SHAPE.padThick * l))]);
    }
  });
  return pts;
}

// Lab/AR runner: walking (body model + stance/swing contact) -> rigid-body fall
// -> at rest. Stance foot pinned flat on the deck; the swing knee folds just
// enough to clear the deck, and if even a fully folded knee can't clear it the
// foot catches and the robot trips.
export class RobotRunner {
  constructor(p, state, ground, opts = {}) {
    this.p = { ...p }; this.p._bg = bodyGeom(this.p); this.bg = this.p._bg;
    this.ground = ground; this.opts = { knees: true, period: 0.4, ...opts };
    this.s = state.slice(); this.t = 0; this.steps = 0;
    const gam = ground.gamma;
    this.foot = [0, 0]; this.mode = 'walk'; this.fallReason = ''; this.flex = 0;
    this.history = []; this.onStep = null; this.onFall = null; this.lastPeriod = null; this.restTimer = 0;
    this.minClear = Infinity; this.gam = gam;
  }
  get fell() { return this.mode !== 'walk'; }
  get resting() { return this.mode === 'rest'; }
  // walking pose from state
  walkPose(s = this.s, flex = this.flex) {
    const l = this.p.l, F = this.foot;
    const H = [F[0] + l * Math.sin(s[0]), F[1] + l * Math.cos(s[0])];
    return {
      hip: H, deck: s[2],
      legs: [{ th: s[0], flex: 0, pad: this.gam }, { th: s[1], flex, pad: this.gam }],
      // body-fixed M: same forward offset as the CG, above both hip and CG
      meta: add(H, rotCW([this.bg.cf, this.bg.hMeta], s[2])),
    };
  }
  pose() {
    if (this.mode === 'walk') return this.walkPose();
    const R = this.rb, a = R.ang;
    const tf = (P) => add(R.cm, rotCW(sub(P, R.cm0), -a));
    return {
      hip: tf(R.pose0.hip), deck: R.pose0.deck - a, meta: tf(R.pose0.meta),
      legs: R.pose0.legs.map((g) => ({ th: g.th - a, flex: g.flex, pad: g.pad - a })),
    };
  }
  points() { return posePoints(this.pose(), this.p.l, this.bg, padHalfOf(this.p)); }
  markers() {
    const P = this.pose();
    const cg = add(P.hip, rotCW([this.bg.cf, this.bg.cu], P.deck));
    const pads = [];
    const want = this.mode === 'walk' ? ['pad0'] : ['pad0', 'pad1'];
    for (const [n, Q] of this.points()) {
      if (!want.includes(n)) continue;
      if (this.mode === 'walk' || this.ground.clearance(Q) < 0.04 * this.p.l) pads.push(Q);
    }
    return { hip: P.hip, meta: P.meta, cg, pads };
  }
  clearance() { let m = Infinity; for (const [name, P] of this.points()) if (name !== 'cg') m = Math.min(m, this.ground.clearance(P)); return m; }
  swingClear(s, flex) {
    const pts = posePoints(this.walkPose(s, flex), this.p.l, null, padHalfOf(this.p));
    let m = Infinity; for (const [n, P] of pts) if (n === 'pad1' || n === 'sole1' || n === 'shank1') m = Math.min(m, this.ground.clearance(P));
    return m;
  }
  chooseFlex(s) {
    const ph = Math.min(1, this.t / this.opts.period);
    const nat = this.opts.knees ? 0.55 * Math.sin(Math.PI * ph) : 0;
    if (this.swingClear(s, nat) >= 0) return nat;
    const KM = SHAPE.kneeMax;
    if (this.swingClear(s, KM) < 0) return null;            // can't clear: foot catches the deck
    let lo = nat, hi = KM;
    for (let i = 0; i < 18; i++) { const mid = 0.5 * (lo + hi); if (this.swingClear(s, mid) >= 0) hi = mid; else lo = mid; }
    return hi;
  }
  advance(dt, h = 0.0005) {
    if (this.mode === 'rest') return;
    const n = Math.max(1, Math.round(dt / h)), hh = dt / n;
    for (let i = 0; i < n; i++) {
      if (this.mode === 'fall') { this.fallStep(hh); if (this.mode === 'rest') return; continue; }
      const gam = this.gam, s = this.s;
      const g0 = s[0] + s[1] - 2 * gam;
      const sn = rk4B(this.p, s, hh);
      const g1 = sn[0] + sn[1] - 2 * gam;
      const pitchErr = sn[2] - gam;
      let why = '';
      if (!sn.every(Number.isFinite)) why = 'lost balance';
      else if (Math.abs(sn[0]) > 1.0) why = 'toppled over';
      else if (Math.abs(pitchErr) > FALL_PITCH) why = 'hip deck tipped over';
      else if (sn[0] < 0 && sn[3] < 0) why = 'rocked back and stalled';
      else if (this.t > 3 * this.opts.period + 1) why = 'stalled';
      if (why) { this.startFall(s, why); continue; }
      if (g0 < 0 && g1 >= 0 && sn[0] - sn[1] > MIN_SPLIT) {
        const frac = g0 / (g0 - g1);
        const sh = s.map((v, k) => v + frac * (sn[k] - v));
        const r = impactB(this.p, sh);
        const nx = this.foot[0] + r.stepVec[0];
        if (nx > this.ground.xe) { this.s = sh; this.startFall(sh, 'stepped off the end of the ramp'); continue; }
        this.foot = [nx, -nx * Math.tan(gam)];
        this.s = r.state; this.lastPeriod = this.t + frac * hh; this.t = 0; this.steps++; this.flex = 0;
        if (this.onStep) this.onStep(this);
      } else {
        this.t += hh;
        const f = this.chooseFlex(sn);
        if (f === null) { this.s = sn; this.startFall(sn, 'swing foot caught the deck (trip)'); continue; }
        this.s = sn; this.flex = f;
      }
      this.history.push([this.s[0], this.s[3]]);
      if (this.history.length > 4000) this.history.splice(0, 1000);
    }
  }
  // freeze the joints and let the whole robot fall as one rigid body
  startFall(s, why) {
    this.mode = 'fall'; this.fallReason = why; this.restTimer = 0;
    const p = this.p, l = p.l, bg = this.bg;
    const pose0 = this.walkPose(s, this.flex);
    const P = pointsB(p, s);
    // masses: legs at their knees (a = b = l/2), deck at its CG; velocities from the dynamics
    const pts = posePoints(pose0, l, bg, padHalfOf(p)); const get = (nm) => pts.find((q) => q[0] === nm)[1];
    const F = this.foot;
    const mass = [
      { m: p.m, r: get('knee0'), v: P.pts[0].v },
      { m: p.m, r: get('knee1'), v: P.pts[1].v },
      { m: p.mh, r: add(F, P.pts[2].r), v: P.pts[2].v },
    ];
    const M = mass.reduce((a, q) => a + q.m, 0);
    const cm = scl(mass.reduce((a, q) => add(a, scl(q.r, q.m)), [0, 0]), 1 / M);
    const v = scl(mass.reduce((a, q) => add(a, scl(q.v, q.m)), [0, 0]), 1 / M);
    let I = bg.Id + 2 * p.m * l * l / 12, L = -bg.Id * s[5];
    for (const q of mass) { const r = sub(q.r, cm); I += q.m * (r[0] * r[0] + r[1] * r[1]); L += q.m * cross(r, sub(q.v, v)); }
    this.rb = { pose0, cm0: cm.slice(), cm: cm.slice(), v, ang: 0, w: L / I, M, I, body: pts.filter((q) => q[0] !== 'cg').map((q) => sub(q[1], cm)) };
    this.depenetrate();
    if (this.onFall) this.onFall(this);
  }
  // push the body back out of the ramp/floor (no interpenetration)
  depenetrate() {
    const R = this.rb, gnd = this.ground, ca = Math.cos(R.ang), sa = Math.sin(R.ang);
    for (let it = 0; it < 12; it++) {
      let worst = null;
      for (const b of R.body) { const c = gnd.contact(add(R.cm, [b[0] * ca - b[1] * sa, b[0] * sa + b[1] * ca])); if (c.depth > 0 && (!worst || c.depth > worst.depth)) worst = c; }
      if (!worst) break;
      R.cm = add(R.cm, scl(worst.n, worst.depth));
    }
  }
  fallStep(h) {
    const R = this.rb, gnd = this.ground, mu = 0.7;
    R.v[1] -= G * h; R.cm = add(R.cm, scl(R.v, h)); R.ang += R.w * h;
    const ca = Math.cos(R.ang), sa = Math.sin(R.ang);
    const world = (b) => [b[0] * ca - b[1] * sa, b[0] * sa + b[1] * ca];
    for (let it = 0; it < 8; it++) {
      for (const b of R.body) {
        const r = world(b), c = gnd.contact(add(R.cm, r));
        if (c.depth < -1e-4) continue;
        const n = c.n, vel = [R.v[0] - R.w * r[1], R.v[1] + R.w * r[0]];
        const vn = vel[0] * n[0] + vel[1] * n[1];
        if (vn >= 0) continue;
        const rn = cross(r, n), k = 1 / R.M + rn * rn / R.I;
        const e = vn < -0.3 ? 0.15 : 0;
        const j = -(1 + e) * vn / k;
        R.v = add(R.v, scl(n, j / R.M)); R.w += j * rn / R.I;
        const t = [-n[1], n[0]], vel2 = [R.v[0] - R.w * r[1], R.v[1] + R.w * r[0]];
        const vt = vel2[0] * t[0] + vel2[1] * t[1], rt = cross(r, t), kt = 1 / R.M + rt * rt / R.I;
        const jt = Math.max(-mu * j, Math.min(mu * j, -vt / kt));
        R.v = add(R.v, scl(t, jt / R.M)); R.w += jt * rt / R.I;
      }
    }
    this.depenetrate();
    const sc = Math.sqrt(this.p.l / 0.25);
    if (Math.hypot(...R.v) < 0.01 * sc && Math.abs(R.w) < 0.08 / sc) this.restTimer += h; else this.restTimer = 0;
    if (this.restTimer > 0.4) { this.mode = 'rest'; R.v = [0, 0]; R.w = 0; }
  }
}

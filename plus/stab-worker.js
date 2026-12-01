// Stability-map worker: modest |λ| grid over CG offset × slope, same solver as the lab.
import { resonantRunnerParams, findGaitB, withLegLength } from '../sim.js';

self.onmessage = (e) => {
  const cfg = e.data || {};
  const cgs = cfg.cgs, gams = cfg.gams;
  if (!cgs || !gams) return;
  const rho = [], rho2 = [];
  let guess = null;
  const total = cgs.length * gams.length;
  let done = 0;
  for (let iy = 0; iy < cgs.length; iy++) {
    let rowGuess = null;
    for (let ix = 0; ix < gams.length; ix++) {
      let p = resonantRunnerParams();
      if (cfg.l) p = withLegLength(p, cfg.l);
      if (cfg.m != null) p.m = cfg.m;
      if (cfg.mh != null) p.mh = cfg.mh;
      if (cfg.a != null) p.a = cfg.a;
      if (cfg.b != null) p.b = cfg.b;
      p.gammaDeg = gams[ix];
      p.body = { ...p.body, ...(cfg.body || {}), cgForward: cgs[iy] };
      let g = findGaitB(p, rowGuess || guess);
      if (!g.ok) g = findGaitB(p); // retry without a neighbor guess
      done++;
      if (g.ok) {
        rho.push(g.rho);
        rho2.push(g.rho2);
        rowGuess = g.x;
        guess = g.x;
      } else {
        rho.push(null);
        rho2.push(null);
        rowGuess = null;
      }
      if (done % 3 === 0 || done === total) self.postMessage({ type: 'progress', done, total });
    }
  }
  self.postMessage({
    type: 'grid',
    cgs, gams, rho, rho2,
    l: cfg.l, mh: cfg.mh, m: cfg.m, body: cfg.body || {},
  });
};

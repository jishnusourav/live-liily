(() => {
  const TAU = Math.PI * 2;
  const cv = document.getElementById('gl');
  const asciiCv = document.getElementById('ascii');
  const asciiCtx = asciiCv.getContext('2d', { alpha: false });
  const sampleCv = document.createElement('canvas');
  const sampleCtx = sampleCv.getContext('2d', { willReadFrequently: true });

  const gl = cv.getContext('webgl', {
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true
  });

  if (!gl) return;

  let _s = 20261110;
  function rand() { _s = (_s * 1664525 + 1013904223) >>> 0; return _s / 4294967296; }
  const rnd = (a, b) => a + rand() * (b - a);
  const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
  const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
  const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const LIGHT = norm([-0.35, 0.55, 0.78]);

  const PTS = [], HAIR = [], CONN = [], POLLEN = [];
  const surfSamples = [];
  function put(arr, p, c, v, seed, flag) {
    arr.push(p[0], p[1], p[2], c[0], c[1], c[2], v[0], v[1], v[2], seed, flag);
  }

  function frame(center, axis) {
    const Z = norm(axis);
    let X = cross([0, 1, 0], Z);
    if (Math.hypot(...X) < 1e-3) X = [1, 0, 0];
    X = norm(X);
    const Y = cross(Z, X);
    return {
      pt: p => [
        center[0] + X[0] * p[0] + Y[0] * p[1] + Z[0] * p[2],
        center[1] + X[1] * p[0] + Y[1] * p[1] + Z[1] * p[2],
        center[2] + X[2] * p[0] + Y[2] * p[1] + Z[2] * p[2]
      ],
      dir: p => [
        X[0] * p[0] + Y[0] * p[1] + Z[0] * p[2],
        X[1] * p[0] + Y[1] * p[1] + Z[1] * p[2],
        X[2] * p[0] + Y[2] * p[1] + Z[2] * p[2]
      ]
    };
  }

  function petalSurface(o) {
    const N = 140, R = new Float32Array(N + 1), Zt = new Float32Array(N + 1), PH = new Float32Array(N + 1);
    let r = 0.03 * o.L, z = 0;
    for (let i = 0; i <= N; i++) {
      const u = i / N, ph = o.phi0 + o.a1 * u + o.a2 * u * u * u;
      R[i] = r; Zt[i] = z; PH[i] = ph;
      r += Math.sin(ph) * o.L / N;
      z += Math.cos(ph) * o.L / N;
    }
    const ca = Math.cos(o.az), sa = Math.sin(o.az);
    const width = u => o.W * Math.pow(Math.sin(Math.PI * Math.pow(clamp(u, 0, 1), 0.78)), 0.72);
    function pos(u, v) {
      const uc = clamp(u, 0, 1), f = uc * N, i = Math.min(N - 1, f | 0), t = f - i;
      const rr = R[i] + (R[i + 1] - R[i]) * t;
      const zz = Zt[i] + (Zt[i + 1] - Zt[i]) * t;
      const ph = PH[i] + (PH[i + 1] - PH[i]) * t;
      const w = width(uc);
      const nr = -Math.cos(ph), nz = Math.sin(ph);
      const tw = o.tw * uc, ct = Math.cos(tw), st = Math.sin(tw);
      const off = w * (
        -o.k * v * v
        + o.ruf * Math.sin(uc * o.fr + o.ph + v * 1.3) * v * v * smooth(0.15, 0.6, uc)
        + o.ruf * 0.5 * Math.sin(uc * o.fr * 2.3 + o.ph * 2 - v * 2.0) * Math.abs(v) * v * v * uc
        - 0.10 * Math.exp(-(v * v) / 0.02)
      );
      const sv = v * w;
      const sideAmt = sv * ct - off * st, nAmt = sv * st + off * ct;
      const rad = rr + nr * nAmt, zloc = zz + nz * nAmt, tang = sideAmt + o.bend * uc * uc * o.L;
      return [ca * rad - sa * tang, sa * rad + ca * tang, zloc];
    }
    function inner(u) {
      const i = Math.round(clamp(u, 0, 1) * N), ph = PH[i];
      return [-Math.cos(ph) * ca, -Math.cos(ph) * sa, Math.sin(ph)];
    }
    return { pos, width, inner };
  }

  const C = {
    crimson: [0.82, 0.07, 0.27], pink: [0.95, 0.33, 0.52], pale: [1.0, 0.86, 0.91], deep: [0.46, 0.01, 0.14],
    nectar: [0.90, 0.82, 0.22], backPink: [0.80, 0.42, 0.55], backGreen: [0.66, 0.70, 0.34],
    wiltY: [0.88, 0.76, 0.26], wiltP: [0.74, 0.40, 0.50], leafD: [0.10, 0.26, 0.08], leafL: [0.32, 0.52, 0.18]
  };

  function addPetal(fr, o, mode, nPts, nHair) {
    const S = petalSurface(o);
    const spots = [];
    if (mode !== 'leaf') {
      for (let i = 0; i < (mode === 'lily' ? 110 : 40); i++) {
        spots.push([0.07 + 0.62 * Math.pow(rand(), 1.25), rnd(-0.8, 0.8), rnd(0.004, 0.011) * o.L]);
      }
    }
    for (let i = 0; i < nPts; i++) {
      const u = Math.pow(rand(), 0.85), v = rnd(-1, 1), av = Math.abs(v);
      const P = S.pos(u, v), e = 0.004;
      const Pu = S.pos(u + e, v), Pv = S.pos(u, v + e);
      let nl = norm(cross([Pu[0] - P[0], Pu[1] - P[1], Pu[2] - P[2]], [Pv[0] - P[0], Pv[1] - P[1], Pv[2] - P[2]]));
      const ni = S.inner(u);
      if (nl[0] * ni[0] + nl[1] * ni[1] + nl[2] * ni[2] < 0) nl = [-nl[0], -nl[1], -nl[2]];
      let n = fr.dir(nl);
      const W = fr.pt(P);
      const front = n[2] > 0;
      if (!front) n = [-n[0], -n[1], -n[2]];
      let c;
      if (mode === 'leaf') {
        c = mix3(C.leafD, C.leafL, 0.25 + 0.5 * rand() * u);
        if (av < 0.06) c = mix3(c, C.leafL, 0.6);
      } else if (mode === 'wilt') {
        c = mix3(C.wiltY, C.wiltP, smooth(0.25, 0.9, av) * 0.8 + 0.15 * Math.sin(u * 9 + v * 3));
        c = mix3(c, C.pale, smooth(0.86, 1, av) * 0.8);
      } else if (front) {
        c = mix3(C.crimson, C.pink, smooth(0.3, 0.85, av));
        if (av < 0.12 && u > 0.25) c = mix3(c, C.deep, 0.35 * (1 - av / 0.12));
        c = mix3(c, C.pale, Math.max(smooth(0.8, 1.0, av), smooth(0.86, 1, u) * 0.6));
        const nect = (1 - smooth(0.12, 0.5, u)) * (1 - smooth(0.08, 0.3 + 0.2 * (1 - u), av));
        c = mix3(c, C.nectar, nect);
      } else {
        c = mix3(C.backPink, C.backGreen, (1 - smooth(0.0, 0.35, av)) * 0.75);
        c = mix3(c, C.pale, smooth(0.8, 1, av) * 0.7);
      }
      if (mode !== 'leaf' && (front || mode === 'wilt')) {
        const w = S.width(u);
        for (let s = 0; s < spots.length; s++) {
          const sp = spots[s], du = (u - sp[0]) * o.L, dv = (v - sp[1]) * w;
          if (du * du * 0.5 + dv * dv < sp[2] * sp[2]) {
            c = mix3(c, C.deep, mode === 'lily' ? 0.9 : 0.5);
            break;
          }
        }
      }
      const diff = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
      let sh = (0.36 + 0.8 * diff) * (0.55 + 0.45 * smooth(0, 0.3, u)) * (0.84 + 0.3 * rand());
      if (rand() < 0.04) sh *= 1.5;
      c = [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)];
      put(PTS, W, c, [0, 0, 0], rand(), 0);
      if (i % 14 === 0) surfSamples.push(W);
    }
    for (let i = 0; i < nHair; i++) {
      const u = 0.06 + 0.94 * Math.pow(rand(), 0.8), v = rand() < 0.5 ? -1 : 1;
      const P = S.pos(u, v), Q = S.pos(Math.min(1.02, u + 0.03 * rnd(-1, 2)), v * 1.3);
      let d = norm([Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]]);
      d = norm([d[0] + rnd(-0.45, 0.45), d[1] + rnd(-0.45, 0.45), d[2] + rnd(-0.45, 0.45)]);
      const len = o.L * rnd(0.025, 0.075) * (rand() < 0.08 ? 2.2 : 1) * (mode === 'leaf' ? 0.6 : 1);
      const W = fr.pt(P), V = fr.dir(d).map(x => x * len);
      const base = mode === 'leaf' ? [0.45, 0.6, 0.3] : mode === 'wilt' ? [0.95, 0.88, 0.6] : [0.97, 0.8, 0.86];
      const tip = mode === 'leaf' ? [0.7, 0.8, 0.55] : [1, 0.95, 0.96];
      const seed = rand();
      put(HAIR, W, base, V, seed, 0);
      put(HAIR, W, tip, V, seed, 1);
    }
  }

  function petalOpts(L, az, inner, droop) {
    return {
      L: L * rnd(0.9, 1.06), W: L * (inner ? rnd(0.2, 0.235) : rnd(0.15, 0.18)), az,
      phi0: droop ? rnd(0.05, 0.25) : rnd(0.7, 0.9),
      a1: droop ? rnd(0.3, 0.7) : rnd(0.9, 1.25),
      a2: droop ? rnd(0.2, 1.2) : rnd(1.2, 2.3),
      tw: rnd(-1.0, 1.0), bend: rnd(-0.18, 0.18), k: rnd(0.22, 0.4),
      ruf: rnd(0.16, 0.3), fr: rnd(16, 26), ph: rnd(0, TAU)
    };
  }

  function addStamens(fr, L) {
    const base = rnd(0, TAU);
    for (let i = 0; i < 7; i++) {
      const pist = i === 6, a = pist ? rnd(0, TAU) : base + i * TAU / 6 + rnd(-0.25, 0.25);
      const len = L * (pist ? 0.78 : rnd(0.55, 0.68)), spread = pist ? 0.12 : rnd(0.28, 0.42);
      const ca = Math.cos(a), sa = Math.sin(a);
      const at = t => { const r = spread * len * t * t, z = len * t * (1 - 0.15 * t); return [ca * r, sa * r, z]; };
      for (let k = 0; k < 520; k++) {
        const t = rand(), p = at(t), j = 0.007 * L;
        const c = pist ? [0.72, 0.8, 0.42] : mix3([0.80, 0.86, 0.36], [0.97, 0.80, 0.2], t);
        const sh = rnd(0.7, 1.15);
        put(PTS, fr.pt([p[0] + rnd(-j, j), p[1] + rnd(-j, j), p[2] + rnd(-j, j)]), c.map(x => Math.min(1, x * sh)), [0, 0, 0], rand(), 0);
      }
      const tip = at(1), t0 = at(0.96), ax = norm([tip[0] - t0[0], tip[1] - t0[1], tip[2] - t0[2]]);
      const side = norm(cross(ax, [ca, sa, 0.3]));
      for (let k = 0; k < (pist ? 160 : 420); k++) {
        const s = rnd(-1, 1), th = rnd(0, TAU), rr = (pist ? 0.022 : 0.02) * L * Math.sqrt(1 - s * s);
        const along = pist ? ax : side, o2 = cross(along, pist ? side : ax), hl = (pist ? 0.02 : 0.075) * L;
        const p = [0, 1, 2].map(q => tip[q] + along[q] * s * hl + (o2[q] * Math.cos(th) + (pist ? side[q] : ax[q]) * Math.sin(th)) * rr);
        const c = pist ? [0.45, 0.5, 0.22] : mix3([0.55, 0.2, 0.05], [0.9, 0.5, 0.15], rand());
        put(PTS, fr.pt(p), c, [0, 0, 0], rand(), 0);
      }
    }
  }

  function addLily(center, axis, L, opts = {}) {
    const fr = frame(center, axis), base = rnd(0, TAU), droop = !!opts.wilt;
    const n = opts.n || 15000;
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < 3; i++) {
        const az = base + i * TAU / 3 + (k ? TAU / 6 : 0) + rnd(-0.12, 0.12);
        addPetal(fr, petalOpts(L, az, k === 1, droop), droop ? 'wilt' : 'lily', k ? n : (n * 0.8) | 0, droop ? 400 : 700);
      }
    }
    if (!droop) addStamens(fr, L);
  }

  function addLeaf(origin, axis, az, L) {
    const fr = frame(origin, axis);
    addPetal(fr, {
      L, W: L * 0.13, az, phi0: rnd(0.9, 1.3), a1: rnd(0.2, 0.6), a2: rnd(0, 0.5),
      tw: rnd(-0.5, 0.5), bend: rnd(-0.1, 0.1), k: 0.5, ruf: 0.05, fr: 9, ph: rnd(0, TAU)
    }, 'leaf', 6500, 160);
  }

  function addBud(center, axis, L) {
    const fr = frame(center, axis);
    for (let i = 0; i < 9000; i++) {
      const s = rand(), th = rnd(0, TAU), rib = Math.cos(3 * th);
      const rad = 0.17 * L * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.72)), 0.8) * (1 + 0.1 * rib);
      const p = fr.pt([rad * Math.cos(th), rad * Math.sin(th), s * L]);
      let n = fr.dir(norm([Math.cos(th), Math.sin(th), 0.25 - s * 0.5]));
      if (n[2] < 0) n = n.map(x => -x);
      let c = mix3([0.28, 0.46, 0.14], [0.88, 0.84, 0.3], smooth(0.05, 0.55, s));
      if (rib < -0.75) c = mix3(c, [0.3, 0.4, 0.1], 0.6);
      const sh = (0.3 + 0.8 * Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2])) * rnd(0.85, 1.15);
      put(PTS, p, c.map(x => Math.min(1, x * sh)), [0, 0, 0], rand(), 0);
      if (i % 14 === 0) surfSamples.push(p);
      if (i % 22 === 0) {
        const d = fr.dir(norm([Math.cos(th) + rnd(-0.4, 0.4), Math.sin(th) + rnd(-0.4, 0.4), rnd(-0.3, 0.5)])).map(x => x * L * rnd(0.02, 0.05));
        const seed = rand();
        put(HAIR, p, [0.9, 0.88, 0.5], d, seed, 0);
        put(HAIR, p, [1, 1, 0.85], d, seed, 1);
      }
    }
  }

  function addStem(a, ctrl, b, rad) {
    for (let i = 0; i < 4200; i++) {
      const t = rand(), m = 1 - t, th = rnd(0, TAU);
      const c = [0, 1, 2].map(q => m * m * a[q] + 2 * m * t * ctrl[q] + t * t * b[q]);
      const n = [Math.cos(th), 0, Math.sin(th)];
      const p = [c[0] + n[0] * rad, c[1], c[2] + n[2] * rad];
      const sh = (0.25 + 0.75 * Math.max(0, n[0] * LIGHT[0] + Math.abs(n[2]) * LIGHT[2])) * rnd(0.8, 1.15);
      put(PTS, p, [0.22 * sh, 0.42 * sh, 0.13 * sh], [0, 0, 0], rand(), 0);
      if (i % 40 === 0) surfSamples.push(p);
    }
  }

  function buildScene() {
    const root = [0.12, -2.5, -0.35];
    const F = [
      { c: [-0.52, 0.80, 0.00], a: [-0.72, 0.28, 0.63], L: 1.15 },
      { c: [0.52, 0.18, 0.28], a: [0.30, 0.02, 0.95], L: 1.2 },
      { c: [-0.60, -0.85, 0.12], a: [-0.42, -0.5, 0.75], L: 1.18 }
    ];
    const wilt = { c: [0.78, -0.8, -0.1], a: [0.22, -0.95, 0.2], L: 0.95 };
    const bud = { c: [0.34, 1.2, -0.3], a: [0.25, 0.95, 0.15], L: 0.72 };
    for (const f of [...F, wilt, bud]) {
      const ax = norm(f.a);
      const back = [f.c[0] - ax[0] * 0.7, f.c[1] - ax[1] * 0.7 - 0.3, f.c[2] - ax[2] * 0.7];
      addStem(f.c, back, root, 0.032);
    }
    addLeaf([0.05, 0.75, -0.3], [0.2, 0.9, 0.3], 0.3, 0.9);
    addLeaf([0.1, -0.2, -0.3], [-0.1, 0.9, 0.3], 2.6, 0.85);
    addLeaf([0.2, -0.5, -0.35], [0.5, 0.7, 0.3], 0.0, 0.95);
    addLeaf([0.1, -1.4, -0.3], [-0.5, 0.6, 0.4], 3.3, 0.8);
    addLeaf([0.55, 0.9, -0.4], [0.6, 0.6, 0.2], 0.4, 0.7);
    addBud(bud.c, bud.a, bud.L);
    addLily(wilt.c, wilt.a, wilt.L, { wilt: true, n: 9000 });
    for (const f of F) addLily(f.c, f.a, f.L);

    const bins = new Map(), bh = 0.022;
    surfSamples.forEach((p, i) => {
      const k = Math.floor(p[1] / bh);
      if (!bins.has(k)) bins.set(k, []);
      bins.get(k).push(i);
    });
    let made = 0, guard = 0;
    while (made < 6000 && guard++ < 200000) {
      const a = surfSamples[rand() * surfSamples.length | 0];
      const row = bins.get(Math.floor(a[1] / bh) + (rand() * 3 | 0) - 1);
      if (!row) continue;
      const b = surfSamples[row[rand() * row.length | 0]];
      const dx = Math.abs(a[0] - b[0]);
      if (dx < 0.25 || dx > 1.3) continue;
      const z = Math.min(a[2], b[2]) - rnd(0.2, 0.5), g = rnd(0.3, 0.9);
      const col = [g, g * 0.95, g * 0.93];
      put(CONN, [a[0], a[1], z], col, [0, 0, 0], rand(), 0);
      put(CONN, [b[0], b[1], z], col, [0, 0, 0], rand(), 0);
      made++;
    }

    for (let i = 0; i < 1800; i++) {
      const p = [rnd(-1.3, 1.3), rnd(-2.5, 1.9), rnd(-0.9, 0.9)];
      const c = mix3([1.0, 0.86, 0.42], [1.0, 0.62, 0.72], rand());
      put(POLLEN, p, c, [0, 0, 0], rand(), 2);
    }
  }
  buildScene();

  const VS = `
  attribute vec3 aPos, aCol, aVec;
  attribute vec2 aSF;
  uniform mat3 uR;
  uniform float uT, uF, uAsp, uPs, uAlpha, uBias, uHair, uGrow, uGust;
  uniform vec3 uMood;
  varying vec4 vC;
  varying float vType;

  vec3 flow(vec3 p, float t){
    return vec3(
      sin(p.y*1.9 + t*0.55) + 0.6*sin(p.z*3.1 + p.x*1.3 + t*0.37),
      sin(p.x*2.2 + t*0.47 + 1.7) + 0.6*sin(p.z*2.7 - t*0.41 + p.y*0.9),
      sin(p.x*2.9 + p.y*1.1 + t*0.43) + 0.6*sin(p.y*2.5 - t*0.52));
  }

  void main(){
    float s = aSF.x, tip = aSF.y;
    vType = tip;
    vec3 p = aPos;

    float normH = clamp((p.y + 2.5) / 4.1, 0.0, 1.0);
    float startDelay = normH * 0.65;
    float localGrow = clamp((uGrow - startDelay) / 0.35, 0.0, 1.0);
    localGrow = smoothstep(0.0, 1.0, localGrow);

    if (tip < 1.5) {
      float riseY = mix(-2.5 + (p.y + 2.5) * 0.15, p.y, localGrow);
      float radialBloom = 0.25 + 0.75 * localGrow;
      p.x *= radialBloom;
      p.z *= radialBloom;
      p.y = riseY;
    }

    float flex = normH * normH;
    float windWave = sin(uT * 0.82 + p.x * 0.5 + p.z * 0.4) * 0.085;
    float windGust = sin(uT * 1.75 + p.y * 0.7 + p.x * 0.9) * 0.04;
    float clickGust = uGust * sin(uT * 5.0 + p.y * 1.5) * 0.22;
    float totalWindX = (windWave + windGust + clickGust) * flex;
    float totalWindZ = (sin(uT * 0.65 + 1.2) * 0.05 + windGust * 0.6) * flex;

    p.x += totalWindX;
    p.z += totalWindZ;
    p.y -= (windWave * windWave * 1.8) * flex;
    p.y += sin(uT * 1.0 + p.x * 1.2) * 0.028 * normH;

    if (tip < 0.5) {
      float flutter = sin(uT * 3.4 + p.x * 5.0 + p.z * 4.0 + s * 18.0) * 0.012 * smoothstep(0.3, 1.0, normH);
      p += flutter * vec3(sin(s * 6.28), cos(s * 6.28), sin(s * 3.14));
    }

    p += 0.018 * flow(p * 2.2, uT * 0.8) * normH;
    p += 0.003 * vec3(sin(uT * 2.4 + s * 90.0), cos(uT * 2.8 + s * 70.0), sin(uT * 1.8 + s * 50.0));

    if (tip >= 0.5 && tip < 1.5) {
      vec3 hv = aVec * uHair * (0.8 + 0.4 * sin(uT * 1.8 + s * 40.0));
      hv += length(aVec) * 0.45 * vec3(sin(uT * 2.3 + s * 61.0), cos(uT * 1.9 + s * 47.0), sin(uT * 1.5 + s * 29.0));
      p += tip * hv;
    }

    if (tip >= 1.5) {
      float py = mod(aPos.y + uT * 0.16 + s * 5.0 + 2.5, 4.6) - 2.5;
      p.y = py;
      p.x = aPos.x + sin(uT * 0.6 + s * 28.0 + py * 1.1) * 0.22;
      p.z = aPos.z + cos(uT * 0.5 + s * 19.0 + py * 0.9) * 0.22;
    }

    vec3 q = uR * p;
    float w = 6.0 - q.z;
    gl_Position = vec4(q.x * uF / uAsp, (q.y + 0.22) * uF, (-q.z * 0.15 - uBias) * w, w);

    float basePs = uPs * (6.0 / w);
    vec3 colored = aCol * uMood;

    if (tip >= 1.5) {
      float twinkle = 0.5 + 0.5 * sin(uT * 3.5 + s * 60.0);
      gl_PointSize = basePs * (0.8 + 0.7 * twinkle);
      vC = vec4(colored * (1.3 + 0.4 * twinkle), uAlpha * (0.45 + 0.55 * twinkle) * localGrow);
    } else {
      gl_PointSize = basePs * 1.08;
      vC = vec4(colored, uAlpha * (1.0 - 0.45 * tip));
    }
  }
  `;

  const FS = `
  precision mediump float;
  uniform float uIsLine;
  varying vec4 vC;
  varying float vType;

  void main(){
    if (uIsLine < 0.5) {
      vec2 coord = gl_PointCoord - vec2(0.5);
      if (dot(coord, coord) > 0.25) discard;
    }
    gl_FragColor = vC;
  }
  `;

  function sh(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);

  const loc = {};
  for (const n of ['aPos', 'aCol', 'aVec', 'aSF']) loc[n] = gl.getAttribLocation(prog, n);
  const U = {};
  for (const n of ['uR', 'uT', 'uF', 'uAsp', 'uPs', 'uAlpha', 'uBias', 'uHair', 'uGrow', 'uGust', 'uMood', 'uIsLine']) {
    U[n] = gl.getUniformLocation(prog, n);
  }

  function buf(arr) {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
    return { b, n: arr.length / 11 };
  }

  const B = {
    pts: buf(PTS),
    hair: buf(HAIR),
    conn: buf(CONN),
    pollen: buf(POLLEN)
  };

  function bind(o) {
    gl.bindBuffer(gl.ARRAY_BUFFER, o.b);
    const S = 44;
    gl.enableVertexAttribArray(loc.aPos); gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, S, 0);
    gl.enableVertexAttribArray(loc.aCol); gl.vertexAttribPointer(loc.aCol, 3, gl.FLOAT, false, S, 12);
    gl.enableVertexAttribArray(loc.aVec); gl.vertexAttribPointer(loc.aVec, 3, gl.FLOAT, false, S, 24);
    gl.enableVertexAttribArray(loc.aSF);  gl.vertexAttribPointer(loc.aSF, 2, gl.FLOAT, false, S, 36);
  }

  let W = innerWidth, H = innerHeight, DPR = 1;
  let asciiCols = 120, asciiRows = 50;
  const CELL_W = 10, CELL_H = 15;

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth;
    H = innerHeight;
    cv.width = W * DPR;
    cv.height = H * DPR;
    gl.viewport(0, 0, cv.width, cv.height);

    asciiCv.width = W * DPR;
    asciiCv.height = H * DPR;
    asciiCols = Math.max(24, Math.floor(W / CELL_W));
    asciiRows = Math.max(16, Math.floor(H / CELL_H));
    sampleCv.width = asciiCols;
    sampleCv.height = asciiRows;
  }
  addEventListener('resize', resize);
  resize();

  // Render Mode: ASCII vs 3D Point-Cloud
  let asciiMode = localStorage.getItem('living_lilies_mode') !== '3d';
  const modeBtn = document.getElementById('modeBtn');
  const modeLabel = document.getElementById('modeLabel');

  function syncModeUI() {
    if (asciiMode) {
      asciiCv.classList.remove('hidden');
      if (modeLabel) modeLabel.textContent = '⌨️ ASCII Live';
    } else {
      asciiCv.classList.add('hidden');
      if (modeLabel) modeLabel.textContent = '✨ 3D Points';
    }
  }
  syncModeUI();

  function toggleMode() {
    asciiMode = !asciiMode;
    localStorage.setItem('living_lilies_mode', asciiMode ? 'ascii' : '3d');
    syncModeUI();
    showToast(asciiMode ? '⌨️ Animated ASCII Mode' : '✨ 3D Point-Cloud Mode');
  }
  if (modeBtn) modeBtn.addEventListener('click', toggleMode);

  // Color Mood Themes
  const MOODS = [
    { name: '🌸 Ruby Crimson', tint: [1.0, 1.0, 1.0], dot: '#e0355b' },
    { name: '🌙 Moonlight Cyan', tint: [0.65, 0.95, 1.35], dot: '#38bdf8' },
    { name: '✨ Twilight Gold', tint: [1.35, 1.08, 0.45], dot: '#f59e0b' },
    { name: '🔮 Velvet Amethyst', tint: [1.15, 0.72, 1.35], dot: '#c084fc' },
    { name: '💚 Matrix Emerald', tint: [0.35, 1.45, 0.65], dot: '#22c55e' }
  ];
  let currentMoodIndex = Number(localStorage.getItem('living_lilies_mood') || 0) % MOODS.length;
  const moodBtn = document.getElementById('moodBtn');
  const moodLabel = document.getElementById('moodLabel');
  const themeDot = document.getElementById('themeDot');

  function syncMoodUI() {
    const mood = MOODS[currentMoodIndex];
    if (moodLabel) moodLabel.textContent = mood.name;
    if (themeDot) {
      themeDot.style.background = mood.dot;
      themeDot.style.boxShadow = `0 0 10px ${mood.dot}`;
    }
    document.documentElement.style.setProperty('--accent', mood.dot);
  }
  syncMoodUI();

  function cycleMood() {
    currentMoodIndex = (currentMoodIndex + 1) % MOODS.length;
    localStorage.setItem('living_lilies_mood', String(currentMoodIndex));
    syncMoodUI();
    showToast(`Mood: ${MOODS[currentMoodIndex].name}`);
  }
  if (moodBtn) moodBtn.addEventListener('click', cycleMood);

  // Toast & Snapshot
  const shotBtn = document.getElementById('shotBtn');
  const toast = document.getElementById('toast');
  let toastTimeout;
  function showToast(msg) {
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => toast.classList.remove('show'), 2200);
  }

  function captureSnapshot() {
    try {
      const targetCanvas = asciiMode ? asciiCv : cv;
      const dataUrl = targetCanvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.download = `living-lilies-${asciiMode ? 'ascii' : '3d'}-${Date.now()}.png`;
      a.href = dataUrl;
      a.click();
      showToast('📸 Snapshot Saved!');
    } catch (err) {
      console.error('Snapshot failed', err);
    }
  }
  if (shotBtn) shotBtn.addEventListener('click', captureSnapshot);

  // Gyroscopic Controls & Interactive Wind Gust
  const mouse = { x: 0, y: 0, tx: 0, ty: 0, isDown: false, lx: 0, ly: 0 };
  const gyro = { pitch: 0, yaw: 0, roll: 0, targetPitch: 0, targetYaw: 0, targetRoll: 0, active: false };
  let lastYaw = 0, lastPitch = 0, gyroPrecessionRoll = 0;
  let gustStrength = 0;

  const hud = document.getElementById('hud');
  let hudTimer = setTimeout(() => hud && hud.classList.add('fade'), 4500);

  function wakeHud() {
    if (!hud) return;
    hud.classList.remove('fade');
    clearTimeout(hudTimer);
    hudTimer = setTimeout(() => hud.classList.add('fade'), 3500);
  }

  function handleDeviceOrientation(e) {
    if (e.beta === null && e.gamma === null) return;
    gyro.active = true;
    const normBeta = clamp((e.beta - 40) / 45, -1.2, 1.2);
    const normGamma = clamp(e.gamma / 45, -1.2, 1.2);
    gyro.targetPitch = normBeta * 0.75;
    gyro.targetYaw = normGamma * 0.95;
    gyro.targetRoll = -normGamma * 0.45;
  }

  if (window.DeviceOrientationEvent) {
    window.addEventListener('deviceorientation', handleDeviceOrientation, true);
  }

  function requestGyroPermission() {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      DeviceOrientationEvent.requestPermission()
        .then(permissionState => {
          if (permissionState === 'granted') {
            window.addEventListener('deviceorientation', handleDeviceOrientation, true);
          }
        })
        .catch(console.error);
    }
  }

  addEventListener('pointerdown', e => {
    if (e.target.closest('.top-bar, .hud')) return;
    requestGyroPermission();
    mouse.isDown = true;
    mouse.lx = e.clientX;
    mouse.ly = e.clientY;
    gustStrength = 1.0;
    wakeHud();
  });

  addEventListener('pointermove', e => {
    wakeHud();
    if (mouse.isDown) {
      const dx = (e.clientX - mouse.lx) / W * 3.5;
      const dy = (e.clientY - mouse.ly) / H * 3.5;
      mouse.tx += dx;
      mouse.ty += dy;
      mouse.lx = e.clientX;
      mouse.ly = e.clientY;
    } else if (!gyro.active) {
      const px = (e.clientX / W) * 2 - 1;
      const py = (e.clientY / H) * 2 - 1;
      mouse.tx = mouse.tx * 0.95 + px * 0.35 * 0.05;
      mouse.ty = mouse.ty * 0.95 + py * 0.25 * 0.05;
    }
  });

  addEventListener('pointerup', () => { mouse.isDown = false; });
  addEventListener('pointercancel', () => { mouse.isDown = false; });

  let paused = false, t = 0, last = performance.now();
  let growStart = performance.now();

  addEventListener('keydown', e => {
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.key === ' ') {
      paused = !paused;
      wakeHud();
      showToast(paused ? '⏸️ Paused' : '▶️ Resumed');
      e.preventDefault();
    } else if (e.key === 'r' || e.key === 'R') {
      growStart = performance.now();
      wakeHud();
      showToast('🌱 Blooming Anew');
    } else if (e.key === 'c' || e.key === 'C') {
      cycleMood();
      wakeHud();
    } else if (e.key === 'a' || e.key === 'A') {
      toggleMode();
      wakeHud();
    } else if (e.key === 's' || e.key === 'S') {
      captureSnapshot();
    }
  });

  const ASCII_RAMP = ' .,:;+*?%S#@';
  const RAMP_LEN = ASCII_RAMP.length - 1;

  function renderAsciiPass() {
    sampleCtx.drawImage(cv, 0, 0, asciiCols, asciiRows);
    const img = sampleCtx.getImageData(0, 0, asciiCols, asciiRows).data;

    asciiCtx.fillStyle = '#04060c';
    asciiCtx.fillRect(0, 0, asciiCv.width, asciiCv.height);

    const stepX = asciiCv.width / asciiCols;
    const stepY = asciiCv.height / asciiRows;
    const fontSize = Math.max(9, Math.floor(stepY * 0.95));

    asciiCtx.font = `600 ${fontSize}px ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace`;
    asciiCtx.textBaseline = 'top';

    for (let y = 0; y < asciiRows; y++) {
      const py = y * stepY;
      for (let x = 0; x < asciiCols; x++) {
        const idx = (y * asciiCols + x) * 4;
        const r = img[idx];
        const g = img[idx + 1];
        const b = img[idx + 2];

        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum < 14) continue;

        const normLum = Math.min(1, (lum - 14) / 210);
        const charIdx = Math.min(RAMP_LEN, Math.floor(normLum * RAMP_LEN));
        const ch = ASCII_RAMP[charIdx];
        if (ch === ' ') continue;

        const boost = 1.32;
        const cr = Math.min(255, (r * boost) | 0);
        const cg = Math.min(255, (g * boost) | 0);
        const cb = Math.min(255, (b * boost) | 0);

        asciiCtx.fillStyle = `rgb(${cr},${cg},${cb})`;
        asciiCtx.fillText(ch, x * stepX, py);
      }
    }
  }

  function frameLoop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!paused) t += dt;

    gustStrength *= 0.94;
    mouse.x += (mouse.tx - mouse.x) * 0.06;
    mouse.y += (mouse.ty - mouse.y) * 0.06;

    gyro.pitch += (gyro.targetPitch - gyro.pitch) * 0.08;
    gyro.yaw += (gyro.targetYaw - gyro.yaw) * 0.08;
    gyro.roll += (gyro.targetRoll - gyro.roll) * 0.08;

    const growElapsed = (now - growStart) / 1000;
    const rawGrow = Math.min(1.0, Math.max(0.0, growElapsed / 3.2));
    const growProgress = 1.0 - Math.pow(1.0 - rawGrow, 3.0);

    const yawVel = (mouse.x - lastYaw) / (dt || 0.016);
    const pitchVel = (mouse.y - lastPitch) / (dt || 0.016);
    lastYaw = mouse.x;
    lastPitch = mouse.y;

    const targetPrecession = clamp(-yawVel * 0.09, -0.4, 0.4);
    gyroPrecessionRoll += (targetPrecession - gyroPrecessionRoll) * 0.1;

    const nutationSpeed = 2.6;
    const nutationAmp = 0.02 + clamp((Math.abs(yawVel) + Math.abs(pitchVel)) * 0.015, 0, 0.04);
    const nutation = Math.sin(t * nutationSpeed) * nutationAmp;

    const ay = Math.sin(t * 0.21) * 0.12 + mouse.x * 0.85 + gyro.yaw;
    const ax = Math.sin(t * 0.15 + 1) * 0.05 + mouse.y * 0.65 + gyro.pitch + nutation;
    const az = gyroPrecessionRoll + gyro.roll + Math.sin(t * 0.28) * 0.035;

    const cx = Math.cos(ax), sx = Math.sin(ax);
    const cy = Math.cos(ay), sy = Math.sin(ay);
    const cz = Math.cos(az), sz = Math.sin(az);

    const R = [
      cy * cz - sy * sx * sz,
      cy * sz + sy * sx * cz,
      -sy * cx,
      -cx * sz,
      cx * cz,
      sx,
      sy * cz + cy * sx * sz,
      sy * sz - cy * sx * cz,
      cy * cx
    ];

    const asp = cv.width / cv.height;

    gl.depthMask(true);
    gl.clearColor(0.02, 0.025, 0.035, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);

    gl.uniformMatrix3fv(U.uR, false, R);
    gl.uniform1f(U.uT, t);
    gl.uniform1f(U.uAsp, asp);
    gl.uniform1f(U.uF, Math.min(6 / 2.0, 6 * asp / 1.8));
    gl.uniform1f(U.uPs, Math.max(1.8, Math.min(cv.height, cv.width * 1.2) / 900 * 2.8));
    gl.uniform1f(U.uHair, 1.0 + 0.4 * Math.sin(t * 0.55));
    gl.uniform1f(U.uGrow, growProgress);
    gl.uniform1f(U.uGust, gustStrength);
    gl.uniform3fv(U.uMood, MOODS[currentMoodIndex].tint);

    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.uniform1f(U.uIsLine, 0.0);
    gl.uniform1f(U.uAlpha, 1.0);
    gl.uniform1f(U.uBias, 0.0);
    bind(B.pts);
    gl.drawArrays(gl.POINTS, 0, B.pts.n);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.uniform1f(U.uIsLine, 1.0);
    gl.uniform1f(U.uAlpha, 0.2);
    bind(B.conn);
    gl.drawArrays(gl.LINES, 0, B.conn.n);

    gl.uniform1f(U.uAlpha, 0.75);
    gl.uniform1f(U.uBias, 0.004);
    bind(B.hair);
    gl.drawArrays(gl.LINES, 0, B.hair.n);

    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.uniform1f(U.uIsLine, 0.0);
    gl.uniform1f(U.uAlpha, 0.85);
    bind(B.pollen);
    gl.drawArrays(gl.POINTS, 0, B.pollen.n);

    if (asciiMode) {
      renderAsciiPass();
    }

    requestAnimationFrame(frameLoop);
  }

  requestAnimationFrame(frameLoop);
})();

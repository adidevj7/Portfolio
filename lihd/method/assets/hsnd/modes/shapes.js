/* =======================================================================
 * modes/shapes.js — the analytic cross-section bench (P3, fig 13).
 *
 * The interactive version of the film's beat_slice_intuition.html: a unit
 * sphere and a unit cube in 3D, the 3-sphere and the tesseract in 4D, each cut
 * by a hyperplane you can move, with the section drawn beside the object.
 *
 * WHAT IS PORTED, VERBATIM, FROM THE FILM
 *   - sectionCube(d, nRaw, cRaw)  the whole sectioning routine, including its
 *     TOL rule (a cube vertex lying ON the hyperplane is a section vertex in
 *     its own right). That rule is the reason the centre station of the
 *     tesseract's diagonal is a regular OCTAHEDRON here and not a 12-vertex
 *     near-miss: at c = 2 no edge strictly crosses, six vertices lie on the
 *     cut, and an epsilon-nudged station would print TRUNC TETRAHEDRON.
 *   - rotAtoB / orderRing            continuous hyperplane frame, deterministic winding
 *   - measureSolid / solidName       a name is EARNED: zero circumradius spread
 *                                    and zero edge spread, or no name at all
 *   - proj4to3                       the 4D wireframe portrait (dist 1.90)
 *   - dwellPath / sweep              the slider that STOPS at named stations
 *   - tessState                      perpendicular -> tilt -> sweep, the film's
 *                                    three phases, so the scroll-driven
 *                                    tesseract is the film's own beat
 *   - the palette (CFG.themes.paper) and drawSolid's shading
 *     lerp(fillLo, fillHi, 0.20 + 0.80*|n.L|), L = unit(-0.34, 0.62, 0.71)
 *
 * WHAT CHANGED, AND WHY
 *   The film draws into a 2D canvas with a rocking orthographic camera; here
 *   the shared stage draws three.js into one WebGL context, so the camera is
 *   the reader's. The 4D sections are real solids you turn (spec: "the 4D
 *   sections are orbitable solids"); the 3D sections are polygons and keep the
 *   film's face-on framing on a camera of their own, exactly as the film sets
 *   them. Nothing about the geometry changed: every number on screen is
 *   counted or measured off the computed section, never looked up.
 *
 * WHAT CHANGED ON 21 SEPTEMBER (the reader's own notes on the draft)
 *   1. ONE COLOUR FOR THE BODY. Every solid is the site's Columbia blue --
 *      #B9D9EB lit, #9BCBEB shaded -- with INK edges; the film's wider blue
 *      ramp and the 4-ball's blue->red W rainbow are gone, and depth along W
 *      is a lightness walk inside that one pair (ballDepthBlue). The knife,
 *      and where it stands on the object, keep the film's signal blue, and
 *      only they do.
 *   2. ONE SHAPE AT A TIME. The four objects are BIG TABS above the picture
 *      (48 px tall, 13 px labels, a real tablist) and the scroll no longer
 *      walks the ladder from sphere to tesseract: it drives the knife of
 *      whichever shape is selected, and nothing else. See buildTabs, param().
 *   3. THE FIGURE OPENS ON THE 3-SPHERE (DEFAULT_OBJECT = 'ball4'), not on the
 *      sphere; `data-object` still overrides it and the tab order is unchanged.
 *   4. THE TABS ARE CAUGHT ON `document` IN THE CAPTURE PHASE. They were
 *      reported dead and they were: notes.js's own capture-phase click handler
 *      stopPropagation()s every click on the page while its Note mode is on.
 *      The whole story, and why this is the minimum override, is at onTabClick.
 *   Everything MEASURED is untouched by both: the named stations, the regular
 *   octahedron at C = 2.000, every count on screen.
 *
 * ZERO DATA. No pack, no fetch, no simulation — everything is computed here.
 * ==================================================================== */

import { registerMode } from '../hsnd.js';
import * as THREE from '../vendor/three.module.js';

/* ======================================================================
 * 1. the film's look — beat_slice_intuition.html CFG.themes.paper
 * ==================================================================== */
const TH = {
  rule: '#D3DAE0', ink: '#12171C', ink2: '#45535F', ink3: '#6F7D89',
  /* ONE COLOUR FOR THE BODY (21 Sep, user's call). Every solid this figure
     draws — a section, a shell, a ball — is the site's Columbia blue and
     nothing else: #B9D9EB lit, the slightly deeper #9BCBEB where the light
     falls away, and the FORM is carried by ink edges and the |n.L| shade
     rather than by hue. The film's wider #84AACC -> #D6E9F3 ramp and the
     4-ball's blue->red W rainbow are both gone; depth along W is now a
     lightness walk INSIDE this pair (ballDepthBlue), which is the "shading /
     opacity in the same blue" the brief asks for. */
  fillLo: '#9BCBEB',   // Columbia Blue, shaded away from the light
  fillHi: '#B9D9EB',   // Columbia Blue, lit  (--hs-hl, the site's own token)
  signal: '#1D4F91',   // Primary Blue — the KNIFE, and only the knife
  ghost: '#BCC2C6',    // the object where it is NOT being cut
  dim: { 2: '#440154', 3: '#31688e', 4: '#1f9e89' }
};
/* the one light on the film's page. It lives in the film's CAMERA space; here
   it is fixed in world space so the shading of an orbited solid is stable
   rather than sliding with the reader's hand. */
const LIGHT = unitv([-0.34, 0.62, 0.71]);

/* ======================================================================
 * 2. linear algebra — R^3 and R^4, same code (film section 3)
 * ==================================================================== */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => a + (b - a) * t;
const smoother = t => t * t * t * (t * (t * 6 - 15) + 10);
const span = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
function dot(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
function sub(a, b) { return a.map((v, i) => v - b[i]); }
function scl(a, k) { return a.map(v => v * k); }
function len(a) { return Math.sqrt(dot(a, a)); }
function unitv(a) { const L = len(a); return L > 1e-12 ? scl(a, 1 / L) : a.slice(); }
function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function mean(pts) {
  const c = new Array(pts[0].length).fill(0);
  for (const p of pts) for (let i = 0; i < c.length; i++) c[i] += p[i] / pts.length;
  return c;
}
/** minimal rotation carrying unit a onto unit b (film section 3). A basis
    transported along this rotation is continuous as the normal turns; a
    Gram-Schmidt or SVD basis flips sign and the section appears to jump. */
function rotAtoB(a, b) {
  const c = dot(a, b);
  if (c > 1 - 1e-12) return x => x.slice();
  const w = unitv(sub(b, scl(a, c)));
  const s = Math.sqrt(Math.max(0, 1 - c * c));
  return function (x) {
    const xa = dot(a, x), xw = dot(w, x);
    const out = x.slice();
    for (let i = 0; i < x.length; i++) out[i] += (c - 1) * (xa * a[i] + xw * w[i]) + s * (xa * w[i] - xw * a[i]);
    return out;
  };
}

/* ======================================================================
 * 3. sectioning — verbatim from the film (its section 4)
 * ==================================================================== */
const TOL = 1e-9;
function cubeCombinatorics(d) {
  const V = [];
  for (let m = 0; m < (1 << d); m++) { const v = []; for (let i = 0; i < d; i++) v.push((m >> i) & 1); V.push(v); }
  const E = [];
  for (let m = 0; m < (1 << d); m++) for (let i = 0; i < d; i++) { const o = m | (1 << i); if (o !== m) E.push([m, o]); }
  return { V, E };
}
const CUBE3 = cubeCombinatorics(3);          // 8 vertices, 12 edges
const CUBE4 = cubeCombinatorics(4);          // 16 vertices, 32 edges

function orderRing(P3, ids) {
  const pts = ids.map(i => P3[i]);
  const c = mean(pts);
  let bi = 0, bd = -1;
  ids.forEach((id, k) => { const d = len(sub(P3[id], c)); if (d > bd + 1e-12) { bd = d; bi = k; } });
  const u = unitv(sub(P3[ids[bi]], c));
  let nrm = null, best = -1;
  for (let j = 0; j < ids.length; j++) for (let k = j + 1; k < ids.length; k++) {
    const x = cross3(sub(P3[ids[j]], c), sub(P3[ids[k]], c));
    const m = len(x); if (m > best + 1e-12) { best = m; nrm = x; }
  }
  if (!nrm || best < 1e-10) return null;
  nrm = unitv(nrm);
  const w = cross3(nrm, u);
  const keyed = ids.map(id => { const r = sub(P3[id], c); return { id, a: Math.atan2(dot(r, w), dot(r, u)) }; });
  keyed.sort((p, q) => (p.a - q.a) || (p.id - q.id));
  return { ids: keyed.map(k => k.id), n: nrm, c };
}

/**
 * Section of the unit d-cube by { n . x = c }. `amb` are the cut points in the
 * cube's own coordinates, `loc` the same points in an orthonormal frame of the
 * cutting hyperplane ((d-1)-dimensional), `facets` the section of each of the
 * cube's own 2d facets — which is why the face counts printed on screen are
 * counts and not a table.
 */
function sectionCube(d, nRaw, cRaw) {
  const CC = d === 4 ? CUBE4 : CUBE3;
  const L = len(nRaw);
  const n = scl(nRaw, 1 / L);
  const c = cRaw / L;                          // station measured along nRaw
  const w = CC.V.map(v => dot(n, v) - c);

  const nAxis = new Array(d).fill(0); nAxis[d - 1] = 1;
  const R = rotAtoB(nAxis, n);
  const B = [];
  for (let i = 0; i < d - 1; i++) { const e = new Array(d).fill(0); e[i] = 1; B.push(R(e)); }

  const amb = [];
  const vertOf = new Array(CC.V.length).fill(-1);
  const edgeOf = new Array(CC.E.length).fill(-1);

  /* (a) cube vertices ON the hyperplane are section vertices in their own right */
  CC.V.forEach((v, vi) => { if (Math.abs(w[vi]) <= TOL) { vertOf[vi] = amb.length; amb.push(v.slice()); } });
  /* (b) edges whose endpoints are strictly on opposite sides */
  CC.E.forEach((e, ei) => {
    const wa = w[e[0]], wb = w[e[1]];
    if (!((wa < -TOL && wb > TOL) || (wa > TOL && wb < -TOL))) return;
    const t = wa / (wa - wb);
    const a = CC.V[e[0]], b = CC.V[e[1]];
    edgeOf[ei] = amb.length;
    amb.push(a.map((v, i) => v + t * (b[i] - v)));
  });
  const loc = amb.map(p => B.map(bv => dot(p, bv)));

  const facets = [];
  for (let i = 0; i < d; i++) for (let v = 0; v < 2; v++) {
    const ids = [];
    CC.V.forEach((vv, vi) => { if (vertOf[vi] >= 0 && vv[i] === v) ids.push(vertOf[vi]); });
    CC.E.forEach((e, ei) => {
      if (edgeOf[ei] < 0) return;
      if (CC.V[e[0]][i] === v && CC.V[e[1]][i] === v) ids.push(edgeOf[ei]);
    });
    if (ids.length < 3) continue;
    if (d === 4) { const ring = orderRing(loc, ids); if (ring) facets.push(ring.ids); }
    else facets.push(ids);
  }

  let ring2 = null;
  if (d === 3) {
    const ids = loc.map((_, i) => i);
    const c2 = mean(loc.length ? loc : [[0, 0]]);
    ring2 = ids.map(i => ({ i, a: Math.atan2(loc[i][1] - c2[1], loc[i][0] - c2[0]) }))
               .sort((p, q) => (p.a - q.a) || (p.i - q.i)).map(k => k.i);
  }
  return { n, c, amb, loc, facets, ring: ring2, basis: B };
}

/* ======================================================================
 * 4. measuring and naming — a name has to be EARNED (film section 11)
 * ==================================================================== */
const REG_TOL = 1e-9;
function measureSolid(loc, facets) {
  const nV = loc.length, nF = facets.length;
  const out = { v: nV, f: nF, rSpread: Infinity, eSpread: Infinity, rMax: 0, eMax: 0, edges: 0,
                faceSizes: facets.map(x => x.length).sort((a, b) => a - b) };
  if (nV < 4) { if (nV === 1) { out.rSpread = 0; out.eSpread = 0; } return out; }
  const ctr = mean(loc);
  let rlo = Infinity, rhi = -Infinity;
  for (const p of loc) { const r = len(sub(p, ctr)); if (r < rlo) rlo = r; if (r > rhi) rhi = r; }
  let elo = Infinity, ehi = -Infinity, ne = 0;
  for (const fa of facets) for (let i = 0; i < fa.length; i++) {
    const e = len(sub(loc[fa[i]], loc[fa[(i + 1) % fa.length]]));
    if (e < elo) elo = e; if (e > ehi) ehi = e; ne++;
  }
  out.rMax = rhi; out.eMax = ehi; out.edges = ne / 2;      /* each edge is on two facets */
  out.rSpread = rhi > 1e-12 ? (rhi - rlo) / rhi : 0;
  out.eSpread = ehi > 1e-12 ? (ehi - elo) / ehi : 0;
  return out;
}
/** the same for a plane section: its one polygon is `ring`, not `facets` */
function measurePoly(loc, ring) {
  const nV = loc.length;
  const out = { v: nV, f: 0, rSpread: Infinity, eSpread: Infinity, rMax: 0, eMax: 0, edges: 0 };
  if (!ring || ring.length < 3) { if (nV === 1) { out.rSpread = 0; out.eSpread = 0; } return out; }
  const pts = ring.map(i => loc[i]);
  const ctr = mean(pts);
  let rlo = Infinity, rhi = -Infinity;
  for (const p of pts) { const r = len(sub(p, ctr)); if (r < rlo) rlo = r; if (r > rhi) rhi = r; }
  let elo = Infinity, ehi = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const e = len(sub(pts[i], pts[(i + 1) % pts.length]));
    if (e < elo) elo = e; if (e > ehi) ehi = e;
  }
  out.edges = pts.length; out.rMax = rhi; out.eMax = ehi;
  out.rSpread = rhi > 1e-12 ? (rhi - rlo) / rhi : 0;
  out.eSpread = ehi > 1e-12 ? (ehi - elo) / ehi : 0;
  return out;
}
function solidName(m) {
  if (!m) return '';
  if (m.v === 1 && m.f === 0) return 'POINT';
  if (!(m.rSpread < REG_TOL && m.eSpread < REG_TOL)) return '';
  if (m.v === 4 && m.f === 4) return 'REGULAR TETRAHEDRON';
  if (m.v === 6 && m.f === 8) return 'REGULAR OCTAHEDRON';
  if (m.v === 8 && m.f === 6) return 'CUBE';
  if (m.v === 12 && m.f === 8) return 'TRUNC TETRAHEDRON';
  return '';
}
function polyName(n) {
  return n === 1 ? 'POINT' : n === 3 ? 'TRIANGLE' : n === 4 ? 'QUADRILATERAL'
       : n === 5 ? 'PENTAGON' : n === 6 ? 'HEXAGON' : n >= 3 ? n + '-GON' : '';
}
/** a plane section is named by COUNT, and called regular only when measured so */
function polyNameMeasured(m) {
  const base = polyName(m.v);
  if (!base || m.v < 3) return base;
  return (m.rSpread < REG_TOL && m.eSpread < REG_TOL) ? 'REGULAR ' + base : base;
}

/* ======================================================================
 * 5. the four objects
 * ==================================================================== */
const AXIS3 = [0, 0, 1], DIAG3 = [1, 1, 1];
const AXIS4 = [0, 0, 0, 1], DIAG4 = [1, 1, 1, 1];
const PROJ4_DIST = 1.90;                        // CFG.proj4.dist
/** 4D -> 3D perspective, used ONLY for the wireframe portrait (film section 11) */
function proj4to3(p) {
  const q = p.map(v => v - 0.5);
  const d = PROJ4_DIST - q[3];
  const k = 1 / Math.max(0.35, d);
  return [q[0] * k * PROJ4_DIST, q[1] * k * PROJ4_DIST, q[2] * k * PROJ4_DIST];
}
/** exact circumradius of the widest diagonal section of the unit tesseract:
    the central octahedron. Computed, not typed — see animations/verify_slice.py. */
const TESS_RMAX = (() => {
  const s = sectionCube(4, DIAG4, 2);
  const c = mean(s.loc);
  return Math.max.apply(null, s.loc.map(p => len(sub(p, c))));
})();
/** the widest diagonal section of the unit cube is NOT the hexagon at 1.5
    (1/sqrt2) but the maximal triangle at 1 (sqrt(2/3)) — film's own note. */
const CUBE_SECTION_RMAX = Math.sqrt(2 / 3);
const TESS_PROJ_RMAX = Math.max.apply(null, CUBE4.V.map(v => len(proj4to3(v))));

const OBJECTS = {
  sphere: {
    key: 'sphere', dim: 3, kind: 'ball', label: 'SPHERE 3D', title: 'SPHERE', sec: 'SECTION 2D',
    normals: ['axis'], station: 'h', ref: 1, objR: 1, home: 0,
    keys: { axis: [-1, 0, 1] }, step: 0.005,
    rule: 'r = √(1 − h²)'
  },
  cube: {
    key: 'cube', dim: 3, kind: 'cube', label: 'CUBE 3D', title: 'CUBE', sec: 'SECTION 2D',
    normals: ['axis', 'diag'], station: 'c', ref: CUBE_SECTION_RMAX, objR: Math.sqrt(3) / 2,
    nvec: { axis: AXIS3, diag: DIAG3 },
    keys: { axis: [0, 0.5, 1], diag: [0, 1, 1.5, 2, 3] }, dwell: 0.55, step: 0.005,
    home: { axis: 0.5, diag: 1.5 }
  },
  ball4: {
    key: 'ball4', dim: 4, kind: 'ball', label: '3-SPHERE 4D', title: 'HYPERSPHERE', sec: 'SECTION 3D',
    normals: ['axis'], station: 'w', ref: 1, objR: 1, home: 0,
    keys: { axis: [-1, 0, 1] }, step: 0.005,
    rule: 'r = √(1 − w²)'
  },
  tess: {
    key: 'tess', dim: 4, kind: 'cube', label: 'TESSERACT 4D', title: '4D CUBE', sec: 'SECTION 3D',
    normals: ['axis', 'diag'], station: 'c', ref: TESS_RMAX, objR: TESS_PROJ_RMAX,
    nvec: { axis: AXIS4, diag: DIAG4 },
    keys: { axis: [0, 0.5, 1], diag: [0, 1, 1.5, 2, 2.5, 3, 4] }, dwell: 0.60, step: 0.005,
    /* the caption's claim gets a stop a reader can actually land on: 3.6 against
       the film's flat 0.60, so C = 2.000 exactly holds for 27 % of the diagonal
       phase instead of 5.9 %. Every other station keeps the film's 0.60. */
    hold: { 2: 3.6 },
    home: { axis: 0.5, diag: 2 }
  }
};
const ORDER = ['sphere', 'cube', 'ball4', 'tess'];

/* THE LADDER IS GONE (21 Sep, user's call). Scroll used to walk all four
   objects in turn at the film's own scene lengths (sphere 170, cube 205,
   ball4 130, tess 265 of 770 frames), which meant the reader could not stay
   on the shape they were looking at: scrolling to see the knife move took the
   shape away. The FOUR BIG TABS above the picture pick the shape now, and the
   scroll drives ONE thing — the knife of the shape that is selected. The
   film's per-object beats are untouched (driveScene, dwellPath, tessState);
   only the stage that switched objects for you is removed. */

/** A sweep that eases in and out and HOLDS at both ends (film section 2). */
function sweep(t, hold) { return smoother(span(t, hold, 1 - hold)); }
/** A slider that MOVES, then STOPS, then moves again. During a dwell the
    returned station is the key value BIT FOR BIT — which is what lets this
    print REGULAR OCTAHEDRON at station 2 instead of a near-miss.

    `hold` optionally gives ONE key a longer stop than the rest, as
    `{ <key value>: <dwell width> }`. WHY: with the film's flat dwell of 0.60
    and the tesseract's seven diagonal stations, the plateau at C = 2.000 — the
    regular octahedron this figure's caption promises — was 5.9 % of the
    diagonal phase, which is 1.1 % of the whole ladder, 21.6 px of a 1962 px
    track (measured 19 Sep). A reader scrolling in ordinary wheel steps stepped
    straight over it and never saw the name. The stage ORDER and the stage
    LENGTHS are the film's, untouched; only the split between dwell and sweep
    INSIDE the tesseract's diagonal phase moves, so the caption no longer
    claims the film's pacing within a stage. */
function dwellPath(t, keys, dwellW, hold) {
  const nK = keys.length, nSeg = nK - 1;
  const w = i => (hold && hold[keys[i]] != null ? hold[keys[i]] : dwellW);
  let total = nSeg;
  for (let i = 0; i < nK; i++) total += w(i);
  let acc = 0;
  for (let i = 0; i < nK; i++) {
    const dwellW = w(i);
    if (t < (acc + dwellW) / total) return keys[i];
    acc += dwellW;
    if (i < nSeg) {
      const t0 = acc / total, t1 = (acc + 1) / total;
      if (t < t1) return mix(keys[i], keys[i + 1], smoother(span(t, t0, t1)));
      acc += 1;
    }
  }
  return keys[nK - 1];
}
/** the tesseract's three phases, verbatim (film section 11): perpendicular
    (nothing changes — the honest warning), tilt (the same central slice turns
    from a cube into a regular octahedron), sweep (0 -> 4 along the diagonal). */
const TESS_PHASE = { perp: 0.24, tilt: 0.22 };
function tessState(t) {
  const p1 = TESS_PHASE.perp, p2 = p1 + TESS_PHASE.tilt;
  if (t < p1) {
    const s = mix(0.16, 0.84, sweep(t / p1, 0.14));
    return { n: AXIS4.slice(), c: s, phase: 'axis' };
  }
  if (t < p2) {
    const g = smoother(span(t, p1, p2));
    const n = AXIS4.map((v, i) => mix(v, DIAG4[i] / 2, g));
    const nn = unitv(n);
    return { n: nn, c: dot(nn, [0.5, 0.5, 0.5, 0.5]), phase: 'turn' };
  }
  const c = dwellPath(span(t, p2, 1), OBJECTS.tess.keys.diag, OBJECTS.tess.dwell,
                      OBJECTS.tess.hold);
  return { n: DIAG4.slice(), c, phase: 'diag' };
}

/* ======================================================================
 * 6. colour and small three.js helpers
 * ==================================================================== */
/** the film's lerpHex: mix in 8-bit, exactly as drawSolid does it */
function lerpHexRGB(h1, h2, t) {
  const a = parseInt(h1.slice(1), 16), b = parseInt(h2.slice(1), 16);
  const f = (sh) => Math.round(mix(a >> sh & 255, b >> sh & 255, t)) / 255;
  return [f(16), f(8), f(0)];
}
/** drawSolid's shade: 0.20 + 0.80*|n.L| on the triangle's own normal */
function faceShade(a, b, c) {
  const n = cross3(sub(b, a), sub(c, a));
  const L = len(n);
  const s = L > 1e-12 ? Math.abs(dot(scl(n, 1 / L), LIGHT)) : 0.5;
  return 0.20 + 0.80 * s;
}
function lineMat(hex, opacity, dash) {
  return dash
    ? new THREE.LineDashedMaterial({ color: new THREE.Color(hex), transparent: true, opacity,
                                     dashSize: dash[0], gapSize: dash[1] })
    : new THREE.LineBasicMaterial({ color: new THREE.Color(hex), transparent: true, opacity });
}
function addLine(group, pts, hex, opacity, closed, dash) {
  const arr = [];
  for (let i = 0; i < pts.length; i++) { arr.push(pts[i][0], pts[i][1], pts[i][2]); }
  if (closed && pts.length) arr.push(pts[0][0], pts[0][1], pts[0][2]);
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  const l = new THREE.Line(g, lineMat(hex, opacity, dash));
  if (dash) l.computeLineDistances();
  l.frustumCulled = false;
  group.add(l);
  return l;
}
function addSegments(group, segs, hex, opacity, dash) {
  const arr = [];
  for (const [a, b] of segs) arr.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  const l = new THREE.LineSegments(g, lineMat(hex, opacity, dash));
  if (dash) l.computeLineDistances();
  l.frustumCulled = false;
  group.add(l);
  return l;
}
function addDots(group, pts, hex, size, opacity) {
  if (!pts.length) return null;
  const arr = [];
  for (const p of pts) arr.push(p[0], p[1], p[2]);
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  const m = new THREE.PointsMaterial({ color: new THREE.Color(hex), size, sizeAttenuation: false,
                                       transparent: true, opacity: opacity == null ? 1 : opacity });
  const pt = new THREE.Points(g, m);
  pt.frustumCulled = false;
  group.add(pt);
  return pt;
}
/** a lit solid: every facet fanned, every triangle shaded like drawSolid */
function addSolid(group, V, facets, opts = {}) {
  const pos = [], col = [];
  const lo = opts.lo || TH.fillLo, hi = opts.hi || TH.fillHi;
  for (const f of facets) {
    if (f.length < 3) continue;
    const sh = faceShade(V[f[0]], V[f[1]], V[f[2]]);
    const [r, g, b] = lerpHexRGB(lo, hi, sh);
    for (let i = 1; i + 1 < f.length; i++) {
      for (const idx of [f[0], f[i], f[i + 1]]) {
        pos.push(V[idx][0], V[idx][1], V[idx][2]);
        col.push(r, g, b);
      }
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide,
    transparent: opts.opacity != null && opts.opacity < 1, opacity: opts.opacity == null ? 1 : opts.opacity }));
  mesh.frustumCulled = false;
  group.add(mesh);
  if (opts.edge !== false) {
    const segs = [];
    for (const f of facets) for (let i = 0; i < f.length; i++) segs.push([V[f[i]], V[f[(i + 1) % f.length]]]);
    /* INK EDGES (21 Sep). With one fill colour the edge is what shows the form,
       so it is ink, not the knife's blue — the blue is reserved for the cut. */
    addSegments(group, segs, opts.edgeHex || TH.ink, opts.edgeAlpha == null ? 0.75 : opts.edgeAlpha);
  }
  return mesh;
}
/** A shaded ball, fillLo -> fillHi under the same light. Shaded per VERTEX off
    the exact sphere normal (position/r), not per triangle: the film's sphere is
    a smooth radial gradient and a flat-shaded tessellation bands visibly. The
    ramp, its two ends and the 0.20 + 0.80 constant are still drawSolid's. */
function addBall(group, r, seg = 48) {
  const geo = new THREE.SphereGeometry(r, seg, Math.max(12, seg >> 1)).toNonIndexed();
  const p = geo.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const n = [p.getX(i) / r, p.getY(i) / r, p.getZ(i) / r];
    const [cr, cg, cb] = lerpHexRGB(TH.fillLo, TH.fillHi, 0.20 + 0.80 * Math.abs(dot(n, LIGHT)));
    col[i * 3] = cr; col[i * 3 + 1] = cg; col[i * 3 + 2] = cb;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true }));
  m.frustumCulled = false;
  group.add(m);
  return m;
}
/** a ball in one flat colour — the 3D twin of one of the film's filled shell
    discs, which are painted flat too */
function addFlatBall(group, r, hex, opacity) {
  const geo = new THREE.SphereGeometry(r, 48, 24);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    color: new THREE.Color(hex), transparent: opacity != null && opacity < 1,
    opacity: opacity == null ? 1 : opacity }));
  m.frustumCulled = false;
  group.add(m);
  return m;
}
function circlePts(r, axis, offset, n = 96) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const th = k / n * Math.PI * 2, c = Math.cos(th) * r, s = Math.sin(th) * r;
    out.push(axis === 'xz' ? [c, offset, s] : axis === 'xy' ? [c, s, offset] : [offset, c, s]);
  }
  return out;
}
/** the latitude rings that make a ball read as a solid and not a disc */
function addLatRings(group, r, hex, opacity, n = 7) {
  for (let i = 1; i <= n; i++) {
    const h = (-1 + 2 * i / (n + 1)) * r, rr = Math.sqrt(Math.max(0, r * r - h * h));
    addLine(group, circlePts(rr, 'xz', h, 64), hex, opacity, true);
  }
}
/** the reference the film draws as a dashed circle: the widest this object's
    section ever gets. In 3D it is a cage of three dashed great circles, so it
    means the same thing from every angle the reader can turn it to. */
function addRefCage(group, r, flat) {
  if (flat) { addLine(group, circlePts(r, 'xy', 0, 128), TH.ghost, 0.85, true, [0.035, 0.05]); return; }
  for (const ax of ['xz', 'xy', 'yz']) addLine(group, circlePts(r, ax, 0, 128), TH.ghost, 0.45, true, [0.035, 0.05]);
}
function clearGroup(g) {
  for (let i = g.children.length - 1; i >= 0; i--) {
    const c = g.children[i];
    g.remove(c);
    if (c.geometry) c.geometry.dispose();
    if (c.material) c.material.dispose();
  }
}

/* ======================================================================
 * 7. the mode
 * ==================================================================== */
const FIT = 0.82;          /* world radius the object's circumsphere maps to */
/* A LONG LENS, ON PURPOSE. Everything 3D on the film's page is ORTHOGRAPHIC,
   and it says why: a sphere's silhouette is then exactly a circle and a
   section's true size is measurable against the dashed reference circle beside
   it, which is the one measurement this beat asks the reader to make. The
   engine's camera is perspective and the wheel-zoom and OrbitControls are built
   on that, so rather than swap the camera type this mode uses a 16-degree lens
   at 8.2 units — near enough to orthographic that the far side of a section is
   within 10 % of the near side, instead of the 60 % a 38-degree lens at 3.3
   would give. Framing is unchanged: 8.2 * tan(8 deg) = 1.15, the same half-height. */
const CAM_FOV = 16;
const CAM_DIST = 8.2;      /* covers FIT * 1.34, the knife's overhang */

/* THE FIGURE OPENS ON THE 3-SPHERE (21 Sep, user's call). `data-object` still
   wins when the page names one; with nothing named the bench opens on the 4D
   ball — the shape the section actually has something to teach about — and the
   scroll drives its knife from its own beat's first station (driveScene's
   ball4 case is w = -1 at p = 0, and the core replays the page's live p the
   moment init() returns, so the opening knife is the film's station for
   wherever the reader is standing). Tab ORDER and the keyboard model are
   untouched: the 3-sphere is still the third tab. */
const DEFAULT_OBJECT = 'ball4';

const def = {
  init(slot, opts) {
    const S = slot._shapes = {
      objKey: ORDER.indexOf(slot.opt('object', DEFAULT_OBJECT)) >= 0
        ? slot.opt('object', DEFAULT_OBJECT) : DEFAULT_OBJECT,
      nKey: null, nRaw: null, c: 0,
      scrollP: 0,
      sceneR: new THREE.Scene(),
      camR: new THREE.PerspectiveCamera(CAM_FOV, 1, 0.05, 400)
    };
    S.camR.position.set(0, 0, CAM_DIST);
    S.camR.lookAt(0, 0, 0);

    /* two groups per panel: the object (rebuilt on a switch) and the cut
       (rebuilt whenever the station or the normal moves) */
    S.objL = new THREE.Group(); S.cutL = new THREE.Group();
    S.objR = new THREE.Group(); S.cutR = new THREE.Group();
    slot.scene.add(S.objL, S.cutL);
    S.sceneR.add(S.objR, S.cutR);

    layout(slot);
    S.mq = matchMedia('(max-width: 560px)');
    S.onMQ = () => layout(slot);
    if (S.mq.addEventListener) S.mq.addEventListener('change', S.onMQ);

    /* The opening angle. The film picks a `base` azimuth per scene for the same
       reason: a camera that lands on a degenerate view shows a cube as a
       rectangle with lines in it. This one sits ~10 degrees off the body
       diagonal of the section frame, which is a 3-fold axis of the central
       octahedron — so the flagship station opens on a near-hexagonal silhouette
       with three faces lit, and every other object gets an ordinary
       three-quarter view. The reader's first drag takes it from here. */
    slot.camera.fov = CAM_FOV;
    slot.camera.updateProjectionMatrix();
    const controls = slot.orbit();
    controls.target.set(0, 0, 0);
    slot.camera.position.set(CAM_DIST * Math.cos(0.45) * Math.sin(0.73),
                             CAM_DIST * Math.sin(0.45),
                             CAM_DIST * Math.cos(0.45) * Math.cos(0.73));
    controls.minDistance = 3.5;
    controls.maxDistance = 22;
    controls.update();

    /* ---- the bar. This mode has no clock, so the transport row goes. ---- */
    if (slot.ui.rowTransport) slot.ui.rowTransport.style.display = 'none';

    /* THE TAKE-OVER LATCH IS THE CORE'S (slot.latched / slot.setLatched, and the
       badge hsnd.js builds for every data-scroll="1" slot), wording included:
       this figure used to carry a third phrasing of the same two states. */

    /* THE PRIMARY CONTROL IS THE TAB ROW ABOVE THE PICTURE, not a 11 px
       segment lost in the bar (buildTabs). Choosing a shape does NOT take the
       parameter over: the scroll keeps driving the knife, on the new shape. */
    buildTabs(slot);

    S.syncNorm = slot.ui.segment('KNIFE', [{ key: 'axis', label: 'AXIS' }, { key: 'diag', label: 'BODY DIAGONAL' }],
      () => S.nKey, k => { takeOver(slot); setNormal(slot, k); });
    S.normGrp = S.syncNorm.el;                   /* so it can be hidden for the two balls */

    /* ui.slider latches the slot itself on pointerdown / keydown / input */
    S.slider = slot.ui.slider('CUT', {
      min: 0, max: 1, step: 0.005, value: 0, ariaLabel: 'Cut station'
    }, v => setStation(slot, snapStation(S, v), true));
    S.sliderGrp = S.slider.group;

    /* the readout — station value, counts, and the name the section earned — is
       the CORE's now. It used to be hand-built here because the core kept its
       readout inside the transport row, and this slot is data-ui="min" and has
       no transport row; the readout has its own row since P6. */
    S.readEl = slot.ui.read;

    setObject(slot, S.objKey, slot.opt('normal', null), slot.optNum('cut', null));
  },

  /* p in [0,1] from the scroll binding. ONE THING MOVES: the knife of the
     shape the reader has selected on the tabs, through the film's own beat for
     that shape (dwellPath's named stations; tessState's three phases). The
     object never changes under the reader's hands. */
  param(slot, p) {
    const S = slot._shapes;
    S.scrollP = clamp(p, 0, 1);
    if (slot.latched) { slot.state.paramValue = S.c; return; }
    driveScene(slot, S.scrollP);
    slot.state.paramValue = S.c;
  },

  dispose(slot) {
    const S = slot._shapes;
    if (!S) return;
    if (S.mq && S.mq.removeEventListener) S.mq.removeEventListener('change', S.onMQ);
    if (S.onTabClick) document.removeEventListener('click', S.onTabClick, true);
    [S.objL, S.cutL, S.objR, S.cutR].forEach(clearGroup);
    if (S.tabRow && S.tabRow.parentNode) S.tabRow.parentNode.removeChild(S.tabRow);
    slot._shapes = null;
  }
};

/* ---- the film's own station schedule for one scene ------------------- */
function driveScene(slot, t) {
  const S = slot._shapes, O = OBJECTS[S.objKey];
  if (O.key === 'sphere') { setNormal(slot, 'axis', true); setStation(slot, mix(-1, 1, sweep(t, 0.10))); return; }
  if (O.key === 'ball4') { setNormal(slot, 'axis', true); setStation(slot, mix(-1, 1, t)); return; }
  if (O.key === 'cube') {
    setNormal(slot, S.nKey === 'axis' ? 'axis' : 'diag', true);
    const keys = O.keys[S.nKey] || O.keys.diag;
    setStation(slot, dwellPath(t, keys, O.dwell, O.hold));
    return;
  }
  /* the tesseract keeps the film's three phases, tilt included */
  const st = tessState(t);
  S.nKey = st.phase;
  S.nRaw = st.n;
  if (S.syncNorm) S.syncNorm();
  rangeFor(slot);
  setStation(slot, st.c);
}

/* ---- switching ------------------------------------------------------- */
function setObject(slot, key, normal, cut) {
  const S = slot._shapes;
  if (!OBJECTS[key]) return;
  S.objKey = key;
  const O = OBJECTS[key];
  buildObject(slot);
  const nk = normal || (O.normals.indexOf('diag') >= 0 ? 'diag' : 'axis');
  S.nKey = nk;
  S.nRaw = O.kind === 'cube' ? O.nvec[nk].slice() : null;
  if (S.normGrp) S.normGrp.style.display = O.kind === 'cube' ? '' : 'none';
  rangeFor(slot);
  const home = typeof O.home === 'object' ? O.home[nk] : O.home;
  setStation(slot, cut == null ? home : cut);
  syncTabs(slot);
  if (S.syncNorm) S.syncNorm();
  caption(slot);
}

/* ---- the big tabs: the figure's primary control ----------------------
   Four buttons, each at least 48 px high with a 13 px label, laid across the
   top of the figure (2 x 2 under 560 px). Standard tablist keyboard model:
   one tab stop, ←/→ or ↑/↓ moves between the tabs, Home/End jump to the ends.
   Inline styles only — hsnd.css is the engine's file, not this mode's.

   21 Sep: the tabs were a hairline-underline segmented control, grey on paper,
   and read as a caption rather than as THE control of the figure. They are now
   BOXES: a 2 px ink border on every tab, ink text on every tab (no grey), and
   the selected one FILLED with the site's Columbia blue (--hs-hl, #B9D9EB).
   Weight is 600 on all four — JetBrains Mono ships 400/500 on this page, so 600
   resolves to the 500 face with the browser's synthetic bold on top, which is
   the heaviest ink available without loading another font file. Contrast:
   ink #191A1B on paper #F8F7F2 is 15.4:1, on #B9D9EB 11.6:1 — both far past
   AA at 13 px. The 48 px min-height and the tablist keyboard model are kept. */
const TAB_BASE = 'min-height:48px;padding:11px 6px;font-family:var(--hs-mono);font-size:13px;'
  + 'letter-spacing:0.1em;line-height:1.25;font-weight:600;color:var(--hs-ink);'
  + 'background:transparent;border:2px solid var(--hs-ink);border-radius:0;'
  + 'cursor:pointer;text-align:center;transition:background-color .12s;';
function buildTabs(slot) {
  const S = slot._shapes;
  const row = document.createElement('div');
  row.className = 'hsnd-shape-tabs';
  row.setAttribute('role', 'tablist');
  row.setAttribute('aria-label', 'Which object is cut');
  row.style.cssText = 'display:grid;grid-template-columns:repeat(4,1fr);gap:6px;'
    + 'margin:0 0 10px;padding:0;';
  S.tabs = ORDER.map((k, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.object = k;
    b.setAttribute('role', 'tab');
    b.textContent = OBJECTS[k].label;
    b.style.cssText = TAB_BASE;
    /* NO per-button click listener: the row is delegated from `document` in the
       CAPTURE phase instead — see onTabClick below for why. */
    /* an unselected tab washes towards the blue on hover so the row reads as
       four buttons, not four boxes. The selected one never moves. */
    b.addEventListener('pointerenter', () => {
      if (b.dataset.on !== '1') b.style.background = 'rgba(185,217,235,0.45)';
    });
    b.addEventListener('pointerleave', () => {
      if (b.dataset.on !== '1') b.style.background = 'transparent';
    });
    b.addEventListener('keydown', e => {
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      let j = -1;
      if (d) j = (i + d + ORDER.length) % ORDER.length;
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = ORDER.length - 1;
      else return;
      e.preventDefault();
      setObject(slot, ORDER[j]);
      S.tabs[j].focus();
    });
    row.appendChild(b);
    return b;
  });
  /* ===================================================================
     WHY THE CLICK IS CAUGHT ON `document`, IN THE CAPTURE PHASE (21 Sep)

     The tabs used to carry an ordinary `click` listener each, and the reader
     reported them dead: "the tabs arent working but their showing".
     REPRODUCED in the real generated page at 1728x992 (the reader's own
     viewport) with a real mouse: `document.elementFromPoint(cx, cy)` returned
     the tab itself, the tab lit on hover — and four real clicks left the drawn
     object on `cube`. Nothing in this engine was eating them.
     `web/site/notes.js` was: the note sidecar that every page on this site
     loads (<script src="notes.js"> at the foot of the document) installs

         document.addEventListener('click', function (e) {
           if (!on || ...) return;
           e.preventDefault(); e.stopPropagation();   // <- here
           ...open the note box on e.target...
         }, true);

     and while its "✎ Note" mode is ON that capture-phase handler swallows
     EVERY click on the page before the event can descend to any element. The
     reader had note mode on — the notes they filed that minute prove it — so
     every control on every figure was dead, the tabs included. That file is
     not this mode's and not the engine's, so this is the minimum override that
     makes the figure immune to it: a capture-phase listener on `document`.
     `stopPropagation()` stops an event reaching other NODES; it does not stop
     the other listeners already registered on the node it was called at, so a
     second `document` listener still runs. Consequences, all wanted:
       * the tab switches the shape whatever the page installs later;
       * note mode still opens its box on the tab, so the reader can go on
         annotating the tabs (they have);
       * keyboard Enter/Space still work — they fire a `click` on the button;
       * one listener for four tabs, removed again in dispose().
     =================================================================== */
  S.onTabClick = e => {
    const t = e.target;
    const b = t && t.closest ? t.closest('.hsnd-shape-tabs button') : null;
    if (!b || !row.contains(b)) return;
    const k = b.dataset.object;
    if (OBJECTS[k] && slot._shapes && slot._shapes.objKey !== k) setObject(slot, k);
  };
  document.addEventListener('click', S.onTabClick, true);
  slot.el.insertBefore(row, slot.view);
  S.tabRow = row;
  row.style.gridTemplateColumns =
    'repeat(' + (matchMedia('(max-width: 560px)').matches ? 2 : 4) + ', 1fr)';
  syncTabs(slot);
  return row;
}
function syncTabs(slot) {
  const S = slot._shapes;
  if (!S || !S.tabs) return;
  S.tabs.forEach((b, i) => {
    const on = ORDER[i] === S.objKey;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    /* every tab keeps ink text and an ink box; the SELECTED one is filled with
       the site's Columbia blue. Nothing is signalled by colour alone — the
       aria-selected state carries it for a screen reader, and the fill plus the
       thicker box carry it for everyone else. */
    b.dataset.on = on ? '1' : '0';
    b.style.background = on ? 'var(--hs-hl)' : 'transparent';
    b.style.boxShadow = on ? 'inset 0 0 0 1px var(--hs-ink)' : 'none';
  });
}

function setNormal(slot, nk, quiet) {
  const S = slot._shapes, O = OBJECTS[S.objKey];
  if (O.kind !== 'cube' || !O.nvec[nk]) return;
  if (S.nKey === nk && S.nRaw && len(sub(S.nRaw, O.nvec[nk])) < 1e-12) return;
  S.nKey = nk;
  S.nRaw = O.nvec[nk].slice();
  rangeFor(slot);
  const home = typeof O.home === 'object' ? O.home[nk] : O.home;
  setStation(slot, quiet ? clamp(S.c, S.range[0], S.range[1]) : home);
  if (S.syncNorm) S.syncNorm();
  caption(slot);
}

/** the station's range: for a ball, the axis itself; for a cube, 0 to the
    largest value n.x takes on it, which is the sum of the normal's positive
    components — 1 for an axis, 3 for the cube's diagonal, 4 for the 4D cube's. */
function rangeFor(slot) {
  const S = slot._shapes, O = OBJECTS[S.objKey];
  if (O.kind === 'ball') S.range = [-1, 1];
  else { let hi = 0; for (const v of S.nRaw) hi += Math.max(0, v); S.range = [0, hi]; }
  if (S.slider) {
    S.slider.min = String(S.range[0]);
    S.slider.max = String(S.range[1]);
    S.slider.step = String(O.step);
    S.slider.setAttribute('aria-label', 'Cut station, ' + S.range[0] + ' to ' + S.range[1]);
    /* THE MORPH (axis -> body diagonal, ladder p 0.86..0.92). The knife turns,
       so the range the station lives in mutates every frame; the slider is
       disabled because there is nothing stable to drag. It used to keep the
       value it had when the morph began — and setStation() skipped a disabled
       slider — so a slider reading 0.84 sat under a max of 1.998 while the
       readout said C 0.999. The value now tracks the station whether the slider
       is disabled or not; only the INTERACTION is taken away. */
    const turning = (S.nKey === 'turn');
    S.slider.disabled = turning;
    S.slider.value = String(clamp(S.c, S.range[0], S.range[1]));
    if (S.sliderGrp) {
      const lab = S.sliderGrp.querySelector('.t');
      if (lab) lab.textContent = turning ? 'CUT \u00B7 TURNING' : 'CUT';
      S.sliderGrp.classList.toggle('hsnd-turning', turning);
    }
    /* and the KNIFE segment says what it is: neither AXIS nor BODY DIAGONAL is
       true mid-morph, so neither button is pressed AND neither is offerable. */
    if (S.normGrp) {
      const lab = S.normGrp.querySelector('.t');
      if (lab) lab.textContent = turning ? 'KNIFE \u00B7 TURNING' : 'KNIFE';
      S.normGrp.classList.toggle('hsnd-turning', turning);
      for (const b of S.normGrp.querySelectorAll('button')) b.disabled = turning;
    }
  }
}
/** land exactly on a named station when the slider comes within half a step of
    one: named stations are measure-zero events, so they are stopped at on
    purpose (the film's dwellPath makes the same point about its slider). */
function snapStation(S, v) {
  const O = OBJECTS[S.objKey];
  const keys = (O.keys && O.keys[S.nKey]) || [];
  const tol = O.step * 0.6;
  for (const k of keys) if (Math.abs(v - k) <= tol) return k;
  return v;
}

function setStation(slot, c, fromSlider, exact) {
  const S = slot._shapes;
  const v = exact != null ? exact : clamp(c, S.range[0], S.range[1]);
  S.c = v;
  slot.state.paramValue = v;    /* the core's readout of the live parameter, so a
                                   keyboard nudge on the slider is visible there too */
  if (S.slider && !fromSlider) S.slider.sync(v);   /* disabled or not: value and max must agree */
  buildCut(slot);
  readout(slot);
  slot.invalidate();
}

function takeOver(slot) { slot.setLatched(true); }

/* ---- panels ---------------------------------------------------------- */
function layout(slot) {
  const S = slot._shapes;
  const narrow = matchMedia('(max-width: 560px)').matches;
  /* the tabs stay big on a phone by going 2 x 2 rather than shrinking */
  if (S.tabRow) S.tabRow.style.gridTemplateColumns = 'repeat(' + (narrow ? 2 : 4) + ', 1fr)';
  const panels = slot.setPanels(2, Object.assign(
    narrow ? { cols: 1, rows: 2, gap: 10 } : { cols: 2, gap: 14 },
    { scenes: [slot.scene, S.sceneR],
      cameras: [slot.camera,
                OBJECTS[S.objKey] && OBJECTS[S.objKey].dim === 3 ? S.camR : slot.camera] }));
  S.panels = panels;
  panelLabels(slot);
  slot.invalidate();
}
function panelLabels(slot) {
  const S = slot._shapes, O = OBJECTS[S.objKey];
  if (!S.panels) return;
  /* only the right panel is labelled: the object's name already opens the
     overlay line at the top-left of the left panel, and two mono captions in
     the same corner printed over each other */
  const names = ['', O.sec];
  S.panels.forEach((p, i) => p.setLabel(names[i]));
  /* a 3D object's section is a polygon and keeps the film's face-on framing;
     a 4D object's section is a solid, and the reader turns it */
  if (S.panels[1]) S.panels[1].camera = O.dim === 3 ? S.camR : slot.camera;
}

/* ---- the object (left panel), rebuilt only on a switch ---------------- */
function buildObject(slot) {
  const S = slot._shapes, O = OBJECTS[S.objKey];
  clearGroup(S.objL); clearGroup(S.objR);
  const kL = FIT / O.objR, kR = FIT / O.ref;
  S.kL = kL; S.kR = kR;

  if (O.key === 'sphere') {
    addBall(S.objL, kL);
    addLatRings(S.objL, kL, TH.ink3, 0.24, 7);
  } else if (O.key === 'cube') {
    const ctr = [0.5, 0.5, 0.5];
    const V = CUBE3.V.map(v => scl(sub(v, ctr), kL));
    addSegments(S.objL, CUBE3.E.map(e => [V[e[0]], V[e[1]]]), TH.ghost, 0.95);
    addDots(S.objL, [scl(sub([0, 0, 0], ctr), kL), scl(sub([1, 1, 1], ctr), kL)], TH.ink3, 5, 0.8);
  } else if (O.key === 'ball4') {
    /* THE FILM'S RAINBOW ONION, and it is not decoration. Throw W away from the
       solid 4-ball and what lands in 3-space is the solid 3-ball: a point at
       3-distance u from the centre came from |w| = sqrt(1 - u^2). So the shell
       at radius u IS the object's cross section at that W, and colouring depth
       is colouring W — the film's own blue->red ramp. The film paints every
       shell at once because it is a flat picture; a solid 3D one cannot, so the
       whole object is drawn as glass and the shell the knife is standing on
       sits inside it, in its own W colour. What travels is the shell.  */
    const glass = addBall(S.objL, kL);
    glass.material.transparent = true;
    glass.material.opacity = 0.20;
    glass.material.depthWrite = false;
    glass.material.side = THREE.FrontSide;
    addLatRings(S.objL, kL, TH.ghost, 0.45, 5);
  } else {
    const V = CUBE4.V.map(v => scl(proj4to3(v), kL));
    addSegments(S.objL, CUBE4.E.map(e => [V[e[0]], V[e[1]]]), TH.ghost, 0.9);
  }

  /* the right panel's permanent reference: the widest section this object has */
  addRefCage(S.objR, FIT, O.dim === 3);
  panelLabels(slot);
}
/** DEPTH ALONG W, IN ONE COLOUR. The film paints its onion blue -> red so a
    flat picture can show every shell at once; this figure shows ONE shell at a
    time, so the hue ramp bought nothing and cost the "one colour for the body"
    rule. |w| now walks the SAME Columbia-blue pair the rest of the figure uses,
    lit at the equator (w = 0, the widest section) and deepest at the poles,
    with the film's own mild gamma kept. */
function ballDepthBlue(wAbs) {
  const t = Math.pow(clamp(wAbs, 0, 1), 1.5);
  const rgb = lerpHexRGB(TH.fillHi, TH.fillLo, t);
  return '#' + rgb.map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
}

/* ---- the cut (both panels), rebuilt whenever the knife moves ---------- */
function buildCut(slot) {
  const S = slot._shapes, O = OBJECTS[S.objKey];
  clearGroup(S.cutL); clearGroup(S.cutR);
  const kL = S.kL, kR = S.kR;

  if (O.kind === 'ball') {
    const h = S.c, r = Math.sqrt(Math.max(0, 1 - h * h));
    S.info = { v: 0, f: 0, r, name: O.dim === 3 ? 'CIRCLE' : 'BALL', planeErr: 0 };
    if (O.dim === 3) {
      /* the cutting plane, drawn as a square that overhangs the sphere */
      const q = 1.34 * kL, y = h * kL;
      const sq = [[-q, y, -q], [q, y, -q], [q, y, q], [-q, y, q]];
      addSolid(S.cutL, sq, [[0, 1, 2, 3]], { lo: TH.signal, hi: TH.signal, opacity: 0.07, edge: false });
      addLine(S.cutL, sq, TH.signal, 0.36, true, [0.05, 0.05]);
      addLine(S.cutL, circlePts(r * kL, 'xz', y, 96), TH.signal, 1, true);
      addLine(S.cutL, [[0, -1.16 * kL, 0], [0, 1.16 * kL, 0]], TH.ink3, 0.55, false, [0.03, 0.04]);
      addDots(S.cutL, [[0, y, 0]], TH.signal, 6, 1);
      /* the section, at true size, face-on in its own plane (the film's right panel) */
      const disc = circlePts(r * kR, 'xy', 0, 96);
      addSolid(S.cutR, disc, [disc.map((_, i) => i)], { lo: TH.fillHi, hi: TH.fillHi, opacity: 0.9, edge: false });
      addLine(S.cutR, disc, TH.ink, 0.85, true);
      addLine(S.cutR, [[0, 0, 0], [r * kR, 0, 0]], TH.signal, 0.75, false, [0.04, 0.04]);
      addDots(S.cutR, [[0, 0, 0]], TH.signal, 5, 1);
    } else {
      /* the 4-ball: the shell the cut is standing on, in place on the left and
         as the solid 3-ball it hands you on the right */
      if (r > 1e-6) addFlatBall(S.cutL, r * kL, ballDepthBlue(Math.abs(h)));
      for (const ax of ['xz', 'xy', 'yz']) addLine(S.cutL, circlePts(r * kL, ax, 0, 96), TH.signal, 0.55, true);
      if (r > 1e-6) {
        addBall(S.cutR, r * kR, 40);
        addLatRings(S.cutR, r * kR, TH.ink3, 0.22, 5);
      } else {
        addDots(S.cutR, [[0, 0, 0]], TH.signal, 6, 1);
      }
    }
    overlayCut(slot);
    return;
  }

  /* ---- a cube or a tesseract: the film's own sectionCube ---- */
  const sec = sectionCube(O.dim, S.nRaw, S.c);
  const nHat = unitv(S.nRaw), cHat = S.c / len(S.nRaw);
  let planeErr = 0;
  for (const p of sec.amb) planeErr = Math.max(planeErr, Math.abs(dot(nHat, p) - cHat));

  if (O.dim === 3) {
    const ctr = [0.5, 0.5, 0.5];
    if (sec.ring && sec.ring.length >= 3) {
      const amb = sec.ring.map(i => scl(sub(sec.amb[i], ctr), kL));
      addSolid(S.cutL, amb, [amb.map((_, i) => i)], { lo: TH.signal, hi: TH.signal, opacity: 0.14, edge: false });
      addLine(S.cutL, amb, TH.signal, 1, true);
      addDots(S.cutL, amb, TH.signal, 5, 0.9);
      /* the section in the cutting plane's own frame, about its own centre */
      const c2 = mean(sec.ring.map(i => sec.loc[i]));
      const flat = sec.ring.map(i => [(sec.loc[i][0] - c2[0]) * kR, (sec.loc[i][1] - c2[1]) * kR, 0]);
      addSolid(S.cutR, flat, [flat.map((_, i) => i)], { lo: TH.fillHi, hi: TH.fillHi, opacity: 0.9, edge: false });
      addLine(S.cutR, flat, TH.ink, 0.85, true);
      addDots(S.cutR, flat, TH.ink, 5, 0.9);
    } else if (sec.amb.length === 1) {
      addDots(S.cutL, [scl(sub(sec.amb[0], ctr), kL)], TH.signal, 6, 1);
      addDots(S.cutR, [[0, 0, 0]], TH.signal, 6, 1);
    }
    const m = measurePoly(sec.loc, sec.ring);
    S.info = { v: sec.loc.length, f: 0, edges: m.edges, name: polyNameMeasured(m),
               rSpread: m.rSpread, eSpread: m.eSpread, planeErr, sec, m };
  } else {
    /* the wireframe portrait: WHERE the cut is (left) and WHAT it is (right) */
    const pj = sec.amb.map(p => scl(proj4to3(p), kL));
    for (const ring of sec.facets) {
      const segs = [];
      for (let i = 0; i < ring.length; i++) segs.push([pj[ring[i]], pj[ring[(i + 1) % ring.length]]]);
      addSegments(S.cutL, segs, TH.signal, 0.55);
    }
    addDots(S.cutL, pj, TH.signal, 5, 0.95);
    const m = measureSolid(sec.loc, sec.facets);
    if (sec.loc.length >= 4) {
      const c3 = mean(sec.loc);
      const V = sec.loc.map(p => scl(sub(p, c3), kR));
      /* the film strokes facets at alpha 0.75, width 1.8; a WebGL line is
         capped at 1 px, so the alpha carries what the width cannot */
      addSolid(S.cutR, V, sec.facets, { edgeAlpha: 0.9 });
    } else if (sec.loc.length) {
      addDots(S.cutR, [[0, 0, 0]], TH.signal, 6, 1);
    }
    S.info = { v: sec.loc.length, f: sec.facets.length, edges: m.edges, name: solidName(m),
               rSpread: m.rSpread, eSpread: m.eSpread, planeErr, sec, m };
  }
  overlayCut(slot);
}

/** The film draws the knife and the cut OVER the object — it is a 2D painter
    and the ring it draws round the sphere is the whole ring, not the half of it
    that faces the reader. Depth-testing the left panel's cut would hide exactly
    what the beat is about, so the cut is drawn last and untested there. The
    right panel keeps real depth: its section IS a solid. */
function overlayCut(slot) {
  for (const o of slot._shapes.cutL.children) {
    if (!o.material) continue;
    o.material.depthTest = false;
    o.material.depthWrite = false;
    o.renderOrder = 10;
  }
}

/* ---- words ----------------------------------------------------------- */
function fmt(v) { return (v < 0 ? '−' : '') + Math.abs(v).toFixed(3); }
function readout(slot) {
  const S = slot._shapes, O = OBJECTS[S.objKey], I = S.info || {};
  const st = O.station.toUpperCase() + ' ' + fmt(S.c);
  let body;
  if (O.kind === 'ball') {
    body = st + ' · R ' + I.r.toFixed(3) + ' · ' + O.rule;
  } else if (O.dim === 3) {
    body = st + ' · ' + (I.edges || 0) + ' SIDES' + (I.name ? ' · ' + I.name : '');
  } else {
    body = st + ' · ' + I.v + ' VERTICES · ' + I.f + ' FACES · ' + (I.edges || 0) + ' EDGES'
         + (I.name ? ' · ' + I.name : '');
  }
  slot.ui.setReadout(body);
  /* the overlay line no longer repeats the object's name (the selected tab is
     six inches away and says it) nor the station (the readout does): it says
     the ONE thing neither shows, which knife is cutting. */
  const knife = O.kind === 'ball' ? O.station.toUpperCase() + ' AXIS'
    : S.nKey === 'turn' ? 'KNIFE TURNING'
    : 'KNIFE (' + S.nRaw.join(',') + ')';
  slot.setAxes(knife);
}
function caption(slot) {
  const S = slot._shapes, O = OBJECTS[S.objKey];
  /* the film's own sentence, one index up on the 4D rungs — and the one
     sentence the film prints under the hypercube, kept where it prints it.
     The third sentence this used to add ("Names are measured, not looked
     up." / the radius rule, which the readout already prints) is gone: two
     lines of prose stacked under a figure is the "too much text back to
     back" the brief calls out. */
  const line = O.dim === 4
    ? 'To show a 4D space in 3D, we can also cut it.'
    : 'To show a 3D space in 2D, we can cut it.';
  const tail = O.key === 'tess' ? ' The cross section depends on the cut.' : '';
  slot.setCaption(line + tail);
}

/* ======================================================================
 * 8. the headless surface — what verify_hsnd_shapes_19Sep.py reads
 * ==================================================================== */
const api = {
  sectionCube, measureSolid, measurePoly, solidName, polyName, polyNameMeasured,
  proj4to3, dwellPath, tessState, sweep,
  OBJECTS, ORDER, AXIS3, DIAG3, AXIS4, DIAG4,
  TESS_RMAX, CUBE_SECTION_RMAX, TH, LIGHT,
  sphereSectionRadius: h => Math.sqrt(Math.max(0, 1 - h * h)),
  /** everything a check needs about what a slot is showing right now */
  state(slot) {
    const S = slot._shapes, O = OBJECTS[S.objKey], I = S.info || {};
    return {
      object: S.objKey, normal: S.nKey, nRaw: S.nRaw, c: S.c, range: S.range,
      taken: slot.latched, read: S.readEl ? S.readEl.textContent : '',
      /* the tab row: what it offers, which one is selected, and how big the
         tap targets actually measure on this layout */
      tabs: S.tabs ? S.tabs.map(b => ({
        object: b.dataset.object, label: b.textContent,
        selected: b.getAttribute('aria-selected') === 'true',
        role: b.getAttribute('role'), tabIndex: b.tabIndex,
        h: Math.round(b.getBoundingClientRect().height),
        w: Math.round(b.getBoundingClientRect().width),
        font: parseFloat(getComputedStyle(b).fontSize),
        /* 21 Sep: the ink of the tab row, read off the COMPUTED style of the
           same button the reader clicks — not off the constants above. */
        weight: getComputedStyle(b).fontWeight,
        fg: getComputedStyle(b).color,
        bg: getComputedStyle(b).backgroundColor,
        border: getComputedStyle(b).borderTopColor,
        borderPx: parseFloat(getComputedStyle(b).borderTopWidth)
      })) : null,
      fill: { lo: TH.fillLo, hi: TH.fillHi, ink: TH.ink, signal: TH.signal },
      v: I.v, f: I.f, edges: I.edges, name: I.name, r: I.r,
      rSpread: I.rSpread, eSpread: I.eSpread, planeErr: I.planeErr,
      faceSizes: I.m ? I.m.faceSizes : null,
      loc: I.sec ? I.sec.loc : null, amb: I.sec ? I.sec.amb : null,
      facets: I.sec ? I.sec.facets : null, ring: I.sec ? I.sec.ring : null
    };
  }
};
if (typeof window !== 'undefined') window.hsndShapes = api;

registerMode('shapes', def);
export default def;
export { api };

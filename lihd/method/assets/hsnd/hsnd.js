/* =======================================================================
 * hsnd.js — shared engine core for the live N-D figures.
 *
 * Generalised out of assets/viewer4d/hs4d.js. Everything that makes a figure
 * LOOK like the film is kept verbatim here so every mode inherits it:
 *   - the C(D+1,3) triangles of a D-simplex (ten for a 4-simplex: TRI5),
 *   - face shade |n.L| with L = normalise(0.38, 0.86, 0.34),
 *   - face colour lerp(lo, hi, 0.18 + 0.82*shade),
 *   - per-cell hue frac(i*phi) at S 0.54, L 0.33/0.76,
 *   - cold->warm for height (beats/beat_pca/pages/hero.html) and turbo for the
 *     dropped axis (make_4d_viewer.py), both routed through the same two
 *     lightnesses so every colour mode is lit identically,
 *   - X forward, W up, floor at w = 0.
 *
 * A mode never touches the renderer. It fills slot.scene, aims slot.camera and
 * writes geometry in frame(); hsnd-stage.js draws every slot with ONE context.
 *
 * Public surface: window.hsnd (=== window.HSND). See ./README.md.
 * ==================================================================== */

/* THE ENGINE IS LOADED LAZILY, WITH THE PACKS (spec §3 budget, fix M4).
   three.module.js + OrbitControls are 1.27 MB and the nine mode files another
   254 KB; statically imported here they were all fetched and parsed on FIRST
   LOAD, ten screens before the reader is anywhere near a viewer. They now load
   from the SAME near-viewport gate the packs use (`nearViewport`, 1.5
   viewports), so a first load with no viewer near fetches only this file, the
   bar and the stylesheet. `hsnd-ui.js` stays static: the control bar is built
   at mount to reserve its own height, and it costs 13 KB and no WebGL. */
import { buildBar, LATCH_WORDS } from './hsnd-ui.js';

let THREE = null, OrbitControls = null, Stage = null;
let ENGINE = null;
/** fetch three + OrbitControls + the stage, once, and only when a slot is near. */
function loadEngine() {
  if (ENGINE) return ENGINE;
  ENGINE = Promise.all([
    import('./vendor/three.module.js'),
    import('./vendor/OrbitControls.js'),
    import('./hsnd-stage.js')
  ]).then(([three, oc, st]) => {
    THREE = three; OrbitControls = oc.OrbitControls; Stage = st.Stage;
    return three;
  });
  return ENGINE;
}

/* ---- constants shared by every mode --------------------------------- */
export const AX = ['X', 'Y', 'Z', 'W', 'V', 'U', 'T'];
export const PHI = 0.6180339887498949;
export const LIGHT = (() => { const v = [0.38, 0.86, 0.34]; const n = Math.hypot(...v); return v.map(x => x / n); })();

/* the C(k,3) triangles of k points — 10 for the five points of a 4-simplex.
   Every one lies inside the hull, so with a depth buffer the silhouette and the
   outer surface come out exactly right (the film's TRI5 recipe). */
export function triIndices(k) {
  const t = [];
  for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++) for (let c = b + 1; c < k; c++) t.push(a, b, c);
  return new Uint8Array(t);
}
export const TRI5 = triIndices(5);

/* ---- colour (verbatim from hs4d.js) --------------------------------- */
export function hsl2rgb(h, s, l) {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = t => {
    t = (t % 1 + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
export function rgb2hs(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0];
  const dd = mx - mn;
  const s = l > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn);
  let h;
  if (mx === r) h = (g - b) / dd + (g < b ? 6 : 0);
  else if (mx === g) h = (b - r) / dd + 2;
  else h = (r - g) / dd + 4;
  return [h / 6, s];
}
/* cold->warm, from beats/beat_pca/pages/hero.html (RAMPS.coldwarm) */
export const COLDWARM = [[0x0b, 0x1e, 0x6b], [0x1e, 0x6f, 0xd9], [0x35, 0xc6, 0xe8],
                        [0xf2, 0xe7, 0x50], [0xf9, 0x8b, 0x1e], [0xd7, 0x19, 0x1c]];
/* blue->green->yellow->red, from make_4d_viewer.py (turbo) */
export const TURBO = [[0x3b, 0x4c, 0xc0], [0x22, 0xc5, 0x5e], [0xea, 0xb3, 0x08], [0xef, 0x44, 0x44]];
export function rampAt(stops, t) {
  t = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t)), f = t - i;
  return [0, 1, 2].map(k => (stops[i][k] + (stops[i + 1][k] - stops[i][k]) * f) / 255);
}
export function rampTable(stops) {
  const out = new Float32Array(256 * 6);
  for (let i = 0; i < 256; i++) {
    const [h, s] = rgb2hs(...rampAt(stops, i / 255));
    const lo = hsl2rgb(h, Math.max(s, 0.35), 0.33), hi = hsl2rgb(h, Math.max(s, 0.35), 0.76);
    out.set([lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]], i * 6);
  }
  return out;
}
export function cellPairs(C) {                 /* golden-ratio wheel, one hue per cell */
  const out = new Float32Array(C * 6);
  for (let c = 0; c < C; c++) {
    const h = (c * PHI) % 1;
    const lo = hsl2rgb(h, 0.54, 0.33), hi = hsl2rgb(h, 0.54, 0.76);
    out.set([lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]], c * 6);
  }
  return out;
}

/* ---- packs ----------------------------------------------------------
   The two-file shape hs4d already uses: <name>_meta.json + <name>.bin
   (int16 positions [F][N][D] then uint16 cells [C][D+1]). One fetch per URL,
   shared by every slot that names it. */
const PACKS = new Map();
export function loadPack(url) {
  const key = new URL(url, location.href).href;
  if (PACKS.has(key)) return PACKS.get(key);
  const p = (async () => {
    const meta = await (await fetch(key, { cache: 'force-cache' })).json();
    const bin = new URL(meta.bin.file, key).href;
    const buf = await (await fetch(bin, { cache: 'force-cache' })).arrayBuffer();
    const D = meta.dim, T = meta.frames, N = meta.nodes, C = meta.cells, K = D + 1;
    const pos = new Int16Array(buf, meta.bin.pos.offset, T * N * D);
    const cells = new Uint16Array(buf, meta.bin.cells.offset, C * K);
    if (pos.length !== T * N * D || cells.length !== C * K) throw new Error('pack payload size mismatch: ' + key);
    const q = meta.bin.pos.scale;
    /* global per-axis range of the stored coordinates, so a scalar colour means
       the same thing in every frame instead of flickering with a per-frame range */
    const amin = new Float64Array(D).fill(1e9), amax = new Float64Array(D).fill(-1e9);
    for (let i = 0; i < pos.length; i++) {
      const k = i % D, v = pos[i] * q;
      if (v < amin[k]) amin[k] = v;
      if (v > amax[k]) amax[k] = v;
    }
    const pack = { url: key, meta, D, T, N, C, K, pos, cells, q, com: meta.com, amin, amax, tri: triIndices(K) };

    /* ---- the film's CELLZ, once per pack instead of once per slot ----
       Per frame, per cell, the min and max of ONE coordinate: the two
       comparisons that let a section reject a cell without looking at its five
       vertices. slice (fig 16) and grid (fig 15) cut the SAME body along the
       SAME axis, so before this they each built and held their own 2.05 MB copy
       of an identical table. Built lazily, memoised per axis, shared by every
       slot that names this pack. */
    const RANGES = new Map();
    pack.cellRange = d => {
      d = d | 0;
      if (RANGES.has(d)) return RANGES.get(d);
      const out = new Float32Array(T * C * 2);
      for (let t = 0; t < T; t++) {
        const base = t * N * D, ob = t * C * 2;
        for (let c = 0; c < C; c++) {
          let lo = Infinity, hi = -Infinity;
          for (let v = 0; v < K; v++) {
            const z = pos[base + cells[c * K + v] * D + d] * q;
            if (z < lo) lo = z;
            if (z > hi) hi = z;
          }
          out[ob + c * 2] = lo;
          out[ob + c * 2 + 1] = hi;
        }
      }
      RANGES.set(d, out);
      return out;
    };
    pack.cellRangeAxes = () => [...RANGES.keys()];
    return pack;
  })();
  PACKS.set(key, p);
  return p;
}

/* ---- modes ---------------------------------------------------------- */
const MODES = new Map();
const PENDING = new Map();
export function registerMode(name, def) {
  if (!def || typeof def.init !== 'function') throw new Error('mode ' + name + ' needs an init(slot, opts)');
  MODES.set(name, def);
  const waiters = PENDING.get(name);
  if (waiters) { PENDING.delete(name); waiters.forEach(fn => fn(def)); }
  return def;
}
async function getMode(name) {
  if (MODES.has(name)) return MODES.get(name);
  const wait = new Promise(res => {
    const a = PENDING.get(name) || [];
    a.push(res); PENDING.set(name, a);
  });
  /* a mode registers itself at module scope; a default export is accepted too */
  const mod = await import(new URL('./modes/' + name + '.js', import.meta.url).href);
  if (!MODES.has(name) && mod && mod.default) registerMode(name, mod.default);
  return MODES.has(name) ? MODES.get(name) : wait;
}

/* ---- slots ---------------------------------------------------------- */
const SLOTS = [];
let stage = null;
export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function ensureStage() { if (!stage) stage = new Stage(); return stage; }

function readOpts(el) {
  const o = {};
  for (const k in el.dataset) o[k] = el.dataset[k];
  return o;
}
const num = (v, d) => (v == null || v === '' || isNaN(+v) ? d : +v);

function mountEl(el) {
  if (el.__hsndSlot) return el.__hsndSlot;
  const opts = readOpts(el);
  const view = document.createElement('div');
  view.className = 'hsnd-view';
  view.tabIndex = 0;
  view.setAttribute('role', 'img');
  view.setAttribute('aria-label', opts.label || (opts.mode + ' view'));
  if (opts.aspect) view.style.aspectRatio = opts.aspect.replace(':', '/');
  if (opts.height) { view.style.aspectRatio = 'auto'; view.style.height = num(opts.height, 300) + 'px'; }

  const panels = document.createElement('div');
  panels.className = 'hsnd-panels';
  panels.style.gridTemplateColumns = '1fr';
  const overlay = document.createElement('div');
  overlay.className = 'hsnd-overlay';
  const axes = document.createElement('div'); axes.className = 'hsnd-axes';
  const hint = document.createElement('div'); hint.className = 'hsnd-hint';
  overlay.append(axes, hint);
  const fb = document.createElement('div'); fb.className = 'hsnd-fallback'; fb.hidden = true;
  view.append(panels, overlay, fb);

  /* ---- THE RESERVED TOP CHROME BAND ----------------------------------
     `.hsnd-axes` (left) and `.hsnd-hint` (right) sit on the view's TOP EDGE.
     Anything a mode prints there too — a panel label at `top: 1px`, a canvas
     headline a few design px down — lands in the same band and overprints it
     (measured 19 Sep: quad's DROP X / DROP Y over the axes line at 1440, 1280
     and 390; plot2d's film headline over both at every width).
     So the band is MEASURED, once per layout, and published as `--hs-top` on
     the slot: the stylesheet pushes `.hsnd-panels` (and with it every panel
     label) below it, and a canvas mode reads `slot.topChrome()` and letterboxes
     its picture below it. Empty axes AND hint => 0 px, so a view with no
     overlay text loses nothing. */
  let chromeH = -1;
  function measureChrome() {
    /* 21 Sep: the axes strip and the hint are screen-reader-only now (hsnd.css HS-TEXT-OFF), so they reserve NO
       band: offsetHeight would read the 1 px clip box of an empty or a full strip alike. */
    const h = 0;
    /* 1 px of overlay padding above the text, 3 px of air below it */
    const v = h ? Math.ceil(h + 4) : 0;
    if (v === chromeH) return chromeH;
    chromeH = v;
    el.style.setProperty('--hs-top', v + 'px');
    if (slot) {
      slot.invalidate();
      if (slot.ready && slot.def && slot.def.resize) {
        try { slot.def.resize(slot); } catch (err) { console.error(err); }
      }
    }
    return v;
  }
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => measureChrome());
    ro.observe(axes); ro.observe(hint);
  }

  /* the bar is built before the slot literal exists, so it is handed a thin
     forwarder rather than the slot; ui.slider() needs setLatched through it,
     which is how touching any slider takes the parameter over from the scroll. */
  const ui = buildBar({
    get state() { return slot.state; },
    setPlaying: v => slot.setPlaying(v),
    show: (f, s) => slot.show(f, s),
    setLatched: (v, o) => slot.setLatched(v, o)
  }, opts.ui || 'full');
  el.classList.add('hsnd');
  el.dataset.ready = '0';
  el.prepend(view, ui.root);

  /* scene and camera need three, which is not loaded yet (M4): `start()` builds
     them the moment the slot comes within 1.5 viewports, before def.init. The
     view box, the bar and the caption are already laid out by then, so nothing
     moves when they arrive. */
  let scene = null, camera = null;

  const slot = {
    el, view, panelsEl: panels, ui,
    get THREE() { return THREE; },
    id: el.id || opts.mode + '-' + SLOTS.length,
    mode: opts.mode, opts, controls: null, pack: null, def: null,
    get scene() { return scene; }, set scene(v) { scene = v; },
    get camera() { return camera; }, set camera(v) { camera = v; },
    /** called by start() once three is in: the slot's own scene and camera.
        The default single panel is the view itself, so it gets them too. */
    _buildScene() {
      if (scene) return;
      scene = new THREE.Scene();             /* no scene.background, on purpose */
      camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.05, 400);
      if (slot.panels.length === 1 && slot.panels[0].el === view) {
        slot.panels[0].scene = scene; slot.panels[0].camera = camera;
      }
    },
    ready: false, visible: true, dirty: true,
    frames: 0, dt: 1 / 25, loopMs: 0,
    panels: [{ el: view, index: 0, camera: null, scene: null,
               setLabel() { return null; } }],   /* replaced by setPanels() */
    stats: { ms: 0, last: 0 },
    state: { frame: 0, time: 0, playing: false, param: num(opts.p, 0), paramValue: 0, armed: false, latched: false },
    latchWords: LATCH_WORDS,
    latchNoun: (opts.latchNoun || ('THE ' + (opts.param || 'PARAMETER'))).toUpperCase(),
    onScreen: false,

    invalidate() { slot.dirty = true; if (stage) stage.invalidate(); },

    setClock(frames, dt) {
      slot.frames = frames | 0; slot.dt = dt || slot.dt;
      ui.setScrubRange(Math.max(0, slot.frames - 1));
      slot.stamp();
    },
    stamp() {
      if (!slot.frames) return;
      const secs = (slot.frames - 1) * slot.dt;
      ui.setClock((slot.state.frame * slot.dt).toFixed(2) + ' / ' + secs.toFixed(2) + ' S');
    },
    show(f, fromScrub) {
      if (!slot.frames) return;
      slot.state.frame = Math.max(0, Math.min(slot.frames - 1, f | 0));
      slot.state.time = slot.state.frame * slot.dt;
      if (!fromScrub) ui.setScrub(slot.state.frame);
      slot.stamp();
      slot.invalidate();
    },
    setPlaying(v) {
      if (!slot.frames) return;
      slot.state.playing = !!v;
      slot.loopMs = performance.now();
      ui.setPlaying(slot.state.playing);
      slot.invalidate();
    },
    advance(now) {                              /* called by the stage each rAF */
      const adv = Math.floor((now - slot.loopMs) / (slot.dt * 1000));
      if (adv > 0) { slot.loopMs += adv * slot.dt * 1000; slot.show((slot.state.frame + adv) % slot.frames); }
    },

    /* p in [0,1] — the scroll-bound parameter. hsnd-scroll.js (P6) calls this;
       nothing here reads the scroll position itself. */
    setScrollParam(p) {
      p = p < 0 ? 0 : p > 1 ? 1 : p;
      slot.state.param = p;
      const from = num(opts.from, 0), to = num(opts.to, 1);
      slot.state.paramValue = from + p * (to - from);
      /* A SLOT THAT HAS NOT FINISHED init() HAS NO GEOMETRY TO MOVE. Its mode
         is known (slot.def is set before the pack is fetched) but its state is
         not built yet, so p is only RECORDED here; start() applies the recorded
         value the moment init returns. Calling the mode early threw
         "Cannot read properties of undefined" on any lazily mounted figure. */
      if (slot.ready && slot.def && slot.def.param) slot.def.param(slot, p);
      else if (slot.ready && slot.frames) slot.show(Math.round(p * (slot.frames - 1)));
      /* A MODE THAT DEFINES param() OWNS ITS READOUT. The core's is a bare
         number ("CUT: -0.211"); every mode that has a param() writes a wordier
         one of its own and used to have to switch this one off by blanking
         opts.param, which also blanked the declaration P6's binder reads. */
      if (opts.param && !(slot.def && slot.def.param)) {
        ui.setReadout(opts.param.toUpperCase() + ': ' + slot.state.paramValue.toFixed(3));
      }
      slot.invalidate();
      return slot.state.paramValue;
    },

    /* a mode asks for n sub-rects; by default they SHARE the slot camera, which
       is what "linked cameras" means for grid/quad. Assign panel.camera or
       panel.scene to break the link. */
    setPanels(n, o = {}) {
      panels.innerHTML = '';
      const cols = o.cols || Math.ceil(Math.sqrt(n));
      panels.style.gridTemplateColumns = 'repeat(' + cols + ', 1fr)';
      panels.style.gridTemplateRows = o.rows ? 'repeat(' + o.rows + ', 1fr)' : '';
      if (o.gap != null) panels.style.gap = o.gap + 'px';
      /* `interactive` gives the panel divs their pointer events back (the
         stylesheet turns the whole layer off) so a mode can hover or click one.
         Events still bubble to the view, so OrbitControls keeps every drag. */
      panels.style.pointerEvents = o.interactive ? 'none' : '';
      const pick = (v, i) => (typeof v === 'function' ? v(i) : Array.isArray(v) ? v[i] : v);
      slot.panels = [];
      for (let i = 0; i < n; i++) {
        const d = document.createElement('div');
        d.className = 'hsnd-panel';
        if (o.interactive) {
          d.style.pointerEvents = 'auto';
          d.style.userSelect = 'none';      /* a drag is an orbit, not a selection */
        }
        panels.appendChild(d);
        const p = {
          el: d, index: i,
          camera: (o.cameras === true ? new THREE.PerspectiveCamera(38, 16 / 9, 0.05, 400)
                                      : pick(o.cameras, i)) || slot.camera,
          scene: pick(o.scenes, i) || slot.scene,
          /* the film prints an earned name UNDER its panel as often as above it,
             so `where` picks the corner instead of every mode restyling .t */
          setLabel(text, where) {
            let t = d.querySelector('.t');
            if (!t) { t = document.createElement('span'); t.className = 't'; d.appendChild(t); }
            if (t.textContent !== text) t.textContent = text == null ? '' : text;
            if (where === 'bottom') { t.style.top = 'auto'; t.style.bottom = '1px'; }
            else if (where === 'top') { t.style.top = ''; t.style.bottom = ''; }
            return t;
          }
        };
        if (o.labels && o.labels[i] != null) p.setLabel(o.labels[i], o.labelAt);
        slot.panels.push(p);
      }
      slot.invalidate();
      return slot.panels;
    },

    /* the panel under a client point, or null. Every multi-panel mode was
       re-deriving this from getBoundingClientRect(). */
    panelAt(x, y) {
      for (const p of slot.panels) {
        const r = p.el.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return p;
      }
      return null;
    },

    /* aim the camera at a body of radius `radius` centred at height `cy`.
       The three framings in the engine were the same six lines with different
       constants; the constants stay the caller's, so no picture moves. */
    frameOn(radius, cy, o = {}) {
      const c = slot.controls, cam = o.camera || slot.camera;
      const dist = o.dist != null ? o.dist : radius * (o.k || 2.5);
      const az = o.az != null ? o.az : 0.58, el2 = o.el != null ? o.el : 0.30;
      if (c) c.target.set(0, cy || 0, 0);
      const tx = c ? c.target.x : 0, ty = c ? c.target.y : (cy || 0), tz = c ? c.target.z : 0;
      cam.position.set(tx + dist * Math.cos(el2) * Math.sin(az),
                       ty + dist * Math.sin(el2),
                       tz + dist * Math.cos(el2) * Math.cos(az));
      if (c) {
        if (o.min != null) c.minDistance = o.min;
        if (o.max != null) c.maxDistance = o.max;
        c.update();
      }
      slot.invalidate();
      return cam;
    },

    /* swap the camera every panel that shares the slot camera draws with.
       An ORTHOGRAPHIC camera cannot be an OrbitControls target here (the whole
       armed-wheel zoom is written against a distance), so slot.orbit({ortho:1})
       keeps the perspective rig for the controls and slaves an ortho camera to
       it; this is the manual swap for anything else. */
    setCamera(cam) {
      const old = slot.camera;
      slot.camera = cam;
      for (const p of slot.panels) if (p.camera === old) p.camera = cam;
      if (slot.controls) { slot.controls.object = cam; slot.controls.update(); }
      slot.invalidate();
      return cam;
    },

    /* called by the stage immediately before def.frame(), so a mode reading
       slot.ocam (its quaternion, say) sees this frame's value. No-op unless
       slot.orbit({ortho:true}) asked for it. */
    syncCamera() {
      const oc = slot.ocam;
      if (!oc) return null;
      const box = (slot.panels[0] || { el: view }).el.getBoundingClientRect();
      const A = Math.max(0.2, (box.width || 16) / (box.height || 9));
      const h = slot.orthoHalfHeight ? slot.orthoHalfHeight(A) : slot.orthoH;
      const c = slot.controls;
      const d = slot.camera.position.distanceTo(c.target);
      const zoom = (slot.orthoBase || 1) / Math.max(1e-6, d);
      oc.position.copy(c.target);
      oc.quaternion.copy(slot.camera.quaternion);
      const hh = h / zoom, hw = hh * A;
      if (oc.left !== -hw || oc.top !== hh) { oc.left = -hw; oc.right = hw; oc.top = hh; oc.bottom = -hh; }
      oc.updateProjectionMatrix();
      oc.updateMatrixWorld();
      return oc;
    },

    /* the take-over latch (spec §3). ONE implementation, in the core:
       - slot.latched / slot.setLatched(v) is the whole state,
       - the badge is the core's, with the standard wording,
       - re-linking replays the last scroll parameter, so the figure jumps back
         to where the page says it should be,
       - scrolling the figure FULLY out of view re-arms it (see the observer in
         start(); a mode's own def.visible hook is called too). */
    setLatched(v, opts2 = {}) {
      v = !!v;
      if (slot.state.latched === v) return v;
      slot.state.latched = v;
      if (slot.latch) slot.latch.set(v, slot.latchWords, slot.latchNoun);
      if (slot.def && slot.def.latch) slot.def.latch(slot, v);
      if (!v && opts2.replay !== false) {
        if (slot.def && slot.def.param) slot.def.param(slot, slot.state.param);
        else slot.setScrollParam(slot.state.param);
      }
      slot.invalidate();
      return v;
    },

    /* a mode's read-only measurement surface. `slot.debug = {...}` still works;
       this also flags the slot so a check can find every instrumented view. */
    setDebug(obj) {
      slot.debug = obj;
      slot.el.dataset.debug = obj ? '1' : '0';
      return obj;
    },

    orbit(o = {}) {                             /* OrbitControls on the DIV, not the canvas */
      const c = new OrbitControls(slot.camera, view);
      c.enableDamping = true; c.dampingFactor = 0.12;
      c.enablePan = false;
      c.enableZoom = false;                     /* the wheel is handled below, on our terms */
      c.rotateSpeed = 0.85;
      c.autoRotate = !!o.autoRotate && !reducedMotion;
      c.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE };
      c.addEventListener('change', () => slot.invalidate());
      /* MOBILE (spec §3): one finger scrolls the page, so the scroll-driven
         parameter still works on a phone; one finger ACROSS orbits yaw; two
         fingers pinch. OrbitControls sets touch-action:none, which would eat
         the page scroll, so it is put back — `pan-y` leaves vertical panning to
         the browser and gives horizontal movement to the control. */
      view.style.touchAction = 'pan-y';
      slot.controls = c;

      /* ORTHOGRAPHIC, when a mode needs sections that can be COMPARED BY EYE.
         The perspective camera stays as the orbit rig and is never rendered;
         one OrthographicCamera is slaved to its orientation and its zoom read
         off the rig's distance, so the armed-wheel zoom keeps working untouched
         and every panel can share literally one camera object. */
      if (o.ortho) {
        const oc = slot.ocam = new THREE.OrthographicCamera(-1, 1, 1, -1,
          o.near != null ? o.near : -60, o.far != null ? o.far : 60);
        oc.up.set(0, 1, 0);
        slot.orthoBase = o.base || 10;
        slot.orthoH = o.halfHeight || 1;
        if (o.halfHeightFn) slot.orthoHalfHeight = o.halfHeightFn;
        c.minDistance = slot.orthoBase / 3;
        c.maxDistance = slot.orthoBase * 3;
        slot.syncCamera();
      }
      return c;
    },

    setAxes(t) { axes.textContent = t; measureChrome(); },
    setHint(t) { hint.textContent = t; measureChrome(); },
    /** the reserved top chrome band in CSS px: the height of the axes/hint row
        a mode must keep its own headline and panel labels clear of. */
    topChrome() { return measureChrome(); },
    setCaption(t) { ui.setCaption(t); },
    fail(msg) { fb.textContent = msg; fb.hidden = false; slot.el.dataset.ready = 'fail'; },
    opt(name, d) { return opts[name] == null ? d : opts[name]; },
    optNum(name, d) { return num(opts[name], d); },

    dispose() {
      if (slot.def && slot.def.dispose) slot.def.dispose(slot);
      if (slot._visIO) slot._visIO.disconnect();
      if (slot._lazyIO) slot._lazyIO.disconnect();
      if (slot.controls) slot.controls.dispose();
      if (stage) stage.remove(slot);
      const i = SLOTS.indexOf(slot); if (i >= 0) SLOTS.splice(i, 1);
      delete el.__hsndSlot;
    }
  };
  Object.defineProperty(slot, 'latched', { get: () => slot.state.latched, enumerable: true });
  el.__hsndSlot = slot;
  view.__hsndSlot = slot;
  chromeH = -1; measureChrome();
  SLOTS.push(slot);
  armWheel(slot);
  return slot;
}

/* ---- the armed wheel (verbatim rule from hs4d.js) --------------------
   The wheel belongs to the PAGE until this view has been clicked (or ctrl/cmd
   is held, the usual "zoom this thing" gesture). Esc, blur, or a click outside
   release it again. Nothing is preventDefault'ed while unarmed. */
function armWheel(slot) {
  const setArmed = v => {
    if (slot.state.armed === v) return;
    slot.state.armed = v;
    slot.view.querySelector('.hsnd-hint').classList.toggle('armed', v);
    slot.setHint(v ? 'DRAG TO ORBIT · WHEEL TO ZOOM · ESC RELEASES'
                   : 'DRAG TO ORBIT · CLICK TO ENABLE WHEEL ZOOM');
  };
  slot.setArmed = setArmed;
  setArmed(false);
  slot.view.addEventListener('pointerdown', () => setArmed(true));
  addEventListener('keydown', e => { if (e.key === 'Escape') setArmed(false); });
  addEventListener('blur', () => setArmed(false));
  addEventListener('pointerdown', e => { if (!slot.view.contains(e.target)) setArmed(false); }, true);
  slot.view.addEventListener('wheel', e => {
    if (!slot.state.armed && !e.ctrlKey && !e.metaKey) return;   /* let it scroll the host page */
    e.preventDefault();
    const c = slot.controls;
    if (!c) return;
    const k = Math.pow(0.9985, -e.deltaY * (e.deltaMode === 1 ? 16 : 1));
    const off = slot.camera.position.clone().sub(c.target);
    const d = Math.min(c.maxDistance, Math.max(c.minDistance, off.length() * k));
    slot.camera.position.copy(c.target).add(off.setLength(d));
    c.update();
    slot.invalidate();
  }, { passive: false });
}

/* ---- near-viewport gate ----------------------------------------------
   SPEC BUDGET: "none fetched until its section is within 1.5 viewports". A pack
   is half a megabyte, so a slot that declares one does not fetch it until the
   reader is within 1.5 screens of it; a slot with no pack (every analytic mode)
   mounts at once. The slot is marked data-ready="wait" meanwhile, and ready()
   counts that as settled, so the page never blocks on a figure ten screens
   down. Pass data-eager="1" to opt out. */
const LAZY_MARGIN = '150% 0px 150% 0px';
/* TRIED AND REJECTED, 19 Sep: giving the ENGINE a wider gate than the pack
   (3 viewports, so three.js's ~190 ms parse gets a task of its own) plus a
   setTimeout yield before init. Measured over three runs of the scroll
   verifier's own jank pass it made the worst long task WORSE, not better —
   555/594/959 ms against 297 ms for the single gate — because the yields
   re-queue the mode's init into whatever task the scroll is already in.
   One gate, no yields. */
function nearViewport(slot, margin, key) {
  if (slot.opts.eager === '1' || !('IntersectionObserver' in window)) return Promise.resolve();
  return new Promise(res => {
    const io = new IntersectionObserver(es => {
      for (const e of es) {
        if (!e.isIntersecting) continue;
        io.disconnect();
        res();
        return;
      }
    }, { rootMargin: margin || LAZY_MARGIN, threshold: 0 });
    io.observe(slot.el);
    slot[key || '_lazyIO'] = io;
  });
}


/* ---- autoplay ---------------------------------------------------------
   AUTOPLAY IS THE DEFAULT (21 Sep). It used to be opt-in (`data-autoplay="1"`)
   and every emitter on the page wrote `data-autoplay="0"`, so nothing on the
   page ever moved until the reader found the Play button. A gait that loops IS
   what a walking animal looks like, so a slot that HAS a clock now starts
   playing, and keeps looping (see `advance`: the frame index is taken modulo
   `slot.frames`, so a gait runs for as long as the figure is on screen).

   It is held back in exactly three cases, and nothing else:
     1. `prefers-reduced-motion: reduce` — WCAG SC 2.2.2/2.3.3. The Play button
        stays there and stays clickable; it just does not start by itself.
     2. `data-autoplay="0"` — still respected, for a slot that deliberately
        opens on a still frame. Nothing has to opt IN any more.
     3. THE SCROLL ALREADY OWNS THE CLOCK. A slot marked `data-scroll="1"`
        whose parameter IS the frame index (`def.paramIsClock`, or no `param()`
        at all, where the core itself falls back to the frame index) would
        otherwise have two drivers writing one number, and the reader's own
        scrolling would be fought by a free-running loop. A scroll-bound slot
        whose parameter is something ELSE — slice's cut, shapes' ladder,
        plot2d's dial, hinge's lift — is exactly the case that should loop its
        gait while the scroll moves the other axis, and it does.

   A slot with no clock at all (map2d, shapes, hinge) needs no special case:
   `setPlaying()` returns immediately when `slot.frames` is 0. */
function wantsAutoplay(slot, def) {
  if (reducedMotion) return false;
  if (slot.opts.autoplay === '0') return false;
  if (slot.opts.scroll === '1' && (!def || !def.param || def.paramIsClock)) return false;
  return true;
}

/* ---- mounting ------------------------------------------------------- */
async function start(slot) {
  try {
    /* THE GATE IS FIRST (M4). It used to sit after `getMode`, so every mode
       file — and with it three.js, which every mode imports — was fetched on
       first load whether or not a viewer was anywhere near. Now nothing but
       this file is fetched until the reader is within 1.5 viewports of THIS
       slot: then the engine, then the mode, then its pack, in that order.
       `data-ready="wait"` is set for every slot meanwhile, not just packed
       ones, and `ready()` counts that as settled. */
    slot.el.dataset.ready = 'wait';
    await nearViewport(slot);
    slot.el.dataset.ready = '0';
    await loadEngine();
    slot._buildScene();
    const def = await getMode(slot.mode);
    slot.def = def;
    if (slot.opts.pack) {
      slot.pack = await loadPack(new URL(slot.opts.pack, location.href).href);
    }
    ensureStage();
    await def.init(slot, slot.opts);

    /* the take-over badge, built AFTER init so it sits last in the groups row,
       where every mode that used to build its own had put it */
    if (slot.opts.scroll === '1' && slot.ui && slot.ui.badge) {
      slot.latch = slot.ui.badge(slot.opts.latchLabel || 'SCROLL',
                                 () => slot.setLatched(false));
      slot.latch.set(slot.state.latched, slot.latchWords, slot.latchNoun);
    }

    /* RE-ARM ON SCROLL-OUT. A separate observer from the stage's (which uses a
       50 % margin to decide what to DRAW): this one is the honest
       "fully out of view", threshold 0 and no margin, which is what the spec
       means by re-arming the latch. */
    slot._visIO = new IntersectionObserver(es => {
      for (const e of es) {
        const on = e.isIntersecting;
        if (slot.onScreen === on) continue;
        slot.onScreen = on;
        if (!on && slot.state.latched) slot.setLatched(false, { replay: false });
        if (slot.def && slot.def.visible) slot.def.visible(slot, on);
      }
    }, { threshold: 0 });
    slot._visIO.observe(slot.view);

    slot.ready = true;
    slot.el.dataset.ready = '1';
    stage.add(slot);
    slot.invalidate();
    /* a slot that mounted LATE (its pack was not fetched until the reader came
       within 1.5 screens of it) has already been handed scroll positions by
       hsnd-scroll.js, which recorded them in state.param and could do nothing
       else with them. Apply the last one now, so the figure opens where the
       page says it should be and not at p = 0. */
    if (slot.opts.scroll === '1') slot.setScrollParam(slot.state.param);
    if (wantsAutoplay(slot, def)) slot.setPlaying(true);
  } catch (err) {
    console.error(err);
    slot.fail('This view could not be loaded.');
  }
}

export function mount(root = document) {
  const out = [];
  for (const el of root.querySelectorAll('.hsnd[data-mode]')) {
    if (el.__hsndSlot) continue;
    const slot = mountEl(el);
    out.push(slot);
    start(slot);
  }
  return out;
}
export async function ready() {
  const settled = s => s.ready || s.el.dataset.ready === 'fail' || s.el.dataset.ready === 'wait';
  await Promise.all(SLOTS.map(s => new Promise(res => {
    const t = setInterval(() => { if (settled(s)) { clearInterval(t); res(); } }, 16);
  })));
  document.documentElement.setAttribute('data-hsnd', 'ready');
  return SLOTS;
}

/* ---- public surface -------------------------------------------------- */
const api = {
  get THREE() { return THREE; },
  /** load three + the stage without waiting for a slot (a check may want it). */
  loadEngine,
  AX, PHI, LIGHT, TRI5, triIndices,
  hsl2rgb, rgb2hs, COLDWARM, TURBO, rampAt, rampTable, cellPairs,
  loadPack, registerMode, mount, ready, reducedMotion,
  views: SLOTS,
  view(t) {
    if (typeof t === 'number') return SLOTS[t];
    if (typeof t === 'string') return SLOTS.find(s => s.id === t || s.el.id === t);
    return t && t.__hsndSlot;
  },
  setScrollParam(t, p) {
    if (typeof t === 'number' && p === undefined) { SLOTS.forEach(s => s.setScrollParam(t)); return; }
    const s = api.view(t);
    if (s) return s.setScrollParam(p);
  },
  get stage() { return stage; },
  get stats() {
    return {
      contexts: stage ? 1 : 0,
      slots: SLOTS.length,
      ready: SLOTS.filter(s => s.ready).length,
      visible: SLOTS.filter(s => s.visible).length,
      waiting: SLOTS.filter(s => s.el.dataset.ready === 'wait').length,
      latched: SLOTS.filter(s => s.state.latched).length,
      drawn: stage ? (stage.drawn || 0) : 0,
      frames: stage ? stage.frames : 0,
      ms: stage ? (stage.ms || 0) : 0,
      fps: stage ? (stage.fps || 0) : 0,
      msPerView: stage ? (stage.msPerView || 0) : 0,       /* worst CPU cost of one view, this frame */
      drawPerView: stage ? (stage.drawPerView || 0) : 0,   /* worst GL-issue cost of one view */
      perView: SLOTS.map(s => ({ id: s.id, mode: s.mode, ms: s.stats.ms || 0, draw: s.stats.draw || 0, visible: s.visible })),
      reducedMotion
    };
  }
};
window.hsnd = window.HSND = api;

if (document.readyState === 'loading') addEventListener('DOMContentLoaded', () => { mount(); ready(); });
else { mount(); ready(); }

export default api;

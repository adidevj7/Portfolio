/* lihd-viewer.js: the N-D body viewer for "Life in Higher Dimensions".
   Created 16 December; round 2 (16 Dec evening): several panels in one canvas,
   2D bodies, colour wheel, darker floor, distance markers, stats, snapshot.
   The version before round 2 is historical/lihd-viewer_16Dec_1819_before_round2.js.
   Plain WebGL2, no library, no build step, no network requests except the
   pack files it is asked to load. Classic script: exposes window.LIHD.

   ------------------------------------------------------------------------
   API
   ------------------------------------------------------------------------
   LIHD.loadPack(url) -> Promise<pack>
       Fetches <id>.json and the .bin it names (relative to the json). Cached
       per absolute URL, so a second call returns the same promise.
       pack = { info, D, N, F, fps, up, pos: Int16Array [F*N*D], scale,
                com: Float64Array [F*D], tris: Uint16Array [M*3],
                triCell: Uint16Array [M], cells: Uint16Array [C*(D+1)],
                edges: Uint16Array [S*2], boundary: Uint8Array [N],
                comUpMean }
       2D packs: D 2, up 1, tris = the cells, triCell = 0..M-1.

   LIHD.createViewer(el, options) -> viewer
       el       : a block element: the main panel; give it a size in CSS.
       options  : { pack: url, view: {...}, controls: 'min' | 'none',
                    autoplay: true, colour: '#hex' (default: the pack's
                    dimension colour), adaptive: true (lower the drawing
                    resolution, down to half, while frames are slow),
                    label: html (optional label drawn in the main panel's corner,
                           with a small legend of its colour),
                    panels: [ { el, view: {axes, colour, camera, ...partial},
                                label: html } ... ]   (round 2)
                    host: element the one canvas fills (default: el when there
                          are no panels, else el.parentNode; it must contain el
                          and every panel element),
                    preserve: true keeps the drawing buffer (multi-panel
                          viewers always do),
                    measure: true calls gl.finish() inside the timed draw, so
                          stats.frameMs includes the GPU work }
       Multi-panel: one canvas, ONE WebGL context; each panel is drawn into its
       element's rectangle (viewport + scissor). Time is shared; the camera
       orbit (az, el, dist) is shared unless a panel's view sets camera. Panels
       off-screen are skipped; when frames are slow the small panels are drawn
       on alternate frames (at most one frame behind the main view).
       controls 'min'  : drag (on any panel) to orbit, wheel / pinch to zoom,
                         double-click resets the camera; a play button
                         appears over a still frame when the visitor prefers
                         reduced motion. A click (no drag) on a panel emits
                         'panelclick' with its index.
       controls 'none' : no interaction, no overlay.

   viewer.ready            Promise, resolves (with the viewer) after the pack
                           loads and the first frame is drawn.
   viewer.setView(partial) merge fields into the main view (nested objects merge).
   viewer.getView()        a copy of the main view.
   viewer.panels           [{ index, el, getView(), setView(partial), setLabel(html) }]
                           index 0 is the main panel (its setView = viewer.setView).
                           A panel's view = the main view with its own partial merged.
   viewer.swapPanels(i, j) swap the axes, label and colour of two panels.
   viewer.play() / pause() / playing / seek(seconds) / time / duration
   viewer.resetCamera()
   viewer.on(name, fn)     'frame' fn(time); 'view' fn(view); 'load' fn(pack);
                           'play'; 'pause'; 'panelclick' fn(index). Returns an
                           unsubscribe function.
   viewer.setGeometrySource(fn | null)
                           fn(ctx) per panel per frame, ctx = { P, rel, D, N, axes,
                           up, pack, view, time, com, panel, colour (resolved),
                           nodeRGB: Float32Array [N*3] the default surface's
                           per-node colour, null for 'cell' }; returns null (draw
                           the default surface) or { positions3: Float32Array [V*3]
                           in drawn space, scalar: Float32Array [V] 0..1 (ramp; 'cell'
                           reads it as a hue) OR rgb: Float32Array [V*3] 0..1 (used
                           whatever colour.by is), index: Uint32Array|Uint16Array
                           [K*3], ghost: alpha of faint uncut struts }.
   viewer.stats            { frameMs: rolling mean of the draw cost (JS + GL calls;
                           with options.measure also the GPU), intervalMs: rolling
                           mean time between drawn frames while playing,
                           panelsDrawn: in the last frame, resScale }
   viewer.snapshot(opts)   Promise<Blob> PNG of the current frame (main panel
                           only unless opts.all).
   viewer.destroy()

   View fields (all optional; defaults in DEFAULT_VIEW):
     axes    [a, b, c]  pack columns drawn as (screen right, depth, vertical);
             -1 = constant 0 (a 2D body is drawn with [0, -1, 1]).
     colour  { by: 'plain' | 'axis' {axis} | 'height' | 'cell' |
                   'wheel' {axes: [i, j]} | 'drop' }
             'axis'/'height': one fixed ramp over the whole-run range.
             'cell': every cell a fixed colour from its index, the same in every
             panel (LIHD.cellRGB).
             'wheel': hue = angle of (coord_i, coord_j) about the centre of mass,
             each scaled by its whole-run extent so the wheel is round; outside
             bright, centre dark (LIHD.wheelRGB).
             'drop': colour by what this panel drops: one dropped axis -> 'axis',
             two or more -> 'wheel' of the first two.
             Colour is read before the turn, so it stays attached to the body.
     surface 'solid' | 'see-through' | 'struts'
     turn    { plane: [i, j], angle: degrees }
     camera  { az, el (degrees), dist (body radii), pan: [a, b, c] (body radii,
             in drawn space, added to the camera target) }
     speed, start, follow
     markers null | { style: 'posts', every: 5, minor: 1 }  (start line, floor
             marks every 5 m with labels, 1 m ticks) | { style: 'trail' } (start
             line, the path of the centre of mass on the floor, a distance
             read-out) | { style: 'ghosts', every: 1 } (start line, faint copies
             of the body left every 1 s). Main panel only; needs x and up drawn.
     slice   reserved for the Explore module; ignored here.
   Floor: a darker world-fixed grid whenever the up axis is drawn (a ground line
   with metre ticks for a 2D body); none in a plan view.

   Round 3 (17 Dec):
     options.hint     true (default) | false | text: the one hint "Drag to turn · scroll or pinch
                      to zoom" ("... pinch to zoom" on touch screens), fading after the first
                      pointer/wheel or 6 s.
     view.surface     also 'points': the nodes as round shaded sprites; their colour is
                      view.points.colour = 'node' (default: one colour per node from its rest
                      position, the same in every view; LIHD.nodeRGB) or 'paper'.
     view.colour.by   also 'node' and 'paper' (the paper's convention, resolved per view from
                      its dropped axes: one -> the 4-stop ramp, two -> red/blue by
                      LIHD.paperHiddenOrder; +-1 m about the node centroid; the paper's lighting).
     view.colour.palette  a palette id from lihd-palettes.js ('p1'..), 'p0' (round 2), 'paper' (+-1 m)
                      or 'paper-fit' (the paper's colours, range fitted per body: 98th percentile of |h|);
                      '?pal=N' / '?pal=paper' in the address overrides it everywhere.
     view.planCamera  true: a view without the up axis is seen from above (el 68), with rungs
                      across x every 1 m (labelled every 5 m) as its waymarks.
     view.markers     {style: 'posts'} now applies to every panel: floor posts where up is drawn,
                      plan rungs where it is not, a "34 m from start" read-out where x is dropped.
   LIHD.wheelRGB(u, v, pal) / rampRGB(t, pal) / drawWheelLegend(cv, {labels, size, palette}) /
   LIHD.paperRGB(hs, k) / paperHiddenOrder(D, hidden) / nodeRGB(pack, pal) / getPalette(id) / paletteIds()
   LIHD.wheelRGB(u, v) -> [r, g, b] 0..1, u, v in -1..1 (same formula as the shader)
   LIHD.cellRGB(i)     -> [r, g, b] 0..1
   LIHD.drawWheelLegend(canvas, { labels: ['y', 'z'], size }) draws the wheel
   LIHD.rampCSS()      -> a CSS linear-gradient of the ramp
   LIHD.AXIS_LETTERS   ['x', 'y', 'z', 'w', 'v']
   LIHD.ralkerHTML(text) -> html with "ralker(s)" in <em> (text is escaped)
   ------------------------------------------------------------------------ */
(function () {
  'use strict';

  var DIM_COLOURS = { 2: '#440154', 3: '#31688e', 4: '#1f9e89', 5: '#5cb83f' };
  var AXN = ['x', 'y', 'z', 'w', 'v'];
  // one diverging ramp in the site's own ink colours: link blue -> stone -> accent red.
  var RAMP = ['#1B4A73', '#2E6690', '#5487A6', '#8AAAB8', '#C2BBA6',
              '#CF9C80', '#BA6F5C', '#A44543', '#8E1C30'];
  var ACCENT = [0.557, 0.110, 0.188];       // #8E1C30
  var INK = [0.098, 0.102, 0.106];          // #191A1B
  var PAPER = [0.973, 0.969, 0.949];        // #F8F7F2
  var DEFAULT_VIEW = {
    axes: null,                    // null: [0, 1, 2] in 3D, [0, D-2, D-1] above, [0, -1, 1] in 2D
    colour: { by: 'plain', axis: 1 },
    surface: 'solid',
    turn: { plane: [0, 1], angle: 0 },
    camera: { az: 28, el: 16, dist: 3.8 },
    speed: 1, start: 0, follow: true, slice: null, markers: null
  };
  var MIN_DIST = 1.3, MAX_DIST = 14;
  // floor: darker than round 1 (owner 16 Dec: "floor can be darker and shadow darker")
  // review 16 Dec 19:24: plus a faint floor tone under the grid, and a clearly darker shadow
  var GRID_ALPHA = 0.22, SHADOW_ALPHA = 0.62, FLOOR_TONE = 0.05;   // refine 2: a lighter 1 m grid, so the 1 m dots read

  // ---------------------------------------------------------------- packs
  var packCache = new Map();
  function loadPack(url) {
    var abs = new URL(url, document.baseURI).href;
    if (packCache.has(abs)) return packCache.get(abs);
    var p = fetch(abs).then(function (r) {
      if (!r.ok) throw new Error('pack ' + url + ': HTTP ' + r.status);
      return r.json();
    }).then(function (info) {
      function plain() {
        return fetch(new URL(info.bin, abs).href).then(function (r) {
          if (!r.ok) throw new Error('pack ' + info.bin + ': HTTP ' + r.status);
          return r.arrayBuffer();
        }).then(function (buf) { return decodePack(info, buf); });
      }
      // perf 17 Dec: the smaller lossless copy (<id>.lhp2.gz) when the browser can inflate gzip;
      // any failure falls back to the plain .bin, which always stays on the server.
      if (!info.lhp2 || typeof DecompressionStream !== 'function') return plain();
      return loadLhp2(info, abs).then(function (buf) { return decodePack(info, buf); },
                                      function (e) { console.warn('lhp2 pack failed, loading the plain one', e); return plain(); });
    });
    p.catch(function () { packCache.delete(abs); });
    packCache.set(abs, p);
    return p;
  }
  // ---- lhp2: lossless compact pack (perf 17 Dec; writer and Python twin of this decoder:
  // VCC/scripts/dashboard/encode_lihd_packs_lhp2_17Dec.py). The file is gzip of byte-plane segments:
  // pos = 2nd-order time difference, zigzag; tris = column 0 delta-coded; other uint16 byte-planed; uint8 raw.
  // The result is the exact bytes of <id>.bin, so decodePack and everything after it are unchanged.
  function loadLhp2(info, abs) {
    var L = info.lhp2;
    return fetch(new URL(L.file, abs).href).then(function (r) {
      if (!r.ok) throw new Error('pack ' + L.file + ': HTTP ' + r.status);
      return r.arrayBuffer();
    }).then(function (buf) {
      var u = new Uint8Array(buf);
      // a host may already have inflated it (Content-Encoding: gzip); then it is not a gzip stream any more
      if (u.length === L.bytes && u[0] === 0x1f && u[1] === 0x8b) {
        return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      }
      return buf;
    }).then(function (buf) { return lhp2Decode(info, buf); });
  }
  function lhp2Decode(info, buf) {
    var L = info.lhp2, A = info.arrays, src = new Uint8Array(buf), o = 0;
    var out = new ArrayBuffer(L.decoded_bytes + ((4 - L.decoded_bytes % 4) % 4)), ob = new Uint8Array(out);
    L.segments.forEach(function (sg) {
      var name = sg[0], len = sg[1], a = A[name], seg = src.subarray(o, o + len), n, v, i;
      o += len;
      if (seg.length !== len) throw new Error('lhp2: short data');
      if (a.dtype === 'uint8') { ob.set(seg, a.offset); return; }
      n = len >> 1; v = new Uint16Array(n);
      for (i = 0; i < n; i++) v[i] = seg[i] | (seg[n + i] << 8);
      if (name === 'pos') {
        var F = a.shape[0], R = n / F, d = new Int32Array(R), p = new Int32Array(R);
        var dst = new Int16Array(out, a.offset, n), f, r, k, z;
        for (f = 0; f < F; f++) {
          for (r = 0; r < R; r++) {
            k = f * R + r; z = v[k];
            d[r] = (d[r] + ((z >>> 1) ^ -(z & 1))) | 0;
            p[r] = (p[r] + d[r]) | 0;
            dst[k] = p[r];                 // Int16Array store wraps mod 2^16, as the encoder assumes
          }
        }
        return;
      }
      if (name === 'tris') { var acc = 0; for (i = 0; i < n; i += 3) { acc = (acc + v[i]) & 0xFFFF; v[i] = acc; } }
      new Uint16Array(out, a.offset, n).set(v);
    });
    if (o !== src.length) throw new Error('lhp2: length mismatch');
    return out;
  }
  function decodePack(info, buf) {
    var T = { int16: Int16Array, uint16: Uint16Array, uint8: Uint8Array, float32: Float32Array };
    function arr(name) {
      var a = info.arrays[name];
      var n = a.shape.reduce(function (x, y) { return x * y; }, 1);
      return new T[a.dtype](buf, a.offset, n);
    }
    var D = info.dim, F = info.frames;
    var com = new Float64Array(F * D), upSum = 0;
    for (var f = 0; f < F; f++) {
      for (var d = 0; d < D; d++) com[f * D + d] = info.com[f][d];
      upSum += info.com[f][D - 1];
    }
    return {
      info: info, D: D, N: info.nodes, F: F, fps: info.fps, up: info.up_axis,
      pos: arr('pos'), scale: info.pos_scale, com: com,
      tris: arr('tris'), triCell: arr('tri_cell'), cells: arr('cells'),
      edges: arr('edges'), boundary: arr('boundary'), comUpMean: upSum / F
    };
  }

  // ---------------------------------------------------------------- maths
  function hexRGB(h) {
    h = h.replace('#', '');
    return [parseInt(h.substr(0, 2), 16) / 255, parseInt(h.substr(2, 2), 16) / 255,
            parseInt(h.substr(4, 2), 16) / 255];
  }
  function perspective(fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1,
                             0, 0, 2 * far * near * nf, 0]);
  }
  function lookAt(e, t, u) {
    var zx = e[0] - t[0], zy = e[1] - t[1], zz = e[2] - t[2];
    var l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    var xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx;
    l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    var yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]),
      -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
  }
  function project(P, V, p) {       // -> [ndcX, ndcY, w]
    var x = V[0] * p[0] + V[4] * p[1] + V[8] * p[2] + V[12];
    var y = V[1] * p[0] + V[5] * p[1] + V[9] * p[2] + V[13];
    var z = V[2] * p[0] + V[6] * p[1] + V[10] * p[2] + V[14];
    var cx = P[0] * x + P[4] * y + P[8] * z + P[12];
    var cy = P[1] * x + P[5] * y + P[9] * z + P[13];
    var cw = P[3] * x + P[7] * y + P[11] * z + P[15];
    return [cx / cw, cy / cw, cw];
  }
  function merge(dst, src) {
    for (var k in src) {
      if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
      var v = src[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && dst[k] && typeof dst[k] === 'object' && !Array.isArray(dst[k])) {
        merge(dst[k], v);
      } else {
        dst[k] = Array.isArray(v) ? v.slice() : (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);
      }
    }
    return dst;
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function ralkerHTML(text) { return esc(text).replace(/\b([Rr]alkers?)\b/g, '<em>$1</em>'); }

  // --------------------------------------------------- colour (JS twins of the shader)
  function fract(x) { return x - Math.floor(x); }
  function hueRGB(h) {
    var o = [0, 4, 2].map(function (k) {
      var m = ((h * 6 + k) % 6 + 6) % 6;
      return Math.max(0, Math.min(1, Math.abs(m - 3) - 1));
    });
    return o;
  }
  function hsl(h, s, l) {
    var k = hueRGB(h), a = s * Math.min(l, 1 - l);
    return [l + a * (2 * k[0] - 1), l + a * (2 * k[1] - 1), l + a * (2 * k[2] - 1)];
  }
  // ---- palettes (round 3, 17 Dec). window.LIHD_PALETTES (lihd-palettes.js, loaded before this
  // file) gives { list: [{ id, n, name, note, wheel(angle01, radius01), ramp(t01) }], default }.
  // Without it, the round-2 colours are palette 'p0'. '?pal=N' (or ?pal=p3) in the address
  // overrides every palette on the page, for the owner's comparison.
  var P0 = { id: 'p0', n: 0, name: 'round 2', note: 'the round-2 ramp and dark-centre wheel',
             wheel: function (a, r) { return hsl(a, 0.30 + 0.62 * r, 0.26 + 0.36 * r); },
             ramp: function (t) { return rampRGB0(t); } };
  function paletteList() {
    var L = window.LIHD_PALETTES;
    return L && L.list && L.list.length ? L : null;
  }
  // live site (owner 17 Dec): P1 is the palette, the paper's colouring the one alternative; the
  // address override is limited to those ('?pal=1', '?pal=p1', '?pal=paper', '?pal=paper-fit').
  // Other palettes stay reachable by id through the API (options page archive).
  var URL_PAL = (function () {
    try { var q = new URLSearchParams(location.search).get('pal'); return /^(p?1|paper|paper-fit)$/.test(q || '') ? q : null; } catch (e) { return null; }
  })();
  function setPaletteOverride(id) { URL_PAL = id ? String(id) : null; }
  function findPalette(want) {
    if (want == null || want === '') return null;
    want = String(want);
    if (want === 'p0' || want === '0') return P0;
    if (want === 'paper') return PAPER_PAL;
    if (want === 'paper-fit') return PAPER_FIT_PAL;
    var L = paletteList();
    if (!L) return null;
    for (var i = 0; i < L.list.length; i++) {
      var q = L.list[i];
      if (q.id === want || String(q.n) === want) return q;
    }
    return null;
  }
  function getPalette(id) {
    var L = paletteList();
    return findPalette(URL_PAL) || findPalette(id) ||
           findPalette(window.LIHD_CONFIG && window.LIHD_CONFIG.palette) ||
           (L && findPalette(L.default)) || (L && L.list[0]) || P0;
  }
  function safeRGB(c) {
    return [Math.max(0, Math.min(1, +c[0] || 0)), Math.max(0, Math.min(1, +c[1] || 0)), Math.max(0, Math.min(1, +c[2] || 0))];
  }
  // colour wheel: angle of (u, v) about the centre, radius = distance (clamped to 1)
  function smooth01(e0, e1, x) { var t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }
  function wheelRGB(u, v, pal) {
    // the radius is eased (smoothstep 0.12..1) so the centre of the body, where the angle is
    // unstable, stays near the palette's centre colour instead of scattering hues (refine 1)
    var r = smooth01(0.12, 1, Math.min(1, Math.hypot(u, v)));
    var a = fract(Math.atan2(v, u) / (2 * Math.PI));
    return safeRGB(getPalette(pal).wheel(a, r));
  }
  // one well separated colour per cell, from its index (R2 sequence, as hs_viewer4d)
  var R2G = 1.2207440846057594, R2A1 = 1 / R2G, R2A2 = 1 / (R2G * R2G), R2A3 = 1 / (R2G * R2G * R2G);
  var CELL_MIX = 0.6;
  function cellRGB(i) {
    var s = i + 1;
    var c = hsl(fract(0.5 + R2A1 * s), 0.62 + 0.36 * fract(0.5 + R2A3 * s), 0.40 + 0.34 * fract(0.5 + R2A2 * s));
    // muted toward grey so the cells sit with the paper/ink palette (same as the shader)
    return [0.6 + (c[0] - 0.6) * CELL_MIX, 0.6 + (c[1] - 0.6) * CELL_MIX, 0.6 + (c[2] - 0.6) * CELL_MIX];
  }
  var RAMP_RGB = RAMP.map(hexRGB);
  function rampRGB(t, pal) { return safeRGB(getPalette(pal).ramp(Math.max(0, Math.min(1, +t || 0)))); }
  function rampRGB0(t) {
    t = Math.max(0, Math.min(1, t)) * 8;
    var i = Math.min(7, Math.floor(t)), f = t - i, a = RAMP_RGB[i], b = RAMP_RGB[i + 1];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }
  function rampCSS(pal) {
    var st = [];
    for (var i = 0; i <= 8; i++) {
      var c = rampRGB(i / 8, pal);
      st.push('rgb(' + c.map(function (x) { return Math.round(x * 255); }).join(',') + ')');
    }
    return 'linear-gradient(90deg,' + st.join(',') + ')';
  }
  // ---- the paper's colouring (SI7 figure rule; port from PAPER_COLOURING.md, 17 Dec).
  // Hidden coordinate h in metres about the frame's node centroid, fixed limits +-1 m, t = clip((h+1)/2).
  // 4D: 4-stop ramp, lit as LO + (HI - LO) * k with LO/HI the colour at lightness 0.33 / 0.76.
  // 5D: rgb = (0.08 + 0.92 r, 0.04, 0.08 + 0.92 b), LO = 0.5 base, HI = base + 0.35 (1 - base);
  // red/blue axes by hidden_order (y red, z blue whenever hidden).
  var PAPER_STOPS = [[0x3b, 0x4c, 0xc0], [0x22, 0xc5, 0x5e], [0xea, 0xb3, 0x08], [0xef, 0x44, 0x44]].map(function (r) { return r.map(function (v) { return v / 255; }); });
  function clamp01(x) { return Math.max(0, Math.min(1, x)); }
  function paperRamp(t) {
    t = clamp01(t) * 3; var i = Math.min(2, Math.floor(t)), f = t - i;
    return [0, 1, 2].map(function (c) { return PAPER_STOPS[i][c] + (PAPER_STOPS[i + 1][c] - PAPER_STOPS[i][c]) * f; });
  }
  function rgb2hls(r, g, b) {
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mn + mx) / 2;
    if (mx === mn) return [0, l, 0];
    var d = mx - mn, s = l <= 0.5 ? d / (mx + mn) : d / (2 - mx - mn), rc = (mx - r) / d, gc = (mx - g) / d, bc = (mx - b) / d, h;
    if (r === mx) h = bc - gc; else if (g === mx) h = 2 + rc - bc; else h = 4 + gc - rc;
    return [((h / 6) % 1 + 1) % 1, l, s];
  }
  function hls2rgb(h, l, s) {
    if (s === 0) return [l, l, l];
    var m2 = l <= 0.5 ? l * (1 + s) : l + s - l * s, m1 = 2 * l - m2;
    function v(hue) { hue = ((hue % 1) + 1) % 1; if (hue < 1 / 6) return m1 + (m2 - m1) * hue * 6; if (hue < 0.5) return m2; if (hue < 2 / 3) return m1 + (m2 - m1) * (2 / 3 - hue) * 6; return m1; }
    return [v(h + 1 / 3), v(h), v(h - 1 / 3)];
  }
  function paperPair4(t) {           // [LO, HI] of the 4D ramp at t
    var c = paperRamp(t), q = rgb2hls(c[0], c[1], c[2]), s = Math.max(q[2], 0.35);
    return [hls2rgb(q[0], 0.33, s), hls2rgb(q[0], 0.76, s)];
  }
  function paperHiddenOrder(D, hid) {
    hid = hid.slice().sort(function (a, b) { return a - b; });
    if (D <= 4 || hid.length < 2) return hid;
    if (hid.indexOf(1) >= 0 && hid[0] !== 1) hid = [1, hid[0] !== 1 ? hid[0] : hid[1]];
    if (hid.indexOf(2) >= 0 && hid[1] !== 2) hid = [hid[0] !== 2 ? hid[0] : hid[1], 2];
    return hid;
  }
  // LIHD.paperRGB(hs, k): hs = [h] (one hidden axis, the 4D ramp) or [hRed, hBlue] (5D), metres about
  // the node centroid; k = lighting 0..1 (0.5 = an unlit swatch)
  function paperRGB(hs, k) {
    k = k == null ? 0.5 : k;
    if (hs.length < 2) {
      var pr = paperPair4((hs[0] + 1) / 2);
      return [0, 1, 2].map(function (c) { return pr[0][c] + (pr[1][c] - pr[0][c]) * k; });
    }
    var r = clamp01((hs[0] + 1) / 2), b = clamp01((hs[1] + 1) / 2), base = [0.08 + 0.92 * r, 0.04, 0.08 + 0.92 * b];
    return base.map(function (v) { var lo = 0.5 * v, hi = v + (1 - v) * 0.35; return lo + (hi - lo) * k; });
  }
  var PAPER_PAL = { id: 'paper', n: 'paper', name: 'paper', note: 'the colouring of the paper\'s figures (SI7)',
    ramp: function (t) { return paperPair4(t).reduce(function (a, b) { return a.map(function (x, i) { return (x + b[i]) / 2; }); }); },
    wheel: function (a, r) { var u = r * Math.cos(a * 2 * Math.PI), v = r * Math.sin(a * 2 * Math.PI); return paperRGB([u, v], 0.6); } };
  var PAPER_FIT_PAL = { id: 'paper-fit', n: 'paper-fit', name: 'paper, fitted per body',
    note: 'the paper\'s colours, range fitted to each body (98th percentile of |h| per axis, whole run)',
    ramp: PAPER_PAL.ramp, wheel: PAPER_PAL.wheel };
  // per-axis symmetric range for 'paper-fit': the 98th percentile of |h| about the frame's node
  // centroid, over every node and frame of the run (fixed in time); cached on the pack
  function paperFitScale(pack) {
    if (pack._paperFit) return pack._paperFit;
    var N = pack.N, D = pack.D, F = pack.F, s = pack.scale, out = [], k, f, n;
    var stride = Math.max(1, Math.floor(F / 120));            // every few frames is plenty
    for (k = 0; k < D; k++) {
      var vals = [];
      for (f = 0; f < F; f += stride) {
        var o = f * N * D, m = 0;
        for (n = 0; n < N; n++) m += pack.pos[o + n * D + k];
        m /= N;
        for (n = 0; n < N; n++) vals.push(Math.abs(pack.pos[o + n * D + k] - m) * s);
      }
      vals.sort(function (a, b) { return a - b; });
      out.push(Math.max(0.05, vals[Math.floor((D >= 5 ? 0.8 : 0.98) * (vals.length - 1))]));   // refine 2: 5D at the 80th
    }
    pack._paperFit = out;
    return out;
  }
  function paperLUT() {             // 256 x 2: row 0 = LO, row 1 = HI of the 4D ramp
    var d = new Uint8Array(256 * 2 * 4);
    for (var x = 0; x < 256; x++) {
      var pr = paperPair4(x / 255);
      d.set([pr[0][0] * 255, pr[0][1] * 255, pr[0][2] * 255, 255], x * 4);
      d.set([pr[1][0] * 255, pr[1][1] * 255, pr[1][2] * 255, 255], (256 + x) * 4);
    }
    return d;
  }

  // Palette lookup texture data: 128 x 17 RGBA8; row 0 = ramp, rows 1..16 = wheel at radius 0..1
  var PAL_W = 128, PAL_H = 17;
  function paletteLUT(pal) {
    var P = getPalette(pal), d = new Uint8Array(PAL_W * PAL_H * 4), x, y, c;
    for (x = 0; x < PAL_W; x++) {
      c = safeRGB(P.ramp(x / (PAL_W - 1)));
      d.set([c[0] * 255, c[1] * 255, c[2] * 255, 255], x * 4);
    }
    for (y = 1; y < PAL_H; y++) for (x = 0; x < PAL_W; x++) {
      c = safeRGB(P.wheel((x + 0.5) / PAL_W, (y - 1) / (PAL_H - 2)));
      d.set([c[0] * 255, c[1] * 255, c[2] * 255, 255], (y * PAL_W + x) * 4);
    }
    return { id: P.id, data: d };
  }
  // One colour per node for the point cloud: from the node's rest position (frame 0, about the
  // centre of mass), through the palette's wheel: hue = angle in the first two principal
  // directions of the rest pose, wheel radius = distance in that plane, lighter/darker along the
  // third. Spatially coherent, the same in every view, fixed for the whole clip.
  function jacobiEig(A, n) {          // symmetric n x n (array of arrays) -> {vals, vecs (columns)}
    var a = A.map(function (r) { return r.slice(); }), v = [], i, j, k;
    for (i = 0; i < n; i++) { v.push([]); for (j = 0; j < n; j++) v[i].push(i === j ? 1 : 0); }
    for (var sweep = 0; sweep < 60; sweep++) {
      var off = 0;
      for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
      if (off < 1e-18) break;
      for (var p2 = 0; p2 < n; p2++) for (var q2 = p2 + 1; q2 < n; q2++) {
        if (Math.abs(a[p2][q2]) < 1e-15) continue;
        var th = (a[q2][q2] - a[p2][p2]) / (2 * a[p2][q2]);
        var t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1));
        var cs = 1 / Math.sqrt(t * t + 1), sn = t * cs;
        for (k = 0; k < n; k++) {
          var akp = a[k][p2], akq = a[k][q2];
          a[k][p2] = cs * akp - sn * akq; a[k][q2] = sn * akp + cs * akq;
        }
        for (k = 0; k < n; k++) {
          var apk = a[p2][k], aqk = a[q2][k];
          a[p2][k] = cs * apk - sn * aqk; a[q2][k] = sn * apk + cs * aqk;
        }
        for (k = 0; k < n; k++) {
          var vkp = v[k][p2], vkq = v[k][q2];
          v[k][p2] = cs * vkp - sn * vkq; v[k][q2] = sn * vkp + cs * vkq;
        }
      }
    }
    var vals = [];
    for (i = 0; i < n; i++) vals.push(a[i][i]);
    return { vals: vals, vecs: v };
  }
  function nodeColours(pack, pal) {
    var N = pack.N, D = pack.D, s = pack.scale, P = getPalette(pal), i, k, n;
    var X = new Float64Array(N * D), mean = new Float64Array(D);
    for (n = 0; n < N; n++) for (k = 0; k < D; k++) { X[n * D + k] = pack.pos[n * D + k] * s; mean[k] += X[n * D + k] / N; }
    for (n = 0; n < N; n++) for (k = 0; k < D; k++) X[n * D + k] -= mean[k];
    var C = [];
    for (i = 0; i < D; i++) { C.push([]); for (k = 0; k < D; k++) C[i].push(0); }
    for (n = 0; n < N; n++) for (i = 0; i < D; i++) for (k = 0; k < D; k++) C[i][k] += X[n * D + i] * X[n * D + k] / N;
    var E = jacobiEig(C, D), order = [];
    for (i = 0; i < D; i++) order.push(i);
    order.sort(function (a2, b2) { return E.vals[b2] - E.vals[a2]; });
    var comps = order.slice(0, Math.min(3, D)).map(function (ci) {
      var vec = [], big = 0;
      for (k = 0; k < D; k++) { vec.push(E.vecs[k][ci]); if (Math.abs(vec[k]) > Math.abs(vec[big])) big = k; }
      if (vec[big] < 0) vec = vec.map(function (x) { return -x; });   // fixed sign
      return vec;
    });
    var proj = comps.map(function () { return new Float64Array(N); }), mx = comps.map(function () { return 1e-9; });
    for (n = 0; n < N; n++) comps.forEach(function (vec, ci) {
      var t = 0; for (k = 0; k < D; k++) t += vec[k] * X[n * D + k];
      proj[ci][n] = t; mx[ci] = Math.max(mx[ci], Math.abs(t));
    });
    var out = new Float32Array(N * 3);
    for (n = 0; n < N; n++) {
      var a = proj[0][n] / mx[0], b = comps.length > 1 ? proj[1][n] / mx[1] : 0, c3 = comps.length > 2 ? proj[2][n] / mx[2] : 0;
      var ang = fract(Math.atan2(b, a) / (2 * Math.PI)), r = Math.min(1, Math.hypot(a, b));
      var col = safeRGB(P.wheel(ang, 0.7 + 0.3 * r));
      var m = c3 > 0 ? [1, 1, 1] : [0.08, 0.08, 0.1], f = Math.abs(c3) * (c3 > 0 ? 0.28 : 0.22);
      out[n * 3] = col[0] + (m[0] - col[0]) * f; out[n * 3 + 1] = col[1] + (m[1] - col[1]) * f; out[n * 3 + 2] = col[2] + (m[2] - col[2]) * f;
    }
    return out;
  }
  function drawWheelLegend(cv, o) {
    o = o || {};
    var labels = o.labels || ['', ''];
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var size = o.size || cv.clientWidth || 40;
    cv.width = Math.round(size * dpr); cv.height = Math.round(size * dpr);
    cv.style.width = size + 'px'; cv.style.height = size + 'px';
    var g = cv.getContext('2d'), W = cv.width, R = W * 0.34, cx = W * 0.42, cy = W * 0.58;
    var img = g.createImageData(W, W), d = img.data;
    for (var y = 0; y < W; y++) for (var x = 0; x < W; x++) {
      var u = (x + 0.5 - cx) / R, v = (cy - y - 0.5) / R, r = Math.hypot(u, v);
      if (r > 1) continue;
      var c = wheelRGB(u, v, o.palette), k = (y * W + x) * 4, a = Math.min(1, (1 - r) * R * 1.5);
      d[k] = c[0] * 255; d[k + 1] = c[1] * 255; d[k + 2] = c[2] * 255; d[k + 3] = 255 * a;
    }
    g.putImageData(img, 0, 0);
    g.fillStyle = '#191A1B';
    g.font = Math.round(9 * dpr) + 'px ui-monospace, Menlo, Consolas, monospace';
    g.textBaseline = 'middle'; g.textAlign = 'left';
    if (labels[0]) g.fillText(labels[0], cx + R + 2 * dpr, cy);
    g.textAlign = 'center'; g.textBaseline = 'bottom';
    if (labels[1]) g.fillText(labels[1], cx, cy - R - 1 * dpr);
    return cv;
  }

  // the paper's 5D key: a square, red channel along x, blue up
  function drawRBLegend(cv, o) {
    o = o || {};
    var labels = o.labels || ['', ''], dpr = Math.min(window.devicePixelRatio || 1, 2), size = o.size || 34;
    cv.width = Math.round(size * dpr); cv.height = Math.round(size * dpr);
    cv.style.width = size + 'px'; cv.style.height = size + 'px';
    var g = cv.getContext('2d'), W = cv.width, x0 = W * 0.12, y0 = W * 0.2, S = W * 0.6;
    var img = g.createImageData(W, W), d = img.data;
    for (var y = 0; y < W; y++) for (var x = 0; x < W; x++) {
      var u = (x - x0) / S, v = (y0 + S - y) / S;
      if (u < 0 || u > 1 || v < 0 || v > 1) continue;
      var c = paperRGB([2 * u - 1, 2 * v - 1], 0.6), k = (y * W + x) * 4;
      d[k] = c[0] * 255; d[k + 1] = c[1] * 255; d[k + 2] = c[2] * 255; d[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    g.fillStyle = '#191A1B'; g.font = Math.round(9 * dpr) + 'px ui-monospace, Menlo, Consolas, monospace';
    g.textAlign = 'left'; g.textBaseline = 'middle';
    if (labels[0]) g.fillText(labels[0], x0 + S + 2 * dpr, y0 + S * 0.8);
    g.textAlign = 'center'; g.textBaseline = 'bottom';
    if (labels[1]) g.fillText(labels[1], x0 + S * 0.2, y0 - 1 * dpr);
    return cv;
  }

  // -------------------------------------------------------------- shaders
  // Node program: positions are read from a float texture (one upload per frame,
  // shared by every panel); the panel picks its three axes by uniform. With
  // u_expand = 1 it draws non-indexed (3 vertices per triangle) so a triangle can
  // carry its cell's colour.
  var NODE_VS = '#version 300 es\n' +
    'precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D;\n' +
    'uniform sampler2D u_pos; uniform usampler2D u_tri; uniform usampler2D u_cell;\n' +
    'uniform int u_expand, u_slotTex, u_slot, u_mode, u_cax; uniform ivec3 u_axes; uniform ivec2 u_wax;\n' +
    'uniform vec2 u_clin; uniform vec4 u_wlin; uniform vec3 u_base; uniform sampler2D u_pal; uniform sampler2D u_ncol;\n' +
    'uniform mat4 u_view, u_proj; uniform float u_ptSize, u_vpH; uniform vec2 u_ptClamp;\n' +
    'uniform sampler2D u_paper; uniform ivec2 u_pax; uniform vec2 u_pcen; uniform vec2 u_pscl;\n' +
    'out vec3 v_vp; out vec3 v_col; out vec3 v_col2;\n' +
    'float fetchc(int node, int base, int a){ if (a < 0) return 0.0; int k = u_slot * u_slotTex + node * 4 + base + (a >> 2);\n' +
    '  vec4 t = texelFetch(u_pos, ivec2(k & 1023, k >> 10), 0); return t[a & 3]; }\n' +
    'vec3 ramp(float s){ s = clamp(s, 0.0, 1.0); return textureLod(u_pal, vec2((s * 127.0 + 0.5) / 128.0, 0.5 / 17.0), 0.0).rgb; }\n' +
    'vec3 hsl(float h, float s, float l){ vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);\n' +
    '  return l + s * min(l, 1.0 - l) * (2.0 * k - 1.0); }\n' +
    'vec3 wheel(float u, float v){ float r = smoothstep(0.12, 1.0, min(1.0, length(vec2(u, v)))); float h = fract(atan(v, u) / 6.28318530718);\n' +
    '  return textureLod(u_pal, vec2(h, (1.5 + r * 15.0) / 17.0), 0.0).rgb; }\n' +
    'vec3 cellc(float s){ s += 1.0; vec3 c = hsl(fract(0.5 + 0.8191725133961645 * s), 0.62 + 0.36 * fract(0.5 + 0.5497004779019703 * s),\n' +
    '  0.40 + 0.34 * fract(0.5 + 0.6710436067037893 * s)); return mix(vec3(0.6), c, 0.6); }\n' +
    'void main(){\n' +
    '  int node = gl_VertexID; int tri = 0;\n' +
    '  if (u_expand == 1) { int v = gl_VertexID; node = int(texelFetch(u_tri, ivec2(v & 4095, v >> 12), 0).r); tri = v / 3; }\n' +
    '  vec3 p = vec3(fetchc(node, 0, u_axes.x), fetchc(node, 0, u_axes.y), fetchc(node, 0, u_axes.z));\n' +
    '  vec3 c = u_base;\n' +
    '  if (u_mode == 1) c = ramp(fetchc(node, 2, u_cax) * u_clin.x + u_clin.y);\n' +
    '  else if (u_mode == 2) c = cellc(float(texelFetch(u_cell, ivec2(tri & 4095, tri >> 12), 0).r));\n' +
    '  else if (u_mode == 3) c = wheel(fetchc(node, 2, u_wax.x) * u_wlin.x + u_wlin.y, fetchc(node, 2, u_wax.y) * u_wlin.z + u_wlin.w);\n' +
    '  else if (u_mode == 4) c = texelFetch(u_ncol, ivec2(node & 1023, node >> 10), 0).rgb;\n' +
    '  vec3 c2 = c;\n' +
    '  if (u_mode == 5) {\n' +                                     // the paper: LO in v_col, HI in v_col2
    '    float t0 = clamp(((fetchc(node, 2, u_pax.x) - u_pcen.x) / u_pscl.x + 1.0) * 0.5, 0.0, 1.0);\n' +
    '    if (u_pax.y < 0) { float sx = (t0 * 255.0 + 0.5) / 256.0;\n' +
    '      c = textureLod(u_paper, vec2(sx, 0.25), 0.0).rgb; c2 = textureLod(u_paper, vec2(sx, 0.75), 0.0).rgb; }\n' +
    '    else { float t1 = clamp(((fetchc(node, 2, u_pax.y) - u_pcen.y) / u_pscl.y + 1.0) * 0.5, 0.0, 1.0);\n' +
    '      vec3 b = vec3(0.08 + 0.92 * t0, 0.04, 0.08 + 0.92 * t1); c = 0.5 * b; c2 = b + (1.0 - b) * 0.35; }\n' +
    '  }\n' +
    '  v_col = c; v_col2 = c2; vec4 vp = u_view * vec4(p, 1.0); v_vp = vp.xyz; gl_Position = u_proj * vp;\n' +
    '  gl_PointSize = u_ptSize > 0.0 ? clamp(u_ptSize * u_proj[1][1] * u_vpH * 0.5 / max(0.01, -vp.z), u_ptClamp.x, u_ptClamp.y) : 1.0;\n' +
    '}';
  // Fragment shaders: three small ones rather than one with branches (refine 1: the branched
  // shader cost about twice as much per pixel under software rendering, 1397 vs 706 ms a frame).
  var FS_HEAD = '#version 300 es\nprecision highp float;\n' +
    'in vec3 v_vp; in vec3 v_col; in vec3 v_col2; uniform float u_alpha; uniform int u_lit; uniform vec4 u_tint; out vec4 o;\n';
  var LIT_FS = FS_HEAD +                                          // plain lit surface (round 2's shader)
    'void main(){ vec3 c = v_col;\n' +
    '  if (u_lit == 1) { vec3 n = normalize(cross(dFdx(v_vp), dFdy(v_vp))); vec3 V = normalize(-v_vp);\n' +
    '    if (dot(n, V) < 0.0) n = -n; vec3 L = normalize(vec3(-0.35, 0.65, 0.68));\n' +
    '    float lam = max(dot(n, L), 0.0); float sp = pow(max(dot(reflect(-L, n), V), 0.0), 28.0);\n' +
    '    c = c * (0.56 + 0.50 * lam) + vec3(0.07) * sp; }\n' +
    '  c = mix(c, u_tint.rgb, u_tint.a); o = vec4(c * u_alpha, u_alpha); }';
  // the paper's lighting term: k = 0.10 + 0.70 key + 0.12 fill + 0.20 sky, colour = LO + (HI - LO) k
  var PAPERK = 'float paperK(vec3 n){ vec3 L = normalize(vec3(-0.35, 0.76, 0.55)); vec3 L2 = normalize(vec3(0.6, 0.3, 0.3));\n' +
    '  return clamp(0.10 + 0.70 * max(dot(n, L), 0.0) + 0.12 * max(dot(n, L2), 0.0) + 0.10 * (n.y + 1.0), 0.0, 1.0); }\n';
  var PAPER_FS = FS_HEAD + PAPERK +                               // the paper's colouring on a surface
    'void main(){ vec3 n = normalize(cross(dFdx(v_vp), dFdy(v_vp))); if (dot(n, -v_vp) < 0.0) n = -n;\n' +
    '  vec3 c = mix(v_col, v_col2, paperK(n)); o = vec4(c * u_alpha, u_alpha); }';
  var POINT_FS = FS_HEAD + PAPERK + 'uniform int u_paperLit;\n' + // round sprite, a small shaded ball with a dark rim
    'void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float d2 = dot(q, q); if (d2 > 1.0) discard;\n' +
    '  vec3 n = vec3(q.x, -q.y, sqrt(1.0 - d2)); vec3 L = normalize(vec3(-0.35, 0.65, 0.68)); float lam = max(dot(n, L), 0.0);\n' +
    '  vec3 c = u_paperLit == 1 ? mix(v_col, v_col2, paperK(n)) : v_col * (0.55 + 0.55 * lam) + vec3(0.10) * pow(lam, 24.0);\n' +
    '  c = mix(c, vec3(0.098, 0.102, 0.106), smoothstep(0.62, 0.95, d2) * 0.6); o = vec4(c * u_alpha, u_alpha); }';
  // Waymark lattice (owner 17 Dec, after his July viewers): tiny square dots on a 1 m lattice fixed
  // in space; a_w = 0 ordinary, 1 a 5 m plane (a touch stronger), 2 the start plane (red).
  var LAT_VS = '#version 300 es\n' +
    'in vec3 a_pos; in float a_w; uniform mat4 u_view, u_proj; uniform vec3 u_centre; uniform float u_fade;\n' +
    'uniform vec4 u_body; uniform float u_ptPx;\n' +             // body centre in view space (xyz) and its radius (w)
    'out float v_w; out float v_a;\n' +
    'void main(){ vec4 vp = u_view * vec4(a_pos, 1.0); gl_Position = u_proj * vp; v_w = a_w;\n' +
    '  float a = 1.0 - smoothstep(0.45 * u_fade, u_fade, distance(a_pos, u_centre));\n' +   // fade with distance from the body
    '  if (-vp.z < -u_body.z && length(vp.xy - u_body.xy) < u_body.w) a *= 0.15;\n' +      // and in front of it
    '  v_a = a; gl_PointSize = u_ptPx * (a_w > 0.5 ? 1.25 : 1.0); }';
  var LAT_FS = '#version 300 es\nprecision highp float;\n' +
    'in float v_w; in float v_a; uniform float u_alpha; out vec4 o;\n' +
    'void main(){ vec3 c = vec3(0.30, 0.31, 0.32);\n' +
    '  float a = u_alpha * v_a * (v_w > 0.5 ? 0.6 : 0.34); o = vec4(c * a, a); }';
  // waymark cubes for views without gravity (owner 17 Dec: "a visible blue cube every 5 m ... a 2D grid of
  // them, and also higher and lower layers"): solid shaded cubes on a 5 m lattice fixed in space, fading
  // with distance from the body (depth cue); a_k = 1 marks the start plane (accent colour)
  var CUBE_VS = '#version 300 es\n' +
    'in vec3 a_pos; in vec3 a_nrm; in float a_k; uniform mat4 u_view, u_proj; uniform vec3 u_centre; uniform float u_fade; uniform float u_bodyZ;\n' +
    'out float v_a; out float v_l; out float v_k;\n' +
    'void main(){ vec4 vp = u_view * vec4(a_pos, 1.0); gl_Position = u_proj * vp;\n' +
    '  vec3 n = normalize(mat3(u_view) * a_nrm); vec3 L = normalize(vec3(0.35, 0.65, 0.68));\n' +
    '  v_l = 0.42 + 0.58 * max(dot(n, L), 0.0); v_k = a_k;\n' +
    '  v_a = 1.0 - smoothstep(0.55 * u_fade, u_fade, distance(a_pos, u_centre));\n' +
    '  v_a *= smoothstep(0.35, 0.6, -vp.z / max(u_bodyZ, 1e-3)); }';   // cubes close to the camera (that would look big) fade out
  var CUBE_FS = '#version 300 es\nprecision highp float;\n' +
    'in float v_a; in float v_l; in float v_k; uniform vec3 u_col, u_col2; uniform float u_alpha; out vec4 o;\n' +
    'void main(){ vec3 c = mix(u_col, u_col2, v_k) * v_l; float a = u_alpha * v_a; if (a < 0.01) discard; o = vec4(c * a, a); }';
  // the point cloud: many small flat dots, the paper's colours (mid lighting), no outline
  var DOT_FS = FS_HEAD +
    'void main(){ vec3 c = mix(v_col, v_col2, 0.62); o = vec4(c * u_alpha, u_alpha); }';

  // hook program (geometry source): positions and colours as attributes
  var HOOK_VS = '#version 300 es\n' +
    'in vec3 a_pos; in float a_s; in vec3 a_rgb; uniform int u_mode; uniform vec3 u_base; uniform vec3 u_ramp[9];\n' +
    'uniform mat4 u_view, u_proj; out vec3 v_vp; out vec3 v_col; out vec3 v_col2;\n' +
    'vec3 ramp(float s){ s = clamp(s, 0.0, 1.0) * 8.0; int i = int(min(floor(s), 7.0)); return mix(u_ramp[i], u_ramp[i + 1], s - float(i)); }\n' +
    'vec3 hue(float h){ vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); return mix(vec3(0.68), k, 0.5); }\n' +
    'void main(){ v_col = u_mode == 0 ? u_base : (u_mode == 1 ? ramp(a_s) : (u_mode == 2 ? hue(a_s) : a_rgb)); v_col2 = v_col;\n' +
    '  vec4 vp = u_view * vec4(a_pos, 1.0); v_vp = vp.xyz; gl_Position = u_proj * vp; }';
  var LINE_VS = '#version 300 es\n' +
    'in vec3 a_pos; uniform mat4 u_view, u_proj; out vec3 v_wp;\n' +
    'void main(){ v_wp = a_pos; gl_Position = u_proj * u_view * vec4(a_pos, 1.0); }';
  var LINE_FS = '#version 300 es\nprecision highp float;\n' +
    'in vec3 v_wp; uniform vec4 u_col; uniform vec3 u_centre; uniform float u_fade;\n' +
    'out vec4 o;\n' +
    'void main(){ float a = u_col.a; if (u_fade > 0.0) a *= 1.0 - smoothstep(0.45 * u_fade, u_fade, distance(v_wp, u_centre));\n' +
    '  o = vec4(u_col.rgb * a, a); }';
  var SHADOW_VS = '#version 300 es\n' +
    'in vec3 a_pos; in vec2 a_uv; uniform mat4 u_view, u_proj; out vec2 v_uv;\n' +
    'void main(){ v_uv = a_uv; gl_Position = u_proj * u_view * vec4(a_pos, 1.0); }';
  var SHADOW_FS = '#version 300 es\nprecision highp float;\n' +
    'in vec2 v_uv; uniform float u_a; out vec4 o;\n' +
    'void main(){ float a = u_a * exp(-3.2 * dot(v_uv, v_uv)); o = vec4(vec3(0.06, 0.062, 0.066) * a, a); }';

  function compile(gl, vs, fs) {
    function sh(type, src) {
      var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    var p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) {
      var nm = gl.getActiveUniform(p, i).name.replace('[0]', '');
      u[nm] = gl.getUniformLocation(p, nm);
    }
    return { p: p, u: u, a: function (name) { return gl.getAttribLocation(p, name); } };
  }

  var RAMP_FLAT = new Float32Array(27);
  RAMP.forEach(function (h, i) { RAMP_FLAT.set(hexRGB(h), i * 3); });

  // --------------------------------------------------------------- viewer
  function createViewer(el, opts) {
    opts = opts || {};
    var controls = opts.controls || 'min';
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var listeners = {};
    var view = clone(DEFAULT_VIEW);
    if (opts.view) merge(view, opts.view);
    var userCamera = !!(opts.view && opts.view.camera);
    var homeCamera = clone(view.camera);
    var pack = null, gl = null, destroyed = false, raf = 0;
    var playing = false, time = view.start || 0, lastTs = 0;
    var onScreen = true, dirty = true, fullDirty = true, geomSource = null;
    var cleanups = [];
    var multi = !!(opts.panels && opts.panels.length);
    var host = opts.host || (multi ? el.parentNode : el);
    var preserve = multi || opts.preserve === true;

    var canvas = document.createElement('canvas');
    canvas.className = 'lihd-canvas';
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;' +
      (multi ? 'pointer-events:none;z-index:0;' : '');
    canvas.setAttribute('aria-label', 'Animated body; drag to turn the view');
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.insertBefore(canvas, host.firstChild);
    host.style.touchAction = controls === 'none' ? 'auto' : 'pan-y';

    // panels: index 0 = the main element
    var panels = [{ el: el, partial: {}, label: opts.label || null }];
    (opts.panels || []).forEach(function (p) {
      panels.push({ el: p.el, partial: clone(p.view || {}), label: p.label || null });
    });
    panels.forEach(function (p, i) {
      if (getComputedStyle(p.el).position === 'static') p.el.style.position = 'relative';
      if (i > 0 && controls !== 'none') p.el.style.touchAction = 'none';
      p.grid = null; p.gridKey = ''; p.gridCount = 0; p.pv = null; p.labelEl = null; p.legendKey = '';
    });

    var overlay = null;
    function showOverlay(on) {
      if (controls === 'none') return;
      if (on && !overlay) {
        overlay = document.createElement('button');
        overlay.type = 'button'; overlay.className = 'lihd-playover'; overlay.textContent = '▶ Play';
        overlay.addEventListener('click', function () { play(); });
        el.appendChild(overlay);
      }
      if (overlay) overlay.hidden = !on;
    }
    // one hint, the same on every viewer (round 3): quiet, fades after the first touch or ~6 s
    var hint = null;
    if (opts.hint !== false && controls !== 'none') {
      var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      hint = document.createElement('div');
      hint.className = 'lihd-hint';
      hint.setAttribute('aria-hidden', 'true');
      hint.textContent = typeof opts.hint === 'string' ? opts.hint
        : (coarse ? 'Drag to turn \u00b7 pinch to zoom' : 'Drag to turn \u00b7 scroll or pinch to zoom');
      hint.dataset.full = hint.textContent;
      el.appendChild(hint);
      var hideHint = function () { if (hint) hint.classList.add('lihd-hint-out'); };
      ['pointerdown', 'wheel'].forEach(function (t) { host.addEventListener(t, hideHint, { once: true, passive: true }); });
    }

    function emit(name, arg) {
      (listeners[name] || []).slice().forEach(function (fn) {
        try { fn(arg); } catch (e) { console.warn(e); }
      });
    }
    function on(name, fn) {
      (listeners[name] = listeners[name] || []).push(fn);
      return function () { listeners[name] = (listeners[name] || []).filter(function (f) { return f !== fn; }); };
    }

    // GL state
    var progNode, progSurf, progPaper, progPoint, progDot, progLat, progCube, progHook, progLine, progShadow, vao = {}, buf = {}, tex = {};
    var rel, world, texData = null, slotTex = 0, rowsPerSlot = 0, nSlots = 0;
    var baseRGB = hexRGB(opts.colour || '#31688e');

    function initGL() {
      gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true,
                                         preserveDrawingBuffer: preserve });
      if (!gl) throw new Error('WebGL 2 is not available in this browser.');
      progSurf = compile(gl, NODE_VS, LIT_FS);
      progPaper = compile(gl, NODE_VS, PAPER_FS);
      progPoint = compile(gl, NODE_VS, POINT_FS);
      progDot = compile(gl, NODE_VS, DOT_FS);
      progLat = compile(gl, LAT_VS, LAT_FS);
      progCube = compile(gl, CUBE_VS, CUBE_FS);
      vao.lat = {};
      progNode = progSurf;
      progHook = compile(gl, HOOK_VS, LIT_FS);
      progLine = compile(gl, LINE_VS, LINE_FS);
      progShadow = compile(gl, SHADOW_VS, SHADOW_FS);
      ['tris', 'edges', 'hookPos', 'hookS', 'hookRGB', 'hookIdx', 'shadow', 'mark'].forEach(function (k) { buf[k] = gl.createBuffer(); });
      vao.nodeTris = gl.createVertexArray(); vao.nodeEdges = gl.createVertexArray(); vao.empty = gl.createVertexArray();
      vao.hook = gl.createVertexArray(); gl.bindVertexArray(vao.hook);
      [['hookPos', 'a_pos', 3], ['hookS', 'a_s', 1], ['hookRGB', 'a_rgb', 3]].forEach(function (b) {
        var loc = progHook.a(b[1]); if (loc < 0) return;
        gl.bindBuffer(gl.ARRAY_BUFFER, buf[b[0]]);
        gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, b[2], gl.FLOAT, false, 0, 0);
      });
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf.hookIdx);
      gl.bindVertexArray(null);
      vao.mark = gl.createVertexArray(); gl.bindVertexArray(vao.mark);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf.mark);
      gl.enableVertexAttribArray(progLine.a('a_pos'));
      gl.vertexAttribPointer(progLine.a('a_pos'), 3, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      vao.shadow = gl.createVertexArray(); gl.bindVertexArray(vao.shadow);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf.shadow);
      gl.enableVertexAttribArray(progShadow.a('a_pos'));
      gl.vertexAttribPointer(progShadow.a('a_pos'), 3, gl.FLOAT, false, 20, 0);
      gl.enableVertexAttribArray(progShadow.a('a_uv'));
      gl.vertexAttribPointer(progShadow.a('a_uv'), 2, gl.FLOAT, false, 20, 12);
      gl.bindVertexArray(null);
      tex.pos = gl.createTexture(); tex.tri = gl.createTexture(); tex.cell = gl.createTexture();
      tex.pal = {}; tex.ncol = {};
      tex.paper = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex.paper);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, paperLUT());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    function gridVAO(p) {
      if (p.grid) return p.grid;
      var b = gl.createBuffer(), v = gl.createVertexArray();
      gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.enableVertexAttribArray(progLine.a('a_pos'));
      gl.vertexAttribPointer(progLine.a('a_pos'), 3, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      p.grid = { buf: b, vao: v };
      return p.grid;
    }
    function uintTex(t, data) {
      var W = 4096, rows = Math.max(1, Math.ceil(data.length / W)), d = new Uint32Array(W * rows);
      d.set(data);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, W, rows, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, d);
    }

    // palette lookup texture (cached per palette id) and node-colour texture for the point cloud
    function palTexture(palId) {
      var P = getPalette(palId);
      if (tex.pal[P.id]) return tex.pal[P.id];
      var L = paletteLUT(P.id), t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, PAL_W, PAL_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, L.data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      tex.pal[P.id] = t;
      return t;
    }
    var ncolCache = {};
    function nodeColourTexture(palId) {
      var P = getPalette(palId);
      if (tex.ncol[P.id]) return tex.ncol[P.id];
      var c = ncolCache[P.id] || (ncolCache[P.id] = nodeColours(pack, P.id));
      var rows = Math.max(1, Math.ceil(pack.N / 1024)), d = new Uint8Array(1024 * rows * 4);
      for (var n = 0; n < pack.N; n++) { d[n * 4] = c[n * 3] * 255; d[n * 4 + 1] = c[n * 3 + 1] * 255; d[n * 4 + 2] = c[n * 3 + 2] * 255; d[n * 4 + 3] = 255; }
      var t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1024, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      tex.ncol[P.id] = t;
      return t;
    }
    // point size: a little over half the mean spring length at rest
    var pointSize = 0;
    function restPointSize() {
      var D = pack.D, s = pack.scale, E = pack.edges, sum = 0, m = E.length / 2;
      for (var e = 0; e < m; e++) {
        var a = E[e * 2] * D, b = E[e * 2 + 1] * D, d2 = 0;
        for (var k = 0; k < D; k++) { var t = (pack.pos[a + k] - pack.pos[b + k]) * s; d2 += t * t; }
        sum += Math.sqrt(d2);
      }
      return m ? 0.8 * sum / m : 0.1 * pack.info.radius;
    }
    // ---- the point cloud (owner 17 Dec, as his July viewers' "point fog"): K points inside every
    // cell at fixed random barycentric weights (Dirichlet(1)), about 40,000 in all; each frame their
    // N-D positions go into a second position texture laid out like the node one, so the node
    // program projects and colours them exactly as it does nodes.
    var cloud = null;
    function buildCloud() {
      var D = pack.D, C = pack.cells.length / (D + 1), K = Math.max(1, Math.min(12, Math.round(18000 / C)));   // ~18,000 dots: enough to read as a cloud, cheap to update
      var S = C * K, cell = new Uint32Array(S), w = new Float32Array(S * (D + 1)), seed = 12345;
      function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed + 0.5) / 4294967296; }
      for (var s2 = 0; s2 < S; s2++) {
        cell[s2] = Math.floor(s2 / K);
        var tot = 0;
        for (var j = 0; j < D + 1; j++) { var e = -Math.log(rnd()); w[s2 * (D + 1) + j] = e; tot += e; }
        for (j = 0; j < D + 1; j++) w[s2 * (D + 1) + j] /= tot;
      }
      var rows = Math.ceil(S * 4 / 1024), t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      var data = new Float32Array(rows * 1024 * 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1024, rows, 0, gl.RGBA, gl.FLOAT, data);
      cloud = { S: S, K: K, cell: cell, w: w, rows: rows, tex: t, data: data, time: -1 };
    }
    function updateCloud() {
      if (!cloud) buildCloud();
      if (cloud.time === time) return;
      cloud.time = time;
      var D = pack.D, D1 = D + 1, S = cloud.S, cells = pack.cells, w = cloud.w, d = cloud.data, s2, j, k;
      for (s2 = 0; s2 < S; s2++) {
        var c0 = cloud.cell[s2] * D1, o = s2 * 16, wo = s2 * D1;
        for (k = 0; k < D; k++) { d[o + k] = 0; d[o + 8 + k] = 0; }
        for (j = 0; j < D1; j++) {
          var n = cells[c0 + j] * D, ww = w[wo + j];
          for (k = 0; k < D; k++) { d[o + k] += ww * world[n + k]; d[o + 8 + k] += ww * rel[n + k]; }
        }
      }
      gl.bindTexture(gl.TEXTURE_2D, cloud.tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1024, cloud.rows, gl.RGBA, gl.FLOAT, d);
    }

    function bindPanelTextures(pv) {
      var pal = pv._colour && pv._colour.palette;
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, palTexture(pal));
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, nodeColourTexture(pal));
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, tex.paper);
      gl.activeTexture(gl.TEXTURE0);
    }

    function uploadStatic() {
      var N = pack.N, D = pack.D;
      rel = new Float32Array(N * D); world = new Float32Array(N * D);
      gl.bindVertexArray(vao.nodeTris);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf.tris);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, pack.tris, gl.STATIC_DRAW);
      gl.bindVertexArray(vao.nodeEdges);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf.edges);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, pack.edges, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      uintTex(tex.tri, pack.tris);
      uintTex(tex.cell, pack.triCell);
      rowsPerSlot = Math.ceil(N * 4 / 1024); slotTex = rowsPerSlot * 1024;
      allocSlots(1);
      pointSize = restPointSize();
    }
    // the position texture: slot 0 = now, slots 1.. = ghost copies (3D option C)
    function allocSlots(n) {
      var old = texData;
      nSlots = n; texData = new Float32Array(slotTex * 4 * n);
      if (old) texData.set(old.subarray(0, Math.min(old.length, texData.length)));
      gl.bindTexture(gl.TEXTURE_2D, tex.pos);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1024, rowsPerSlot * n, 0, gl.RGBA, gl.FLOAT, texData);
    }
    function writeSlot(slot, W, Rl) {
      var N = pack.N, D = pack.D, o = slot * slotTex * 4;
      for (var n = 0; n < N; n++) {
        var b = o + n * 16, s = n * D;
        for (var a = 0; a < D; a++) { texData[b + a] = W[s + a]; texData[b + 8 + a] = Rl[s + a]; }
      }
    }
    function uploadSlot(slot) {
      gl.bindTexture(gl.TEXTURE_2D, tex.pos);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, slot * rowsPerSlot, 1024, rowsPerSlot, gl.RGBA, gl.FLOAT,
                       texData.subarray(slot * slotTex * 4, (slot + 1) * slotTex * 4));
    }

    function axesOf(v) {
      var D = pack ? pack.D : 3;
      var a = v.axes || (D === 2 ? [0, -1, 1] : (D === 3 ? [0, 1, 2] : [0, D - 2, D - 1]));
      return a.map(function (k) { k = k | 0; return k < 0 ? -1 : Math.min(D - 1, k); });
    }

    // positions at time t into (Rl before turn, W after turn); returns com
    var comNow = new Float64Array(8);
    function computeAt(t, Rl, W, comOut, v) {
      var N = pack.N, D = pack.D, F = pack.F, up = pack.up, s = pack.scale, pos = pack.pos;
      var tf = Math.max(0, Math.min(F - 1, t * pack.fps));
      var i0 = Math.floor(tf), a = tf - i0, i1 = Math.min(i0 + 1, F - 1), b = 1 - a;
      var o0 = i0 * N * D, o1 = i1 * N * D, k;
      for (k = 0; k < N * D; k++) Rl[k] = (pos[o0 + k] * b + pos[o1 + k] * a) * s;
      for (k = 0; k < D; k++) comOut[k] = pack.com[i0 * D + k] * b + pack.com[i1 * D + k] * a;
      var tp = v.turn || {}, ang = (tp.angle || 0) * Math.PI / 180;
      var pi = tp.plane ? tp.plane[0] : 0, pj = tp.plane ? tp.plane[1] : 1;
      var doTurn = ang !== 0 && pi !== pj && pi < D && pj < D;
      var c = Math.cos(ang), sn = Math.sin(ang);
      for (var n = 0; n < N; n++) {
        var o = n * D;
        for (k = 0; k < D; k++) W[o + k] = Rl[o + k] - (k === up ? comOut[up] : 0);
        if (doTurn) {
          var u = W[o + pi], w = W[o + pj];
          W[o + pi] = c * u - sn * w; W[o + pj] = sn * u + c * w;
        }
        for (k = 0; k < D; k++) W[o + k] += comOut[k];
      }
    }

    // ---- per-panel view
    function dropped(ax) {
      var out = [];
      for (var k = 0; k < pack.D; k++) if (ax.indexOf(k) < 0) out.push(k);
      return out;
    }
    function panelView(i) {
      var p = panels[i];
      if (p.pv) return p.pv;
      var v = clone(view);
      if (i > 0) {
        var part = clone(p.partial);
        if (!part.camera) delete part.camera;
        merge(v, part);
        v.camera = clone(camOf(i));        // every view has its own camera (owner 17 Dec)
        v.markers = 'markers' in p.partial ? p.partial.markers : view.markers;
      }
      v._axes = axesOf(v);
      var col = v.colour || { by: 'plain' };
      if (col.by === 'cell') col = { by: 'plain' };        // removed (owner 17 Dec)
      var palP = getPalette(col.palette || (v.colour && v.colour.palette));
      if (v.surface === 'points' && !(v.points && v.points.colour === 'view' && palP.id !== 'paper' && palP.id !== 'paper-fit')) {
        // the point cloud: view.points.colour = 'node' (one colour per node, default) | 'paper'
        // the point cloud is coloured the paper's way only (owner 17 Dec), except with points.colour 'view'
        // (owner 17 Dec, 4D ralker default): then the points take the view's own colouring (e.g. the wheel)
        // unless the paper palette is chosen
        col = { by: 'paper', palette: col.palette, fit: true };   // fitted per body: the +-1 m range is flat on some bodies
      } else if ((palP.id === 'paper' || palP.id === 'paper-fit') && /^(drop|axis|wheel|height)$/.test(col.by)) {
        // a colour wheel keeps its two axes in the paper's colouring (red/blue by those axes), so options A
        // (dropped axes) and B (wheel) still differ when the paper palette is the tab's default (17 Dec)
        col = { by: 'paper', palette: col.palette, fit: palP.id === 'paper-fit', wheelAxes: col.by === 'wheel' && col.axes ? col.axes.slice(0, 2) : null };
      }
      if (col.by === 'paper') {
        var dp = dropped(v._axes);
        var fitP = !!(col.fit || palP.id === 'paper-fit');
        col = col.wheelAxes ? { by: 'paper', axes: col.wheelAxes, palette: col.palette, fit: fitP }
            : (dp.length === 0 ? { by: 'plain' } : { by: 'paper', axes: paperHiddenOrder(pack.D, dp).slice(0, 2), palette: col.palette, fit: fitP });
      }
      if (col.by === 'drop') {
        var dr = dropped(v._axes);
        col = dr.length === 0 ? { by: 'plain' } : (dr.length === 1 ? { by: 'axis', axis: dr[0] } : { by: 'wheel', axes: [dr[0], dr[1]] });
      }
      col = clone(col);
      if (!col.palette && v.colour && v.colour.palette) col.palette = v.colour.palette;
      v._colour = col;
      p.pv = v;
      return v;
    }
    function invalidate() {
      panels.forEach(function (p) { p.pv = null; p.gridKey = ''; });
      fullDirty = true; dirty = true;
    }

    // colour uniforms for the node program
    function colourUniforms(col) {
      var u = progNode.u, D = pack.D, up = pack.up, rg = pack.info.range;
      var by = col.by || 'plain', mode = 0;
      if (by === 'axis' || by === 'height') {
        var ax = by === 'height' ? up : Math.max(0, Math.min(D - 1, col.axis | 0));
        var lo = rg[ax][0], span = (rg[ax][1] - rg[ax][0]) || 1;
        mode = 1; gl.uniform1i(u.u_cax, ax); gl.uniform2f(u.u_clin, 1 / span, -lo / span);
      } else if (by === 'cell') {
        mode = 2;
      } else if (by === 'node') {
        mode = 4;
      } else if (by === 'paper') {
        var pa = col.axes || [1];
        mode = 5;
        gl.uniform1i(u.u_paper, 5);
        gl.uniform2i(u.u_pax, pa[0], pa.length > 1 ? pa[1] : -1);
        gl.uniform2f(u.u_pcen, centroidRel[pa[0]] || 0, pa.length > 1 ? (centroidRel[pa[1]] || 0) : 0);
        var sc = col.fit ? paperFitScale(pack) : null;
        gl.uniform2f(u.u_pscl, sc ? sc[pa[0]] : 1, sc && pa.length > 1 ? sc[pa[1]] : 1);
      } else if (by === 'wheel') {
        var wa = (col.axes || [1, 2]).map(function (k) { return Math.max(0, Math.min(D - 1, k | 0)); });
        var lin = [];
        wa.forEach(function (k) {
          var c = 0, h;
          if (k === up) { c = comNow[up]; h = (rg[k][1] - rg[k][0]) / 2; }
          else h = Math.max(Math.abs(rg[k][0]), Math.abs(rg[k][1]));
          h = h || 1; lin.push(1 / h, -c / h);
        });
        mode = 3; gl.uniform2i(u.u_wax, wa[0], wa[1]); gl.uniform4f(u.u_wlin, lin[0], lin[1], lin[2], lin[3]);
      }
      gl.uniform1i(u.u_mode, mode);
      gl.uniform1i(u.u_paperLit, mode === 5 ? 1 : 0);
      return mode;
    }

    function updateGrid(p, ax, target, R) {
      var upSlot = ax.indexOf(pack.up);
      if (upSlot < 0) { p.gridCount = 0; return; }
      var g = gridVAO(p), h = pack.info.floor - 0.002, v = [], i, key;
      function pt(a, b2, c) { var w = [0, 0, 0]; w[pp] = a; w[qq] = b2; w[upSlot] = h + (c || 0); v.push(w[0], w[1], w[2]); }
      var pp = (upSlot + 1) % 3, qq = (upSlot + 2) % 3;
      if (pack.D === 2) {
        // 2D: one ground line along x with metre ticks hanging below it
        pp = ax.indexOf(0); qq = 3 - pp - upSlot;
        var span = 8 * R, c0 = Math.round(target[pp]);
        key = ['2d', c0, R].join(',');
        if (key === p.gridKey) return;
        p.gridKey = key;
        for (i = -Math.ceil(span); i < Math.ceil(span); i++) {
          pt(c0 + i, 0); pt(c0 + i + 1, 0);
          pt(c0 + i, 0); pt(c0 + i, 0, i % 5 === 0 ? -0.12 * R : -0.06 * R);
        }
      } else {
        var sp = 1, n = Math.ceil(5.5 * R / sp);
        var cp = Math.round(target[pp] / sp), cq = Math.round(target[qq] / sp);
        key = [upSlot, cp, cq, sp, n, pack.info.floor].join(',');
        if (key === p.gridKey) return;
        p.gridKey = key;
        // one segment per grid cell (16 Dec audit: long lines dropped under software GL)
        for (i = -n; i <= n; i++) {
          for (var j = -n; j < n; j++) {
            pt((cp + i) * sp, (cq + j) * sp); pt((cp + i) * sp, (cq + j + 1) * sp);
            pt((cp + j) * sp, (cq + i) * sp); pt((cp + j + 1) * sp, (cq + i) * sp);
          }
        }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
      p.gridCount = v.length / 3;
    }

    // ---- adaptive resolution and stats
    var resScale = 1, slowN = 0, fastN = 0, lastDrawTs = 0, frameNo = 0;
    var stats = { frameMs: 0, intervalMs: 0, panelsDrawn: 0, resScale: 1 };
    function adapt(ts) {
      if (lastDrawTs && playing) {
        var dt = ts - lastDrawTs;
        stats.intervalMs = stats.intervalMs ? stats.intervalMs * 0.9 + dt * 0.1 : dt;
        if (dt > 45) { slowN++; fastN = 0; } else if (dt < 22) { fastN++; slowN = 0; }
        // step down quickly (after 4 slow frames, or 2 very slow ones): drawing cost is mostly pixels
        if ((slowN > 4 || (slowN > 1 && dt > 150)) && resScale > 0.5) { resScale = Math.max(0.5, resScale * 0.75); slowN = 0; fullDirty = true; }
        if (fastN > 120 && resScale < 1) { resScale = Math.min(1, resScale * 1.15); fastN = 0; fullDirty = true; }
      }
      lastDrawTs = ts;
    }
    function resize() {
      var cssW = host.clientWidth, cssH = host.clientHeight;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      // keep the canvas under ~4.2 million pixels (tall multi-panel stages on retina screens)
      var cap = Math.sqrt(4.2e6 / Math.max(1, cssW * cssH));
      dpr = Math.min(dpr, Math.max(0.5, cap)) * resScale;
      var w = Math.max(1, Math.round(cssW * dpr)), h = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; fullDirty = true; }
    }

    // ---- labels and legends (DOM, inside each panel element)
    function updateLabel(i) {
      var p = panels[i];
      if (!p.label) { if (p.labelEl) p.labelEl.hidden = true; return; }
      var pv = panelView(i), col = pv._colour, key = p.label + '|' + JSON.stringify(col);
      if (key === p.legendKey) return;
      p.legendKey = key;
      if (!p.labelEl) {
        p.labelEl = document.createElement('div');
        p.labelEl.className = 'lihd-plabel';
        p.el.appendChild(p.labelEl);
      }
      p.labelEl.hidden = false;
      var txt = '<span class="lihd-plabel-t">' + p.label + '</span>', leg = '', title = '';
      if (col.by === 'axis' || col.by === 'height') {
        var a = col.by === 'height' ? pack.up : col.axis;
        leg = '<span class="lihd-legend-ramp"><b>' + AXN[a] + '</b><i style="background:' + rampCSS(col.palette) + '"></i></span>';
        title = 'colour: ' + AXN[a] + ' (low to high)';
      } else if (col.by === 'wheel') {
        leg = '<canvas class="lihd-legend-wheel" width="40" height="40"></canvas>';
        title = 'colour: wheel of ' + AXN[col.axes[0]] + ' and ' + AXN[col.axes[1]];
      } else if (col.by === 'paper' && col.axes && col.axes.length === 1) {
        var stops = [0, 0.25, 0.5, 0.75, 1].map(function (t) { var c3 = paperRGB([2 * t - 1], 0.6); return 'rgb(' + c3.map(function (x) { return Math.round(x * 255); }).join(',') + ')'; });
        leg = '<span class="lihd-legend-ramp"><b>' + AXN[col.axes[0]] + '</b><i style="background:linear-gradient(90deg,' + stops.join(',') + ')"></i></span>';
        title = col.fit ? 'colour as in the paper, range fitted to this body: ' + AXN[col.axes[0]] + ' within \u00b1' + paperFitScale(pack)[col.axes[0]].toFixed(2) + ' m of the centre'
                        : 'colour as in the paper: ' + AXN[col.axes[0]] + ', -1 m blue to +1 m red about the centre';
      } else if (col.by === 'paper' && col.axes) {
        leg = '<canvas class="lihd-legend-wheel lihd-legend-rb" width="34" height="34"></canvas>';
        title = 'colour as in the paper' + (col.fit ? ', range fitted to this body' : '') + ': ' + AXN[col.axes[0]] + ' red, ' + AXN[col.axes[1]] + ' blue';
      } else if (col.by === 'node') {
        leg = '<span class="lihd-legend-cell lihd-legend-node"><i></i><i></i><i></i>points</span>';
        title = 'colour: each point its own colour, the same in every view';
      } else if (false) {
        title = 'colour: each cell its own colour, the same in every view';
      }
      p.labelEl.innerHTML = txt + leg;
      p.labelEl.title = title;
      var cv = p.labelEl.querySelector('canvas');
      if (cv && col.by === 'paper') { drawRBLegend(cv, { labels: [AXN[col.axes[0]], AXN[col.axes[1]]], size: 28 }); cv = null; }
      if (cv) drawWheelLegend(cv, { labels: [AXN[col.axes[0]], AXN[col.axes[1]]], size: 28, palette: col.palette });
      var cells = p.labelEl.querySelectorAll('.lihd-legend-cell i'), nodeC = col.by === 'node' ? surfaceNodeRGB(col) : null;
      for (var k = 0; k < cells.length; k++) {
        var c = nodeC ? Array.prototype.slice.call(nodeC, ((k * 37) % pack.N) * 3, ((k * 37) % pack.N) * 3 + 3) : cellRGB(k * 7 + 3);
        cells[k].style.background = 'rgb(' + c.map(function (x) { return Math.round(x * 255); }).join(',') + ')';
      }
    }

    // ---- waymark DOM pieces: each panel has its own pool of labels and its own read-out
    function markLabel(p, k) {
      p.mlabels = p.mlabels || [];
      while (p.mlabels.length <= k) {
        var s = document.createElement('span'); s.className = 'lihd-mlabel'; s.hidden = true;
        host.appendChild(s); p.mlabels.push(s);
      }
      return p.mlabels[k];
    }
    function hideMarkDOM(p, from) {
      (p.mlabels || []).forEach(function (s, k) { if (k >= from) s.hidden = true; });
    }
    // place a label at screen point (x, y) unless it would sit within 44 px of one already placed
    function placeLabel(p, x, y, text, cls) {
      p.placed = p.placed || [];
      // keep clear of the body: its projected centre and radius are set per frame in drawPanel
      if (p.bodyPx && Math.hypot(x - p.bodyPx[0], y - p.bodyPx[1]) < p.bodyPx[2]) return;
      // keep clear of the view's own header strip (label, legend, wheel), the full width of its top
      if (p.label && p.rcT != null && y - p.rcT < 44) return;
      for (var k = 0; k < p.placed.length; k++) if (Math.hypot(x - p.placed[k][0], y - p.placed[k][1]) < 44) return;
      p.placed.push([x, y]);
      var s = markLabel(p, p.mUsed++);
      s.textContent = text; s.className = cls || 'lihd-mlabel';
      s.style.left = x + 'px'; s.style.top = y + 'px'; s.hidden = false;
    }
    var ghostKey = '', ghostTimes = [];
    function ensureGhosts(mk) {
      var every = mk.every || 1, key = every + '|' + pack.F;
      if (key === ghostKey) return;
      ghostKey = key; ghostTimes = [];
      for (var t = 0; t <= duration() + 1e-6; t += every) ghostTimes.push(t);
      allocSlots(1 + ghostTimes.length);
      var Rl = new Float32Array(pack.N * pack.D), W = new Float32Array(pack.N * pack.D), cm = new Float64Array(8);
      var v0 = { turn: { angle: 0 } };
      ghostTimes.forEach(function (t, k) { computeAt(t, Rl, W, cm, v0); writeSlot(k + 1, W, Rl); });
      gl.bindTexture(gl.TEXTURE_2D, tex.pos);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1024, rowsPerSlot * nSlots, gl.RGBA, gl.FLOAT, texData);
    }

    // panel rectangles in canvas pixels; null if off-screen or empty
    function panelRect(p, hr, sx, sy) {
      var r = p.el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return null;
      if (r.bottom < 0 || r.top > (window.innerHeight || 1e9) || r.right < 0 || r.left > (window.innerWidth || 1e9)) return null;
      var x = Math.round((r.left - hr.left) * sx), y = Math.round((r.top - hr.top) * sy);
      var w = Math.round(r.width * sx), h = Math.round(r.height * sy);
      return { x: x, y: canvas.height - y - h, w: w, h: h,
               cssL: r.left - hr.left, cssT: r.top - hr.top, cssW: r.width, cssH: r.height };
    }

    function quad(arr, ax, upSlot, h, x1, y1, x2, y2, wd) {
      // a thin quad on the floor from (x1,y1) to (x2,y2) in (travel, lateral) coordinates
      var dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy) || 1, nx = -dy / l * wd / 2, ny = dx / l * wd / 2;
      var sx = ax.indexOf(0), sl = 3 - sx - upSlot;
      function P(a, b) { var w = [0, 0, 0]; w[sx] = a; w[sl] = b; w[upSlot] = h; arr.push(w[0], w[1], w[2]); }
      P(x1 + nx, y1 + ny); P(x1 - nx, y1 - ny); P(x2 + nx, y2 + ny);
      P(x2 + nx, y2 + ny); P(x1 - nx, y1 - ny); P(x2 - nx, y2 - ny);
    }

    // Waymarks (round 3): the same distances along x in every view.
    //  up drawn  -> floor: start line, ruler with 1 m ticks, posts labelled every 5 m (3D A style);
    //               2D: posts on the ground line every 5 m and a red start post.
    //  up dropped-> plan rungs: a start line and lines across x every 1 m, stronger and labelled
    //               every 5 m, in the plane below the body.
    //  x dropped -> a small read-out "34 m from start" in the panel.
    function drawMarkers(p, i, pv, ax, V, P, rc, centre, fade, R, cam) {
      var mk = pv.markers, upSlot = ax.indexOf(pack.up), sx = ax.indexOf(0), D = pack.D;
      var dx = comNow[0] - pack.com[0];
      if (!mk && sx < 0 && multi) mk = { style: 'lattice' };     // a view without x always gets its distance read-out
      if (!mk || (mk.style === 'ghosts' && i > 0)) { hideMarkDOM(p, p.mUsed); if (p.readout) p.readout.hidden = true; return; }
      if (sx < 0) {
        // travel is not drawn: the lattice would not move, so a small read-out instead
        hideMarkDOM(p, p.mUsed);
        if (!p.readout) { p.readout = document.createElement('div'); p.readout.className = 'lihd-readout lihd-readout-small'; p.el.appendChild(p.readout); }
        p.readout.innerHTML = Math.max(0, dx).toFixed(1) + ' m <span>from start</span>';
        p.readout.hidden = false;
        p.marksDrawn = 1;
        return;
      }
      if (p.readout) p.readout.hidden = true;
      if (upSlot < 0) { hideMarkDOM(p, p.mUsed); return; }    // cubes, drawn before the body (drawCubeLattice)
      // views with gravity (owner 17 Dec: "your old viewer had really nice posts ... add them back same blue
      // colour not overpowering"): the posts of the round-3 02:37 build, floor grid kept, no dot lattice
      drawPosts(p, i, mk, ax, V, P, rc, centre, fade, R, cam);
    }

    // Waymarks, one style for every view (owner 17 Dec, "small little cubes that formed a cubic
    // matrix in 3D", as in his July viewers): tiny square dots on a 1 m lattice fixed in space,
    // which the body moves through. Every 5th plane along x is a touch stronger and labelled
    // ("5 m", "10 m"); the start plane is red. With a floor, the lattice sits on and above it;
    // without one, it surrounds the path of the centre of mass. Drawn with gl.POINTS; the
    // buffer is rebuilt only when the window along x moves by a metre.
    // Waymarks (refine 2): a regular block of small dots on a 1 m lattice fixed in space, a few
    // cells either side of the body across travel and a band along it, fading with distance from
    // the body; the body moves through it. Every 5th plane along x is a touch stronger and
    // labelled ("5 m"); the start is one faint outline and a "start" label. With a floor the
    // dots lie on the floor at 1 m. Rebuilt only when the body crosses a lattice cell.
    function drawLattice(p, i, mk, ax, V, P, rc, centre, R, fade) {
      var D = pack.D, upSlot = ax.indexOf(pack.up), sx = ax.indexOf(0), small = i > 0;
      // views without gravity (owner 17 Dec): dots only - no emphasised planes, no start plane, no labels;
      // a coarser 2 m lattice in small views so the drift still reads at that size
      var free = upSlot < 0, step = free && small ? 2 : 1;
      var x0 = pack.com[0], cx = comNow[0], band = free ? 7 : (small ? 4 : 6), cross = small ? (free ? 2 : 1) : 2;
      var oth = [0, 1, 2].filter(function (k) { return k !== sx; });
      var bc = oth.map(function (sl) { var a = ax[sl]; return a < 0 ? 0 : step * Math.round(worldCentroid[a] / step); });
      var xa = Math.floor(cx - x0) - band, xb = Math.ceil(cx - x0) + band;
      var key = ax.join(',') + '|' + xa + '|' + bc.join(',') + '|' + (small ? 1 : 0);
      var L = p.lat;
      if (!L || L.key !== key) {
        var ranges = oth.map(function (sl, k2) {
          var a = ax[sl];
          if (a < 0) return [0.3 * R, 0.3 * R];                                   // 2D: one plane just behind the body
          if (a === pack.up) return [pack.info.floor + 0.01, pack.info.floor + 0.01]; // floor views: dots on the floor
          var c = (cross + (upSlot >= 0 ? 1 : 0)) * step;                            // a little wider on the floor
          return [bc[k2] - c, bc[k2] + c];
        });
        var pos = [], wt = [];
        for (var m = Math.max(0, xa); m <= xb; m++) {
          if (m % step) continue;
          var w0 = !free && m % 5 === 0 ? 1 : 0;
          for (var u = ranges[0][0]; u <= ranges[0][1] + 1e-6; u += step) {
            for (var v2 = ranges[1][0]; v2 <= ranges[1][1] + 1e-6; v2 += step) {
              var q = [0, 0, 0]; q[sx] = x0 + m; q[oth[0]] = u; q[oth[1]] = v2;
              pos.push(q[0], q[1], q[2]); wt.push(w0);
            }
          }
        }
        // the start: one faint outline of the block's cross-section at x = start
        var st = [];
        if (!free && xa <= 0 && xb >= 0) {
          var r0 = ranges[0], r1 = ranges[1], cor = [[r0[0], r1[0]], [r0[1], r1[0]], [r0[1], r1[1]], [r0[0], r1[1]]];
          if (r1[0] === r1[1]) cor = [[r0[0] - 0.5, r1[0]], [r0[1] + 0.5, r1[0]]];               // on the floor: a line across
          else if (r0[0] === r0[1]) cor = [[r0[0], r1[0] - 0.5], [r0[0], r1[1] + 0.5]];
          for (var k = 0; k < cor.length; k++) {
            var e1 = cor[k], e2 = cor[(k + 1) % cor.length];
            if (cor.length === 2 && k === 1) break;
            var qa = [0, 0, 0], qb = [0, 0, 0];
            qa[sx] = qb[sx] = x0; qa[oth[0]] = e1[0]; qa[oth[1]] = e1[1]; qb[oth[0]] = e2[0]; qb[oth[1]] = e2[1];
            st.push(qa[0], qa[1], qa[2], qb[0], qb[1], qb[2]);
          }
        }
        if (!L) {
          L = p.lat = { vao: gl.createVertexArray(), pb: gl.createBuffer(), wb: gl.createBuffer() };
          gl.bindVertexArray(L.vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, L.pb); gl.enableVertexAttribArray(progLat.a('a_pos'));
          gl.vertexAttribPointer(progLat.a('a_pos'), 3, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, L.wb); gl.enableVertexAttribArray(progLat.a('a_w'));
          gl.vertexAttribPointer(progLat.a('a_w'), 1, gl.FLOAT, false, 0, 0);
          gl.bindVertexArray(null);
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, L.pb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, L.wb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(wt), gl.STATIC_DRAW);
        L.key = key; L.count = wt.length; L.ranges = ranges; L.oth = oth; L.start = new Float32Array(st);
      }
      // labels at the 5 m planes and the start, at the block's far upper edge (never over the body)
      // labels: floor views every 5 m (and the start); views without gravity none by default, or a
      // sparse one along the travel line every markers.spaceLabels metres (e.g. 20)
      var lstep = free ? (mk.spaceLabels || 0) : 5;
      for (var m2 = Math.max(0, xa); lstep && m2 <= xb; m2++) {
        if (m2 % lstep !== 0 || (free && m2 === 0)) continue;
        var lq = [0, 0, 0]; lq[sx] = x0 + m2;
        L.oth.forEach(function (sl, k3) { var rg2 = L.ranges[k3]; lq[sl] = ax[sl] === pack.up ? rg2[0] : (free ? bc[k3] : rg2[1]); });
        var pq = project(P, V, lq);
        if (pq[2] > 0 && Math.abs(pq[0]) < 0.95 && Math.abs(pq[1]) < 0.93) {
          placeLabel(p, rc.cssL + (pq[0] * 0.5 + 0.5) * rc.cssW, rc.cssT + (0.5 - pq[1] * 0.5) * rc.cssH,
                     m2 === 0 ? 'start' : m2 + ' m', small ? 'lihd-mlabel lihd-mlabel-small lihd-mlabel-light' : 'lihd-mlabel lihd-mlabel-light');
        }
      }
      hideMarkDOM(p, p.mUsed);
      var bcw = ax.map(function (k) { return k < 0 ? 0 : worldCentroid[k]; });
      if (upSlot >= 0) bcw[upSlot] = pack.info.floor;
      gl.useProgram(progLat.p);
      gl.uniformMatrix4fv(progLat.u.u_view, false, V);
      gl.uniformMatrix4fv(progLat.u.u_proj, false, P);
      gl.uniform3fv(progLat.u.u_centre, bcw);
      gl.uniform1f(progLat.u.u_fade, free ? (small ? 7 : 6.5) : (small ? 3.6 : 5.5) + 1);
      var bvp = p.bodyVP || [0, 0, -1e6];
      gl.uniform4f(progLat.u.u_body, bvp[0], bvp[1], bvp[2], 0.6 * R);
      gl.uniform1f(progLat.u.u_alpha, (mk.style === 'ghosts' ? 0.6 : 1) * (free ? 1.9 : 1) * (small ? 0.9 : 1));
      gl.uniform1f(progLat.u.u_ptPx, free ? 3.0 : 2.0);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(false);
      gl.bindVertexArray(L.vao);
      gl.drawArrays(gl.POINTS, 0, L.count);
      if (L.start.length) {
        gl.useProgram(progLine.p);
        gl.uniformMatrix4fv(progLine.u.u_view, false, V);
        gl.uniformMatrix4fv(progLine.u.u_proj, false, P);
        gl.uniform1f(progLine.u.u_fade, 0);
        gl.uniform4f(progLine.u.u_col, INK[0], INK[1], INK[2], 0.35);
        gl.bindVertexArray(vao.mark);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf.mark);
        gl.bufferData(gl.ARRAY_BUFFER, L.start, gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.LINES, 0, L.start.length / 3);
      }
      gl.bindVertexArray(null);
      p.marksDrawn = L.count;
      p.latInfo = { lattice: true, planes: 0, step: step, labels: lstep };
    }

    // Distance posts (views with gravity), reproduced from historical/lihd-viewer_17Dec_0237_before_refine1.js
    // (drawMarkers, style 'posts', the look before the dot lattice): every 5 m a thin upright post on the
    // floor, 0.045 R wide and 0.42 R tall, standing on a line 1 R behind the body (on the far side from the
    // camera), labelled "5 m", "10 m" ... at its top; the start is the red line across the lane, as before.
    // 2D: posts every 5 m just behind the body's plane, a red start post, labels under the ground line.
    // Colour: the cubes' blue, partly transparent (POST_ALPHA), so the body and the floor grid stay dominant.
    // Left out from the old look: the ink ruler line and the 1 m ticks (the floor grid now shows metres).
    var POST_ALPHA = 0.55;
    function drawPosts(p, i, mk, ax, V, P, rc, centre, fade, R, cam) {
      var upSlot = ax.indexOf(pack.up), sx = ax.indexOf(0), hs = upSlot, sl = 3 - sx - hs, D = pack.D, small = i > 0;
      var latAxis = ax[sl], x0 = pack.com[0], y0 = latAxis >= 0 ? pack.com[latAxis] : 0, cx = comNow[0];
      var h = pack.info.floor + 0.004, every = 5, lane = 1.1 * R;
      var lo = Math.max(x0, cx - 7 * R), hi = cx + 7 * R, red = [], blue = [];
      function at(x, y, up) { var w = [0, 0, 0]; w[sx] = x; w[sl] = y; w[hs] = up; return w; }
      function lab(w3, text) {
        var q = project(P, V, w3);
        if (q[2] > 0 && Math.abs(q[0]) < 0.95 && Math.abs(q[1]) < 0.93) {
          placeLabel(p, rc.cssL + (q[0] * 0.5 + 0.5) * rc.cssW, rc.cssT + (0.5 - q[1] * 0.5) * rc.cssH, text,
                     small ? 'lihd-mlabel lihd-mlabel-small' : 'lihd-mlabel');
        }
      }
      function post(arr, x, y, wd, ht) {
        var a = at(x - wd / 2, y, h), b = at(x + wd / 2, y, h), a2 = at(x - wd / 2, y, h + ht), b2 = at(x + wd / 2, y, h + ht);
        arr.push.apply(arr, a.concat(b, a2, a2, b, b2));
      }
      var az = ((cam && cam.az) || 0) * Math.PI / 180;
      if (D === 2) {
        var behind = (Math.cos(az) >= 0 ? 1 : -1) * 0.3 * R;
        post(red, x0, behind, 0.03 * R, 0.5 * R);
        for (var m2 = Math.ceil((lo - x0) / every); x0 + m2 * every <= hi; m2++) {
          if (m2 <= 0) continue;
          post(blue, x0 + m2 * every, behind, 0.022 * R, 0.42 * R);
          lab(at(x0 + m2 * every, 0, h - 0.2 * R), Math.round(m2 * every) + ' m');
        }
      } else {
        var near = Math.cos(az) >= 0 ? -1 : 1, yr = y0 - near * 1.0 * R;
        quad(red, ax, hs, h + 0.001, x0, y0 - lane, x0, y0 + lane, 0.06 * R);            // start line
        for (var m = Math.ceil((lo - x0) / every); mk.style === 'posts' && x0 + m * every <= hi; m++) {   // 3D C (copies): start line only, as before
          if (m <= 0) continue;
          var xm = x0 + m * every;
          post(blue, xm, yr, 0.045 * R, 0.42 * R);
          lab(at(xm, yr, h + 0.55 * R), Math.round(m * every) + ' m');
        }
      }
      hideMarkDOM(p, p.mUsed);
      p.marksDrawn = (red.length + blue.length) / 18;
      p.latInfo = { lattice: false, posts: true, step: every, labels: every };
      gl.useProgram(progLine.p);
      gl.uniformMatrix4fv(progLine.u.u_view, false, V);
      gl.uniformMatrix4fv(progLine.u.u_proj, false, P);
      gl.uniform3fv(progLine.u.u_centre, centre);
      gl.uniform1f(progLine.u.u_fade, fade);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(false);
      gl.bindVertexArray(vao.mark);
      [[blue, CUBE_BLUE, POST_ALPHA], [red, ACCENT, 0.85]].forEach(function (g) {
        if (!g[0].length) return;
        gl.bindBuffer(gl.ARRAY_BUFFER, buf.mark);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g[0]), gl.DYNAMIC_DRAW);
        gl.uniform4f(progLine.u.u_col, g[1][0], g[1][1], g[1][2], g[2]);
        gl.drawArrays(gl.TRIANGLES, 0, g[0].length / 3);
      });
      gl.bindVertexArray(null);
    }

    // Waymark cubes (views without gravity, owner 17 Dec, replacing the small dots there): solid blue
    // cubes on a 5 m lattice fixed in space along all three drawn axes - a 2D grid in each layer, with
    // layers above and below. Across travel the lattice is offset by half a cell from the start position
    // of the centre of mass, so the body travels between cubes. Four layers across each axis around the
    // body, x from 15 m behind to 15 m ahead; rebuilt only when the body enters a new cell. The start
    // plane's cubes are red; "start", "5 m", "10 m" ... label one line of cubes. Drawn BEFORE the body
    // and the depth buffer is then cleared, so the body is always in front of them.
    var CUBE_STEP = 5, CUBE_BLUE = [0.231, 0.298, 0.753];      // #3b4cc0, the blue of the paper's colour ramp
    // CUBE_EDGE_M: the edge length of every waymark cube, in metres; the one number to change their size.
    // 17 Dec: 0.44-0.84 m (0.32 body radii) -> owner "the cubes are too big now" -> about a third: 0.20 m.
    var CUBE_EDGE_M = 0.20;
    function cubeMarkers(pv, i) { var mk = pv.markers; return !!mk && !(mk.style === 'ghosts' && i > 0); }
    function drawCubeLattice(p, i, ax, V, P, rc, R) {
      var sx = ax.indexOf(0), small = i > 0, S = CUBE_STEP;
      var oth = [0, 1, 2].filter(function (k) { return k !== sx; });
      var x0 = pack.com[0], cx = comNow[0];
      var ma = Math.floor((cx - x0) / S) - 3, mb = Math.ceil((cx - x0) / S) + 3;
      var org = oth.map(function (sl) { var a = ax[sl]; return a < 0 ? 0 : pack.com[a] + 0.5 * S; });   // lattice origin across travel
      var jc = oth.map(function (sl, k) { var a = ax[sl]; return a < 0 ? 0 : Math.round((worldCentroid[a] - org[k]) / S); });
      var key = ax.join(',') + '|' + ma + '|' + jc.join(',') + '|' + CUBE_EDGE_M;
      var C = p.cubes, h = 0.5 * CUBE_EDGE_M;                                  // half the cube's edge
      if (!C || C.key !== key) {
        var tri = [], edg = [], lab = [], cen3 = [];
        var F6 = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]];
        var jr = oth.map(function (sl, k) { return ax[sl] < 0 ? [0, 0] : [jc[k] - 2, jc[k] + 1]; });
        for (var m = ma; m <= mb; m++) {
          for (var j0 = jr[0][0]; j0 <= jr[0][1]; j0++) {
            for (var j1 = jr[1][0]; j1 <= jr[1][1]; j1++) {
              var c = [0, 0, 0];
              c[sx] = x0 + m * S;
              c[oth[0]] = ax[oth[0]] < 0 ? 0 : org[0] + j0 * S;
              c[oth[1]] = ax[oth[1]] < 0 ? 0 : org[1] + j1 * S;
              var kk = m === 0 ? 1 : 0;
              cen3.push(c[0], c[1], c[2]);
              F6.forEach(function (f) {                       // two triangles per face, outward normal
                var a = f[0], sg = f[1], b = (a + 1) % 3, d = (a + 2) % 3, q = [];
                [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (uv) {
                  var v = c.slice(); v[a] += sg * h; v[b] += uv[0] * h; v[d] += uv[1] * h * sg; q.push(v);
                });
                var nrm = [0, 0, 0]; nrm[a] = sg;
                [0, 1, 2, 0, 2, 3].forEach(function (t) { tri.push(q[t][0], q[t][1], q[t][2], nrm[0], nrm[1], nrm[2], kk); });
              });
              for (var e = 0; e < 12; e++) {                  // the 12 edges, slightly darker, so it reads as a cube
                var ea = e >> 2, s1 = (e & 1) ? 1 : -1, s2 = (e & 2) ? 1 : -1, eb = (ea + 1) % 3, ec = (ea + 2) % 3;
                var v1 = c.slice(), v2 = c.slice();
                v1[ea] -= h; v2[ea] += h; v1[eb] += s1 * h; v2[eb] += s1 * h; v1[ec] += s2 * h; v2[ec] += s2 * h;
                edg.push(v1[0], v1[1], v1[2], v2[0], v2[1], v2[2]);
              }
              // labels on one line of cubes: the one nearest the body's start line, on its far upper side
              if (m >= 0 && j0 === 0 && j1 === 0) lab.push([c.slice(), m]);
            }
          }
        }
        if (!C) {
          C = p.cubes = { vao: gl.createVertexArray(), vb: gl.createBuffer() };
          gl.bindVertexArray(C.vao); gl.bindBuffer(gl.ARRAY_BUFFER, C.vb);
          var aP = progCube.a('a_pos'), aN = progCube.a('a_nrm'), aK = progCube.a('a_k');
          gl.enableVertexAttribArray(aP); gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 28, 0);
          gl.enableVertexAttribArray(aN); gl.vertexAttribPointer(aN, 3, gl.FLOAT, false, 28, 12);
          gl.enableVertexAttribArray(aK); gl.vertexAttribPointer(aK, 1, gl.FLOAT, false, 28, 24);
          gl.bindVertexArray(null);
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, C.vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(tri), gl.STATIC_DRAW);
        C.key = key; C.count = tri.length / 7; C.edges = new Float32Array(edg); C.labels = lab; C.centres = cen3;
      }
      var cen = ax.map(function (k) { return k < 0 ? 0 : worldCentroid[k]; });
      var fadeD = 2.4 * S;                                       // full strength within ~6.6 m of the body, gone by 12 m
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
      gl.useProgram(progCube.p);
      gl.uniformMatrix4fv(progCube.u.u_view, false, V);
      gl.uniformMatrix4fv(progCube.u.u_proj, false, P);
      gl.uniform3fv(progCube.u.u_centre, cen);
      gl.uniform1f(progCube.u.u_fade, fadeD);
      gl.uniform1f(progCube.u.u_bodyZ, p.bodyVP ? Math.max(0.1, -p.bodyVP[2]) : 1e6);
      gl.uniform3fv(progCube.u.u_col, CUBE_BLUE);
      gl.uniform3fv(progCube.u.u_col2, ACCENT);
      gl.uniform1f(progCube.u.u_alpha, 0.92);
      gl.bindVertexArray(C.vao);
      gl.drawArrays(gl.TRIANGLES, 0, C.count);
      gl.useProgram(progLine.p);
      gl.uniformMatrix4fv(progLine.u.u_view, false, V);
      gl.uniformMatrix4fv(progLine.u.u_proj, false, P);
      gl.uniform3fv(progLine.u.u_centre, cen);
      gl.uniform1f(progLine.u.u_fade, fadeD);
      gl.uniform4f(progLine.u.u_col, CUBE_BLUE[0] * 0.45, CUBE_BLUE[1] * 0.45, CUBE_BLUE[2] * 0.45, 0.8);
      gl.bindVertexArray(vao.mark);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf.mark);
      // edges only for cubes that are not close to the camera (their faces fade there, see CUBE_VS)
      var bz = p.bodyVP ? Math.max(0.1, -p.bodyVP[2]) : 1e6, keep = [];
      for (var q2 = 0; q2 < C.centres.length / 3; q2++) {
        var zc = -(V[2] * C.centres[3 * q2] + V[6] * C.centres[3 * q2 + 1] + V[10] * C.centres[3 * q2 + 2] + V[14]);
        if (zc > 0.5 * bz) keep.push(C.edges.subarray(q2 * 72, q2 * 72 + 72));
      }
      var ed = new Float32Array(keep.length * 72);
      keep.forEach(function (e, k) { ed.set(e, k * 72); });
      gl.bufferData(gl.ARRAY_BUFFER, ed, gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.LINES, 0, ed.length / 3);
      gl.bindVertexArray(null);
      // labels just beside the labelled cubes (10 px mono, also in small views)
      C.labels.forEach(function (l) {
        var w = l[0].slice(); w[oth[1]] += 2.2 * h;
        var d0 = Math.hypot(w[0] - cen[0], w[1] - cen[1], w[2] - cen[2]);
        if (d0 > 0.75 * fadeD) return;
        var q = project(P, V, w);
        if (q[2] > 0 && Math.abs(q[0]) < 0.95 && Math.abs(q[1]) < 0.93) {
          placeLabel(p, rc.cssL + (q[0] * 0.5 + 0.5) * rc.cssW, rc.cssT + (0.5 - q[1] * 0.5) * rc.cssH,
                     l[1] === 0 ? 'start' : l[1] * S + ' m', 'lihd-mlabel');
        }
      });
      p.marksDrawn = C.count / 36;
      p.latInfo = { lattice: false, cubes: true, step: S, labels: S };
    }

    // Waymarks in space (views without the up axis, owner 17 Dec): every 5 m along x a marker
    // centred on the path of the centre of mass, a little larger than the body, which the body
    // passes through; a red one at the start; a faint line along the path.
    //   W1 rings | W2 square frames | W3 beads (small crosses every 1 m, larger every 5 m).
    // view.markers.space = 'rings' | 'frames' | 'beads'; ?way=1|2|3 overrides.
    var WAY = (function () { try { return new URLSearchParams(location.search).get('way'); } catch (e) { return null; } })();
    function spaceStyle(mk) {
      var w = { '1': 'rings', '2': 'frames', '3': 'beads' }[WAY] || WAY;
      return /^(rings|frames|beads)$/.test(w || '') ? w : (mk.space || 'rings');
    }
    function pathAtX(xk, out) {          // com on every axis where the centre of mass crosses x = xk
      var D = pack.D, F = pack.F, com = pack.com;
      for (var f = 1; f < F; f++) {
        var a = com[(f - 1) * D], b = com[f * D];
        if ((a - xk) * (b - xk) <= 0 && a !== b) {
          var t = (xk - a) / (b - a);
          for (var k = 0; k < D; k++) out[k] = com[(f - 1) * D + k] * (1 - t) + com[f * D + k] * t;
          return out;
        }
      }
      var last = xk < com[0] ? 0 : F - 1;
      for (var k2 = 0; k2 < D; k2++) out[k2] = com[last * D + k2];
      out[0] = xk;
      return out;
    }
    function drawSpaceMarks(p, i, mk, ax, V, P, rc, R) {
      var D = pack.D, sx = ax.indexOf(0), sa = (sx + 1) % 3, sb = (sx + 2) % 3, small = i > 0;
      var style = spaceStyle(mk), every = mk.every || 5;
      var x0 = pack.com[0], cx = comNow[0], lo = Math.max(x0, cx - 6 * R), hi = cx + 6 * R;
      var rad = 0.95 * R, c = new Float64Array(8), lines = [], red = [], faint = [];
      function w3(x, a, b) { var w = [0, 0, 0]; w[sx] = x; w[sa] = a; w[sb] = b; return w; }
      function mark(xk, arr, big) {
        pathAtX(xk, c);
        var ca = ax[sa] >= 0 ? c[ax[sa]] : 0, cb = ax[sb] >= 0 ? c[ax[sb]] : 0, n, k;
        if (style === 'rings') {
          n = 40;
          for (k = 0; k < n; k++) {
            var t0 = k / n * 2 * Math.PI, t1 = (k + 1) / n * 2 * Math.PI;
            arr.push.apply(arr, w3(xk, ca + rad * Math.cos(t0), cb + rad * Math.sin(t0)).concat(w3(xk, ca + rad * Math.cos(t1), cb + rad * Math.sin(t1))));
          }
        } else if (style === 'frames') {
          var q = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]], r2 = rad * 0.9;
          for (k = 0; k < 4; k++) arr.push.apply(arr, w3(xk, ca + q[k][0] * r2, cb + q[k][1] * r2).concat(w3(xk, ca + q[k + 1][0] * r2, cb + q[k + 1][1] * r2)));
        } else {
          var s2 = (big ? 0.3 : 0.12) * R;
          arr.push.apply(arr, w3(xk - s2, ca, cb).concat(w3(xk + s2, ca, cb), w3(xk, ca - s2, cb), w3(xk, ca + s2, cb), w3(xk, ca, cb - s2), w3(xk, ca, cb + s2)));
        }
        p.marksDrawn++;
        return w3(xk, ca + (style === 'beads' ? 0.45 * R : rad * (style === 'frames' ? 0.9 : 1)) * 0.75, cb + (style === 'beads' ? 0.45 * R : rad * (style === 'frames' ? 0.9 : 1)) * 0.75);
      }
      if (x0 >= lo - 1e-6 && x0 <= hi) {
        var ls = mark(x0, red, true);
        if (!small) placeSpaceLabel(p, ls, 'start', V, P, rc, small);
      }
      var step = style === 'beads' && !small ? 1 : every;
      for (var m = Math.ceil((lo - x0) / step); x0 + m * step <= hi; m++) {
        if (m <= 0) continue;
        var xk = x0 + m * step, d = m * step, major = Math.abs(d / every - Math.round(d / every)) < 1e-6;
        var lp = mark(xk, major ? lines : faint, major);
        if (major) placeSpaceLabel(p, lp, Math.round(d) + ' m', V, P, rc, small);
      }
      if (!small) {                       // a faint line along the path through the markers' centres
        var prev = null;
        for (var xs = Math.max(x0, lo); xs <= hi; xs += 0.5) {
          pathAtX(xs, c);
          var pt = w3(xs, ax[sa] >= 0 ? c[ax[sa]] : 0, ax[sb] >= 0 ? c[ax[sb]] : 0);
          if (prev) faint.push.apply(faint, prev.concat(pt));
          prev = pt;
        }
      }
      hideMarkDOM(p, p.mUsed);
      gl.useProgram(progLine.p);
      gl.uniformMatrix4fv(progLine.u.u_view, false, V);
      gl.uniformMatrix4fv(progLine.u.u_proj, false, P);
      gl.uniform1f(progLine.u.u_fade, 0);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(false);
      gl.bindVertexArray(vao.mark);
      // rings and frames fade as they turn edge-on: |cos| of the angle between their normal (x)
      // and the line of sight (refine 1: edge-on rings read as dark bars)
      var facing = Math.abs(V[2 + 4 * sx]);
      var ringA = style === 'beads' ? 1 : Math.max(0.05, Math.min(1, (facing - 0.1) / 0.5));
      [[faint, INK, small ? 0.16 : 0.22], [lines, INK, (small ? 0.45 : 0.6) * ringA], [red, ACCENT, 0.8 * ringA]].forEach(function (g) {
        if (!g[0].length) return;
        gl.bindBuffer(gl.ARRAY_BUFFER, buf.mark);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g[0]), gl.DYNAMIC_DRAW);
        gl.uniform4f(progLine.u.u_col, g[1][0], g[1][1], g[1][2], g[2]);
        gl.drawArrays(gl.LINES, 0, g[0].length / 3);
      });
    }
    function placeSpaceLabel(p, w, text, V, P, rc, small) {
      var q = project(P, V, w);
      if (q[2] > 0 && Math.abs(q[0]) < 0.95 && Math.abs(q[1]) < 0.93) {
        placeLabel(p, rc.cssL + (q[0] * 0.5 + 0.5) * rc.cssW, rc.cssT + (0.5 - q[1] * 0.5) * rc.cssH, text,
                   small ? 'lihd-mlabel lihd-mlabel-small' : 'lihd-mlabel');
      }
    }

    function drawNodeSurface(pv, ax, V, P, slot, tint, alpha, surface) {
      // pick the program: point sprites, the paper's lighting, or the plain lit surface
      progNode = surface === 'points' ? progDot : (!tint && pv._colour.by === 'paper' ? progPaper : progSurf);
      var u = progNode.u, M3 = pack.tris.length;
      gl.useProgram(progNode.p);
      gl.uniformMatrix4fv(u.u_view, false, V);
      gl.uniformMatrix4fv(u.u_proj, false, P);
      gl.uniform1i(u.u_pos, 0); gl.uniform1i(u.u_tri, 1); gl.uniform1i(u.u_cell, 2);
      gl.uniform1i(u.u_slotTex, slotTex); gl.uniform1i(u.u_slot, slot);
      gl.uniform3i(u.u_axes, ax[0], ax[1], ax[2]);
      gl.uniform1i(u.u_pal, 3); gl.uniform1i(u.u_ncol, 4);
      gl.uniform3fv(u.u_base, baseRGB);
      gl.uniform1i(u.u_lit, 1); gl.uniform1i(u.u_point, 0); gl.uniform1f(u.u_ptSize, 0);
      gl.uniform4f(u.u_tint, tint ? tint[0] : 0, tint ? tint[1] : 0, tint ? tint[2] : 0, tint ? tint[3] : 0);
      gl.uniform1f(u.u_alpha, alpha);
      gl.uniform1i(u.u_paperLit, 0);
      var mode = tint ? (gl.uniform1i(u.u_mode, 0), 0) : colourUniforms(pv._colour);
      if (surface === 'points') {
        // point cloud: many small dots inside the cells (their own position texture)
        updateCloud();
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, cloud.tex);
        gl.uniform1i(u.u_slotTex, 0); gl.uniform1i(u.u_slot, 0); gl.uniform1i(u.u_expand, 0);
        // the large view's points are bigger (owner 17 Dec: "too faint"): POINT_MAIN_SCALE x the size and up to
        // POINT_MAIN_MAX_CSS CSS px (in device px x the canvas pixel ratio); small views keep 1.5-2.5 device px
        var big = curPanel === 0 && multi, pr = canvas.width / Math.max(1, host.clientWidth);
        gl.uniform1f(u.u_ptSize, pointSize * 0.09 * (pv.pointScale || 1) * (big ? POINT_MAIN_SCALE : 1)); gl.uniform1f(u.u_vpH, curVpH);
        gl.uniform2f(u.u_ptClamp, big ? 1.5 * pr : 1.5, big ? POINT_MAIN_MAX_CSS * pr : 2.5);
        gl.bindVertexArray(vao.empty);
        gl.drawArrays(gl.POINTS, 0, cloud.S);
        gl.bindTexture(gl.TEXTURE_2D, tex.pos);
        gl.uniform1f(u.u_ptSize, 0);
        return;
      }
      if (mode === 2) {
        gl.uniform1i(u.u_expand, 1);
        gl.bindVertexArray(vao.empty);
        gl.drawArrays(gl.TRIANGLES, 0, M3);
      } else {
        gl.uniform1i(u.u_expand, 0);
        gl.bindVertexArray(vao.nodeTris);
        gl.drawElements(gl.TRIANGLES, M3, gl.UNSIGNED_SHORT, 0);
      }
      if (surface === 'struts') {
        progNode = progSurf; u = progNode.u;
        gl.useProgram(progNode.p);
        gl.uniformMatrix4fv(u.u_view, false, V); gl.uniformMatrix4fv(u.u_proj, false, P);
        gl.uniform1i(u.u_pos, 0); gl.uniform1i(u.u_slotTex, slotTex); gl.uniform1i(u.u_slot, slot);
        gl.uniform3i(u.u_axes, ax[0], ax[1], ax[2]); gl.uniform4f(u.u_tint, 0, 0, 0, 0);
        gl.depthMask(false);
        gl.uniform1i(u.u_lit, 0); gl.uniform1i(u.u_mode, 0); gl.uniform1i(u.u_expand, 0); gl.uniform1i(u.u_paperLit, 0);
        gl.uniform3fv(u.u_base, INK); gl.uniform1f(u.u_alpha, 0.55);
        gl.uniform4f(u.u_tint, 0, 0, 0, 0);
        gl.bindVertexArray(vao.nodeEdges);
        gl.drawElements(gl.LINES, pack.edges.length, gl.UNSIGNED_SHORT, 0);
      }
    }
    function drawStrutsGhost(V, P, ax, a) {
      progNode = progSurf;
      var u = progNode.u;
      gl.depthMask(false);
      gl.useProgram(progNode.p);
      gl.uniformMatrix4fv(u.u_view, false, V); gl.uniformMatrix4fv(u.u_proj, false, P);
      gl.uniform1i(u.u_pos, 0); gl.uniform1i(u.u_slotTex, slotTex); gl.uniform1i(u.u_slot, 0);
      gl.uniform3i(u.u_axes, ax[0], ax[1], ax[2]);
      gl.uniform1i(u.u_lit, 0); gl.uniform1i(u.u_mode, 0); gl.uniform1i(u.u_expand, 0); gl.uniform1i(u.u_paperLit, 0);
      gl.uniform1i(u.u_point, 0); gl.uniform1f(u.u_ptSize, 0);
      gl.uniform3fv(u.u_base, INK); gl.uniform1f(u.u_alpha, a); gl.uniform4f(u.u_tint, 0, 0, 0, 0);
      gl.bindVertexArray(vao.nodeEdges);
      gl.drawElements(gl.LINES, pack.edges.length, gl.UNSIGNED_SHORT, 0);
    }

    // per-node colours of the default surface (for geometry sources; null for 'cell',
    // whose colour belongs to triangles, not nodes)
    function surfaceNodeRGB(col) {
      var N = pack.N, D = pack.D, up = pack.up, rg = pack.info.range, out = new Float32Array(N * 3), n, c;
      var by = col.by || 'plain';
      if (by === 'cell') return null;
      if (by === 'axis' || by === 'height') {
        var ax = by === 'height' ? up : Math.max(0, Math.min(D - 1, col.axis | 0)), lo = rg[ax][0], span = (rg[ax][1] - lo) || 1;
        for (n = 0; n < N; n++) { c = rampRGB((rel[n * D + ax] - lo) / span, col.palette); out.set(c, n * 3); }
      } else if (by === 'wheel') {
        var wa = (col.axes || [1, 2]).map(function (k) { return Math.max(0, Math.min(D - 1, k | 0)); });
        var cc = [], hh = [];
        wa.forEach(function (k) {
          var h0 = k === up ? (rg[k][1] - rg[k][0]) / 2 : Math.max(Math.abs(rg[k][0]), Math.abs(rg[k][1]));
          cc.push(k === up ? comNow[up] : 0); hh.push(h0 || 1);
        });
        for (n = 0; n < N; n++) {
          c = wheelRGB((rel[n * D + wa[0]] - cc[0]) / hh[0], (rel[n * D + wa[1]] - cc[1]) / hh[1], col.palette);
          out.set(c, n * 3);
        }
      } else if (by === 'paper') {
        var pa2 = col.axes || [1];
        for (n = 0; n < N; n++) {
          var sc2 = col.fit ? paperFitScale(pack) : null;
          var hs2 = pa2.map(function (k) { return (rel[n * D + k] - centroidRel[k]) / (sc2 ? sc2[k] : 1); });
          out.set(paperRGB(hs2, 0.6), n * 3);
        }
      } else if (by === 'node') {
        out.set(ncolCache[getPalette(col.palette).id] || (ncolCache[getPalette(col.palette).id] = nodeColours(pack, col.palette)));
      } else {
        for (n = 0; n < N; n++) out.set(baseRGB, n * 3);
      }
      return out;
    }

    function rampFlat(pal) {
      var f = new Float32Array(27);
      for (var k = 0; k <= 8; k++) f.set(rampRGB(k / 8, pal), k * 3);
      return f;
    }
    var curVpH = 1, curPanel = 0;
    // point cloud in the LARGE view of a multi-view tab (owner 17 Dec, 4D ralker: "the points on the largest one a
    // bit bigger ... right now it's too faint"): size x POINT_MAIN_SCALE, capped at POINT_MAIN_MAX_CSS CSS px
    var POINT_MAIN_SCALE = 1.6, POINT_MAIN_MAX_CSS = 3.2;

    // ---- free orbit (arcball): one camera basis shared by every view that has no up axis.
    // freeB = [right, up, back] unit vectors in drawn space; starts as an oblique view with
    // travel (x) running left to right; drags rotate it about the camera's own axes, so there
    // is no preferred up and no elevation limit; the pivot is the body's centre of mass.
    function freeBasisHome() {
      // a little more from the front and above than the floored views, so the rings open up
      var c = homeCamera || {}, az = ((c.az == null ? 28 : c.az) + 14) * Math.PI / 180, el = ((c.el == null ? 16 : c.el) + 12) * Math.PI / 180;
      var fwd = [-Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), -Math.sin(el)];
      var back = [-fwd[0], -fwd[1], -fwd[2]];
      var right = norm3(cross3([0, 0, 1], back)), up = cross3(back, right);
      return [right, up, back];
    }
    function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
    function norm3(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
    function rot3(v, ax, ang) {          // Rodrigues: v rotated by ang about unit axis ax
      var c = Math.cos(ang), s2 = Math.sin(ang), d = v[0] * ax[0] + v[1] * ax[1] + v[2] * ax[2], x = cross3(ax, v);
      return [v[0] * c + x[0] * s2 + ax[0] * d * (1 - c), v[1] * c + x[1] * s2 + ax[1] * d * (1 - c), v[2] * c + x[2] * s2 + ax[2] * d * (1 - c)];
    }
    function freeRotate(dx, dy, pi) {
      var pp = panels[pi];
      if (!pp.freeB) pp.freeB = freeBasisHome();
      var k = 0.0075, r = pp.freeB[0], u = pp.freeB[1], b = pp.freeB[2];
      // drag right: the body turns right (camera orbits left about its up axis); drag down: it tips towards the viewer
      var a1 = -dx * k, a2 = -dy * k;
      r = rot3(r, u, a1); b = rot3(b, u, a1);
      u = rot3(u, r, a2); b = rot3(b, r, a2);
      b = norm3(b); r = norm3(cross3(u, b)); u = cross3(b, r);
      pp.freeB = [r, u, b];
      invalidate(); kick(); emit('view', clone(view));
    }
    function freeView(t, dist, pp) {
      if (!pp.freeB) pp.freeB = freeBasisHome();
      var r = pp.freeB[0], u = pp.freeB[1], b = pp.freeB[2];
      return new Float32Array([r[0], u[0], b[0], 0, r[1], u[1], b[1], 0, r[2], u[2], b[2], 0,
        -(r[0] * t[0] + r[1] * t[1] + r[2] * t[2]), -(u[0] * t[0] + u[1] * t[1] + u[2] * t[2]),
        -(b[0] * t[0] + b[1] * t[1] + b[2] * t[2]) - dist, 1]);
    }

    function drawPanel(i, rc) {
      var p = panels[i], pv = panelView(i), ax = pv._axes, R = pack.info.radius, D = pack.D;
      p.mUsed = 0; p.placed = []; p.marksDrawn = 0; p.latInfo = null; p.rcT = rc.cssT; p.rcL = rc.cssL;
      curVpH = rc.h; curPanel = i;
      bindPanelTextures(pv);
      gl.viewport(rc.x, rc.y, rc.w, rc.h);
      gl.scissor(rc.x, rc.y, rc.w, rc.h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      updateLabel(i);

      // camera
      var upSlot = ax.indexOf(pack.up);
      var cpos = comNow;
      if (pv.follow === false) {
        var f0 = Math.max(0, Math.min(pack.F - 1, Math.round((pv.start || 0) * pack.fps)));
        cpos = pack.com.subarray(f0 * D, f0 * D + D);
      }
      var target = ax.map(function (k) { return k < 0 ? 0 : cpos[k]; });
      if (upSlot < 0 && pv.follow !== false) target = ax.map(function (k) { return k < 0 ? 0 : worldCentroid[k]; });
      // views with gravity: the camera never follows the body up and down (owner 17 Dec: "no vertical
      // camera follow in any gravity"). It aims at one fixed height per body, chosen from the whole
      // clip (fixedUpTarget), so the floor stays at a constant height on screen; 2D keeps the clip mean.
      if (upSlot >= 0) target[upSlot] = D === 2 ? pack.comUpMean : fixedUpTarget();
      var cam = pv.camera || {};
      if (cam.pan) for (var k = 0; k < 3; k++) target[k] += (cam.pan[k] || 0) * R;
      var az = (cam.az || 0) * Math.PI / 180;
      var el2 = Math.max(-80, Math.min(85, cam.el == null ? 14 : cam.el)) * Math.PI / 180;
      // no up axis drawn (round 3, owner 17 Dec): free orbit, no preferred up, no floor
      var free = upSlot < 0 && pv.freeOrbit !== false && (pv.freeOrbit || pv.planCamera);
      var aspect = rc.w / rc.h;
      var labelFrac = p.label ? Math.min(0.2, 44 / Math.max(1, rc.cssH)) : 0;   // share of the panel under the label strip
      var dist;
      if (multi) {
        // refit to the slot the view is in (refine 1): the distance at which a sphere of the body's
        // working size fills the slot's narrower half-angle; the visitor's zoom is kept as a ratio
        // to the home distance, and the rotation is the view's own, so swapping keeps both
        var halfV = 14 * Math.PI / 180, half = Math.min(halfV, Math.atan(Math.tan(halfV) * aspect));
        var fitR = (free ? 1.0 : 1.0) * R * (1 + 0.9 * labelFrac);
        var zoom = Math.max(MIN_DIST, Math.min(MAX_DIST, cam.dist || 2.6)) / (homeCamera.dist || 2.6);
        dist = fitR / Math.tan(half) * zoom;
      } else {
        dist = Math.max(MIN_DIST, Math.min(MAX_DIST, cam.dist || 2.6)) * R * Math.max(1, 1.3 / aspect);
      }
      var fwd = [-Math.sin(az) * Math.cos(el2), Math.cos(az) * Math.cos(el2), -Math.sin(el2)];
      var eye = [target[0] - fwd[0] * dist, target[1] - fwd[1] * dist, target[2] - fwd[2] * dist];
      var V = free ? freeView(target, dist, p) : lookAt(eye, target, [0, 0, 1]);
      var P = perspective(28 * Math.PI / 180, aspect, Math.max(0.02, (dist - 1.6 * R) * 0.5), dist + 14 * R);
      p.camDist = dist;
      var wc = ax.map(function (k) { return k < 0 ? 0 : worldCentroid[k]; });
      p.bodyVP = [V[0] * wc[0] + V[4] * wc[1] + V[8] * wc[2] + V[12], V[1] * wc[0] + V[5] * wc[1] + V[9] * wc[2] + V[13],
                  V[2] * wc[0] + V[6] * wc[1] + V[10] * wc[2] + V[14]];
      // the body's screen footprint (centre and a radius), so waymark labels can keep off it
      var cq = project(P, V, ax.map(function (k) { return k < 0 ? 0 : worldCentroid[k]; }));
      p.bodyPx = cq[2] > 0 ? [rc.cssL + (cq[0] * 0.5 + 0.5) * rc.cssW, rc.cssT + (0.5 - cq[1] * 0.5) * rc.cssH,
                              0.85 * R / (cq[2] * Math.tan(14 * Math.PI / 180)) * rc.cssH * 0.5] : null;
      if (upSlot >= 0 && aspect < 1.2 && i === 0 && multi) {
        for (var c5 = 0; c5 < 4; c5++) P[1 + 4 * c5] += 0.16 * P[3 + 4 * c5];
      }
      if (upSlot < 0 && p.label && !free) {
        // no floor: shift the picture down by 14% of the panel height so the body clears the label
        // strip and its legend (dist is raised by 22% above), clip-space y += off * w
        for (var c4 = 0; c4 < 4; c4++) P[1 + 4 * c4] += -1.75 * labelFrac * P[3 + 4 * c4];
      }

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);
      var fade = Math.max(5.2 * R, 1.1 * dist);
      var centre = target.slice();

      // floor (grid, or a ground line in 2D) and soft shadow, only when up is drawn
      // (view.floor === false hides them: used only for still pictures, e.g. the Explore tile images)
      if (upSlot >= 0 && pv.floor !== false) {
        updateGrid(p, ax, target, R);
        centre[upSlot] = pack.info.floor;
        gl.enable(gl.DEPTH_TEST); gl.depthMask(false);
        gl.useProgram(progLine.p);
        gl.uniformMatrix4fv(progLine.u.u_view, false, V);
        gl.uniformMatrix4fv(progLine.u.u_proj, false, P);
        gl.uniform4f(progLine.u.u_col, INK[0], INK[1], INK[2], D === 2 ? 0.7 : GRID_ALPHA);
        gl.uniform3fv(progLine.u.u_centre, centre);
        gl.uniform1f(progLine.u.u_fade, fade);
        if (D > 2) {
          // faint ink tone under the grid, fading out with it
          var pp2 = (upSlot + 1) % 3, qq2 = (upSlot + 2) % 3, ext = fade * 1.05, tone = [];
          [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]].forEach(function (c2) {
            var w3 = [0, 0, 0]; w3[pp2] = centre[pp2] + c2[0] * ext; w3[qq2] = centre[qq2] + c2[1] * ext;
            w3[upSlot] = pack.info.floor - 0.004; tone.push(w3[0], w3[1], w3[2]);
          });
          gl.bindVertexArray(vao.mark);
          gl.bindBuffer(gl.ARRAY_BUFFER, buf.mark);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(tone), gl.DYNAMIC_DRAW);
          gl.uniform4f(progLine.u.u_col, INK[0], INK[1], INK[2], FLOOR_TONE);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
          gl.uniform4f(progLine.u.u_col, INK[0], INK[1], INK[2], GRID_ALPHA);
        }
        gl.bindVertexArray(p.grid.vao);
        gl.drawArrays(gl.LINES, 0, p.gridCount);
        if (upSlot === 2 && D > 2) {
          var hs = 0.95 * R, fl = pack.info.floor - 0.001, cx = comNow[ax[0]] || 0, cy = ax[1] < 0 ? 0 : comNow[ax[1]];
          var hgt = Math.max(0, comNow[pack.up] - fl);
          var sq = new Float32Array([cx - hs, cy - hs, fl, -1, -1, cx + hs, cy - hs, fl, 1, -1,
                                     cx - hs, cy + hs, fl, -1, 1, cx + hs, cy + hs, fl, 1, 1]);
          gl.bindBuffer(gl.ARRAY_BUFFER, buf.shadow);
          gl.bufferData(gl.ARRAY_BUFFER, sq, gl.DYNAMIC_DRAW);
          gl.useProgram(progShadow.p);
          gl.uniformMatrix4fv(progShadow.u.u_view, false, V);
          gl.uniformMatrix4fv(progShadow.u.u_proj, false, P);
          gl.uniform1f(progShadow.u.u_a, SHADOW_ALPHA * Math.max(0.3, 1 - hgt / (2.5 * R)));
          gl.bindVertexArray(vao.shadow);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
      }

      var surface = pv.surface || 'solid';
      var alpha = surface === 'solid' || surface === 'points' ? 1 : (surface === 'see-through' ? 0.3 : 0.1);

      if (upSlot < 0 && ax.indexOf(0) >= 0 && cubeMarkers(pv, i)) {
        drawCubeLattice(p, i, ax, V, P, rc, R);
        gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);     // the body is always drawn in front of the cubes
      }
      // ghosts (3D option C): faint full bodies left behind
      if (i === 0 && pv.markers && pv.markers.style === 'ghosts' && nSlots > 1) {
        gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
        for (var g = 0; g < ghostTimes.length; g++) {
          if (ghostTimes[g] > time - 0.35) break;
          var tint = g === 0 ? [ACCENT[0], ACCENT[1], ACCENT[2], 0.55] : [PAPER[0], PAPER[1], PAPER[2], 0.6];
          drawNodeSurface(pv, ax, V, P, g + 1, tint, 1, 'solid');
          // a light time label above each copy ("start", "0.5 s", ...); crowded ones are skipped
          var gf = Math.min(pack.F - 1, Math.round(ghostTimes[g] * pack.fps));
          var gp = ax.map(function (k) { return k < 0 ? 0 : pack.com[gf * D + k]; });
          if (upSlot >= 0) gp[upSlot] = pack.info.floor + 1.0 * R;
          var gq = project(P, V, gp);
          if (gq[2] > 0 && Math.abs(gq[0]) < 0.97 && Math.abs(gq[1]) < 0.95) {
            placeLabel(p, rc.cssL + (gq[0] * 0.5 + 0.5) * rc.cssW, rc.cssT + (0.5 - gq[1] * 0.5) * rc.cssH,
                       g === 0 ? 'start' : ghostTimes[g].toFixed(1) + ' s', 'lihd-mlabel lihd-mlabel-light');
          }
        }
      }

      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(surface === 'solid' || surface === 'points');
      var hook = null;
      if (geomSource) {
        try {
          hook = geomSource({ P: world, rel: rel, D: D, N: pack.N, axes: ax, up: pack.up, pack: pack,
                              view: pv, time: time, com: comNow.subarray(0, D), panel: i,
                              colour: clone(pv._colour), nodeRGB: surfaceNodeRGB(pv._colour) });
        } catch (e) { console.warn('geometry source failed', e); hook = null; }
      }
      if (hook) {
        var V3 = hook.positions3.length / 3, by = pv._colour.by;
        var hm = hook.rgb ? 3 : (by === 'plain' ? 0 : (by === 'cell' ? 2 : 1));
        gl.useProgram(progHook.p);
        gl.uniformMatrix4fv(progHook.u.u_view, false, V);
        gl.uniformMatrix4fv(progHook.u.u_proj, false, P);
        gl.uniform1i(progHook.u.u_mode, hm);
        gl.uniform3fv(progHook.u.u_base, baseRGB);
        gl.uniform3fv(progHook.u.u_ramp, rampFlat(pv._colour.palette));
        gl.uniform1f(progHook.u.u_alpha, alpha);
        gl.uniform1i(progHook.u.u_lit, 1); gl.uniform1i(progHook.u.u_point, 0); gl.uniform1i(progHook.u.u_paperLit, 0);
        gl.uniform4f(progHook.u.u_tint, 0, 0, 0, 0);
        gl.bindVertexArray(vao.hook);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf.hookPos);
        gl.bufferData(gl.ARRAY_BUFFER, hook.positions3, gl.DYNAMIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf.hookS);
        gl.bufferData(gl.ARRAY_BUFFER, hook.scalar || new Float32Array(V3), gl.DYNAMIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf.hookRGB);
        gl.bufferData(gl.ARRAY_BUFFER, hook.rgb || new Float32Array(V3 * 3), gl.DYNAMIC_DRAW);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, hook.index, gl.DYNAMIC_DRAW);
        gl.drawElements(gl.TRIANGLES, hook.index.length,
                        hook.index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
        if (hook.ghost > 0 && surface !== 'struts') drawStrutsGhost(V, P, ax, hook.ghost);
        if (surface === 'struts') drawStrutsGhost(V, P, ax, 0.55);
      } else {
        drawNodeSurface(pv, ax, V, P, 0, null, alpha, surface);
      }
      // waymarks after the body, so the body hides what is behind it
      drawMarkers(p, i, pv, ax, V, P, rc, centre, fade, R, cam);
      p.info = { floor: upSlot >= 0, orbit: free ? 'free' : 'turntable', markersDrawn: p.marksDrawn,
                 lattice: !!(p.latInfo && p.latInfo.lattice), planes: 0, latticeStep: p.latInfo ? p.latInfo.step : null,
                 axes: ax.slice(), colour: pv._colour.by, camTarget: target.slice(),
                 cubes: !!(p.latInfo && p.latInfo.cubes), posts: !!(p.latInfo && p.latInfo.posts) };
      gl.bindVertexArray(null);
      gl.depthMask(true);
    }

    var statsN = 0;
    function draw() {
      if (!pack || !gl || gl.isContextLost()) return;
      var t0 = performance.now();
      resize();
      computeFrame();
      var hr = host.getBoundingClientRect();
      var sx = canvas.width / Math.max(1, hr.width), sy = canvas.height / Math.max(1, hr.height);
      var all = fullDirty || !playing;
      if (fullDirty) {
        gl.disable(gl.SCISSOR_TEST);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      }
      gl.enable(gl.SCISSOR_TEST);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex.pos);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex.tri);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tex.cell);
      gl.activeTexture(gl.TEXTURE0);
      // small panels on alternate frames when frames are slow (> 30 ms between frames)
      // small views when frames are slow: half of them per frame above 30 ms (round 2), and one
      // per frame above 120 ms (refine 1: the 55,683-triangle 5D body under software rendering)
      var heavy = multi && stats.intervalMs > 30, veryHeavy = multi && stats.intervalMs > 120;
      var nSmall = panels.length - 1;
      frameNo++;
      var drawn = 0;
      for (var i = 0; i < panels.length; i++) {
        var rc = panelRect(panels[i], hr, sx, sy);
        if (!rc) continue;
        if (i > 0 && !all && veryHeavy && nSmall > 1 && ((frameNo + i) % nSmall) !== 0) continue;
        if (i > 0 && !all && heavy && !veryHeavy && ((frameNo + i) & 1)) continue;
        drawPanel(i, rc);
        drawn++;
      }
      gl.disable(gl.SCISSOR_TEST);
      if (opts.measure) gl.finish();
      var ms = performance.now() - t0;
      statsN++;
      stats.frameMs = statsN < 4 ? ms : stats.frameMs * 0.9 + ms * 0.1;
      stats.panelsDrawn = drawn; stats.resScale = resScale;
      dirty = false; fullDirty = false;
      emit('frame', time);
    }
    var centroidRel = new Float64Array(8), worldCentroid = new Float64Array(8);
    function computeFrame() {
      computeAt(time, rel, world, comNow, view);
      for (var k = 0; k < pack.D; k++) {
        var sm = 0, sw = 0;
        for (var n = 0; n < pack.N; n++) { sm += rel[n * pack.D + k]; sw += world[n * pack.D + k]; }
        centroidRel[k] = sm / pack.N; worldCentroid[k] = sw / pack.N;
      }
      writeSlot(0, world, rel);
      uploadSlot(0);
      var mk = view.markers;
      if (mk && mk.style === 'ghosts') ensureGhosts(mk);
    }

    // ----------------------------------------------------------- the loop
    function wantLoop() { return !destroyed && pack && onScreen && !document.hidden && (playing || dirty); }
    function kick() { if (!raf && wantLoop()) { lastTs = 0; lastDrawTs = 0; raf = requestAnimationFrame(tick); } }
    function tick(ts) {
      raf = 0;
      if (!wantLoop()) return;
      if (playing) {
        if (lastTs) {
          var dt = Math.min(0.1, (ts - lastTs) / 1000);
          time += dt * (view.speed == null ? 1 : view.speed);
          var dur = duration();
          if (time >= dur) time = (view.start || 0) < dur ? (view.start || 0) : 0;
        }
        lastTs = ts;
      }
      if (opts.adaptive !== false) adapt(ts);
      draw();
      if (wantLoop()) raf = requestAnimationFrame(tick);
    }
    function duration() { return pack ? (pack.F - 1) / pack.fps : 0; }
    // the fixed camera height for views with gravity: the clip's mean centre-of-mass height, moved up or
    // down only as far as needed to keep both the floor and the highest point the body ever reaches
    // (over the WHOLE clip, e.g. a tall start or a hop) within 0.85 body radii of it
    function fixedUpTarget() {
      if (pack._upFix != null) return pack._upFix;
      var N = pack.N, D = pack.D, n = pack.F * N * D, pos = pack.pos, lo = Infinity, hi = -Infinity, v;
      for (var k = pack.up; k < n; k += D) { v = pos[k]; if (v < lo) lo = v; if (v > hi) hi = v; }
      lo = Math.min(lo * pack.scale, pack.info.floor); hi *= pack.scale;
      var m = 0.85 * pack.info.radius, a = hi - m, b = lo + m;
      pack._upFix = a <= b ? Math.max(a, Math.min(b, pack.comUpMean)) : 0.5 * (lo + hi);
      return pack._upFix;
    }
    function play() {
      if (destroyed) return;
      showOverlay(false);
      if (!playing) { playing = true; emit('play'); }
      kick();
    }
    function pause() { if (playing) { playing = false; fullDirty = true; emit('pause'); } }
    function seek(t) {
      time = Math.max(0, Math.min(duration() || 0, +t || 0));
      dirty = true; fullDirty = true; kick();
    }

    // ------------------------------------------------------- interaction
    var pointers = new Map(), pinch0 = null, down = null;
    // the camera of view i: the main view's is view.camera (what getView/setView see); every other
    // view has its own, starting from the home camera (plus its own camera partial, if any)
    function camOf(i) {
      if (i <= 0) return view.camera;
      var pp = panels[i];
      if (!pp.cam) pp.cam = merge(clone(homeCamera), pp.partial.camera || {});
      return pp.cam;
    }
    function setCam(c, i) {
      var cm = camOf(i || 0);
      merge(cm, c);
      cm.el = Math.max(2, Math.min(85, cm.el));
      cm.dist = Math.max(MIN_DIST, Math.min(MAX_DIST, cm.dist));
      invalidate(); kick(); emit('view', clone(view));
    }
    function resetPanel(i) {
      if (i <= 0) view.camera = clone(homeCamera); else panels[i].cam = null;
      panels[i].freeB = null;
      invalidate(); kick(); emit('view', clone(view));
    }
    function panelOf(t) {
      for (var i = 0; i < panels.length; i++) if (panels[i].el === t || panels[i].el.contains(t)) return i;
      return -1;
    }
    function addL(t, type, fn, o) { t.addEventListener(type, fn, o); cleanups.push(function () { t.removeEventListener(type, fn, o); }); }
    if (controls !== 'none') {
      addL(host, 'pointerdown', function (e) {
        if (e.target.closest && e.target.closest('button, a, input, select, label')) return;
        if (e.target !== canvas && panelOf(e.target) < 0) return;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        down = { x: e.clientX, y: e.clientY, t: performance.now(), panel: panelOf(e.target), moved: 0 };
        try { host.setPointerCapture(e.pointerId); } catch (_) {}
        if (pointers.size === 2) {
          var p = Array.from(pointers.values());
          var pc = camOf(Math.max(0, down ? down.panel : 0));
          pinch0 = { d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), dist: pc.dist,
                     y: (p[0].y + p[1].y) / 2, el: pc.el };
        }
        host.classList.add('lihd-dragging');
      });
      addL(host, 'pointermove', function (e) {
        var prev = pointers.get(e.pointerId);
        if (!prev) return;
        var now = { x: e.clientX, y: e.clientY };
        pointers.set(e.pointerId, now);
        if (down) down.moved += Math.abs(now.x - prev.x) + Math.abs(now.y - prev.y);
        var dp = down && down.panel >= 0 ? down.panel : 0;
        // touch on the main view of a page: vertical drags scroll the page (touch-action pan-y),
        // so only the sideways part turns it; small views (touch-action none) turn both ways
        var vOK = e.pointerType !== 'touch' || (multi && dp > 0);
        if (pack && pack.D === 2 && pointers.size === 1) { /* a flat 2D body: no turning */ }
        else if (pointers.size === 1 && isFree(dp)) {
          freeRotate(now.x - prev.x, vOK ? now.y - prev.y : 0, dp);
        } else if (pointers.size === 1) {
          var dx = now.x - prev.x, dy = now.y - prev.y, cm = camOf(dp);
          setCam({ az: cm.az - dx * 0.35, el: cm.el + (vOK ? dy * 0.3 : 0) }, dp);
        } else if (pointers.size === 2 && pinch0) {
          var p = Array.from(pointers.values());
          var d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
          setCam({ dist: pinch0.dist * pinch0.d / Math.max(10, d),
                   el: pinch0.el + ((p[0].y + p[1].y) / 2 - pinch0.y) * 0.3 }, dp);
        }
      });
      var up = function (e) {
        var had = pointers.has(e.pointerId);
        pointers.delete(e.pointerId);
        if (pointers.size < 2) pinch0 = null;
        if (!pointers.size) host.classList.remove('lihd-dragging');
        if (had && down && e.type === 'pointerup' && down.moved < 6 && performance.now() - down.t < 500 && down.panel >= 0) {
          emit('panelclick', down.panel);
        }
        if (!pointers.size) down = null;
      };
      addL(host, 'pointerup', up); addL(host, 'pointercancel', up);
      addL(host, 'wheel', function (e) {
        if (panelOf(e.target) < 0 && e.target !== canvas) return;
        e.preventDefault();
        var wi = Math.max(0, panelOf(e.target));
        setCam({ dist: camOf(wi).dist * Math.exp(e.deltaY * (e.deltaMode ? 0.05 : 0.0012)) }, wi);
      }, { passive: false });
      // double-click (double-tap) resets the view under the pointer only
      addL(host, 'dblclick', function (e) { var di = panelOf(e.target); if (di >= 0) resetPanel(di); });
    }
    function isFree(i) {
      if (!pack) return false;
      var pv = panelView(i);
      return pv._axes.indexOf(pack.up) < 0 && pv.freeOrbit !== false && !!(pv.freeOrbit || pv.planCamera);
    }
    function resetCamera() {
      panels.forEach(function (pp, k) { pp.freeB = null; if (k > 0) pp.cam = null; });
      view.camera = clone(homeCamera); invalidate(); kick(); emit('view', clone(view)); }

    // visibility: pause drawing when off-screen or the tab is hidden; redraw on scroll
    var io = null, ro = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(function (ents) {
        onScreen = ents[ents.length - 1].isIntersecting; if (onScreen) { fullDirty = true; dirty = true; kick(); }
      });
      io.observe(host);
    }
    if ('ResizeObserver' in window) { ro = new ResizeObserver(function () { fullDirty = true; dirty = true; kick(); }); ro.observe(host); }
    addL(document, 'visibilitychange', function () { if (!document.hidden) { fullDirty = true; dirty = true; kick(); } });
    if (multi) addL(window, 'scroll', function () { if (!playing) { fullDirty = true; dirty = true; kick(); } }, { passive: true });

    // a lost GL context (GPU reset, too many pages) is rebuilt when the browser restores it
    addL(canvas, 'webglcontextlost', function (e) { e.preventDefault(); });
    addL(canvas, 'webglcontextrestored', function () {
      if (destroyed) return;
      try {
        texData = null; ghostKey = ''; tex = {};
        panels.forEach(function (p) { p.grid = null; p.gridKey = ''; p.lat = null; p.cubes = null; });
        cloud = null;
        initGL();
        if (pack) { uploadStatic(); invalidate(); kick(); }
      } catch (e) { console.warn(e); }
    });

    // ------------------------------------------------------------- start
    function setPanelView(i, partial) {
      if (i === 0) { viewer.setView(partial); return; }
      merge(panels[i].partial, partial || {});
      invalidate(); kick();
    }
    var viewer = {
      ready: null,
      setView: function (partial) {
        merge(view, partial || {});
        if (partial && partial.camera) { homeCamera = clone(view.camera); userCamera = true; }
        if (partial && 'start' in partial && !playing) time = view.start || 0;
        if (partial && 'markers' in partial) ghostKey = '';
        invalidate(); kick(); emit('view', clone(view));
      },
      getView: function () { return clone(view); },
      panels: panels.map(function (p, i) {
        return {
          index: i, el: p.el,
          getView: function () { if (!pack) return clone(view); var v = clone(panelView(i)); delete v._axes; delete v._colour; return v; },
          setView: function (partial) { setPanelView(i, partial); },
          setLabel: function (html) { panels[i].label = html; panels[i].legendKey = ''; dirty = true; kick(); },
          // for audits: { floor, orbit: 'free' | 'turntable', markersDrawn, axes, colour } of the last drawn frame
          info: function () { return clone(panels[i].info || {}); }
        };
      }),
      // the arrangement of the views and their cameras, to carry over when the shell rebuilds the
      // viewer for another option, palette or body on the same tab (refine 2)
      getLayout: function () {
        return panels.map(function (p2, k) {
          return { axes: k === 0 ? (view.axes ? view.axes.slice() : null) : (p2.partial.axes ? p2.partial.axes.slice() : null),
                   cam: clone(camOf(k)), freeB: p2.freeB ? clone(p2.freeB) : null, label: p2.label };
        });
      },
      setLayout: function (lay) {
        if (!lay || lay.length !== panels.length) return;
        lay.forEach(function (s2, k) {
          // a layout without cameras (option with its own camera) keeps the new option's cameras
          if (k === 0) { if (s2.axes) view.axes = s2.axes.slice(); if (s2.cam) view.camera = clone(s2.cam); }
          else { if (s2.axes) panels[k].partial.axes = s2.axes.slice(); if (s2.cam) panels[k].cam = clone(s2.cam); }
          if (s2.cam || s2.freeB) panels[k].freeB = s2.freeB ? clone(s2.freeB) : null;
          panels[k].label = s2.label; panels[k].legendKey = '';
        });
        invalidate(); kick(); emit('view', clone(view));
      },
      swapPanels: function (i, j) {
        if (i === j || !panels[i] || !panels[j]) return;
        function get(k) {
          var base = { cam: clone(camOf(k)), freeB: panels[k].freeB, label: panels[k].label };
          if (k === 0) return merge(base, { axes: view.axes ? view.axes.slice() : (pack ? axesOf(view) : null), colour: clone(view.colour) });
          var pa = panels[k].partial;
          return merge(base, { axes: pa.axes ? pa.axes.slice() : null, colour: pa.colour ? clone(pa.colour) : null });
        }
        function put(k, s) {
          if (k === 0) { view.axes = s.axes; if (s.colour) view.colour = s.colour; view.camera = s.cam; }
          else { panels[k].partial.axes = s.axes; if (s.colour) panels[k].partial.colour = s.colour; panels[k].cam = s.cam; }
          panels[k].freeB = s.freeB;
          panels[k].label = s.label; panels[k].legendKey = '';
        }
        var a = get(i), b = get(j);
        put(i, b); put(j, a);
        invalidate(); kick(); emit('view', clone(view));
      },
      play: play, pause: pause, seek: seek, resetCamera: resetCamera, on: on,
      setGeometrySource: function (fn) { geomSource = typeof fn === 'function' ? fn : null; invalidate(); kick(); },
      snapshot: function (o) {
        o = o || {};
        return new Promise(function (res, rej) {
          if (!pack) { rej(new Error('not ready')); return; }
          fullDirty = true; draw();
          var src = canvas;
          if (multi && !o.all) {
            var hr = host.getBoundingClientRect(), r = el.getBoundingClientRect();
            var sx = canvas.width / hr.width, sy = canvas.height / hr.height;
            var c2 = document.createElement('canvas');
            c2.width = Math.round(r.width * sx); c2.height = Math.round(r.height * sy);
            c2.getContext('2d').drawImage(canvas, Math.round((r.left - hr.left) * sx), Math.round((r.top - hr.top) * sy),
                                          c2.width, c2.height, 0, 0, c2.width, c2.height);
            src = c2;
          }
          src.toBlob(function (b) { if (b) res(b); else rej(new Error('snapshot failed')); }, 'image/png');
        });
      },
      destroy: function () {
        if (destroyed) return;
        destroyed = true; playing = false;
        if (raf) cancelAnimationFrame(raf);
        cleanups.forEach(function (f) { f(); });
        if (io) io.disconnect(); if (ro) ro.disconnect();
        if (gl && !gl.isContextLost()) { var ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); }
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
        if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
        panels.forEach(function (p) {
          (p.mlabels || []).forEach(function (s) { if (s.parentNode) s.parentNode.removeChild(s); });
          if (p.readout && p.readout.parentNode) p.readout.parentNode.removeChild(p.readout);
        });
        if (hint && hint.parentNode) hint.parentNode.removeChild(hint);
        panels.forEach(function (p) { if (p.labelEl && p.labelEl.parentNode) p.labelEl.parentNode.removeChild(p.labelEl); });
        host.classList.remove('lihd-dragging');
        listeners = {}; gl = null; pack = null;
      }
    };
    Object.defineProperty(viewer, 'time', { get: function () { return time; }, set: seek });
    Object.defineProperty(viewer, 'playing', { get: function () { return playing; } });
    Object.defineProperty(viewer, 'duration', { get: duration });
    Object.defineProperty(viewer, 'resolutionScale', { get: function () { return resScale; } });
    Object.defineProperty(viewer, 'pack', { get: function () { return pack; } });
    Object.defineProperty(viewer, 'stats', { get: function () { return clone(stats); } });
    Object.defineProperty(viewer, 'canvas', { get: function () { return canvas; } });

    viewer.ready = Promise.resolve().then(function () {
      initGL();
      return loadPack(opts.pack);
    }).then(function (p) {
      if (destroyed) return viewer;
      pack = p;
      if (!opts.colour) baseRGB = hexRGB(p.info.colour || DIM_COLOURS[p.D] || '#31688e');
      if (p.D === 2 && !userCamera) { view.camera = { az: 0, el: 4, dist: 3.0 }; homeCamera = clone(view.camera); }
      if (p.D === 2 && hint && typeof opts.hint !== 'string') {
        hint.textContent = window.matchMedia && window.matchMedia('(pointer: coarse)').matches ? 'Pinch to zoom' : 'Scroll or pinch to zoom';
      }
      uploadStatic();
      invalidate();
      emit('load', p);
      time = Math.min(view.start || 0, duration());
      draw();
      var auto = opts.autoplay !== false;
      if (auto && !reduced) play(); else if (reduced && auto) showOverlay(true);
      return viewer;
    });
    viewer.ready.catch(function () {});
    return viewer;
  }

  window.LIHD = {
    version: '16Dec-r2',
    loadPack: loadPack,
    _lhp2: { load: loadLhp2, decode: lhp2Decode },   // for the byte-identity check (perf 17 Dec)
    createViewer: createViewer,
    DIM_COLOURS: DIM_COLOURS,
    RAMP: RAMP.slice(),
    AXIS_LETTERS: AXN.slice(),
    DEFAULT_VIEW: clone(DEFAULT_VIEW),
    wheelRGB: wheelRGB,
    rampRGB: rampRGB,
    paperRGB: paperRGB,
    paperHiddenOrder: paperHiddenOrder,
    nodeRGB: function (pack, pal) { return nodeColours(pack, pal); },
    getPalette: function (id) { return getPalette(id); },
    setPalette: setPaletteOverride,      // site-wide override ('p1' | 'paper' | null); viewers created afterwards use it
    paletteIds: function () { var L = paletteList(), ids = ['p0'].concat(L ? L.list.map(function (q) { return q.id; }) : []); ['paper', 'paper-fit'].forEach(function (x) { if (ids.indexOf(x) < 0) ids.push(x); }); return ids; },
    paperFitScale: function (pack) { return paperFitScale(pack).slice(); },
    cellRGB: cellRGB,
    drawWheelLegend: drawWheelLegend,
    rampCSS: rampCSS,
    ralkerHTML: ralkerHTML
  };
})();

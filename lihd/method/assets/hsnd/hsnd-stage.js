/* =======================================================================
 * hsnd-stage.js — ONE WebGLRenderer, scissor-multiplexed over many DOM slots.
 *
 * A single `position:fixed; inset:0; z-index:0; pointer-events:none` canvas
 * sits behind the page content. Every mounted view is an ordinary <div> in the
 * page whose client rect becomes a viewport + scissor rect on that one canvas
 * (the three.js "multiple elements" pattern). No iframes, one WebGL context,
 * three.js parsed once, and `alpha: 0` clear so the paper shows through.
 *
 * VERIFIED 19 Sep (scripts/dashboard/verify_hsnd_core_19Sep.py, and a direct
 * probe): the site's `body { overflow-x: hidden }` does NOT clip this canvas.
 * Per CSS overflow propagation the root element's overflow is `visible`, so
 * BODY's overflow is applied to the VIEWPORT instead and body itself is not a
 * clipping box; the canvas stays at (0,0,innerWidth,innerHeight) at any scroll
 * offset. The per-view-context fallback in the spec is therefore NOT needed.
 * It would be needed if any ancestor of the canvas ever gained a
 * transform / filter / perspective / will-change / contain — keep the canvas a
 * direct child of <body>.
 *
 * Every rect is measured against the CANVAS's own client rect, not
 * innerWidth/innerHeight, so a classic (space-taking) scrollbar cannot shift
 * the slots by its width.
 * ==================================================================== */

import * as THREE from './vendor/three.module.js';

const now = () => performance.now();

export class Stage {
  constructor() {
    this.slots = [];
    this.dirty = true;
    this.lost = false;
    this.frames = 0;
    this.ms = 0;                              /* whole-frame cost, ms */
    this.msPerView = 0;                       /* worst view's CPU cost this frame, ms */
    this.drawPerView = 0;                     /* worst view's GL-issue cost this frame, ms */
    this.drawn = 0;
    this.fps = 0;

    const canvas = document.createElement('canvas');
    canvas.className = 'hsnd-stage';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    this.canvas = canvas;

    /* Colour management OFF and a linear output space, so vertex colours reach
       the screen as the exact sRGB hex the film computes. With r160's default
       (managed colour) three treats them as linear and the linear->sRGB output
       pass washes every cell out. Same as hs4d.js. */
    THREE.ColorManagement.enabled = false;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setClearColor(0x000000, 0);   /* transparent: the page shows through */
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setScissorTest(true);

    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      this.lost = true;
      for (const s of this.slots) s.fail('WebGL stopped on this page, so this view cannot be drawn.');
    });

    /* Only slots near the viewport are drawn (spec: viewport +-0.5 vh). */
    this.io = new IntersectionObserver(es => {
      for (const e of es) {
        const s = e.target.__hsndSlot;
        if (!s) continue;
        s.visible = e.isIntersecting;
        this.dirty = true;
      }
    }, { rootMargin: '50% 0px 50% 0px', threshold: 0 });

    addEventListener('scroll', () => { this.dirty = true; }, { passive: true });
    addEventListener('resize', () => { this.dirty = true; }, { passive: true });
    this.ro = new ResizeObserver(() => { this.dirty = true; });
    this.ro.observe(document.documentElement);

    /* A SLOT THAT CHANGED SIZE IS DIRTY. The whole-canvas `dirty` flag above is
       not enough: _tick only calls def.frame() for slots whose OWN dirty bit is
       set, so a mode whose geometry depends on its box (an orthographic frame,
       a panel layout) used to need its own ResizeObserver. Now the stage marks
       the slot and calls the optional def.resize(slot) hook. */
    this.slotRO = new ResizeObserver(es => {
      for (const e of es) {
        const s = e.target.__hsndSlot;
        if (!s) continue;
        s.dirty = true;
        if (s.ready && s.def && s.def.resize) { try { s.def.resize(s); } catch (err) { console.error(err); } }
      }
      this.dirty = true;
    });

    this._tick = this._tick.bind(this);
    requestAnimationFrame(this._tick);
  }

  add(slot) {
    if (this.slots.includes(slot)) return;
    this.slots.push(slot);
    slot.view.__hsndSlot = slot;
    this.io.observe(slot.view);
    this.slotRO.observe(slot.view);
    this.dirty = true;
  }

  remove(slot) {
    const i = this.slots.indexOf(slot);
    if (i >= 0) this.slots.splice(i, 1);
    this.io.unobserve(slot.view);
    this.slotRO.unobserve(slot.view);
    this.dirty = true;
  }

  invalidate() { this.dirty = true; }

  /* ---- the loop ----
     One canvas means one shared framebuffer, so a redraw of any slot has to
     clear the whole canvas and redraw every visible slot. If nothing is dirty
     we do not clear at all and last frame's pixels simply stay. */
  _tick(t) {
    requestAnimationFrame(this._tick);
    if (this.lost) return;
    const r = this.renderer, cv = this.canvas;
    const box = cv.getBoundingClientRect();
    const W = Math.max(1, Math.round(box.width)), H = Math.max(1, Math.round(box.height));
    if (W !== this._W || H !== this._H) { r.setSize(W, H, false); this._W = W; this._H = H; this.dirty = true; }

    let need = this.dirty;
    for (const s of this.slots) {
      if (!s.ready || !s.visible) continue;
      if (s.controls && s.controls.enableDamping) s.controls.update();  /* fires 'change' -> dirty */
      if (s.state.playing) { s.advance(t); }
      if (s.dirty) need = true;
    }
    if (!need) return;
    this.dirty = false;

    const t0 = now();
    r.setScissorTest(false);
    r.clear();
    r.setScissorTest(true);

    let worst = 0, worstDraw = 0, drawn = 0;
    for (const s of this.slots) {
      if (!s.ready || !s.visible) continue;
      /* CPU and draw are timed apart. The CPU number is the one the spec budgets
         (<= 5 ms per frame per visible view): it is the mode's own geometry work.
         The draw number is only the time spent ISSUING the GL calls -- under a
         software rasteriser (swiftshader, which the headless check uses) the real
         rasterisation lands later, as back-pressure on a subsequent call, so it is
         reported but not budgeted. */
      const s0 = now();
      try {
        /* an ortho slot's camera is slaved to its orbit rig; sync it BEFORE the
           mode's frame() so a mode reading slot.ocam sees this frame's value */
        if (s.ocam) s.syncCamera();
        if (s.dirty && s.def.frame) s.def.frame(s, s.state);
      } catch (err) { console.error(err); }
      const s1 = now();
      s.dirty = false;
      for (const p of s.panels) {
        const q = p.el.getBoundingClientRect();
        const w = Math.round(q.width), h = Math.round(q.height);
        if (w < 2 || h < 2) continue;
        const x = Math.round(q.left - box.left), y = Math.round(box.bottom - q.bottom);
        if (y + h < 0 || y > H || x + w < 0 || x > W) continue;   /* fully off-canvas */
        const cam = p.camera || s.camera, scene = p.scene || s.scene;
        if (cam.isPerspectiveCamera && Math.abs(cam.aspect - w / h) > 1e-4) {
          cam.aspect = w / h; cam.updateProjectionMatrix();
        }
        r.setViewport(x, y, w, h);
        r.setScissor(x, y, w, h);
        r.render(scene, cam);
      }
      const s2 = now(), cpu = s1 - s0, draw = s2 - s1;
      s.stats.ms = s.stats.ms ? s.stats.ms * 0.8 + cpu * 0.2 : cpu;
      s.stats.draw = s.stats.draw ? s.stats.draw * 0.8 + draw * 0.2 : draw;
      s.stats.last = cpu;
      if (cpu > worst) worst = cpu;
      if (draw > worstDraw) worstDraw = draw;
      drawn++;
    }
    this.ms = now() - t0;
    this.msPerView = worst;
    this.drawPerView = worstDraw;
    this.drawn = drawn;
    this.frames++;
    this.fps = this.lastFrameAt ? 0.9 * (this.fps || 0) + 0.1 * (1000 / Math.max(1, t - this.lastFrameAt)) : 0;
    this.lastFrameAt = t;
  }
}

/* =======================================================================
 * hsnd-scroll.js — P6. Bind a live view's PARAMETER to the page scroll.
 *
 * The spec's one sentence for this file: "hsnd-scroll.js reuses the *same*
 * track maths as vcc-scroll.js — factor it into one helper assets/js/
 * vcc-track.js (progress(fig) -> p in [0,1]) used by both, so film figures and
 * live viewers scroll identically." That is exactly what happens here: every
 * measurement below is HSTrack's, the same object vcc-scroll.js drives the 20
 * film figures with, so a reader cannot feel where the film stops and the live
 * engine starts.
 *
 * MARKUP. A scroll-bound view is declared exactly like a film figure:
 *
 *   <section class="hsview" id="fig-16" data-screens="1.8">
 *     <div class="hsfig-track"><div class="hsfig-stick">
 *       <div class="hsnd" data-mode="slice" data-scroll="1" …></div>
 *     </div></div>
 *   </section>
 *
 * WHAT THIS FILE GUARANTEES, and why each one is here:
 *
 *  1. THE STICKY OFFSET IS THE SITE'S, MEASURED. `HSTrack.top()` reads the
 *     height of whatever sticky header the page actually has and adds an 8 px
 *     gap. On this site the header lives inside `.m-nav`, which is
 *     `display:none` above 768 px — so the measured offset is 8 px at desktop
 *     and 73 px at 390x844, and the generator's hard-coded `top:72px` (right at
 *     neither width) is overwritten on load and on every resize.
 *
 *  2. NO FIGURE IS TALLER THAN THE VIEWPORT. `HSTrack.fit` caps the view box so
 *     the sticky block — picture, control bar and caption — fits under the
 *     header. A sticky block taller than the screen can never be seen whole and
 *     its last row of controls can never be reached.
 *
 *  3. NO DEAD SCROLL. The track is `stick height + screens x travel`, so the
 *     scrub travel is exactly the distance over which the block is pinned, and
 *     p runs 0 -> 1 across all of it. Nothing is clamped early and nothing is
 *     spent before the figure is pinned. Track length is budgeted in SCREENS
 *     (spec risk 6: "a free-explore viewer needs ~0.8 screen, not 2"), not in
 *     seconds: a live parameter is not a clock.
 *
 *  4. THE PARAMETER, NOT THE CLOCK. p is handed to `slot.setScrollParam(p)`,
 *     which calls the mode's own `param(slot, p)`. Only a mode without one
 *     falls back to the frame index. The readout says `CUT: Z = -0.21`.
 *
 *  5. TAKE-OVER IS THE CORE'S. Touching a slider latches the slot
 *     (`slot.setLatched`), p keeps being recorded but stops being applied, and
 *     the core re-arms when the figure leaves the screen. Nothing about the
 *     latch lives here: this file only ever pushes p.
 *
 *  6. IT NEVER FIGHTS THE PAGE. No wheel handler, no preventDefault, no
 *     scroll-jacking, no smooth-scroll. One passive listener, one rAF.
 *
 * ---- THE ARRIVAL RULE (21 Sep) ---------------------------------------
 * A second, smaller job rides the same listener and the same rAF, and it
 * applies to EVERY live figure on the page — the five scroll-bound ones and
 * the six free-explore ones alike, because a reader cannot tell which is
 * which and should not have to.
 *
 *   Let c be the centre of a figure's PICTURE box and V the centre of the
 *   viewport, both in client coordinates, and vh the viewport height.
 *
 *       arrival a = 1                        while |c - V| <= 0.14 * vh
 *                 = 0                        while |c - V| >= 0.46 * vh
 *                 = smoothstep in between
 *
 * That is the whole rule, and it is the same rule for every section: a figure
 * is "in focus" when its picture's centre is within a seventh of a screen of
 * the viewport's centre. Everything a figure does on arrival is keyed to that
 * one number and nothing else — its control bar and caption fade and rise into
 * place, and the picture itself lifts its last 12 px — so nothing can fire at
 * first partial visibility (a was 0 there) and nothing can lag a beat behind
 * (a is read from the live scroll position, not from a timer).
 *
 * THREE THINGS IT DELIBERATELY DOES NOT DO:
 *   - It never fades or moves the picture OUT again. Arrival latches at 1 the
 *     first time a figure settles (and immediately for any figure the reader
 *     has put keyboard focus in), because a reader who is dragging a viewer
 *     that has drifted half off-screen must not have it dim under his hand.
 *   - It never gates INTERACTION. The controls are clickable from the moment
 *     they mount; only their arrival is calibrated. A figure that swallowed
 *     clicks until it was centred would be worse than one that never animated.
 *   - It does nothing at all under prefers-reduced-motion: a is pinned to 1,
 *     no transform is ever written, and every figure is simply there.
 *
 * WHY THE PICTURE ONLY TRANSLATES AND NEVER FADES: the pictures are drawn by
 * ONE fixed WebGL canvas behind the page (hsnd-stage.js), into each panel's
 * client rect. CSS opacity on a slot would fade its bar and its caption and
 * leave the 3D picture at full strength; a translate moves the rect, which the
 * stage re-reads on the same scroll frame, so the picture really does move.
 * ==================================================================== */
(function () {
  if (!window.HSTrack) { console.warn('hsnd-scroll: HSTrack (assets/js/vcc-track.js) must load first'); return; }

  var items = [];
  var reduce = matchMedia('(prefers-reduced-motion: reduce)');

  function collect() {
    items = [];
    var els = document.querySelectorAll('.hsnd[data-scroll="1"]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var track = el.closest('.hsfig-track');
      if (!track) continue;                       /* not on a track: free-explore */
      var fig = track.parentNode;
      var screens = parseFloat(el.dataset.screens || fig.dataset.screens || '') || 1.6;
      items.push({ el: el, fig: fig, track: track, screens: screens, last: -1 });
    }
    return items;
  }

  function size() {
    for (var i = 0; i < items.length; i++) {
      HSTrack.fit(items[i].fig);
      HSTrack.sizeScreens(items[i].fig, items[i].screens);
      var st = items[i].fig.querySelector('.hsfig-stick');
      items[i].sizedH = st ? st.offsetHeight : 0;
    }
  }

  /* THE PIN IS MEASURED FROM THE BLOCK, SO IT IS RE-MEASURED WHEN THE BLOCK
     CHANGES HEIGHT (21 Sep). Under the settle rule a short figure pins part-way
     down the screen, which is a function of how tall its sticky block is — and
     that height is not final at mount: the readout row is display:none until a
     mode first writes into it (+28 px on the slice and grid viewers, measured),
     the mobile MORE fit reflows the groups row, and fonts land late. Without
     this the pin was computed from the block's height BEFORE its readout row
     appeared and came out 12 px too low. One observer, debounced to a frame. */
  var reSize = false;
  /* ...BUT NEVER UNDER THE READER'S HAND. A figure's control bar changes height
     DURING a scrub as well as after mount: the shapes ladder's readout wraps to
     a second line on some rungs and back on others (582 -> 603 px, measured),
     and re-pinning on that mid-scrub moved p backwards by a few thousandths —
     a figure that walks backwards while you scroll forwards. So a re-measure is
     only taken when the figure is NOT currently pinned (p is hard 0 or hard 1,
     i.e. the reader is not inside its track), and only for a change big enough
     to matter. A figure whose bar grew while it was pinned re-pins the moment
     the reader leaves it, which no one can see. */
  var RESIZE_EPS = 12;
  /** is the reader inside ANY live figure's track right now? */
  function scrubbingNow() {
    for (var i = 0; i < items.length; i++) {
      var p = HSTrack.progress(items[i].fig);
      if (p > 0.001 && p < 0.999) return true;
    }
    return false;
  }
  function maybeResize() {
    var need = false;
    for (var i = 0; i < items.length; i++) {
      var it = items[i], st = it.fig.querySelector('.hsfig-stick');
      if (!st) continue;
      var h = st.offsetHeight;
      if (it.sizedH == null) { it.sizedH = h; continue; }
      if (Math.abs(h - it.sizedH) < RESIZE_EPS) continue;
      var p = HSTrack.progress(it.fig);
      if (p > 0.001 && p < 0.999) continue;          /* pinned: leave it alone */
      need = true;
    }
    if (need) { size(); update(); arrive(); }
  }
  function watchSticks() {
    if (!('ResizeObserver' in window) || !items.length) return;
    var ro = new ResizeObserver(function () {
      if (reSize) return;
      reSize = true;
      requestAnimationFrame(function () { reSize = false; maybeResize(); });
    });
    for (var i = 0; i < items.length; i++) {
      var st = items[i].fig.querySelector('.hsfig-stick');
      if (st) ro.observe(st);
    }
    return ro;
  }

  function update() {
    for (var i = 0; i < items.length; i++) {
      var it = items[i], slot = it.el.__hsndSlot;
      if (!slot) continue;
      var r = it.track.getBoundingClientRect();
      /* only figures anywhere near the viewport are pushed; one multiplication
         each for the rest, and no mode work at all */
      if (r.bottom < -innerHeight || r.top > 2 * innerHeight) continue;
      var p = HSTrack.progress(it.fig);
      if (Math.abs(p - it.last) < 1e-4) continue;
      it.last = p;
      slot.setScrollParam(p);
    }
  }

  /* ---- the arrival pass (see THE ARRIVAL RULE above) ------------------- */
  var IN_BAND = 0.14, OUT_BAND = 0.46;   /* of the viewport height */
  var LIFT = 12;                         /* px the picture rises on the way in */
  var arrivals = [];

  /* RE-COLLECTING MUST NOT RE-PLAY THE ENTRANCE. Slots mount lazily and this
     runs again every 400 ms while the page settles and on every resize, so a
     figure's arrival state is kept ON THE ELEMENT and only new elements get a
     fresh one — otherwise a figure the reader has already settled past would
     fade in again under him each pass. */
  function collectArrivals() {
    arrivals = [];
    var els = document.querySelectorAll('.hsnd');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var it = el.__hsndArrive;
      if (!it) { it = el.__hsndArrive = { el: el, a: -1, settled: false }; }
      it.view = el.querySelector('.hsnd-view');
      it.bar = el.querySelector('.hsnd-bar');
      it.cap = el.querySelector('figcaption');
      arrivals.push(it);
    }
    return arrivals;
  }

  function applyArrival(it, a) {
    it.el.style.setProperty('--hs-arrive', a.toFixed(3));
    var done = a > 0.999;
    if (it.view) it.view.style.transform = done ? '' : 'translate3d(0,' + ((1 - a) * LIFT).toFixed(1) + 'px,0)';
    /* THE CHROME FADES FROM NEARLY HALF, not from nothing. Two reasons, one
       practical and one of taste: a control that is completely invisible while
       it is already focusable and clickable is a trap, and — because the
       picture itself cannot fade (one shared WebGL canvas) — a bar at 0.2 under
       a picture at full strength reads as "disabled", not as "arriving".
       Measured at 1440x900: 0.45 at first sight, 0.58 a third of the way in,
       0.91 near the end. */
    var o = done ? '' : (0.45 + 0.55 * a).toFixed(3);
    if (it.bar) {
      it.bar.style.opacity = o;
      it.bar.style.transform = done ? '' : 'translate3d(0,' + ((1 - a) * 6).toFixed(1) + 'px,0)';
    }
    if (it.cap) it.cap.style.opacity = o;
    var slot = it.el.__hsndSlot;
    if (slot && slot.invalidate) slot.invalidate();   /* the picture box moved */
  }

  function arrive() {
    var vh = innerHeight, V = vh / 2;
    var inB = IN_BAND * vh, outB = OUT_BAND * vh;
    var still = reduce.matches;
    for (var i = 0; i < arrivals.length; i++) {
      var it = arrivals[i];
      if (!it.view) it.view = it.el.querySelector('.hsnd-view');
      if (!it.bar) it.bar = it.el.querySelector('.hsnd-bar');
      var box = (it.view || it.el).getBoundingClientRect();
      /* nowhere near: one rect read and nothing else */
      if (box.bottom < -0.5 * vh || box.top > 1.6 * vh) continue;
      var a;
      if (still || it.settled || it.el.contains(document.activeElement)) a = 1;
      else {
        var d = Math.abs((box.top + box.bottom) / 2 - V);
        a = d <= inB ? 1 : d >= outB ? 0 : 1 - (d - inB) / (outB - inB);
        a = a * a * (3 - 2 * a);                    /* smoothstep */
      }
      if (a > 0.999) it.settled = true;             /* arrival latches at 1 */
      if (Math.abs(a - it.a) < 0.004) continue;
      it.a = a;
      applyArrival(it, a);
    }
  }

  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () { ticking = false; update(); arrive(); });
  }

  function start() {
    collect();
    collectArrivals();
    /* THE ARRIVAL PASS RUNS EVEN WITH NO SCROLL-BOUND FIGURE ON THE PAGE. The
       early return below used to take the whole file with it, and the
       free-explore viewers (quad, side3d, tag5d, bench, pca, hinge before it
       got a track) are exactly the ones with no track at all. */
    if (!items.length) {
      arrive();
      addEventListener('scroll', onScroll, { passive: true });
      addEventListener('resize', function () { collectArrivals(); arrive(); }, { passive: true });
      setTimeout(function () { collectArrivals(); arrive(); }, 600);
      window.HSNDArrive = { get items() { return arrivals; }, update: arrive,
                            collect: collectArrivals,
                            rule: { inBand: IN_BAND, outBand: OUT_BAND, lift: LIFT } };
      return;
    }
    size();
    update();
    arrive();
    watchSticks();
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('resize', function () {
      size();
      for (var i = 0; i < items.length; i++) items[i].last = -1;
      update();
      collectArrivals();
      arrive();
    }, { passive: true });
    if (reduce.addEventListener) reduce.addEventListener('change', function () { update(); arrive(); });
    /* the control bar's height settles a frame or two after mount (fonts, the
       mobile MORE fit), and a slot mounted lazily adds its bar later still, so
       the track is re-measured a few times rather than once */
    var n = 0;
    var settle = setInterval(function () {
      /* the same rule as the ResizeObserver above: never re-size a track the
         reader is already inside, or his figure walks backwards under him */
      if (!scrubbingNow()) size();
      update();
      /* slots mount lazily, so the arrival list is re-read while the page
         settles: a viewer six screens down has no .hsnd-bar yet at load */
      collectArrivals(); arrive();
      /* the live tracks are sized AFTER vcc-scroll's, so the spacer that lets the
         last figure's track reach p = 1 is re-measured here too */
      if (window.HSFigsTail) window.HSFigsTail();
      if (++n > 12) clearInterval(settle);
    }, 400);
    window.HSNDScroll = { items: items, update: update, size: size, collect: collect };
    window.HSNDArrive = { get items() { return arrivals; }, update: arrive,
                          collect: collectArrivals,
                          rule: { inBand: IN_BAND, outBand: OUT_BAND, lift: LIFT } };
  }

  /* hsnd.js is a module, so it runs after this classic script. Wait for the
     slots to exist rather than guessing at an order. */
  (function wait(n) {
    var anySlot = document.querySelector('.hsnd .hsnd-view');
    if (window.hsnd && (document.querySelector('.hsnd[data-scroll="1"] .hsnd-view') || anySlot)) { start(); return; }
    if (n > 400) { start(); return; }
    setTimeout(function () { wait(n + 1); }, 25);
  })(0);
})();

/* Scroll-scrubbed VCC animations. Each .hsfig holds a tall track; its sticky frame shows an
   iframe of an unmodified VCC animation page, and scroll position picks the frame via
   window.vcc.setTime(frame). Track maths lives in vcc-track.js (window.HSTrack).
   Play runs it in real time (hidden under prefers-reduced-motion). Chapter ticks under each
   scrub come from data-scenes and seek on click. Iframes load only near the viewport. */
(function () {
  var figs = [].slice.call(document.querySelectorAll('.hsfig'));
  var reduce = matchMedia('(prefers-reduced-motion: reduce)');
  var st = new Map();
  function fmt(s) { s = Math.max(0, s); return Math.floor(s / 60) + ':' + ('0' + Math.floor(s % 60)).slice(-2); }
  function j(x, d) { try { return JSON.parse(x); } catch (e) { return d; } }
  function sceneAt(s, f) { var cur = null; s.scenes.forEach(function (c) { if (c[1] <= f) cur = c; }); return cur; }
  function label(s, f) {
    var t = fmt((f - s.start) * s.dt) + ' / ' + fmt((s.end - s.start) * s.dt), c = sceneAt(s, f);
    if (c) {
      var name = c[0].toUpperCase();
      if (s.param && c[0].indexOf(s.param.scene_prefix) === 0) name = s.param.label + ' ' + c[0].slice(s.param.scene_prefix.length);
      t += ' · ' + name;
    }
    s.lab.textContent = t;
  }
  function stop(s) { s.playing = false; s.btn.textContent = '▶ Play'; }
  function seek(s, f) {
    stop(s);
    HSTrack.scrollTo(s.fig, (f - s.start) / Math.max(1, s.end - 1 - s.start));
  }
  function ticks(s) {
    s.tk.textContent = '';
    /* scenes that overlap the window; the first one always sits at the window start */
    var sc = s.scenes.filter(function (c) { return c[2] > s.start && c[1] < s.end; });
    if (sc.length < 2) return; /* single-scene figure: nothing to chapter */
    var span = Math.max(1, s.end - 1 - s.start);
    sc.forEach(function (c) {
      var f = Math.max(c[1], s.start), pct = 100 * (f - s.start) / span;
      var b = document.createElement('button'); b.type = 'button'; b.className = 'hsfig-tick';
      b.dataset.frame = f; b.dataset.scene = c[0];
      b.setAttribute('aria-label', 'Jump to ' + c[0]);
      if (pct > 78) b.style.right = (100 - pct) + '%'; else b.style.left = pct + '%';
      if (pct > 78) b.classList.add('r');
      b.innerHTML = '<i></i><span>' + c[0].toUpperCase() + '</span>';
      b.addEventListener('click', function () { seek(s, f); });
      s.tk.appendChild(b);
    });
  }
  /* TRACK LENGTH. A figure carrying data-screens is budgeted in SCREENS of scrub
     travel, from scripts/dashboard/hs_windows_19Sep.json's `screen_budget` — the
     same unit and the same HSTrack.sizeScreens the live viewers use, so film
     figures and live viewers are budgeted on one scale. Without the attribute a
     figure falls back to the old seconds-of-film rule (HSTrack.size). */
  function hiddenArt(s) {
    /* M6: under 768 px two PURE TEXT CARDS show real HTML instead of the
       animation (the generator's .hsfig-mtext). A hidden figure gets no track
       and its iframe is never fetched — scroll track for something nobody can
       see is exactly the dead scroll the budget exists to remove. */
    return s.art && getComputedStyle(s.art).display === 'none';
  }
  function sizeOne(s) {
    if (hiddenArt(s)) { HSTrack.applyTop(s.fig); s.fig.querySelector('.hsfig-track').style.height = 'auto'; return 0; }
    s.fig.querySelector('.hsfig-track').style.height = '';
    var sc = parseFloat(s.fig.dataset.screens);
    if (sc > 0) return HSTrack.sizeScreens(s.fig, sc);
    return HSTrack.size(s.fig, s.secs);
  }
  function clamp(s, frames) {
    /* NOTE: the film ladder may ask for a window longer than the page has (e.g. ladder plans say
       beat_init 192 f, beat_4d_slices9 513 f); the film holds the last frame. On the site a
       window past the page's real frame count would be silent dead scroll, so cap it here. */
    if (frames && s.end > frames) { s.end = frames; s.secs = (s.end - s.start) / 30; sizeOne(s); ticks(s); }
  }
  figs.forEach(function (fig) {
    var s = { fig: fig, fr: fig.querySelector('iframe'), lab: fig.querySelector('.hsfig-t'), btn: fig.querySelector('.hsfig-play'), tk: fig.querySelector('.hsfig-ticks'),
      art: fig.querySelector('.hsfig-art'),
      start: +fig.dataset.start, end: +fig.dataset.end, opts: j(fig.dataset.opts, {}), scenes: j(fig.dataset.scenes, []), param: j(fig.dataset.param, null),
      dt: 1 / 30, ready: false, cur: -1, playing: false, loading: false };
    s.secs = (s.end - s.start) / 30;
    st.set(fig, s);
    s.btn.addEventListener('click', function () {
      if (reduce.matches) return;
      s.playing = !s.playing; s.btn.textContent = s.playing ? '❚❚ Pause' : '▶ Play';
      if (s.playing) { s.t0 = performance.now(); s.f0 = s.cur < s.end - 1 ? s.cur : s.start; requestAnimationFrame(function loop(now) {
        if (!s.playing) return; if (reduce.matches) { stop(s); return; }
        var f = s.f0 + (now - s.t0) / 1000 / s.dt;
        if (f >= s.end - 1) { f = s.end - 1; stop(s); }
        show(s, f); if (s.playing) requestAnimationFrame(loop); }); }
    });
    ticks(s);
  });
  function applyMotionPref() { st.forEach(function (s) { s.btn.style.display = reduce.matches ? 'none' : ''; if (reduce.matches) stop(s); }); }
  if (reduce.addEventListener) reduce.addEventListener('change', applyMotionPref); applyMotionPref();
  /* THE LAST FIGURE HAS TO BE ABLE TO FINISH. A sticky track reaches p = 1 only
     when the page can still be scrolled to `trackTop - stickyTop + travel`. For
     the LAST figure on the page there may be nothing left below it to scroll
     into: measured 19 Sep, fig-20 bottomed out at p = 0.614 and the last 39 % of
     its track — 39 % of the figure — was unreachable at any viewport. That is
     dead scroll of the worst kind: not scroll that does nothing, but a figure
     you cannot finish. One spacer at the foot of the figure block, sized to the
     exact shortfall, and every track completes. It is aria-hidden and empty.
     Re-measured from zero each time, so it never compounds. */
  function fixTail() {
    var tail = document.querySelector('.hsfig-tail');
    if (!tail) return;
    tail.style.height = '0px';
    var maxY = document.documentElement.scrollHeight - innerHeight, need = 0;
    var tracks = document.querySelectorAll('.hsfig-track');
    for (var i = 0; i < tracks.length; i++) {
      var tr = tracks[i], stk = tr.querySelector('.hsfig-stick');
      if (!stk) continue;
      var travel = Math.max(1, tr.offsetHeight - stk.offsetHeight);
      var topDoc = tr.getBoundingClientRect().top + pageYOffset;
      need = Math.max(need, (topDoc - HSTrack.top() + travel) - maxY);
    }
    if (need > 0) tail.style.height = Math.ceil(need + 8) + 'px';
  }
  window.HSFigsTail = fixTail;      /* hsnd-scroll.js sizes the live tracks after us */
  function sizeTracks() { st.forEach(sizeOne); fixTail(); }
  function show(s, f) {
    f = Math.max(s.start, Math.min(s.end - 1, Math.round(f)));
    if (f === s.cur || !s.ready) return; s.cur = f;
    try { s.fr.contentWindow.vcc.setTime(f); } catch (e) {}
    label(s, f);
  }
  function load(s) {
    if (s.fr.getAttribute('src') || s.loading || hiddenArt(s)) return; s.loading = true;
    s.fr.onload = function () {
      var w = s.fr.contentWindow;
      (function wait(n) {
        if (!w.vcc || !w.vcc.ready) { if (n < 100) setTimeout(function () { wait(n + 1); }, 100); return; }
        w.vcc.ready().then(function () { return w.vcc.setOpts(Object.assign({ chrome: 'hidden' }, s.opts)); }).catch(function () {}).then(function () {
          var d = w.vcc.duration(); s.dt = d.dt; clamp(s, d.frames); s.ready = true; s.loading = false; s.cur = -1; update(); });
      })(0);
    };
    s.fr.src = s.fr.dataset.src;
  }
  function unload(s) { if (!s.fr.getAttribute('src')) return; stop(s); s.ready = false; s.loading = false; s.cur = -1; s.fr.removeAttribute('src'); }
  function update() {
    var vh = innerHeight;
    st.forEach(function (s) {
      var r = s.fig.getBoundingClientRect();
      if (r.bottom > -1.5 * vh && r.top < 2.5 * vh) load(s); else if (r.bottom < -4 * vh || r.top > 5 * vh) unload(s);
      if (s.playing || !s.ready || hiddenArt(s)) return;
      show(s, s.start + HSTrack.progress(s.fig) * (s.end - 1 - s.start));
    });
  }
  var tick = false;
  addEventListener('scroll', function () { if (!tick) { tick = true; requestAnimationFrame(function () { tick = false; update(); }); } }, { passive: true });
  addEventListener('resize', function () { sizeTracks(); update(); }); sizeTracks(); update();
  window.HSFigs = { figs: st };
})();

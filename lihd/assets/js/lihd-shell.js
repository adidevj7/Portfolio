/* lihd-shell.js (paths are relative to the entry page, one level above lihd/):
   landing view, tabs, stage and lazy parts of the "Life in Higher Dimensions" page.
   Created 16 December; round 2 (16 Dec evening): landing view, option chips
   (A · B · C, ?opt=B), small synchronised panels under the main view (1:3 in
   4D, 1:2:2 in 5D), a body switch (?body=starred), "ralker" always in italics.
   The version before round 2 is historical/lihd-shell_16Dec_1819_before_round2.js.

   Reads window.LIHD_CONFIG (site.config.js) and window.LIHD (lihd-viewer.js).
   One viewer is alive at a time. The address:
     (no hash) or #home   the landing view (lihd-landing.js, loaded when needed)
     #4d_ralker           that tab
     #explore/<id>        Explore with that body
     ?opt=B               option B of the open tab (the chips write it)
     ?body=starred        the 4D tab's starred pre-paper body
     ?edit=1 etc.         passed to Explore as LIHD_CONFIG.flags
   Text set here is escaped and "ralker(s)" is put in <em> (LIHD.ralkerHTML). */
(function () {
  'use strict';
  var C = window.LIHD_CONFIG || {};
  var creatures = C.creatures || {};
  var tabs = (C.tabs || []).filter(function (id) {
    return id === 'method' || id === 'explore' || creatures[id];
  });
  var $ = function (id) { return document.getElementById(id); };
  var AXN = ['x', 'y', 'z', 'w', 'v'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function ralkerHTML(s) { return esc(s).replace(/\b([Rr]alkers?)\b/g, '<em>$1</em>'); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function merge(dst, src) {
    for (var k in src) {
      if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
      var v = src[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && dst[k] && typeof dst[k] === 'object' && !Array.isArray(dst[k])) merge(dst[k], v);
      else dst[k] = (v && typeof v === 'object') ? clone(v) : v;
    }
    return dst;
  }

  // query flags, passed through to Explore
  function readFlags() {
    C.flags = {};
    new URLSearchParams(location.search).forEach(function (v, k) { C.flags[k] = v; });
  }
  readFlags();
  // per-tab default palette (owner 17 Dec): creatures[id].palette, e.g. "paper-fit"; ?pal= overrides it
  function urlPal() { var q = (C.flags.pal || '').toLowerCase(); return /^(paper|paper-fit|p?1)$/.test(q) ? q : null; }
  function tabPal(c) { return urlPal() || (c && c.palette) || null; }
  function applyPalette() {
    var q = (C.flags.pal || '').toLowerCase();
    if (window.LIHD && LIHD.setPalette) LIHD.setPalette(/^(paper|paper-fit|p?1)$/.test(q) ? q : null);
  }
  applyPalette();
  function setParam(k, v) {
    var u = new URL(location.href);
    if (v == null) u.searchParams.delete(k); else u.searchParams.set(k, v);
    history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    readFlags();
    applyPalette();
  }

  if (C.title) { $('lihd-title').textContent = C.title; }
  // 17 Dec polish: page meta from C.meta (title, description, icon, preview image); the html also carries
  // static copies for crawlers
  var meta = C.meta || {};
  function setMeta(sel, attr, v) {
    if (!v) return;
    document.querySelectorAll(sel).forEach(function (el) { el.setAttribute(attr, v); });
  }
  if (meta.title) document.title = meta.title;
  setMeta('meta[property="og:title"], meta[name="twitter:title"]', 'content', meta.title);
  setMeta('meta[name="description"], meta[property="og:description"], meta[name="twitter:description"]', 'content', meta.description);
  setMeta('link[rel="icon"][type="image/svg+xml"]', 'href', meta.icon);
  setMeta('meta[property="og:image"], meta[name="twitter:image"]', 'content', meta.image);

  var links = C.links || {};
  if ($('lihd-link-home')) $('lihd-link-home').href = links.home || 'https://ajhun.com/';
  // a link left as "#" or "" is shown greyed with "soon" and does nothing (no href, aria-disabled)
  [['lihd-link-arxiv', links.arxiv], ['lihd-link-video', links.video]].forEach(function (pr) {
    var a = $(pr[0]), url = pr[1];
    if (!a) return;
    var name = a.firstChild && a.firstChild.nodeType === 3 ? a.firstChild.nodeValue : '';
    if (url && url !== '#') {
      a.href = url; a.target = '_blank'; a.rel = 'noopener';
      a.classList.remove('lihd-link-soon'); a.removeAttribute('aria-disabled');
      a.innerHTML = ''; a.appendChild(document.createTextNode(name));
      var ar = document.createElement('span'); ar.setAttribute('aria-hidden', 'true'); ar.textContent = '↗';
      a.appendChild(ar);
    } else {
      a.removeAttribute('href'); a.removeAttribute('target');
      a.classList.add('lihd-link-soon'); a.setAttribute('aria-disabled', 'true');
      a.innerHTML = ''; a.appendChild(document.createTextNode(name));
      var so = document.createElement('span'); so.className = 'lihd-soon'; so.textContent = 'soon';
      a.appendChild(so);
    }
  });

  // ---- perf 17 Dec: the viewer (lihd-viewer.js) and the tab pictures are loaded only when a tab that needs
  // them opens, not on the landing. FALLBACK_DIM is a copy of LIHD.DIM_COLOURS so the tab underline has its
  // colour before the viewer arrives; once it has loaded, its own table is used.
  var FALLBACK_DIM = { 2: '#440154', 3: '#31688e', 4: '#1f9e89', 5: '#5cb83f' };
  function dimColour(d) { return (window.LIHD && LIHD.DIM_COLOURS && LIHD.DIM_COLOURS[d]) || FALLBACK_DIM[d] || '#191A1B'; }
  var VIEWER_SRC = 'lihd/assets/js/lihd-viewer.js', viewerScript = null;
  function ensureViewer() {
    if (window.LIHD) return Promise.resolve(true);
    if (!viewerScript) {
      viewerScript = loadScript(VIEWER_SRC).then(function (ok) {
        if (!ok) { viewerScript = null; return false; }
        applyPalette();
        tabs.forEach(function (t) { if (creatures[t] && buttons[t]) buttons[t].style.setProperty('--tab-colour', dimColour(creatures[t].dim)); });
        return true;
      });
    }
    return viewerScript;
  }
  var picturesShown = false;
  function showTabPictures() {
    if (picturesShown) return;
    picturesShown = true;
    document.querySelectorAll('#lihd-tabs img[data-src]').forEach(function (im) { im.src = im.dataset.src; im.removeAttribute('data-src'); });
  }

  // ------------------------------------------------------------- tab strip
  var buttons = {};
  var homeBtn = document.createElement('button');
  homeBtn.type = 'button'; homeBtn.className = 'lihd-tab lihd-tab-home'; homeBtn.id = 'lihd-tab-home';
  homeBtn.innerHTML = '<span aria-hidden="true" class="lihd-home-icon"></span>';
  homeBtn.title = 'All views'; homeBtn.setAttribute('aria-label', 'All views');
  homeBtn.addEventListener('click', goHome);
  $('lihd-tabs-main').appendChild(homeBtn);
  $('lihd-title').addEventListener('click', function (e) { e.preventDefault(); goHome(); });

  tabs.forEach(function (id) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'lihd-tab'; b.id = 'lihd-tab-' + id;
    b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', 'false'); b.tabIndex = -1;
    b.dataset.tab = id;
    if (id === 'method' || id === 'explore') {
      b.classList.add('lihd-tab-side');
      b.textContent = id === 'method' ? (C.methodName || 'Method') : (C.exploreName || 'Explore');
      b.setAttribute('aria-controls', 'lihd-panel-' + id);
      $('lihd-tabs-side').appendChild(b);
    } else {
      var c = creatures[id];
      var col = dimColour(c.dim);
      b.style.setProperty('--tab-colour', col);
      b.setAttribute('aria-controls', 'lihd-panel-creature');
      if (c.picture) {
        var img = document.createElement('img');
        img.dataset.src = c.picture; img.alt = ''; img.width = 34; img.height = 34; img.decoding = 'async';
        b.appendChild(img);
      }
      var s = document.createElement('span'); s.innerHTML = ralkerHTML(c.label || id); b.appendChild(s);
      $('lihd-tabs-main').appendChild(b);
    }
    b.addEventListener('click', function () { go(id, true); });
    buttons[id] = b;
  });

  // keyboard: arrows move along the strip, Home/End jump
  $('lihd-tabs').addEventListener('keydown', function (e) {
    var i = tabs.indexOf(document.activeElement && document.activeElement.dataset.tab);
    if (i < 0) return;
    var j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (j === undefined) return;
    e.preventDefault();
    j = (j + tabs.length) % tabs.length;
    buttons[tabs[j]].focus();
    go(tabs[j], true);
  });

  // ---------------------------------------------------------------- panels
  var current = null, viewer = null, exploreMounted = false, landingMounted = false;
  var stage = $('lihd-stage'), status = $('lihd-status'), playBtn = $('lihd-playbtn');
  var block = $('lihd-stageblock'), smalls = $('lihd-smalls');

  function setPlayLabel(on) {
    playBtn.textContent = on ? 'Pause' : 'Play';
    playBtn.setAttribute('aria-pressed', on ? 'false' : 'true');
  }
  playBtn.addEventListener('click', function () {
    if (!viewer) return;
    if (viewer.playing) viewer.pause(); else viewer.play();
  });

  function leave(id) {
    if (!id) return;
    if (creatures[id] && viewer) { viewer.destroy(); viewer = null; }
    if (id === 'explore' && exploreMounted && window.LIHD_EXPLORE && LIHD_EXPLORE.unmount) {
      try { LIHD_EXPLORE.unmount(); } catch (e) { console.warn(e); }
      exploreMounted = false;
    }
    if (id === 'home' && landingMounted && window.LIHD_LANDING && LIHD_LANDING.unmount) {
      try { LIHD_LANDING.unmount(); } catch (e) { console.warn(e); }
      landingMounted = false;
    }
  }

  // ---- creature tabs: options, bodies, panels
  var bodyOK = {};     // pack url -> Promise<boolean> (does the json load?)
  function packExists(url) {
    if (!bodyOK[url]) {
      bodyOK[url] = fetch(url, { cache: 'no-cache' }).then(function (r) { return r.ok; }, function () { return false; });
    }
    return bodyOK[url];
  }
  function optionKeys(c) { return Object.keys(c.options || {}); }
  function currentOption(c) {
    var keys = optionKeys(c), q = (C.flags.opt || '').toUpperCase();
    if (keys.indexOf(q) >= 0) return q;
    return keys.indexOf(c.option) >= 0 ? c.option : (keys[0] || null);
  }
  function dropLabel(axes, D) {
    var dr = [];
    for (var k = 0; k < D; k++) if (axes.indexOf(k) < 0) dr.push(AXN[k]);
    return '<b>drop ' + dr.join(', ') + '</b>';
  }

  function renderSwitches(id, c, optKey, bodyKey, bodies) {
    var box = $('lihd-switches');
    box.innerHTML = '';
    if (bodies.length > 1) {
      var g = document.createElement('div');
      g.className = 'lihd-chips lihd-bodysw'; g.setAttribute('role', 'group'); g.setAttribute('aria-label', 'Body');
      bodies.forEach(function (b, i) {
        if (i) { var s = document.createElement('span'); s.className = 'lihd-chip-sep'; s.textContent = '|'; s.setAttribute('aria-hidden', 'true'); g.appendChild(s); }
        var bt = document.createElement('button');
        bt.type = 'button'; bt.className = 'lihd-chip'; bt.innerHTML = ralkerHTML(b.label);
        if (b.title) bt.title = b.title;
        bt.setAttribute('aria-pressed', b.key === bodyKey ? 'true' : 'false');
        bt.addEventListener('click', function () {
          if (b.key === bodyKey) return;
          setParam('body', b.key === 'paper' ? null : b.key);
          reopen(id);
        });
        g.appendChild(bt);
      });
      box.appendChild(g);
    }
    if (c.dim >= 4 && window.LIHD && LIHD.setPalette) {
      var curPal = /^paper/.test(tabPal(c) || '') ? 'paper' : 'p1';
      var defPal = /^paper/.test(c.palette || '') ? 'paper' : 'p1';
      var pg = document.createElement('div');
      pg.className = 'lihd-chips lihd-palsw'; pg.setAttribute('role', 'group'); pg.setAttribute('aria-label', 'Colours');
      var pl = document.createElement('span'); pl.className = 'lihd-chip-lead'; pl.textContent = 'colours'; pg.appendChild(pl);
      [['p1', 'P1', 'The site\'s palette'], ['paper', 'paper', 'The colouring of the paper\'s figures, range fitted to this body']].forEach(function (q, i) {
        if (i) { var sp = document.createElement('span'); sp.className = 'lihd-chip-sep'; sp.textContent = '|'; sp.setAttribute('aria-hidden', 'true'); pg.appendChild(sp); }
        var bp = document.createElement('button');
        bp.type = 'button'; bp.className = 'lihd-chip'; bp.textContent = q[1]; bp.title = q[2];
        bp.setAttribute('aria-pressed', q[0] === curPal ? 'true' : 'false');
        bp.addEventListener('click', function () {
          if (q[0] === curPal) return;
          // the tab's own default needs no ?pal=; the other choice is written to the address
          setParam('pal', q[0] === defPal ? null : (q[0] === 'p1' ? 'p1' : 'paper-fit'));
          reopen(id);
        });
        pg.appendChild(bp);
      });
      box.appendChild(pg);
    }
    var keys = optionKeys(c);
    if (keys.length > 1) {
      var o = document.createElement('div');
      o.className = 'lihd-chips lihd-optsw'; o.setAttribute('role', 'group'); o.setAttribute('aria-label', 'Options');
      keys.forEach(function (k, i) {
        if (i) { var s = document.createElement('span'); s.className = 'lihd-chip-sep'; s.textContent = '·'; s.setAttribute('aria-hidden', 'true'); o.appendChild(s); }
        var bt = document.createElement('button');
        bt.type = 'button'; bt.className = 'lihd-chip';
        var oo = c.options[k] || {};
        // the letter plus a word (refine 1: "P" alone said nothing); the word hides on phones
        bt.innerHTML = ralkerHTML(oo.chip || k);
        bt.title = k + ': ' + (oo.title || oo.label || '');
        bt.setAttribute('aria-label', 'Option ' + k + ': ' + (oo.title || oo.label || ''));
        bt.setAttribute('aria-pressed', k === optKey ? 'true' : 'false');
        bt.addEventListener('click', function () {
          if (k === optKey) return;
          setParam('opt', k);
          reopen(id);
        });
        o.appendChild(bt);
      });
      box.appendChild(o);
    }
  }

  function reopen(id) {
    var t = viewer ? viewer.time : null, wasPlaying = viewer ? viewer.playing : true;
    var layout = viewer && viewer.getLayout ? viewer.getLayout() : null;
    var prevOptCam = !!curOptCam;
    if (viewer) { viewer.destroy(); viewer = null; }
    openCreature(id, { time: t, playing: wasPlaying, layout: layout, prevOptCam: prevOptCam });
  }

  // ---- fit the multi-panel block to the window (desktop/tablet; phones scroll)
  // The block's height is linear in its width (aspect ratios plus fixed gaps), so two
  // measurements give the width at which block + the line under it fit below the tab strip.
  var panelC = $('lihd-panel-creature');
  function fitBlock() {
    panelC.classList.remove('lihd-fit');
    panelC.style.removeProperty('--lihd-fitw');
    stage.style.removeProperty('max-height');
    if (window.innerWidth <= 700 || panelC.hidden) return;
    if (!block.classList.contains('lihd-multi')) {
      // one view (3D): cap the stage height so the line under it stays in the window
      var und = document.querySelector('#lihd-panel-creature .lihd-under');
      var top1 = stage.getBoundingClientRect().top + window.scrollY;
      stage.style.maxHeight = Math.max(320, window.innerHeight - top1 - (und ? und.offsetHeight : 44) - 14) + 'px';
      return;
    }
    var full = block.clientWidth;
    var h1 = block.offsetHeight;
    panelC.classList.add('lihd-fit');
    panelC.style.setProperty('--lihd-fitw', Math.round(full * 0.6) + 'px');
    var w2 = block.clientWidth, h2 = block.offsetHeight;
    var slope = (h1 - h2) / Math.max(1, full - w2), icpt = h1 - slope * full;
    var under = document.querySelector('#lihd-panel-creature .lihd-under');
    var top = block.getBoundingClientRect().top + window.scrollY;
    // twice: the line under the block may wrap once the block is narrower
    for (var pass = 0; pass < 2; pass++) {
      var avail = window.innerHeight - top - (under ? under.offsetHeight : 44) - 12;
      var w = slope > 0 ? Math.floor((avail - icpt) / slope) : full;
      if (w >= full) { panelC.classList.remove('lihd-fit'); panelC.style.removeProperty('--lihd-fitw'); return; }
      panelC.style.setProperty('--lihd-fitw', Math.max(Math.min(full, 420), w) + 'px');
    }
  }
  window.addEventListener('resize', function () { if (viewer) fitBlock(); });

  var openSeq = 0, curOptCam = false;
  function openCreature(id, keep) {
    var seq = ++openSeq;
    var c = creatures[id];
    // bodies: the paper champion plus extras that exist (e.g. the starred pre-paper 4D body)
    var extras = c.bodies || [];
    Promise.all(extras.map(function (b) { return packExists(b.pack); })).then(function (ok) {
      if (seq !== openSeq || current !== id) return;
      var bodies = [{ key: 'paper', label: c.bodyLabel || 'paper champion', pack: c.pack, caption: c.caption }];
      extras.forEach(function (b, i) { if (ok[i]) bodies.push(b); });
      var want = C.flags.body || 'paper', body = bodies[0];
      bodies.forEach(function (b) { if (b.key === want) body = b; });
      build(id, c, body, bodies, keep || {});
    });
  }

  function build(id, c, body, bodies, keep) {
    var optKey = currentOption(c), o = optKey ? (c.options[optKey] || {}) : {};
    var view = merge(clone(c.view || {}), o.view || {});
    // an option with its own camera (3D C) always opens with that camera, by chip or by ?opt=;
    // the visitor's dragged cameras carry over only between options that have none (fix 17 Dec)
    var optCam = !!(o.view && o.view.camera);
    if (keep.layout && (optCam || keep.prevOptCam)) keep.layout = keep.layout.map(function (e) { return { axes: e.axes, label: e.label, cam: null, freeB: null }; });
    curOptCam = optCam;
    if (body.view) merge(view, body.view);
    var small = o.small || c.small || [];
    var swap = small.length > 0 && o.swap !== false;   // round 3: tap a small view to enlarge it, in every option
    var smallColour = o.smallColour || (view.colour && view.colour.by === 'drop' ? { by: 'drop' } : null);
    $('lihd-caption').innerHTML = ralkerHTML(body.caption || c.caption || '');
    renderSwitches(id, c, optKey, body.key, bodies);
    status.textContent = 'Loading';
    setPlayLabel(false);
    if (!window.LIHD) { status.textContent = 'The viewer did not load'; return; }

    smalls.innerHTML = '';
    smalls.className = 'lihd-smalls lihd-smalls-' + small.length;
    block.classList.toggle('lihd-multi', small.length > 0);
    var panels = small.map(function (s) {
      var d = document.createElement('div');
      d.className = 'lihd-small' + (swap ? ' lihd-small-swap' : '');
      if (swap) d.title = 'Tap to show this view large';
      smalls.appendChild(d);
      var pv = { axes: s.axes };
      var col = s.colour || smallColour || view.colour;
      if (col) pv.colour = clone(col);
      if (s.camera) pv.camera = s.camera;
      return { el: d, view: pv, label: dropLabel(s.axes, c.dim) };
    });
    fitBlock();
    if (LIHD.setPalette) LIHD.setPalette(tabPal(c));      // this tab's palette (its default, or ?pal=)
    var v = LIHD.createViewer(stage, {
      pack: body.pack, view: view, controls: 'min', host: block,
      panels: panels.length ? panels : null,
      label: panels.length ? dropLabel(view.axes || [], c.dim) : null,
      measure: C.flags.measure === '1'
    });
    viewer = v;
    if (swap) v.on('panelclick', function (i) { if (i > 0) v.swapPanels(0, i); });
    v.on('play', function () { if (viewer === v) setPlayLabel(true); });
    v.on('pause', function () { if (viewer === v) setPlayLabel(false); });
    v.ready.then(function () {
      if (viewer !== v) return;
      status.textContent = '';
      if (keep.layout && v.setLayout) v.setLayout(keep.layout);
      if (keep.time != null) v.seek(keep.time);
      if (keep.playing === false) v.pause();
      setPlayLabel(v.playing);
    }, function (err) {
      if (viewer !== v) return;
      status.textContent = /WebGL/.test(String(err)) ? 'This view needs WebGL 2' : 'Could not load this body';
      console.warn(err);
    });
  }

  var methodLoaded = false;
  function openMethod() {
    if (methodLoaded) return;
    methodLoaded = true;
    var panel = $('lihd-panel-method'), msg = $('lihd-method-status');
    fetch('lihd/method/index.html').then(function (r) {
      if (!r.ok) throw new Error(r.status);
      var f = document.createElement('iframe');
      f.className = 'lihd-method-frame'; f.title = C.methodName || 'Method';
      f.src = 'lihd/method/index.html' + (location.search || '');
      panel.appendChild(f); msg.hidden = true;
    }).catch(function () { msg.textContent = 'In preparation'; methodLoaded = false; });
  }

  function loadScript(src) {
    return new Promise(function (res) {
      var s = document.createElement('script');
      s.src = src; s.onload = function () { res(true); }; s.onerror = function () { res(false); };
      document.body.appendChild(s);
    });
  }
  var exploreScript = null;
  function openExplore() {
    var box = $('lihd-explore'), msg = $('lihd-explore-status');
    function mount() {
      if (window.LIHD_EXPLORE && LIHD_EXPLORE.mount) {
        msg.hidden = true;
        try { LIHD_EXPLORE.mount(box, C); exploreMounted = true; } catch (e) { console.warn(e); }
      } else { msg.hidden = false; }
    }
    if (window.LIHD_EXPLORE) { mount(); return; }
    if (!exploreScript) {
      exploreScript = loadScript('lihd/assets/js/lihd-explore.js').then(function (ok) { if (!ok) exploreScript = null; });
    }
    exploreScript.then(function () { if (current === 'explore') mount(); });
  }

  // ---- landing view
  var landingScript = null;
  function openLanding() {
    var box = $('lihd-panel-home');
    function fallback() {
      box.innerHTML = '';
      var ul = document.createElement('ul'); ul.className = 'lihd-fallback';
      tabs.forEach(function (t) {
        var li = document.createElement('li'), a = document.createElement('a');
        a.href = '#' + t;
        a.innerHTML = creatures[t] ? ralkerHTML(creatures[t].label || t)
                                   : esc(t === 'method' ? (C.methodName || 'Method') : (C.exploreName || 'Explore'));
        a.addEventListener('click', function (e) { e.preventDefault(); openFromLanding(t); });
        li.appendChild(a); ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    function mount() {
      if (current !== 'home') return;
      if (window.LIHD_LANDING && LIHD_LANDING.mount) {
        try { box.innerHTML = ''; LIHD_LANDING.mount(box, C, openFromLanding); landingMounted = true; return; }
        catch (e) { console.warn(e); }
      }
      fallback();
    }
    if (window.LIHD_LANDING) { mount(); return; }
    if (!document.querySelector('link[href="lihd/assets/css/lihd-landing.css"]')) {
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'lihd/assets/css/lihd-landing.css';
      document.head.appendChild(l);
    }
    if (!landingScript) landingScript = loadScript('lihd/assets/js/lihd-landing.js');
    landingScript.then(mount);
  }
  function openFromLanding(id) {
    history.pushState(null, '', location.pathname + location.search + '#' + id);
    go(id, false);
  }
  function goHome() {
    if (current === 'home') return;
    var u = new URL(location.href);
    u.searchParams.delete('opt'); u.searchParams.delete('body'); u.searchParams.delete('pal');
    history.pushState(null, '', u.pathname + u.search);
    readFlags();
    go('home', false);
  }

  function go(id, push) {
    // '#explore/5d_ralker' = the Explore tab with that creature open (16 Dec audit)
    var parts = String(id || '').split('/'), sub = parts[1] || null;
    id = parts[0];
    if (!id || id === 'home') id = 'home';
    else if (tabs.indexOf(id) < 0) { id = 'home'; sub = null; }
    // Explore accepts any body id (creatures or explore.bodies); Explore itself validates it
    if (id !== 'explore') sub = null;
    C.exploreInitial = sub;
    if (id === current) {
      if (sub && exploreMounted && window.LIHD_EXPLORE && LIHD_EXPLORE.choose) LIHD_EXPLORE.choose(sub);
      return;
    }
    // ?opt and ?body belong to the tab they were set on
    if (current && current !== 'home' && (C.flags.opt || C.flags.body || C.flags.pal)) {
      var u = new URL(location.href);
      u.searchParams.delete('opt'); u.searchParams.delete('body'); u.searchParams.delete('pal');
      history.replaceState(history.state, '', u.pathname + u.search + u.hash);
      readFlags();
    }
    applyPalette();                 // back to ?pal= or the site palette; a body tab sets its own in build()
    leave(current);
    current = id;
    var home = id === 'home';
    document.body.classList.toggle('lihd-at-home', home);
    $('lihd-tabs').hidden = home;
    tabs.forEach(function (t) {
      var on = t === id;
      buttons[t].setAttribute('aria-selected', on ? 'true' : 'false');
      buttons[t].tabIndex = on ? 0 : -1;
    });
    var kind = home ? 'home' : (creatures[id] ? 'creature' : id);
    ['home', 'creature', 'method', 'explore'].forEach(function (k) {
      var p = $('lihd-panel-' + k);
      p.hidden = k !== kind;
      if (k === kind && !home) p.setAttribute('aria-labelledby', 'lihd-tab-' + id);
    });
    if (home) { openLanding(); return; }
    var b = buttons[id];
    var strip = b.parentNode;
    if (strip.scrollWidth > strip.clientWidth) {
      var l0 = b.offsetLeft - strip.offsetLeft, r0 = l0 + b.offsetWidth;
      if (l0 < strip.scrollLeft || r0 > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = Math.max(0, l0 - 24);
    }
    if (push && location.hash !== '#' + id) history.replaceState(null, '', location.pathname + location.search + '#' + id);
    showTabPictures();
    if (kind === 'method') { openMethod(); return; }
    if (kind === 'creature') status.textContent = 'Loading';
    ensureViewer().then(function (ok) {
      if (current !== id) return;
      if (!ok && kind === 'creature') { status.textContent = 'The viewer did not load'; return; }
      if (kind === 'creature') openCreature(id); else openExplore();
    });
  }

  function route() { readFlags(); go(location.hash.slice(1), false); }
  window.addEventListener('hashchange', route);
  window.addEventListener('popstate', route);
  route();

  // for the Explore and landing modules and for debugging
  window.LIHD_SHELL = {
    current: function () { return current; },
    viewer: function () { return viewer; },
    open: function (id) { if (current === 'home') openFromLanding(id); else go(id, true); },
    home: goHome,
    ralkerHTML: ralkerHTML
  };
})();

/* lihd-landing.js: the landing view of "Life in Higher Dimensions" (16 December, round 2).
   Paths are relative to the entry page (one level above lihd/).

   The page opens (no hash, or #home) on cards only: one per tab, in the order
   of LIHD_CONFIG.tabs, the body tabs first and Method and Explore set apart,
   as on the tab strip. Each card shows a small pre-rendered still of the tab
   (lihd/assets/img/preview_<tab id>.webp, made by
   VCC/scripts/dashboard/render_lihd_previews_16Dec_*.py from the real viewer),
   the tab label and one short line. No data pack is loaded here.

   API (called by lihd-shell.js)
     window.LIHD_LANDING.mount(container, config, open)
         container : the element to fill (<section id="lihd-panel-home">)
         config    : window.LIHD_CONFIG
         open      : function (tabId), called when a card is chosen
     window.LIHD_LANDING.unmount()

   Layout (round 3, 17 Dec, owner: "let there be 5 ...; the 6th is Explore and the 7th, which
   is full width, is the Methods explainer"): the body tabs and then Explore in a grid, 3 x 2 on
   wide screens and 2 x 3 on narrow or portrait ones, sized to fill the window above a
   full-width Method banner (the grid that shows the pictures larger wins). Method is always
   the banner, wherever it sits in config.tabs; its picture is the wide preview_method.webp. ?grid=3x2 or ?grid=2x3 in the address (or
   LIHD_CONFIG.landing.grid) forces one. Very short windows (phone landscape) keep the
   natural 16:9 size and scroll; phones (< 700 px wide) use two columns.

   Optional config fields read here (all have defaults):
     creatures[id].short    the card line (default: the caption up to its first colon)
     creatures[id].preview  the card picture (default: lihd/assets/img/preview_<id>.webp,
                            then creatures[id].picture if that fails)
     landing.method / landing.explore   the card lines of Method and Explore
   Classic script; no library; loads lihd/assets/css/lihd-landing.css itself if the
   page has not. */
(function () {
  'use strict';

  var CSS = 'lihd/assets/css/lihd-landing.css';
  var IMG = 'lihd/assets/img/preview_';
  var DIM_COLOUR = { 2: '#440154', 3: '#31688e', 4: '#1f9e89', 5: '#5cb83f' };
  var SIDE_LINE = {
    method: 'How the bodies are built, evolved and trained.',
    explore: 'Every champion, cut and coloured.'
  };
  // thin ink drawings, 24 x 24, stroke = currentColor
  var ICON = {
    // one of the paper's cells: the octahedron of the 3D lattice, a projected wireframe
    // (the three edges behind are dashed)
    method:
      '<svg class="lihd-land-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      '<g fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round">' +
      '<path d="M12 2.5 L3.5 12.5 L10 15.5 Z M12 2.5 L10 15.5 L20.5 11.5 Z M12 21.5 L3.5 12.5 L10 15.5 Z M12 21.5 L10 15.5 L20.5 11.5 Z"/>' +
      '<path d="M12 2.5 L14 8.5 M12 21.5 L14 8.5 M3.5 12.5 L14 8.5 L20.5 11.5" stroke-dasharray="1.4 1.6" stroke-width="0.9"/>' +
      '</g></svg>',
    // a magnifying glass
    explore:
      '<svg class="lihd-land-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      '<g fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round">' +
      '<circle cx="10" cy="10" r="6.5"/><path d="M14.8 14.8 L21 21" stroke-width="1.6"/>' +
      '</g></svg>'
  };

  // The Method banner (17 Dec: the owner chose the Fable agent's version A, Pareto front as a
  // staircase). Wide screens get the 5:1 picture, phones (the landing's phone layout, < 700 px)
  // the 5:2 one; each list is tried in order, so the older files stand in until the newer exist.
  // Override with LIHD_CONFIG.landing.methodBanner = { wide: [...], phone: [...] }.
  var BANNER_DIR = 'lihd/assets/img/method_banner_17Dec/';
  var BANNER = {
    wide: [BANNER_DIR + 'method_banner_A_stair_jbm_2000x400.webp', BANNER_DIR + 'method_banner_A_stair_2000x400.webp',BANNER_DIR + 'method_banner_A_2000x400.webp',
           IMG + 'method.webp'],
    phone: [BANNER_DIR + 'method_banner_A_phone_stair_jbm_1560x624.webp', BANNER_DIR + 'method_banner_A_phone_stair_1560x624.webp',BANNER_DIR + 'method_banner_A_phone_1560x624.webp',
            IMG + 'method.webp']
  };
  var PHONE_MQ = '(max-width: 699px)';

  var root = null, offs = [], raf = 0;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  // the word "ralker" is always shown in italics
  function words(s) { return esc(s).replace(/\b(ralkers?)\b/gi, '<em>$1</em>'); }

  function shortLine(c) {
    if (c.short) return c.short;
    var s = String(c.caption || '');
    var i = s.indexOf(':');
    s = (i > 0 ? s.slice(0, i) : s).trim();
    return s ? s.replace(/[.,;]$/, '') + '.' : '';
  }

  function ensureCss() {
    var links = document.querySelectorAll('link[rel="stylesheet"]');
    for (var i = 0; i < links.length; i++) {
      if ((links[i].getAttribute('href') || '').indexOf('lihd-landing.css') >= 0) return;
    }
    var l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = CSS;
    document.head.appendChild(l);
  }

  function on(el, ev, fn) { el.addEventListener(ev, fn); offs.push(function () { el.removeEventListener(ev, fn); }); }

  function card(id, C, open, side, banner) {
    var creatures = C.creatures || {};
    var c = creatures[id] || {};
    var label, line, pics, colour = '';
    var mq = null, bannerSet = null;
    if (side) {
      label = id === 'method' ? (C.methodName || 'Method') : (C.exploreName || 'Explore');
      line = (C.landing && C.landing[id]) || SIDE_LINE[id] || '';
      pics = [IMG + id + '.webp'];
      if (banner && id === 'method') {
        bannerSet = (C.landing && C.landing.methodBanner) || BANNER;
        mq = window.matchMedia ? window.matchMedia(PHONE_MQ) : null;
        pics = (mq && mq.matches ? bannerSet.phone : bannerSet.wide).slice();
      }
    } else {
      label = c.label || id;
      line = shortLine(c);
      pics = [c.preview || IMG + id + '.webp'];
      if (c.picture) pics.push(c.picture);
      colour = DIM_COLOUR[c.dim] || '';
    }

    var li = document.createElement('li');
    li.className = 'lihd-land-item' + (side ? ' lihd-land-side lihd-land-' + id : '') + (banner ? ' lihd-land-wide' : '');
    var a = document.createElement('a');
    a.className = 'lihd-land-card';
    a.href = '#' + encodeURIComponent(id);
    a.setAttribute('data-tab', id);
    if (colour) a.style.setProperty('--card-colour', colour);

    var fig = document.createElement('span');
    fig.className = 'lihd-land-pic';
    var img = document.createElement('img');
    img.alt = '';                      // the label says what it is
    img.decoding = 'async';
    img.width = 480; img.height = 270;
    var k = 0;
    img.onerror = function () {
      k++;
      if (k < pics.length) img.src = pics[k];
      else { img.remove(); fig.classList.add('lihd-land-pic-empty'); }
    };
    img.src = pics[0];
    fig.appendChild(img);
    if (mq) {          // the banner: swap the picture when the layout crosses the phone width
      var swap = function () {
        pics = (mq.matches ? bannerSet.phone : bannerSet.wide).slice();
        k = 0; fig.classList.remove('lihd-land-pic-empty');
        if (!img.parentNode) fig.appendChild(img);
        img.src = pics[0];
      };
      if (mq.addEventListener) on(mq, 'change', swap);
      else if (mq.addListener) { mq.addListener(swap); offs.push(function () { mq.removeListener(swap); }); }
    }
    if (pics.length > 1 && !mq) img.addEventListener('load', function () {
      if (k > 0) fig.classList.add('lihd-land-pic-thumb');   // the small tab picture stands in
    });

    var txt = document.createElement('span');
    txt.className = 'lihd-land-text';
    txt.innerHTML =
      '<span class="lihd-land-label">' + (side ? (ICON[id] || '') : '') +
      '<span class="lihd-land-name">' + words(label) + '</span></span>' +
      (line ? '<span class="lihd-land-line">' + words(line) + '</span>' : '');

    a.appendChild(fig);
    a.appendChild(txt);
    on(a, 'click', function (e) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;  // new tab etc.: let the link work
      e.preventDefault();
      open(id);
    });
    li.appendChild(a);
    return li;
  }

  function mount(container, config, open) {
    unmount();
    ensureCss();
    var C = config || window.LIHD_CONFIG || {};
    open = open || function (id) { location.hash = '#' + id; };
    var creatures = C.creatures || {};
    var tabs = (C.tabs || []).filter(function (id) {
      return creatures[id] || id === 'method' || id === 'explore';
    });
    // the grid: every tab but Method, in config order (the body tabs, then Explore);
    // Method is the full-width banner under the grid, wherever it sits in config.tabs
    var bodies = tabs.filter(function (id) { return id !== 'method'; });
    var sides = tabs.filter(function (id) { return id === 'method'; });

    root = document.createElement('div');
    root.className = 'lihd-landing';
    root.setAttribute('data-n', String(bodies.length));
    var nav = document.createElement('nav');
    nav.setAttribute('aria-label', 'Views');

    var ul = document.createElement('ul');
    ul.className = 'lihd-land-grid lihd-land-bodies';
        bodies.forEach(function (id) { ul.appendChild(card(id, C, open, !creatures[id])); });
    nav.appendChild(ul);

    var ul2 = null;
    if (sides.length) {
      ul2 = document.createElement('ul');
      ul2.className = 'lihd-land-grid lihd-land-sides lihd-land-banner';
      sides.forEach(function (id) { ul2.appendChild(card(id, C, open, true, true)); });
      nav.appendChild(ul2);
    }
    root.appendChild(nav);

    // with ?edit=1: a quiet link to the round-3 options page (keeps the query)
    var edit = (C.flags && C.flags.edit === '1');
    try { edit = edit || new URLSearchParams(location.search).get('edit') === '1'; } catch (e) { /* old browser */ }
    if (edit) {
      var p = document.createElement('p');
      p.className = 'lihd-land-edit';
      var l = document.createElement('a');
      l.href = 'lihd-options.html' + (location.search || '?edit=1');
      l.textContent = 'Options page (round 3)';
      p.appendChild(l);
      root.appendChild(p);
    }
    container.appendChild(root);

    var q = '';
    try { q = new URLSearchParams(location.search).get('grid') || ''; } catch (e) { /* old browser */ }
    var forced = /^(3x2|2x3)$/.test(q) ? q : ((C.flags && C.flags.grid) || (C.landing && C.landing.grid) || '');
    if (!/^(3x2|2x3)$/.test(forced)) forced = '';
    var relayout = function () { layout(ul, ul2, forced); layout(ul, ul2, forced); };
    relayout();
    on(window, 'resize', function () { cancelAnimationFrame(raf); raf = requestAnimationFrame(relayout); });
    // fonts or pictures arriving can change the text height
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (root) relayout(); });
  }

  // Size the body cards so the grid fills the window above the Method / Explore row.
  function layout(ul, ul2, forced) {
    if (!root) return;
    var vw = window.innerWidth, vh = window.innerHeight;
    var narrow = vw < 700;
    var W = root.clientWidth;
    var gapX = narrow ? 14 : 22, gapY = narrow ? 20 : 22;
    var n = ul.children.length || 1;
    var set = function (c, cardW, picH, fit) {
      root.style.setProperty('--cols', String(c));
      root.style.setProperty('--card-w', Math.floor(cardW) + 'px');
      root.style.setProperty('--pic-h', Math.floor(picH) + 'px');
      root.style.setProperty('--grid-w', Math.ceil(c * Math.floor(cardW) + (c - 1) * gapX) + 'px');
      root.setAttribute('data-grid', c + 'x' + Math.ceil(n / c));
      root.setAttribute('data-fit', fit ? 'window' : 'natural');
    };
    var natural = function (c) {
      var cw = (W - (c - 1) * gapX) / c;
      set(c, cw, cw * 9 / 16, false);
    };
    if (narrow) { natural(forced === '3x2' ? 3 : 2); return; }

    var top = root.getBoundingClientRect().top + window.pageYOffset;
    var sidesH = 0;
    if (ul2) {
      var cs = getComputedStyle(ul2);
      sidesH = ul2.offsetHeight + parseFloat(cs.marginTop || 0);
    }
    var textH = 0;
    Array.prototype.forEach.call(ul.querySelectorAll('.lihd-land-text'), function (t) { textH = Math.max(textH, t.offsetHeight); });
    textH += 12;                                   // the gap between picture and words
    var avail = vh - top - 36;                     // keep a margin under the Method / Explore row
    var choices = forced ? [forced] : ['3x2', '2x3'];
    var best = null;
    choices.forEach(function (g) {
      var c = +g[0], r = Math.ceil(n / c);
      var cellW = (W - (c - 1) * gapX) / c, nat = cellW * 9 / 16;
      var ph = (avail - sidesH - (r - 1) * gapY) / r - textH;
      ph = Math.min(ph, nat);
      var w = Math.min(cellW, ph * 16 / 9);
      var area = ph > 0 ? w * ph : 0;
      if (!best || area > best.area) best = { c: c, cellW: cellW, nat: nat, ph: ph, w: w, area: area };
    });
    if (best.ph < 0.5 * best.nat) {                // too short to fit (phone landscape): natural size, scroll
      natural(forced ? +forced[0] : (vw > vh ? 3 : 2));
      return;
    }
    set(best.c, best.w, best.ph, true);
  }

  function unmount() {
    cancelAnimationFrame(raf);
    offs.forEach(function (f) { f(); });
    offs = [];
    if (root && root.parentNode) root.parentNode.removeChild(root);
    root = null;
  }

  window.LIHD_LANDING = { mount: mount, unmount: unmount };
})();

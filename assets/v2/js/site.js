/* Shared page behaviour: navigation, in-view triggers, counters, copy buttons,
   bar charts and in-cell table bars. No dependencies. */
(function (root) {
  'use strict';

  var doc = document;
  var reduceMotion = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function each(list, fn) { Array.prototype.forEach.call(list, fn); }
  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  /* Run fn once when the node first scrolls into view. */
  function onView(node, fn, margin) {
    if (!root.IntersectionObserver) { fn(node); return; }
    var io = new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting) { io.disconnect(); fn(node); }
    }, { rootMargin: margin || '0px 0px -12% 0px' });
    io.observe(node);
  }

  /* ---- navigation ------------------------------------------------------- */

  function initNav() {
    var toggle = doc.querySelector('.nav__toggle');
    var menu = doc.querySelector('.nav__menu');
    if (toggle && menu) {
      toggle.addEventListener('click', function () {
        var open = menu.classList.toggle('is-open');
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      menu.addEventListener('click', function (e) {
        if (e.target.tagName === 'A') { menu.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); }
      });
    }
    var links = doc.querySelectorAll('.nav__links a[href^="#"]');
    if (!links.length || !root.IntersectionObserver) return;
    var map = {};
    each(links, function (a) { map[a.getAttribute('href').slice(1)] = a; });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        each(links, function (a) { a.classList.remove('is-current'); });
        var a = map[e.target.id];
        if (a) a.classList.add('is-current');
      });
    }, { rootMargin: '-35% 0px -60% 0px' });
    Object.keys(map).forEach(function (id) {
      var s = doc.getElementById(id);
      if (s) io.observe(s);
    });
  }

  /* ---- counters --------------------------------------------------------- */

  function fmt(n, decimals) {
    var s = n.toFixed(decimals || 0);
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }
  function initCounts() {
    each(doc.querySelectorAll('[data-count]'), function (node) {
      var target = parseFloat(node.getAttribute('data-count'));
      var dec = parseInt(node.getAttribute('data-dec') || '0', 10);
      var suffix = node.getAttribute('data-suffix') || '';
      if (reduceMotion) { node.textContent = fmt(target, dec) + suffix; return; }
      onView(node, function () {
        var start = null;
        root.requestAnimationFrame(function step(now) {
          if (start === null) start = now;
          var p = Math.min(1, (now - start) / 1400);
          var e = 1 - Math.pow(1 - p, 3);
          node.textContent = fmt(target * e, dec) + suffix;
          if (p < 1) root.requestAnimationFrame(step);
        });
      }, '0px');
    });
  }

  /* ---- copy buttons ----------------------------------------------------- */

  function initCopy() {
    each(doc.querySelectorAll('.code'), function (box) {
      var pre = box.querySelector('pre');
      if (!pre) return;
      var b = el('button', 'copy', 'Copy');
      b.type = 'button';
      b.addEventListener('click', function () {
        var text = pre.getAttribute('data-copy') || pre.textContent;
        function done() { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 1600); }
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () {});
        else {
          var ta = el('textarea'); ta.value = text; doc.body.appendChild(ta); ta.select();
          try { doc.execCommand('copy'); done(); } catch (err) { /* clipboard unavailable */ }
          doc.body.removeChild(ta);
        }
      });
      box.appendChild(b);
    });
  }

  /* ---- bar charts ------------------------------------------------------- */

  /* rows: [{name, v}], opts: {min, max, decimals} */
  function bars(host, rows, opts) {
    opts = opts || {};
    var min = opts.min === undefined ? 0 : opts.min;
    var max = opts.max === undefined ? 1 : opts.max;
    var dec = opts.decimals === undefined ? 4 : opts.decimals;
    var best = -Infinity;
    rows.forEach(function (r) { if (r.v > best) best = r.v; });
    var existing = host.querySelectorAll('.bar');
    var reuse = existing.length === rows.length;
    if (!reuse) host.innerHTML = '';
    rows.forEach(function (r, i) {
      var row, fill, val, name;
      if (reuse) {
        row = existing[i];
        name = row.querySelector('.bar__name'); fill = row.querySelector('.bar__fill'); val = row.querySelector('.bar__val');
      } else {
        row = el('div', 'bar');
        name = el('div', 'bar__name');
        var track = el('div', 'bar__track'); fill = el('div', 'bar__fill'); track.appendChild(fill);
        val = el('div', 'bar__val');
        row.appendChild(name); row.appendChild(track); row.appendChild(val);
        host.appendChild(row);
      }
      name.textContent = r.name;
      val.textContent = r.v.toFixed(r.dec === undefined ? dec : r.dec);
      row.classList.toggle('is-top', r.v === best);
      var w = Math.max(0, Math.min(1, (r.v - min) / (max - min))) * 100;
      if (reuse || host.classList.contains('is-in')) fill.style.width = w + '%';
      else fill.setAttribute('data-w', w);
    });
    if (!reuse && !host.classList.contains('is-in')) {
      onView(host, function () {
        host.classList.add('is-in');
        each(host.querySelectorAll('.bar__fill'), function (f) { f.style.width = f.getAttribute('data-w') + '%'; });
      });
    }
  }

  /* segmented control: buttons with data-key; calls fn(key) */
  function segmented(node, fn) {
    var btns = node.querySelectorAll('button');
    each(btns, function (b) {
      b.type = 'button';
      b.addEventListener('click', function () {
        each(btns, function (o) { o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
        fn(b.getAttribute('data-key'));
      });
    });
  }

  /* cells with class "barcell" and a numeric text get a small bar scaled to
     the table's data-min / data-max (default 0..1). */
  function initBarCells(scope) {
    each((scope || doc).querySelectorAll('table[data-bars]'), function (t) {
      var min = parseFloat(t.getAttribute('data-min') || '0');
      var max = parseFloat(t.getAttribute('data-max') || '1');
      each(t.querySelectorAll('td.barcell'), function (td) {
        var v = parseFloat(td.textContent);
        if (isNaN(v)) return;
        var i = td.querySelector('i') || td.appendChild(el('i'));
        i.setAttribute('data-w', Math.max(0, Math.min(1, (v - min) / (max - min))) * 100);
      });
      onView(t, function () {
        each(t.querySelectorAll('td.barcell i'), function (i) { i.style.width = i.getAttribute('data-w') + '%'; });
      });
    });
  }

  /* boxes that scroll sideways on narrow screens get a short hint until used */
  function scrollHints() {
    each(doc.querySelectorAll('.scrollx'), function (box) {
      box.classList.toggle('can-scroll', box.scrollWidth > box.clientWidth + 4);
      if (box.getAttribute('data-hint')) return;
      box.setAttribute('data-hint', '1');
      box.addEventListener('scroll', function () { if (box.scrollLeft > 8) box.classList.add('did-scroll'); }, { passive: true });
    });
  }

  function initInView() {
    each(doc.querySelectorAll('.js-inview'), function (n) {
      onView(n, function () { n.classList.add('is-in'); });
    });
  }

  root.Site = { each: each, el: el, onView: onView, bars: bars, segmented: segmented, initBarCells: initBarCells, fmt: fmt, reduceMotion: reduceMotion, scrollHints: scrollHints };

  doc.addEventListener('DOMContentLoaded', function () {
    initNav(); initCounts(); initCopy(); initBarCells(); initInView(); scrollHints();
    root.addEventListener('resize', scrollHints);
    root.addEventListener('load', scrollHints);
    // live band
    each(doc.querySelectorAll('canvas[data-montage]'), function (c) {
      if (!root.EEG) return;
      var m = root.EEG.montage(c, { mode: c.getAttribute('data-montage') });
      var btn = doc.querySelector('.band__pause');
      if (btn) {
        btn.textContent = m.running ? 'Pause' : 'Play';
        btn.addEventListener('click', function () { btn.textContent = m.toggle() ? 'Pause' : 'Play'; });
      }
    });
    each(doc.querySelectorAll('canvas[data-trace]'), function (c) {
      if (!root.EEG) return;
      var tr = root.EEG.trace(c, c.getAttribute('data-trace'));
      onView(c, function () { tr.play(); });
      var card = c.closest ? c.closest('.morph') : null;
      if (card) card.addEventListener('pointerenter', function () { tr.play(); });
    });
  });
})(window);

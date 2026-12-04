/* PHASE page: the live "physiological targets" demo and the result charts.
   The demo computes its numbers from a synthetic 1 kHz trace in the browser,
   following the target definitions in the paper's Appendix B.2. */
(function (root) {
  'use strict';
  var S = root.Site, doc = document, TAU = Math.PI * 2;

  /* ======================================================================
     Target demo
     ====================================================================== */

  function makeSignal(N) {
    // microvolts at 1 kHz: slow rhythms, one spike with a ripple, one fast ripple
    var x = new Float32Array(N), i, t, d;
    var seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; }
    var lp = 0;
    for (i = 0; i < N; i++) {
      t = i / 1000;
      lp = 0.92 * lp + 0.08 * rnd() * 60;
      var v = 34 * Math.sin(TAU * 1.9 * t + 0.6) + 16 * Math.sin(TAU * 6.2 * t + 1.1)
        + 11 * Math.sin(TAU * 10.4 * t) * (0.6 + 0.4 * Math.sin(TAU * 0.5 * t)) + 6 * Math.sin(TAU * 21 * t + 2) + lp;
      d = t - 0.92;
      v += -170 * Math.exp(-Math.pow(d / 0.016, 2)) + 85 * Math.exp(-Math.pow((d - 0.11) / 0.075, 2));
      v += 30 * Math.exp(-Math.pow(d / 0.03, 2)) * Math.sin(TAU * 128 * d);
      d = t - 1.78;
      v += 15 * Math.exp(-Math.pow(d / 0.022, 2)) * Math.sin(TAU * 310 * d);
      x[i] = v;
    }
    return x;
  }

  function reflect(i, N) {
    if (i < 0) i = -i;
    if (i >= N) i = 2 * (N - 1) - i;
    if (i < 0) i = 0;
    return i;
  }

  function buildDemo() {
    var top = doc.getElementById('demo-wave');
    if (!top) return;
    var cW = doc.getElementById('demo-w'), cH = doc.getElementById('demo-h');
    var ampHost = doc.getElementById('demo-a'), readout = doc.getElementById('demo-read');
    var N = 2400, PATCH = 128, STRIDE = 32;
    var x = makeSignal(N);
    var nTok = Math.floor((N - PATCH) / STRIDE) + 1;

    // 64 wavelet centre frequencies: 24 log-spaced 2-80 Hz, 40 linear above 80 up to 450 Hz
    var freqs = [], i, k;
    for (i = 0; i < 24; i++) freqs.push(2 * Math.pow(40, i / 23));
    for (i = 1; i <= 40; i++) freqs.push(80 + (450 - 80) * i / 40);

    // Morlet kernels (sigma_t = 3 / f), truncated at three sigma
    var kern = freqs.map(function (f) {
      var sig = 3 / f * 1000, half = Math.min(Math.ceil(3 * sig), 4000);
      var re = new Float32Array(2 * half + 1), im = new Float32Array(2 * half + 1), sum = 0;
      for (var j = -half; j <= half; j++) {
        var g = Math.exp(-j * j / (2 * sig * sig));
        re[j + half] = g * Math.cos(TAU * f * j / 1000);
        im[j + half] = -g * Math.sin(TAU * f * j / 1000);
        sum += g;
      }
      return { half: half, re: re, im: im, norm: 2 / sum };
    });

    var W = [], A = [], Hh = [], wMax = 0, hMax = 0, aMax = [0, 0, 0, 0];
    var hann = new Float32Array(PATCH), hsum = 0;
    for (i = 0; i < PATCH; i++) { hann[i] = 0.5 - 0.5 * Math.cos(TAU * i / (PATCH - 1)); hsum += hann[i] * hann[i]; }

    function computeToken(p) {
      var s = p * STRIDE, c = s + PATCH / 2, j, f;
      // wavelet power at the patch centre
      var w = new Float32Array(64);
      for (f = 0; f < 64; f++) {
        var kr = kern[f], re = 0, im = 0, h = kr.half;
        for (j = -h; j <= h; j++) {
          var xv = x[reflect(c + j, N)];
          re += xv * kr.re[j + h]; im += xv * kr.im[j + h];
        }
        re *= kr.norm; im *= kr.norm;
        w[f] = Math.log(1 + (re * re + im * im));      // P0 = (1 uV)^2
        if (w[f] > wMax) wMax = w[f];
      }
      // amplitude and local variation on the 128-sample patch
      var mean = 0, mn = Infinity, mx = -Infinity, ll = 0;
      for (j = 0; j < PATCH; j++) { var v = x[s + j]; mean += v; if (v < mn) mn = v; if (v > mx) mx = v; if (j) ll += Math.abs(v - x[s + j - 1]); }
      mean /= PATCH;
      var rms = 0, mad = 0;
      for (j = 0; j < PATCH; j++) { var dv = x[s + j] - mean; rms += dv * dv; mad += Math.abs(dv); }
      var a = [Math.sqrt(rms / PATCH), mad / PATCH, mx - mn, ll / (PATCH - 1)];
      for (j = 0; j < 4; j++) if (a[j] > aMax[j]) aMax[j] = a[j];
      // one-sided Hann power spectrum, averaged in 16 bands over 80-250 and 250-450 Hz
      var hb = new Float32Array(16), cnt = new Float32Array(16);
      for (k = 10; k <= 58; k++) {
        var fr = k * 1000 / PATCH;
        if (fr < 80 || fr >= 450) continue;
        var band = fr < 250 ? Math.floor((fr - 80) / (170 / 8)) : 8 + Math.floor((fr - 250) / (200 / 8));
        if (band > 15) band = 15;
        var sr = 0, si = 0;
        for (j = 0; j < PATCH; j++) {
          var xw = x[s + j] * hann[j], ang = TAU * k * j / PATCH;
          sr += xw * Math.cos(ang); si -= xw * Math.sin(ang);
        }
        hb[band] += 2 * (sr * sr + si * si) / hsum; cnt[band] += 1;
      }
      for (j = 0; j < 16; j++) {
        hb[j] = Math.log(1 + (cnt[j] ? hb[j] / cnt[j] : 0) / 400);   // s0^2 = (20 uV)^2
        if (hb[j] > hMax) hMax = hb[j];
      }
      W[p] = w; A[p] = a; Hh[p] = hb;
    }

    var ready = false, tok = 20, auto = !S.reduceMotion, hover = false;
    var ampRows = [];
    ['RMS amplitude', 'Mean absolute deviation', 'Peak to peak', 'Line length'].forEach(function (name) {
      var row = S.el('div');
      var lab = S.el('span', '', name), val = S.el('b', '', '');
      var bar = S.el('i');
      row.appendChild(lab); row.appendChild(val); row.appendChild(bar);
      ampHost.appendChild(row);
      ampRows.push({ val: val, bar: bar });
    });

    function fit(cv) {
      var r = cv.getBoundingClientRect(), dpr = Math.min(root.devicePixelRatio || 1, 2);
      cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
      var ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { ctx: ctx, w: r.width, h: r.height };
    }

    var INK = '#10243a', INK3 = '#74859a', GRID = '#e2e9f0', TEAL = '#0f8b8d', AMBER = '#e09a00';

    function drawWave() {
      var g = fit(top), ctx = g.ctx, w = g.w, h = g.h, i2;
      ctx.clearRect(0, 0, w, h);
      // token grid: one tick every 32 ms
      ctx.strokeStyle = GRID; ctx.lineWidth = 1; ctx.beginPath();
      for (i2 = 0; i2 <= N; i2 += STRIDE) { var gx = Math.round(i2 / N * w) + 0.5; ctx.moveTo(gx, h - 16); ctx.lineTo(gx, h - 10); }
      ctx.stroke();
      var s = tok * STRIDE, xa = s / N * w, xb = (s + PATCH) / N * w;
      ctx.fillStyle = 'rgba(15,139,141,0.13)'; ctx.fillRect(xa, 6, xb - xa, h - 26);
      ctx.strokeStyle = TEAL; ctx.lineWidth = 1.5; ctx.strokeRect(xa + 0.5, 6.5, xb - xa - 1, h - 27);
      ctx.strokeStyle = INK; ctx.lineWidth = 1.1; ctx.beginPath();
      var mid = 6 + (h - 26) * 0.44, sc = (h - 36) / 380;
      for (i2 = 0; i2 < N; i2 += 2) { var px = i2 / N * w, py = mid - x[i2] * sc; if (i2) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
      ctx.stroke();
      ctx.fillStyle = INK3; ctx.font = '500 12px Archivo, Arial, sans-serif'; ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left'; ctx.fillText('0 s', 2, h - 1);
      ctx.textAlign = 'right'; ctx.fillText((N / 1000).toFixed(1) + ' s', w - 2, h - 1);
      ctx.textAlign = 'center'; ctx.fillStyle = TEAL; ctx.font = '650 12px Archivo, Arial, sans-serif';
      ctx.fillText('128 ms patch', Math.max(44, Math.min(w - 44, (xa + xb) / 2)), h - 1);
    }

    function drawBars(cv, vals, max, split, labels) {
      var g = fit(cv), ctx = g.ctx, w = g.w, h = g.h, n = vals.length, bw = w / n, i2;
      ctx.clearRect(0, 0, w, h);
      var base = h - 16;
      for (i2 = 0; i2 < n; i2++) {
        var bh = Math.max(1, (vals[i2] / max) * (base - 4));
        ctx.fillStyle = i2 < split ? TEAL : AMBER;
        ctx.fillRect(i2 * bw + 0.6, base - bh, Math.max(1, bw - 1.2), bh);
      }
      ctx.strokeStyle = '#c9d4df'; ctx.beginPath(); ctx.moveTo(0, base + 0.5); ctx.lineTo(w, base + 0.5); ctx.stroke();
      ctx.fillStyle = INK3; ctx.font = '500 11.5px Archivo, Arial, sans-serif'; ctx.textBaseline = 'alphabetic';
      labels.forEach(function (l) {
        ctx.textAlign = l[1] === 0 ? 'left' : l[1] === 1 ? 'right' : 'center';
        ctx.fillText(l[0], l[1] * w, h - 2);
      });
    }

    function render() {
      drawWave();
      if (!ready) return;
      drawBars(cW, W[tok], wMax, 24, [['2 Hz', 0], ['80', 24 / 64], ['450 Hz', 1]]);
      drawBars(cH, Hh[tok], hMax, 8, [['80 Hz', 0], ['250', 0.5], ['450 Hz', 1]]);
      for (var j = 0; j < 4; j++) {
        ampRows[j].val.textContent = A[tok][j].toFixed(1) + ' µV';
        ampRows[j].bar.style.setProperty('--w', Math.min(100, A[tok][j] / aMax[j] * 100) + '%');
      }
      if (readout) readout.textContent = 'Token ' + (tok + 1) + ' of ' + nTok + ', starting at ' + (tok * STRIDE) + ' ms';
    }

    function setFromEvent(e) {
      var r = top.getBoundingClientRect();
      var s = (e.clientX - r.left) / r.width * N - PATCH / 2;
      tok = Math.max(0, Math.min(nTok - 1, Math.round(s / STRIDE)));
      render();
    }
    top.addEventListener('pointermove', function (e) { hover = true; setFromEvent(e); });
    top.addEventListener('pointerdown', setFromEvent);
    top.addEventListener('pointerleave', function () { hover = false; });
    top.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') { tok = Math.max(0, tok - 1); hover = true; render(); e.preventDefault(); }
      if (e.key === 'ArrowRight') { tok = Math.min(nTok - 1, tok + 1); hover = true; render(); e.preventDefault(); }
    });
    root.addEventListener('resize', render);
    render();

    S.onView(top, function () {
      // compute targets in small batches so the page stays responsive
      var p = 0;
      (function batch() {
        var end = Math.min(nTok, p + 8);
        for (; p < end; p++) computeToken(p);
        if (p < nTok) { setTimeout(batch, 0); return; }
        ready = true; render();
        if (!auto) return;
        var dir = 1, last = 0;
        root.requestAnimationFrame(function step(now) {
          if (!hover && now - last > 150) {
            last = now; tok += dir;
            if (tok >= nTok - 1 || tok <= 0) dir = -dir;
            render();
          }
          root.requestAnimationFrame(step);
        });
      })();
    }, '200px');
  }

  /* ======================================================================
     Clinical results: one row per score, one dot per model
     ====================================================================== */

  var SCORES = [
    { k: 'HFO events', m: 'macro-F1', spec: ['PyHFO-Omni', 0.8061], fm: [0.7937, 0.6050, 0.4347], fr: 0.8138, ft: 0.8188 },
    { k: 'Ictal period', m: 'macro-F1', spec: ['CLAP', 0.9245], fm: [0.8323, 0.7428, 0.8311], fr: 0.8958, ft: 0.9327 },
    { k: 'Sleep or awake', m: 'macro-F1', spec: ['CLAP', 0.7225], fm: [0.6941, 0.7213, 0.5404], fr: 0.7413, ft: 0.8150 },
    { k: 'Location, 5 lobes', m: 'macro-F1', spec: ['TimeConv-CNN', 0.4788], fm: [0.4054, 0.3006, 0.2423], fr: 0.4822, ft: 0.5134 },
    { k: 'Location, 12 regions', m: 'macro-F1', spec: ['CLAP', 0.3540], fm: [0.2592, 0.1658, 0.1069], fr: 0.3398, ft: 0.3572 },
    { k: 'Pathological channel', m: 'ROC-AUC', spec: ['TimeConv-CNN', 0.8061], fm: [0.8055, 0.6949, 0.6604], fr: 0.8394, ft: 0.8502 },
    { k: 'Surgical outcome', m: 'ROC-AUC', spec: ['PyHFO-Omni', 0.7438], fm: [0.6017, 0.5739, 0.5878], fr: 0.6369, ft: 0.7713 }
  ];
  var FM = ['BrainBERT', 'BaRISTA', 'MVPFormer'];

  function buildStrips() {
    var host = doc.getElementById('strips');
    if (!host) return;
    var tip = S.el('div', 'tip'); doc.body.appendChild(tip);
    function dot(track, cls, v, label, group) {
      var d = S.el('span', 'dot ' + cls);
      d.setAttribute('data-v', v); d.setAttribute('data-g', group);
      d.setAttribute('tabindex', '0'); d.setAttribute('role', 'img'); d.setAttribute('aria-label', label + ': ' + v.toFixed(4));
      function show() {
        var r = d.getBoundingClientRect();
        tip.textContent = label + ': ' + v.toFixed(4);
        tip.style.left = Math.max(8, Math.min(root.innerWidth - 248, r.left - 10)) + 'px';
        tip.style.top = (r.top - 38) + 'px';
        tip.classList.add('is-on');
      }
      function hide() { tip.classList.remove('is-on'); }
      d.addEventListener('pointerenter', show); d.addEventListener('pointerleave', hide);
      d.addEventListener('focus', show); d.addEventListener('blur', hide);
      track.appendChild(d);
      return d;
    }
    SCORES.forEach(function (s) {
      var row = S.el('div', 'srow');
      var key = S.el('div', 'srow__k'); key.appendChild(S.el('b', '', s.k)); key.appendChild(S.el('span', '', s.m));
      var track = S.el('div', 'srow__t');
      s.fm.forEach(function (v, i) { dot(track, 'dot--fm', v, FM[i] + ' (frozen, linear probe)', 'fm'); });
      dot(track, 'dot--spec', s.spec[1], s.spec[0] + ' (best task-specific model)', 'spec');
      dot(track, 'dot--frozen', s.fr, 'PHASE-T, frozen', 'fr');
      dot(track, 'dot--ft', s.ft, 'PHASE-T, fine-tuned', 'ft');
      var lab = S.el('span', 'dot__v', s.ft.toFixed(3)); lab.setAttribute('data-v', s.ft);
      track.appendChild(lab);
      row.appendChild(key); row.appendChild(track);
      host.appendChild(row);
    });
    S.onView(host, function () {
      S.each(host.querySelectorAll('[data-v]'), function (n) { n.style.left = (parseFloat(n.getAttribute('data-v')) * 100) + '%'; });
    });
    var seg = doc.getElementById('strips-seg');
    if (seg) S.segmented(seg, function (key) {
      host.classList.toggle('is-dim', key !== 'all');
      S.each(host.querySelectorAll('.dot'), function (d) {
        var g = d.getAttribute('data-g');
        var on = key === 'all' || (key === 'fm' && (g === 'fm' || g === 'fr')) || (key === 'spec' && (g === 'spec' || g === 'fr' || g === 'ft'));
        d.classList.toggle('is-on', on);
      });
    });
  }

  /* ======================================================================
     Transfer charts
     ====================================================================== */

  var TRANSFER = {
    tohoku: { note: 'Pathological-channel ROC-AUC at Tohoku, no local labels', rows: [['PHASE-T, frozen', 0.7775], ['CLAP', 0.7663], ['SEEG-NET', 0.7636], ['TimeConv-CNN', 0.7434]], dec: 4 },
    ncnp: { note: 'Pathological-channel ROC-AUC at NCNP, no local labels', rows: [['PHASE-T, frozen', 0.6292], ['SEEG-NET', 0.5528], ['CLAP', 0.5021], ['TimeConv-CNN', 0.4716]], dec: 4 },
    mayo: { note: 'Pathology classification F1 at MAYO after fine-tuning on four participants', rows: [['PHASE-T, fine-tuned', 0.7337, 4], ['NeuroCLUS', 0.40], ['MVPFormer', 0.36], ['PopT', 0.34], ['BaRISTA', 0.30]], dec: 2 },
    fnusa: { note: 'Pathology classification F1 at FNUSA after fine-tuning on four participants', rows: [['PHASE-T, fine-tuned', 0.6656, 4], ['NeuroCLUS', 0.51], ['MVPFormer', 0.46], ['BaRISTA', 0.45], ['PopT', 0.43]], dec: 2 }
  };
  function buildTransfer() {
    var host = doc.getElementById('tr-bars'), note = doc.getElementById('tr-note'), seg = doc.getElementById('tr-seg');
    if (!host) return;
    function show(key) {
      var t = TRANSFER[key];
      host.innerHTML = ''; host.classList.remove('is-in');
      S.bars(host, t.rows.map(function (r) { return { name: r[0], v: r[1], dec: r[2] }; }), { min: 0, max: 1, decimals: t.dec });
      host.classList.add('is-in');
      root.requestAnimationFrame(function () {
        S.each(host.querySelectorAll('.bar__fill'), function (f) { f.style.width = f.getAttribute('data-w') + '%'; });
      });
      note.textContent = t.note + '. Bars run from 0 to 1.';
    }
    S.segmented(seg, show);
    S.onView(host, function () { show('tohoku'); });
  }

  doc.addEventListener('DOMContentLoaded', function () { buildDemo(); buildStrips(); buildTransfer(); });
})(window);

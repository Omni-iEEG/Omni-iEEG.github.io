/* Live iEEG montage and small trace drawings.
   Everything here is synthetic: sums of slow rhythms plus scheduled events,
   computed from time alone so the picture is the same at any frame rate. */
(function (root) {
  'use strict';

  var TAU = Math.PI * 2;

  function hash(n) {
    var x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }
  function sq(x) { return x * x; }
  function cssVar(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name);
    return v ? v.replace(/^\s+|\s+$/g, '') : fallback;
  }
  var reduceMotion = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var NAMES = ['LA 1-2', 'LA 2-3', 'LA 3-4', 'LH 1-2', 'LH 2-3', 'LH 3-4', 'LT 1-2', 'LT 2-3',
    'LF 1-2', 'LF 2-3', 'LF 3-4', 'LP 1-2', 'LP 2-3', 'LO 1-2', 'LO 2-3', 'LO 3-4'];

  /* ---- signal model ---------------------------------------------------- */

  function makeChannel(i) {
    var ch = { id: i, f: [], p: [], kind: 'pre', lag: 0, amp: 1 };
    ch.f = [
      0.8 + 1.2 * hash(i * 3.1 + 1),
      3.5 + 2.5 * hash(i * 5.7 + 2),
      7.5 + 3.5 * hash(i * 7.3 + 3),
      12 + 3 * hash(i * 9.1 + 4)
    ];
    for (var k = 0; k < 8; k++) ch.p.push(TAU * hash(i * 13.7 + k * 2.3));
    return ch;
  }

  function background(ch, t, smooth) {
    var p = ch.p, f = ch.f;
    var s = 0.55 * Math.sin(TAU * f[0] * t + p[0]) * (0.7 + 0.3 * Math.sin(TAU * 0.07 * t + p[4]));
    s += 0.30 * Math.sin(TAU * f[1] * t + p[1]) * (0.6 + 0.4 * Math.sin(TAU * 0.11 * t + p[5]));
    if (smooth) return s + 0.08 * Math.sin(TAU * f[2] * t + p[2]);
    s += 0.19 * Math.sin(TAU * f[2] * t + p[2]) * (0.5 + 0.5 * Math.sin(TAU * 0.17 * t + p[6]));
    s += 0.10 * Math.sin(TAU * f[3] * t + p[3]);
    return s;
  }

  var SPIKE_CELL = 1.7;   // seconds between candidate discharges in the onset zone
  function spikeTime(k) {
    if (hash(k * 3.17 + 11) > 0.8) return null;
    return (k + 0.25 + 0.5 * hash(k * 5.3 + 2)) * SPIKE_CELL;
  }
  function spikeShape(dt, a) {
    return -1.9 * a * Math.exp(-sq(dt / 0.024)) + 0.85 * a * Math.exp(-sq((dt - 0.13) / 0.085));
  }
  function discharges(ch, t) {
    var k0 = Math.floor(t / SPIKE_CELL), v = 0;
    for (var k = k0 - 1; k <= k0; k++) {
      var te = spikeTime(k);
      if (te === null) continue;
      var a = ch.amp * (0.75 + 0.5 * hash(k * 1.9 + ch.id * 13));
      v += spikeShape(t - te - ch.lag, a);
    }
    return v;
  }

  var RIP_CELL = 4.3;
  function rippleTime(ch, k) {
    if (hash(ch.id * 17 + k * 2.71) > 0.4) return null;
    return (k + 0.2 + 0.6 * hash(ch.id * 5 + k * 3.3)) * RIP_CELL;
  }
  function ripples(ch, t) {
    var k0 = Math.floor(t / RIP_CELL), v = 0;
    for (var k = k0 - 1; k <= k0; k++) {
      var te = rippleTime(ch, k);
      if (te === null) continue;
      var dt = t - te;
      v += 0.34 * Math.exp(-sq(dt / 0.09)) * Math.sin(TAU * 24 * dt);
    }
    return v;
  }

  var ART_CELL = 6.1;
  function artifactTime(ch, k) {
    if (hash(ch.id * 29 + k * 1.31) > 0.6) return null;
    return (k + 0.3 + 0.4 * hash(ch.id * 3 + k * 7.7)) * ART_CELL;
  }
  function artifacts(ch, t) {
    var k0 = Math.floor(t / ART_CELL), v = 0;
    for (var k = k0 - 1; k <= k0; k++) {
      var te = artifactTime(ch, k);
      if (te === null) continue;
      var dt = t - te;
      v += 1.05 * Math.exp(-sq(dt / 0.22)) * (Math.sin(TAU * 17 * dt) + 0.7 * Math.sin(TAU * 29 * dt + 1));
    }
    return v;
  }

  function sample(ch, t) {
    var v = background(ch, t, false);
    if (ch.kind === 'soz' || ch.kind === 'res') v += discharges(ch, t);
    if (ch.rip) v += ripples(ch, t);
    if (ch.art) v += artifacts(ch, t);
    return v;
  }

  var MASK_CELL = 2.6;
  function maskSpan(ch, k) {
    var s = (k + 0.06 + 0.3 * hash(ch.id * 71 + k * 1.37)) * MASK_CELL;
    var len = MASK_CELL * (0.3 + 0.48 * hash(ch.id * 31 + k * 2.11));
    return [s, s + len];
  }
  function isMasked(ch, t) {
    var k0 = Math.floor(t / MASK_CELL);
    for (var k = k0 - 1; k <= k0; k++) {
      var m = maskSpan(ch, k);
      if (t >= m[0] && t < m[1]) return true;
    }
    return false;
  }

  /* ---- montage ---------------------------------------------------------- */

  function Montage(canvas, opts) {
    opts = opts || {};
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.mode = opts.mode || 'clinical';
    this.pps = 108;                 // pixels per second of signal
    this.speed = 0.42;              // seconds of signal per second of wall time
    this.t = 40;
    this.last = 0;
    this.visible = true;
    this.running = !reduceMotion;
    this.mx = -1;
    this.col = {
      ink: cssVar('--ink', '#10243a'), ink3: cssVar('--ink-3', '#74859a'),
      grid: cssVar('--grid', '#e2e9f0'), rule: cssVar('--rule', '#c9d4df'),
      red: cssVar('--red', '#d7263d'), amber: cssVar('--amber', '#e09a00'),
      teal: cssVar('--teal', '#0f8b8d')
    };
    var self = this;
    this.resize();
    if (root.ResizeObserver) new ResizeObserver(function () { self.resize(); self.draw(); }).observe(canvas);
    else root.addEventListener('resize', function () { self.resize(); self.draw(); });
    if (root.IntersectionObserver) {
      new IntersectionObserver(function (es) {
        self.visible = es[0].isIntersecting;
        if (self.visible) self.kick();
      }).observe(canvas);
    }
    canvas.addEventListener('pointermove', function (e) {
      var r = canvas.getBoundingClientRect();
      self.mx = e.clientX - r.left;
      if (!self.running) self.draw();
    });
    canvas.addEventListener('pointerleave', function () { self.mx = -1; if (!self.running) self.draw(); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { self.draw(); });
    this.draw();
    this.kick();
  }

  Montage.prototype.resize = function () {
    var r = this.c.getBoundingClientRect();
    var dpr = Math.min(root.devicePixelRatio || 1, 2);
    this.W = Math.max(320, r.width);
    this.H = Math.max(200, r.height);
    this.c.width = Math.round(this.W * dpr);
    this.c.height = Math.round(this.H * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.top = 44;
    this.rulerH = 26;
    var usable = this.H - this.top - this.rulerH;
    var n = Math.max(5, Math.min(NAMES.length, Math.floor(usable / (this.W < 700 ? 30 : 33))));
    this.rowH = usable / n;
    this.chs = [];
    var k0 = Math.round(n * 0.36);
    for (var i = 0; i < n; i++) {
      var ch = makeChannel(i);
      ch.name = NAMES[i];
      if (this.mode === 'clinical') {
        if (i === k0 || i === k0 + 1) { ch.kind = 'soz'; ch.lag = (i - k0) * 0.035; ch.amp = i === k0 ? 1.15 : 0.95; }
        else if (i === k0 + 2) { ch.kind = 'res'; ch.lag = 0.09; ch.amp = 0.55; }
        else if (i === k0 - 1) { ch.kind = 'res'; ch.lag = 0.06; ch.amp = 0.3; }
        if (ch.kind === 'pre' && (i === 0 || i === n - 2)) ch.rip = true;
        if (ch.kind === 'pre' && i === n - 4 && n > 7) ch.art = true;
      } else {
        if (i === 2 || i === n - 3) { ch.kind = 'soz'; ch.amp = 0.6; ch.lag = i * 0.02; }
        if (i === 5) ch.rip = true;
      }
      this.chs.push(ch);
    }
    // label column lines up with the page's text column
    var wrap = 1240, gutter = Math.max(20, Math.min(48, this.W * 0.04));
    this.labelX = Math.max(gutter, (this.W - wrap) / 2 + gutter);
  };

  Montage.prototype.kick = function () {
    var self = this;
    if (this.raf || !this.running || !this.visible) return;
    this.last = 0;
    this.raf = root.requestAnimationFrame(function step(now) {
      self.raf = null;
      if (!self.running || !self.visible) return;
      var dt = self.last ? Math.min(0.05, (now - self.last) / 1000) : 0;
      self.last = now;
      self.t += dt * self.speed;
      self.draw();
      self.raf = root.requestAnimationFrame(step);
    });
  };

  Montage.prototype.toggle = function () {
    this.running = !this.running;
    if (this.running) this.kick();
    return this.running;
  };

  Montage.prototype.draw = function () {
    var ctx = this.ctx, W = this.W, H = this.H, col = this.col, pps = this.pps;
    var t0 = this.t - W / pps;          // time shown at the left edge
    var bottom = H - this.rulerH;
    var i, x, s;
    ctx.clearRect(0, 0, W, H);

    // one-second grid, moving with the data
    ctx.lineWidth = 1;
    ctx.strokeStyle = col.grid;
    ctx.beginPath();
    for (s = Math.ceil(t0); s <= this.t; s++) {
      x = Math.round((s - t0) * pps) + 0.5;
      ctx.moveTo(x, 0); ctx.lineTo(x, bottom);
    }
    ctx.stroke();

    // time ruler
    ctx.strokeStyle = col.rule;
    ctx.beginPath(); ctx.moveTo(0, bottom + 0.5); ctx.lineTo(W, bottom + 0.5); ctx.stroke();
    ctx.fillStyle = col.ink3;
    ctx.font = '500 12px Archivo, Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.beginPath();
    for (s = Math.ceil(t0); s <= this.t; s++) {
      x = Math.round((s - t0) * pps) + 0.5;
      var big = s % 5 === 0;
      ctx.moveTo(x, bottom); ctx.lineTo(x, bottom + (big ? 9 : 5));
      if (big) {
        var mm = Math.floor(s / 60), ss = s % 60;
        ctx.fillText((mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss, x + 5, bottom + 15);
      }
    }
    ctx.stroke();

    var step = 1.25, amp = this.rowH * 0.4;
    for (i = 0; i < this.chs.length; i++) {
      var ch = this.chs[i];
      var y0 = this.top + this.rowH * (i + 0.5);
      if (this.mode === 'masked') this.drawMasked(ch, y0, amp, t0, step);
      else {
        ctx.strokeStyle = ch.kind === 'soz' ? col.red : ch.kind === 'res' ? col.amber : col.ink;
        ctx.lineWidth = ch.kind === 'pre' ? 1.05 : 1.35;
        ctx.beginPath();
        for (x = 0; x <= W; x += step) {
          var y = y0 - amp * sample(ch, t0 + x / pps);
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }

    if (this.mode === 'clinical') this.drawMarks(t0, amp);

    // channel labels on small plates so they stay readable over the traces
    ctx.font = '600 12px Archivo, Arial, sans-serif';
    ctx.textAlign = 'left';
    for (i = 0; i < this.chs.length; i++) {
      var c2 = this.chs[i];
      var yy = this.top + this.rowH * (i + 0.5);
      var tw = ctx.measureText(c2.name).width;
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillRect(this.labelX - 6, yy - 9, tw + 12, 18);
      ctx.fillStyle = c2.kind === 'soz' && this.mode === 'clinical' ? col.red
        : c2.kind === 'res' && this.mode === 'clinical' ? col.amber : col.ink;
      ctx.fillText(c2.name, this.labelX, yy + 0.5);
    }

    // reading cursor
    if (this.mx >= 0) {
      var cx = Math.round(this.mx) + 0.5;
      ctx.strokeStyle = col.ink;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx, this.top - 10); ctx.lineTo(cx, bottom); ctx.stroke();
      var tc = t0 + this.mx / pps;
      var label = tc.toFixed(2) + ' s';
      ctx.font = '600 12px Archivo, Arial, sans-serif';
      var lw = ctx.measureText(label).width + 12;
      var lx = Math.min(W - lw - 2, cx + 4);
      ctx.fillStyle = col.ink;
      ctx.fillRect(lx, bottom + 4, lw, 18);
      ctx.fillStyle = '#fff';
      ctx.fillText(label, lx + 6, bottom + 13.5);
    }
  };

  Montage.prototype.drawMasked = function (ch, y0, amp, t0, step) {
    var ctx = this.ctx, W = this.W, pps = this.pps, col = this.col;
    var k0 = Math.floor(t0 / MASK_CELL) - 1, k1 = Math.floor(this.t / MASK_CELL);
    var k, x;
    // masked spans
    ctx.fillStyle = 'rgba(15,139,141,0.075)';
    for (k = k0; k <= k1; k++) {
      var m = maskSpan(ch, k);
      var xa = (m[0] - t0) * pps, xb = (m[1] - t0) * pps;
      if (xb < 0 || xa > W) continue;
      ctx.fillRect(xa, y0 - this.rowH * 0.42, xb - xa, this.rowH * 0.84);
    }
    // visible signal in ink, predicted signal dashed in teal
    var state = null, started = false;
    for (x = 0; x <= W + step; x += step) {
      var t = t0 + x / pps;
      var mk = isMasked(ch, t);
      if (mk !== state) {
        if (started) ctx.stroke();
        ctx.beginPath();
        ctx.setLineDash(mk ? [4, 3] : []);
        ctx.strokeStyle = mk ? col.teal : col.ink;
        ctx.lineWidth = mk ? 1.5 : 1.05;
        state = mk; started = true;
        var tp = t0 + Math.max(0, x - step) / pps;
        var yp = y0 - amp * (mk ? background(ch, tp, true) : sample(ch, tp));
        ctx.moveTo(Math.max(0, x - step), yp);
      }
      var y = y0 - amp * (mk ? background(ch, t, true) : sample(ch, t));
      ctx.lineTo(x, y);
    }
    if (started) ctx.stroke();
    ctx.setLineDash([]);
  };

  // expert-style event marks under the traces
  Montage.prototype.drawMarks = function (t0, amp) {
    var ctx = this.ctx, W = this.W, pps = this.pps, col = this.col, i, k, x, y;
    ctx.font = '600 11.5px Archivo, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    var firstSoz = -1;
    for (i = 0; i < this.chs.length; i++) if (this.chs[i].kind === 'soz') { firstSoz = i; break; }
    function mark(x, y, w, text, color) {
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x - w, y - 4); ctx.lineTo(x - w, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y - 4);
      ctx.stroke();
      ctx.fillText(text, x, y + 3);
    }
    if (firstSoz >= 0) {
      y = this.top + this.rowH * (firstSoz + 0.5) - amp * 2.2 - 16;
      var ka = Math.floor(t0 / SPIKE_CELL) - 1, kb = Math.floor(this.t / SPIKE_CELL);
      ctx.textBaseline = 'bottom';
      for (k = ka; k <= kb; k++) {
        var te = spikeTime(k);
        if (te === null) continue;
        x = (te - t0) * pps;
        if (x < 30 || x > W - 30) continue;
        ctx.strokeStyle = col.red; ctx.fillStyle = col.red; ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x - 9, y + 4); ctx.lineTo(x - 9, y); ctx.lineTo(x + 9, y); ctx.lineTo(x + 9, y + 4);
        ctx.stroke();
        ctx.fillText('spkHFO', x, y - 2);
      }
      ctx.textBaseline = 'top';
    }
    for (i = 0; i < this.chs.length; i++) {
      var ch = this.chs[i];
      var yb = this.top + this.rowH * (i + 0.5) + amp * 0.95;
      var k0, k1, tt;
      if (ch.rip) {
        k0 = Math.floor(t0 / RIP_CELL) - 1; k1 = Math.floor(this.t / RIP_CELL);
        for (k = k0; k <= k1; k++) {
          tt = rippleTime(ch, k);
          if (tt === null) continue;
          x = (tt - t0) * pps;
          if (x > 30 && x < W - 30) mark(x, yb, 13, 'HFO', col.ink);
        }
      }
      if (ch.art) {
        k0 = Math.floor(t0 / ART_CELL) - 1; k1 = Math.floor(this.t / ART_CELL);
        for (k = k0; k <= k1; k++) {
          tt = artifactTime(ch, k);
          if (tt === null) continue;
          x = (tt - t0) * pps;
          if (x > 40 && x < W - 40) mark(x, yb + amp * 0.9, 30, 'artifact', col.ink3);
        }
      }
    }
  };

  /* ---- single-event drawings (annotation classes) ----------------------- */

  var SHAPES = {
    spk: function (t) {      // spike with a ripple riding on it
      var d = t - 0.5;
      return 0.12 * Math.sin(TAU * 2.1 * t + 0.4) + 0.05 * Math.sin(TAU * 9 * t)
        - 0.95 * Math.exp(-sq(d / 0.022)) + 0.62 * Math.exp(-sq((d - 0.12) / 0.09))
        + 0.2 * Math.exp(-sq(d / 0.04)) * Math.sin(TAU * 62 * d);
    },
    hfo: function (t) {      // ripple on quiet background, no spike
      var d = t - 0.5;
      return 0.42 * Math.sin(TAU * 1.6 * t + 2.2) + 0.07 * Math.sin(TAU * 7 * t + 1)
        + 0.22 * Math.exp(-sq(d / 0.05)) * Math.sin(TAU * 58 * d);
    },
    art: function (t) {      // broadband, irregular
      var d = t - 0.5, e = 0.25 + 0.75 * Math.exp(-sq(d / 0.3));
      return e * (0.3 * Math.sin(TAU * 17 * t) + 0.24 * Math.sin(TAU * 29 * t + 1.3)
        + 0.2 * Math.sin(TAU * 43 * t + 0.6) + 0.16 * Math.sin(TAU * 9 * t + 2))
        + 0.1 * Math.sin(TAU * 3 * t);
    }
  };

  function Trace(canvas, kind) {
    this.c = canvas; this.ctx = canvas.getContext('2d'); this.fn = SHAPES[kind] || SHAPES.spk;
    this.kind = kind; this.prog = reduceMotion ? 1 : 0;
    var self = this;
    this.size();
    if (root.ResizeObserver) new ResizeObserver(function () { self.size(); self.draw(); }).observe(canvas);
    this.draw();
  }
  Trace.prototype.size = function () {
    var r = this.c.getBoundingClientRect(), dpr = Math.min(root.devicePixelRatio || 1, 2);
    this.W = Math.max(120, r.width); this.H = Math.max(60, r.height);
    this.c.width = Math.round(this.W * dpr); this.c.height = Math.round(this.H * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  Trace.prototype.draw = function () {
    var ctx = this.ctx, W = this.W, H = this.H, x, t, y;
    var ink = cssVar('--ink', '#10243a'), red = cssVar('--red', '#d7263d'), grid = cssVar('--grid', '#e2e9f0');
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = grid; ctx.lineWidth = 1;
    ctx.beginPath();
    for (x = 0; x <= 10; x++) { ctx.moveTo(Math.round(W * x / 10) + 0.5, 0); ctx.lineTo(Math.round(W * x / 10) + 0.5, H); }
    ctx.stroke();
    var end = W * this.prog;
    function seg(a, b, color, lw) {
      ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.beginPath();
      for (x = a; x <= b; x += 0.5) {
        t = 0.2 + 0.6 * x / W; y = H * 0.52 - H * 0.4 * this.fn(t);
        if (x === a) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    seg.call(this, 0, end, ink, 1.2);
    // the detected event window, as detectors mark it
    var a = W * 0.4, b = W * 0.6;
    if (end > a) seg.call(this, a, Math.min(end, b), this.kind === 'art' ? cssVar('--ink-3', '#74859a') : red, 1.7);
  };
  Trace.prototype.play = function () {
    if (reduceMotion) return;
    var self = this, start = null;
    if (this.raf) root.cancelAnimationFrame(this.raf);
    this.raf = root.requestAnimationFrame(function step(now) {
      if (start === null) start = now;
      var p = Math.min(1, (now - start) / 1300);
      self.prog = 1 - Math.pow(1 - p, 2.2);
      self.draw();
      if (p < 1) self.raf = root.requestAnimationFrame(step);
    });
  };

  root.EEG = {
    montage: function (canvas, opts) { return new Montage(canvas, opts); },
    trace: function (canvas, kind) { return new Trace(canvas, kind); },
    hash: hash
  };
})(window);

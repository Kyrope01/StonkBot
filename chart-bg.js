/* StonkBot background: minimal stationary candlestick chart.
 * Candles sit at fixed slots; every ~160ms a few random candles get nudged
 * by small amounts and their bodies smoothly grow/shrink toward the new
 * values. Body widths vary per candle, and the vertical band slowly breathes.
 * Dimmed so the UI stays readable. 30fps, pauses when hidden.
 */
(function () {
  var canvas = document.getElementById('neonBg');
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var CW = 16;             // candle slot width in CSS px
  var TICK_MS = 160;       // how often random candles are nudged
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var candles = [];        // { o,h,l,c, do,dh,dl,dc, w }  (d* = displayed)
  var lastTick = 0;

  function rnd(a, b) { return a + Math.random() * (b - a); }

  function makeCandle() {
    var c = 100 + rnd(-2.5, 2.5);
    var o = c + rnd(-0.9, 0.9);
    var h = Math.max(o, c) + rnd(0.1, 0.4);
    var l = Math.min(o, c) - rnd(0.1, 0.4);
    return { o: o, c: c, h: h, l: l, do: o, dc: c, dh: h, dl: l, w: Math.round(rnd(4, 10)) };
  }

  function resize() {
    var w = window.innerWidth, h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    candles = [];
    var n = Math.max(8, Math.floor(w / CW));
    for (var i = 0; i < n; i++) candles.push(makeCandle());
    lastTick = performance.now();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
  }
  window.addEventListener('resize', resize);
  resize();

  var running = true;
  document.addEventListener('visibilitychange', function () {
    running = !document.hidden;
    if (running) requestAnimationFrame(frame);
  });

  var last = 0, ACC = 1000 / 30;
  function frame(ts) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (ts - last < ACC) return;
    last = ts;

    var w = window.innerWidth, h = window.innerHeight;

    // --- nudge a few random candles by small amounts ---
    if (ts - lastTick >= TICK_MS) {
      lastTick = ts;
      var n = 1 + ((Math.random() * 3) | 0); // 1-3 candles
      for (var t = 0; t < n; t++) {
        var cd = candles[(Math.random() * candles.length) | 0];
        // small random move, clamped around the anchor
        cd.c = Math.max(94, Math.min(106, cd.c + rnd(-0.6, 0.6)));
        if (Math.random() < 0.35) cd.o = Math.max(94, Math.min(106, cd.o + rnd(-0.2, 0.2)));
        // wicks are recomputed (not accumulated) so they stay proportional
        cd.h = Math.max(cd.o, cd.c) + rnd(0.1, 0.4);
        cd.l = Math.min(cd.o, cd.c) - rnd(0.1, 0.4);
      }
    }

    // --- draw ---
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // smooth display values (bodies grow/shrink toward targets)
    var lo = Infinity, hi = -Infinity;
    for (var i = 0; i < candles.length; i++) {
      var c = candles[i];
      // continuous gentle pull toward the anchor keeps all candles together
      c.c += (100 - c.c) * 0.004;
      c.o += (100 - c.o) * 0.004;
      c.do += (c.o - c.do) * 0.12;
      c.dc += (c.c - c.dc) * 0.12;
      c.dh += (c.h - c.dh) * 0.12;
      c.dl += (c.l - c.dl) * 0.12;
      if (c.dl < lo) lo = c.dl;
      if (c.dh > hi) hi = c.dh;
    }
    var pad = (hi - lo) * 0.25 + 1;
    lo -= pad; hi += pad;

    // breathing vertical band: height and center drift slowly
    var breathe = Math.sin(ts * 0.00022);
    var bandHalf = h * (0.30 + 0.10 * breathe);
    var midY = h * (0.5 + 0.05 * Math.sin(ts * 0.00013 + 1.7));
    var top = midY - bandHalf, bot = midY + bandHalf;

    function yFor(p) { return bot - ((p - lo) / (hi - lo)) * (bot - top); }

    // faint grid across the band
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.lineWidth = 1;
    for (var g = 0; g <= 4; g++) {
      var gy = Math.round(top + (g / 4) * (bot - top)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    ctx.globalAlpha = 0.62;
    for (var k = 0; k < candles.length; k++) {
      var cd = candles[k];
      var x = Math.round(k * CW + CW / 2);   // fixed slot: stationary chart
      var up = cd.dc >= cd.do;
      var col = up ? '#4ade80' : '#f87171';
      var yO = yFor(cd.do), yC = yFor(cd.dc);
      var yH = yFor(cd.dh), yL = yFor(cd.dl);

      // wick
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, yH);
      ctx.lineTo(x + 0.5, yL);
      ctx.stroke();

      // body (width varies per candle, height morphs live)
      ctx.fillStyle = col;
      var yTop = Math.min(yO, yC);
      var bodyH = Math.max(1.5, Math.abs(yC - yO));
      ctx.fillRect(x - cd.w / 2, yTop, cd.w, bodyH);
    }
    ctx.globalAlpha = 1;
  }
  requestAnimationFrame(frame);
})();
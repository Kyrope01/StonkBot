/* StonkBot backgrounds: switchable ambient scenes.
 * Press B to cycle (Shift+B reverses). Choice persists in localStorage.
 * Variants: aurora, neural, globe, live (real crypto prices, black fallback),
 * chart, matrix, black.
 */
(function () {
  var canvas = document.getElementById('neonBg');
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var DPR = Math.min(window.devicePixelRatio || 1, 2);
  var W = window.innerWidth, H = window.innerHeight;
  var current = null, currentName = null;
  var order = ['aurora', 'neural', 'globe', 'live', 'chart', 'matrix', 'black'];

  function fit2d() {
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  fit2d();

  function clearBlack() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  function rnd(a, b) { return a + Math.random() * (b - a); }

  function makeLoop(draw) {
    var raf = 0, alive = true, last = 0, ACC = 1000 / 30;
    function tick(ts) {
      if (!alive) return;
      raf = requestAnimationFrame(tick);
      if (document.hidden) return;
      if (ts - last < ACC) return;
      last = ts;
      draw(ts);
    }
    raf = requestAnimationFrame(tick);
    return { stop: function () { alive = false; cancelAnimationFrame(raf); } };
  }

  // ---------------------------------------------------------------- aurora
  var aurora = (function () {
    var blobs = [
      { x: 0.25, y: 0.35, r: 0.55, c: '74,222,128', a: 0.14, vx: 0.00006, vy: 0.00004, ph: 0.0 },
      { x: 0.7, y: 0.55, r: 0.5, c: '45,212,191', a: 0.11, vx: 0.00005, vy: 0.00006, ph: 1.7 },
      { x: 0.5, y: 0.8, r: 0.45, c: '22,163,74', a: 0.12, vx: 0.00007, vy: 0.00003, ph: 3.1 },
      { x: 0.85, y: 0.25, r: 0.4, c: '134,239,172', a: 0.07, vx: 0.00004, vy: 0.00005, ph: 4.6 },
      { x: 0.15, y: 0.75, r: 0.42, c: '16,185,129', a: 0.09, vx: 0.00005, vy: 0.00007, ph: 5.9 }
    ];
    var loop = null;
    return {
      start: function () {
        fit2d();
        clearBlack();
        loop = makeLoop(function (ts) {
          clearBlack();
          ctx.globalCompositeOperation = 'lighter';
          for (var i = 0; i < blobs.length; i++) {
            var b = blobs[i];
            var cx = (b.x + Math.sin(ts * b.vx + b.ph) * 0.10) * W;
            var cy = (b.y + Math.cos(ts * b.vy + b.ph) * 0.08) * H;
            var r = b.r * Math.max(W, H) * (1 + 0.08 * Math.sin(ts * 0.0002 + b.ph));
            var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
            g.addColorStop(0, 'rgba(' + b.c + ',' + b.a + ')');
            g.addColorStop(1, 'rgba(' + b.c + ',0)');
            ctx.fillStyle = g;
            ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
          }
          ctx.globalCompositeOperation = 'source-over';
        });
      },
      stop: function () { if (loop) loop.stop(); loop = null; }
    };
  })();

  // ---------------------------------------------------------------- neural
  var neural = (function () {
    var nodes = [], pulse = null, loop = null;
    function reset() {
      nodes = [];
      var n = Math.max(42, Math.min(95, Math.round(W * H / 17000)));
      for (var i = 0; i < n; i++) {
        nodes.push({ x: rnd(0, W), y: rnd(0, H), vx: rnd(-0.12, 0.12), vy: rnd(-0.12, 0.12), r: rnd(1.8, 3.2) });
      }
    }
    return {
      start: function () {
        fit2d();
        reset();
        clearBlack();
        loop = makeLoop(function (ts) {
          clearBlack();
          var i, j, a, b, dx, dy, d;
          for (i = 0; i < nodes.length; i++) {
            a = nodes[i];
            a.x += a.vx; a.y += a.vy;
            if (a.x < -20) a.x = W + 20; if (a.x > W + 20) a.x = -20;
            if (a.y < -20) a.y = H + 20; if (a.y > H + 20) a.y = -20;
          }
          ctx.lineWidth = 1;
          for (i = 0; i < nodes.length; i++) {
            for (j = i + 1; j < nodes.length; j++) {
              a = nodes[i]; b = nodes[j];
              dx = a.x - b.x; dy = a.y - b.y;
              d = Math.sqrt(dx * dx + dy * dy);
              if (d < 170) {
                ctx.strokeStyle = 'rgba(74,222,128,' + (0.26 * (1 - d / 170)).toFixed(3) + ')';
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.stroke();
              }
            }
          }
          for (i = 0; i < nodes.length; i++) {
            ctx.fillStyle = 'rgba(134,239,172,0.75)';
            ctx.beginPath();
            ctx.arc(nodes[i].x, nodes[i].y, nodes[i].r, 0, Math.PI * 2);
            ctx.fill();
          }
          // occasional pulse travelling between two nearby nodes
          if (!pulse && Math.random() < 0.02) {
            var A = nodes[(Math.random() * nodes.length) | 0];
            for (var k = 0; k < 20; k++) {
              var B = nodes[(Math.random() * nodes.length) | 0];
              if (B !== A) {
                var ddx = A.x - B.x, ddy = A.y - B.y;
                if (Math.sqrt(ddx * ddx + ddy * ddy) < 200) { pulse = { A: A, B: B, t0: ts, dur: 900 }; break; }
              }
            }
          }
          if (pulse) {
            var p = (ts - pulse.t0) / pulse.dur;
            if (p >= 1) pulse = null;
            else {
              var px = pulse.A.x + (pulse.B.x - pulse.A.x) * p;
              var py = pulse.A.y + (pulse.B.y - pulse.A.y) * p;
              ctx.fillStyle = 'rgba(190,255,210,0.9)';
              ctx.beginPath();
              ctx.arc(px, py, 2.4, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        });
      },
      stop: function () { if (loop) loop.stop(); loop = null; }
    };
  })();

  // ----------------------------------------------------------------- globe
  var globe = (function () {
    var renderer = null, raf = 0, gCanvas = null, scene = null, camera = null, group = null;
    function start() {
      if (typeof THREE === 'undefined') { clearBlack(); return; }
      gCanvas = document.createElement('canvas');
      gCanvas.className = 'neon-bg';
      document.body.insertBefore(gCanvas, canvas);
      canvas.style.display = 'none';
      renderer = new THREE.WebGLRenderer({ canvas: gCanvas, antialias: false, alpha: false, powerPreference: 'low-power' });
      renderer.setPixelRatio(DPR);
      renderer.setSize(W, H);
      renderer.setClearColor(0x000000, 1);
      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(45, W / H, 0.1, 100);
      camera.position.set(0, 0.5, 7);
      camera.lookAt(0, 0, 0);
      group = new THREE.Group();
      scene.add(group);

      var wire = new THREE.Mesh(
        new THREE.SphereGeometry(2.1, 24, 16),
        new THREE.MeshBasicMaterial({ color: 0x4ade80, wireframe: true, transparent: true, opacity: 0.10 })
      );
      group.add(wire);

      var glow = new THREE.Mesh(
        new THREE.SphereGeometry(2.12, 32, 24),
        new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.035 })
      );
      group.add(glow);

      // trade arcs between random surface points
      for (var i = 0; i < 9; i++) {
        var a = randOnSphere(2.12), b = randOnSphere(2.12);
        var mid = a.clone().add(b).multiplyScalar(0.5);
        mid.normalize().multiplyScalar(3.1 + Math.random() * 0.8);
        var curve = new THREE.QuadraticBezierCurve3(a, mid, b);
        var geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(36));
        group.add(new THREE.Line(geo, new THREE.LineBasicMaterial({
          color: 0x4ade80, transparent: true, opacity: 0.35
        })));
        group.add(new THREE.Mesh(
          new THREE.SphereGeometry(0.045, 6, 6),
          new THREE.MeshBasicMaterial({ color: 0x86efac })
        ).translateX(a.x).translateY(a.y).translateZ(a.z));
      }

      function randOnSphere(r) {
        var u = Math.random(), v = Math.random();
        var th = 2 * Math.PI * u, ph = Math.acos(2 * v - 1);
        return new THREE.Vector3(r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph), r * Math.sin(ph) * Math.sin(th));
      }

      function tick() {
        raf = requestAnimationFrame(tick);
        if (document.hidden) return;
        group.rotation.y += 0.0016;
        group.rotation.x = 0.18 + Math.sin(Date.now() * 0.00008) * 0.06;
        renderer.render(scene, camera);
      }
      tick();
    }
    function stop() {
      cancelAnimationFrame(raf);
      if (renderer) { renderer.dispose(); renderer = null; }
      if (gCanvas && gCanvas.parentNode) gCanvas.parentNode.removeChild(gCanvas);
      gCanvas = null;
      canvas.style.display = 'block';
      fit2d();
      clearBlack();
    }
    return { start: start, stop: stop };
  })();

  // ------------------------------------------------------------------ live
  var live = (function () {
    var rows = [], loop = null, timer = null;
    var COINS = [
      ['bitcoin', 'BTC'], ['ethereum', 'ETH'], ['solana', 'SOL'], ['binancecoin', 'BNB'],
      ['ripple', 'XRP'], ['dogecoin', 'DOGE'], ['cardano', 'ADA'], ['avalanche-2', 'AVAX']
    ];
    var URL = 'https://api.coingecko.com/api/v3/simple/price?ids=' +
      COINS.map(function (c) { return c[0]; }).join(',') +
      '&vs_currencies=usd&include_24hr_change=true';

    function fmt(n) {
      return n >= 1000 ? n.toLocaleString('en-US', { maximumFractionDigits: 0 }) : n.toFixed(n >= 1 ? 2 : 4);
    }

    function fetchData() {
      fetch(URL, { cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
        .then(function (data) {
          var out = [];
          COINS.forEach(function (c, i) {
            var d = data[c[0]];
            if (!d || typeof d.usd !== 'number') return;
            var chg = typeof d.usd_24h_change === 'number' ? d.usd_24h_change : 0;
            out.push({
              sym: c[1],
              price: fmt(d.usd),
              chg: (chg >= 0 ? '+' : '') + chg.toFixed(2) + '%',
              up: chg >= 0,
              x: W + 40 + (i % 4) * 160,
              speed: rnd(0.25, 0.7),
              lane: i % 4
            });
          });
          if (!out.length) throw new Error('empty');
          rows = out;
        })
        .catch(function () { rows = []; }); // feed unavailable -> plain black
    }

    return {
      start: function () {
        fit2d();
        clearBlack();
        rows = [];
        fetchData();
        timer = setInterval(fetchData, 15000);
        loop = makeLoop(function (ts) {
          clearBlack();
          if (!rows.length) return; // plain black fallback
          var laneH = H / 4;
          ctx.font = '13px monospace';
          ctx.textAlign = 'left';
          for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            r.x -= r.speed;
            if (r.x < -260) r.x = W + 60;
            var y = laneH * r.lane + laneH / 2 + 14;
            ctx.globalAlpha = 0.42;
            ctx.fillStyle = '#e8fff0';
            ctx.fillText(r.sym + '  ' + r.price, r.x, y);
            var wSym = ctx.measureText(r.sym + '  ' + r.price).width;
            ctx.fillStyle = r.up ? '#4ade80' : '#f87171';
            ctx.fillText('  ' + r.chg, r.x + wSym, y);
          }
          ctx.globalAlpha = 1;
        });
      },
      stop: function () {
        if (loop) loop.stop(); loop = null;
        if (timer) clearInterval(timer); timer = null;
        rows = [];
      }
    };
  })();

  // ----------------------------------------------------------------- chart
  var chart = (function () {
    var CW = 16, TICK_MS = 160;
    var candles = [], lastTick = 0, loop = null;
    function makeCandle() {
      var c = 100 + rnd(-2.5, 2.5);
      var o = c + rnd(-0.9, 0.9);
      var h = Math.max(o, c) + rnd(0.1, 0.4);
      var l = Math.min(o, c) - rnd(0.1, 0.4);
      return { o: o, c: c, h: h, l: l, do: o, dc: c, dh: h, dl: l, w: Math.round(rnd(4, 10)) };
    }
    function reset() {
      candles = [];
      var n = Math.max(8, Math.floor(W / CW));
      for (var i = 0; i < n; i++) candles.push(makeCandle());
      lastTick = performance.now();
    }
    return {
      start: function () {
        fit2d(); reset(); clearBlack();
        loop = makeLoop(function (ts) {
          if (ts - lastTick >= TICK_MS) {
            lastTick = ts;
            var n = 1 + ((Math.random() * 3) | 0);
            for (var t = 0; t < n; t++) {
              var cd = candles[(Math.random() * candles.length) | 0];
              cd.c = Math.max(94, Math.min(106, cd.c + rnd(-0.6, 0.6)));
              if (Math.random() < 0.35) cd.o = Math.max(94, Math.min(106, cd.o + rnd(-0.2, 0.2)));
              cd.h = Math.max(cd.o, cd.c) + rnd(0.1, 0.4);
              cd.l = Math.min(cd.o, cd.c) - rnd(0.1, 0.4);
            }
          }
          clearBlack();
          var lo = Infinity, hi = -Infinity, i, c;
          for (i = 0; i < candles.length; i++) {
            c = candles[i];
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
          var breathe = Math.sin(ts * 0.00022);
          var bandHalf = H * (0.30 + 0.10 * breathe);
          var midY = H * (0.5 + 0.05 * Math.sin(ts * 0.00013 + 1.7));
          var top = midY - bandHalf, bot = midY + bandHalf;
          function yFor(p) { return bot - ((p - lo) / (hi - lo)) * (bot - top); }
          ctx.strokeStyle = 'rgba(255,255,255,0.045)';
          ctx.lineWidth = 1;
          for (var g = 0; g <= 4; g++) {
            var gy = Math.round(top + (g / 4) * (bot - top)) + 0.5;
            ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
          }
          ctx.globalAlpha = 0.62;
          for (i = 0; i < candles.length; i++) {
            var cd2 = candles[i];
            var x = Math.round(i * CW + CW / 2);
            var up = cd2.dc >= cd2.do;
            var col = up ? '#4ade80' : '#f87171';
            var yO = yFor(cd2.do), yC = yFor(cd2.dc), yH = yFor(cd2.dh), yL = yFor(cd2.dl);
            ctx.strokeStyle = col;
            ctx.beginPath(); ctx.moveTo(x + 0.5, yH); ctx.lineTo(x + 0.5, yL); ctx.stroke();
            ctx.fillStyle = col;
            var yTop = Math.min(yO, yC);
            ctx.fillRect(x - cd2.w / 2, yTop, cd2.w, Math.max(1.5, Math.abs(yC - yO)));
          }
          ctx.globalAlpha = 1;
        });
      },
      stop: function () { if (loop) loop.stop(); loop = null; }
    };
  })();

  // ----------------------------------------------------------------- matrix
  var matrix = (function () {
    var FS = 18, TRAIL = 16;
    var cols = 0, drops = [], speeds = [], cells = [];
    var glyphs = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜｦﾝ0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ$¥+=*<>:.;';
    var greens = ['#0d5a26', '#148f3c', '#22c55e', '#4ade80', '#86efac'];
    var loop = null;
    function rg() { return glyphs[(Math.random() * glyphs.length) | 0]; }
    function reset() {
      cols = Math.ceil(W / FS);
      drops = []; speeds = []; cells = [];
      for (var i = 0; i < cols; i++) {
        drops[i] = Math.random() * -40;
        speeds[i] = 0.4 + Math.random() * 0.9;
        cells[i] = [];
        for (var k = 0; k < TRAIL; k++) cells[i].push(rg());
      }
    }
    return {
      start: function () {
        fit2d(); reset(); clearBlack();
        loop = makeLoop(function () {
          clearBlack();
          ctx.font = FS + 'px monospace';
          ctx.textAlign = 'left';
          for (var i = 0; i < cols; i++) {
            var x = i * FS;
            var headY = Math.round(drops[i] * FS);
            var head = cells[i];
            for (var k = 0; k < TRAIL; k++) {
              var y = headY - k * FS;
              if (y < -FS || y > H + FS) continue;
              ctx.globalAlpha = Math.pow(1 - k / TRAIL, 1.5);
              ctx.fillStyle = k === 0 ? '#e8fff0' : greens[(Math.random() * greens.length) | 0];
              ctx.fillText(head[k], x, y);
            }
            ctx.globalAlpha = 1;
            var prevFloor = Math.floor(drops[i]);
            drops[i] += speeds[i];
            if (Math.floor(drops[i]) !== prevFloor) {
              head.unshift(rg());
              head.length = TRAIL;
            }
            if (headY > H + TRAIL * FS && Math.random() < 0.03) drops[i] = -Math.random() * 20;
          }
        });
      },
      stop: function () { if (loop) loop.stop(); loop = null; }
    };
  })();

  // ------------------------------------------------------------------ black
  var black = {
    start: function () { fit2d(); clearBlack(); },
    stop: function () {}
  };

  var variants = { aurora: aurora, neural: neural, globe: globe, live: live, chart: chart, matrix: matrix, black: black };

  // badge
  var badge = document.createElement('div');
  badge.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:80;font:12px monospace;color:#4ade80;' +
    'background:rgba(0,0,0,0.6);border:1px solid rgba(74,222,128,0.25);padding:4px 9px;border-radius:8px;' +
    'opacity:0;transition:opacity .25s;pointer-events:none;letter-spacing:.5px';
  document.body.appendChild(badge);

  function set(name, silent) {
    if (!variants[name]) name = 'black';
    if (current) current.stop();
    currentName = name;
    current = variants[name];
    fit2d();
    current.start();
    try { localStorage.setItem('stonkbot-bg', name); } catch (e) {}
    if (!silent) {
      badge.textContent = 'bg: ' + name;
      badge.style.opacity = '1';
      clearTimeout(badge._t);
      badge._t = setTimeout(function () { badge.style.opacity = '0'; }, 1400);
    }
  }

  var saved = null;
  try { saved = localStorage.getItem('stonkbot-bg'); } catch (e) {}
  set(saved && variants[saved] ? saved : 'aurora', true);

  window.addEventListener('resize', function () {
    if (currentName === 'globe') return; // globe owns its own canvas sizing
    fit2d();
    if (current && current.resize) current.resize();
    clearBlack();
  });

  window.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (e.key === 'b' || e.key === 'B') {
      var idx = order.indexOf(currentName);
      var next = e.shiftKey ? (idx - 1 + order.length) % order.length : (idx + 1) % order.length;
      set(order[next]);
    }
  });
})();
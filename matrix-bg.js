/* StonkBot background: Matrix digital rain on a 2D canvas.
 * Deterministic rendering: the canvas is cleared and each column's trail is
 * redrawn every frame with an alpha curve. No accumulative fade means no
 * 8-bit quantization ghosts: trails fade smoothly and fully, always.
 * ~30fps, pauses when the tab is hidden, honors devicePixelRatio.
 */
(function () {
  var canvas = document.getElementById('neonBg');
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var FS = 18;                       // font size / column pitch in CSS px
  var TRAIL = 16;                    // chars per stream trail
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var cols = 0, drops = [], speeds = [], cells = [];
  var glyphs = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜｦﾝ0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ$¥+=*<>:.;';
  var greens = ['#0d5a26', '#148f3c', '#22c55e', '#4ade80', '#86efac'];

  function randGlyph() { return glyphs[(Math.random() * glyphs.length) | 0]; }

  function resize() {
    var w = window.innerWidth, h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cols = Math.ceil(w / FS);
    drops = new Array(cols);
    speeds = new Array(cols);
    cells = new Array(cols);
    for (var i = 0; i < cols; i++) {
      drops[i] = Math.random() * -40;         // stagger start heights
      speeds[i] = 0.4 + Math.random() * 0.9;  // chars per tick
      cells[i] = [];
      for (var k = 0; k < TRAIL; k++) cells[i].push(randGlyph());
    }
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

  var last = 0, ACC = 1000 / 30; // ~30fps: matrix-y and easy on the CPU
  function frame(ts) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (ts - last < ACC) return;
    last = ts;

    var w = window.innerWidth, h = window.innerHeight;

    // Full clear: every pixel is redrawn each frame, so nothing can stick.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = FS + 'px monospace';
    ctx.textAlign = 'left';

    for (var i = 0; i < cols; i++) {
      var x = i * FS;                          // integer x: no AA seam lines
      var headY = Math.round(drops[i] * FS);
      var head = cells[i];

      // draw the trail upward from the head with a smooth alpha falloff
      for (var k = 0; k < TRAIL; k++) {
        var y = headY - k * FS;
        if (y < -FS || y > h + FS) continue;
        ctx.globalAlpha = Math.pow(1 - k / TRAIL, 1.5);
        ctx.fillStyle = k === 0 ? '#e8fff0' : greens[(Math.random() * greens.length) | 0];
        ctx.fillText(head[k], x, y);
      }
      ctx.globalAlpha = 1;

      // advance; shift the glyph queue when the head crosses a cell boundary
      var prevFloor = Math.floor(drops[i]);
      drops[i] += speeds[i];
      if (Math.floor(drops[i]) !== prevFloor) {
        head.unshift(randGlyph());
        head.length = TRAIL;
      }
      if (headY > h + TRAIL * FS && Math.random() < 0.03) drops[i] = -Math.random() * 20; // respawn
    }
  }
  requestAnimationFrame(frame);
})();
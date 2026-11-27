/* StonkBot background: three.js space scene
 * - minimal humanoid robot with two glowing circle eyes (blink + track the ball)
 * - floating crystal ball with an animated candlestick chart inside
 * - starfield, gentle idle motion, mouse parallax, pauses when tab hidden
 * Lightweight: no shadows, no postprocessing, ~30 animated meshes.
 */
(function () {
  var canvas = document.getElementById('neonBg');
  if (!canvas || typeof THREE === 'undefined') return;

  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: false, alpha: true, powerPreference: 'low-power' });
  } catch (e) {
    console.warn('StonkBot background: WebGL unavailable, skipping 3D scene.');
    canvas.style.display = 'none';
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x000000, 0);

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(0, 0.25, 6.4);

  var world = new THREE.Group();
  scene.add(world);

  // ---------- lights ----------
  scene.add(new THREE.AmbientLight(0x8fa3c7, 0.65));
  var key = new THREE.DirectionalLight(0xffffff, 0.9);
  key.position.set(3, 5, 4);
  scene.add(key);
  var rim = new THREE.DirectionalLight(0x4ade80, 0.5);
  rim.position.set(-4, 1.5, -2);
  scene.add(rim);
  var ballLight = new THREE.PointLight(0xeaf6ff, 0.7, 14);
  scene.add(ballLight);

  // ---------- starfield ----------
  var starGeo = new THREE.BufferGeometry();
  var starCount = 700, starPos = new Float32Array(starCount * 3);
  for (var i = 0; i < starCount; i++) {
    var r = 16 + Math.random() * 14;
    var th = Math.random() * Math.PI * 2;
    var ph = Math.acos(2 * Math.random() - 1);
    starPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
    starPos[i * 3 + 1] = r * Math.sin(ph) * Math.sin(th) * 0.6;
    starPos[i * 3 + 2] = r * Math.cos(ph);
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  var stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    color: 0xcdd8ff, size: 0.055, sizeAttenuation: true, transparent: true, opacity: 0.85
  }));
  world.add(stars);

  // ---------- helpers ----------
  function glowTexture(inner, outer) {
    var c = document.createElement('canvas');
    c.width = c.height = 128;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, inner);
    grad.addColorStop(0.35, outer);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    var tex = new THREE.CanvasTexture(c);
    return tex;
  }
  var softGlow = glowTexture('rgba(255,255,255,0.7)', 'rgba(255,255,255,0.14)');
  var eyeGlow = glowTexture('rgba(190,255,210,1)', 'rgba(74,222,128,0.45)');

  // ---------- crystal ball ----------
  var ballAnchor = new THREE.Group();
  ballAnchor.position.set(1.35, 0.55, 0);
  world.add(ballAnchor);

  var ballGroup = new THREE.Group();
  ballAnchor.add(ballGroup);

  var ballCore = new THREE.Mesh(
    new THREE.SphereGeometry(1.15, 40, 40),
    new THREE.MeshPhongMaterial({
      color: 0xffffff, transparent: true, opacity: 0.12, shininess: 90,
      specular: 0xffffff, depthWrite: false
    })
  );
  ballGroup.add(ballCore);

  var ballWire = new THREE.Mesh(
    new THREE.SphereGeometry(1.24, 18, 12),
    new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.05 })
  );
  ballGroup.add(ballWire);

  var ballHalo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: softGlow, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.38
  }));
  ballHalo.scale.set(4.6, 4.6, 1);
  ballAnchor.add(ballHalo);

  // inner stage: ring + disc
  var ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.74, 0.012, 8, 64),
    new THREE.MeshBasicMaterial({ color: 0xd7e3ea })
  );
  ring.rotation.x = Math.PI / 2;
  ballGroup.add(ring);

  var disc = new THREE.Mesh(
    new THREE.CircleGeometry(0.72, 48),
    new THREE.MeshBasicMaterial({ color: 0x05070f, transparent: true, opacity: 0.55 })
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = -0.02;
  ballGroup.add(disc);

  // candlesticks inside the ball
  var NUM_CANDLES = 10;
  var candles = [];
  var chartGroup = new THREE.Group();
  ballGroup.add(chartGroup);
  for (var ci = 0; ci < NUM_CANDLES; ci++) {
    var t = ci / (NUM_CANDLES - 1);
    var cx = -0.6 + t * 1.2;
    var cz = -Math.pow(cx, 2) * 0.22; // arc so it sits inside the sphere
    var up = ci % 3 !== 0;
    var candle = new THREE.Group();
    var col = up ? 0x34d399 : 0xf87171;
    var bodyMat = new THREE.MeshBasicMaterial({ color: col });
    var body = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.1, 0.075), bodyMat);
    var wick = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.14, 0.008), bodyMat);
    candle.add(body); candle.add(wick);
    candle.position.set(cx, 0, cz);
    chartGroup.add(candle);
    candles.push({ group: candle, body: body, wick: wick, open: 0, close: up ? 0.2 : -0.2, targetO: 0, targetC: up ? 0.2 : -0.2 });
  }

  // trend line above the candles
  var HIST = 26;
  var hist = [];
  for (var h = 0; h < HIST; h++) hist.push(Math.sin(h * 0.5) * 0.3);
  var lineGeo = new THREE.BufferGeometry();
  var linePos = new Float32Array(HIST * 3);
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  var trendLine = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({
    color: 0x4ade80, transparent: true, opacity: 0.9
  }));
  ballGroup.add(trendLine);

  var nextCandleStep = 0;
  function stepCandles(t) {
    if (t < nextCandleStep) return;
    nextCandleStep = t + 2.2;
    for (var k = 0; k < candles.length; k++) {
      var c = candles[k];
      c.targetO = c.close;
      c.targetC = Math.max(-0.55, Math.min(0.55, c.close + (Math.random() - 0.48) * 0.5));
    }
    hist.push(candles[candles.length - 1].targetC);
    hist.shift();
  }

  // ---------- robot ----------
  var robot = new THREE.Group();
  robot.position.set(-2.0, -0.28, 0.7);
  robot.scale.set(1.15, 1.15, 1.15);
  world.add(robot);

  var bodyMatR = new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.5, metalness: 0.3 });
  var bodyMatD = new THREE.MeshStandardMaterial({ color: 0x262b32, roughness: 0.6, metalness: 0.3 });

  // legs (simple blocks)
  var legGeo = new THREE.BoxGeometry(0.12, 0.5, 0.12);
  var legL = new THREE.Mesh(legGeo, bodyMatD); legL.position.set(-0.16, 0.25, 0);
  var legR = new THREE.Mesh(legGeo, bodyMatD); legR.position.set(0.16, 0.25, 0);
  robot.add(legL); robot.add(legR);

  // torso
  var torso = new THREE.Mesh(new THREE.SphereGeometry(0.4, 24, 18), bodyMatR);
  torso.scale.set(1, 1.28, 0.72);
  torso.position.y = 0.78;
  robot.add(torso);

  // arms
  function makeArm(side) {
    var arm = new THREE.Group();
    var upper = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 8), bodyMatD);
    upper.position.y = -0.25;
    arm.add(upper);
    var hand = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), bodyMatR);
    hand.position.y = -0.52;
    arm.add(hand);
    arm.position.set(0.45 * side, 1.02, 0);
    arm.rotation.z = 0.32 * side;
    robot.add(arm);
    return arm;
  }
  var armL = makeArm(-1), armR = makeArm(1);

  // head group (yaw toward the ball, plus idle wander)
  var head = new THREE.Group();
  head.position.y = 1.52;
  robot.add(head);

  var skull = new THREE.Mesh(new THREE.SphereGeometry(0.34, 28, 22), bodyMatR);
  skull.scale.set(1, 1.08, 0.92);
  head.add(skull);

  // two glowing circle eyes
  var eyeMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });
  var eyeGeo = new THREE.CircleGeometry(0.05, 24);
  var eyes = new THREE.Group();
  head.add(eyes);
  [-1, 1].forEach(function (side) {
    var eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(0.115 * side, 0.03, 0.305);
    eyes.add(eye);
    var halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: eyeGlow, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9
    }));
    halo.scale.set(0.26, 0.26, 1);
    halo.position.copy(eye.position);
    eyes.add(halo);
  });

  // antenna
  var antenna = new THREE.Mesh(
    new THREE.CylinderGeometry(0.01, 0.01, 0.2, 6),
    bodyMatD
  );
  antenna.position.y = 0.45;
  head.add(antenna);
  var antennaTip = new THREE.Sprite(new THREE.SpriteMaterial({
    map: eyeGlow, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9
  }));
  antennaTip.scale.set(0.2, 0.2, 1);
  antennaTip.position.y = 0.57;
  head.add(antennaTip);

  // ---------- interaction ----------
  var mouse = { x: 0, y: 0 }, camTarget = { x: 0, y: 0.25 };
  window.addEventListener('mousemove', function (e) {
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });

  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  var running = true;
  document.addEventListener('visibilitychange', function () {
    running = !document.hidden;
    if (running) { clock.getDelta(); requestAnimationFrame(animate); }
  });

  // ---------- animation ----------
  var clock = new THREE.Clock();
  // robot face (+z in local space) must point at the ball: rotation.y = atan2(dx, dz)
  var yawToBall = Math.atan2(ballAnchor.position.x - robot.position.x, ballAnchor.position.z - robot.position.z);

  var nextBlink = 2, blinkStart = -1, BLINK_MS = 130;

  function animate() {
    if (!running) return;
    requestAnimationFrame(animate);
    var dt = Math.min(clock.getDelta(), 0.05);
    var t = clock.elapsedTime;

    // idle float: ball + robot
    ballAnchor.position.y = 0.55 + Math.sin(t * 0.8) * 0.09;
    ballGroup.rotation.y = Math.sin(t * 0.25) * 0.18;
    ballGroup.rotation.x = Math.sin(t * 0.4) * 0.05;
    ballLight.position.copy(ballAnchor.position);
    ballHalo.material.opacity = 0.45 + Math.sin(t * 1.4) * 0.08;

    robot.position.y = -0.25 + Math.sin(t * 1.1) * 0.05;
    robot.rotation.y = yawToBall + Math.sin(t * 0.35) * 0.05;
    head.rotation.y = Math.sin(t * 0.6) * 0.12;
    head.rotation.x = Math.sin(t * 0.9) * 0.04;
    armL.rotation.x = Math.sin(t * 0.9) * 0.12;
    armR.rotation.x = Math.sin(t * 0.9 + 2) * 0.12;
    antennaTip.material.opacity = 0.7 + Math.sin(t * 3) * 0.3;

    // candles: smooth step toward new targets, then refresh targets
    stepCandles(t);
    for (var k = 0; k < candles.length; k++) {
      var c = candles[k];
      c.open += (c.targetO - c.open) * 0.06;
      c.close += (c.targetC - c.close) * 0.06;
      var hgt = Math.max(0.02, Math.abs(c.close - c.open));
      c.body.scale.y = hgt;
      c.body.position.y = (c.open + c.close) / 2;
      c.wick.scale.y = hgt + 0.07;
      c.wick.position.y = (c.open + c.close) / 2;
    }

    // trend line: rolling history of closes
    for (var p = 0; p < HIST; p++) {
      var px = -0.66 + (p / (HIST - 1)) * 1.32;
      linePos[p * 3] = px;
      linePos[p * 3 + 1] = 0.22 + hist[p] * 0.8;
      linePos[p * 3 + 2] = -Math.pow(px, 2) * 0.22 + 0.08;
    }
    lineGeo.attributes.position.needsUpdate = true;

    // eyes: blink cycle + gentle look-around
    var eyeSy = 1;
    if (blinkStart >= 0) {
      var bt = (t - blinkStart) * 1000;
      if (bt < BLINK_MS) {
        eyeSy = bt < BLINK_MS / 2 ? 0.1 : 1; // shut, then reopen
      } else {
        blinkStart = -1;
      }
    } else if (t > nextBlink) {
      blinkStart = t;
      nextBlink = t + 1.6 + Math.random() * 3.2;
      eyeSy = 0.1;
    }
    eyes.scale.y = eyeSy;
    eyes.position.x = Math.sin(t * 0.5) * 0.015;

    // stars drift + camera parallax
    stars.rotation.y += dt * 0.004;
    camTarget.x = mouse.x * 0.4;
    camTarget.y = 0.25 + mouse.y * 0.25;
    camera.position.x += (camTarget.x - camera.position.x) * 0.04;
    camera.position.y += (camTarget.y - camera.position.y) * 0.04;
    camera.lookAt(0, 0.35, 0);

    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);
})();
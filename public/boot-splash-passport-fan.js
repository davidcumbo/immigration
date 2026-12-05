/**
 * Boot splash — one open wine passport leafing pages (“esfolhar”).
 * Draws the prepared owner-reference asset (wine covers, cream fan) and keeps
 * the page edges in continuous motion for #boot-splash[data-boot-waiting].
 */
(function () {
  var splash = null;
  var canvas = null;
  var ctx = null;
  var raf = 0;
  var start = 0;
  var running = false;
  var dpr = 1;
  var W = 480;
  var H = 280;
  var DISPLAY_W = 300;
  var DISPLAY_H = 150;

  var srcImg = null;
  var ready = false;

  function bootReady() {
    return document.documentElement.getAttribute('data-standalone-boot') === '1';
  }

  function waiting() {
    splash = document.getElementById('boot-splash');
    return !!(splash && splash.getAttribute('data-boot-waiting') === '1');
  }

  function ensureCanvas() {
    if (!splash) return false;
    var host = splash.querySelector('.boot-splash-passport');
    if (!host) return false;
    canvas = host.querySelector('canvas.boot-splash-passport-canvas');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'boot-splash-passport-canvas';
      canvas.setAttribute('aria-hidden', 'true');
      host.appendChild(canvas);
    }
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = DISPLAY_W + 'px';
    canvas.style.height = DISPLAY_H + 'px';
    ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    return true;
  }

  function loadSource() {
    if (srcImg) return;
    srcImg = new Image();
    srcImg.decoding = 'async';
    srcImg.onload = function () {
      ready = true;
      if (waiting()) startFan();
    };
    srcImg.src = '/boot-splash-passport-open.png';
  }

  function bookSize(scale) {
    return {
      dw: srcImg.naturalWidth * scale,
      dh: srcImg.naturalHeight * scale,
    };
  }

  function drawBook(ox, oy, scale, alpha) {
    if (!ready || !srcImg) return;
    var size = bookSize(scale);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(srcImg, ox - size.dw / 2, oy - size.dh / 2, size.dw, size.dh);
    ctx.restore();
  }

  /** Clip to the cream fan (upper book), leave the wine cover lip stable. */
  function clipFan() {
    ctx.beginPath();
    ctx.rect(0, 0, W, H * 0.72);
    ctx.clip();
  }

  function paint(now) {
    if (!ctx || !running) return;
    if (!ready) {
      raf = requestAnimationFrame(paint);
      return;
    }
    var t = (now - start) / 1000;
    ctx.clearRect(0, 0, W, H);

    var cx = W / 2;
    var cy = H * 0.56;
    var scale = Math.min((W * 0.94) / srcImg.naturalWidth, (H * 0.92) / srcImg.naturalHeight);
    var size = bookSize(scale);

    // Soft contact shadow under the wine cover.
    ctx.save();
    ctx.translate(cx, cy + size.dh * 0.44);
    ctx.scale(1.08, 0.22);
    var sg = ctx.createRadialGradient(0, 0, 6, 0, 0, 170);
    sg.addColorStop(0, 'rgba(0,0,0,0.62)');
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(0, 0, 170, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Stable base — true open-book geometry from the owner reference.
    drawBook(cx, cy, scale, 1);

    // Continuous esfolhar: stacked page-fan copies with clear lateral leafing.
    // Amplitude is intentional — processing wait must read as active riffling.
    var layers = 9;
    for (var i = 0; i < layers; i++) {
      var wave = t * (3.1 + i * 0.35) + i * 0.82;
      var side = i % 2 === 0 ? 1 : -1;
      var dx = Math.sin(wave) * (4.5 + i * 1.35) * side * 0.55 + Math.sin(wave * 0.55) * (3.2 + i * 0.7);
      var dy = Math.cos(wave * 1.15) * (2.2 + i * 0.7) - i * 0.7;
      var sc = scale * (1 + Math.sin(wave * 0.7) * 0.018 + i * 0.002);
      var skew = Math.sin(wave * 0.9) * (0.012 + i * 0.0025);

      ctx.save();
      clipFan();
      ctx.translate(cx + dx, cy + dy);
      ctx.transform(1, 0, skew, 1, 0, 0);
      ctx.globalAlpha = 0.11 + 0.1 * ((i + 1) / layers);
      ctx.globalCompositeOperation = i % 3 === 0 ? 'lighter' : 'source-over';
      var sz = bookSize(sc);
      ctx.drawImage(srcImg, -sz.dw / 2, -sz.dh / 2, sz.dw, sz.dh);
      ctx.restore();
    }

    // Fast edge shimmer along the left dense fan (reads as sheets separating).
    var shimmer = 5;
    for (var s = 0; s < shimmer; s++) {
      var ph = t * (4.4 + s * 0.55) + s * 1.1;
      var sx = Math.sin(ph) * (6 + s * 2.2) - (8 + s * 3);
      var sy = Math.cos(ph * 1.3) * (2.5 + s * 0.9) - (4 + s * 1.4);
      ctx.save();
      clipFan();
      // Left half of the fan only.
      ctx.beginPath();
      ctx.rect(0, 0, W * 0.56, H * 0.72);
      ctx.clip();
      ctx.globalAlpha = 0.1 + 0.06 * (s / shimmer);
      ctx.globalCompositeOperation = 'source-over';
      drawBook(cx + sx, cy + sy, scale * (1.01 + s * 0.004), 1);
      ctx.restore();
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    raf = requestAnimationFrame(paint);
  }

  function startFan() {
    if (running) return;
    if (!bootReady() || !waiting()) return;
    if (!ensureCanvas()) return;
    loadSource();
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      running = true;
      start = performance.now();
      var waitReady = function () {
        if (!ready) {
          requestAnimationFrame(waitReady);
          return;
        }
        ctx.clearRect(0, 0, W, H);
        drawBook(
          W / 2,
          H * 0.56,
          Math.min((W * 0.94) / srcImg.naturalWidth, (H * 0.92) / srcImg.naturalHeight),
          1
        );
        running = false;
      };
      waitReady();
      return;
    }
    running = true;
    start = performance.now();
    raf = requestAnimationFrame(paint);
  }

  function stopFan() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function sync() {
    if (waiting()) startFan();
    else stopFan();
  }

  function arm() {
    splash = document.getElementById('boot-splash');
    if (!splash) return;
    loadSource();
    sync();
    var mo = new MutationObserver(sync);
    mo.observe(splash, { attributes: true, attributeFilter: ['data-boot-waiting', 'class'] });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', arm);
  } else {
    arm();
  }
})();

// Weather effects layer for kindwerley.com.
// Sits between the sky photo and the page content: distant rain, snow, sleet and
// lightning that come out of the clouds of each photo, never over the text.
// It reads the scene chosen by sky.js from <html data-weather data-sky-time data-sky-image>.
(() => {
  'use strict';

  const sky = document.querySelector('.sky');
  if (!sky || !window.HTMLCanvasElement) return;

  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const canvas = document.createElement('canvas');
  canvas.className = 'sky__fx';
  canvas.setAttribute('aria-hidden', 'true');
  sky.insertBefore(canvas, sky.querySelector('.sky__veil'));
  const ctx = canvas.getContext('2d');
  const off = document.createElement('canvas');
  const oc = off.getContext('2d');

  // Where precipitation is visible in each photo, in image coordinates (0..1) of the
  // horizontal (16:9) version: x0, x1 = sides; y0 = cloud base; y1 = where it fades into the layer below.
  const ZONES = {
    lightrain: { night: [.05, .95, .42, .6], dawn: [.05, .95, .44, .58], day: [.05, .95, .44, .58], sunset: [.05, .95, .44, .58] },
    rain: { night: [.22, .92, .4, .64], dawn: [.3, .88, .4, .64], day: [.28, .88, .4, .64], sunset: [.3, .9, .4, .64] },
    storm: { night: [.3, .72, .56, .76], dawn: [.42, .72, .54, .72], day: [.36, .6, .62, .82], sunset: [.32, .7, .54, .72] },
    snow: { night: [0, 1, .34, .62], dawn: [0, 1, .36, .6], day: [0, 1, .36, .6], sunset: [0, 1, .36, .6] },
    sleet: { night: [0, 1, .36, .62], dawn: [0, 1, .38, .6], day: [0, 1, .38, .6], sunset: [0, 1, .38, .6] }
  };
  // Storm core lit by lightning (x, y, radius) in the same coordinates.
  const CORES = { night: [.5, .38, .22], dawn: [.56, .36, .2], day: [.5, .45, .2], sunset: [.56, .38, .2] };
  // Vertical photos are the centre 9:16 crop of the horizontal ones.
  const CROP_X = (1 - (9 / 16) / (16 / 9)) / 2;
  const CROP_W = (9 / 16) / (16 / 9);

  let W = 0, H = 0, dpr = 1, raf = 0, last = 0, nextFlash = Infinity;
  let scene = null, zone = null, parts = [], flashes = [], lit = null;
  const photo = new Image();
  photo.decoding = 'async';
  photo.onload = () => { prepare(); };

  function readScene() {
    const condition = root.dataset.weather;
    const time = root.dataset.skyTime;
    const image = root.dataset.skyImage;
    if (!condition || !time || !ZONES[condition] || !ZONES[condition][time] || !image) return null;
    return { condition, time, image };
  }

  // Map image coordinates to the screen, following the CSS "cover" crop of the sky layer.
  function mapper() {
    const iw = photo.naturalWidth || 16, ih = photo.naturalHeight || 9;
    const vertical = ih > iw;
    const s = Math.max(W / iw, H / ih);
    const dw = iw * s, dh = ih * s, ox = (W - dw) / 2, oy = (H - dh) / 2;
    return (x, y) => [ox + (vertical ? (x - CROP_X) / CROP_W : x) * dw, oy + y * dh];
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = window.innerWidth;
    H = window.innerHeight;
    for (const c of [canvas, off]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    oc.setTransform(dpr, 0, 0, dpr, 0, 0);
    oc.lineCap = 'round';
    prepare();
  }

  function prepare() {
    parts = []; flashes = []; zone = null; lit = null; nextFlash = Infinity;
    if (!scene || !photo.complete || !photo.naturalWidth) { ctx.clearRect(0, 0, W, H); return; }
    const z = ZONES[scene.condition][scene.time];
    const map = mapper();
    const [x0, y0] = map(z[0], z[2]);
    const [x1, y1] = map(z[1], z[3]);
    const cx0 = Math.max(0, x0), cx1 = Math.min(W, x1);
    if (cx1 - cx0 < 10) { ctx.clearRect(0, 0, W, H); return; }
    zone = { x0: cx0, x1: cx1, y0, y1, w: cx1 - cx0, h: y1 - y0, full: x0 <= 0 && x1 >= W };

    const area = zone.w * zone.h / (1280 * 200);
    const drop = () => {
      const d = Math.random();
      return { t: 'r', x: zone.x0 + Math.random() * zone.w, y: zone.y0 + Math.random() * zone.h, d,
        l: (4 + 10 * d) * (zone.h / 220) * (.7 + Math.random() * .6), v: zone.h * .9 * (.6 + d * .9), a: .05 + .14 * d, w: .5 + .6 * d };
    };
    const flake = fast => {
      const d = Math.random();
      return { t: 's', x: zone.x0 + Math.random() * zone.w, y: zone.y0 + Math.random() * zone.h, d,
        r: (fast ? .45 : .6) + d * (fast ? .6 : 1.1), v: zone.h * (fast ? .6 : .12) * (.6 + d * .8), p: Math.random() * 6.3, a: .25 + .45 * d };
    };
    const add = (n, make) => { for (let i = 0; i < n; i++) parts.push(make()); };
    const c = scene.condition;
    if (c === 'lightrain') add(250 * area, drop);
    if (c === 'rain') add(840 * area, drop);
    if (c === 'storm') add(660 * area, drop);
    if (c === 'snow') add(540 * area, () => flake(false));
    if (c === 'sleet') { add(300 * area, drop); add(300 * area, () => flake(true)); }

    if (c === 'storm') {
      prepareLightning(map);
      nextFlash = performance.now() + 1500;
    }
    draw(performance.now(), true);
  }

  // Lightning light: the cloud photo itself, brightened and tinted and limited to the storm core,
  // drawn with "screen" during a flash so the cloud texture lights up from inside.
  function prepareLightning(map) {
    const c = document.createElement('canvas');
    c.width = Math.round(W); c.height = Math.round(H);
    const g = c.getContext('2d');
    const [ax, ay] = map(0, 0), [bx, by] = map(1, 1);
    const vertical = photo.naturalHeight > photo.naturalWidth;
    const left = vertical ? map(CROP_X, 0)[0] : ax, right = vertical ? map(CROP_X + CROP_W, 0)[0] : bx;
    g.filter = 'brightness(1.9) contrast(1.25) saturate(.4)';
    g.drawImage(photo, left, ay, right - left, by - ay);
    g.filter = 'none';
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = '#b8c8ff';
    g.fillRect(0, 0, W, H);
    const core = CORES[scene.time];
    const [gx, gy] = map(core[0], core[1]);
    const r = core[2] * Math.max(W, H) * 1.5;
    g.globalCompositeOperation = 'destination-in';
    g.save();
    g.translate(gx, gy);
    g.scale(1.6, 1);
    const rg = g.createRadialGradient(0, 0, 0, 0, 0, r);
    rg.addColorStop(0, '#000');
    rg.addColorStop(.45, 'rgba(0,0,0,.6)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.fillRect(-r, -r, r * 2, r * 2);
    g.restore();
    lit = c;
  }

  function makeBolt() {
    const pts = [];
    let x = zone.x0 + zone.w * (.2 + Math.random() * .6), y = zone.y0 - 4;
    const end = zone.y0 + zone.h * (.55 + Math.random() * .4);
    pts.push([x, y]);
    while (y < end) { x += (Math.random() - .5) * zone.w * .05; y += zone.h * (.04 + Math.random() * .07); pts.push([x, y]); }
    return pts;
  }

  function draw(now, still) {
    const dt = Math.min(.05, (now - last) / 1000);
    last = now;
    ctx.clearRect(0, 0, W, H);
    if (!zone) return;

    if (parts.length) {
      oc.globalCompositeOperation = 'source-over';
      oc.clearRect(0, 0, W, H);
      const wind = .08 + .06 * Math.sin(now / 2600);
      const color = scene.time === 'night' ? '175,190,215' : '225,232,242';
      for (const p of parts) {
        if (p.t === 'r') {
          if (!still) { p.y += p.v * dt; p.x += p.v * wind * dt; if (p.y > zone.y1) { p.y = zone.y0 - p.l; p.x = zone.x0 + Math.random() * zone.w; } }
          oc.strokeStyle = `rgba(${color},${p.a})`;
          oc.lineWidth = p.w;
          oc.beginPath(); oc.moveTo(p.x, p.y); oc.lineTo(p.x + p.l * wind, p.y + p.l); oc.stroke();
        } else {
          if (!still) { p.y += p.v * dt; p.p += dt; p.x += Math.sin(p.p * 1.1) * 6 * dt; if (p.y > zone.y1) { p.y = zone.y0; p.x = zone.x0 + Math.random() * zone.w; } }
          oc.fillStyle = `rgba(255,255,255,${p.a})`;
          oc.beginPath(); oc.arc(p.x, p.y, p.r, 0, 7); oc.fill();
        }
      }
      // Fade in under the cloud base, out into the layer below and at the sides.
      oc.globalCompositeOperation = 'destination-in';
      const vg = oc.createLinearGradient(0, zone.y0, 0, zone.y1);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(.18, '#000'); vg.addColorStop(.7, '#000'); vg.addColorStop(1, 'rgba(0,0,0,0)');
      oc.fillStyle = vg; oc.fillRect(0, 0, W, H);
      if (!zone.full) {
        const hg = oc.createLinearGradient(zone.x0, 0, zone.x1, 0);
        hg.addColorStop(0, 'rgba(0,0,0,0)'); hg.addColorStop(.15, '#000'); hg.addColorStop(.85, '#000'); hg.addColorStop(1, 'rgba(0,0,0,0)');
        oc.fillStyle = hg; oc.fillRect(0, 0, W, H);
      }
      // Curtains: heavier and lighter bands drift sideways.
      const cg = oc.createLinearGradient(zone.x0, 0, zone.x1, 0), phase = now / 5000;
      for (let i = 0; i <= 8; i++) {
        const v = .55 + .45 * Math.sin(i * 1.3 + phase) * Math.sin(i * .7 - phase * .6);
        cg.addColorStop(i / 8, `rgba(0,0,0,${Math.max(.15, v)})`);
      }
      oc.fillStyle = cg; oc.fillRect(0, 0, W, H);
      oc.globalCompositeOperation = 'source-over';
      ctx.drawImage(off, 0, 0, W, H);
    }

    if (scene.condition === 'storm' && !still) {
      if (now > nextFlash) {
        flashes.push({ t: now, bolt: Math.random() < .45 ? makeBolt() : null });
        nextFlash = now + 4000 + Math.random() * 10000;
      }
      flashes = flashes.filter(f => now - f.t < 650);
      for (const f of flashes) {
        const e = (now - f.t) / 650;
        const level = [1, .25, .8, .15, .4][Math.min(4, Math.floor(e * 5))] * (1 - e);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        if (lit) { ctx.globalAlpha = Math.min(1, level * (scene.time === 'night' ? .95 : .6)); ctx.drawImage(lit, 0, 0, W, H); ctx.globalAlpha = 1; }
        if (f.bolt && level > .3) {
          ctx.strokeStyle = `rgba(235,240,255,${.5 * level})`;
          ctx.lineWidth = .9;
          ctx.shadowColor = '#c9d8ff';
          ctx.shadowBlur = 10;
          ctx.beginPath();
          f.bolt.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  function loop(now) {
    draw(now, false);
    raf = window.requestAnimationFrame(loop);
  }

  function start() {
    window.cancelAnimationFrame(raf);
    raf = 0;
    if (!zone || document.hidden || reduceMotion.matches) return;
    last = performance.now();
    raf = window.requestAnimationFrame(loop);
  }

  function update() {
    const next = readScene();
    const changed = JSON.stringify(next) !== JSON.stringify(scene);
    scene = next;
    if (!changed) return;
    if (!scene) { zone = null; ctx.clearRect(0, 0, W, H); start(); return; }
    if (photo.src !== scene.image) photo.src = scene.image; else prepare();
    if (photo.complete) prepare();
    start();
  }

  new MutationObserver(() => { update(); start(); })
    .observe(root, { attributes: true, attributeFilter: ['data-weather', 'data-sky-time', 'data-sky-image'] });
  photo.addEventListener('load', start);
  window.addEventListener('resize', () => { window.clearTimeout(resize.timer); resize.timer = window.setTimeout(() => { resize(); start(); }, 150); });
  document.addEventListener('visibilitychange', start);
  reduceMotion.addEventListener?.('change', start);

  resize();
  update();
})();

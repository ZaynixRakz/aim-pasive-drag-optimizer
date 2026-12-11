/* Aim Passive · Zaynix — real calibration & training engine (works offline) */
(function () {
  'use strict';

  var KEY = 'zaynix.aim.v3';
  var DEF = {
    hs: 100, sm: 35, hd: 50, fov: 180, style: 'balanced', grip: 3,
    cross: 'cross', dragPx: 0, dragMs: 0,
    profiles: [], history: []
  };
  var S = load();

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return JSON.parse(JSON.stringify(DEF));
      var o = JSON.parse(raw);
      for (var k in DEF) if (o[k] === undefined) o[k] = DEF[k];
      return o;
    } catch (e) { return JSON.parse(JSON.stringify(DEF)); }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  }

  // ── toast ──
  var toastEl = document.getElementById('toast'), toastT = 0;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(function () { toastEl.classList.remove('on'); }, 1800);
  }

  // ── router ──
  var navBtns = document.querySelectorAll('.tabs button');
  function go(page) {
    document.querySelectorAll('.page').forEach(function (p) {
      p.classList.toggle('on', p.id === 'page-' + page);
    });
    navBtns.forEach(function (b) { b.classList.toggle('on', b.dataset.page === page); });
    if (page === 'train') fitCanvas(cv);
    if (page === 'cfg') drawCross();
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }
  navBtns.forEach(function (b) {
    b.addEventListener('click', function () { go(b.dataset.page); });
  });
  document.getElementById('goTrain').addEventListener('click', function () { go('train'); });
  document.getElementById('goCal').addEventListener('click', function () { go('cal'); });

  // ── device info ──
  function deviceName() {
    var w = window.screen.width, h = window.screen.height;
    var dpr = window.devicePixelRatio || 1;
    var long = Math.max(w, h);
    if (long >= 1000) return 'iPad';
    var map = {
      320: 'iPhone SE / 5s', 375: 'iPhone 11 Pro / 13 mini', 390: 'iPhone 12–14',
      393: 'iPhone 14 Pro / 15 Pro', 414: 'iPhone XR / 11 Pro Max',
      428: 'iPhone 12–14 Plus', 430: 'iPhone 15 Pro Max'
    };
    if (long === 414 && dpr === 3) return 'iPhone 11 Pro Max';
    return map[long] || ('iPhone ' + Math.round(long) + 'pt');
  }
  function iosVersion() {
    var m = /OS (\d+[_\d]*) like Mac OS X/.exec(navigator.userAgent);
    return m ? 'iOS ' + m[1].replace(/_/g, '.') : (navigator.platform || 'unknown');
  }

  var hzSample = { frames: 0, start: 0 };
  function measureHz(cb) {
    hzSample = { frames: 0, start: performance.now() };
    (function step(t) {
      hzSample.frames++;
      if (t - hzSample.start < 800) requestAnimationFrame(step);
      else cb(Math.round(hzSample.frames * 1000 / (t - hzSample.start)));
    })(performance.now());
  }

  function initDevice() {
    document.getElementById('devModel').textContent = deviceName();
    document.getElementById('dScreen').textContent =
      window.screen.width + '×' + window.screen.height + ' @' + (window.devicePixelRatio || 1) + 'x';
    document.getElementById('dTouch').textContent = (navigator.maxTouchPoints || 0) + ' point';
    document.getElementById('dIOS').textContent = iosVersion();
    document.getElementById('dStandalone').textContent =
      (window.navigator.standalone || window.matchMedia('(display-mode: standalone)').matches)
        ? 'Terpasang (app)' : 'Browser';
    var hzEl = document.getElementById('dHz');
    var hzDone = false;
    measureHz(function (hz) { hzDone = true; hzEl.textContent = (hz >= 30 ? hz : 60) + ' Hz'; });
    setTimeout(function () { if (!hzDone) hzEl.textContent = '60+ Hz'; }, 1600);
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then(function (est) {
        var used = (est.usage || 0) / 1048576;
        document.getElementById('dStore').textContent = used.toFixed(1) + ' MB dipakai';
      }).catch(function () {});
    } else {
      document.getElementById('dStore').textContent = 'n/a';
    }

    var mods = [
      ['m1', 'Touch Engine', 'pointerEvents' in window, 'Ready'],
      ['m2', 'Drag Calibration', !!S.dragPx, S.dragPx ? 'Calibrated' : 'Belum diukur'],
      ['m3', 'Motion Sensor', 'DeviceMotionEvent' in window, 'Ada'],
      ['m4', 'Offline Cache', 'serviceWorker' in navigator, 'Aktif'],
      ['m5', 'Profile Store', (function () { try { localStorage.setItem('t', '1'); localStorage.removeItem('t'); return true; } catch (e) { return false; } })(), S.profiles.length + ' profile']
    ];
    mods.forEach(function (m) {
      var d = document.getElementById(m[0] + 'dot'), v = document.getElementById(m[0]);
      d.className = 'dot ' + (m[2] ? 'ok' : 'no');
      v.textContent = m[3];
    });
  }

  // ── DRAG TEST ──
  var dragBox = document.getElementById('dragBox');
  var drag = { active: false, x0: 0, y0: 0, x1: 0, y1: 0, t0: 0, max: 0, trail: null };

  dragBox.addEventListener('pointerdown', function (e) {
    drag.active = true;
    drag.x0 = e.clientX; drag.y0 = e.clientY;
    drag.x1 = e.clientX; drag.y1 = e.clientY;
    drag.t0 = performance.now();
    drag.max = 0;
    if (drag.trail) drag.trail.remove();
    drag.trail = document.createElement('div');
    drag.trail.className = 'trail';
    dragBox.appendChild(drag.trail);
    dragBox.querySelector('.hint').style.opacity = '0.15';
    e.preventDefault();
  });
  dragBox.addEventListener('pointermove', function (e) {
    if (!drag.active) return;
    drag.x1 = e.clientX; drag.y1 = e.clientY;
    var r = dragBox.getBoundingClientRect();
    var x = drag.x0 - r.left, y = drag.y0 - r.top;
    var dx = drag.x1 - drag.x0, dy = drag.y1 - drag.y0;
    var len = Math.sqrt(dx * dx + dy * dy);
    drag.max = Math.max(drag.max, len);
    drag.trail.style.left = x + 'px';
    drag.trail.style.top = y + 'px';
    drag.trail.style.width = len + 'px';
    drag.trail.style.transform = 'rotate(' + Math.atan2(dy, dx) + 'rad)';
    e.preventDefault();
  });
  dragBox.addEventListener('pointerup', function (e) {
    if (!drag.active) return;
    drag.active = false;
    var ms = performance.now() - drag.t0;
    var len = drag.max;
    if (len < 30) { toast('Geserannya kelewat pendek, coba lagi'); return; }
    S.dragPx = Math.round(len);
    S.dragMs = Math.round(ms);
    save();
    document.getElementById('dtPx').textContent = Math.round(len);
    document.getElementById('dtMs').textContent = Math.round(ms);
    document.getElementById('dtSpd').textContent = (len / Math.max(ms, 1)).toFixed(1);
    document.getElementById('dtNote').textContent =
      '≈ ' + (len / 60).toFixed(1) + ' cm jangkauan, ' + (len / Math.max(ms, 1)).toFixed(2) + ' px/ms. ' +
      'Sensitivitas di bawah udah disesuaikan.';
    calcSens();
    initDevice();
    e.preventDefault();
  });

  // ── SENSITIVITY CALC ──
  function seg(id, cb) {
    var wrap = document.getElementById(id);
    wrap.querySelectorAll('button').forEach(function (b) {
      b.addEventListener('click', function () {
        wrap.querySelectorAll('button').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        cb(b.dataset.v);
      });
    });
  }
  seg('segStyle', function (v) { S.style = v; save(); calcSens(); });
  seg('segGrip', function (v) { S.grip = parseInt(v, 10); save(); calcSens(); });
  seg('segCross', function (v) { S.cross = v; save(); drawCross(); });

  function calcSens() {
    var w = Math.min(window.screen.width, 430);           // pt lebar layar
    var widthK = w / 390;                                  // 390pt = referensi
    var dragK = Math.max(0.45, Math.min(1.7, (S.dragPx || 300) / 300));
    var styleK = S.style === 'rush' ? 1.12 : S.style === 'sniper' ? 0.88 : 1.0;
    var gripK = S.grip === 2 ? 0.92 : S.grip === 4 ? 1.08 : 1.0;
    var hsK = S.hs / 100;
    var k = widthK * dragK * styleK * gripK * hsK;

    var base = [
      ['General', 88], ['Red Dot', 82], ['2x Scope', 76],
      ['4x Scope', 62], ['AWM', 45], ['Free Look', 92]
    ];
    var host = document.getElementById('sensBars');
    host.innerHTML = '';
    var out = [];
    base.forEach(function (b) {
      var v = Math.max(1, Math.min(200, Math.round(b[1] * k)));
      out.push(b[0] + ' ' + v);
      var row = document.createElement('div');
      row.className = 'bar';
      row.innerHTML = '<span class="n">' + b[0] + '</span>' +
        '<span class="track"><span class="fill" style="width:' + (v / 200 * 100) + '%"></span></span>' +
        '<span class="num">' + v + '</span>';
      host.appendChild(row);
    });
    S._last = out.join(' · ');
    return out;
  }

  document.getElementById('hs').addEventListener('input', function (e) {
    S.hs = parseInt(e.target.value, 10);
    document.getElementById('hsVal').textContent = S.hs + '%';
    save(); calcSens();
  });
  document.getElementById('sm').addEventListener('input', function (e) {
    S.sm = parseInt(e.target.value, 10);
    document.getElementById('smVal').textContent = S.sm + '%';
    save();
  });
  document.getElementById('hd').addEventListener('input', function (e) {
    S.hd = parseInt(e.target.value, 10);
    document.getElementById('hdVal').textContent = S.hd + '%';
    save();
  });
  document.getElementById('fov').addEventListener('input', function (e) {
    S.fov = parseInt(e.target.value, 10);
    document.getElementById('fovVal').textContent = S.fov + '°';
    save(); drawCross();
  });

  document.getElementById('copySens').addEventListener('click', function () {
    var txt = 'AIM PASSIVE — ' + deviceName() + '\n' +
      calcSens().join('\n') +
      '\nStyle: ' + S.style + ' · Grip: ' + S.grip + ' jari · HS: ' + S.hs + '%';
    copyText(txt);
    toast('Config disalin');
  });

  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).catch(fallback);
    } else fallback();
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      ta.remove();
    }
  }

  // ── CROSSHAIR ──
  var crossCv = document.getElementById('crossCanvas');
  function drawCross() {
    var c = crossCv, ctx = c.getContext('2d');
    var w = c.width, h = c.height;
    ctx.clearRect(0, 0, w, h);
    var size = 30 + (S.fov - 60) / 160 * 80;   // 30..110
    var cx = w / 2, cy = h / 2;
    ctx.strokeStyle = '#00E5A0';
    ctx.fillStyle = '#00E5A0';
    ctx.lineWidth = 2.5;
    ctx.shadowColor = 'rgba(0,229,160,.65)';
    ctx.shadowBlur = 10;
    if (S.cross === 'dot') {
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, 7); ctx.fill();
    } else if (S.cross === 'circle') {
      ctx.beginPath(); ctx.arc(cx, cy, size / 2, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, 3, 0, 7); ctx.fill();
    } else if (S.cross === 't') {
      ctx.beginPath();
      ctx.moveTo(cx - size / 2, cy); ctx.lineTo(cx + size / 2, cy);
      ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + size / 2);
      ctx.stroke();
    } else {
      var g = size / 3;
      ctx.beginPath();
      ctx.moveTo(cx - size / 2, cy); ctx.lineTo(cx - g, cy);
      ctx.moveTo(cx + g, cy); ctx.lineTo(cx + size / 2, cy);
      ctx.moveTo(cx, cy - size / 2); ctx.lineTo(cx, cy - g);
      ctx.moveTo(cx, cy + g); ctx.lineTo(cx, cy + size / 2);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, 2.5, 0, 7); ctx.fill();
    }
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(34,211,238,.35)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, size / 2 + 8, 0, 7); ctx.stroke();
  }

  // ── DRILLS ──
  var cv = document.getElementById('drillCanvas');
  cv.style.height = '280px';
  var ctx = cv.getContext('2d');
  var W = 300, H = 280, DPR = 1;

  function fitCanvas(c) {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = c.clientWidth || 300;
    H = c.clientHeight || 280;
    c.width = Math.round(W * DPR);
    c.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    drawIdle();
  }
  window.addEventListener('resize', function () { if (document.getElementById('page-train').classList.contains('on')) fitCanvas(cv); });

  var D = {
    mode: 'reaction', running: false, round: 0, total: 10,
    times: [], target: null, spawnAt: 0, raf: 0,
    pressed: false, px: -999, py: -999, frames: 0, hits: 0,
    start: null, phase: 'idle', endsAt: 0
  };

  var MODES = {
    reaction: { name: 'reaction', total: 10, note: 'Reaction: tap target secepat mungkin. 10 ronde.' },
    precision: { name: 'precision', total: 5, note: 'Precision: drag dari titik bawah ke target, lepas tepat di tengah.' },
    tracking: { name: 'tracking', total: 1, note: 'Tracking: tahan jari di target yang gerak selama 15 detik.' }
  };

  function drawIdle() {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#4E5B6E';
    ctx.font = '12px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Tap START buat mulai', W / 2, H / 2);
  }

  function startDrill() {
    if (D.running) { stopDrill(); return; }
    fitCanvas(cv);
    D.running = true; D.round = 0; D.times = []; D.frames = 0; D.hits = 0;
    D.pressed = false; D.px = -999; D.py = -999; D.start = performance.now();
    document.getElementById('drillStart').textContent = 'STOP';
    if (D.mode === 'reaction') { nextTarget(); }
    else if (D.mode === 'precision') { nextPrecision(); }
    else { D.target = { x: W / 2, y: H / 2, r: 26, vx: 2.4, vy: 1.9 }; D.endsAt = performance.now() + 15000; }
    loop();
  }

  function stopDrill() {
    D.running = false;
    cancelAnimationFrame(D.raf);
    document.getElementById('drillStart').textContent = 'START';
    document.getElementById('drillPhase').textContent = 'selesai';
    if (D.times.length) finishSession();
    drawIdle();
  }

  function nextTarget() {
    var pad = 40;
    D.target = {
      x: pad + Math.random() * (W - pad * 2),
      y: pad + Math.random() * (H - pad * 2),
      r: 26
    };
    D.spawnAt = performance.now();
    document.getElementById('drillPhase').textContent = 'tap target';
    document.getElementById('drRound').textContent = D.round;
    render();
  }

  function nextPrecision() {
    D.target = { x: 60 + Math.random() * (W - 120), y: 40 + Math.random() * (H - 160), r: 22 };
    D.start = { x: W / 2, y: H - 40, r: 26 };
    D.phase = 'ready';
    D.px = D.start.x; D.py = D.start.y;
    document.getElementById('drillPhase').textContent = 'drag dari titik bawah';
    document.getElementById('drRound').textContent = D.round;
    render();
  }

  cv.addEventListener('pointerdown', function (e) {
    if (!D.running) return;
    var r = cv.getBoundingClientRect();
    D.px = e.clientX - r.left; D.py = e.clientY - r.top;
    D.pressed = true;

    if (D.mode === 'reaction' && D.target) {
      var dx = D.px - D.target.x, dy = D.py - D.target.y;
      if (Math.sqrt(dx * dx + dy * dy) <= D.target.r + 12) {
        D.times.push(Math.round(performance.now() - D.spawnAt));
        D.round++;
        if (D.round >= MODES.reaction.total) { finishSession(); stopDrill(); return; }
        nextTarget();
      }
    } else if (D.mode === 'precision' && D.phase === 'ready') {
      var sx = D.px - D.start.x, sy = D.py - D.start.y;
      if (Math.sqrt(sx * sx + sy * sy) <= D.start.r + 20) D.phase = 'drag';
    }
    e.preventDefault();
  });

  cv.addEventListener('pointermove', function (e) {
    if (!D.running) return;
    var r = cv.getBoundingClientRect();
    D.px = e.clientX - r.left; D.py = e.clientY - r.top;
    e.preventDefault();
  });

  cv.addEventListener('pointerup', function (e) {
    if (!D.running) return;
    D.pressed = false;
    if (D.mode === 'precision' && D.phase === 'drag') {
      var dx = D.px - D.target.x, dy = D.py - D.target.y;
      var dist = Math.sqrt(dx * dx + dy * dy);
      var acc = Math.max(0, Math.min(100, Math.round(100 - dist * 0.45)));
      D.times.push(acc);
      D.round++;
      if (D.round >= MODES.precision.total) { finishSession(); stopDrill(); return; }
      nextPrecision();
    }
    e.preventDefault();
  });

  function loop() {
    if (!D.running) return;
    if (D.mode === 'tracking') tickTracking();
    render();
    D.raf = requestAnimationFrame(loop);
  }

  function tickTracking() {
    var t = D.target, now = performance.now();
    t.x += t.vx; t.y += t.vy;
    if (t.x < t.r) { t.x = t.r; t.vx *= -1; }
    if (t.x > W - t.r) { t.x = W - t.r; t.vx *= -1; }
    if (t.y < t.r) { t.y = t.r; t.vy *= -1; }
    if (t.y > H - t.r) { t.y = H - t.r; t.vy *= -1; }
    if (D.pressed) {
      D.frames++;
      var dx = D.px - t.x, dy = D.py - t.y;
      if (Math.sqrt(dx * dx + dy * dy) <= t.r + 14) D.hits++;
      var pct = Math.round(D.hits / Math.max(D.frames, 1) * 100);
      document.getElementById('drillScore').textContent = pct + '%';
    } else {
      document.getElementById('drillScore').textContent = '—';
    }
    var left = Math.max(0, Math.ceil((D.endsAt - now) / 1000));
    document.getElementById('drillPhase').textContent = left + 's — tahan jari di target';
    if (now >= D.endsAt) {
      var score = Math.round(D.hits / Math.max(D.frames, 1) * 100);
      D.times.push(score);
      finishSession();
      stopDrill();
    }
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    // grid
    ctx.strokeStyle = '#0F1A24'; ctx.lineWidth = 1;
    for (var x = 0; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (var y = 0; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    if (D.mode === 'precision' && D.start) {
      ctx.beginPath(); ctx.arc(D.start.x, D.start.y, D.start.r, 0, 7);
      ctx.strokeStyle = '#22D3EE'; ctx.lineWidth = 2; ctx.stroke();
      if (D.phase === 'drag') {
        ctx.beginPath(); ctx.moveTo(D.start.x, D.start.y); ctx.lineTo(D.px, D.py);
        ctx.strokeStyle = 'rgba(0,229,160,.35)'; ctx.lineWidth = 2; ctx.stroke();
      }
    }

    if (D.target) {
      var t = D.target;
      var grd = ctx.createRadialGradient(t.x, t.y, 2, t.x, t.y, t.r + 14);
      grd.addColorStop(0, 'rgba(0,229,160,.85)');
      grd.addColorStop(0.55, 'rgba(0,229,160,.25)');
      grd.addColorStop(1, 'rgba(0,229,160,0)');
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(t.x, t.y, t.r + 14, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, 7);
      ctx.fillStyle = '#00E5A0'; ctx.fill();
      ctx.beginPath(); ctx.arc(t.x, t.y, 4, 0, 7);
      ctx.fillStyle = '#04231C'; ctx.fill();
    }
  }

  function finishSession() {
    if (!D.times.length) return;
    var avg, best, label;
    if (D.mode === 'reaction') {
      avg = Math.round(D.times.reduce(function (a, b) { return a + b; }, 0) / D.times.length);
      best = Math.min.apply(null, D.times);
      label = 'Reaction';
      document.getElementById('drAvg').textContent = avg + 'ms';
      document.getElementById('drBest').textContent = best + 'ms';
      document.getElementById('drillScore').textContent = avg + 'ms';
    } else if (D.mode === 'precision') {
      avg = Math.round(D.times.reduce(function (a, b) { return a + b; }, 0) / D.times.length);
      best = Math.max.apply(null, D.times);
      label = 'Precision';
      document.getElementById('drAvg').textContent = avg + '%';
      document.getElementById('drBest').textContent = best + '%';
      document.getElementById('drillScore').textContent = avg + '%';
    } else {
      avg = D.times[D.times.length - 1];
      best = avg;
      label = 'Tracking';
      document.getElementById('drAvg').textContent = avg + '%';
      document.getElementById('drBest').textContent = avg + '%';
      document.getElementById('drillScore').textContent = avg + '%';
    }
    D.times = [];
    S.history.unshift({ mode: label, avg: avg, best: best, at: Date.now() });
    S.history = S.history.slice(0, 12);
    save();
    renderHistory();
    renderRecent();
  }

  document.getElementById('drillStart').addEventListener('click', startDrill);
  document.getElementById('drillSwitch').addEventListener('click', function () {
    if (D.running) stopDrill();
    var order = ['reaction', 'precision', 'tracking'];
    D.mode = order[(order.indexOf(D.mode) + 1) % order.length];
    document.getElementById('drillName').textContent = D.mode;
    document.getElementById('drillNote').textContent = MODES[D.mode].note;
    document.getElementById('drAvg').textContent = '-';
    document.getElementById('drBest').textContent = '-';
    document.getElementById('drRound').textContent = '0';
    document.getElementById('drillScore').textContent = '--';
    document.getElementById('drillPhase').textContent = 'tap START';
    fitCanvas(cv);
  });

  function renderHistory() {
    var host = document.getElementById('histList');
    if (!S.history.length) {
      host.innerHTML = '<div class="item" style="color:#4E5B6E">Belum ada sesi</div>';
      return;
    }
    host.innerHTML = '';
    S.history.slice(0, 8).forEach(function (h) {
      var d = new Date(h.at);
      var unit = h.mode === 'Reaction' ? 'ms' : '%';
      var el = document.createElement('div');
      el.className = 'item';
      el.innerHTML = '<div><div>' + h.mode + ' · ' + h.avg + unit + '</div>' +
        '<div class="meta">' + d.toLocaleDateString() + ' ' +
        d.toLocaleTimeString().slice(0, 5) + ' · best ' + h.best + unit + '</div></div>';
      host.appendChild(el);
    });
  }

  function renderRecent() {
    var host = document.getElementById('recentList');
    if (!S.history.length) {
      host.innerHTML = '<div class="item" style="color:#4E5B6E">Belum ada latihan</div>';
      return;
    }
    host.innerHTML = '';
    S.history.slice(0, 3).forEach(function (h) {
      var unit = h.mode === 'Reaction' ? 'ms' : '%';
      var el = document.createElement('div');
      el.className = 'item';
      el.innerHTML = '<span class="dot ok"></span><div>' + h.mode +
        '<div class="meta">avg ' + h.avg + unit + ' · best ' + h.best + unit + '</div></div>' +
        '<span class="go">' + new Date(h.at).toLocaleTimeString().slice(0, 5) + '</span>';
      host.appendChild(el);
    });
  }

  // ── PROFILES ──
  function renderProfiles() {
    var host = document.getElementById('profList');
    document.getElementById('profCount').textContent = S.profiles.length + ' tersimpan';
    if (!S.profiles.length) {
      host.innerHTML = '<div class="item" style="color:#4E5B6E">Belum ada profile</div>';
      return;
    }
    host.innerHTML = '';
    S.profiles.forEach(function (p, i) {
      var el = document.createElement('div');
      el.className = 'item';
      el.innerHTML = '<div>' + p.name + '<div class="meta">HS ' + p.hs + '% · ' + p.style +
        ' · ' + p.grip + ' jari</div></div>';
      var apply = document.createElement('span');
      apply.className = 'go'; apply.textContent = 'PAKAI';
      apply.onclick = function () {
        S.hs = p.hs; S.sm = p.sm; S.hd = p.hd; S.fov = p.fov;
        S.style = p.style; S.grip = p.grip; S.cross = p.cross;
        S.dragPx = p.dragPx || S.dragPx;
        save(); syncUI(); toast('Profile dipakai');
      };
      var del = document.createElement('span');
      del.className = 'go'; del.style.color = '#FF4D6D';
      del.style.background = '#2A1620'; del.style.borderColor = '#4A2432';
      del.textContent = '×';
      del.onclick = function () { S.profiles.splice(i, 1); save(); renderProfiles(); };
      el.appendChild(apply); el.appendChild(del);
      host.appendChild(el);
    });
  }

  document.getElementById('profSave').addEventListener('click', function () {
    var name = 'Profile ' + (S.profiles.length + 1);
    S.profiles.unshift({
      name: name, hs: S.hs, sm: S.sm, hd: S.hd, fov: S.fov,
      style: S.style, grip: S.grip, cross: S.cross, dragPx: S.dragPx
    });
    S.profiles = S.profiles.slice(0, 10);
    save(); renderProfiles(); initDevice(); toast('Tersimpan: ' + name);
  });

  document.getElementById('profShare').addEventListener('click', function () {
    var pack = {
      h: S.hs, s: S.sm, d: S.hd, f: S.fov, y: S.style, g: S.grip,
      c: S.cross, p: S.dragPx
    };
    var code = 'ZYNX3.' + btoa(JSON.stringify(pack)).replace(/=+$/, '');
    copyText(code);
    toast('Share code disalin');
  });

  document.getElementById('impBtn').addEventListener('click', function () {
    var v = document.getElementById('impCode').value.trim();
    if (v.indexOf('ZYNX3.') !== 0) { toast('Kode gak valid'); return; }
    try {
      var j = JSON.parse(atob(v.slice(6)));
      S.hs = j.h; S.sm = j.s; S.hd = j.d; S.fov = j.f;
      S.style = j.y; S.grip = j.g; S.cross = j.c;
      if (j.p) S.dragPx = j.p;
      save(); syncUI(); toast('Config diimport');
    } catch (e) { toast('Kode gak kebaca'); }
  });

  document.getElementById('resetAll').addEventListener('click', function () {
    localStorage.removeItem(KEY);
    S = JSON.parse(JSON.stringify(DEF));
    save(); syncUI(); renderProfiles(); renderHistory(); renderRecent(); initDevice();
    toast('Data dihapus');
  });

  function syncUI() {
    document.getElementById('hs').value = S.hs;
    document.getElementById('hsVal').textContent = S.hs + '%';
    document.getElementById('sm').value = S.sm;
    document.getElementById('smVal').textContent = S.sm + '%';
    document.getElementById('hd').value = S.hd;
    document.getElementById('hdVal').textContent = S.hd + '%';
    document.getElementById('fov').value = S.fov;
    document.getElementById('fovVal').textContent = S.fov + '°';
    ['segStyle', 'segGrip', 'segCross'].forEach(function (id) {
      var val = id === 'segStyle' ? S.style : id === 'segGrip' ? String(S.grip) : S.cross;
      document.getElementById(id).querySelectorAll('button').forEach(function (b) {
        b.classList.toggle('on', b.dataset.v === val);
      });
    });
    calcSens(); drawCross();
  }

  // ── boot ──
  initDevice();
  syncUI();
  renderProfiles();
  renderHistory();
  renderRecent();
  fitCanvas(cv);

  // offline cache
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }

  // install hint
  window.addEventListener('beforeinstallprompt', function () {});
})();

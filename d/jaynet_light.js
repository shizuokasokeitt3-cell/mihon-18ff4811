/* 明るい色の比較版（jaynet_light.js）：jaynet.js と同じ処理。違いは、最初の画面の線路の映像（canvas）の色だけ。
   夜の線路（前照灯のあかり）を、明け方の線路（淡い灰青の空・明るい砕石と枕木）に描き替えてある。動き・構図・寸法は同じ */
/* ==========================================================================
   株式会社ジェイネット　案D 映像演出型
   素のJavaScriptのみ。html.fx のときだけ動きを付ける
   （動きを減らす設定・?still=1 のときは fx が付かず、全内容を最初から表示する）
   ========================================================================== */
(function () {
  'use strict';

  var win = window, doc = document, root = doc.documentElement;

  /* 読み込みが遅れて head の救済処理が先に走っていたときは、js を付け直す（動きは付けない） */
  root.classList.add('js');
  var FX = root.classList.contains('fx');

  function $(s, c) { return (c || doc).querySelector(s); }
  function $$(s, c) { return Array.prototype.slice.call((c || doc).querySelectorAll(s)); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function smooth(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function easeIO(t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function easeOut(t) { return 1 - Math.pow(1 - t, 4); }

  /* ------------------------------------------------------------------------
     1. 全画面メニュー（開いている間は、背後の本文・フッター・固定操作を操作の対象から外す）
     ------------------------------------------------------------------------ */
  var hd = $('#hd'), mbtn = $('#mbtn'), menu = $('#menu');
  var behind = [$('main'), $('footer'), $('#tab')];
  var menuOpen = false;

  function setMenu(open) {
    menuOpen = open;
    root.classList.toggle('menu-open', open);
    mbtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    menu.setAttribute('aria-hidden', open ? 'false' : 'true');
    behind.forEach(function (el) {
      if (!el) return;
      el.inert = open;
      if (open) el.setAttribute('aria-hidden', 'true'); else el.removeAttribute('aria-hidden');
    });
    var t = $('.mbtn__t', mbtn);
    t.textContent = open ? t.getAttribute('data-close') : t.getAttribute('data-open');
    if (open) {
      hd.classList.remove('is-hide');
      win.setTimeout(function () { var a = $('a', menu); if (a && menuOpen) a.focus({ preventScroll: true }); }, 380);
    }
  }
  if (mbtn && menu) {
    mbtn.addEventListener('click', function () { setMenu(!menuOpen); });
    /* メニューを開いたままヘッダーのロゴ・電話・お問い合わせを押したときも、メニューを閉じる */
    Array.prototype.forEach.call(document.querySelectorAll('.hd .logo, .hd .hd__tel, .hd .hd__cta'), function (el) {
      el.addEventListener('click', function () { if (menuOpen) setMenu(false); });
    });
    menu.addEventListener('click', function (e) {
      var a = e.target.closest ? e.target.closest('a') : null;
      if (a) setMenu(false);
    });
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && menuOpen) { setMenu(false); mbtn.focus(); }
    });
  }

  /* ------------------------------------------------------------------------
     2. 見本のお問い合わせ欄（送信しない）
     ------------------------------------------------------------------------ */
  var form = $('#form'), formMsg = $('#formMsg');
  if (form) {
    /* 送信ボタンは type="button"。フォームとしての送信は起こさない */
    var showSample = function (e) {
      if (e) e.preventDefault();
      formMsg.textContent = 'これは見本です。送信はされません。';
      if (formMsg.scrollIntoView) { try { formMsg.scrollIntoView({ block: 'center' }); } catch (err) {} }
    };
    form.addEventListener('submit', showSample);
    var send = $('#send');
    if (send) send.addEventListener('click', showSample);
  }

  /* ------------------------------------------------------------------------
     3. 出現の演出の下ごしらえ（どれも画面に入ったときに1回だけ。動きそのものは CSS に書いてある）
     ------------------------------------------------------------------------ */
  var hero = $('.hero'), heroH = $('.hero__h');

  if (FX) {
    /* 数字：桁ごとに回る列を作る（数字の出し方はこの1種類にそろえる） */
    $$('.num__v[data-count]').forEach(function (el) {
      var s = String(el.getAttribute('data-count'));
      var html = '<span class="vh">' + s + '</span>';
      for (var i = 0; i < s.length; i++) {
        var d = parseInt(s.charAt(i), 10), n = Math.min(i, 1) * 10 + d, cells = '';
        for (var j = 0; j <= n; j++) cells += '<span>' + (j % 10) + '</span>';
        html += '<span class="dg" aria-hidden="true"><span class="dg__c" style="--to:calc(' + (-n) + ' * 1em);--t:' + (.9 + Math.min(i, 3) * .12).toFixed(2) + 's;--dl:' + (i * .06).toFixed(2) + 's">' + cells + '</span></span>';
      }
      el.innerHTML = html;
    });

    /* 線画：1本ずつ描くための長さの正規化と順番 */
    $$('.art').forEach(function (art) {
      var ds = $$('.d', art);
      ds.forEach(function (el, i) { el.setAttribute('pathLength', '1'); el.style.setProperty('--i', i); });
    });

    /* 画面に入ったら is-in を付ける。自分自身を切り抜いて隠す要素は、親を見張って付ける */
    var watch = [];
    function add(el, to) { if (el) watch.push({ el: el, to: to || [el] }); }
    $$('.recruit .h2, .ch__h, .rise, .rv, .site__fig, .stop, .ql__list, .co__tbl').forEach(function (el) { add(el); });
    $$('.num').forEach(function (el) { add(el, $$('.num__v[data-count]', el)); });
    $$('.loc__row').forEach(function (el) { add(el); });

    if ('IntersectionObserver' in win) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          for (var i = 0; i < watch.length; i++) {
            if (watch[i].el === en.target) watch[i].to.forEach(function (t) { t.classList.add('is-in'); });
          }
          io.unobserve(en.target);
        });
      }, { rootMargin: '0px 0px -14% 0px', threshold: 0 });
      watch.forEach(function (w) { io.observe(w.el); });

      var ioArt = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) { en.target.classList.add('is-in'); ioArt.unobserve(en.target); }
        });
      }, { threshold: .4 });
      $$('.art').forEach(function (el) { ioArt.observe(el); });
    } else {
      watch.forEach(function (w) { w.to.forEach(function (t) { t.classList.add('is-in'); }); });
      $$('.art').forEach(function (el) { el.classList.add('is-in'); });
    }

    /* くり返し続ける動き（粒子・SCROLL の線・流れる帯）は、その場所が画面内にあるときだけ動かす */
    var loops = [hero, $('.mq')];
    if ('IntersectionObserver' in win) {
      var ioPlay = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { en.target.classList.toggle('is-play', en.isIntersecting); });
      }, { rootMargin: '-1px 0px', threshold: 0 });   /* 画面の端に接しているだけのときは動かさない */
      loops.forEach(function (el) { if (el) ioPlay.observe(el); });
    } else {
      loops.forEach(function (el) { if (el) el.classList.add('is-play'); });
    }
  }

  /* ------------------------------------------------------------------------
     4. スクロールに合わせた表示の更新（1つの requestAnimationFrame で処理する）
        1コマの中で「読む段」をすべて済ませてから「書く段」に入る（読み書きを交互にしない）
        ・ページの進み具合（ヘッダーの進行線）
        ・ページを貫く線と、現在地の駅
        ・最初の画面の退場（--hp）
        ・ヘッダーの出し入れ
        節の中身をスクロール量で動かすことはしない
     ------------------------------------------------------------------------ */
  var rail = $('#rail'), railFill = $('.rail__fill'), railTip = $('.rail__tip'), bar = $('.hd__bar i');
  var stations = $$('[data-st]'), stTop = [];
  var lastY = win.pageYOffset, curSt = -2, queued = false, docH = 0;

  function readDocH() { docH = root.scrollHeight; }

  function tick() {
    queued = false;
    var i;

    /* ---- 読む段 ---- */
    var y = win.pageYOffset, vh = win.innerHeight;
    if (!docH) readDocH();
    var rr = rail ? rail.getBoundingClientRect() : null;
    for (i = 0; i < stations.length; i++) stTop[i] = stations[i].getBoundingClientRect().top;

    /* ---- 書く段 ---- */
    var dh = docH - vh;
    if (bar) bar.style.transform = 'scaleX(' + (dh > 0 ? clamp(y / dh, 0, 1) : 0).toFixed(4) + ')';
    if (FX && hero && y < vh * 1.2) hero.style.setProperty('--hp', clamp(y / vh, 0, 1).toFixed(4));

    hd.classList.toggle('is-scrolled', y > 24);
    if (!menuOpen) {
      if (y > lastY + 3 && y > 260) hd.classList.add('is-hide');
      else if (y < lastY - 3 || y <= 260) hd.classList.remove('is-hide');
    }
    lastY = y;

    if (rr && railFill) {
      var v = rr.height > 0 ? clamp((vh * .5 - rr.top) / rr.height, 0, 1) : 0;
      railFill.style.transform = 'scaleY(' + v.toFixed(5) + ')';
      /* 線の先端に、先へ向かって薄れる短い線を重ねる */
      if (railTip) railTip.style.transform = 'translate3d(0,' + (v * rr.height - .5).toFixed(1) + 'px,0)';
    }

    var cur = -1;
    for (i = 0; i < stations.length; i++) if (stTop[i] < vh * .56) cur = i;
    if (cur !== curSt) {
      curSt = cur;
      for (i = 0; i < stations.length; i++) {
        stations[i].classList.toggle('is-cur', i === cur);
        stations[i].classList.toggle('is-past', i < cur);
      }
    }
  }
  function request() { if (!queued) { queued = true; win.requestAnimationFrame(tick); } }
  function relayout() { docH = 0; request(); }

  win.addEventListener('scroll', request, { passive: true });
  win.addEventListener('resize', relayout);
  win.addEventListener('load', relayout);
  /* 読み込んだ書体が使えるときだけ wf を付ける（約物の詰めは、この書体の字幅を前提にしているため） */
  function fontCheck() {
    try {
      doc.fonts.forEach(function (f) {
        if (f.status === 'loaded' && /Zen Kaku/.test(f.family) && String(f.weight) === '900') root.classList.add('wf');
      });
    } catch (e) {}
  }
  if (doc.fonts && doc.fonts.ready && doc.fonts.ready.then) {
    doc.fonts.ready.then(function () { fontCheck(); relayout(); });
    if (doc.fonts.addEventListener) doc.fonts.addEventListener('loadingdone', function () { fontCheck(); relayout(); });
  }
  request();

  /* ------------------------------------------------------------------------
     5. 最初の画面：canvas で描く「線路を前へ進む映像」
        透視投影。砕石は作っておいた模様を1行ずつ遠近に合わせて貼り、
        枕木・レール・締結具を重ね、前照灯のあかり（距離と左右で落ちる）を掛け、
        地平線は霧でつなぐ。その上に架線柱・信号の灯り・光の中の塵を描く。
     ------------------------------------------------------------------------ */
  function Scene(cv) {
    var ctx = cv.getContext && cv.getContext('2d', { alpha: false });
    if (!ctx) return null;

    /* 軌道の寸法（m） */
    var HALF = .5335, RW = .07, RH = .17, SLH = 1.0, SLW = .24, SLT = .05, SP = .62;
    var FAR = 240, GS = 42, SS = 230, SPEED = 3.0, ZT = 64, TP = 8;   /* TP：砕石の模様が繰り返す長さ（m） */

    var W = 0, H = 0, dpr = 1, cssW = 0, cssH = 0, portrait = false, small = false;
    var vx0 = 0, hy0 = 0, vx = 0, hy = 0, f = 1, camH = 1.2, zN = 3, want = 100, kc = 0;
    var TX = 4.6, xL = -2.75, xR = 6.65, sigX = -2.2;
    var zs = [], lights = [], motes = [], zFine = 20;
    var pat = null, PX = [], PY = [], spat = null, SPW = 256, SPH = 32, SPN = 8;

    var t = 14, dist = 31, since = 99, intro = 1, withIntro = false, INTRO = 1.5;
    var running = false, visible = true, raf = 0, last = 0, t0 = 0;
    var qual = 1, gstep = 1, fN = 0, fSum = 0;

    function rnd(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var r = Math.imul(seed ^ seed >>> 15, 1 | seed); r = r + Math.imul(r ^ r >>> 7, 61 | r) ^ r; return ((r ^ r >>> 14) >>> 0) / 4294967296; }; }
    function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

    /* 砕石の模様を作る（1回だけ）。4m 四方が繰り返す。遠く用に、縦を強く縮めた版を3段用意する */
    function buildTex() {
      var T = 512, c = doc.createElement('canvas'), x, R = rnd(4022), i, k;
      TP = T / 128;
      c.width = c.height = T;
      x = c.getContext('2d');
      x.fillStyle = '#7b7871'; x.fillRect(0, 0, T, T);
      function stone(pts, cx, cy, sc, col) {
        x.beginPath();
        x.moveTo(cx + pts[0] * sc, cy + pts[1] * sc);
        for (var q = 2; q < pts.length; q += 2) x.lineTo(cx + pts[q] * sc, cy + pts[q + 1] * sc);
        x.closePath(); x.fillStyle = col; x.fill();
      }
      for (i = 5200; i > 0; i--) {
        var cx = R() * T, cy = R() * T, r = 1.7 + R() * R() * 4.2, tone = 132 + R() * 92, warm = 3 + R() * 9;
        var m = 5 + (R() * 3 | 0), a0 = R() * 6.283, pts = [];
        for (k = 0; k < m; k++) { var a = a0 + k / m * 6.283, q = r * (.68 + R() * .5); pts.push(Math.cos(a) * q, Math.sin(a) * q * .8); }
        var dark = 'rgb(' + (tone * .76 | 0) + ',' + (tone * .76 | 0) + ',' + (tone * .74 | 0) + ')';
        var lit = 'rgb(' + (tone | 0) + ',' + (tone - 2 | 0) + ',' + (tone - warm | 0) + ')';
        for (var ox = -T; ox <= T; ox += T) {
          if (cx + ox < -14 || cx + ox > T + 14) continue;
          for (var oy = -T; oy <= T; oy += T) {
            if (cy + oy < -14 || cy + oy > T + 14) continue;
            stone(pts, cx + ox, cy + oy + r * .5, 1.06, 'rgba(0,0,0,.32)');   /* 奥へ落ちる影 */
            stone(pts, cx + ox, cy + oy, 1, dark);                           /* 上を向いた面 */
            stone(pts, cx + ox, cy + oy - r * .2, .76, lit);                 /* 手前を向いた面（前照灯が当たる） */
          }
        }
      }
      function shrink(src, w, h) {
        var cw = src.width, ch = src.height, cur = src;
        while (cw > w || ch > h) {
          cw = Math.max(w, cw >> 1); ch = Math.max(h, ch >> 1);
          var n = doc.createElement('canvas'); n.width = cw; n.height = ch;
          var nx = n.getContext('2d'); nx.imageSmoothingQuality = 'high';
          nx.drawImage(cur, 0, 0, cw, ch); cur = n;
        }
        return cur;
      }
      var lv = [c], cur = c;
      [[T / 2, T / 4], [T / 4, T / 16], [T / 8, T / 64]].forEach(function (d) { cur = shrink(cur, d[0], d[1]); lv.push(cur); });
      pat = []; PX = []; PY = [];
      lv.forEach(function (cnv) { pat.push(ctx.createPattern(cnv, 'repeat')); PX.push(cnv.width / TP); PY.push(cnv.height / TP); });
      buildSleeperTex();
    }

    /* 枕木（コンクリート）の上面の模様。横 2m・縦 0.24m を1枚として、表情の違う8枚を縦に並べる。
       ざらつき、長手方向の筋、レールの下の錆の染み、欠け、端の暗がり */
    function buildSleeperTex() {
      var c = doc.createElement('canvas'), x, R = rnd(7741), v, i, k, g;
      c.width = SPW; c.height = SPH * SPN;
      x = c.getContext('2d');
      for (v = 0; v < SPN; v++) {
        var y0 = v * SPH, tone = 176 + R() * 18;
        x.save(); x.beginPath(); x.rect(0, y0, SPW, SPH); x.clip();
        x.fillStyle = 'rgb(' + (tone | 0) + ',' + (tone - 2 | 0) + ',' + (tone - 8 | 0) + ')'; x.fillRect(0, y0, SPW, SPH);
        /* 奥の縁は暗く、手前の縁（前照灯が当たる角）は明るく */
        g = x.createLinearGradient(0, y0, 0, y0 + SPH);
        g.addColorStop(0, 'rgba(0,0,0,.16)'); g.addColorStop(.3, 'rgba(0,0,0,0)'); g.addColorStop(.8, 'rgba(255,250,236,0)'); g.addColorStop(1, 'rgba(255,250,236,.2)');
        x.fillStyle = g; x.fillRect(0, y0, SPW, SPH);
        /* ざらつき */
        for (i = 0; i < 520; i++) {
          var s = R() < .5 ? 1 : 2, a = .05 + R() * .16;
          x.fillStyle = R() < .58 ? 'rgba(0,0,0,' + a.toFixed(3) + ')' : 'rgba(255,248,232,' + (a * .7).toFixed(3) + ')';
          x.fillRect(R() * SPW, y0 + R() * SPH, s, s);
        }
        /* 長手方向の筋（型枠のあと・雨だれ） */
        for (i = 0; i < 7; i++) {
          x.fillStyle = 'rgba(0,0,0,' + (.05 + R() * .1).toFixed(3) + ')';
          x.fillRect(R() * SPW * .8, y0 + R() * SPH, 30 + R() * 110, 1);
        }
        /* レールの下の錆の染み（左右2か所） */
        for (k = -1; k <= 1; k += 2) {
          var cx = SPW / 2 + k * (.5335 + .035) / 2 * SPW + (R() - .5) * 4, rw = 16 + R() * 12;
          g = x.createRadialGradient(cx, y0 + SPH / 2, 2, cx, y0 + SPH / 2, rw);
          g.addColorStop(0, 'rgba(122,72,38,.5)'); g.addColorStop(.5, 'rgba(122,76,42,.24)'); g.addColorStop(1, 'rgba(122,76,42,0)');
          x.fillStyle = g; x.fillRect(cx - rw, y0, rw * 2, SPH);
        }
        /* 両端の暗がりと欠け */
        g = x.createLinearGradient(0, 0, SPW, 0);
        g.addColorStop(0, 'rgba(0,0,0,.2)'); g.addColorStop(.07, 'rgba(0,0,0,0)'); g.addColorStop(.93, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.2)');
        x.fillStyle = g; x.fillRect(0, y0, SPW, SPH);
        for (i = 0; i < 3; i++) {
          x.fillStyle = 'rgba(0,0,0,' + (.2 + R() * .2).toFixed(3) + ')';
          var ex = R() * SPW, ew = 3 + R() * 7;
          x.fillRect(ex, y0 + (R() < .5 ? 0 : SPH - 2), ew, 2);
        }
        x.restore();
      }
      spat = ctx.createPattern(c, 'repeat');
    }

    function resize() {
      var r = cv.getBoundingClientRect();
      cssW = r.width; cssH = r.height;
      if (!cssW || !cssH) return;
      small = cssW < 768;
      /* 解像度倍率は最大2。画素の総数にも上限を置き、重い端末ではさらに下げる（qual） */
      /* 等倍の画面では1を割らない（ぼやけさせない）。下げるのは高精細の画面だけ */
      dpr = Math.max(Math.min(1, win.devicePixelRatio || 1), Math.min(win.devicePixelRatio || 1, small ? 1.5 : 2, Math.sqrt(2.4e6 / (cssW * cssH))) * qual);
      W = Math.round(cssW * dpr); H = Math.round(cssH * dpr);
      cv.width = W; cv.height = H;
      portrait = H > W * 1.05;
      if (!pat) buildTex();

      vx0 = W * (portrait ? .6 : .66);
      hy0 = H * (portrait ? .27 : .44);
      want = portrait ? W * .27 : W * .15;          /* 画面下端でのレールの開き（片側） */
      camH = HALF * (H - hy0) / want;                /* そこから視点の高さを決める */
      zN = 3;
      f = zN * (H - hy0) / camH;
      xR = portrait ? 2.75 : 6.65;
      sigX = portrait ? -2.0 : -2.2;
      zFine = Math.sqrt(camH * f * SLW / 1.4);

      zs = [];
      var a = zN * .42, n = 30, i;
      for (i = 0; i <= n; i++) zs.push(a * Math.pow(FAR / a, i / n));

      var R = rnd(20120401);
      lights = [];
      var ln = small ? 4 : 8;
      for (i = 0; i < ln; i++) lights.push({ dx: (R() - .56) * .8, dy: 1.5 + R() * 9, a: .16 + R() * .36, w: .6 + R() * 1.4, ph: R() * 6.28 });
      motes = [];
      var mn = small ? 12 : 30;
      for (i = 0; i < mn; i++) motes.push({ x: (R() * 2 - 1) * 2.6, y: .25 + R() * 2.3, z: R() * 26, sp: .15 + R() * .5, a: .25 + R() * .55, ph: R() * 6.28 });
    }

    function px(x, z) { return vx + (x + kc * z * z) * f / z; }
    function py(y, z) { return hy + (camH - y) * f / z; }

    function strip(xa, ya, xb, yb, z0, z1) {
      var i, z, started = false;
      ctx.beginPath();
      for (i = 0; i < zs.length; i++) {
        z = zs[i]; if (z < z0 || z > z1) continue;
        if (!started) { ctx.moveTo(px(xa, z), py(ya, z)); started = true; } else ctx.lineTo(px(xa, z), py(ya, z));
      }
      for (i = zs.length - 1; i >= 0; i--) {
        z = zs[i]; if (z < z0 || z > z1) continue;
        ctx.lineTo(px(xb, z), py(yb, z));
      }
      ctx.closePath();
    }
    function poly(x, y, z0, z1) {
      var started = false;
      ctx.beginPath();
      for (var i = 0; i < zs.length; i++) {
        var z = zs[i]; if (z < z0 || z > z1) continue;
        if (!started) { ctx.moveTo(px(x, z), py(y, z)); started = true; } else ctx.lineTo(px(x, z), py(y, z));
      }
    }
    function seg(x1, y1, x2, y2, z) { ctx.beginPath(); ctx.moveTo(px(x1, z), py(y1, z)); ctx.lineTo(px(x2, z), py(y2, z)); ctx.stroke(); }
    /* 地面に平行な四角（高さ y、奥行き za〜zb） */
    function quad(xa, xb, za, zb, y) {
      ctx.beginPath();
      ctx.moveTo(px(xa, za), py(y, za)); ctx.lineTo(px(xb, za), py(y, za));
      ctx.lineTo(px(xb, zb), py(y, zb)); ctx.lineTo(px(xa, zb), py(y, zb));
      ctx.closePath(); ctx.fill();
    }

    /* 砕石の地面：画面の1行ごとに、その距離に合う縮尺で模様を貼る */
    function row(l, yc, s, z, cf, al) {
      var a = f / (z * PX[l]), d = -cf / (z * z * PY[l]), e = vx + kc * z * f;
      var ty = ((dist + z) % TP) * PY[l];
      ctx.setTransform(a, 0, 0, d, e, yc - ty * d);
      ctx.globalAlpha = al; ctx.fillStyle = pat[l];
      var hh = (s * .5 + .6) / -d;
      ctx.fillRect(-e / a, ty - hh, W / a, hh * 2);
    }
    function ground() {
      var cf = camH * f, s = Math.max(2, Math.round(1.5 * dpr * gstep)), y, yc, z, m, l, o;
      for (y = Math.ceil(hy + cf / ZT); y < H; y += s) {
        yc = y + s * .5; z = cf / (yc - hy); m = z * z / cf;
        l = 0; while (l < 3 && m * PY[l] > 2.4) l++;
        row(l, yc, s, z, cf, 1);
        if (l > 0) { o = m * PY[l - 1] / 2.4; if (o < 1.5) row(l - 1, yc, s, z, cf, 1 - (o - 1) / .5); }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
    }

    /* 1本の軌道（枕木・締結具・レール）。色は「素の色」で描き、あかりは後からまとめて掛ける */
    function track(x0, main) {
      var g, i, z, sgn;

      /* 遠くの枕木は1本ずつ描かず、明るさの帯にまとめる（ちらつき防止） */
      var zA = zFine * .7, zB = zFine * 1.25;
      strip(x0 - SLH, 0, x0 + SLH, 0, zA * .9, FAR);
      g = ctx.createLinearGradient(0, py(0, FAR), 0, py(0, zA));
      var span = py(0, zA) - py(0, FAR);
      [FAR, 120, 70, 44, 30, zB, (zA + zB) / 2, zA].forEach(function (zz) {
        if (zz > FAR || zz < zA) return;
        g.addColorStop(clamp((py(0, zz) - py(0, FAR)) / span, 0, 1), 'rgba(198,195,186,' + (.62 * smooth(zA, zB, zz)).toFixed(3) + ')');
      });
      ctx.fillStyle = g; ctx.fill();

      /* 枕木（奥から手前へ）。前から照らされるので、手前の面が明るく、奥の地面に影が落ちる */
      var off = dist % SP, base = Math.floor(dist / SP);
      var nMax = Math.ceil((zB * 1.05) / SP) + 2;
      for (i = nMax; i >= 0; i--) {
        z = i * SP - off + zN * .36;
        if (z < zN * .36) continue;
        var al = 1 - smooth(zA, zB, z);
        if (al <= 0) continue;
        /* 手前ほど彩度と明るさを落とす（画面右下の板が主役にならないように） */
        var z2 = z + SLW, hs = hash(base + i), near = 1 - smooth(2, 12, z);
        var c = (184 - 14 * near) + (hs - .5) * 20, c2 = Math.min(230, c * (1.14 - .06 * near));
        /* 1本ごとのばらつき：長さ±2%、左右のずれ±2cm、傾き（左右の端で奥行きが±1.2cmずれる） */
        var h2 = hash(base + i + 71.3), h3 = hash(base + i + 133.7);
        var sl = SLH * (1 + (h2 - .5) * .04), sx0 = x0 + (h3 - .5) * .04, sk = (h2 + h3 - 1) * .012;
        ctx.globalAlpha = al * .3; ctx.fillStyle = '#000';
        quad(sx0 - sl, sx0 + sl, z2, z2 + Math.min(SP - SLW - .03, SLT * z2 / (camH - SLT) * 1.6), 0);
        ctx.globalAlpha = al * .92;   /* 砕石をわずかに透かして、面の平たさを消す */
        ctx.fillStyle = 'rgb(' + (c | 0) + ',' + (c - 2 | 0) + ',' + (c - 8 | 0) + ')';
        ctx.beginPath();
        ctx.moveTo(px(sx0 - sl, z - sk), py(SLT, z - sk)); ctx.lineTo(px(sx0 + sl, z + sk), py(SLT, z + sk));
        ctx.lineTo(px(sx0 + sl, z2 + sk), py(SLT, z2 + sk)); ctx.lineTo(px(sx0 - sl, z2 - sk), py(SLT, z2 - sk));
        ctx.closePath(); ctx.fill();
        /* 近い枕木には、作っておいた上面の模様を遠近に合わせて貼る（直前の四角の形のまま、模様だけ変形して塗る） */
        var ta = al * smooth(26, 9, z);
        if (spat && ta > .02) {
          var zm = z + SLW * .5, yN = py(SLT, z), yF = py(SLT, z2), sx = 2 * SLH * f / zm / SPW, sy = (yN - yF) / SPH;
          if (sy > .02) {
            var vi = (hs * 977 | 0) % SPN;
            ctx.setTransform(sx, 0, 0, sy, px(sx0 - sl, zm), yF - vi * SPH * sy);
            ctx.globalAlpha = ta * (.9 - .12 * near); ctx.fillStyle = spat; ctx.fill();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
          }
        }
        ctx.globalAlpha = al;
        if (z < 30) {
          ctx.fillStyle = 'rgb(' + (c2 | 0) + ',' + (c2 - 3 | 0) + ',' + (c2 - 12 | 0) + ')';
          ctx.beginPath();
          ctx.moveTo(px(sx0 - sl, z - sk), py(SLT, z - sk)); ctx.lineTo(px(sx0 + sl, z + sk), py(SLT, z + sk));
          ctx.lineTo(px(sx0 + sl, z + sk), py(-.03, z + sk)); ctx.lineTo(px(sx0 - sl, z - sk), py(-.03, z - sk));
          ctx.closePath(); ctx.fill();
        }
        /* 締結具（レールの内と外に1つずつ） */
        if (main && z < 22) {
          for (sgn = -1; sgn <= 1; sgn += 2) {
            var xi0 = x0 + sgn * (HALF - .04), xo0 = x0 + sgn * (HALF + RW + .04);
            ctx.fillStyle = '#4b4844';
            quad(xi0 - sgn * .1, xi0, z + .05, z2 - .05, SLT + .02);
            quad(xo0, xo0 + sgn * .1, z + .05, z2 - .05, SLT + .02);
            ctx.fillStyle = '#b9b5aa';
            quad(xi0 - sgn * .1, xi0 - sgn * .02, z + .05, z + .085, SLT + .04);
            quad(xo0 + sgn * .02, xo0 + sgn * .1, z + .05, z + .085, SLT + .04);
          }
        }
      }
      ctx.globalAlpha = 1;

      /* レール */
      for (sgn = -1; sgn <= 1; sgn += 2) {
        var xi = x0 + sgn * HALF, xo = x0 + sgn * (HALF + RW);
        /* 外へ落ちる細い影 */
        strip(xo, 0, xo + sgn * .09, 0, 0, 40);
        ctx.fillStyle = 'rgba(0,0,0,.26)'; ctx.fill();
        /* 内側の側面（腹） */
        strip(xi, RH, xi, 0, 0, 70);
        g = ctx.createLinearGradient(0, hy, 0, H);
        g.addColorStop(0, 'rgba(74,62,54,.92)'); g.addColorStop(1, 'rgba(100,82,68,.96)');
        ctx.fillStyle = g; ctx.fill();
        /* 頭頂面（磨かれた鉄） */
        strip(xi, RH, xo, RH, 0, FAR);
        g = ctx.createLinearGradient(0, hy, 0, H);
        g.addColorStop(0, 'rgb(240,243,246)');
        g.addColorStop(.3, 'rgb(208,214,220)');
        g.addColorStop(1, 'rgb(228,233,238)');
        ctx.fillStyle = g; ctx.fill();
      }
    }

    /* レールの上を走る光（あかりを掛けたあとに重ねる） */
    function glint(x0, k, main) {
      var g, sgn;
      ctx.globalCompositeOperation = 'lighter';
      for (sgn = -1; sgn <= 1; sgn += 2) {
        poly(x0 + sgn * (HALF + RW * .5), RH, zN * .9, FAR);
        g = ctx.createLinearGradient(0, hy, 0, H);
        g.addColorStop(0, 'rgba(246,206,112,' + (.95 * k) + ')');
        g.addColorStop(.09, 'rgba(232,226,208,' + (.6 * k) + ')');
        g.addColorStop(.36, 'rgba(206,211,216,' + (.16 * k) + ')');
        g.addColorStop(1, 'rgba(206,211,216,0)');
        ctx.strokeStyle = g; ctx.lineWidth = 1.15 * dpr; ctx.stroke();
        if (main) {
          poly(x0 + sgn * (HALF + .014), RH, 0, 26);
          g = ctx.createLinearGradient(0, py(RH, 26), 0, H);
          g.addColorStop(0, 'rgba(236,240,244,0)');
          g.addColorStop(1, 'rgba(236,240,244,.5)');
          ctx.strokeStyle = g; ctx.lineWidth = 1 * dpr; ctx.stroke();
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    /* 前照灯のあかり：距離で落ち、左右でも落ちる。地面より上には掛けない */
    function lighting() {
      var g, cf = camH * f, spanY = H - hy, gain = portrait ? .96 : 1;   /* 縦長の画面では文字が線路の真上に乗るので、わずかに抑える */
      ctx.globalCompositeOperation = 'multiply';
      g = ctx.createLinearGradient(0, hy, 0, H);
      [400, 120, 70, 44, 30, 20, 13, 9, 6, 4.2, 3].forEach(function (zz) {
        var L = (.9 + .1 * Math.exp(-zz / 17)) * gain, v = L * 255;
        g.addColorStop(clamp(cf / zz / spanY, 0, 1), 'rgb(' + (v * .975 | 0) + ',' + (v * .99 | 0) + ',' + (v | 0) + ')');
      });
      ctx.fillStyle = g; ctx.fillRect(0, hy, W, spanY + 1);
      var half = Math.max(W * .62, H * .7);
      g = ctx.createLinearGradient(vx - half, 0, vx + half, 0);
      g.addColorStop(0, '#c2c8ce'); g.addColorStop(.24, '#d8dce0'); g.addColorStop(.38, '#f0f2f4'); g.addColorStop(.5, '#ffffff');
      g.addColorStop(.62, '#f0f2f4'); g.addColorStop(.76, '#d8dce0'); g.addColorStop(1, '#c2c8ce');
      ctx.fillStyle = g; ctx.fillRect(0, hy, W, spanY + 1);
      ctx.globalCompositeOperation = 'source-over';
    }

    function wire(x, y) {
      var g = ctx.createLinearGradient(0, py(y, 44), 0, py(y, 96));
      g.addColorStop(0, 'rgba(84,92,100,0)'); g.addColorStop(1, 'rgba(84,92,100,.3)');
      ctx.strokeStyle = g; poly(x, y, 44, FAR); ctx.stroke();
    }
    function gantries() {
      var off = dist % GS, yT = 6.5, yB = 5.95;
      ctx.lineCap = 'butt';
      for (var k = Math.ceil(FAR / GS); k >= 0; k--) {
        var z = k * GS - off + 1.2;
        if (z < 1.4 || z > FAR) continue;
        var a = (.16 + .7 * Math.exp(-z / 46)) * smooth(FAR, FAR - 60, z);
        var lw = Math.max(dpr * .85, .12 * f / z);
        /* 手前の柱ほど暗い影に（見出しの後ろを横切るため） */
        var gc = 62 + 96 * smooth(12, 150, z);
        a = Math.min(1, a + .5 * (1 - smooth(6, 40, z))) * smooth(14, 26, z);   /* 手前の柱は描かない（画面を縦断する帯に見えるため） */
        if (a < .01) continue;
        ctx.strokeStyle = 'rgba(' + (gc | 0) + ',' + (gc + 3 | 0) + ',' + (gc + 6 | 0) + ',' + a.toFixed(3) + ')';
        ctx.lineWidth = lw;
        seg(xL, 0, xL, yT + .5, z);
        seg(xR, 0, xR, yT + .5, z);
        ctx.lineWidth = Math.max(dpr * .7, lw * .5);
        seg(xL, yT, xR, yT, z);
        seg(xL, yB, xR, yB, z);
        if (z < 90) {
          var n = portrait ? 6 : 10, w = (xR - xL) / n;
          ctx.lineWidth = Math.max(dpr * .6, lw * .28);
          ctx.beginPath();
          ctx.moveTo(px(xL, z), py(yB, z));
          for (var i = 1; i <= n; i++) ctx.lineTo(px(xL + w * i, z), py(i % 2 ? yT : yB, z));
          ctx.stroke();
          seg(0, yB, 0, 5.5, z);
          if (!portrait) seg(TX, yB, TX, 5.5, z);
        }
      }
      /* 架線（手前は描かない。遠くから静かに現れる） */
      ctx.lineWidth = .8 * dpr;
      wire(0, 5.5);
      if (!portrait) wire(TX, 5.5);
    }

    function signals() {
      var off = (dist + 168) % SS;
      for (var k = 2; k >= 0; k--) {
        var z = k * SS - off + 2;
        if (z < 2.2 || z > 430) continue;
        /* 手前に来た信号は描かない：柱は架線柱と同じ距離で消し（見出しの後ろを縦に横切らせない）、灯りはその少し後に消す */
        var nearP = smooth(14, 28, z), a = smooth(430, 330, z) * smooth(9, 20, z);
        if (a < .004) continue;
        var X = vx + (sigX + kc * Math.min(z, FAR) * Math.min(z, FAR)) * f / z, Y = py(3.75, z);
        if (z < 110 && nearP > .01) {
          var lw = Math.max(dpr * .8, .1 * f / z);
          ctx.globalAlpha = nearP;
          ctx.strokeStyle = 'rgba(70,74,78,' + (.25 + .6 * Math.exp(-z / 40)).toFixed(3) + ')';
          ctx.lineWidth = lw;
          ctx.beginPath(); ctx.moveTo(X, py(0, z)); ctx.lineTo(X, py(3.2, z)); ctx.stroke();
          var hw = .2 * f / z, hh = .55 * f / z;
          ctx.fillStyle = '#23272b';
          ctx.fillRect(X - hw, Y - hh, hw * 2, hh * 2);
          ctx.globalAlpha = 1;
        }
        var core = Math.max(1.5 * dpr, .085 * f / z);
        var halo = Math.min(Math.max(11 * dpr, 1.25 * f / z), 190 * dpr);
        ctx.globalCompositeOperation = 'source-over';
        var g = ctx.createRadialGradient(X, Y, 0, X, Y, halo);
        g.addColorStop(0, 'rgba(255,196,40,' + (.5 * a).toFixed(3) + ')');
        g.addColorStop(.25, 'rgba(250,200,60,' + (.16 * a).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(250,200,60,0)');
        ctx.fillStyle = g; ctx.fillRect(X - halo, Y - halo, halo * 2, halo * 2);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = a;
        ctx.fillStyle = '#f2a900';
        ctx.beginPath(); ctx.arc(X, Y, core, 0, 6.2832); ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    /* 光の中を流れてくる塵 */
    function dust() {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = '#fff1d6';
      for (var i = 0; i < motes.length; i++) {
        var m = motes[i];
        var z = ((m.z - dist - t * m.sp) % 26 + 26) % 26 + 1.3;
        var a = m.a * Math.exp(-z / 11) * smooth(1.3, 2.6, z) * (portrait ? .6 : 1);
        if (a < .012) continue;
        var s = Math.min(2.2 * dpr, Math.max(.7 * dpr, .006 * f / z));
        var X = px(m.x + Math.sin(t * .4 + m.ph) * .12, z), Y = py(m.y + Math.sin(t * .31 + m.ph * 2) * .08, z);
        ctx.globalAlpha = Math.min(.4, a * .8);
        ctx.beginPath(); ctx.arc(X, Y, s, 0, 6.2832); ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    function draw() {
      if (!W || !pat) return;
      var g, i;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

      var farX = vx + kc * FAR * f;

      /* 夜空（地平線へ向かってわずかに明るむ）と、地面の下地 */
      g = ctx.createLinearGradient(0, 0, 0, hy);
      g.addColorStop(0, '#c6d3df'); g.addColorStop(.55, '#dde5eb'); g.addColorStop(1, '#f4f0e6');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, hy + 1);
      ctx.fillStyle = '#8c8982'; ctx.fillRect(0, hy, W, H - hy);

      ground();
      if (!portrait) track(TX, false);
      track(0, true);
      lighting();

      /* 地平線の霧：空と地面を1つの階調でつなぐ */
      g = ctx.createLinearGradient(0, hy - H * .06, 0, hy + H * .085);
      g.addColorStop(0, 'rgba(240,238,230,0)'); g.addColorStop(.414, 'rgba(240,238,230,.96)'); g.addColorStop(.6, 'rgba(238,237,230,.6)'); g.addColorStop(1, 'rgba(236,236,230,0)');
      ctx.fillStyle = g; ctx.fillRect(0, hy - H * .06, W, H * .145);

      /* 行く手の灯りのにじみ */
      var gr = Math.max(W, H) * .3;
      g = ctx.createRadialGradient(farX, hy, 0, farX, hy, gr);
      g.addColorStop(0, 'rgba(255,232,176,.62)'); g.addColorStop(.35, 'rgba(255,238,200,.22)'); g.addColorStop(1, 'rgba(255,238,200,0)');
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = g; ctx.fillRect(farX - gr, hy - gr, gr * 2, gr * 2);
      ctx.globalCompositeOperation = 'source-over';
      /* 遠くの街の灯り */
      for (i = 0; i < lights.length; i++) {
        var L = lights[i];
        ctx.globalAlpha = L.a * (.72 + .28 * Math.sin(t * L.w + L.ph));
        ctx.fillStyle = '#9aa4ae';
        var s = 1.25 * dpr;
        ctx.fillRect(farX + L.dx * W, hy - L.dy * dpr, s, s);
      }
      ctx.globalAlpha = 1;

      if (!portrait) glint(TX, .45, false);
      glint(0, 1, true);
      gantries();
      signals();
      dust();
      nearBlur();

      /* 開幕：黄色の線が左右に走り、2本のレールに分かれて奥へ伸びる */
      if (intro < 1) {
        var cover = 1 - smooth(.5, 1, intro);
        ctx.globalAlpha = cover; ctx.fillStyle = '#e6eaee'; ctx.fillRect(0, 0, W, H);
        var pa = easeOut(clamp(intro / .27, 0, 1));
        var pb = easeIO(clamp((intro - .22) / .4, 0, 1));
        var len = Math.sqrt(W * W + H * H) * pa;
        var wantC = want * (1 + RW * .5 / HALF);
        var thL = Math.atan2(H - hy0, -wantC), thR = Math.atan2(H - hy0, wantC);
        var aL = Math.PI + (thL - Math.PI) * pb, aR = thR * pb;
        ctx.globalAlpha = Math.min(1, cover * 1.6);
        ctx.strokeStyle = '#e0a400'; ctx.lineWidth = 1.6 * dpr; ctx.lineCap = 'round';
        ctx.shadowColor = 'rgba(242,182,0,.7)'; ctx.shadowBlur = 14 * dpr;
        ctx.beginPath();
        ctx.moveTo(vx0 + Math.cos(aL) * len, hy0 + Math.sin(aL) * len);
        ctx.lineTo(vx0, hy0);
        ctx.lineTo(vx0 + Math.cos(aR) * len, hy0 + Math.sin(aR) * len);
        ctx.stroke();
        ctx.shadowBlur = 0; ctx.globalAlpha = 1;
      }
    }

    /* 手前のぼけ：画面の下の帯を小さく写し取り、引き伸ばして重ねる（下ほど濃く）。
       ピントが奥に合っているように見せ、手前の枕木の硬い輪郭を和らげる */
    var bcv = null, bx = null;
    function nearBlur() {
      var y0 = Math.round(H * .7), h = H - y0, n = 6, i;
      if (h < 24) return;
      var sw = Math.max(2, Math.round(W / 5)), sh = Math.max(2, Math.round(h / 5));
      if (!bcv) { bcv = doc.createElement('canvas'); bx = bcv.getContext('2d'); }
      if (bcv.width !== sw || bcv.height !== sh) { bcv.width = sw; bcv.height = sh; }
      bx.drawImage(cv, 0, y0, W, h, 0, 0, sw, sh);
      ctx.globalAlpha = .26;
      for (i = 0; i < n; i++) {
        var a = i / n;
        ctx.drawImage(bcv, 0, sh * a, sw, sh * (1 - a), 0, y0 + h * a, W, h * (1 - a));
      }
      ctx.globalAlpha = 1;
    }

    function step(dt) {
      t += dt;
      /* 開幕は実時間で進める（描画が間引かれても2秒以内に終わる） */
      if (withIntro) since = (win.performance.now() - t0) / 1000;
      var ramp = withIntro ? smooth(.9, 5, since) : 1;
      if (withIntro && intro < 1) intro = Math.min(1, since / INTRO);
      dist += SPEED * dt * (withIntro ? (.2 + .8 * ramp) : 1);
      kc = (.00026 + .00034 * Math.sin(t * .043 + .9) + .00012 * Math.sin(t * .017)) * ramp * (portrait ? .6 : 1);
      vx = vx0 + (Math.sin(t * .55) * 1.7 + Math.sin(t * 1.31 + 1) * .7) * dpr * ramp;
      hy = hy0 + (Math.sin(t * .83) * 1.1 + Math.sin(t * 2.07) * .35 + Math.sin(t * 9.7) * .22) * dpr * ramp;
    }

    function frame(now) {
      raf = 0;
      if (!running || !visible) return;
      var raw = (now - last) / 1000, dt = Math.min(.05, raw); last = now;
      /* コマ落ちが続くときは、描く画素を減らす（2回まで）。等倍の画面では画素を減らせないので、砕石の行の間隔を広げる（2回まで） */
      if (raw < .5 && ++fN > 20) {
        fSum += raw;
        if (fN === 80) {
          if (fSum / 60 > .024) {
            if (qual > .62 && (win.devicePixelRatio || 1) > 1) { qual *= .78; resize(); }
            else if (gstep < 2) gstep += .5;
          }
          fN = 0; fSum = 0;
        }
      }
      step(dt); draw();
      raf = win.requestAnimationFrame(frame);
    }
    function play() { if (running && visible && !raf) { last = win.performance.now(); raf = win.requestAnimationFrame(frame); } }

    return {
      /* 動かさずに1コマだけ描く（?still=1・動きを減らす設定） */
      still: function () { resize(); step(0); draw(); },
      start: function (useIntro) {
        resize();
        withIntro = !!useIntro;
        if (withIntro) {
          since = 0; intro = 0; t0 = win.performance.now();
          /* 読み込みの起点から数えて2秒以内に終わる長さにする（始まりが遅れた分だけ短くする） */
          INTRO = clamp((1900 - t0) / 1000, .9, 1.5);
        }
        running = true; step(0); draw(); play();
      },
      skip: function () { if (withIntro && intro < 1) { t0 = win.performance.now() - INTRO * 1000; intro = 1; } },
      /* 開幕の残り時間（ミリ秒） */
      introLeft: function () { return withIntro && intro < 1 ? Math.max(0, INTRO * 1000 - (win.performance.now() - t0)) : 0; },
      setVisible: function (v) { visible = v; if (v) play(); },
      refit: function () { resize(); step(0); draw(); }
    };
  }

  /* 高品質版（jaynet_hero_gl.js）が読み込まれていればそれを使い、使えない端末ではこの Scene（2D）に切り替わる */
  var cv = $('#scene'), scene = cv ? (win.JaynetHero ? win.JaynetHero.create(cv, Scene) : Scene(cv)) : null;

  function ready() {
    root.classList.add('ready');
    if (heroH) heroH.classList.add('is-in');
  }

  if (scene) {
    var lastW = win.innerWidth, lastH = win.innerHeight, rz = 0;
    win.addEventListener('resize', function () {
      win.clearTimeout(rz);
      rz = win.setTimeout(function () {
        /* スマホの住所欄の伸縮（高さだけの小さな変化）では作り直さない。パソコンでは高さだけの変化でも作り直す */
        var coarse = false;
        try { coarse = win.matchMedia('(pointer: coarse)').matches; } catch (e) {}
        if (coarse && win.innerWidth === lastW && Math.abs(win.innerHeight - lastH) < 140) return;
        lastW = win.innerWidth; lastH = win.innerHeight;
        try { scene.refit(); } catch (e) {}
      }, 160);
    });
  }

  if (FX) {
    var canIntro = false;
    try {
      /* 読み込みが遅れて始まりが1秒を過ぎたときは、開幕を省く（読み込みから2秒以内に収めるため） */
      canIntro = !win.sessionStorage.getItem('jaynet_opened') && win.pageYOffset < 8 && !win.location.hash && win.performance.now() < 1000;
      if (canIntro) win.sessionStorage.setItem('jaynet_opened', '1');
    } catch (e) { canIntro = false; }

    /* canvas の処理で例外が出ても、開幕を終えて文字とヘッダーを必ず出す */
    if (scene) {
      try { scene.start(canIntro); } catch (e) { scene = null; canIntro = false; root.classList.add('cv-off'); }
    }
    if (scene) {
      if ('IntersectionObserver' in win) {
        new IntersectionObserver(function (en) { scene.setVisible(en[0].isIntersecting && !doc.hidden); }, { threshold: 0 }).observe(cv);
      }
      doc.addEventListener('visibilitychange', function () {
        var r = cv.getBoundingClientRect();
        scene.setVisible(!doc.hidden && r.bottom > 0 && r.top < win.innerHeight);
      });
    }

    if (canIntro && scene) {
      var done = false, evs = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
      var finish = function () {
        if (done) return; done = true;
        ready();
      };
      var unbind = function () { evs.forEach(function (ev) { win.removeEventListener(ev, skip, true); }); };
      /* 押す・ホイール・キー操作で、開幕を最後まで（文字が出たあとでも）飛ばせる */
      var skip = function () { try { scene.skip(); } catch (e) {} finish(); unbind(); };
      evs.forEach(function (ev) { win.addEventListener(ev, skip, { capture: true, passive: true }); });
      /* 開幕の線が分かれたところで文字を出し始める（読み込みから2秒以内に出そろう） */
      win.setTimeout(finish, Math.max(300, 900 - win.performance.now()));
      /* 飛ばす操作の見張りは、開幕が終わった時点で外す */
      win.setTimeout(unbind, scene.introLeft() + 60);
    } else {
      win.requestAnimationFrame(function () { win.requestAnimationFrame(ready); });
    }
  } else {
    if (scene) {
      try {
        scene.still();
        win.addEventListener('load', function () { try { scene.refit(); } catch (e) {} });
      } catch (e) { root.classList.add('cv-off'); }
    }
    ready();
  }

  /* 拠点：Googleマップ。「地図を見る」を押したときに初めて読み込み、その行の下に開く
     （JavaScript が無い場合は、リンクとして Googleマップを別の画面で開く） */
  (function () {
    var links = document.querySelectorAll('.loc__go');
    Array.prototype.forEach.call(links, function (a) {
      var box = null, row = a.closest ? a.closest('.loc__row') : null, host = a.parentNode.parentNode;
      a.setAttribute('role', 'button');
      a.setAttribute('aria-expanded', 'false');
      /* ボタンとして読み上げられるので、スペースキーでも開閉できるようにする */
      a.addEventListener('keydown', function (e) {
        if (e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); a.click(); }
      });
      a.addEventListener('click', function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
        e.preventDefault();
        /* 開閉でページの長さが変わるので、進行線の計算をやり直させる */
        setTimeout(function () { try { window.dispatchEvent(new Event('resize')); } catch (err) {} }, 60);
        if (box) {
          host.removeChild(box); box = null;
          a.setAttribute('aria-expanded', 'false'); a.textContent = '地図を見る';
          if (row) row.classList.remove('is-on');
          return;
        }
        var name = a.getAttribute('data-name');
        box = document.createElement('div');
        box.className = 'loc__g';
        var fr = document.createElement('div'); fr.className = 'loc__gf';
        var f = document.createElement('iframe');
        f.title = name + 'の地図（Googleマップ）';
        f.setAttribute('loading', 'lazy');
        f.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
        f.setAttribute('allowfullscreen', '');
        f.src = 'https://www.google.com/maps?q=' + encodeURIComponent(a.getAttribute('data-ll') || a.getAttribute('data-q')) + '&z=17&hl=ja&output=embed';
        fr.appendChild(f);
        var l = document.createElement('a');
        l.className = 'loc__gl'; l.href = a.href; l.target = '_blank'; l.rel = 'noopener';
        l.textContent = 'Googleマップで開く';
        box.appendChild(fr); box.appendChild(l);
        host.appendChild(box);
        a.setAttribute('aria-expanded', 'true'); a.textContent = '地図を閉じる';
        if (row) row.classList.add('is-on');
      });
    });
  })();

  /* ヘッダーと、スマホの画面下の固定操作：下にある節の明るさ（data-tone）に合わせて、地色と文字色を切り替える。
     スクロールのたびに位置を測ることはせず、IntersectionObserver で「ヘッダーの高さの帯」「固定操作の高さの帯」に
     どの節が掛かっているかだけを受け取る。対応していない環境では、初めの暗い配色のまま（どの地の上でも読める） */
  (function () {
    var toned = $$('[data-tone]'), tab = $('#tab'), mqRow = $('.mq__row');
    if (!toned.length || !('IntersectionObserver' in win)) return;
    function follow(target, margin, upper) {
      if (!target) return;
      var on = [];
      var io = new IntersectionObserver(function (entries) {
        var i;
        var rb = entries.length ? entries[0].rootBounds : null;
        entries.forEach(function (en) { if (en.target !== mqRow) on[toned.indexOf(en.target)] = en.isIntersecting; });
        /* 帯に2つの節が掛かっているとき：ヘッダーは上の節、固定操作は下の節に合わせる */
        if (upper) { for (i = 0; i < toned.length; i++) if (on[i]) break; }
        else { for (i = toned.length - 1; i >= 0; i--) if (on[i]) break; }
        if (i < 0 || i >= toned.length) return;
        var light = /^(morning|day)$/.test(toned[i].getAttribute('data-tone'));
        /* 流れる帯だけは上が暗く、英字の段から下が明るい。段の上端が判定の帯の下端より上にあれば「明るい」と数える
           （英字の段も見張っているので、段が判定の帯を出入りしたときにもここへ来る。位置を測るのはそのときの1回だけ） */
        if (!light && mqRow && rb && toned[i].classList.contains('mq')) light = mqRow.getBoundingClientRect().top < rb.bottom;
        target.setAttribute('data-ui', light ? 'light' : 'dark');
      }, { rootMargin: margin, threshold: 0 });
      toned.forEach(function (el) { io.observe(el); });
      if (mqRow) io.observe(mqRow);
    }
    follow(hd, '-36px 0px -90% 0px', true);
    follow(tab, '-90% 0px -28px 0px', false);
  })();

  /* 最後まで実行できたときだけ立てる（head の救済処理が見る） */
  win.__jaynet = true;
})();

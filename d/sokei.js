/* 株式会社静岡総合警備保障　案D 映像演出型
   素のJavaScriptのみ。
   目立つ演出は最初の画面だけ。ほかの節は、画面に入ったときにクラスを付けるだけ（出現・線画・数え上げ）。
   スクロールに連動して書き込むのは、ページ上部の進行線・ヘッダーの出入り・最初の画面の退場の3つだけ
   （requestAnimationFrame 1本）。画面の固定や、縦スクロールを横の移動に変える処理は無い */
(function () {
  'use strict';

  var root = document.documentElement;
  /* 先頭の保険（3秒）が先に働いた後で読み込まれた場合は、隠さずに始める */
  var LATE = !root.classList.contains('js');
  if (LATE) {
    /* すでに読めている最初の画面を、もう一度出現させない */
    root.classList.add('js', 'late');
    if (window.__sokeiOpenOff) window.__sokeiOpenOff();
  }

  try {
    main();
    window.__sokeiReady = true;
  } catch (err) {
    /* 途中で止まったら、隠す指定を外して全内容を見せる */
    root.classList.remove('js', 'do-open');
    if (window.console && console.error) console.error(err);
  }

  function main() {
    var STILL = root.classList.contains('still');
    var REDUCE = root.classList.contains('reduce');
    var STATIC = STILL || REDUCE;
    var HAS_IO = 'IntersectionObserver' in window;

    function $(s, c) { return (c || document).querySelector(s); }
    function $$(s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); }
    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

    /* ---------------------------------------------------------
       開幕：初回のみ・全体で1.6秒。
       飛ばす操作（押す・キー・スクロール）は、sokei.html 先頭の小さなスクリプトが
       このファイルの到着を待たずに受け付けている（html に .open-skip を付ける）。
       ここでは終わりの始末だけを行う。終わりの合図はCSSの動き（op-end の終了）。
       保険として、開幕の動きが始まってから2.0秒で必ず終える
       （最初の描画が1秒より遅れたときは、先頭のスクリプトが開幕そのものを出さない）
       --------------------------------------------------------- */
    (function opening() {
      if (!root.classList.contains('do-open')) return;
      var el = $('#opening');
      var done = false, t1 = 0;
      function finish() {
        if (done) return;
        done = true;
        clearTimeout(t1);
        if (window.__sokeiOpenOff) window.__sokeiOpenOff();
        if (root.classList.contains('open-skip')) return;   /* すでに飛ばされている */
        try { sessionStorage.setItem('sokeiD_opened', '1'); } catch (e) {}
        root.classList.add('open-done');
      }
      if (root.classList.contains('open-skip')) { finish(); return; }
      if (el) {
        el.addEventListener('animationend', function (e) {
          if (e.animationName === 'op-end') finish();
        });
      }
      /* 保険の残り時間は、CSSの動き（op-end）がどこまで進んだかから数える。
         読み込みが遅く最初の描画が遅れても、幕が開き切る前に消さないため */
      var rem = -1;
      try {
        var ans = (el && el.getAnimations) ? el.getAnimations() : [];
        for (var i = 0; i < ans.length; i++) {
          if (ans[i].animationName === 'op-end' && typeof ans[i].currentTime === 'number') {
            rem = Math.max(0, 1610 - ans[i].currentTime) + 400;
          }
        }
      } catch (e) {}
      var began = window.__sokeiOpenT || 0;
      var nowT = (window.performance && performance.now) ? performance.now() : began;
      var wall = Math.max(0, 2000 - (nowT - began));
      /* 処理の遅い端末ではCSSの動きの時計が実時間より遅れる。最初の描画から実時間で2.0秒を上限にする */
      if (rem < 0 || rem > wall) rem = wall;
      t1 = setTimeout(finish, rem);
    })();

    /* ---------------------------------------------------------
       出現：IntersectionObserver でクラスを付ける（1回だけ）。線画が描かれる動きも同じ合図で始める
       （切り抜いて隠す要素は交差が0になるので、見張るのは切り抜かない親）
       --------------------------------------------------------- */
    var rvEls = $$('[data-rv]');
    if (STATIC || LATE || !HAS_IO) {
      rvEls.forEach(function (el) { el.classList.add('in'); });
    } else {
      var rvIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) { e.target.classList.add('in'); rvIO.unobserve(e.target); }
        });
      }, { rootMargin: '0px 0px 5% 0px', threshold: 0.01 });   /* 画面に入る少し手前から始める（着いたときに空の画面を見せない） */
      rvEls.forEach(function (el) { rvIO.observe(el); });
    }

    /* ---------------------------------------------------------
       数字：画面に入るとゼロから数え上げる（読み上げには最終値を渡す）。
       量を表す数（900名・13拠点・5領域・10拠点）だけ。創業年は数え上げない
       --------------------------------------------------------- */
    (function counters() {
      var els = $$('.cnt');
      if (STATIC || LATE || !HAS_IO) return;
      function ease(t) { return t === 1 ? 1 : 1 - Math.pow(2, -10 * t); }
      function run(el) {
        var to = parseInt(el.getAttribute('data-to'), 10) || 0;
        var dur = to > 1000 ? 2400 : (to > 100 ? 2000 : 1400);
        var t0 = null;
        function step(ts) {
          if (t0 === null) t0 = ts;
          var t = clamp((ts - t0) / dur, 0, 1);
          el.textContent = String(Math.round(to * ease(t)));
          if (t < 1) requestAnimationFrame(step); else el.textContent = String(to);
        }
        requestAnimationFrame(step);
      }
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) { io.unobserve(e.target); run(e.target); }
        });
      }, { threshold: 0.35 });
      els.forEach(function (el) {
        var sr = document.createElement('span');
        sr.className = 'vh';
        sr.textContent = el.textContent;
        el.parentNode.insertBefore(sr, el);
        el.setAttribute('aria-hidden', 'true');
        /* 数え上げ中に幅が動かないよう、最終値の幅を確保 */
        el.style.display = 'inline-block';
        el.style.minWidth = el.getBoundingClientRect().width + 'px';
        el.textContent = '0';
        io.observe(el);
      });
    })();

    /* ---------------------------------------------------------
       最初の画面：canvas の遠くの灯り（ピントの外れた大きな光が、ゆっくり横へ流れる）
       --------------------------------------------------------- */
    (function lights() {
      var cv = $('#lights');
      if (!cv || !cv.getContext) return;
      var ctx = cv.getContext('2d');
      var W = 0, H = 0, builtW = -1, dpr = 1, parts = [], raf = 0, visible = true, last = 0;
      var mx = 0, my = 0, tx = 0, ty = 0;

      function sprite(r, g, b) {
        var s = document.createElement('canvas');
        s.width = s.height = 128;
        var c = s.getContext('2d');
        var gr = c.createRadialGradient(64, 64, 0, 64, 64, 64);
        var k = 'rgba(' + r + ',' + g + ',' + b + ',';
        gr.addColorStop(0, k + '.5)');
        gr.addColorStop(0.45, k + '.44)');
        gr.addColorStop(0.75, k + '.2)');
        gr.addColorStop(1, k + '0)');
        c.fillStyle = gr;
        c.fillRect(0, 0, 128, 128);
        return s;
      }
      var SP = [sprite(226, 234, 255), sprite(232, 118, 52)];

      /* 画面写しでも同じ絵になるよう、種つきの乱数 */
      var seed = 20261125;
      function rnd() { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }

      function build() {
        var small = W < 768;
        var n = small ? 12 : 24;
        var near = small ? 2 : 4;                 /* 手前の粒：大きく・明るく・速く（奥行きの差を見せる） */
        seed = 20261125;
        parts = [];
        for (var i = 0; i < n; i++) {
          var z = 0.25 + rnd() * 0.75;            /* 大きいほど手前：大きく・淡く・速い */
          var warm = rnd() < 0.24;
          var front = i < near;
          var q = {
            x: rnd() * 1.3 - 0.15,
            y: 0.56 + Math.pow(rnd(), 0.8) * 0.4,     /* 写真の下3分の1に集める（地面の街の灯り） */
            z: z,
            r: (small ? 16 : 22) + z * z * (small ? 44 : 78),
            vx: -(0.003 + z * 0.011),
            ph: rnd() * 6.283, sp: 0.2 + rnd() * 0.5,
            a: 0.08 + (1 - z) * 0.1,
            s: warm ? 1 : 0
          };
          if (front) {
            q.z = 1; q.r *= 1.6; q.vx *= 1.5; q.a = 0.3;
            q.x = (i + 0.35) / near * 1.2 - 0.1;  /* 手前の粒は横に散らす */
            q.y = 0.6 + rnd() * 0.34;
          }
          parts.push(q);
        }
        builtW = W;
      }
      function resize() {
        var r = cv.getBoundingClientRect();
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
        cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        /* 粒は相対座標なので、作り直すのは幅が変わったときだけ（住所欄の出入りでは飛ばさない） */
        if (W !== builtW) build();
        if (STATIC || !raf) draw(4000, 0);
      }
      function draw(t, dt) {
        ctx.clearRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'lighter';
        mx += (tx - mx) * 0.04; my += (ty - my) * 0.04;
        for (var i = 0; i < parts.length; i++) {
          var p = parts[i];
          p.x += p.vx * dt;
          if (p.x < -0.2) p.x = 1.2;
          var tw = 0.7 + 0.3 * Math.sin(t * 0.001 * p.sp + p.ph);
          var size = p.r * 2;
          var yy = p.y + Math.sin(t * 0.00016 + p.ph) * 0.012;
          ctx.globalAlpha = p.a * tw;
          ctx.drawImage(SP[p.s], p.x * W + mx * p.z * 34 - p.r, yy * H + my * p.z * 18 - p.r, size, size);
        }
        ctx.globalAlpha = 1;
      }
      function loop(ts) {
        raf = 0;
        if (!visible || document.hidden) return;
        var dt = last ? Math.min((ts - last) / 1000, 0.05) : 0.016;
        last = ts;
        draw(ts, dt);
        raf = requestAnimationFrame(loop);
      }
      function start() { if (!raf && !STATIC) { last = 0; raf = requestAnimationFrame(loop); } }

      resize();
      var rt;
      window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(resize, 160); });
      if (STATIC) return;
      if (HAS_IO) {
        new IntersectionObserver(function (es) {
          visible = es[0].isIntersecting;
          if (visible) start();
        }, { threshold: 0 }).observe(cv);
      }
      document.addEventListener('visibilitychange', function () { if (!document.hidden) start(); });
      if (window.matchMedia && window.matchMedia('(hover:hover)').matches) {
        window.addEventListener('pointermove', function (e) {
          tx = e.clientX / window.innerWidth - 0.5; ty = e.clientY / window.innerHeight - 0.5;
        }, { passive: true });
      }
      start();
    })();

    /* ---------------------------------------------------------
       画面の外では止める動き（最初の画面・湯気・帯・地図の点）
       --------------------------------------------------------- */
    (function liveOnly() {
      var els = $$('.ch__stage--yu, .band, .ofc__map, .hero');
      if (STATIC || !HAS_IO) return;
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { e.target.classList.toggle('is-off', !e.isIntersecting); });
      }, { rootMargin: '10% 0px 10% 0px', threshold: 0 });
      els.forEach(function (el) { io.observe(el); });
    })();

    /* ---------------------------------------------------------
       事業01の5コマ（幅767px以下だけ）：見出し5つで切り替える。表示枠は1つ。
       ・画面に入っている間だけ、5秒ごとに次へ進む。時間を数えるのはCSSの動き（選ばれた見出しの下の進行線）で、
         その動きが終わった合図で次へ進める。画面の外・ページが裏にある間は、その動きごと止める（タイマーは持たない）
       ・見出しを押す、キーで動かす、表示枠を押す（指で送るだけでは止めない）、キーで中へ入る、のどれかで自動送りを止め、
         そのページを開いている間は再開しない
       ・動きを減らす設定・?still=1 では自動で送らない（押せば切り替わる）
       ・幅768px以上では何もしない（一覧のままにして、役割の指定も付けない）
       --------------------------------------------------------- */
    (function serviceTabs() {
      var stage = $('.ch__stage--film');
      var list = stage && $('.tabs', stage), film = stage && $('.film', stage);
      if (!list || !film || !window.matchMedia) return;
      var tabs = $$('.tabs__t', list);
      var panels = tabs.map(function (t) { return document.getElementById(t.getAttribute('aria-controls')); });
      var rest = $$('.frame--next', film);
      var mq = window.matchMedia('(max-width:767px)');
      var on = false, cur = 0, auto = false, fixed = false, inView = false, io = null;

      function select(i, focus) {
        cur = (i + tabs.length) % tabs.length;
        tabs.forEach(function (t, k) {
          var s = k === cur;
          t.setAttribute('aria-selected', s ? 'true' : 'false');
          t.tabIndex = s ? 0 : -1;
          panels[k].classList.toggle('is-cur', s);
          if (s) panels[k].tabIndex = 0; else panels[k].removeAttribute('tabindex');
        });
        if (focus) { try { tabs[cur].focus({ preventScroll: true }); } catch (e) { tabs[cur].focus(); } }
      }
      function pause() { list.classList.toggle('is-off', !inView || document.hidden); }
      /* 自動送りを止めて、いま選ばれているものに固定する */
      function fix() {
        if (fixed) return;
        fixed = true; auto = false;
        list.classList.remove('is-auto', 'is-off');
        if (io) { io.disconnect(); io = null; }
      }
      function enable() {
        on = true;
        film.setAttribute('role', 'none');
        rest.forEach(function (li) { li.setAttribute('role', 'none'); });
        panels.forEach(function (p, k) { p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', tabs[k].id); });
        film.classList.add('is-tabs');
        select(cur, false);
        if (!STATIC && HAS_IO && !fixed) {
          auto = true; inView = false;
          list.classList.add('is-auto', 'is-off');
          io = new IntersectionObserver(function (es) {
            inView = es[es.length - 1].isIntersecting;
            pause();
          }, { threshold: 0.4 });
          io.observe(stage);
        }
      }
      function disable() {
        on = false; auto = false;
        if (io) { io.disconnect(); io = null; }
        list.classList.remove('is-auto', 'is-off');
        film.classList.remove('is-tabs');
        film.removeAttribute('role');
        rest.forEach(function (li) { li.removeAttribute('role'); });
        panels.forEach(function (p) {
          p.removeAttribute('role'); p.removeAttribute('aria-labelledby'); p.removeAttribute('tabindex');
          p.classList.remove('is-cur');
        });
      }
      function sync() { if (mq.matches) { if (!on) enable(); } else if (on) disable(); }

      list.addEventListener('click', function (e) {
        var t = e.target && e.target.closest ? e.target.closest('.tabs__t') : null;
        if (!t || !on) return;
        fix();
        select(tabs.indexOf(t), false);
      });
      list.addEventListener('keydown', function (e) {
        if (!on) return;
        var k = e.key, n = -1;
        if (k === 'ArrowRight' || k === 'Right') n = cur + 1;
        else if (k === 'ArrowLeft' || k === 'Left') n = cur - 1;
        else if (k === 'Home') n = 0;
        else if (k === 'End') n = tabs.length - 1;
        if (n === -1 && k !== 'ArrowLeft' && k !== 'Left') return;
        e.preventDefault();
        fix();
        select(n, true);
      });
      /* 進行線が端まで伸びたら、次へ */
      list.addEventListener('animationend', function (e) {
        if (on && auto && e.animationName === 'tab-prog' && e.target === tabs[cur]) select(cur + 1, false);
      });
      /* 表示枠は「押した」ときだけ止める。click は指で縦に送る動きでは起きないので、
         読み進める途中で指が写真に触れても自動送りは続く */
      function touch() { if (on) fix(); }
      film.addEventListener('click', touch);
      stage.addEventListener('focusin', touch);
      document.addEventListener('visibilitychange', function () { if (on && auto) pause(); });
      if (mq.addEventListener) mq.addEventListener('change', sync);
      else if (mq.addListener) mq.addListener(sync);
      sync();
    })();

    /* ---------------------------------------------------------
       スクロール連動（1本の requestAnimationFrame）：進行線・ヘッダー・最初の画面の退場だけ
       --------------------------------------------------------- */
    var header = $('#header');
    var bar = $('#progressBar');
    var hero = $('.hero');
    var vh = 0, docH = 1, heroH = 1;
    var lastY = -1, prevY = 0, ticking = false, menuOpen = false;

    function measure() {
      vh = window.innerHeight;
      docH = Math.max(1, root.scrollHeight - vh);
      heroH = Math.max(1, hero.offsetHeight);
      lastY = -1;
      update();
    }

    function update() {
      ticking = false;
      var y = window.pageYOffset || 0;
      if (y === lastY) return;

      /* 進行線 */
      if (bar) bar.style.transform = 'scaleX(' + clamp(y / docH, 0, 1).toFixed(4) + ')';

      /* ヘッダー：下へ送ると隠れ、上へ戻すと出る */
      if (header) {
        header.classList.toggle('is-solid', y > 24);
        if (!menuOpen) {
          if (y > prevY + 2 && y > vh * 0.5) header.classList.add('is-hide');
          else if (y < prevY - 2 || y <= vh * 0.5) header.classList.remove('is-hide');
        }
      }
      prevY = y;

      /* 最初の画面の退場：写真と文字の奥行き（画面の外に出たら書かない） */
      if (!STATIC && (y <= heroH || lastY <= heroH)) {
        hero.style.setProperty('--hp', clamp(y / heroH, 0, 1).toFixed(4));
      }
      lastY = y;
    }

    function onScroll() {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    var rz;
    window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(measure, 120); });
    window.addEventListener('load', measure);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
    measure();

    /* ---------------------------------------------------------
       目次（全画面）：開いている間は後ろを操作させない
       --------------------------------------------------------- */
    (function menu() {
      var btn = $('#menuBtn'), nav = $('#menu');
      if (!btn || !nav) return;
      var behind = [$('#main'), $('#footer'), $('#dock'), $('.skip')].filter(Boolean);
      function set(open, refocus) {
        menuOpen = open;
        root.classList.toggle('menu-open', open);
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        btn.setAttribute('aria-label', open ? 'Close 目次を閉じる' : 'Menu 目次を開く');
        behind.forEach(function (el) { if (open) el.setAttribute('inert', ''); else el.removeAttribute('inert'); });
        if (open) {
          nav.removeAttribute('inert');
          header.classList.remove('is-hide');
          var first = $('a', nav);
          if (first) { try { first.focus({ preventScroll: true }); } catch (e) { first.focus(); } }
        } else {
          nav.setAttribute('inert', '');
          if (refocus) btn.focus();
        }
        document.body.style.overflow = open ? 'hidden' : '';
      }
      set(false, false);
      btn.addEventListener('click', function () { set(!menuOpen, true); });
      $$('a', nav).forEach(function (a) { a.addEventListener('click', function () { set(false, false); }); });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && menuOpen) set(false, true);
      });
    })();

    /* ---------------------------------------------------------
       見本の入力欄：送信しない
       --------------------------------------------------------- */
    (function form() {
      var f = $('#form'), b = $('#formBtn'), m = $('#formMsg');
      if (!f || !b || !m) return;
      f.addEventListener('submit', function (e) { e.preventDefault(); });
      /* 入力中は、画面下の固定ボタンを下げる（ソフトキーボードの上で入力欄を隠さないように） */
      f.addEventListener('focusin', function (e) {
        if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) root.classList.add('typing');
      });
      f.addEventListener('focusout', function () { root.classList.remove('typing'); });
      b.addEventListener('click', function () {
        m.classList.remove('is-on');
        void m.offsetWidth;
        m.textContent = 'これは見本です。送信はされません。';
        m.classList.add('is-on');
      });
    })();

    /* ---------------------------------------------------------
       拠点：Googleマップ。「地図」を押したときに初めて読み込む
       （JavaScript が無い場合は、リンクとして Googleマップを別の画面で開く）
       --------------------------------------------------------- */
    (function gmap() {
      var list = $('.ofc__list'), fig = $('.ofc__map');
      if (!list || !fig) return;
      var mq = window.matchMedia ? window.matchMedia('(min-width:1024px)') : null;
      var panel = null, cur = null, nameEl, adrEl, frameEl, openEl;
      function build() {
        panel = document.createElement('div');
        panel.className = 'ofc__g';
        panel.innerHTML = '<p class="ofc__gh"><b></b><span></span></p><div class="ofc__gf"></div>' +
          '<p class="ofc__gb"><a target="_blank" rel="noopener">Googleマップで開く</a><button type="button">地図を閉じる</button></p>';
        nameEl = $('.ofc__gh b', panel); adrEl = $('.ofc__gh span', panel);
        frameEl = $('.ofc__gf', panel); openEl = $('.ofc__gb a', panel);
        $('.ofc__gb button', panel).addEventListener('click', function () { close(true); });
      }
      function place() {
        if (!cur || !panel) return;
        var pc = !!(mq && mq.matches);
        var host = pc ? fig : cur.parentNode;
        if (panel.parentNode !== host) host.appendChild(panel);
        fig.classList.toggle('is-g', pc);
        if (pc) {
          /* 押した行の高さに合わせて窓を置く（一覧の下の方の行でも、窓が画面の外に出ないように） */
          var fr = fig.getBoundingClientRect(), lr = cur.parentNode.getBoundingClientRect();
          var vh = window.innerHeight || 800;
          var ph = Math.max(320, Math.min(fr.height, 600, vh - 112));
          /* まず画面の中（ヘッダーの下）に収まる位置を決め、次に図の範囲に収める */
          var vt = Math.max(88, Math.min(lr.top - (ph - lr.height) / 2, vh - ph - 16));
          var top = Math.max(0, Math.min(vt - fr.top, fr.height - ph));
          panel.style.top = top + 'px'; panel.style.bottom = 'auto'; panel.style.height = ph + 'px';
        } else {
          panel.style.top = panel.style.bottom = panel.style.height = '';
        }
      }
      function close(refocus) {
        if (!cur) return;
        var a = cur; cur = null;
        a.setAttribute('aria-expanded', 'false');
        a.parentNode.classList.remove('is-on');
        frameEl.innerHTML = '';
        if (panel.parentNode) panel.parentNode.removeChild(panel);
        fig.classList.remove('is-g');
        if (refocus) { try { a.focus(); } catch (e) {} }
      }
      function open(a) {
        if (!panel) build();
        if (cur) { cur.setAttribute('aria-expanded', 'false'); cur.parentNode.classList.remove('is-on'); }
        cur = a;
        var q = a.getAttribute('data-q'), name = a.getAttribute('data-name');
        var adr = $('span', a.parentNode);
        nameEl.textContent = name;
        adrEl.textContent = adr ? adr.textContent.replace(/\s+/g, ' ') : '';
        openEl.href = a.href;
        var f = document.createElement('iframe');
        f.title = name + 'の地図（Googleマップ）';
        f.setAttribute('loading', 'lazy');
        f.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
        f.setAttribute('allowfullscreen', '');
        /* 座標があれば座標で指定する（住所の検索だと、ピンが立たない場合がある） */
        f.src = 'https://www.google.com/maps?q=' + encodeURIComponent(a.getAttribute('data-ll') || q) + '&z=17&hl=ja&output=embed';
        frameEl.innerHTML = '';
        frameEl.appendChild(f);
        a.setAttribute('aria-expanded', 'true');
        a.parentNode.classList.add('is-on');
        place();
        /* 窓が画面からはみ出すときだけ、収まる位置まで送る
           （スマホでは行の下に開くので、下部の固定ボタンに隠れない位置まで。余白はCSSの scroll-margin） */
        if (panel.scrollIntoView) { try { panel.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
      }
      $$('.ofc__go', list).forEach(function (a) { a.setAttribute('role', 'button'); a.setAttribute('aria-expanded', 'false'); });
      list.addEventListener('click', function (e) {
        var a = e.target && e.target.closest ? e.target.closest('.ofc__go') : null;
        if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
        e.preventDefault();
        if (cur === a) close(false); else open(a);
      });
      /* ボタンとして読み上げられるので、スペースキーでも開閉できるようにする */
      list.addEventListener('keydown', function (e) {
        var a = e.target && e.target.closest ? e.target.closest('.ofc__go') : null;
        if (a && (e.key === ' ' || e.key === 'Spacebar')) { e.preventDefault(); a.click(); }
      });
      if (mq) {
        if (mq.addEventListener) mq.addEventListener('change', place);
        else if (mq.addListener) mq.addListener(place);
      }
    })();
  }
})();

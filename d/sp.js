/* 株式会社SPソリューションズ（見本）
   1. 最初の画面の「光」：WebGL（端末の画像処理装置で計算する絵）
   2. お仕事の場面：切り替え式（押したときは View Transitions API で写真が入れ替わる）
   3. 出現の動き・ヘッダー・メニュー
   ※ 進み具合に連動する動き（上端の金の線・写真のずれ・流れる英字）は CSS 側（animation-timeline）。
   どれも、対応していない環境では動きのない表示になり、内容はすべて読める。 */
(function(){
  'use strict';
  var d=document,root=d.documentElement,hd=d.getElementById('hd');
  var still=root.classList.contains('still');

  /* ---------- 2. お仕事の場面：切り替え式に組み替える（JSが動くときだけ） ---------- */
  try{(function(){
    var ul=d.querySelector('.scn');
    if(!ul)return;
    var lis=[].slice.call(ul.children),data=[];
    lis.forEach(function(li){
      var img=li.querySelector('img'),fig=li.querySelector('figure'),t=li.querySelector('.scn__t');
      data.push({
        src:img.getAttribute('src'),srcset:img.getAttribute('srcset'),alt:img.getAttribute('alt'),
        pos:fig.getAttribute('data-pos')||'50% 50%',
        no:t.querySelector('b').textContent,ttl:t.querySelector('span').textContent,txt:t.querySelector('small').textContent
      });
    });
    var SIZES='(min-width:900px) 62vw, 100vw';
    /* 軽い形式（AVIF）を表示できるブラウザでは、切り替える写真もAVIFで読む */
    var AV=false;(function(){var p=new Image();p.onload=function(){AV=p.width===2;};p.src='data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAIQAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAAgAAAAIAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAKW1kYXQSAAoIGAA2iAhoNCAyExxHh4Xd0000wsAAAJA1jjx9F1A=';})();
    function pick(s){return AV?s.replace(/\.jpg/g,'.avif'):s;}
    var wrap=d.createElement('div');wrap.className='scv';
    var stg=d.createElement('div');stg.className='stg';
    stg.innerHTML='<figure class="stg__ph"><picture><source type="image/avif"><img width="1600" height="1000" decoding="async" loading="lazy" alt=""></picture><i class="stg__bar"><i></i></i></figure>'+
      '<p class="stg__cap"><b lang="en"></b><span></span><small></small></p>';
    ul.parentNode.insertBefore(wrap,ul);wrap.appendChild(stg);wrap.appendChild(ul);
    ul.classList.add('scn--tabs');
    var btns=[];
    lis.forEach(function(li,i){
      li.removeAttribute('data-rv');li.className='';
      li.innerHTML='';
      var b=d.createElement('button');b.type='button';
      b.innerHTML='<b lang="en">'+data[i].no+'</b><span>'+data[i].ttl+'</span>';
      li.appendChild(b);btns.push(b);
      b.addEventListener('click',function(){fixed=true;clearTimeout(timer);stg.classList.remove('is-auto');cap.setAttribute('aria-live','polite');if(busy){pending=i;}else{show(i,true);}});
    });
    var img=stg.querySelector('img'),avif=stg.querySelector('source'),cap=stg.querySelector('.stg__cap');
    var cur=-1,fixed=false,inView=false,timer=0,busy=false,pending=-1,hold=false;

    function apply(i){
      var s=data[i];
      avif.sizes=SIZES;avif.srcset=s.srcset.replace(/\.jpg/g,'.avif');img.sizes=SIZES;img.srcset=s.srcset;img.src=s.src;img.alt=s.alt;
      img.style.objectPosition=s.pos;
      cap.children[0].textContent=s.no;cap.children[1].textContent=s.ttl;cap.children[2].textContent=s.txt;
      btns.forEach(function(b,k){if(k===i){b.setAttribute('aria-current','true');}else{b.removeAttribute('aria-current');}});
      cur=i;
    }
    function preload(i,cb){
      var s=data[i],im=new Image(),done=false;
      function fin(){if(!done){done=true;cb();}}
      im.sizes=SIZES;im.srcset=pick(s.srcset);im.src=pick(s.src);
      if(im.decode){im.decode().then(fin,fin);}else{im.onload=im.onerror=fin;}
      setTimeout(fin,1500);
    }
    function show(i,byUser){
      if(i===cur||busy)return;
      if(cur<0||still){apply(i);return;}
      busy=true;
      preload(i,function(){
        if(byUser&&d.startViewTransition){
          /* 押したとき：ブラウザに「前の絵」と「後の絵」を撮らせ、その間をつなぐ */
          var vt=d.startViewTransition(function(){apply(i);});
          vt.finished.then(done,done);
        }else{
          /* 自動で進むとき・未対応の環境：写真をふわりと入れ替える */
          stg.classList.remove('is-swap');void stg.offsetWidth;
          apply(i);stg.classList.add('is-swap');done();
        }
        restart();
      });
    }
    function done(){busy=false;if(pending>=0){var n=pending;pending=-1;show(n,true);}}
    function restart(){
      clearTimeout(timer);
      stg.classList.remove('is-auto');
      if(fixed||hold||still||!inView||d.hidden)return;
      void stg.offsetWidth;stg.classList.add('is-auto');
      timer=setTimeout(function(){show((cur+1)%data.length,false);},6000);
    }
    apply(0);
    ul.setAttribute('role','group');ul.setAttribute('aria-label','お仕事の場面');
    wrap.addEventListener('mouseenter',function(){hold=true;restart();});
    wrap.addEventListener('mouseleave',function(){hold=false;restart();});
    wrap.addEventListener('focusin',function(){hold=true;restart();});
    wrap.addEventListener('focusout',function(){hold=false;restart();});
    if('IntersectionObserver' in window){
      new IntersectionObserver(function(es){inView=es[0].isIntersecting;restart();},{threshold:.35}).observe(stg);
    }
    d.addEventListener('visibilitychange',restart);
  })();}catch(e){}

  /* ---------- 3. 画面に入ったら現れる ---------- */
  var els=[].slice.call(d.querySelectorAll('[data-rv]'));
  if(still||!('IntersectionObserver' in window)){
    els.forEach(function(el){el.classList.add('is-in');});
  }else{
    var io=new IntersectionObserver(function(es){
      es.forEach(function(e){
        if(e.isIntersecting){e.target.classList.add('is-in');io.unobserve(e.target);}
      });
    },{rootMargin:'0px 0px -8% 0px',threshold:.08});
    els.forEach(function(el){io.observe(el);});
    setTimeout(function(){
      els.forEach(function(el){
        var r=el.getBoundingClientRect();
        if(r.top<innerHeight&&r.bottom>0)el.classList.add('is-in');
      });
    },4000);
  }

  /* ヘッダー */
  function onScroll(){hd.classList.toggle('is-on',(window.pageYOffset||0)>24);}
  window.addEventListener('scroll',onScroll,{passive:true});onScroll();

  /* メニュー（狭い画面） */
  var btn=d.getElementById('mbtn'),menu=d.getElementById('menu');
  function setMenu(open){
    btn.setAttribute('aria-expanded',open?'true':'false');
    menu.hidden=!open;
    d.body.style.overflow=open?'hidden':'';
  }
  btn.addEventListener('click',function(){setMenu(btn.getAttribute('aria-expanded')!=='true');});
  menu.addEventListener('click',function(e){if(e.target.closest('a'))setMenu(false);});
  hd.addEventListener('click',function(e){if(e.target.closest('a'))setMenu(false);});
  d.addEventListener('keydown',function(e){if(e.key==='Escape'&&!menu.hidden){setMenu(false);btn.focus();}});
  window.addEventListener('resize',function(){if(innerWidth>1180&&!menu.hidden)setMenu(false);});

  /* ---------- 1. 最初の画面の光（WebGL） ----------
     吹き抜けに差す光の筋と、金色のやわらかい光の玉を、写真の上に薄く重ねる。
     粗い解像度で描いて引き伸ばす（光はぼやけていてよいので、計算を軽くできる）。
     画面の外・別のタブ・動きを減らす設定のときは描かない。 */
  (function(){
    var cv=d.getElementById('gl');
    if(!cv||still)return;
    var gl=null;
    try{gl=cv.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false,powerPreference:'low-power'});}catch(e){}
    if(!gl)return;
    var VS='attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
    var FS=[
      '#ifdef GL_FRAGMENT_PRECISION_HIGH','precision highp float;','#else','precision mediump float;','#endif',
      'uniform vec2 r;uniform float t;uniform vec2 m;',
      'float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}',
      'float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);',
      ' return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y);}',
      'void main(){',
      ' vec2 uv=gl_FragCoord.xy/r;float as=r.x/r.y;vec2 p=vec2(uv.x*as,uv.y);',
      /* 光の筋：右上から左下へ。ゆっくり揺らぐ */
      ' float a=p.x*.62+p.y;',
      ' float s=n(vec2(a*2.6+t*.045,t*.02))*n(vec2(a*6.3-t*.03,4.7));',
      ' s=smoothstep(.2,.62,s)*smoothstep(.05,.95,uv.y)*.46;',
      /* 光の玉：金色。ゆっくり漂い、明滅する */
      ' float b=0.;',
      ' for(int i=0;i<9;i++){float fi=float(i);',
      '  vec2 c=vec2(h(vec2(fi,1.3))*as,h(vec2(fi,2.7)));',
      '  c+=vec2(sin(t*.06+fi*1.7),cos(t*.045+fi*2.3))*.13;',
      '  float rad=.05+.10*h(vec2(fi,3.1));',
      '  b+=(1.-smoothstep(rad*.5,rad,length(p-c)))*(.14+.08*sin(t*.35+fi*1.3));}',
      /* 指やマウスの近くが、ほんのり明るくなる */
      ' float g=(1.-smoothstep(0.,.45,length((uv-m)*vec2(as,1.))))*.12;',
      ' vec3 white=vec3(1.,.98,.93),gold=vec3(.93,.76,.42);',
      ' float al=clamp(s+b+g,0.,.6);',
      ' vec3 col=(white*s+gold*(b+g))/max(s+b+g,.0001);',
      ' gl_FragColor=vec4(col*al,al);}'
    ].join('\n');
    function sh(type,src){var o=gl.createShader(type);gl.shaderSource(o,src);gl.compileShader(o);return gl.getShaderParameter(o,gl.COMPILE_STATUS)?o:null;}
    var v=sh(gl.VERTEX_SHADER,VS),f=sh(gl.FRAGMENT_SHADER,FS);
    if(!v||!f)return;
    var pr=gl.createProgram();gl.attachShader(pr,v);gl.attachShader(pr,f);gl.linkProgram(pr);
    if(!gl.getProgramParameter(pr,gl.LINK_STATUS))return;
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    var loc=gl.getAttribLocation(pr,'p');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
    var uR=gl.getUniformLocation(pr,'r'),uT=gl.getUniformLocation(pr,'t'),uM=gl.getUniformLocation(pr,'m');
    var mx=.6,my=.6,tx=.6,ty=.6,on=false,raf=0,last=0,lost=false;
    function size(){
      var w=Math.max(2,Math.round(cv.clientWidth/3)),h=Math.max(2,Math.round(cv.clientHeight/3));
      if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h;gl.viewport(0,0,w,h);}
    }
    function frame(now){
      raf=0;
      if(!on||lost)return;
      raf=requestAnimationFrame(frame);
      if(now-last<32)return;            /* 1秒に約30コマで足りる */
      last=now;size();
      mx+=(tx-mx)*.04;my+=(ty-my)*.04;
      gl.uniform2f(uR,cv.width,cv.height);gl.uniform1f(uT,(now/1000)%600);gl.uniform2f(uM,mx,my);
      gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    }
    function set(v){on=v&&!d.hidden;if(on&&!raf)raf=requestAnimationFrame(frame);}
    var vis=true;
    if('IntersectionObserver' in window){
      new IntersectionObserver(function(es){vis=es[0].isIntersecting;set(vis);},{threshold:.02}).observe(cv);
    }
    d.addEventListener('visibilitychange',function(){set(vis);});
    cv.addEventListener('webglcontextlost',function(e){e.preventDefault();lost=true;cv.style.display='none';});
    var hero=cv.closest('.hero');
    hero.addEventListener('pointermove',function(e){
      var r=cv.getBoundingClientRect();
      tx=(e.clientX-r.left)/r.width;ty=1-(e.clientY-r.top)/r.height;
    },{passive:true});
    cv.classList.add('is-on');
    set(true);
  })();
})();

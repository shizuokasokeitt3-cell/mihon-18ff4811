/* ジェイネット 最初の画面：線路を前へ進む映像の「高品質版」（2026-12-03）
   構図・動き・開幕は、これまでの映像（jaynet_light.js の Scene）と同じ。描き方だけを WebGL2 に替えてある。
   - 砕石：凹凸のある石を1粒ずつ立体に見せ（視差）、石どうしの影を落とす
   - 枕木：コンクリートの面・欠け・錆の染み。レールの影が落ちる
   - レール：断面の形を持つ立体。頭の磨かれた面に、行く手の空の明るみが映り込む
   - 空気：距離でかすむ霧、行く手の光のにじみ、手前のぼけ、細かな粒子
   外部の部品は使っていない。
   WebGL2 が使えない・描画に失敗した・画面が出なかった端末では、これまでの映像（2D）に自動で切り替える。
   検査用：?gl=0 でこれまでの映像、?gl=1 で高品質版を強制。 */
(function () {
  'use strict';
  var win = window, doc = document;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function smooth(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function easeIO(t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function easeOut(t) { return 1 - Math.pow(1 - t, 4); }
  function rnd(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var r = Math.imul(seed ^ seed >>> 15, 1 | seed); r = r + Math.imul(r ^ r >>> 7, 61 | r) ^ r; return ((r ^ r >>> 14) >>> 0) / 4294967296; }; }

  /* ---------- シェーダー（共通部分） ---------- */
  var HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\n';
  var COMMON = [
    'uniform vec2 uRes;',      /* 描く画素数 */
    'uniform vec4 uCam;',      /* 消失点x, 地平線y, 焦点距離(px), 視点の高さ(m) */
    'uniform vec4 uMot;',      /* 線路の曲がり, 進んだ距離(m), 時刻(s), 行く手の明るみの方位(tan) */
    'uniform vec4 uOpt;',      /* 複線か(1/0), 縦長か(1/0), 霧の距離(m), 品質(0〜1) */
    'const float SP=.62, SLW=.24, SLT=.05, RC=.5685, TX=4.6, FAR=240.;',
    'const vec3 LDIR=vec3(.4706,.2303,.8518);',   /* 朝の光：行く手のやや右、低い位置から */
    'vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }',
    'vec3 enc(vec3 c){ c=max(c,0.); vec3 s=.8+.2*(1.-exp(-(c-.8)/.2)); c=mix(c,s,step(.8,c)); return pow(c, vec3(1./2.2)); }',
    'float hash1(float n){ return fract(sin(n*127.1+311.7)*43758.5453); }',
    /* 空：上は淡い灰青、地平線へ向かって温かい白。行く手に朝の光のにじみ。a=(方位, 仰角) どちらも tan */
    'vec3 skyCol(vec2 a){',
    '  float e=max(a.y,0.);',
    '  vec3 top=lin(vec3(.776,.827,.875)), mid=lin(vec3(.867,.898,.922)), hor=lin(vec3(.957,.941,.902));',
    '  vec3 c=mix(hor,mid,smoothstep(0.,.11,e));',
    '  c=mix(c,top,smoothstep(.09,.27,e));',
    '  float d=length(vec2(a.x*.55,(a.y-.012)*1.25));',
    '  c+=vec3(1.,.80,.50)*(.20*exp(-d*7.5)+.075*exp(-d*2.2));',
    '  return c;',
    '}',
    'float fogAmt(float z){ return 1.-exp(-pow(z/uOpt.z,1.25)); }',
    'vec3 fogCol(float ax){ return skyCol(vec2(ax,0.)); }',
    /* 立体の点を画面へ（線路の曲がり込み） */
    'vec2 scr(vec3 p){ return vec2(uCam.x+(p.x+uMot.x*p.z*p.z)*uCam.z/p.z, uCam.y+(uCam.w-p.y)*uCam.z/p.z); }',
    'vec4 clip(vec2 s, float z){ return vec4((s.x/uRes.x*2.-1.)*z, (1.-s.y/uRes.y*2.)*z, (1.-1./z)*z, z); }',
    ''
  ].join('\n');

  var VS_FULL = HEAD + 'in vec2 aP; out vec2 vUv; void main(){ vUv=aP*.5+.5; gl_Position=vec4(aP,0.,1.); }';

  /* ---------- 砕石の模様（高さ・石ごとの色の差）を1回だけ作る ---------- */
  var FS_BAL = HEAD + [
    'uniform float uSize; out vec4 o;',
    'vec2 h2(vec2 p){ return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453); }',
    'float h1(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453); }',
    'vec4 stones(vec2 uv, float N, float seed){',
    '  vec2 g=uv*N, ip=floor(g), fp=fract(g);',
    '  float f1=9., f2=9.; vec2 c1=vec2(0.), r1=vec2(0.);',
    '  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){',
    '    vec2 ofs=vec2(float(i),float(j)); vec2 cell=mod(ip+ofs,N)+seed;',
    '    vec2 r=ofs+.12+.76*h2(cell)-fp; float d=dot(r,r);',
    '    if(d<f1){ f2=f1; f1=d; c1=cell; r1=r; } else if(d<f2){ f2=d; }',
    '  }',
    '  f1=sqrt(f1); f2=sqrt(f2);',
    '  float edge=f2-f1, rr=h1(c1+7.);',
    '  float hgt=smoothstep(0.,.16,edge)*(.5+.5*rr);',          /* 角のある割り石：平たい面と、はっきりした縁 */
    '  vec2 td=h2(c1+3.)-.5;',
    '  hgt+=dot(-r1,td)*.7*smoothstep(.02,.2,edge);',           /* 面の傾き */
    '  return vec4(clamp(hgt,0.,1.), rr, h1(c1+11.), edge);',
    '}',
    'void main(){',
    '  vec2 uv=gl_FragCoord.xy/uSize;',
    '  vec4 a=stones(uv,46.,0.), b=stones(uv,74.,31.);',
    '  float hb=b.x*.6;',
    '  float h=max(a.x,hb);',
    '  vec2 idb=a.x>=hb ? a.yz : b.yz;',
    '  o=vec4(h, idb.x, idb.y, 1.);',
    '}'
  ].join('\n');

  /* ---------- 空と地面（砕石・枕木） ---------- */
  var FS_GROUND = HEAD + COMMON + [
    'uniform sampler2D uBal, uNoise;',
    'uniform vec2 uTex;',      /* 模様の1辺の長さ(m), 模様の画素数 */
    'uniform vec2 uStep;',     /* 視差の段数, 影の段数 */
    'out vec4 o;',
    'float gDy;',
    'vec3 P(float h){ float z=(uCam.w-h)*uCam.z/gDy; return vec3((gl_FragCoord.x-uCam.x)*z/uCam.z-uMot.x*z*z, h, z); }',
    'float trackX(float x){ return (uOpt.x>.5 && x>TX*.5) ? TX : 0.; }',
    'float sleeperD(vec2 q, out float sid, out float lx){',
    '  float x0=trackX(q.x); float k=floor(q.y/SP); sid=k+x0*7.;',
    '  float h2=hash1(sid+71.3), h3=hash1(sid+133.7);',
    '  lx=abs(q.x-x0-(h3-.5)*.04);',
    '  float dx=lx-(1.+(h2-.5)*.04);',
    '  float dz=abs(q.y-(k*SP+.5*SLW))-.5*SLW;',
    '  return max(dx,dz);',
    '}',
    'float gFade, gLod;',
    'float bedK(float x){ float d=min(abs(x), uOpt.x>.5 ? abs(x-TX) : 9.); return smoothstep(2.15,1.7,d); }',
    'float height(vec2 q){',
    '  float sid, lx; float sd=sleeperD(q,sid,lx);',
    '  float hb=(-.034+.058*textureLod(uBal,q/uTex.x,gLod).r)*mix(.55,1.,bedK(q.x));',
    '  float hs=SLT-.02*smoothstep(-.016,0.,sd);',
    '  return (sd<0. ? hs : hb)*gFade;',
    '}',
    'float railShadow(vec3 p){',
    '  float k=LDIR.x/LDIR.y; float xa=p.x+k*(SLT-p.y), xb=p.x+k*(SLT+.153-p.y); float s=1.;',
    '  for(int i=0;i<4;i++){',
    '    if(i>1 && uOpt.x<.5) break;',
    '    float xr=(i<2?0.:TX)+((i==0||i==2)?-RC:RC);',
    '    float ov=smoothstep(-.02,.02,xb-(xr-.034))*smoothstep(-.02,.02,(xr+.034)-xa);',
    '    s=min(s,1.-ov);',
    '  }',
    '  return s;',
    '}',
    'float railDist(float x){ float d=min(abs(x+RC),abs(x-RC)); if(uOpt.x>.5) d=min(d,min(abs(x-TX+RC),abs(x-TX-RC))); return d; }',
    'void main(){',
    '  float X=gl_FragCoord.x, Y=uRes.y-gl_FragCoord.y;',
    '  gDy=Y-uCam.y;',
    '  vec2 a=vec2((X-uCam.x)/uCam.z-uMot.w, -gDy/uCam.z);',
    '  if(gDy<.6){',
    /* 空：薄い雲、遠くの影 */
    '    vec3 c=skyCol(a);',
    '    float e=max(a.y,0.);',
    '    vec2 cu=vec2(a.x+uMot.w,1.)/(e+.09)*.11+vec2(uMot.z*.0016,0.);',
    '    float n=texture(uNoise,cu*vec2(.5,1.6)).r*.6+texture(uNoise,cu*vec2(1.3,3.7)+.31).g*.4;',
    '    float cl=smoothstep(.5,.78,n)*smoothstep(.015,.14,e);',
    '    vec3 cc=mix(vec3(1.02,.95,.84),vec3(.86,.89,.93),smoothstep(0.,.3,e));',
    '    c=mix(c,cc,cl*.28);',
    '    float az=a.x+uMot.w;',
    '    float sk=.004+.013*texture(uNoise,vec2(az*.9,.37)).r+.006*step(.62,texture(uNoise,vec2(az*3.1,.71)).g);',
    '    float sil=smoothstep(sk,sk-.0035,e);',
    '    c=mix(c,fogCol(a.x)*vec3(.84,.86,.90),sil*.34);',
    '    float d=length(vec2(a.x*.55,(a.y-.012)*1.25));',
    '    o=vec4(enc(c), clamp(.42*exp(-d*11.),0.,1.));',
    '    return;',
    '  }',
    '  float cf=uCam.w*uCam.z; float zc=cf/gDy;',
    '  float fx=zc/uCam.z, fz=zc*zc/cf;',                         /* 1画素が地面で占める幅と奥行き(m) */
    '  gLod=max(0., log2(max(sqrt(fx*fz)*uTex.y/uTex.x,1e-4))-.35);',
    '  gFade=1.-smoothstep(12.,26.,zc);',
    '  float d0=uMot.y;',
    '  vec3 p=P(0.);',
    '  if(gFade>.001){',
    '    int n=int(mix(uStep.x,5.,smoothstep(2.,24.,zc)));',
    '    float hT=.054*gFade, hB=-.036*gFade, st=(hT-hB)/float(n);',
    '    float hp=hT; vec3 pp=P(hT); float dp=hp-height(pp.xz+vec2(0.,d0)); p=P(hB);',
    '    for(int i=1;i<=n;i++){',
    '      float hc=hT-st*float(i); vec3 pc=P(hc); float dc=hc-height(pc.xz+vec2(0.,d0));',
    '      if(dc<0.){ float t=dp/(dp-dc); p=P(mix(hp,hc,t)); break; }',
    '      hp=hc; dp=dc;',
    '    }',
    '  }',
    '  vec2 q=p.xz+vec2(0.,d0);',
    /* 向き（凹凸から） */
    '  float e1=max(.0035, 1.4*fx);',
    '  float hx=height(q-vec2(e1,0.))-height(q+vec2(e1,0.));',
    '  float hz=height(q-vec2(0.,e1))-height(q+vec2(0.,e1));',
    '  vec3 N=normalize(vec3(hx,2.*e1,hz));',
    '  float farK=smoothstep(.10,.42,fz);',
    '  N=normalize(mix(N,vec3(0.,1.,0.),farK*.85));',
    /* 石どうし・枕木の影（光の来る方へたどる） */
    '  float sh=1.;',
    '  if(zc<20.){',
    '    int ns=int(uStep.y);',
    '    for(int i=1;i<=ns;i++){',
    '      float s=.022*float(i)*(1.+.3*float(i));',
    '      vec3 r=vec3(q.x,p.y,q.y)+LDIR*s;',
    '      float hh=height(r.xz);',
    '      sh=min(sh, clamp(1.-(hh-r.y)/(.22*s+.004),0.,1.));',
    '    }',
    '    sh=mix(sh,1.,smoothstep(12.,20.,zc));',
    '  }',
    '  float rsh=railShadow(p);',
    /* 色 */
    '  vec4 bt=textureLod(uBal,q/uTex.x,gLod);',
    '  float bed=bedK(q.x);',
    '  vec3 alb=mix(vec3(.235,.225,.21),vec3(.47,.455,.43),bt.g);',
    '  alb=mix(alb,vec3(.36,.27,.21),smoothstep(.74,.96,bt.b)*.75);',
    '  float mac=texture(uNoise,q*.031).r, mac2=texture(uNoise,q*.007+.4).g;',
    '  alb*=.84+.2*mac+.14*mac2;',
    '  alb=mix(alb*vec3(.86,.83,.79),alb,bed);',
    '  float rd=railDist(q.x);',
    '  alb=mix(alb,alb*vec3(.80,.66,.55),.5*exp(-rd*rd/.14)*bed);',     /* レールの近くは鉄の粉で茶色がかる */
    '  float ao=mix(.26,1.,smoothstep(0.,.8,bt.r));',
    '  ao=mix(ao,.8,farK);',
    /* 枕木 */
    '  float sid, lx; float sd=sleeperD(q,sid,lx);',
    '  float inX=step(lx,1.02);',
    '  float za=q.y-.5*fz, zb=q.y+.5*fz;',
    '  float Ia=floor(za/SP)*SLW+min(za-floor(za/SP)*SP,SLW), Ib=floor(zb/SP)*SLW+min(zb-floor(zb/SP)*SP,SLW);',
    '  float cov=clamp((Ib-Ia)/max(fz,1e-4),0.,1.);',
    '  float sm=mix(step(sd,0.), inX*cov, smoothstep(.04,.16,fz));',
    '  float g1=texture(uNoise,q*vec2(2.3,7.1)).g, g2=texture(uNoise,q*19.).b, g3=texture(uNoise,q*vec2(.9,31.)).r;',
    '  vec3 sa=vec3(.565,.555,.53)*(.9+.2*hash1(sid+5.));',
    '  sa*=.86+.2*g1; sa*=.93+.14*g2; sa*=.95+.1*g3;',
    '  float seat=smoothstep(.24,.05,abs(lx-RC));',
    '  sa=mix(sa,vec3(.43,.30,.20),.55*seat*(.45+.55*g1));',             /* レールの下の錆の染み */
    '  sa*=mix(.78,1.,smoothstep(1.02,.84,lx));',                       /* 端の汚れ */
    '  sa+=.05*smoothstep(-.02,-.002,sd)*(1.-farK);',                    /* 角の擦れ */
    '  float sao=mix(1.,.9,farK);',
    '  alb=mix(alb,sa,sm); ao=mix(ao,sao,sm);',
    '  ao*=mix(.5,1.,smoothstep(.055,.15,rd));',                        /* レールの足もとの暗がり */
    /* 光 */
    '  vec3 V=normalize(vec3(-p.x,uCam.w-p.y,-p.z));',
    '  float ndl=max(dot(N,LDIR),0.);',
    '  vec3 amb=mix(vec3(.40,.38,.36),vec3(.66,.71,.80),.5+.5*N.y)*ao;',
    '  vec3 sun=vec3(1.30,1.04,.74)*1.9*ndl*sh*rsh;',
    '  vec3 c=alb*(amb+sun);',
    '  vec3 Hh=normalize(LDIR+V);',
    '  float sp=pow(max(dot(N,Hh),0.),48.)*sh*rsh*(1.-farK);',
    '  c+=vec3(1.,.9,.74)*sp*mix(.22,.10,sm);',
    '  float fg=fogAmt(zc);',
    '  c=mix(c,fogCol(a.x)*vec3(.80,.815,.84),fg);',
    '  o=vec4(enc(c), clamp(sp*.5*(1.-fg),0.,1.));',
    '}'
  ].join('\n');

  /* ---------- レール ---------- */
  var VS_RAIL = HEAD + COMMON + [
    'in vec4 aPos; in vec2 aNrm; uniform float uX0;',
    'out vec3 vP; out vec2 vN; out float vLx; out float vTh;',
    'void main(){',
    '  float z=aPos.z; float wpx=.065*uCam.z/z; float sc=max(1.,1.5/wpx);',
    '  vec3 p=vec3(uX0+aPos.x*sc, SLT+.004+aPos.y, z);',
    '  vP=p; vN=aNrm; vLx=aPos.x; vTh=min(1.,wpx/1.5);',
    '  gl_Position=clip(scr(p),z);',
    '}'
  ].join('\n');
  var FS_RAIL = HEAD + COMMON + [
    'uniform sampler2D uNoise; in vec3 vP; in vec2 vN; in float vLx; in float vTh; out vec4 o;',
    'void main(){',
    '  vec3 N=normalize(vec3(vN,0.));',
    '  vec3 V=normalize(vec3(-vP.x,uCam.w-vP.y,-vP.z));',
    '  vec3 R=reflect(-V,N);',
    '  vec3 env=skyCol(vec2(R.x/max(R.z,.05)-uMot.w, R.y/max(R.z,.05)));',
    '  env=mix(vec3(.30,.29,.28),env,smoothstep(-.25,.02,R.y));',
    '  env=mix(vec3(.62,.66,.72),env,smoothstep(-.1,.25,R.z));',
    '  float zw=vP.z+uMot.y;',
    '  float top=smoothstep(.55,.95,N.y)*step(.1,vP.y-SLT);',
    '  float band=top*smoothstep(.031,.020,abs(vLx));',
    '  float scr1=texture(uNoise,vec2(vLx*26.,zw*.45)).r, n2=texture(uNoise,vec2(vLx*9.+vP.y*14.,zw*1.7)).g;',
    '  float fres=pow(1.-max(dot(N,V),0.),5.);',
    '  vec3 metal=env*mix(vec3(.66,.67,.69),vec3(1.),fres)*(.86+.24*scr1);',
    '  vec3 rust=mix(vec3(.17,.125,.095),vec3(.25,.185,.14),n2);',
    '  float ao=mix(.5,1.,smoothstep(.0,.11,vP.y-SLT));',
    '  vec3 amb=mix(vec3(.46,.43,.40),vec3(.80,.85,.93),.5+.5*N.y)*ao;',
    '  vec3 dif=rust*(amb+vec3(1.30,1.04,.74)*1.9*max(dot(N,LDIR),0.));',
    '  dif+=env*fres*.25*ao;',
    '  vec3 c=mix(dif,metal,band*.94+(1.-band)*top*.3);',
    '  c=mix(c,metal,(1.-vTh)*.8);',                               /* 遠くで細い線になったレールは、光る線として残す */
    '  float fg=fogAmt(vP.z);',
    '  float ax=(gl_FragCoord.x-uCam.x)/uCam.z-uMot.w;',
    '  float gl2=max(band,1.-vTh);',
    '  c=mix(c,fogCol(ax)*vec3(.80,.815,.84),fg*mix(.86,.22,gl2));',
    '  c=mix(c,max(c,metal*1.06),gl2*smoothstep(30.,120.,vP.z)*.7);',
    '  float lum=dot(metal,vec3(.3,.6,.1));',
    '  o=vec4(enc(c), clamp(max(band,1.-vTh)*smoothstep(.8,1.25,lum)*.8,0.,1.));',
    '}'
  ].join('\n');

  /* ---------- 締結装置（レールを枕木に留める金具） ---------- */
  var VS_FAST = HEAD + COMMON + [
    'in vec3 aPos; in vec3 aNrm; in float aCol; in vec3 aInst;',   /* aInst: レールの中心x, 内外(±1), 何本目の枕木か */
    'out vec3 vP; out vec3 vN; out float vCol; out float vA;',
    'void main(){',
    '  float base=floor(uMot.y/SP);',
    '  float z=(base+aInst.z)*SP+.5*SLW-uMot.y;',
    '  float k=smoothstep(27.,20.,z)*step(.7,z);',
    '  vec3 p=vec3(aInst.x+aInst.y*.092+aPos.x*aInst.y*k, SLT+aPos.y*k, z+aPos.z*k);',
    '  vP=p; vN=vec3(aNrm.x*aInst.y,aNrm.y,aNrm.z); vCol=aCol; vA=k;',
    '  float zz=max(p.z,.4);',
    '  gl_Position=k>.001 ? clip(scr(vec3(p.xy,zz)),zz) : vec4(2.,2.,2.,1.);',
    '}'
  ].join('\n');
  var FS_FAST = HEAD + COMMON + [
    'in vec3 vP; in vec3 vN; in float vCol; in float vA; out vec4 o;',
    'void main(){',
    '  vec3 N=normalize(vN);',
    '  vec3 alb=mix(vec3(.17,.155,.145),vec3(.42,.40,.38),vCol);',
    '  vec3 amb=mix(vec3(.46,.43,.40),vec3(.80,.85,.93),.5+.5*N.y)*.8;',
    '  vec3 c=alb*(amb+vec3(1.30,1.04,.74)*1.9*max(dot(N,LDIR),0.));',
    '  vec3 V=normalize(vec3(-vP.x,uCam.w-vP.y,-vP.z));',
    '  c+=vec3(1.,.92,.8)*pow(max(dot(N,normalize(LDIR+V)),0.),30.)*.25;',
    '  float ax=(gl_FragCoord.x-uCam.x)/uCam.z-uMot.w;',
    '  c=mix(c,fogCol(ax)*vec3(.80,.815,.84),fogAmt(vP.z));',
    '  o=vec4(enc(c),0.);',
    '}'
  ].join('\n');

  /* ---------- 細い部材（架線柱・架線・信号の柱）：画面に正対する帯で描く ---------- */
  var VS_RIB = HEAD + COMMON + [
    'in vec3 aA; in vec3 aB; in vec4 aC; in float aI;',            /* aC: 端(0/1), 側(±1), 太さ(m), 種類 */
    'uniform vec4 uRib;',                                          /* 間隔(m), 位相(m), 足す距離(m), 最小の太さ(px) */
    'out float vV; out float vZ; out float vA; out float vK;',
    'void main(){',
    '  float zi=aI*uRib.x-mod(uMot.y+uRib.y,uRib.x)+uRib.z;',
    '  vec3 A=aA+vec3(0.,0.,zi), B=aB+vec3(0.,0.,zi);',
    '  float zr=mix(A.z,B.z,aC.x);',
    '  A.z=max(A.z,.8); B.z=max(B.z,.8);',
    '  vec2 sa=scr(A), sb=scr(B); vec2 d=sb-sa; float l=length(d); d=l>1e-3 ? d/l : vec2(0.,1.); vec2 n=vec2(-d.y,d.x);',
    '  float z=mix(A.z,B.z,aC.x); vec2 s=mix(sa,sb,aC.x);',
    '  float hw=.5*aC.z*uCam.z/z; float k=min(1.,hw/uRib.w); hw=max(hw,uRib.w);',
    '  s+=n*aC.y*hw;',
    '  float al;',
    '  if(aC.w<.5) al=smoothstep(14.,26.,zr)*smoothstep(FAR,FAR-60.,zr);',
    '  else if(aC.w<1.5) al=smoothstep(40.,92.,zr)*smoothstep(FAR,FAR-60.,zr)*.8;',
    '  else al=smoothstep(14.,28.,zr)*smoothstep(125.,100.,zr);',
    '  vA=al*k; vV=aC.y; vZ=z; vK=aC.w;',
    '  gl_Position=al>.002 ? clip(s,z) : vec4(2.,2.,2.,1.);',
    '}'
  ].join('\n');
  var FS_RIB = HEAD + COMMON + [
    'in float vV; in float vZ; in float vA; in float vK; out vec4 o;',
    'void main(){',
    '  vec3 base=vK<.5 ? vec3(.115,.125,.14) : (vK<1.5 ? vec3(.13,.14,.155) : (vK<2.5 ? vec3(.13,.135,.14) : vec3(.022,.026,.03)));',
    '  float cyl=.72+.28*(1.-vV*vV);',
    '  vec3 c=base*cyl*vec3(.82,.86,.93)*1.6;',
    '  c+=vec3(1.,.82,.58)*smoothstep(.2,1.,vV)*.11*step(vK,2.5);',      /* 朝の光が当たる側の縁 */
    '  float ax=(gl_FragCoord.x-uCam.x)/uCam.z-uMot.w;',
    '  c=mix(c,fogCol(ax),fogAmt(vZ)*.74);',
    '  o=vec4(enc(c),vA);',
    '}'
  ].join('\n');

  /* ---------- 光の点（信号の灯り・遠くの灯り・空気中の粒子） ---------- */
  var VS_SPR = HEAD + [
    'in vec2 aP; in vec4 aS; in vec4 aCol; in float aHard; uniform vec2 uRes;',
    'out vec2 vUv; out vec4 vC; out float vH; out float vAl;',
    'void main(){ vUv=aP; vC=aCol; vH=aHard; vAl=aS.w; vec2 s=aS.xy+aP*aS.z; gl_Position=vec4(s.x/uRes.x*2.-1.,1.-s.y/uRes.y*2.,0.,1.); }'
  ].join('\n');
  var FS_SPR = HEAD + [
    'in vec2 vUv; in vec4 vC; in float vH; in float vAl; out vec4 o;',
    'void main(){ float d=length(vUv); float g=mix(exp(-d*d*5.)*(1.-smoothstep(.8,1.,d)), 1.-smoothstep(.72,1.,d), vH); float a=g*vAl; o=vec4(vC.rgb*a, vC.a*a); }'
  ].join('\n');

  /* ---------- 仕上げ ---------- */
  var FS_EXT = HEAD + 'uniform sampler2D uT; uniform vec2 uPx; uniform float uMode; in vec2 vUv; out vec4 o;\n' +
    'vec4 tap(vec2 d){ vec4 c=texture(uT,vUv+d*uPx); return uMode>.5 ? vec4(c.rgb*c.a,1.) : vec4(c.rgb,1.); }\n' +
    'void main(){ o=(tap(vec2(-1.,-1.))+tap(vec2(1.,-1.))+tap(vec2(-1.,1.))+tap(vec2(1.,1.)))*.25; }';
  var FS_DOWN = HEAD + 'uniform sampler2D uT; uniform vec2 uPx; in vec2 vUv; out vec4 o;\n' +
    'void main(){ vec4 c=texture(uT,vUv)*4.; c+=texture(uT,vUv+vec2(-2.,-2.)*uPx)+texture(uT,vUv+vec2(2.,-2.)*uPx)+texture(uT,vUv+vec2(-2.,2.)*uPx)+texture(uT,vUv+vec2(2.,2.)*uPx);\n' +
    ' c+=(texture(uT,vUv+vec2(-2.,0.)*uPx)+texture(uT,vUv+vec2(2.,0.)*uPx)+texture(uT,vUv+vec2(0.,-2.)*uPx)+texture(uT,vUv+vec2(0.,2.)*uPx))*2.; o=c/16.; }';
  var FS_COMP = HEAD + [
    'uniform sampler2D uT, uD1, uD2, uB1, uB2, uB3, uB4;',
    'uniform vec2 uRes; uniform vec4 uIn; uniform vec4 uLn; uniform vec4 uLv; uniform float uTime;',   /* uIn: 幕の濃さ, 線の濃さ, 線の太さ(px), 縦長か */
    'in vec2 vUv; out vec4 o;',
    'float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa=p-a, ba=b-a; float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-4),0.,1.); return length(pa-ba*h); }',
    'void main(){',
    '  vec3 c=texture(uT,vUv).rgb;',
    '  float yv=1.-vUv.y;',
    '  float coc=smoothstep(.70,1.,yv);',                                  /* 手前のぼけ（ピントは奥） */
    '  vec3 bl=mix(texture(uD1,vUv).rgb,texture(uD2,vUv).rgb,coc);',
    '  c=mix(c,bl,coc*.82);',
    '  vec3 bloom=texture(uB1,vUv).rgb*.30+texture(uB2,vUv).rgb*.34+texture(uB3,vUv).rgb*.30+texture(uB4,vUv).rgb*.26;',
    '  c+=bloom*.40;',
    '  c=mix(c,c*c*(3.-2.*c),.22);',
    '  float gr=fract(sin(dot(gl_FragCoord.xy+fract(uTime)*61.,vec2(12.9898,78.233)))*43758.5453)-.5;',
    '  c+=gr*.014;',
    '  if(uIn.x>.001 || uIn.y>.001){',
    '    c=mix(c,vec3(.902,.918,.933),uIn.x);',
    '    vec2 p=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);',
    '    float d=min(sdSeg(p,uLv.xy,uLn.xy),sdSeg(p,uLv.xy,uLn.zw));',
    '    float core=1.-smoothstep(uIn.z*.5-.6,uIn.z*.5+.6,d);',
    '    float glow=exp(-d*d/(uIn.z*uIn.z*40.))*.55;',
    '    c=mix(c,vec3(.878,.643,0.),clamp(core,0.,1.)*uIn.y);',
    '    c+=vec3(.95,.71,0.)*glow*uIn.y*.5;',
    '  }',
    '  o=vec4(c,1.);',
    '}'
  ].join('\n');

  /* ====================================================================== */
  function SceneGL(cv) {
    var gl = null;
    try { gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false }); } catch (e) { gl = null; }
    if (!gl) return null;
    var lost = false, onFail = null;
    cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); lost = true; if (onFail) onFail('lost'); });

    /* 寸法（m）。これまでの映像と同じ値 */
    var HALF = .5335, RW = .07, SP = .62, FAR = 240, GS = 42, SS = 230, SPEED = 3.0, TXc = 4.6;
    var W = 0, H = 0, dpr = 1, cssW = 0, cssH = 0, portrait = false, small = false;
    var vx0 = 0, hy0 = 0, vx = 0, hy = 0, f = 1, camH = 1.2, zN = 3, want = 100, kc = 0;
    var xL = -2.75, xR = 6.65, sigX = -2.2;
    var lights = [], motes = [];
    var t = 14, dist = 31, since = 99, intro = 1, withIntro = false, INTRO = 1.5;
    var running = false, visible = true, raf = 0, last = 0, t0 = 0;
    var qual = 1, fN = 0, fSum = 0, tier = 2, checked = false, geoPortrait = null;

    function sh(type, src) {
      var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
      return s;
    }
    function prog(vs, fs, attrs) {
      var p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
      (attrs || ['aP']).forEach(function (a, i) { gl.bindAttribLocation(p, i, a); });
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
      var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS), i;
      for (i = 0; i < n; i++) { var inf = gl.getActiveUniform(p, i); u[inf.name] = gl.getUniformLocation(p, inf.name); }
      return { p: p, u: u };
    }

    var pBal = prog(VS_FULL, FS_BAL), pGround = prog(VS_FULL, FS_GROUND);
    var pRail = prog(VS_RAIL, FS_RAIL, ['aPos', 'aNrm']);
    var pFast = prog(VS_FAST, FS_FAST, ['aPos', 'aNrm', 'aCol', 'aInst']);
    var pRib = prog(VS_RIB, FS_RIB, ['aA', 'aB', 'aC', 'aI']);
    var pSpr = prog(VS_SPR, FS_SPR, ['aP', 'aS', 'aCol', 'aHard']);
    var pExt = prog(VS_FULL, FS_EXT), pDown = prog(VS_FULL, FS_DOWN), pComp = prog(VS_FULL, FS_COMP);

    function buf(data, usage) { var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage || gl.STATIC_DRAW); return b; }
    function attr(i, size, stride, off, div) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride * 4, off * 4); gl.vertexAttribDivisor(i, div || 0); }

    /* 画面いっぱいの三角形 */
    var vaoFull = gl.createVertexArray(); gl.bindVertexArray(vaoFull);
    buf(new Float32Array([-1, -1, 3, -1, -1, 3])); attr(0, 2, 2, 0);

    /* レール：断面の形を奥へ押し出す */
    var railN = 0, vaoRail = gl.createVertexArray();
    (function () {
      var pr = [[.0635, 0], [.0635, .012], [.02, .028], [.009, .04], [.009, .105], [.0325, .118], [.0325, .146], [.026, .153], [-.026, .153], [-.0325, .146], [-.0325, .118], [-.009, .105], [-.009, .04], [-.02, .028], [-.0635, .012], [-.0635, 0]];
      var zs = [], n = 72, a = .8, i, e, v = [];
      for (i = 0; i <= n; i++) zs.push(a * Math.pow(FAR / a, i / n));
      for (e = 0; e < pr.length - 1; e++) {
        var p0 = pr[e], p1 = pr[e + 1], dx = p1[0] - p0[0], dy = p1[1] - p0[1], l = Math.sqrt(dx * dx + dy * dy), nx = dy / l, ny = -dx / l;
        for (i = 0; i < n; i++) {
          var z0 = zs[i], z1 = zs[i + 1];
          v.push(p0[0], p0[1], z0, 0, nx, ny, p1[0], p1[1], z0, 0, nx, ny, p1[0], p1[1], z1, 0, nx, ny,
                 p0[0], p0[1], z0, 0, nx, ny, p1[0], p1[1], z1, 0, nx, ny, p0[0], p0[1], z1, 0, nx, ny);
        }
      }
      railN = v.length / 6;
      gl.bindVertexArray(vaoRail); buf(new Float32Array(v)); attr(0, 4, 6, 0); attr(1, 2, 6, 4);
    })();

    /* 締結装置：台の板と、ばねの押さえ、ボルト（箱の組み合わせ） */
    var fastN = 0, fastInst = 0, vaoFast = gl.createVertexArray(), fastBuf = null;
    (function () {
      var v = [];
      function box(x0, x1, y0, y1, z0, z1, col) {
        var F = [[0, 1, 0, [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]],
                 [0, 0, -1, [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]],
                 [0, 0, 1, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
                 [-1, 0, 0, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]],
                 [1, 0, 0, [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]]];
        F.forEach(function (q) {
          [3, 4, 5, 3, 5, 6].forEach(function (k) { v.push(q[k][0], q[k][1], q[k][2], q[0], q[1], q[2], col); });
        });
      }
      box(-.058, .058, 0, .014, -.085, .085, 0);        /* 台の板 */
      box(-.050, .010, .014, .034, -.060, .060, .25);   /* 板ばね */
      box(-.058, -.030, .014, .048, -.024, .024, .55);  /* 押さえ */
      box(-.014, .014, .034, .066, -.014, .014, 1);     /* ボルトの頭 */
      fastN = v.length / 7;
      gl.bindVertexArray(vaoFast); buf(new Float32Array(v)); attr(0, 3, 7, 0); attr(1, 3, 7, 3); attr(2, 1, 7, 6);
      fastBuf = gl.createBuffer();
    })();
    function buildFast() {
      var inst = [], tr = portrait ? [0] : [0, TXc], rc = .5685, n = 46;
      tr.forEach(function (x0) {
        [-1, 1].forEach(function (s) { [-1, 1].forEach(function (io) { for (var i = 0; i < n; i++) inst.push(x0 + s * rc, io, i); }); });
      });
      fastInst = inst.length / 3;
      gl.bindVertexArray(vaoFast); gl.bindBuffer(gl.ARRAY_BUFFER, fastBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(inst), gl.STATIC_DRAW);
      attr(3, 3, 3, 0, 1);
    }

    /* 架線柱・架線・信号の柱 */
    var vaoGan = gl.createVertexArray(), ganN = 0, ganBuf = gl.createBuffer(), ganInst = null;
    var vaoSig = gl.createVertexArray(), sigN = 0, sigBuf = gl.createBuffer();
    function ribbons(segs) {
      var v = [];
      segs.forEach(function (s) {
        [[0, -1], [1, -1], [1, 1], [0, -1], [1, 1], [0, 1]].forEach(function (c) {
          v.push(s[0], s[1], s[2], s[3], s[4], s[5], c[0], c[1], s[6], s[7]);
        });
      });
      return new Float32Array(v);
    }
    function setupRib(vao, b, data, count) {
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      attr(0, 3, 10, 0); attr(1, 3, 10, 3); attr(2, 4, 10, 6);
      if (!ganInst) { ganInst = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ganInst); var a = []; for (var i = 0; i < 12; i++) a.push(i); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(a), gl.STATIC_DRAW); }
      gl.bindBuffer(gl.ARRAY_BUFFER, ganInst); attr(3, 1, 1, 0, 1);
      return data.length / 10;
    }
    function buildRibs() {
      var s = [], yT = 6.5, yB = 5.95, i, n = portrait ? 6 : 10, w = (xR - xL) / n, tr = portrait ? [0] : [0, TXc];
      /* 柱（H形鋼）と根もと */
      s.push([xL, 0, 0, xL, yT + .55, 0, .26, 0], [xR, 0, 0, xR, yT + .55, 0, .26, 0]);
      s.push([xL, 0, 0, xL, .5, 0, .42, 0], [xR, 0, 0, xR, .5, 0, .42, 0]);
      /* 梁（上下の弦と斜めの材） */
      s.push([xL, yT, 0, xR, yT, 0, .11, 0], [xL, yB, 0, xR, yB, 0, .11, 0]);
      for (i = 0; i < n; i++) s.push([xL + w * i, i % 2 ? yT : yB, 0, xL + w * (i + 1), i % 2 ? yB : yT, 0, .05, 0]);
      for (i = 1; i < n; i++) s.push([xL + w * i, yB, 0, xL + w * i, yT, 0, .035, 0]);
      tr.forEach(function (x0) {
        /* 下束・可動ブラケット・がいし */
        s.push([x0 + .55, yB, 0, x0 + .55, 5.02, 0, .07, 0]);
        s.push([x0 + .55, 5.86, 0, x0 - .12, 5.78, 0, .04, 0]);
        s.push([x0 + .55, 5.12, 0, x0 - .2, 5.3, 0, .04, 0]);
        s.push([x0 + .55, 5.12, 0, x0 - .12, 5.78, 0, .028, 0]);
        s.push([x0 + .5, 5.845, 0, x0 + .3, 5.82, 0, .10, 0], [x0 + .5, 5.135, 0, x0 + .3, 5.18, 0, .10, 0]);
        /* 架線：ちょう架線（たるむ）、トロリ線（まっすぐ）、ハンガー */
        var m = 10, k;
        for (k = 0; k < m; k++) {
          var u0 = k / m, u1 = (k + 1) / m;
          s.push([x0 - .12, 5.78 - .62 * 4 * u0 * (1 - u0) * .7, u0 * GS, x0 - .12, 5.78 - .62 * 4 * u1 * (1 - u1) * .7, u1 * GS, .016, 1]);
          s.push([x0 - .2, 5.3, u0 * GS, x0 - .2, 5.3, u1 * GS, .014, 1]);
        }
        for (k = 1; k < 8; k++) { var u = k / 8; s.push([x0 - .12, 5.78 - .62 * 4 * u * (1 - u) * .7, u * GS, x0 - .2, 5.3, u * GS, .009, 1]); }
      });
      /* 柱の上のき電線 */
      for (i = 0; i < 6; i++) { var a0 = i / 6, a1 = (i + 1) / 6; s.push([xL - .05, yT + .5 - .5 * 4 * a0 * (1 - a0), a0 * GS, xL - .05, yT + .5 - .5 * 4 * a1 * (1 - a1), a1 * GS, .02, 1]); }
      ganN = setupRib(vaoGan, ganBuf, ribbons(s));
      /* 信号：柱・はしご・灯りの箱とひさし */
      var g = [];
      g.push([sigX, 0, 0, sigX, 3.25, 0, .12, 2]);
      g.push([sigX, 0, 0, sigX, .35, 0, .26, 2]);
      g.push([sigX + .16, .4, 0, sigX + .16, 3.1, 0, .02, 2]);
      g.push([sigX, 3.2, 0, sigX, 4.32, 0, .44, 3]);
      g.push([sigX - .26, 3.2, 0, sigX + .26, 3.2, 0, .05, 3], [sigX - .26, 4.32, 0, sigX + .26, 4.32, 0, .05, 3]);
      sigN = setupRib(vaoSig, sigBuf, ribbons(g));
    }

    /* 光の点 */
    var vaoSpr = gl.createVertexArray(), sprBuf = null, sprData = new Float32Array(9 * 96), sprCount = 0;
    gl.bindVertexArray(vaoSpr);
    buf(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1])); attr(0, 2, 2, 0);
    sprBuf = buf(sprData, gl.DYNAMIC_DRAW); attr(1, 4, 9, 0, 1); attr(2, 4, 9, 4, 1); attr(3, 1, 9, 8, 1);
    function spr(X, Y, R, al, r, g, b, bloom, hard) {
      if (sprCount >= 96 || al <= .003) return;
      var o = sprCount++ * 9;
      sprData[o] = X; sprData[o + 1] = Y; sprData[o + 2] = R; sprData[o + 3] = al;
      sprData[o + 4] = r; sprData[o + 5] = g; sprData[o + 6] = b; sprData[o + 7] = bloom; sprData[o + 8] = hard;
    }

    /* 模様 */
    function tex(w, h, data, filterMin, repeat) {
      var tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data || null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filterMin || gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      return tx;
    }
    var tNoise = (function () {
      var n = 256, d = new Uint8Array(n * n * 4), R = rnd(90210), i;
      for (i = 0; i < d.length; i++) d[i] = R() * 256 | 0;
      var tx = tex(n, n, d, gl.LINEAR_MIPMAP_LINEAR, true); gl.generateMipmap(gl.TEXTURE_2D); return tx;
    })();
    var BAL = 1024, TILE = 2.4, tBal = null;
    function buildBal() {
      var mx = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 1024;
      BAL = (small || tier < 2 || mx < 2048) ? 1024 : 2048;
      if (tBal) gl.deleteTexture(tBal);
      tBal = tex(BAL, BAL, null, gl.LINEAR_MIPMAP_LINEAR, true);
      var fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tBal, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('fbo bal');
      gl.viewport(0, 0, BAL, BAL); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
      gl.useProgram(pBal.p); gl.uniform1f(pBal.u.uSize, BAL);
      gl.bindVertexArray(vaoFull); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb);
      gl.bindTexture(gl.TEXTURE_2D, tBal); gl.generateMipmap(gl.TEXTURE_2D);
      var an = gl.getExtension('EXT_texture_filter_anisotropic');
      if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1));
    }

    /* 描画先（多重標本で描く→ふつうの画像に移す→ぼかしの小さい画像） */
    var fbMS = null, rbC = null, rbD = null, fbT = null, tScene = null, chain = [];
    function target(w, h) {
      var tx = tex(w, h, null, gl.LINEAR, false), fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tx, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('fbo');
      return { t: tx, f: fb, w: w, h: h };
    }
    function buildTargets() {
      var i;
      if (fbMS) { gl.deleteFramebuffer(fbMS); gl.deleteRenderbuffer(rbC); gl.deleteRenderbuffer(rbD); gl.deleteFramebuffer(fbT.f); gl.deleteTexture(fbT.t); chain.forEach(function (c) { gl.deleteFramebuffer(c.f); gl.deleteTexture(c.t); }); }
      var ms = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0);
      fbMS = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbMS);
      rbC = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rbC); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, ms, gl.RGBA8, W, H);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rbC);
      rbD = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rbD); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, ms, gl.DEPTH_COMPONENT24, W, H);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rbD);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('fbo ms');
      fbT = target(W, H); tScene = fbT.t;
      chain = [];
      var w2 = Math.max(2, W >> 1), h2 = Math.max(2, H >> 1);
      chain.push(target(w2, h2));                                    /* 0: ぼけ用 1/2 */
      chain.push(target(Math.max(2, w2 >> 1), Math.max(2, h2 >> 1)));  /* 1: ぼけ用 1/4 */
      chain.push(target(w2, h2));                                    /* 2: にじみ 1/2 */
      for (i = 0; i < 3; i++) { w2 = Math.max(2, w2 >> 1); h2 = Math.max(2, h2 >> 1); chain.push(target(w2, h2)); }   /* 3〜5: にじみ 1/4, 1/8, 1/16 */
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    function resize() {
      var r = cv.getBoundingClientRect();
      cssW = r.width; cssH = r.height;
      if (!cssW || !cssH) return;
      small = cssW < 768;
      var cap = (small ? 1.5e6 : 2.6e6) * (tier < 2 ? .8 : 1);
      dpr = Math.max(Math.min(1, win.devicePixelRatio || 1), Math.min(win.devicePixelRatio || 1, small ? 2 : 2, Math.sqrt(cap / (cssW * cssH))) * qual);
      var nw = Math.round(cssW * dpr), nh = Math.round(cssH * dpr), changed = nw !== W || nh !== H;
      W = nw; H = nh;
      if (changed) { cv.width = W; cv.height = H; buildTargets(); }
      portrait = H > W * 1.05;
      if (!tBal) buildBal();

      vx0 = W * (portrait ? .6 : .66);
      hy0 = H * (portrait ? .27 : .44);
      want = portrait ? W * .27 : W * .15;
      camH = HALF * (H - hy0) / want;
      zN = 3;
      f = zN * (H - hy0) / camH;
      xR = portrait ? 2.75 : 6.65;
      sigX = portrait ? -2.0 : -2.2;
      if (geoPortrait !== portrait) { geoPortrait = portrait; buildRibs(); buildFast(); }

      var R = rnd(20120401), i;
      lights = [];
      var ln = small ? 4 : 8;
      for (i = 0; i < ln; i++) lights.push({ dx: (R() - .56) * .8, dy: 1.5 + R() * 9, a: .16 + R() * .36, w: .6 + R() * 1.4, ph: R() * 6.28 });
      motes = [];
      var mn = small ? 16 : 40;
      for (i = 0; i < mn; i++) motes.push({ x: (R() * 2 - 1) * 2.6, y: .25 + R() * 2.3, z: R() * 26, sp: .15 + R() * .5, a: .25 + R() * .55, ph: R() * 6.28 });
    }

    function px(x, z) { return vx + (x + kc * z * z) * f / z; }
    function py(y, z) { return hy + (camH - y) * f / z; }

    function common(P) {
      gl.useProgram(P.p);
      var u = P.u;
      if (u.uRes) gl.uniform2f(u.uRes, W, H);
      if (u.uCam) gl.uniform4f(u.uCam, vx, hy, f, camH);
      if (u.uMot) gl.uniform4f(u.uMot, kc, dist, t % 4096, kc * FAR);
      if (u.uOpt) gl.uniform4f(u.uOpt, portrait ? 0 : 1, portrait ? 1 : 0, 74, tier / 2);
      return u;
    }
    function bindTex(unit, tx, loc) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tx); gl.uniform1i(loc, unit); }
    function pass(P, dst, setup) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.f : null);
      gl.viewport(0, 0, dst ? dst.w : W, dst ? dst.h : H);
      gl.useProgram(P.p); setup(P.u);
      gl.bindVertexArray(vaoFull); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function draw() {
      if (!W || lost) return;
      var u, i;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbMS);
      gl.viewport(0, 0, W, H);
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE);

      /* 空と地面 */
      u = common(pGround);
      bindTex(0, tBal, u.uBal); bindTex(1, tNoise, u.uNoise);
      gl.uniform2f(u.uTex, TILE, BAL);
      gl.uniform2f(u.uStep, tier >= 2 ? (small ? 16 : 22) : (tier === 1 ? 12 : 8), tier >= 2 ? 7 : (tier === 1 ? 5 : 3));
      gl.bindVertexArray(vaoFull); gl.drawArrays(gl.TRIANGLES, 0, 3);

      /* 立体の部材 */
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL);
      gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
      u = common(pFast);
      gl.bindVertexArray(vaoFast); gl.drawArraysInstanced(gl.TRIANGLES, 0, fastN, fastInst);
      u = common(pRail); bindTex(1, tNoise, u.uNoise);
      gl.bindVertexArray(vaoRail);
      var tr = portrait ? [0] : [0, TXc];
      tr.forEach(function (x0) { [-1, 1].forEach(function (s) { gl.uniform1f(u.uX0, x0 + s * .5685); gl.drawArrays(gl.TRIANGLES, 0, railN); }); });

      /* 架線柱・架線・信号（奥から手前へ重ねる） */
      gl.depthMask(false);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
      u = common(pRib);
      /* 奥の柱から1本ずつ描く */
      var kMax = Math.ceil(FAR / GS);
      gl.bindVertexArray(vaoGan);
      gl.uniform4f(u.uRib, GS, 0, 1.2, Math.max(.55, .5 * dpr));
      for (i = kMax; i >= 0; i--) { gl.vertexAttribDivisor(3, 1); gl.bindBuffer(gl.ARRAY_BUFFER, ganInst); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 4, i * 4); gl.drawArraysInstanced(gl.TRIANGLES, 0, ganN, 1); }
      gl.bindVertexArray(vaoSig);
      gl.uniform4f(u.uRib, SS, 168, 2, Math.max(.55, .5 * dpr));
      for (i = 1; i >= 0; i--) { gl.bindBuffer(gl.ARRAY_BUFFER, ganInst); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 4, i * 4); gl.drawArraysInstanced(gl.TRIANGLES, 0, sigN, 1); }

      /* 光の点 */
      sprCount = 0;
      var farX = vx + kc * FAR * f;
      for (i = 0; i < lights.length; i++) {
        var L = lights[i];
        spr(farX + L.dx * W, hy - L.dy * dpr, 1.5 * dpr, L.a * (.72 + .28 * Math.sin(t * L.w + L.ph)) * .8, .60, .64, .68, 0, 1);
      }
      var off = (dist + 168) % SS, k;
      for (k = 2; k >= 0; k--) {
        var z = k * SS - off + 2;
        if (z < 2.2 || z > 430) continue;
        var a = smooth(430, 330, z) * smooth(9, 20, z);
        if (a < .004) continue;
        var zq = Math.min(z, FAR), X = vx + (sigX + kc * zq * zq) * f / z, Y = py(3.75, z);
        var core = Math.max(1.6 * dpr, .085 * f / z), halo = Math.min(Math.max(9 * dpr, .62 * f / z), 120 * dpr);
        spr(X, Y, halo, .26 * a, 1, .74, .18, .35, 0);
        spr(X, Y, core * 1.25, a, 1, .70, .05, .55, 1);
        spr(X, Y, core * .6, a * .8, 1, .93, .62, .6, 1);
      }
      for (i = 0; i < motes.length; i++) {
        var m = motes[i];
        var mz = ((m.z - dist - t * m.sp) % 26 + 26) % 26 + 1.3;
        var ma = m.a * Math.exp(-mz / 11) * smooth(1.3, 2.6, mz) * (portrait ? .6 : 1);
        if (ma < .012) continue;
        var ms = Math.min(4.5 * dpr, Math.max(1.1 * dpr, .011 * f / mz));
        spr(px(m.x + Math.sin(t * .4 + m.ph) * .12, mz), py(m.y + Math.sin(t * .31 + m.ph * 2) * .08, mz), ms, Math.min(.5, ma * .9), 1, .95, .84, .5, 0);
      }
      if (sprCount) {
        gl.disable(gl.DEPTH_TEST);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(pSpr.p); gl.uniform2f(pSpr.u.uRes, W, H);
        gl.bindVertexArray(vaoSpr); gl.bindBuffer(gl.ARRAY_BUFFER, sprBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, sprData.subarray(0, sprCount * 9));
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, sprCount);
      }
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);

      /* 多重標本の画像を、ふつうの画像へ */
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fbMS); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fbT.f);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);

      /* 手前のぼけ用・光のにじみ用の小さい画像 */
      pass(pExt, chain[0], function (q) { bindTex(0, tScene, q.uT); gl.uniform2f(q.uPx, .5 / W, .5 / H); gl.uniform1f(q.uMode, 0); });
      pass(pDown, chain[1], function (q) { bindTex(0, chain[0].t, q.uT); gl.uniform2f(q.uPx, .5 / chain[0].w, .5 / chain[0].h); });
      pass(pExt, chain[2], function (q) { bindTex(0, tScene, q.uT); gl.uniform2f(q.uPx, .5 / W, .5 / H); gl.uniform1f(q.uMode, 1); });
      for (i = 3; i < 6; i++) (function (src, dst) { pass(pDown, dst, function (q) { bindTex(0, src.t, q.uT); gl.uniform2f(q.uPx, .5 / src.w, .5 / src.h); }); })(chain[i - 1], chain[i]);

      /* 仕上げ（開幕の黄色い線もここで重ねる） */
      pass(pComp, null, function (q) {
        bindTex(0, tScene, q.uT); bindTex(1, chain[0].t, q.uD1); bindTex(2, chain[1].t, q.uD2);
        bindTex(3, chain[2].t, q.uB1); bindTex(4, chain[3].t, q.uB2); bindTex(5, chain[4].t, q.uB3); bindTex(6, chain[5].t, q.uB4);
        gl.uniform2f(q.uRes, W, H); gl.uniform1f(q.uTime, t);
        if (intro < 1) {
          var cover = 1 - smooth(.5, 1, intro);
          var pa = easeOut(clamp(intro / .27, 0, 1)), pb = easeIO(clamp((intro - .22) / .4, 0, 1));
          var len = Math.sqrt(W * W + H * H) * pa, wantC = want * (1 + RW * .5 / HALF);
          var thL = Math.atan2(H - hy0, -wantC), thR = Math.atan2(H - hy0, wantC);
          var aL = Math.PI + (thL - Math.PI) * pb, aR = thR * pb;
          gl.uniform4f(q.uIn, cover, Math.min(1, cover * 1.6), 1.6 * dpr, portrait ? 1 : 0);
          gl.uniform4f(q.uLn, vx0 + Math.cos(aL) * len, hy0 + Math.sin(aL) * len, vx0 + Math.cos(aR) * len, hy0 + Math.sin(aR) * len);
          gl.uniform4f(q.uLv, vx0, hy0, 0, 0);
        } else {
          gl.uniform4f(q.uIn, 0, 0, 1, 0); gl.uniform4f(q.uLn, 0, 0, 0, 0); gl.uniform4f(q.uLv, 0, 0, 0, 0);
        }
      });

      /* 最初の1コマだけ：実際に絵が出ているかを確かめる（出ていなければ、これまでの映像に切り替える） */
      if (!checked) {
        checked = true;
        var e = gl.getError();
        if (e !== gl.NO_ERROR && e !== gl.CONTEXT_LOST_WEBGL) throw new Error('gl error ' + e);
        if (intro >= 1) {
          var b = new Uint8Array(4), mn = 255, mxv = 0, pts = [[.5, .9], [.2, .8], [.8, .2], [.66, .3], [.4, .12]];
          pts.forEach(function (p) {
            gl.readPixels(Math.round(W * p[0]), Math.round(H * p[1]), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b);
            var l = (b[0] + b[1] + b[2]) / 3; if (l < mn) mn = l; if (l > mxv) mxv = l;
          });
          if (mxv < 90 || mxv - mn < 6) throw new Error('blank frame');
        } else checked = false;
      }
    }

    function step(dt) {
      t += dt;
      if (withIntro) since = (win.performance.now() - t0) / 1000;
      var ramp = withIntro ? smooth(.9, 5, since) : 1;
      if (withIntro && intro < 1) intro = Math.min(1, since / INTRO);
      dist += SPEED * dt * (withIntro ? (.2 + .8 * ramp) : 1);
      kc = (.00026 + .00034 * Math.sin(t * .043 + .9) + .00012 * Math.sin(t * .017)) * ramp * (portrait ? .6 : 1);
      vx = vx0 + (Math.sin(t * .55) * 1.7 + Math.sin(t * 1.31 + 1) * .7) * dpr * ramp;
      hy = hy0 + (Math.sin(t * .83) * 1.1 + Math.sin(t * 2.07) * .35 + Math.sin(t * 9.7) * .22) * dpr * ramp;
    }

    var slowRuns = 0;
    function frame(now) {
      raf = 0;
      if (!running || !visible || lost) return;
      var raw = (now - last) / 1000, dt = Math.min(.05, raw); last = now;
      /* コマ落ちが続くときは、段階的に軽くする：画素を減らす → 砕石の段数を減らす。それでも重ければ、これまでの映像に切り替える */
      if (raw < .5 && ++fN > 20) {
        fSum += raw;
        if (fN === 80) {
          var avg = fSum / 60;
          if (avg > .024) {
            slowRuns++;
            if (qual > .62 && (win.devicePixelRatio || 1) > 1) { qual *= .8; resize(); }
            else if (tier > 0) tier--;
            else if (avg > .055 && slowRuns > 4 && onFail) { onFail('slow'); return; }
          }
          fN = 0; fSum = 0;
        }
      }
      try { step(dt); draw(); } catch (e) { if (onFail) onFail('draw'); return; }
      raf = win.requestAnimationFrame(frame);
    }
    function play() { if (running && visible && !raf && !lost) { last = win.performance.now(); raf = win.requestAnimationFrame(frame); } }

    return {
      still: function () { resize(); step(0); draw(); },
      start: function (useIntro) {
        resize();
        withIntro = !!useIntro;
        if (withIntro) { since = 0; intro = 0; t0 = win.performance.now(); INTRO = clamp((1900 - t0) / 1000, .9, 1.5); }
        running = true; step(0); draw(); play();
      },
      skip: function () { if (withIntro && intro < 1) { t0 = win.performance.now() - INTRO * 1000; intro = 1; } },
      introLeft: function () { return withIntro && intro < 1 ? Math.max(0, INTRO * 1000 - (win.performance.now() - t0)) : 0; },
      setVisible: function (v) { visible = v; if (v) play(); },
      refit: function () { resize(); step(0); draw(); },
      stop: function () { running = false; if (raf) { win.cancelAnimationFrame(raf); raf = 0; } },
      onFail: function (fn) { onFail = fn; },
      state: function () { return { t: t, dist: dist, tier: tier, qual: qual, W: W, H: H }; }
    };
  }

  /* ---------- 切り替え役：高品質版が使えればそれを、だめならこれまでの映像（2D）を使う ---------- */
  win.JaynetHero = {
    create: function (cv, Scene2D) {
      var want = true, m = /[?&]gl=([01])/.exec(win.location.search);
      if (m) want = m[1] === '1';
      var impl = null, glcv = null, mode = '2d', started = null, vis = true;
      function to2d(why) {
        if (mode === '2d') return;
        mode = '2d';
        try { if (impl && impl.stop) impl.stop(); } catch (e) {}
        if (glcv && glcv.parentNode) glcv.parentNode.removeChild(glcv);
        glcv = null;
        cv.style.visibility = '';
        doc.documentElement.setAttribute('data-hero', '2d' + (why ? ':' + why : ''));
        impl = Scene2D(cv);
        if (!impl) return;
        try {
          if (started === 'still') impl.still();
          else if (started) { impl.start(false); impl.setVisible(vis); }
        } catch (e) {}
      }
      if (want) {
        try {
          glcv = cv.cloneNode(false); glcv.removeAttribute('id'); glcv.setAttribute('data-gl', '1');
          cv.parentNode.insertBefore(glcv, cv.nextSibling);
          impl = SceneGL(glcv);
        } catch (e) { win.__heroErr = String(e && e.message || e); impl = null; }
        if (impl) {
          mode = 'gl'; cv.style.visibility = 'hidden';
          doc.documentElement.setAttribute('data-hero', 'gl');
          impl.onFail(function (why) { win.setTimeout(function () { to2d(why); }, 0); });
        } else if (glcv && glcv.parentNode) { glcv.parentNode.removeChild(glcv); glcv = null; }
      }
      if (!impl) { impl = Scene2D(cv); doc.documentElement.setAttribute('data-hero', '2d'); if (!impl) return null; }
      function guard(name, args, replay) {
        if (mode === 'gl') {
          try { return impl[name].apply(impl, args); } catch (e) { win.__heroErr = String(e && e.message || e); to2d('error'); if (!replay) return impl && impl[name] ? impl[name].apply(impl, args) : undefined; return; }
        }
        return impl ? impl[name].apply(impl, args) : undefined;
      }
      return {
        still: function () { started = 'still'; if (mode === 'gl') { try { impl.still(); return; } catch (e) { win.__heroErr = String(e && e.message || e); to2d('error'); return; } } impl.still(); },
        start: function (useIntro) {
          if (mode === 'gl') { try { started = 'run'; impl.start(useIntro); return; } catch (e) { win.__heroErr = String(e && e.message || e); started = null; to2d('error'); } }
          started = 'run'; if (impl) impl.start(useIntro);
        },
        skip: function () { return guard('skip', []); },
        introLeft: function () { return guard('introLeft', []) || 0; },
        setVisible: function (v) { vis = v; return guard('setVisible', [v]); },
        refit: function () { return guard('refit', []); },
        mode: function () { return mode; },
        state: function () { return impl && impl.state ? impl.state() : null; }
      };
    }
  };
})();

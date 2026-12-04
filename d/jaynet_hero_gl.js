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
    /* 建物や木が落とす影：光の側から見た奥行きの画像と比べる。uS0〜2=光から見た座標への変換、uS3=(1画素の幅, 届く距離, 有効か, 0) */
    'uniform vec4 uS0, uS1, uS2, uS3;',
    'uniform highp sampler2DShadow uSh;',
    'float shadowAt(vec3 p, vec3 N){',
    '  if(uS3.z<.5) return 1.;',
    '  vec3 w=p+N*.05;',
    '  vec3 s=vec3(dot(w,uS0.xyz)+uS0.w, dot(w,uS1.xyz)+uS1.w, dot(w,uS2.xyz)+uS2.w)*.5+.5;',
    '  if(s.x<=0.||s.x>=1.||s.y<=0.||s.y>=1.||s.z>=1.) return 1.;',
    '  s.z-=.0003; float e=uS3.x;',
    '  if(uS3.w>.5) return mix(1.,texture(uSh,s),smoothstep(uS3.y,uS3.y-25.,p.z));',   /* 軽い段階：1点だけ読む */
    '  float a=texture(uSh,s)*.28+(texture(uSh,s+vec3(e*1.4,e*.6,0.))+texture(uSh,s+vec3(-e*.6,e*1.4,0.))+texture(uSh,s+vec3(-e*1.4,-e*.6,0.))+texture(uSh,s+vec3(e*.6,-e*1.4,0.)))*.18;',
    '  return mix(1.,a,smoothstep(uS3.y,uS3.y-25.,p.z));',
    '}',
    ''
  ].join('\n');

  /* 影の画像を作る：町並みの形を光の側から奥行きだけ描く */
  var VS_SH = HEAD + 'in vec3 aPos; uniform vec4 uT0, uT1, uT2; uniform float uK;\nvoid main(){ vec3 w=vec3(aPos.xy,aPos.z+uK); gl_Position=vec4(dot(w,uT0.xyz)+uT0.w, dot(w,uT1.xyz)+uT1.w, dot(w,uT2.xyz)+uT2.w, 1.); }';
  var FS_SH = HEAD + 'void main(){}';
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
    'float vnz(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return textureLod(uNoise,(i+f+.5)/256.,0.).r; }',
    'float fbm(vec2 p){ float s=0., a=.5; for(int k=0;k<4;k++){ s+=a*vnz(p); p=p*2.03+vec2(17.1,5.3); a*=.5; } return s/.9375; }',
    'float outD(float x){ float r=uOpt.x>.5 ? TX : 0.; return max(-x, x-r); }',
    'float bedK(float x){ float d=min(abs(x), uOpt.x>.5 ? abs(x-TX) : 9.); return smoothstep(2.15,1.7,d); }',
    'float height(vec2 q){',
    '  float sid, lx; float sd=sleeperD(q,sid,lx);',
    '  float hb=(-.034+.058*textureLod(uBal,q/uTex.x,gLod).r)*mix(.55,1.,bedK(q.x))*mix(.12,1.,smoothstep(3.7,2.9,outD(q.x)));',
    '  hb=mix(hb,.014,step(abs(outD(q.x)-2.62),.19));',                 /* ケーブルを収める溝のふたは平ら */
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
    '    vec2 sp=vec2(a.x+uMot.w,1.)/(e+.13);',                       /* 雲の層（水平な面）に投影 */
    '    vec2 cu=sp*vec2(.62,.95)+vec2(uMot.z*.006,3.7);',
    '    float n=fbm(cu), nl=fbm(cu+vec2(.16,.22));',
    '    float cl=smoothstep(.47,.70,n)*smoothstep(.02,.15,e);',
    '    float lit=clamp((n-nl)*3.2+.58,0.,1.);',                     /* 光の来る側が明るく、反対側は青みの影 */
    '    vec3 cc=mix(vec3(.60,.66,.76),vec3(1.06,1.00,.90),lit);',
    '    cc=mix(cc,vec3(1.08,.96,.80),smoothstep(.22,0.,e)*.55);',    /* 低い雲は朝の色に染まる */
    '    c=mix(c,cc,cl*.62);',
    '    float ci=fbm(sp*vec2(.10,1.25)+vec2(uMot.z*.002,9.1));',     /* 高い所の筋雲 */
    '    c=mix(c,vec3(.97,.96,.94),smoothstep(.50,.80,ci)*smoothstep(.10,.34,e)*.22*(1.-cl));',
    '    float az=a.x+uMot.w;',
    '    float sk=.004+.013*texture(uNoise,vec2(az*.9,.37)).r+.006*step(.62,texture(uNoise,vec2(az*3.1,.71)).g);',
    '    float sil=smoothstep(sk,sk-.0035,e);',
    '    c=mix(c,fogCol(a.x)*vec3(.84,.86,.90),sil*.34);',
    '    float mh=.012+.050*texture(uNoise,vec2(az*.11,.13)).r+.016*texture(uNoise,vec2(az*.47,.57)).g;',
    '    float mh2=.006+.030*texture(uNoise,vec2(az*.19+.4,.83)).b;',
    '    float dg=length(vec2(a.x*.55,(a.y-.012)*1.25)); float away=1.-exp(-dg*4.);',
    '    c=mix(c,mix(fogCol(a.x),vec3(.50,.57,.66),.30),smoothstep(mh,mh-.004,e)*.55*away);',
    '    c=mix(c,mix(fogCol(a.x),vec3(.42,.49,.57),.38),smoothstep(mh2,mh2-.003,e)*.6*away);',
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
    '  float shd=shadowAt(vec3(p.x,max(p.y,0.),zc),vec3(0.,1.,0.));',
    /* 色 */
    '  vec4 bt=textureLod(uBal,q/uTex.x,gLod);',
    '  float bed=bedK(q.x);',
    '  vec3 alb=mix(vec3(.235,.225,.21),vec3(.47,.455,.43),bt.g);',
    '  alb=mix(alb,vec3(.36,.27,.21),smoothstep(.74,.96,bt.b)*.75);',
    '  float mac=texture(uNoise,q*.031).r, mac2=texture(uNoise,q*.007+.4).g;',
    '  alb*=.84+.2*mac+.14*mac2;',
    '  alb=mix(alb*vec3(.86,.83,.79),alb,bed);',
    '  float od=outD(q.x)+(mac-.5)*.5;',
    '  float gz=smoothstep(2.95,3.55,od);',                                 /* 草地 */
    '  float od0=outD(q.x), nearK=1.-farK;',
    '  float cz=abs(mod(q.y,252.)-106.);',                                 /* 踏切（1周252mに1か所） */
    '  float crK=smoothstep(3.25,3.1,cz)*((q.x<0.) ? step(od0,5.2) : 1.);',
    '  vec3 grass=mix(vec3(.13,.19,.07),vec3(.30,.31,.13),texture(uNoise,q*.9).g)*(.75+.5*mac2);',
    '  float bl=texture(uNoise,vec2(q.x*7.+q.y*1.3,q.y*.9)).r;',           /* 葉の筋 */
    '  grass*=mix(1.,.6+.8*bl,nearK);',
    '  grass=mix(grass,grass*vec3(.60,.72,.52),smoothstep(.45,.8,texture(uNoise,q*.27+.2).r)*.6);',   /* 株のむら */
    '  grass=mix(grass,vec3(.50,.47,.22),smoothstep(.72,.9,texture(uNoise,q*.05+.7).g)*.5);',         /* 枯れ草 */
    '  grass=mix(grass,vec3(.88,.86,.70),step(.986,texture(uNoise,q*2.3).b)*nearK*.8);',              /* 小さな花 */
    '  grass*=mix(.62,1.,smoothstep(0.,.55,abs(od0-4.6)));',                                          /* 柵の根もとの茂み */
    '  grass=mix(grass,vec3(.34,.30,.22),smoothstep(.62,.9,texture(uNoise,q*.13).b));',     /* 土の出ている所 */
    '  float lotK=smoothstep(q.x<0. ? 12. : 7.7, q.x<0. ? 12.4 : 8.1, outD(q.x))*(1.-crK);',
    '  vec3 lot=vec3(.40,.39,.36)*(.88+.2*mac);',
    '  float roadK=max((q.x<0.) ? smoothstep(4.9,5.1,outD(q.x))*(1.-lotK) : 0., crK);',
    '  vec3 road=vec3(.15,.15,.16)*(.85+.3*texture(uNoise,q*.4).r);',
    '  road*=.88+.22*smoothstep(.4,.6,texture(uNoise,q*.045+.3).b);',                          /* 舗装の継ぎはぎ */
    '  road*=.94+.1*texture(uNoise,q*4.3).g;',
    '  road=mix(road,vec3(.62,.62,.60),smoothstep(.09,.05,abs(outD(q.x)-5.45))*.8);',       /* 道の端の白線 */
    '  float lft=step(q.x,0.);',
    '  road=mix(road,vec3(.60,.60,.58),smoothstep(.08,.05,abs(outD(q.x)-8.45))*step(.5,fract(q.y/10.))*lft*.7);',   /* 中央の破線 */
    '  road=mix(road,vec3(.10,.10,.10),smoothstep(.34,.31,length(vec2(outD(q.x)-7.1,mod(q.y,63.)-20.)))*lft);',      /* マンホール */
    '  road=mix(road,vec3(.52,.51,.49)*(.86+.24*texture(uNoise,q*.6).r),clamp(smoothstep(.13,.09,abs(outD(q.x)-5.0))+smoothstep(.13,.09,abs(outD(q.x)-11.88)),0.,1.)*lft);',   /* 縁石 */
    '  road=mix(road,vec3(.62,.62,.60),smoothstep(.09,.05,abs(cz-2.85))*.8*step(0.,q.x)*step(4.7,od0));',   /* 踏切から続く道の白線 */
    '  vec3 outer=mix(mix(grass,road,roadK),lot,lotK);',
    '  alb=mix(alb,outer,gz);',
    '  N=normalize(mix(N,vec3(0.,1.,0.),gz*.8));',
    '  float trK=step(abs(od0-2.62),.17)*(1.-crK);',
    '  vec3 lid=vec3(.40,.39,.37)*(.84+.24*mac);',
    '  lid*=.72+.28*smoothstep(.01,.035,abs(fract(q.y/.6)-.5));',
    '  alb=mix(alb,lid,trK);',
    '  float fsx=(uOpt.x>.5 ? TX : 0.)+4.6;',                              /* 柵の影（光は行く手の右から） */
    '  float fsh=max(smoothstep(1.75,1.35,fsx-q.x)*step(q.x,fsx)*step(0.,q.x), smoothstep(-6.35,-5.95,q.x)*step(q.x,-4.6))*(1.-crK);',
    '  float rd=railDist(q.x);',
    '  alb=mix(alb,alb*vec3(.80,.66,.55),.5*exp(-rd*rd/.14)*bed*(1.-gz));',     /* レールの近くは鉄の粉で茶色がかる */
    '  float ao=mix(.26,1.,smoothstep(0.,.8,bt.r));',
    '  ao=mix(ao,.8,farK);',
    '  ao=mix(ao,.92,max(gz,trK));',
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
    '  vec3 amb=mix(vec3(.40,.38,.36),vec3(.66,.71,.80),.5+.5*N.y)*ao*mix(.74,1.,shd)*mix(vec3(.90,.95,1.06),vec3(1.),shd);',
    '  vec3 sun=vec3(1.30,1.04,.74)*1.9*ndl*sh*rsh*shd*mix(1.-.72*fsh,1.,uS3.z);',
    '  vec3 c=alb*(amb+sun);',
    '  vec3 Hh=normalize(LDIR+V);',
    '  float sp=pow(max(dot(N,Hh),0.),48.)*sh*rsh*shd*(1.-farK);',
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
    '  float shd=shadowAt(vP,vec3(0.,1.,0.));',
    '  metal*=mix(.74,1.,shd);',
    '  vec3 dif=rust*(amb*mix(.86,1.,shd)+vec3(1.30,1.04,.74)*1.9*max(dot(N,LDIR),0.)*shd);',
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
    '  float shd=shadowAt(vP,vec3(0.,1.,0.));',
    '  vec3 c=alb*(amb*mix(.86,1.,shd)+vec3(1.30,1.04,.74)*1.9*max(dot(N,LDIR),0.)*shd);',
    '  vec3 V=normalize(vec3(-vP.x,uCam.w-vP.y,-vP.z));',
    '  c+=vec3(1.,.92,.8)*pow(max(dot(N,normalize(LDIR+V)),0.),30.)*.25*shd;',
    '  float ax=(gl_FragCoord.x-uCam.x)/uCam.z-uMot.w;',
    '  c=mix(c,fogCol(ax)*vec3(.80,.815,.84),fogAmt(vP.z));',
    '  o=vec4(enc(c),0.);',
    '}'
  ].join('\n');

  /* ---------- 線路の左右の町並み（家・集合住宅・木・柵・電柱） ---------- */
  var VS_TOWN = HEAD + COMMON + [
    'in vec3 aPos; in vec3 aNrm; in vec4 aM; uniform vec2 uTw;',     /* uTw: 1周の長さ(m), 足す距離(m) */
    'out vec3 vP; out vec3 vN; out vec4 vM;',
    'void main(){',
    '  float z=aPos.z-mod(uMot.y,uTw.x)+uTw.y;',
    '  vec3 p=vec3(aPos.x,aPos.y,z);',
    '  vP=p; vN=aNrm; vM=aM;',
    '  gl_Position=vec4((uCam.x*z+(p.x+uMot.x*z*z)*uCam.z)/uRes.x*2.-z, z-(uCam.y*z+(uCam.w-p.y)*uCam.z)/uRes.y*2., z-1., z);',
    '}'
  ].join('\n');
  var FS_TOWN = HEAD + COMMON + [
    'uniform sampler2D uNoise; in vec3 vP; in vec3 vN; in vec4 vM; out vec4 o;',
    'vec3 wallCol(float s){',
    '  vec3 c=vec3(.66,.64,.60);',
    '  c=mix(c,vec3(.56,.53,.47),step(.22,s)); c=mix(c,vec3(.45,.47,.50),step(.42,s));',
    '  c=mix(c,vec3(.52,.44,.36),step(.6,s)); c=mix(c,vec3(.70,.69,.67),step(.76,s)); c=mix(c,vec3(.36,.35,.35),step(.92,s));',
    '  return c;',
    '}',
    'vec3 roofCol(float s){ vec3 c=vec3(.15,.16,.19); c=mix(c,vec3(.25,.17,.14),step(.4,s)); c=mix(c,vec3(.19,.24,.30),step(.7,s)); return c; }',
    'vec3 pal(float i){',                                              /* 単色の部材の色 */
    '  vec3 c=vec3(.80,.80,.78);',                                     /* 0 白 */
    '  c=mix(c,vec3(.86,.64,.07),step(.5,i)); c=mix(c,vec3(.50,.09,.07),step(1.5,i));',     /* 1 黄 2 赤 */
    '  c=mix(c,vec3(.13,.25,.45),step(2.5,i)); c=mix(c,vec3(.12,.33,.20),step(3.5,i));',    /* 3 青 4 緑 */
    '  c=mix(c,vec3(.04,.04,.045),step(4.5,i)); c=mix(c,vec3(.16,.16,.17),step(5.5,i));',   /* 5 黒 6 舗装 */
    '  c=mix(c,vec3(.78,.48,.18),step(6.5,i)); c=mix(c,vec3(.55,.57,.58),step(7.5,i));',    /* 7 だいだい 8 金属 */
    '  c=mix(c,vec3(.09,.13,.17),step(8.5,i));',                                            /* 9 ガラス */
    '  c=mix(c,vec3(.62,.44,.34),step(9.5,i)); c=mix(c,vec3(.60,.62,.64),step(10.5,i));',   /* 10 肌 11 銀 */
    '  c=mix(c,vec3(.66,.60,.50),step(11.5,i)); c=mix(c,vec3(.15,.19,.29),step(12.5,i));',  /* 12 ベージュ 13 紺 */
    '  c=mix(c,vec3(.72,.36,.42),step(13.5,i)); c=mix(c,vec3(.90,.90,.88),step(14.5,i));',  /* 14 桃 15 明るい白 */
    '  return c;',
    '}',
    'float vn2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return textureLod(uNoise,(i+f+.5)/256.,0.).r; }',
    'float vn3(vec3 p){ return .5*(vn2(p.xy+p.z*vec2(.71,.37))+vn2(p.zy*vec2(1.,.93)+p.x*vec2(.43,.67)+31.7)); }',   /* 葉のむら（立体の位置で決める） */
    'void main(){',
    '  vec3 N=normalize(vN); float m=vM.z, sd=vM.w, nl=length(vN);',
    '  if(m>10.5 && m<11.5) discard;',                                              /* 影を落とすだけの形（架線柱など）は描かない */
    '  vec3 Ng=N, V=normalize(vec3(-vP.x,uCam.w-vP.y,-vP.z));',
    '  float fw0=max(fwidth(vM.x),fwidth(vM.y));',
    '  float k13=smoothstep(.06,.015,fw0)*(1.-uS3.w), k9=smoothstep(.03,.008,fw0)*(1.-uS3.w);',   /* 細かいざらつきは近くだけ。軽い段階では省く */
    '  float n1=vn2(vM.xy*1.3+sd*37.)*.5+vn2(vM.xy*4.1+sd*11.)*.3+(k13>0. ? mix(.5,vn2(vM.xy*13.),k13) : .5)*.2; n1=clamp((n1-.5)*1.9+.5,0.,1.);',   /* 大きなむら＋細かいざらつき */
    '  float n2=k9>0. ? mix(.5,vn2(vM.xy*9.+sd*5.)*.6+vn2(vM.xy*31.)*.4,k9) : .5; n2=clamp((n2-.5)*1.8+.5,0.,1.);',
    '  vec3 alb; float spec=0.; float wrap=0.; vec3 emi=vec3(0.); float leaf=0.; float cao=1., ck=-1.;',
    '  if(m<.5 || (m>4.5 && m<5.5)){',
    '    float st=fract(sd*5.37);',
    '    alb=wallCol(fract(sd*7.31))*(.9+.16*n1);',
    '    alb*=mix(.8,1.,smoothstep(0.,1.6,vM.y));',                       /* 足もとの汚れ */
    '    alb*=.92+.08*smoothstep(.35,.65,texture(uNoise,vec2(vM.x*.6+sd,vM.y*.035)).b);',   /* 雨だれの筋 */
    '    float fwm=max(fwidth(vM.x),fwidth(vM.y));',
    '    if(m>4.5){',
    '      if(st<.5) alb*=mix(1.,.88+.12*smoothstep(0.,.3,fract(vM.y/.22)),smoothstep(.12,.04,fwm));',   /* 横張りの外壁 */
    '    } else {',
    '      vec2 cell=vec2(vM.x/2.7,vM.y/2.9); vec2 fc=fract(cell), ic=floor(cell);',
    '      float fw=max(fwidth(cell.x),fwidth(cell.y));',
    '      float e=max(fw*1.2,.01);',
    '      float win=smoothstep(.2-e,.2+e,fc.x)*smoothstep(.8+e,.8-e,fc.x)*smoothstep(.3-e,.3+e,fc.y)*smoothstep(.78+e,.78-e,fc.y);',
    '      float hw=hash1(ic.x*13.7+ic.y*57.3+sd*91.);',
    '      float near=smoothstep(.10,.03,fw);',                            /* 近くの建物だけ細部を描く */
    '      vec3 glass=mix(vec3(.05,.065,.085),vec3(.42,.50,.58),.05+.3*hw*hw);',
    /* 窓の奥に部屋があるように見せる：視線を部屋の箱（幅2.7m・高さ2.9m・奥行き3.2m）に当てる */
    '      vec3 dv=-V; float dt=abs(N.x)>.5 ? dv.z : dv.x, dn=max(-dot(dv,N),.03);',
    '      vec2 rp=fc*vec2(2.7,2.9);',
    '      float tx=dt>0. ? (2.7-rp.x)/max(dt,1e-4) : -rp.x/min(dt,-1e-4);',
    '      float ty=dv.y>0. ? (2.9-rp.y)/max(dv.y,1e-4) : -rp.y/min(dv.y,-1e-4);',
    '      float tn=3.2/dn, tm=min(tn,min(tx,ty));',
    '      vec3 hp=vec3(rp+vec2(dt,dv.y)*tm, dn*tm);',
    '      vec3 room=mix(vec3(.52,.48,.42),vec3(.42,.46,.50),step(.5,fract(hw*7.3)));',
    '      vec3 rc=room*.9;',
    '      if(tm>=tn-1e-4){ rc=mix(rc,room*.5,step(.18,hp.x/2.7)*step(hp.x/2.7,.46)*step(hp.y/2.9,.72)); rc=mix(rc,room*1.25,step(.6,hp.x/2.7)*step(hp.x/2.7,.86)*step(.42,hp.y/2.9)*step(hp.y/2.9,.66)); }',   /* 奥の壁：戸と額 */
    '      else if(tm>=ty-1e-4) rc=dv.y>0. ? vec3(.66,.65,.62) : vec3(.30,.23,.17);',     /* 天井／床 */
    '      else rc=room*.74;',
    '      float dep=1.-.55*hp.z/3.2;',
    '      rc*=mix(.16,.42,hw)*dep;',                                      /* 明かりのない部屋は暗い */
    '      rc=mix(rc,mix(room,vec3(1.,.80,.52),.6)*1.5*dep,step(.955,hw));',   /* 明かりのついた部屋 */
    '      glass=mix(glass,rc,near);',
    '      glass=mix(glass,vec3(.62,.60,.55)*(.9+.1*step(.5,fract(fc.x*14.))),step(.82,hw)*step(hw,.955));',   /* 閉めたカーテン */
    '      float inr=smoothstep(.235,.235+e,fc.x)*smoothstep(.765,.765-e,fc.x)*smoothstep(.33,.33+e,fc.y)*smoothstep(.75,.75-e,fc.y);',
    '      float bar=max(1.-inr, smoothstep(.02+e,.02,abs(fc.x-.5)))*near;',     /* 窓枠と中桟 */
    '      glass*=mix(1.,.6+.4*smoothstep(.76,.60,fc.y),near);',           /* 上の縁が落とす影 */
    '      vec3 wc=mix(glass,vec3(.70,.71,.72),bar);',
    '      float sill=smoothstep(.30,.275,fc.y)*smoothstep(.225,.25,fc.y)*smoothstep(.17,.2,fc.x)*smoothstep(.83,.8,fc.x);',
    '      alb*=1.-.24*sill*near;',                                        /* 窓台の下の影 */
    '      alb=mix(alb,alb*1.13,smoothstep(.03,.015,min(fc.y,1.-fc.y))*near*step(.5,st));',   /* 階の境の帯 */
    '      float far2=smoothstep(.18,.5,fw);',
    '      alb=mix(mix(alb,wc,win), alb*.86, far2);',
    '      spec=win*(1.-far2)*(1.-bar);',
    '      emi=vec3(1.,.72,.40)*.22*win*step(.955,hw)*(1.-bar)*(1.-far2);',   /* 明かりのついた窓 */
    '      float nt=smoothstep(.03,.008,fwm)*step(.5,st)*(1.-win);',        /* 外壁のタイル（近くだけ） */
    '      float tl=hash1(floor(vM.x/.3)*3.1+floor(vM.y/.1)*17.3+sd);',
    '      alb*=mix(1.,(.9+.16*tl)*(.82+.18*smoothstep(0.,.05,fract(vM.x/.3))*smoothstep(0.,.14,fract(vM.y/.1))),nt);',
    '    }',
    '  } else if(m<1.5){',
    '    alb=roofCol(fract(sd*3.17))*(.85+.3*n2);',
    '    float fwr=max(fwidth(vM.x),fwidth(vM.y));',
    '    alb*=mix(.93,.76+.34*fract(vM.x/.3),smoothstep(.12,.04,fwr));',  /* 瓦の段 */
    '    alb*=.94+.06*step(.1,fract(vM.y/.33));',
    '  } else if(m<2.5){',
    '    float zw2=vP.z+uMot.y;',
    '    vec3 lp=vec3(vP.xy,zw2);',
    '    float ct=vn3(lp*2.6+sd*9.)*.6+vn3(lp*6.5)*.4;',
    '    vec3 od=vec3(vM.xy,1.-abs(vM.x)-abs(vM.y)); float ot=max(-od.z,0.); od.xy+=mix(vec2(ot),vec2(-ot),step(0.,od.xy)); od=normalize(od);',   /* 木の中心からの向き */
    '    float rimL=dot(N,V);',                                            /* かたまりの面の向き（輪郭と裏側を見つける） */
    '    float nearL=smoothstep(75.,28.,vP.z), nearF=smoothstep(30.,10.,vP.z)*(1.-uS3.w), openL=smoothstep(.5,.92,nl);',
    '    float c2=nearF>0. ? vn3(lp*13.+sd*3.) : .5;',
    '    float cutv=smoothstep(.36,.64,mix(ct,ct*.5+c2*.5,nearF));',
    '    float thr=min(.02+abs(rimL)*1.9+(1.-nearL)*.7, mix(1.5,.6,smoothstep(.15,.6,openL*nearL)));',   /* 輪郭をちぎる＋外側の葉にすき間をあける */
    '    if(cutv>thr+smoothstep(45.,75.,vP.z)) discard;',
    '    float lf=vn3(lp*3.7+5.3), lf2=nearF>0. ? mix(.5,vn3(lp*21.),nearF) : .5;',
    '    float kd=fract(sd*4.3);',
    '    vec3 lc=mix(vec3(.05,.10,.04),vec3(.20,.29,.09),n2);',
    '    lc=mix(lc,vec3(.30,.33,.10),step(.7,kd)*.5);',                   /* 黄みがかった木 */
    '    lc=mix(lc,vec3(.04,.11,.07),step(kd,.2)*.5);',                   /* 濃い色の木 */
    '    alb=lc*(.5+1.0*lf)*(.72+.56*lf2)*mix(1.,.62+.8*c2,nearF);',
    '    alb*=mix(.5,1.,smoothstep(-.7,.5,N.y));',                        /* 葉の下側は暗い */
    '    alb*=mix(.35,1.,smoothstep(.45,1.,nl));',                        /* 木の内側は暗い（法線の長さに入れてある） */
    '    alb*=mix(.42,1.,smoothstep(-.3,.1,rimL));',                      /* すき間から見える裏側は暗い */
    '    wrap=.55; leaf=1.; N=normalize(N*.5+od*.7+(vec3(lf2,lf,c2)-.5)*.9);',
    '  } else if(m<3.5){',                                                /* コンクリート：雨だれ・根もとの汚れとこけ・ざらつき */
    '    alb=vec3(.52,.51,.49)*(.84+.24*n1); alb*=.9+.1*step(.04,fract(vM.x/1.8));',
    '    alb*=.84+.16*smoothstep(.3,.7,vn2(vec2(vM.x*2.3,vM.y*.4)+sd*7.));',
    '    alb=mix(alb,alb*vec3(.60,.66,.50),smoothstep(.5,0.,vM.y)*smoothstep(.35,.7,vn2(vM.xy*vec2(1.4,3.)+3.))*abs(N.z+N.x));',
    '    alb*=.93+.14*n2;',
    '  }',
    '  else if(m<4.5){ alb=vec3(.20,.18,.16)*(.8+.3*n1); alb*=.72+.56*texture(uNoise,vec2(vM.x*1.7+sd,vM.y*.12)).r; }',   /* 幹の縦の筋 */
    '  else if(m<6.5){ float pi=floor(sd*16.); alb=pal(pi)*(.9+.14*n1); spec=step(8.5,pi)*step(pi,9.5)*.8+step(.5,fract(sd*16.))*.42; }',
    '  else if(m<7.5){ alb=mix(vec3(.05,.05,.055),vec3(.86,.64,.07),step(.5,fract((vM.x+vM.y)/.5)))*(.9+.14*n1); }',   /* 黄と黒のしま */
    '  else if(m<8.5){',                                                  /* ホームの床：白線と黄色い点字ブロック */
    '    alb=vec3(.50,.49,.47)*(.86+.2*n1); alb*=.92+.08*step(.03,fract(vM.y/2.));',
    '    alb=mix(alb,vec3(.80,.80,.78),smoothstep(.07,.09,vM.x)*smoothstep(.20,.18,vM.x));',
    '    float tb=smoothstep(.78,.80,vM.x)*smoothstep(1.10,1.08,vM.x);',
    '    alb=mix(alb,vec3(.84,.64,.08)*(.86+.14*step(.5,fract(vM.x/.075))*step(.5,fract(vM.y/.075))),tb);',
    '  } else if(m<9.5){',                                                /* ベランダの手すり壁 */
    '    alb=mix(wallCol(fract(sd*7.31))*1.08,vec3(.72,.73,.74),step(.5,fract(sd*3.9)))*(.9+.14*n1);',
    '    alb*=.9+.1*step(.035,fract(vM.x/1.2));',
    '    alb=mix(alb,vec3(.40,.41,.43),smoothstep(.98,1.02,mod(vM.y-.05,2.9)));',
    '  } else if(m>11.5){',                                               /* 車（Blender で作った形）：vM.x 陰り、vM.y 質感 */
    '    alb=pal(floor(sd*16.)); cao=vM.x; ck=floor(vM.y+.5);',
    '    if(ck>.5&&ck<1.5) alb=vec3(.022,.028,.034); if(ck>3.5&&ck<4.5) alb*=1.25;',
    '    spec=ck<.5?.55:(ck<1.5?.9:(ck<2.5?1.2:(ck<3.5?0.:(ck<4.5?.8:.5))));',
    '  } else {',                                                         /* 看板：地の色と、文字に見える四角の並び */
    '    float si=floor(fract(sd*9.7)*6.);',
    '    vec3 bs=vec3(.10,.22,.42); bs=mix(bs,vec3(.80,.80,.77),step(.5,si)); bs=mix(bs,vec3(.55,.10,.08),step(1.5,si));',
    '    bs=mix(bs,vec3(.10,.30,.18),step(2.5,si)); bs=mix(bs,vec3(.82,.56,.12),step(3.5,si)); bs=mix(bs,vec3(.12,.12,.14),step(4.5,si));',
    '    float lightBg=step(.5,si)*step(si,1.5)+step(3.5,si)*step(si,4.5);',
    '    vec3 ink=mix(vec3(.88,.87,.82),vec3(.12,.13,.17),lightBg);',
    '    vec2 g=vec2(vM.x/.46,vM.y/.52); vec2 gi=floor(g), gf=fract(g);',
    '    float on=step(.3,hash1(gi.x*7.3+gi.y*31.7+sd*53.));',
    '    float blk=smoothstep(.12,.22,gf.x)*smoothstep(.88,.78,gf.x)*smoothstep(.2,.3,gf.y)*smoothstep(.8,.7,gf.y);',
    '    float fws=max(fwidth(g.x),fwidth(g.y));',
    '    alb=mix(bs,ink,mix(blk*on*.85,.3,smoothstep(.3,.9,fws)))*(.92+.1*n1);',
    '  }',
    '  float shd=shadowAt(vP,Ng);',
    '  float ndl=max((dot(N,LDIR)+wrap)/(1.+wrap),0.)*shd;',
    '  float ao=mix(.62,1.,smoothstep(0.,2.2,vP.y)); if(ck>-.5) ao=mix(.80,1.,smoothstep(0.,1.6,vP.y))*cao;',
    '  vec3 amb=mix(vec3(.38,.36,.34),vec3(.66,.71,.80),.5+.5*N.y)*ao*mix(.86,1.,shd);',
    '  amb+=vec3(.105,.088,.062)*(1.-max(N.y,0.))*smoothstep(7.,0.,vP.y)*(.4+.6*shd);',   /* 地面からの照り返し */
    '  vec3 c=alb*(amb+vec3(1.30,1.04,.74)*1.75*ndl);',
    '  float glint=spec*pow(max(dot(reflect(-V,Ng),LDIR),0.),40.)*shd*(1.-fogAmt(vP.z*1.12));',   /* 朝日のきらめき */
    '  c+=glint*vec3(1.5,1.3,1.)*1.4;',
    '  if(ck>-.5){',
    '    vec3 R=reflect(-V,N); float ndv=max(dot(N,V),0.), fr=pow(1.-ndv,5.);',
    '    vec3 sk=R.z>.05 ? skyCol(vec2(R.x/R.z-uMot.w,max(R.y,0.)/R.z)) : skyCol(vec2(4.,max(R.y,0.)/max(length(R.xz),.05)));',
    '    vec3 gd=vec3(.30,.29,.27)*(.55+.45*shd);',
    '    vec3 env=mix(gd,sk,smoothstep(-.10,.04,R.y));',
    '    float band=smoothstep(.34,.02,abs(R.y-.06));',
    '    env=mix(env,vec3(.40,.39,.37)*(.75+.5*vn2(vec2(atan(R.x,R.z)*5.,R.y*9.)+vP.xz*.3)),band*.72);',
    '    if(ck>.5&&ck<1.5) fr=min(fr,.5);',
    '    float f0=ck<.5?.045:(ck<1.5?.07:(ck<2.5?.72:(ck<3.5?0.:(ck<4.5?.06:.04)))), F=f0+(1.-f0)*fr; if(ck>2.5&&ck<3.5) F=.02*fr;',
    '    float occ=mix(.25,1.,cao*cao);',
    '    if(ck>1.5&&ck<2.5) c=c*.18+env*F*occ*vec3(.96,.97,1.); else c=c*(1.-F*.6)+env*F*occ;',
    '    if(ck>3.5&&ck<4.5) c+=alb*.10;',
    '  } else if(spec>0.){ vec3 R=reflect(-V,N); c+=spec*.5*skyCol(vec2(R.x/max(R.z,.08)-uMot.w,max(R.y,0.)/max(R.z,.08)))*pow(1.-max(dot(N,V),0.),2.); }',
    '  c+=leaf*alb*vec3(1.25,1.1,.5)*.55*pow(max(dot(-V,LDIR),0.),3.)*(.35+.65*shd);',   /* 葉を透ける朝の光 */
    '  c+=emi;',
    '  float ax=(gl_FragCoord.x-uCam.x)/uCam.z-uMot.w;',
    '  float fg=fogAmt(vP.z*1.12);',
    '  c=mix(c,fogCol(ax)*mix(vec3(.84,.85,.87),vec3(.97),smoothstep(0.,9.,vP.y)),fg);',
    '  o=vec4(enc(c),clamp(glint*.7,0.,1.));',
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
    'uniform vec2 uRes; uniform vec4 uIn; uniform vec4 uLn; uniform vec4 uLv; uniform float uTime; uniform vec4 uSun;',   /* uSun: 太陽の位置(0〜1), 光の筋の強さ */   /* uIn: 幕の濃さ, 線の濃さ, 線の太さ(px), 縦長か */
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
    '  if(uSun.z>0.){',                                                    /* 光の筋：太陽のまわりの明るさを、太陽から外へ引きのばす（建物や木がさえぎる） */
    '    vec2 dv=uSun.xy-vUv; float jit=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453); vec3 ry=vec3(0.); float wg=1.;',
    '    for(int i=0;i<14;i++){ ry+=texture(uB2,vUv+dv*((float(i)+jit)/14.)*.94).rgb*wg; wg*=.92; }',
    '    c+=ry*(1./14.)*uSun.z*vec3(1.,.93,.78)*smoothstep(1.5,.1,length(dv*vec2(uRes.x/uRes.y,1.)));',
    '  }',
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
    var HALF = .5335, RW = .07, SP = .62, FAR = 240, GS = 42, SS = 252, SPEED = 3.0, TXc = 4.6;
    var W = 0, H = 0, dpr = 1, cssW = 0, cssH = 0, portrait = false, small = false, lite = false;   /* lite：軽い段階（スマホの幅、または重くて段階を下げた端末） */
    var vx0 = 0, hy0 = 0, vx = 0, hy = 0, f = 1, camH = 1.2, zN = 3, want = 100, kc = 0;
    var xL = -2.75, xR = 7.35, sigX = -2.2;
    var lights = [], motes = [];
    var t = 14, dist = 31, since = 99, intro = 1, withIntro = false, INTRO = 1.5;
    (function () { var dm = /[?&]d=(\d+)/.exec(win.location.search); if (dm) dist = +dm[1]; })();   /* 確認用：?d=距離(m) で場面を指定 */
    var running = false, visible = true, raf = 0, last = 0, t0 = 0;
    var qual = 1, fN = 0, fSum = 0, tier = 2, checked = false, geoPortrait = null, carReq = 0;

    /* シェーダーの準備：ここでは頼むだけにして、結果は後でまとめて確かめる（最初の表示を待たせないため） */
    var progs = [], parExt = null, finalized = false;
    try { parExt = gl.getExtension('KHR_parallel_shader_compile'); } catch (e) { parExt = null; }
    function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }
    function prog(vs, fs, attrs) {
      var p = gl.createProgram(), a = sh(gl.VERTEX_SHADER, vs), b = sh(gl.FRAGMENT_SHADER, fs);
      gl.attachShader(p, a); gl.attachShader(p, b);
      (attrs || ['aP']).forEach(function (n, i) { gl.bindAttribLocation(p, i, n); });
      gl.linkProgram(p);
      var P = { p: p, u: {}, vs: a, fs: b }; progs.push(P); return P;
    }
    function compiled() {
      if (!parExt) return true;
      for (var i = 0; i < progs.length; i++) if (!gl.getProgramParameter(progs[i].p, parExt.COMPLETION_STATUS_KHR)) return false;
      return true;
    }
    function finalize() {
      if (finalized) return;
      progs.forEach(function (P) {
        if (!gl.getProgramParameter(P.p, gl.LINK_STATUS)) throw new Error('link: ' + (gl.getShaderInfoLog(P.vs) || '') + (gl.getShaderInfoLog(P.fs) || '') + (gl.getProgramInfoLog(P.p) || ''));
        var n = gl.getProgramParameter(P.p, gl.ACTIVE_UNIFORMS), i;
        for (i = 0; i < n; i++) { var inf = gl.getActiveUniform(P.p, i); P.u[inf.name] = gl.getUniformLocation(P.p, inf.name); }
      });
      finalized = true;
    }

    var pBal = prog(VS_FULL, FS_BAL), pGround = prog(VS_FULL, FS_GROUND);
    var pRail = prog(VS_RAIL, FS_RAIL, ['aPos', 'aNrm']);
    var pFast = prog(VS_FAST, FS_FAST, ['aPos', 'aNrm', 'aCol', 'aInst']);
    var pRib = prog(VS_RIB, FS_RIB, ['aA', 'aB', 'aC', 'aI']);
    var pTown = prog(VS_TOWN, FS_TOWN, ['aPos', 'aNrm', 'aM']);
    var pSh = prog(VS_SH, FS_SH, ['aPos']);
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

    /* 町並み：1周 TOWN_P メートルぶんの建物・木・柵・電柱・踏切・ホームを1つの形にまとめ、2回描いて途切れなく流す。
       TOWN_P は架線柱の間隔(GS)の倍数にして、踏切やホームが柱と重ならないようにしている */
    var TOWN_P = 252, CZ = 106, PZ0 = 150, PZ1 = 222, vaoTown = gl.createVertexArray(), townBuf = gl.createBuffer(), townN = 0;
    /* 町並みは奥行き TCH メートルごとの区間に並べ替えてあり、見える区間だけを描く。townOff：本体、detOff：近くだけ描く細部 */
    var TCH = 12, TNC = TOWN_P / TCH, townOff = null, detOff = null;
    function townDraw(setK, off, z0, z1, M) {
      var dm = dist % TOWN_P, k, c0, c1;
      for (k = 0; k < 2; k++) {
        c0 = Math.max(0, Math.floor((z0 - M + dm - TOWN_P * k) / TCH)); c1 = Math.min(TNC - 1, Math.floor((z1 + M + dm - TOWN_P * k) / TCH));
        if (c0 > c1 || off[c1 + 1] === off[c0]) continue;
        setK(k * TOWN_P); gl.drawArrays(gl.TRIANGLES, off[c0], off[c1 + 1] - off[c0]);
      }
    }
    function buildTown() {
      var v = [], vd = [], R = rnd(77410318), R2 = rnd(51920467), R3 = rnd(30418877), base = portrait ? 0 : TXc, xf = null;   /* R2：木と小物の乱数（建物の並びを変えないため別にする） */
      function PAL(i, g) { return (i + (g ? .75 : .25)) / 16; }   /* 単色の部材の色番号 → 材質6の種（g：つやあり） */
      function mm(a, b) { return a < b ? [a, b] : [b, a]; }
      /* at()：その場の座標で組んだ形を、回して置く */
      function xp(p) { return xf ? [xf.x + (p[0] * xf.c + p[2] * xf.s) * xf.k, xf.y + p[1] * xf.k, xf.z + (-p[0] * xf.s + p[2] * xf.c) * xf.k] : p; }
      function xn(n) { return xf ? [n[0] * xf.c + n[2] * xf.s, n[1], -n[0] * xf.s + n[2] * xf.c] : n; }
      function at(x, y, z, ang, fn, k) { var o = xf; xf = { x: x, y: y, z: z, c: Math.cos(ang), s: Math.sin(ang), k: k || 1 }; fn(); xf = o; }
      /* det()：近くでしか見えない細部。別の入れ物に入れ、近い区間だけ描く。軽い段階では作らない。中では乱数 R3 だけを使う */
      function det(fn) { if (lite) return; var o = v; v = vd; fn(); v = o; }
      function tri3(a, b, c, na, nb, nc, ua, ub, uc, mat, sd) {
        a = xp(a); b = xp(b); c = xp(c); na = xn(na); nb = xn(nb); nc = xn(nc);
        v.push(a[0], a[1], a[2], na[0], na[1], na[2], ua[0], ua[1], mat, sd, b[0], b[1], b[2], nb[0], nb[1], nb[2], ub[0], ub[1], mat, sd, c[0], c[1], c[2], nc[0], nc[1], nc[2], uc[0], uc[1], mat, sd);
      }
      function tri(a, b, c, n, ua, ub, uc, mat, sd) { tri3(a, b, c, n, n, n, ua, ub, uc, mat, sd); }
      /* 先細りの円柱（幹・枝・柱・脚・車輪） */
      function cyl(a, b, ra, rb, mat, sd, n, cap) {
        var d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]) || 1, j;
        d = [d[0] / l, d[1] / l, d[2] / l];
        var u = Math.abs(d[1]) < .9 ? [0, 1, 0] : [1, 0, 0];
        var w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], wl = Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2]);
        w = [w[0] / wl, w[1] / wl, w[2] / wl]; u = [w[1] * d[2] - w[2] * d[1], w[2] * d[0] - w[0] * d[2], w[0] * d[1] - w[1] * d[0]];
        n = n || 7;
        function ring(j) {
          var t = 2 * Math.PI * j / n, cs = Math.cos(t), sn = Math.sin(t), nr = [u[0] * cs + w[0] * sn, u[1] * cs + w[1] * sn, u[2] * cs + w[2] * sn];
          return [nr, [a[0] + nr[0] * ra, a[1] + nr[1] * ra, a[2] + nr[2] * ra], [b[0] + nr[0] * rb, b[1] + nr[1] * rb, b[2] + nr[2] * rb], t * ra];
        }
        for (j = 0; j < n; j++) {
          var p = ring(j), q = ring(j + 1);
          tri3(p[1], q[1], q[2], p[0], q[0], q[0], [p[3], 0], [q[3], 0], [q[3], l], mat, sd);
          tri3(p[1], q[2], p[2], p[0], q[0], p[0], [p[3], 0], [q[3], l], [p[3], l], mat, sd);
          if (cap) { tri(a, p[1], q[1], [-d[0], -d[1], -d[2]], [0, 0], [0, 0], [0, 0], mat, sd); tri(b, p[2], q[2], d, [0, 0], [0, 0], [0, 0], mat, sd); }
        }
      }
      /* なめらかな楕円体（人・花・鏡） */
      function ell(cx, cy, cz, rx, ry, rz, mat, sd, la, lo) {
        var P = [], i, j; la = la || 6; lo = lo || 9;
        for (i = 0; i <= la; i++) { P.push([]); for (j = 0; j <= lo; j++) {
          var th = Math.PI * i / la, ph = 2 * Math.PI * j / lo, sx = Math.sin(th) * Math.cos(ph), sy = Math.cos(th), sz = Math.sin(th) * Math.sin(ph);
          var nx = sx / rx, ny = sy / ry, nz = sz / rz, nn = Math.sqrt(nx * nx + ny * ny + nz * nz);
          P[i].push([[cx + sx * rx, cy + sy * ry, cz + sz * rz], [nx / nn, ny / nn, nz / nn], [ph * rx, sy * ry]]);
        } }
        for (i = 0; i < la; i++) for (j = 0; j < lo; j++) {
          var a = P[i][j], b = P[i][j + 1], c = P[i + 1][j + 1], d = P[i + 1][j];
          tri3(a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2], mat, sd); tri3(a[0], c[0], d[0], a[1], c[1], d[1], a[2], c[2], d[2], mat, sd);
        }
      }
      function quad(a, b, c, d, n, ua, ub, uc, ud, mat, sd) { tri(a, b, c, n, ua, ub, uc, mat, sd); tri(a, c, d, n, ua, uc, ud, mat, sd); }
      function box(x0, x1, y0, y1, z0, z1, mat, matTop, sd) {
        quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], [x0, y0], [x1, y0], [x1, y1], [x0, y1], mat, sd);
        quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [x0, y0], [x1, y0], [x1, y1], [x0, y1], mat, sd);
        quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [z0, y0], [z1, y0], [z1, y1], [z0, y1], mat, sd);
        quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], [z0, y0], [z1, y0], [z1, y1], [z0, y1], mat, sd);
        quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], [x0, z0], [x1, z0], [x1, z1], [x0, z1], matTop, sd);
      }
      function bx(x0, x1, y0, y1, z0, z1, mat, sd) {            /* 底のある箱 */
        box(x0, x1, y0, y1, z0, z1, mat, mat, sd);
        quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [x0, z0], [x1, z0], [x1, z1], [x0, z1], mat, sd);
      }
      /* 壁の面から外へ出る箱。F：{ax:'x'|'z', p:面の位置, d:外向き(±1)}。u は面に沿う向き、d0〜d1 は面からの出 */
      function fb(F, u0, u1, y0, y1, d0, d1, mat, sd) {
        var D = mm(F.p + F.d * d0, F.p + F.d * d1);
        if (F.ax === 'x') bx(D[0], D[1], y0, y1, u0, u1, mat, sd); else bx(u0, u1, y0, y1, D[0], D[1], mat, sd);
      }
      /* 建物の箱：窓の升目（幅2.7m）が壁の幅にちょうど収まるよう、模様の座標を伸び縮みさせる。戻り値は升目の数 [奥行き方向, 幅方向] */
      function bld(x0, x1, y1, z0, z1, mat, matTop, sd) {
        var nz = Math.max(1, Math.round((z1 - z0) / 2.7)), nx = Math.max(1, Math.round((x1 - x0) / 2.7)), uz = nz * 2.7, ux = nx * 2.7;
        quad([x0, 0, z0], [x1, 0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], [0, 0], [ux, 0], [ux, y1], [0, y1], mat, sd);
        quad([x0, 0, z1], [x1, 0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [0, 0], [ux, 0], [ux, y1], [0, y1], mat, sd);
        quad([x0, 0, z0], [x0, 0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [0, 0], [uz, 0], [uz, y1], [0, y1], mat, sd);
        quad([x1, 0, z0], [x1, 0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], [0, 0], [uz, 0], [uz, y1], [0, y1], mat, sd);
        quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], [x0, z0], [x1, z0], [x1, z1], [x0, z1], matTop, sd);
        return [nz, nx];
      }
      /* 輪（点の列）を順につないだなめらかな面（車体・人の体）。rings[i][j]=[x,y,z]。pick(i,j) が [材質,種] を返した升だけ描く。
         法線は隣の点から求め、輪の中心から外を向かせる */
      function skin(rings, pick) {
        var n = rings.length, m = rings[0].length, N = [], i, j;
        for (i = 0; i < n; i++) {
          var cx = 0, cy = 0, cz = 0; N.push([]);
          for (j = 0; j < m; j++) { cx += rings[i][j][0] / m; cy += rings[i][j][1] / m; cz += rings[i][j][2] / m; }
          for (j = 0; j < m; j++) {
            var a = rings[Math.max(i - 1, 0)][j], b = rings[Math.min(i + 1, n - 1)][j], c = rings[i][(j + m - 1) % m], d = rings[i][(j + 1) % m], p = rings[i][j];
            var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
            var nx = u[1] * w[2] - u[2] * w[1], ny = u[2] * w[0] - u[0] * w[2], nz = u[0] * w[1] - u[1] * w[0], l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
            if (nx * (p[0] - cx) + ny * (p[1] - cy) + nz * (p[2] - cz) < 0) l = -l;
            N[i].push([nx / l, ny / l, nz / l]);
          }
        }
        for (i = 0; i < n - 1; i++) for (j = 0; j < m; j++) {
          var j1 = (j + 1) % m, q = pick ? pick(i, j) : null; if (!q) continue;
          tri3(rings[i][j], rings[i + 1][j], rings[i + 1][j1], N[i][j], N[i + 1][j], N[i + 1][j1], [j * .1, i * .1], [j * .1, i * .1 + .1], [j * .1 + .1, i * .1 + .1], q[0], q[1]);
          tri3(rings[i][j], rings[i + 1][j1], rings[i][j1], N[i][j], N[i + 1][j1], N[i][j1], [j * .1, i * .1], [j * .1 + .1, i * .1 + .1], [j * .1 + .1, i * .1], q[0], q[1]);
        }
      }
      /* 模様の座標を、その面の左下からの長さにした箱（看板用） */
      function boxL(x0, x1, y0, y1, z0, z1, mat, sd) {
        var w = x1 - x0, h = y1 - y0, d = z1 - z0;
        quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], [0, 0], [w, 0], [w, h], [0, h], mat, sd);
        quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [0, 0], [w, 0], [w, h], [0, h], mat, sd);
        quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [0, 0], [d, 0], [d, h], [0, h], mat, sd);
        quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], [0, 0], [d, 0], [d, h], [0, h], mat, sd);
        quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], [0, 0], [w, 0], [w, d], [0, d], mat, sd);
      }
      /* 奥行きと高さの面の中を斜めに伸びる角材（遮断かん・×形の板・電線） */
      function beam(x, z0, y0, z1, y1, wx, wn, mat, sd) {
        var dz = z1 - z0, dy = y1 - y0, l = Math.sqrt(dz * dz + dy * dy) || 1, nz = -dy / l, ny = dz / l, h = wn / 2, xa = x - wx / 2, xb = x + wx / 2;
        var a0 = [z0 - nz * h, y0 - ny * h], a1 = [z0 + nz * h, y0 + ny * h], b0 = [z1 - nz * h, y1 - ny * h], b1 = [z1 + nz * h, y1 + ny * h];
        function P(xx, q) { return [xx, q[1], q[0]]; }
        quad(P(xa, a0), P(xa, b0), P(xa, b1), P(xa, a1), [-1, 0, 0], [0, 0], [l, 0], [l, wn], [0, wn], mat, sd);
        quad(P(xb, a0), P(xb, b0), P(xb, b1), P(xb, a1), [1, 0, 0], [0, 0], [l, 0], [l, wn], [0, wn], mat, sd);
        quad(P(xa, a1), P(xb, a1), P(xb, b1), P(xa, b1), [0, ny, nz], [0, 0], [0, wx], [l, wx], [l, 0], mat, sd);
        quad(P(xa, a0), P(xb, a0), P(xb, b0), P(xa, b0), [0, -ny, -nz], [0, 0], [0, wx], [l, wx], [l, 0], mat, sd);
      }
      function gable(x0, x1, y1, yr, z0, z1, alongZ, sd) {
        var o = .35, l;
        if (alongZ) {
          var xm = (x0 + x1) / 2, dx = xm - x0 + o, dy = yr - y1; l = Math.sqrt(dx * dx + dy * dy);
          var ye = y1 - dy * o / (xm - x0);
          quad([x0 - o, ye, z0 - o], [xm, yr, z0 - o], [xm, yr, z1 + o], [x0 - o, ye, z1 + o], [-dy / l, dx / l, 0], [0, z0], [l, z0], [l, z1], [0, z1], 1, sd);
          quad([x1 + o, ye, z0 - o], [xm, yr, z0 - o], [xm, yr, z1 + o], [x1 + o, ye, z1 + o], [dy / l, dx / l, 0], [0, z0], [l, z0], [l, z1], [0, z1], 1, sd);
          tri([x0, y1, z0], [x1, y1, z0], [xm, yr, z0], [0, 0, -1], [x0, y1], [x1, y1], [xm, yr], 5, sd);
          tri([x0, y1, z1], [x1, y1, z1], [xm, yr, z1], [0, 0, 1], [x0, y1], [x1, y1], [xm, yr], 5, sd);
        } else {
          var zm = (z0 + z1) / 2, dz = zm - z0 + o, dy2 = yr - y1; l = Math.sqrt(dz * dz + dy2 * dy2);
          var ye2 = y1 - dy2 * o / (zm - z0);
          quad([x0 - o, ye2, z0 - o], [x1 + o, ye2, z0 - o], [x1 + o, yr, zm], [x0 - o, yr, zm], [0, dz / l, -dy2 / l], [0, x0], [0, x1], [l, x1], [l, x0], 1, sd);
          quad([x0 - o, ye2, z1 + o], [x1 + o, ye2, z1 + o], [x1 + o, yr, zm], [x0 - o, yr, zm], [0, dz / l, dy2 / l], [0, x0], [0, x1], [l, x1], [l, x0], 1, sd);
          tri([x0, y1, z0], [x0, y1, z1], [x0, yr, zm], [-1, 0, 0], [z0, y1], [z1, y1], [zm, yr], 5, sd);
          tri([x1, y1, z0], [x1, y1, z1], [x1, yr, zm], [1, 0, 0], [z0, y1], [z1, y1], [zm, yr], 5, sd);
        }
        det(function () {                                  /* 軒の雨どいと、棟のかわら */
          if (alongZ) {
            bx(x0 - o - .1, x0 - o + .02, ye - .1, ye - .005, z0 - o, z1 + o, 6, PAL(8)); bx(x1 + o - .02, x1 + o + .1, ye - .1, ye - .005, z0 - o, z1 + o, 6, PAL(8));
            bx(xm - .1, xm + .1, yr - .02, yr + .07, z0 - o - .02, z1 + o + .02, 6, PAL(5));
          } else {
            bx(x0 - o, x1 + o, ye2 - .1, ye2 - .005, z0 - o - .1, z0 - o + .02, 6, PAL(8)); bx(x0 - o, x1 + o, ye2 - .1, ye2 - .005, z1 + o - .02, z1 + o + .1, 6, PAL(8));
            bx(x0 - o - .02, x1 + o + .02, yr - .02, yr + .07, zm - .1, zm + .1, 6, PAL(5));
          }
        });
      }
      /* 窓まわりの立体：枠・中桟・窓台。壁の模様の升目（n 個×fl 階）に合わせる。s0〜s1 は1階で戸がある範囲（そこは作らない） */
      function winGeo(F, a0, a1, n, fl, sd, s0, s1, house) {
        var cw = (a1 - a0) / n, i, k, fc = [PAL(8), PAL(15), PAL(5), PAL(11, 1)][Math.floor(hashf(sd * 91.7) * 4)];
        for (k = 0; k < fl; k++) for (i = 0; i < n; i++) {
          var u0 = a0 + (i + .2) * cw, u1 = a0 + (i + .8) * cw, y0 = k * 2.9 + .87, y1 = k * 2.9 + 2.262, um = (u0 + u1) / 2, r = R3();
          if (k === 0 && u1 > s0 && u0 < s1) continue;
          fb(F, u0 - .06, u1 + .06, y1 - .01, y1 + .07, 0, .07, 6, fc);
          fb(F, u0 - .09, u1 + .09, y0 - .07, y0, 0, .11, 6, fc);
          fb(F, u0 - .06, u0 + .03, y0, y1 - .01, 0, .05, 6, fc); fb(F, u1 - .03, u1 + .06, y0, y1 - .01, 0, .05, 6, fc);
          fb(F, um - .025, um + .025, y0, y1 - .01, 0, .035, 6, fc);
          if (!house) continue;
          if (r < .28) fb(F, u1 + .09, u1 + .09 + cw * .22, y0 - .03, y1 + .05, 0, .1, 6, PAL(12));     /* 雨戸をしまう箱 */
          else if (r < .42 && k > 0) {                                                           /* 窓の手すり */
            fb(F, u0 - .05, u1 + .05, y0 + .52, y0 + .56, .12, .16, 6, PAL(11, 1)); fb(F, u0 - .05, u1 + .05, y0 + .06, y0 + .1, .12, .16, 6, PAL(11, 1));
            for (var g = u0 - .05; g < u1 + .06; g += (u1 - u0 + .1) / 6) fb(F, g - .012, g + .012, y0 + .06, y0 + .56, .13, .15, 6, PAL(11, 1));
            fb(F, u0 - .05, u0 - .02, y0 + .52, y0 + .56, 0, .16, 6, PAL(11, 1)); fb(F, u1 + .02, u1 + .05, y0 + .52, y0 + .56, 0, .16, 6, PAL(11, 1));
          }
        }
      }
      function hashf(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
      function oct(x, y, z) {                              /* 向きを2つの数に畳む */
        var a = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1, u = x / a, w = y / a;
        return z >= 0 ? [u, w] : [(1 - Math.abs(w)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (w < 0 ? -1 : 1)];
      }
      function sst(e0, e1, x) { var t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }
      /* 葉のかたまり（でこぼこのある球）。sd は色、seed は形。C・Cr（木の中心と大きさ）を渡すと、
         法線を木の中心からの向きに寄せ、内側ほど暗くなるよう法線を短くする */
      function blob(cx, cy, cz, r, sd, seed, sy, la, lo, C, Cr) {
        var P = [], i, j; sy = sy || .85; la = la || 8; lo = lo || 13;
        for (i = 0; i <= la; i++) { P.push([]); for (j = 0; j <= lo; j++) {
          var th = Math.PI * i / la, ph = 2 * Math.PI * (j % lo) / lo, k = r * (.86 + .28 * hashf(seed * 31 + i * 7 + (j % lo) * 13));
          if (i === 0 || i === la) k = r * .9;
          var nx = Math.sin(th) * Math.cos(ph), ny = Math.cos(th), nz = Math.sin(th) * Math.sin(ph);
          var px = cx + nx * k, py = cy + ny * k * sy, pz = cz + nz * k, ao, oc = oct(nx, ny, nz);
          if (C) {
            var dx = px - C[0], dy = py - C[1], dz = pz - C[2], dl = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
            ao = (.42 + .58 * sst(.3, .95, dl / Cr)) * (.76 + .24 * sst(-.6, .3, dy / Cr));
            oc = oct(dx / dl, dy / dl, dz / dl);
          } else ao = .62 + .12 * sst(-.3, .5, ny);            /* 茂み・生け垣（すき間はあけない） */
          P[i].push([[px, py, pz], [nx * ao, ny * ao, nz * ao], oc]);
        } }
        for (i = 0; i < la; i++) for (j = 0; j < lo; j++) {
          var a = P[i][j], b = P[i][j + 1], c = P[i + 1][j + 1], d = P[i + 1][j];
          [a, b, c, a, c, d].forEach(function (q) { v.push(q[0][0], q[0][1], q[0][2], q[1][0], q[1][1], q[1][2], q[2][0], q[2][1], 2, sd); });
        }
      }
      function cone(cx, y0, cz, r, y1, sd, lo) {
        var j, hh = y1 - y0, l = Math.sqrt(hh * hh + r * r), ny = r / l, nr = hh / l; lo = lo || 9;
        for (j = 0; j < lo; j++) {
          var p0 = 2 * Math.PI * j / lo, p1 = 2 * Math.PI * (j + 1) / lo, pm = (p0 + p1) / 2;
          var A = [cx + Math.cos(p0) * r, y0, cz + Math.sin(p0) * r], B = [cx + Math.cos(p1) * r, y0, cz + Math.sin(p1) * r], T = [cx, y1, cz];
          [[A, p0, 1], [B, p1, 1], [T, pm, .5]].forEach(function (q) { var oc = oct(Math.cos(q[1]) * nr, ny, Math.sin(q[1]) * nr); v.push(q[0][0], q[0][1], q[0][2], Math.cos(q[1]) * nr * q[2], ny * q[2], Math.sin(q[1]) * nr * q[2], oc[0], oc[1], 2, sd); });
        }
      }
      /* 木。far：遠くに置く木（葉のかたまりを減らす）。nw：あとから足した木（建物の並びを決める乱数 R を使わない） */
      function tree(x, z, sd, far, nw) {
        var h, r, con, i, k, n0;
        if (lite) { if (nw) return; far = true; }             /* 軽い段階：足した木は置かず、葉のかたまりを減らす */
        if (nw) { h = 2.4 + R2() * 1.8; r = 1.3 + R2() * 1.0; con = R2() < .16; }
        else {                                             /* これまでと同じ回数だけ R を進める */
          h = 2.4 + R() * 1.8; r = 1.3 + R() * 1.0; con = R() < .16;
          if (con) R(); else { R(); n0 = 8 + (R() * 4 | 0); for (i = 0; i < n0 * 5; i++) R(); }
        }
        if (con) {                                         /* 針葉樹：段を重ねる */
          var sc = .02 + .01 * R2(), nt = 5 + (R2() * 2 | 0), hh = r * 3.3;
          cyl([x, 0, z], [x, 1.4, z], .15, .11, 4, sd, 6);
          for (i = 0; i < nt; i++) {
            var y0 = 1.0 + hh * .78 * i / nt, rr = r * (1 - .8 * i / nt) * (.92 + .16 * R2());
            cone(x + (R2() - .5) * .12, y0, z + (R2() - .5) * .12, rr, y0 + hh * (.42 - .12 * i / nt), sc, 11);
          }
          return;
        }
        var tall = R2() < .3; if (tall) { h += 1.3; r *= .9; }
        var lx = (R2() - .5) * .5, lz = (R2() - .5) * .5, top = [x + lx, h, z + lz], mid = [x + lx * .35, h * .5, z + lz * .35];
        cyl([x, 0, z], [x, .3, z], .30, .19, 4, sd, 7); cyl([x, .25, z], mid, .19, .155, 4, sd, 7); cyl(mid, top, .155, .11, 4, sd, 7);
        var Cc = [top[0], h + r * (tall ? .95 : .7), top[2]], Cr = r * 1.2;
        var nb = far ? 3 : 4 + (R2() * 3 | 0), a0 = R2() * 6.283;
        blob(Cc[0], Cc[1] + r * .1, Cc[2], r * .66, sd, R2(), tall ? 1.05 : .85, far ? 6 : 8, far ? 10 : 13, Cc, Cr);
        for (i = 0; i < nb; i++) {                          /* 枝と、その先の葉 */
          var an = a0 + i * 6.283 / nb + (R2() - .5) * .7, el = tall ? .75 + R2() * .45 : .3 + R2() * .6, len = r * (tall ? 1.0 + R2() * .3 : .78 + R2() * .3), ce = Math.cos(el);
          var s0 = [top[0], h - .15 - R2() * .7, top[2]];
          var e = [top[0] + Math.cos(an) * ce * len, s0[1] + Math.sin(el) * len + .2, top[2] + Math.sin(an) * ce * len];
          cyl(s0, e, .075, .028, 4, sd, 5);
          blob(e[0], e[1] + r * .1, e[2], r * (.42 + R2() * .14), sd, R2(), .85, lite ? 5 : 6, lite ? 8 : 10, Cc, Cr);
          var m = far ? 1 : 2 + (R2() * 2 | 0);
          for (k = 0; k < m; k++) {
            var a2 = R2() * 6.283, e2 = -.4 + R2() * 1.3, d2 = r * (.32 + R2() * .16), c2 = Math.cos(e2);
            blob(e[0] + Math.cos(a2) * c2 * d2, e[1] + Math.sin(e2) * d2, e[2] + Math.sin(a2) * c2 * d2, r * (.26 + R2() * .16), sd, R2(), .85, 5, 8, Cc, Cr);
          }
        }
        for (i = 0; i < (far ? 2 : 4); i++) {               /* 上を埋める */
          var a3 = R2() * 6.283, d3 = r * (.3 + R2() * .3);
          blob(Cc[0] + Math.cos(a3) * d3, Cc[1] + r * (.35 + R2() * .25), Cc[2] + Math.sin(a3) * d3, r * (.34 + R2() * .16), sd, R2(), .85, 5, 8, Cc, Cr);
        }
      }
      function bush(x, z, r, sd) { blob(x, r * .55, z, r, sd, R(), .7, lite ? 4 : 5, lite ? 7 : 9); }
      /* 車：側面の輪郭（後ろ→前、長さと高さ）を幅の方向に押し出す。前は +z。kind 0 ハッチバック 1 軽の箱形 2 セダン */
      var CARC = [15, 11, 5, 13, 2, 12, 11, 15];
      /* Blender で作った車の形（jaynet_car_mesh.js）。読み込めていて、軽い段階でないときだけ使う。役割番号 → 色 */
      /* 役割番号 → [色番号, 質感]。質感：0 塗装 1 ガラス 2 金属の鏡面 3 つや消し 4 灯のレンズ 5 つやのある樹脂 */
      var CMC = [], CROLE = [[0, 0], [9, 1], [5, 3], [11, 0], [15, 4], [2, 4], [15, 5], [7, 4], [11, 2], [5, 3], [5, 1]];
      function carMesh(kind, col) {
        var m = CMC[kind], i, t, k, q = [];
        if (!m) {
          var s = atob(win.JaynetCarMesh[kind]), n = s.length, b = new Uint8Array(n); for (i = 0; i < n; i++) b[i] = s.charCodeAt(i);
          var dv = new DataView(b.buffer), nv0 = dv.getUint32(0, true), o = 8 + nv0 * 11; o += o % 2;
          m = CMC[kind] = { d: dv, nv: nv0, ni: dv.getUint32(4, true), o: o };
        }
        var d = m.d, nv = m.nv;
        for (t = 0; t < m.ni; t += 3) {
          for (k = 0; k < 3; k++) {
            var vi = d.getUint16(m.o + (t + k) * 2, true), po = 8 + vi * 6, no = 8 + nv * 6 + vi * 3;
            q[k] = [[d.getInt16(po, true) / 4096, d.getInt16(po + 2, true) / 4096, d.getInt16(po + 4, true) / 4096], [d.getInt8(no) / 127, d.getInt8(no + 1) / 127, d.getInt8(no + 2) / 127], d.getUint8(8 + nv * 9 + vi), d.getUint8(8 + nv * 10 + vi) / 255];
          }
          var r = CROLE[q[0][2]], ty = r[1];
          tri3(q[0][0], q[1][0], q[2][0], q[0][1], q[1][1], q[2][1], [q[0][3], ty], [q[1][3], ty], [q[2][3], ty], 12, PAL(q[0][2] ? r[0] : col));
        }
      }
      function car(kind, col) {
        if (!lite && win.JaynetCarMesh) { carMesh(kind, col); return; }
        var C = kind === 0 ? { L: 4.2, W: 1.7, H: 1.48, belt: .92, nose: .7, tail: .9, r0: .1, r1: .55, f0: 2.3, f1: 3.1, b: 1.45, wr: .8, wf: 3.38, tw: .22 }
          : kind === 1 ? { L: 3.4, W: 1.47, H: 1.76, belt: .98, nose: .8, tail: .98, r0: .05, r1: .2, f0: 2.55, f1: 3.02, b: 1.42, wr: .62, wf: 2.78, tw: .1 }
            : { L: 4.55, W: 1.72, H: 1.42, belt: .9, nose: .7, tail: .88, r0: .75, r1: 1.35, f0: 2.75, f1: 3.45, b: 2.05, wr: .85, wf: 3.7, tw: .22 };
        var L = C.L, hw = C.W / 2, P = PAL(col, 1), G = PAL(9), K = PAL(5), i, j, NS = lite ? 9 : 16, MB = lite ? 12 : 16, rings = [];
        function sup(a, e) { var c = Math.cos(a), q = Math.sin(a); return [(c < 0 ? -1 : 1) * Math.pow(Math.abs(c), e), (q < 0 ? -1 : 1) * Math.pow(Math.abs(q), e)]; }
        function topY(z) { return z < C.r0 ? C.tail + (C.belt - C.tail) * z / C.r0 : z < C.f1 ? C.belt : C.belt - .03 + (C.nose - C.belt + .03) * Math.pow((z - C.f1) / (L - C.f1), 1.6); }
        /* 車体の下半分：前後の端を絞って丸める */
        for (i = 0; i <= NS; i++) {
          var z = L * (.5 - .5 * Math.cos(Math.PI * i / NS)), e = Math.min(z, L - z), sc = .8 + .2 * sst(0, .32, e), yt = topY(z) * (.9 + .1 * sst(0, .25, e)), yb = .2 + .1 * (1 - sst(0, .3, e)), rg = [];
          for (j = 0; j < MB; j++) { var q = sup(2 * Math.PI * j / MB, .3); rg.push([hw * sc * q[0] * (1 - .05 * Math.max(q[1], 0)), (yt + yb) / 2 + (yt - yb) / 2 * q[1], z - L / 2]); }
          rings.push(rg);
        }
        skin(rings, function () { return [6, P]; });
        [0, NS].forEach(function (k) {                       /* 前と後ろの面 */
          var rg = rings[k], cy = (rg[MB / 4][1] + rg[3 * MB / 4][1]) / 2, n = [0, 0, k ? 1 : -1];
          for (j = 0; j < MB; j++) tri([0, cy, rg[0][2]], rg[j], rg[(j + 1) % MB], n, [0, 0], [0, 0], [0, 0], 6, P);
        });
        /* 客室：上半分だけ使う。横は窓ガラス、角と屋根は塗装、前後はガラス */
        function cab(z, hh) { var rg = []; for (j = 0; j < 16; j++) { var q = sup(2 * Math.PI * j / 16, .3), sy = Math.max(q[1], 0); rg.push([(hw - .04 - C.tw * sy * Math.min(1, hh / .3)) * q[0], C.belt - .015 + hh * (q[1] > 0 ? q[1] : q[1] * .1), z - L / 2]); } return rg; }
        var rh = C.H - C.belt;
        skin([cab(C.r0, .03), cab(C.r1, rh - .02), cab(C.b - .05, rh), cab(C.b + .05, rh), cab(C.f0, rh - .01), cab(C.f1, .03)], function (si, sj) {
          if (sj > 7) return null;
          var side = sj === 0 || sj === 7, top = sj === 3 || sj === 4;
          if (si === 0 || si === 4) return [6, top || side ? G : P];
          if (si === 2) return [6, P];
          return [6, side ? G : P];
        });
        [-1, 1].forEach(function (sx) {
          [C.wr, C.wf].forEach(function (zw) {
            var zc = zw - L / 2, xa = sx * (hw + .004), k2;
            for (k2 = 0; k2 < 10; k2++) {                     /* 車輪の上の暗いくぼみ */
              var a0 = -.14 + k2 * .342, a1 = a0 + .342;
              tri([xa, .31, zc], [xa, .31 + Math.sin(a0) * .39, zc + Math.cos(a0) * .39], [xa, .31 + Math.sin(a1) * .39, zc + Math.cos(a1) * .39], [sx, 0, 0], [0, 0], [0, 0], [0, 0], 6, K);
            }
            cyl([sx * (hw - .2), .31, zc], [sx * (hw + .02), .31, zc], .31, .31, 6, K, lite ? 10 : 16, 1);                  /* タイヤ */
            cyl([sx * (hw + .02), .31, zc], [sx * (hw + .032), .31, zc], .2, .185, 6, PAL(11, 1), lite ? 8 : 12, 1);        /* ホイール */
            if (!lite) cyl([sx * (hw + .032), .31, zc], [sx * (hw + .04), .31, zc], .055, .05, 6, K, 8, 1);
          });
          ell(sx * (hw * .8 - .26), topY(L) * .9 - .14, L / 2 - .035, .2, .075, .06, 6, PAL(15, 1), 4, 7);                    /* 前の灯 */
          ell(sx * (hw * .8 - .24), C.tail * .9 - .15, -L / 2 + .035, .18, .08, .06, 6, PAL(2, 1), 4, 7);                    /* 後ろの灯 */
          if (lite) return;
          ell(sx * (hw + .07), C.belt + .07, C.f1 - L / 2 - .2, .06, .05, .09, 6, P, 4, 6);                                 /* 鏡 */
          [C.b, C.f1 - .12].concat(kind === 1 ? [] : [C.r1 - .15]).forEach(function (zq) { bx(Math.min(sx * (hw - .02), sx * (hw + .003)), Math.max(sx * (hw - .02), sx * (hw + .003)), .34, C.belt - .04, zq - L / 2 - .006, zq - L / 2 + .006, 6, K); });   /* 戸の境 */
          [C.b - .22, C.f1 - .34].forEach(function (zq) { bx(Math.min(sx * (hw - .02), sx * (hw + .012)), Math.max(sx * (hw - .02), sx * (hw + .012)), C.belt - .16, C.belt - .13, zq - L / 2 - .07, zq - L / 2 + .07, 6, PAL(11, 1)); });   /* 取っ手 */
        });
        bx(-.3, .3, .54, .64, L / 2 - .05, L / 2 + .012, 6, K);                                                            /* 前の空気取り入れ口 */
        bx(-.17, .17, .36, .49, L / 2 - .02, L / 2 + .016, 6, PAL(15)); bx(-.17, .17, .5, .63, -L / 2 - .016, -L / 2 + .02, 6, PAL(15));   /* 番号の板（無地） */
        bx(-hw + .1, hw - .1, .13, .24, -L / 2 + .3, L / 2 - .3, 6, K);                                                     /* 床下 */
      }
      /* 自転車（前は +z） */
      function bike(col) {
        if (lite) return;
        var K = PAL(5), C = PAL(col, 1), M = PAL(11), i;
        function ring(zc) { for (i = 0; i < 12; i++) { var a0 = i * .5236, a1 = a0 + .5236; beam(0, zc + Math.cos(a0) * .33, .33 + Math.sin(a0) * .33, zc + Math.cos(a1) * .33, .33 + Math.sin(a1) * .33, .035, .035, 6, K); } }
        ring(-.52); ring(.52);
        beam(0, -.05, .30, -.18, .88, .03, .035, 6, C); beam(0, -.05, .30, .38, .78, .03, .04, 6, C);
        beam(0, .40, .84, .52, .33, .03, .03, 6, M); beam(0, .37, .72, .33, 1.04, .03, .03, 6, M);
        beam(0, -.05, .30, -.52, .33, .03, .03, 6, C); beam(0, -.52, .33, -.17, .76, .03, .03, 6, C);
        box(-.25, .25, 1.02, 1.05, .31, .34, 6, 6, M); box(-.07, .07, .88, .93, -.31, -.06, 6, 6, K);
        box(-.15, .15, .74, .96, .5, .78, 6, 6, M);                                                                        /* 前のかご */
        beam(0, -.52, .33, -.52, .68, .1, .02, 6, M); box(-.1, .1, .66, .68, -.78, -.42, 6, 6, M);                          /* 荷台 */
        beam(.09, -.3, .0, -.42, .3, .02, .02, 6, M);                                                                      /* スタンド */
      }
      /* 人（前は +z）。上着・ズボン・髪の色番号。pose：0 立つ 1 手元を見る 2 歩く 3 かばんを持つ */
      function person(top, bot, hair, pose) {
        var S = PAL(10), T = PAL(top), B = PAL(bot), K = PAL(5), M = lite ? 6 : 9, walk = pose === 2 ? 1 : 0;
        function tube(st, sd) {
          skin(st.map(function (q) { var r = [], j; for (j = 0; j < M; j++) { var a = 2 * Math.PI * j / M; r.push([q[0] + Math.cos(a) * q[3], q[1], q[2] + Math.sin(a) * q[4]]); } return r; }), function () { return [6, sd]; });
        }
        [-1, 1].forEach(function (sx) {
          var dz = walk * sx * .17;
          tube([[sx * .085, .07, dz, .04, .05], [sx * .088, .3, dz * .8, .056, .062], [sx * .09, .5, dz * .55, .05, .056], [sx * .095, .72, dz * .22, .074, .08], [sx * .09, .93, 0, .08, .09]], B);
          ell(sx * .085, .045, dz + .045, .048, .045, .125, 6, K, 4, 7);                                    /* 靴 */
          if (pose === 1 && sx > 0) {                                                                       /* 手元を見る：ひじを曲げる */
            tube([[.235, 1.13, .02, .04, .042], [.215, 1.38, 0, .05, .055], [.19, 1.44, 0, .03, .04]], T);
            cyl([.235, 1.13, .03], [.14, 1.29, .24], .04, .032, 6, T, 7); ell(.13, 1.32, .26, .034, .045, .034, 6, S, 4, 6);
            bx(.09, .16, 1.31, 1.44, .285, .297, 6, K);
          } else {
            var az = -dz * 1.25;
            tube([[sx * .247, .9, .03 + az, .03, .032], [sx * .24, 1.13, az * .5, .04, .042], [sx * .215, 1.38, 0, .05, .055], [sx * .19, 1.44, 0, .03, .04]], T);
            ell(sx * .249, .84, .035 + az, .032, .055, .04, 6, S, 4, 6);
          }
        });
        tube([[0, pose === 3 ? .78 : .86, 0, pose === 3 ? .175 : .16, .108], [0, 1.02, 0, .142, .096], [0, 1.22, .005, .168, .112], [0, 1.36, 0, .186, .105], [0, 1.44, 0, .12, .085], [0, 1.475, 0, .055, .055]], T);
        if (pose === 3) ell(-.3, .78, .02, .06, .15, .2, 6, PAL(hair === 5 ? 12 : 5), 5, 8);                 /* 手さげ */
        cyl([0, 1.45, 0], [0, 1.535, 0], .047, .045, 6, S, 7);
        ell(0, 1.62, .008, .083, .108, .096, 6, S, lite ? 5 : 8, lite ? 8 : 12);
        ell(0, 1.648, -.016, .09, .094, .1, 6, PAL(hair), lite ? 5 : 7, lite ? 8 : 12);
      }
      /* 鉢植え */
      function planter(x, z, sd) {
        if (lite) { R2(); R2(); return; }
        box(x - .16, x + .16, 0, .28, z - .3, z + .3, 6, 6, PAL(7));
        blob(x, .42, z, .25, sd, R2(), .8, 4, 7);
        var c = PAL([14, 1, 15, 2][R2() * 4 | 0]), k;
        for (k = 0; k < 4; k++) ell(x + (R2() - .5) * .2, .58 + R2() * .1, z + (R2() - .5) * .44, .05, .04, .05, 6, c, 3, 5);
      }
      function parapet(x0, x1, h, z0, z1) {
        box(x0, x1, h, h + .45, z0, z0 + .18, 3, 3, .35); box(x0, x1, h, h + .45, z1 - .18, z1, 3, 3, .35);
        box(x0, x0 + .18, h, h + .45, z0, z1, 3, 3, .35); box(x1 - .18, x1, h, h + .45, z0, z1, 3, 3, .35);
      }

      [-1, 1].forEach(function (s) {
        var c0 = s < 0 ? 0 : base;                         /* その側の線路の中心 */
        var fenceX = c0 + s * 4.6, front = c0 + s * (s < 0 ? 12.5 : 8.2), z, sd, tw = -s, lots = [];   /* tw：線路の方を向く向き。lots：手前の列の区画（始まり・終わり・奥行き） */
        function span(d0, d1) { return mm(front + s * d0, front + s * d1); }
        function road(z0, z1) { return s > 0 && z0 < CZ + 6 && z1 > CZ - 6; }               /* 右側は踏切の道が奥へ抜ける */
        /* ベランダ：床と手すり壁 */
        function bal(face, y0, z0, z1, bsd) {
          var X = mm(face, face + tw * .95), Xp = mm(face + tw * .89, face + tw * .95);
          box(X[0], X[1], y0 - .12, y0, z0, z1, 3, 3, .4);
          box(Xp[0], Xp[1], y0, y0 + 1.1, z0, z1, 9, 9, bsd);
          box(X[0], X[1], y0, y0 + 1.1, z0, z0 + .06, 9, 9, bsd); box(X[0], X[1], y0, y0 + 1.1, z1 - .06, z1, 9, 9, bsd);
        }
        /* 柵（コンクリートの低い壁）。線路の曲がりに沿わせるため短く区切り、踏切の所は空ける */
        for (z = 0; z < TOWN_P; z += 4) { if (z >= CZ - 4 && z < CZ + 4) continue; box(fenceX - .07, fenceX + .07, 0, .8, z, z + 4, 3, 3, .3); }
        /* 手前の列：家・集合住宅・店・木 */
        z = 3 + R() * 6;
        while (z < TOWN_P - 17) {
          var lot = 7 + R() * 8, r = R(), X, h, w, face, k, q; sd = R();
          if (road(z - 1, z + lot + 1)) { z = CZ + 6.5 + R() * 2; continue; }
          if (r < .46) {
            /* 家 */
            var v0 = v.length, vd0 = vd.length;
            var two = R() >= .25; w = 6 + R() * 3; h = two ? 5.8 : 2.9; X = span(.6, .6 + w);
            var gz = bld(X[0], X[1], h, z, z + lot, 0, 1, sd), hx0 = X[0], hx1 = X[1];
            gable(X[0], X[1], h, h + 1.5 + R() * 1.1, z, z + lot, R() < .55, sd);
            face = s < 0 ? X[1] : X[0];
            if (two && R() < .6) { q = z + .6 + R() * (lot - 4.4); bal(face, 2.95, q, q + 3 + R() * .6, sd); }
            q = z + 1 + R() * (lot - 3); X = mm(face, face + tw * .8); var dq = q, acq = -1;
            box(X[0], X[1], 2.25, 2.33, q, q + 1.6, 6, 6, PAL(8));                              /* 玄関のひさし */
            X = mm(face, face + tw * .045); box(X[0], X[1], 0, 2.05, q + .35, q + 1.25, 6, 6, PAL([12, 13, 5, 7][R2() * 4 | 0], 1));   /* 玄関の戸 */
            X = mm(face + tw * .045, face + tw * .075); box(X[0], X[1], .95, 1.07, q + 1.08, q + 1.15, 6, 6, PAL(11, 1));
            X = mm(face, face + tw * .7); box(X[0], X[1], 0, .16, q + .1, q + 1.5, 3, 3, .4);                                     /* 玄関の段 */
            X = mm(face + tw * .03, face - tw * (w + .03)); box(X[0], X[1], 0, .32, z - .03, z + lot + .03, 3, 3, .43);           /* 基礎 */
            cyl([face + tw * .06, .1, z + .14], [face + tw * .06, h, z + .14], .04, .04, 6, PAL(8), 6); cyl([face + tw * .06, .1, z + lot - .14], [face + tw * .06, h, z + lot - .14], .04, .04, 6, PAL(8), 6);   /* 雨どい */
            if (R() < .7) { q = z + .5 + R() * (lot - 1.6); acq = q; X = mm(face, face + tw * .32); box(X[0], X[1], 0, .62, q, q + .8, 6, 6, PAL(0)); }   /* 室外機 */
            if (R() < .5) {                                                                     /* アンテナ */
              var ax = face - tw * (w * .5), aq = z + lot * (.3 + R() * .4), ay = h + 1.2;
              box(ax - .02, ax + .02, ay, ay + 2.4, aq - .02, aq + .02, 4, 4, .5);
              box(ax - .5, ax + .5, ay + 2.1, ay + 2.14, aq - .02, aq + .02, 4, 4, .5); box(ax - .35, ax + .35, ay + 1.8, ay + 1.84, aq - .02, aq + .02, 4, 4, .5);
            }
            var hedge = R() < .45;
            if (hedge) for (q = z + .5; q < z + lot - .4; q += .85) bush(front + s * .05, q, .5 + R() * .12, sd);   /* 生け垣 */
            det(function () {                                                                   /* 家の細部（近くだけ描く） */
              var F = { ax: 'x', p: face, d: tw }, F2 = { ax: 'x', p: face + tw * .32, d: tw }, g;
              winGeo(F, z, z + lot, gz[0], two ? 2 : 1, sd, dq - .1, dq + 1.7, 1);
              winGeo({ ax: 'z', p: z, d: -1 }, hx0, hx1, gz[1], two ? 2 : 1, sd, 0, 0, 1);
              fb(F, dq + .27, dq + .35, 0, 2.13, 0, .08, 6, PAL(5)); fb(F, dq + 1.25, dq + 1.33, 0, 2.13, 0, .08, 6, PAL(5)); fb(F, dq + .27, dq + 1.33, 2.05, 2.13, 0, .08, 6, PAL(5));   /* 戸の枠 */
              ell(face + tw * .09, 1.95, dq + .12, .05, .075, .05, 6, PAL(15), 4, 6);                          /* 玄関の灯 */
              fb(F, dq + 1.4, dq + 1.66, 1.02, 1.24, 0, .13, 6, PAL([2, 11, 5][R3() * 3 | 0], 1));            /* 郵便受け */
              g = z + .3 + R3() * (lot - 1); fb(F, g, g + .32, 1.1, 1.52, 0, .13, 6, PAL(8));                  /* 電気の計器 */
              if (acq >= 0) {                                                                                  /* 室外機：吹き出し口と配管 */
                fb(F2, acq + .1, acq + .5, .1, .52, 0, .006, 6, PAL(5)); fb(F2, acq + .13, acq + .47, .13, .49, .006, .012, 6, PAL(8));
                cyl([face + tw * .04, .5, acq + .74], [face + tw * .04, two ? 4.2 : 2.3, acq + .74], .03, .03, 6, PAL(15), 5);
              }
              if (R3() < .45) {                                                                                /* ガスの容器 */
                g = z + lot - .5 - R3() * 1.2;
                [0, .36].forEach(function (o2) { cyl([face + tw * .22, .02, g - o2], [face + tw * .22, 1.02, g - o2], .15, .15, 6, PAL(8), 9, 1); cyl([face + tw * .22, 1.02, g - o2], [face + tw * .22, 1.14, g - o2], .06, .05, 6, PAL(11), 6, 1); });
              }
              if (!hedge) {                                                                                    /* 道ぎわの低い塀と門の柱 */
                var Xw = mm(front + s * .0, front + s * .13);
                if (dq - .15 > z + .1) { bx(Xw[0], Xw[1], 0, .95, z + .05, dq - .15, 3, .47); bx(Xw[0] - .015, Xw[1] + .015, .95, 1.0, z + .05, dq - .15, 3, .55); }
                if (dq + 1.75 < z + lot - .1) { bx(Xw[0], Xw[1], 0, .95, dq + 1.75, z + lot - .05, 3, .47); bx(Xw[0] - .015, Xw[1] + .015, .95, 1.0, dq + 1.75, z + lot - .05, 3, .55); }
                bx(Xw[0] - .05, Xw[1] + .05, 0, 1.25, dq - .38, dq - .15, 3, .6); bx(Xw[0] - .05, Xw[1] + .05, 0, 1.25, dq + 1.75, dq + 1.98, 3, .6);
              }
            });
            if (R2() < .2 && lot > 8) {                                                           /* この区画は駐車場にする（家の形は捨てる） */
              v.length = v0; vd.length = vd0; w = 6.6;
              X = span(.3, 6.6); box(X[0], X[1], 0, .03, z, z + lot, 6, 6, PAL(6));
              for (q = z + .5; q <= z + lot - .3; q += 2.6) {
                X = span(.6, 5.6); box(X[0], X[1], .03, .036, q - .05, q + .05, 6, 6, PAL(0));
                if (q + 2.6 <= z + lot - .3 && R2() < .68) (function (qc, kd, cc, ang) { at(front + s * 3.2, .03, qc, ang, function () { car(kd, cc); }); })(q + 1.3, R2() * 3 | 0, CARC[R2() * CARC.length | 0], (R2() < .7 ? -s : s) * Math.PI / 2);
              }
            } else {
              if (R2() < .6) { k = 2 + (R2() * 2 | 0); while (k--) planter(face + tw * .32, z + .6 + R2() * (lot - 1.2), sd + .07); }   /* 鉢植え */
              if (R2() < .4) (function (qc, cc, ang) { at(face + tw * .6, 0, qc, ang, function () { bike(cc); }); })(z + 1 + R2() * (lot - 2), [3, 2, 11, 5, 4][R2() * 5 | 0], R2() < .5 ? 0 : Math.PI);   /* 自転車 */
            }
            lots.push([z, z + lot, w + 1]);
          } else if (r < .76) {
            /* 集合住宅 */
            var fl = 3 + (R() * 4 | 0); h = fl * 2.9 + .55; w = 9 + R() * 5; X = span(1.4, 1.4 + w);
            var ga = bld(X[0], X[1], h, z, z + lot, 0, 3, sd), ax0 = X[0], ax1 = X[1];
            parapet(X[0], X[1], h, z, z + lot);
            face = s < 0 ? X[1] : X[0];
            det(function () {                                                                   /* 集合住宅の細部（近くだけ描く） */
              var F = { ax: 'x', p: face, d: tw }, qe = z + lot * .5 - 1.1, g, n;
              winGeo(F, z, z + lot, ga[0], fl, sd, qe - .4, qe + 2.6, 0);
              winGeo({ ax: 'z', p: z, d: -1 }, ax0, ax1, ga[1], fl, sd, 0, 0, 0);
              for (g = 1; g < fl; g++) fb(F, z + .28, z + lot - .28, g * 2.9 + 1.15, g * 2.9 + 1.2, .86, .99, 6, PAL(11, 1));   /* 手すり壁の笠木 */
              fb(F, qe - 1.0, qe - .35, .95, 1.55, 0, .16, 6, PAL(11, 1));                                    /* 集合の郵便受け */
              [.3, .72].forEach(function (t) { cyl([face + tw * .06, .1, z + lot * t], [face + tw * .06, h, z + lot * t], .035, .035, 6, PAL(15), 5); });   /* 縦の配管 */
              n = 2 + (R3() * 4 | 0); g = z + 1 + R3() * 2;                                                    /* 屋上の室外機 */
              while (n-- && g < z + lot - 1.5) { var xr = face - tw * (1.2 + R3() * 1.5), Xr = mm(xr, xr - tw * .4); bx(Xr[0], Xr[1], h + .08, h + .85, g, g + .9, 6, PAL(0)); bx(Xr[0] - .02, Xr[1] + .02, h, h + .08, g + .1, g + .8, 6, PAL(5)); g += 1.3 + R3() * 1.5; }
              var Xp = face - tw * .09;                                                                         /* 屋上の手すり */
              for (g = z + .2; g < z + lot; g += (lot - .4) / Math.ceil(lot / 2.2)) cyl([Xp, h + .45, g], [Xp, h + 1.05, g], .018, .018, 6, PAL(11), 4);
              bx(Xp - .018, Xp + .018, h + 1.03, h + 1.07, z + .2, z + lot - .2, 6, PAL(11)); bx(Xp - .012, Xp + .012, h + .72, h + .75, z + .2, z + lot - .2, 6, PAL(11));
            });
            (function () {
              var Xf = mm(face + tw * .04, face - tw * (w + .04)); box(Xf[0], Xf[1], 0, .4, z - .04, z + lot + .04, 3, 3, .42);     /* 基礎 */
              cyl([face + tw * .07, .1, z + .12], [face + tw * .07, h, z + .12], .05, .05, 6, PAL(8), 6); cyl([face + tw * .07, .1, z + lot - .12], [face + tw * .07, h, z + lot - .12], .05, .05, 6, PAL(8), 6);   /* 雨どい */
              var qe = z + lot * .5 - 1.1, Xe = mm(face, face + tw * .06); box(Xe[0], Xe[1], 0, 2.3, qe, qe + 2.2, 6, 6, PAL(9));    /* 入口のガラス戸 */
              Xe = mm(face + tw * .06, face + tw * .09); box(Xe[0], Xe[1], 0, 2.3, qe + 1.07, qe + 1.13, 6, 6, PAL(11, 1)); box(Xe[0], Xe[1], 2.3, 2.42, qe - .1, qe + 2.3, 6, 6, PAL(11, 1));
              Xe = mm(face, face + tw * 1.3); box(Xe[0], Xe[1], 2.5, 2.62, qe - .4, qe + 2.6, 3, 3, .4);                           /* 入口のひさし */
            })();
            var tx0 = X[0] + 1 + R() * (w - 5), tz = z + 1 + R() * (lot - 4.5);
            box(tx0, tx0 + 3, h, h + 2.3, tz, tz + 3.2, 5, 3, sd);                              /* 階段室 */
            if (R() < .6) { q = X[0] + .8 + R() * (w - 3); box(q, q + 1.5, h + .5, h + 2.0, z + .8, z + 2.3, 6, 6, PAL(8)); box(q + .2, q + 1.3, h, h + .5, z + 1, z + 2.1, 4, 4, .5); }   /* 水のタンク */
            for (k = 1; k < fl; k++) {
              bal(face, k * 2.9 + .05, z + .3, z + lot - .3, sd);
              for (q = z + .3 + 3.4; q < z + lot - 1.2; q += 3.4) { var Xd = mm(face, face + tw * .95); box(Xd[0], Xd[1], k * 2.9 + .05, k * 2.9 + 2.75, q, q + .05, 9, 9, sd); }   /* 隣との仕切り */
            }
            if (R() < .45) { q = R() < .5 ? z + .05 : z + lot - .2; X = mm(face, face + tw * 1.05); boxL(X[0], X[1], h * .42, h * .42 + 3.4, q, q + .15, 10, R()); }   /* 壁から突き出す縦の看板 */
            for (k = 1; k < fl; k++) for (q = z + .5; q < z + lot - 3; q += 3.4) if (!lite && R2() < .3) {      /* ベランダの洗濯物 */
              var lx = face + tw * .62, ly = k * 2.9 + 1.98, lq = q + .2, ln = 3 + (R2() * 4 | 0);
              box(lx - .012, lx + .012, ly, ly + .024, q + .1, q + 3.2, 6, 6, PAL(11));
              while (ln-- && lq < q + 2.9) { var lw = .3 + R2() * .3, lh = .4 + R2() * .35; box(lx - .01, lx + .01, ly - lh, ly, lq, lq + lw, 6, 6, PAL([15, 0, 12, 3, 14, 11, 15][R2() * 7 | 0])); lq += lw + .08 + R2() * .2; }
            }
            k = 2 + (R2() * 4 | 0); q = z + 1 + R2() * (lot - 5);                                   /* 自転車置き場 */
            while (k--) (function (qc, cc) { at(face + tw * (s < 0 ? .95 : 1.6), 0, qc, tw * Math.PI / 2, function () { bike(cc); }); })(q += .55 + R2() * .15, [3, 2, 11, 5, 4, 11][R2() * 6 | 0]);
            lots.push([z, z + lot, w + 1.8]);
          } else if (r < .88) {
            tree(front + s * (2 + R() * 3), z + 2 + R() * 2, sd); tree(front + s * (5 + R() * 3), z + lot - 2 - R() * 2, sd + .11);
            if (R() < .6) tree(front + s * (8 + R() * 3), z + lot * .5, sd + .23);
            for (q = z + 1; q < z + lot - 1; q += 1.6 + R() * 1.5) bush(front + s * (.6 + R() * 1.2), q, .5 + R() * .4, sd + .05);
            lots.push([z, z + lot, 12]);
          } else {
            /* 店 */
            h = 3.5 + R(); w = 8 + R() * 6; X = span(.5, .5 + w);
            box(X[0], X[1], 0, h, z, z + lot, 5, 3, sd);
            parapet(X[0], X[1], h, z, z + lot);
            face = s < 0 ? X[1] : X[0];
            det(function () {                                                                   /* 店の細部（近くだけ描く） */
              var F = { ax: 'x', p: face, d: tw }, FV = { ax: 'x', p: face + tw * .735, d: tw }, g, n, qv = z + lot - 1.7, i2, j2, nm = Math.max(2, Math.round((lot - 3) / 1.5));
              for (i2 = 0; i2 <= nm; i2++) { g = z + .6 + (lot - 3) * i2 / nm; fb(F, g - .03, g + .03, .35, 2.5, .05, .11, 6, PAL(11, 1)); }      /* ガラスの桟 */
              fb(F, z + .6, z + lot - 2.4, 2.44, 2.52, .05, .11, 6, PAL(11, 1)); fb(F, z + .6, z + lot - 2.4, .3, .38, .05, .11, 6, PAL(11, 1));
              fb(F, z + .55, z + lot - .55, 0, .35, 0, .07, 6, PAL(5));                                                     /* 腰壁 */
              fb(F, z + .4, z + lot - .4, 2.76, 3.02, 0, .2, 6, PAL(8));                                                    /* シャッターの箱 */
              for (i2 = 0; i2 < 3; i2++) for (j2 = 0; j2 < 5; j2++) fb(FV, qv + .12 + j2 * .16, qv + .22 + j2 * .16, 1.47 - i2 * .26, 1.63 - i2 * .26, 0, .012, 6, PAL([2, 3, 4, 1, 15, 7][R3() * 6 | 0], 1));   /* 自動販売機の見本 */
              n = 1 + (R3() * 3 | 0); g = z + 1.5 + R3() * 2;                                                                /* 屋上の室外機 */
              while (n-- && g < z + lot - 1.5) { var xr = face - tw * (1.5 + R3() * 2), Xr = mm(xr, xr - tw * .4); bx(Xr[0], Xr[1], h + .08, h + .85, g, g + .9, 6, PAL(0)); g += 1.4 + R3(); }
              g = z + .8 + R3() * 1.5; n = 1 + (R3() * 3 | 0);                                                               /* 店先に積んだ箱 */
              while (n--) { var Xc = mm(face + tw * .12, face + tw * .5); bx(Xc[0], Xc[1], n * .31, n * .31 + .3, g, g + .55, 6, PAL([1, 3, 2][R3() * 3 | 0])); }
            });
            X = mm(face, face + tw * .05); box(X[0], X[1], .35, 2.5, z + .6, z + lot - .6, 6, 6, PAL(9));              /* 店先のガラス */
            X = mm(face, face + tw * 1.0); box(X[0], X[1], 2.62, 2.74, z + .3, z + lot - .3, 6, 6, PAL([3, 4, 2, 7][R() * 4 | 0]));   /* ひさし */
            X = mm(face + tw * .02, face + tw * .14); boxL(X[0], X[1], h - .3, h + .95, z + lot * .12, z + lot * .88, 10, R());        /* 看板 */
            X = mm(face + tw * .05, face + tw * .72); q = z + lot - 1.7;                             /* 自動販売機 */
            box(X[0], X[1], 0, 1.83, q, q + 1.0, 6, 6, PAL([15, 2, 3][R2() * 3 | 0], 1));
            X = mm(face + tw * .72, face + tw * .735); box(X[0], X[1], .78, 1.68, q + .07, q + .93, 6, 6, PAL(9)); box(X[0], X[1], .3, .5, q + .2, q + .8, 6, 6, PAL(5));
            (function (qc) { at(face + tw * 1.5, 0, qc, 0, function () { beam(0, -.22, 0, 0, .86, .5, .03, 6, PAL(15)); beam(0, .22, 0, 0, .86, .5, .03, 6, PAL(15)); }); })(z + lot * .3);   /* 立て看板（無地） */
            if (R2() < .6) (function (qc, cc) { at(face + tw * .9, 0, qc, 0, function () { bike(cc); }); })(z + 1.6 + R2() * 2, [3, 2, 11, 5][R2() * 4 | 0]);
            lots.push([z, z + lot, w + 1]);
          }
          z += lot + 1.6 + R() * 3.2;
        }
        /* 奥の列：高めの建物で空との境をつくる */
        z = 6 + R() * 14;
        while (z < TOWN_P - 30) {
          var lot2 = 14 + R() * 12; sd = R();
          if (road(z - 1, z + lot2 + 1)) { z = CZ + 7 + R() * 4; continue; }
          if (R() < .62) {
            var fl2 = 5 + (R() * 8 | 0), h2 = fl2 * 2.9 + .6, w2 = 12 + R() * 8, off2 = 17 + R() * 10, X2 = span(off2, off2 + w2), z2 = z + lot2 * .8;
            bld(X2[0], X2[1], h2, z, z2, 0, 3, sd);
            parapet(X2[0], X2[1], h2, z, z2);
            box(X2[0] + 2, X2[0] + 6, h2, h2 + 2.6, z + 2, z + 6, 5, 3, sd);
            if (R() < .35) {                                                                    /* 屋上の広告 */
              var fbx = s < 0 ? X2[1] : X2[0], Xb = mm(fbx - tw * .6, fbx - tw * .75), zb = z + 1.5 + R() * (lot2 * .8 - 9);
              boxL(Xb[0], Xb[1], h2 + 1.1, h2 + 4.1, zb, zb + 6.5, 10, R());
              box(Xb[0], Xb[1], h2, h2 + 1.1, zb + .8, zb + .95, 4, 4, .5); box(Xb[0], Xb[1], h2, h2 + 1.1, zb + 5.5, zb + 5.65, 4, 4, .5);
            }
          } else if (R() < .6) { tree(front + s * (16 + R() * 6), z + 4, sd); tree(front + s * (20 + R() * 8), z + 9, sd + .2); }
          z += lot2 + 4 + R() * 14;
        }
        /* 手前の列と奥の列の間の木（建物の無い所だけ） */
        for (z = 8 + R2() * 12; z < TOWN_P - 8; z += 14 + R2() * 22) {
          var off = 10 + R2() * 6, hit = road(z - 4, z + 4);
          lots.forEach(function (q) { if (z > q[0] - 2.5 && z < q[1] + 2.5 && off < q[2] + 2.8) hit = true; });
          if (!hit) tree(front + s * off, z, R2(), true, true);
        }
        if (s > 0) {
          for (z = 26 + R2() * 8; z < TOWN_P - 6; z += 16 + R2() * 16) { if (road(z - 3, z + 3)) continue; tree(fenceX + s * (1.4 + R2() * .6), z, R2(), false, true); }   /* 線路ぎわに足す木 */
          for (z = 21; z < TOWN_P; z += 42) {                                                      /* 街灯 */
            if (road(z - 1, z + 1)) continue;
            var lx2 = fenceX + .55;
            cyl([lx2, 0, z], [lx2, 5.2, z], .065, .045, 6, PAL(8), 7);
            box(lx2 - 1.1, lx2, 5.12, 5.18, z - .03, z + .03, 6, 6, PAL(8)); box(lx2 - 1.2, lx2 - .75, 5.04, 5.12, z - .09, z + .09, 6, 6, PAL(15));
          }
        } else {
          [[-10.2, 38, 0, 0, 15], [-6.9, 92, 3.14159, 2, 11], [-10.2, 168, 0, 1, 15], [-6.9, 214, 3.14159, 0, 13], [-10.2, 236, 0, 2, 5]].concat(lite ? [] : [[-10.2, 124, 0, 2, 2], [-6.9, 150, 3.14159, 1, 12], [-6.9, 22, 3.14159, 0, 3]]).forEach(function (q) {   /* 道の車 */
            at(q[0], 0, q[1], q[2], function () { car(q[3], q[4]); });
          });
          (lite ? [] : [[-11.5, 54, 0, 13, 5, 5, 2, 1.0], [-5.5, 70, 3.14159, 15, 13, 5, 2, .96], [-11.4, 132, 3.14159, 12, 6, 6, 3, 1.02], [-5.4, 180, .1, 3, 5, 5, 2, 1.04], [-11.6, 205, -1.2, 14, 12, 5, 1, .93], [-5.5, 242, 3.14159, 4, 13, 5, 2, 1.0]]).forEach(function (q) {   /* 道を歩く人 */
            at(q[0], 0, q[1], q[2], function () { person(q[3], q[4], q[5], q[6]); }, q[7]);
          });
        }
        /* 線路ぎわの木と低い茂み（右側）／電柱と電線（左側の道ぞい） */
        if (s > 0) {
          for (z = 12 + R() * 10; z < TOWN_P - 6; z += 22 + R() * 30) { if (road(z - 3, z + 3)) continue; tree(fenceX + s * (1.3 + R() * .5), z, R()); }
          for (z = 4 + R() * 6; z < TOWN_P - 3; z += 5 + R() * 11) { if (road(z - 2, z + 2)) continue; bush(fenceX + s * (.7 + R() * .5), z, .45 + R() * .45, R()); }
        } else {
          var pxx = front + .6;
          for (z = 9; z < TOWN_P; z += 28) {
            cyl([pxx, 0, z], [pxx, 8.6, z], .15, .11, 3, .7, lite ? 6 : 10);
            box(pxx - .9, pxx + .9, 7.6, 7.72, z - .05, z + .05, 4, 4, .7);
            box(pxx - .7, pxx + .7, 6.9, 7.0, z - .05, z + .05, 4, 4, .7);
            cyl([pxx - .3, 5.85, z + .3], [pxx - .3, 6.6, z + .3], .21, .21, 6, PAL(8), lite ? 6 : 10, 1);          /* 変圧器 */
            (function (zp) { det(function () {
              [-.8, .8].forEach(function (o2) { cyl([pxx + o2, 7.72, zp], [pxx + o2, 7.86, zp], .035, .05, 6, PAL(15), 6, 1); });
              cyl([pxx + .6, 7.0, zp], [pxx + .6, 7.12, zp], .035, .05, 6, PAL(15), 6, 1);
              cyl([pxx - .3, 6.6, zp + .3], [pxx - .3, 6.72, zp + .3], .05, .04, 6, PAL(15), 6, 1);
              bx(pxx - .16, pxx + .16, 2.2, 2.26, zp - .16, zp + .16, 6, PAL(8)); bx(pxx - .13, pxx - .1, 1.2, 1.7, zp - .1, zp + .1, 6, PAL(1));   /* 巻いた帯と札（無地） */
            }); })(z);
            for (var e = 0; e < 7; e++) {                                                        /* たるんだ電線 */
              var u0 = e / 7, u1 = (e + 1) / 7, g0 = .55 * 4 * u0 * (1 - u0), g1 = .55 * 4 * u1 * (1 - u1);
              beam(pxx - .8, z + u0 * 28, 7.75 - g0, z + u1 * 28, 7.75 - g1, .03, .03, 4, .5);
              beam(pxx + .8, z + u0 * 28, 7.75 - g0, z + u1 * 28, 7.75 - g1, .03, .03, 4, .5);
              beam(pxx + .6, z + u0 * 28, 7.03 - g0 * .8, z + u1 * 28, 7.03 - g1 * .8, .03, .03, 4, .5);
            }
          }
          for (z = 5 + R() * 8; z < TOWN_P - 3; z += 7 + R() * 14) { if (z > CZ - 5 && z < CZ + 5) continue; bush(fenceX - (.6 + R() * .5), z, .4 + R() * .4, R()); }
        }
      });

      /* ---- 踏切 ---- */
      (function () {
        var zc0 = CZ - 3, zc1 = CZ + 3, yd = .2, rc = .5685, xs = [-4.6], i, xe = base + 4.6;
        (portrait ? [0] : [0, TXc]).forEach(function (x0) { xs.push(x0 - rc - .09, x0 - rc + .09, x0 + rc - .09, x0 + rc + .09); });
        xs.push(xe);
        for (i = 0; i < xs.length; i += 2) box(xs[i], xs[i + 1], 0, yd, zc0, zc1, 6, 6, PAL(6));            /* レールの間と外に敷く板 */
        for (i = 0; i < xs.length; i += 2) { box(xs[i], xs[i + 1], yd, yd + .005, zc0 + .12, zc0 + .26, 6, 6, PAL(0)); box(xs[i], xs[i + 1], yd, yd + .005, zc1 - .26, zc1 - .12, 6, 6, PAL(0)); }
        quad([-4.6, yd, zc0], [-6.4, 0, zc0], [-6.4, 0, zc1], [-4.6, yd, zc1], [-.11, .994, 0], [-4.6, zc0], [-6.4, zc0], [-6.4, zc1], [-4.6, zc1], 6, PAL(6));
        quad([xe, yd, zc0], [xe + 1.8, 0, zc0], [xe + 1.8, 0, zc1], [xe, yd, zc1], [.11, .994, 0], [xe, zc0], [xe + 1.8, zc0], [xe + 1.8, zc1], [xe, zc1], 6, PAL(6));
        function xing(x, z, dir) {
          cyl([x, 0, z], [x, 4.5, z], .075, .075, 7, .5, lite ? 6 : 10, 1);                                  /* 柱（黄と黒） */
          beam(x, z - .55, 3.6, z + .55, 4.7, .05, .17, 7, .5); beam(x, z - .55, 4.7, z + .55, 3.6, .05, .17, 7, .5);   /* ×形の板 */
          box(x - .06, x + .06, 2.72, 3.14, z - .52, z + .52, 6, 6, PAL(5));                                /* 警報灯 */
          ell(x, 2.93, z - .31, .1, .12, .12, 6, PAL(2, 1), 5, 8); ell(x, 2.93, z + .31, .1, .12, .12, 6, PAL(2, 1), 5, 8);
          box(x - .13, x + .13, 0, 1.0, z + dir * .55 - .15, z + dir * .55 + .15, 6, 6, PAL(8));               /* 遮断機 */
          beam(x, z + dir * .55, 1.0, z + dir * 1.5, 5.8, .07, .09, 7, .5);                                 /* 上がった遮断かん */
        }
        xing(-3.8, CZ - 3.7, 1); xing(base + 3.8, CZ + 3.7, -1);
        box(-4.2, -3.85, 0, 1.15, CZ - 7.0, CZ - 6.4, 6, 6, PAL(8));                                         /* 機器の箱 */
        box(-3.25, -2.85, 0, 1.2, 83, 83.7, 6, 6, PAL(8));
        var mx = base + 5.5, mz = CZ - 4.0;                                                                  /* カーブミラー */
        cyl([mx, 0, mz], [mx, 2.6, mz], .04, .04, 6, PAL(7), 6);
        ell(mx, 2.9, mz, .34, .34, .05, 6, PAL(7), 5, 12); ell(mx, 2.9, mz - .035, .28, .28, .03, 6, PAL(9), 5, 12);
        box(base + 6.1, base + 6.5, 0, .22, CZ + 4.0, CZ + 4.4, 6, 6, PAL(5)); box(base + 6.06, base + 6.54, .22, 1.2, CZ + 3.96, CZ + 4.44, 6, 6, PAL(2, 1));   /* 赤いポスト */
        box(base + 6.05, base + 6.07, .92, .98, CZ + 4.05, CZ + 4.35, 6, 6, PAL(5));
        at(base + 6.4, 0, CZ - 3.7, -1.5708, function () { person(3, 13, 5, 1); });                           /* 踏切を待つ人 */
        if (!lite) at(base + 7.1, 0, CZ - 2.9, -1.4, function () { person(12, 5, 6, 3); }, .95);
      })();

      /* ---- 影だけを落とす形（架線柱・梁・信号。本体は細い帯で別に描いている） ---- */
      (function () {
        for (var k = 0; k < 6; k++) {
          var z = 1.2 + GS * k;
          box(xL - .13, xL + .13, 0, 7.05, z - .13, z + .13, 11, 11, 0); box(xR - .13, xR + .13, 0, 7.05, z - .13, z + .13, 11, 11, 0);
          box(xL, xR, 5.92, 6.0, z - .05, z + .05, 11, 11, 0); box(xL, xR, 6.46, 6.54, z - .05, z + .05, 11, 11, 0);
        }
        box(sigX - .06, sigX + .06, 0, 3.25, 85.94, 86.06, 11, 11, 0); box(sigX - .22, sigX + .22, 3.2, 4.32, 85.95, 86.05, 11, 11, 0);
      })();

      /* ---- 線路ぎわの標識 ---- */
      [30, 130, 230].forEach(function (z) { box(-3.3, -3.18, 0, .95, z, z + .12, 6, 6, PAL(0)); box(-3.3, -3.18, .95, 1.06, z, z + .12, 6, 6, PAL(5)); });   /* 距離の標 */
      [[60, 1], [190, 0]].forEach(function (q) {
        box(-3.29, -3.21, 0, 2.2, q[0], q[0] + .08, 4, 4, .5);
        box(-3.5, -3.0, 2.2, 2.7, q[0] - .02, q[0] + .03, 6, 6, PAL(q[1]));
        box(-3.53, -2.97, 2.17, 2.73, q[0] + .03, q[0] + .05, 6, 6, PAL(5));
      });

      /* ---- ホーム（右側）：床・上屋・柱・ベンチ・駅名の板 ---- */
      (function () {
        var ex = base + 1.72, bx = base + 4.45, yp = 1.1, z, r0 = PZ0 + 14, r1 = PZ1 - 16;
        for (z = PZ0; z < PZ1; z += 4) {
          box(ex, bx, 0, yp, z, z + 4, 3, 3, .45);
          quad([ex, yp + .004, z], [bx, yp + .004, z], [bx, yp + .004, z + 4], [ex, yp + .004, z + 4], [0, 1, 0], [0, z], [bx - ex, z], [bx - ex, z + 4], [0, z + 4], 8, .5);
          box(bx - .05, bx, yp, yp + 1.2, z, z + 4, 6, 6, PAL(0));                                          /* 奥の柵 */
        }
        quad([ex, yp, PZ0], [bx, yp, PZ0], [bx, 0, PZ0 - 5], [ex, 0, PZ0 - 5], [0, .977, -.215], [ex, 0], [bx, 0], [bx, 5], [ex, 5], 3, .45);   /* 端のスロープ */
        quad([ex, yp, PZ1], [bx, yp, PZ1], [bx, 0, PZ1 + 5], [ex, 0, PZ1 + 5], [0, .977, .215], [ex, 0], [bx, 0], [bx, 5], [ex, 5], 3, .45);
        for (z = r0; z < r1; z += 4) box(base + 1.5, base + 4.8, 3.95, 4.1, z, z + 4, 6, 1, PAL(8));         /* 上屋 */
        for (z = r0 + 1; z < r1; z += 8) {
          box(base + 3.25, base + 3.43, yp, 3.95, z, z + .18, 6, 6, PAL(8));
          box(base + 1.65, base + 4.65, 3.8, 3.95, z, z + .18, 6, 6, PAL(8));
        }
        for (z = r0 + 8; z < r1 - 8; z += 4) box(bx - .1, bx, yp, 3.3, z, z + 4, 5, 5, .41);                 /* 上屋の下の壁 */
        var zm = (r0 + r1) / 2;
        box(bx - .26, bx - .2, yp + 1.5, yp + 2.3, zm - 1.4, zm + 1.4, 6, 6, PAL(0));                        /* 駅名の板 */
        box(bx - .28, bx - .26, yp + 1.5, yp + 1.6, zm - 1.4, zm + 1.4, 6, 6, PAL(3));
        box(bx - .24, bx - .2, yp, yp + 1.5, zm - 1.3, zm - 1.22, 4, 4, .5); box(bx - .24, bx - .2, yp, yp + 1.5, zm + 1.22, zm + 1.3, 4, 4, .5);
        [r0 + 5, r0 + 21, r1 - 9].forEach(function (q) {                                                     /* ベンチ */
          box(base + 3.65, base + 4.15, yp + .38, yp + .46, q, q + 1.8, 6, 6, PAL(3));
          box(base + 4.1, base + 4.15, yp + .46, yp + .92, q, q + 1.8, 6, 6, PAL(3));
          box(base + 3.7, base + 4.1, yp, yp + .38, q + .1, q + .16, 4, 4, .5); box(base + 3.7, base + 4.1, yp, yp + .38, q + 1.64, q + 1.7, 4, 4, .5);
        });
        box(base + 3.7, base + 4.32, yp, yp + 1.85, r0 + 13, r0 + 14, 6, 6, PAL(3));                         /* 自動販売機 */
        box(base + 3.68, base + 3.7, yp + .85, yp + 1.7, r0 + 13.08, r0 + 13.92, 6, 6, PAL(0));
        [[3.3, r0 + 9.5, -1.57, 12, 5, 5, 1, 1], [3.05, r0 + 18.2, -1.4, 13, 5, 5, 3, 1.03], [3.5, r1 - 13, -1.9, 15, 13, 5, 0, .97]].concat(lite ? [] : [[3.2, r0 + 3, -1.7, 3, 6, 6, 0, 1.02], [3.4, r0 + 26, -1.3, 14, 13, 5, 1, .94], [3.1, PZ0 + 8, -1.57, 4, 5, 5, 3, 1.0]]).forEach(function (q) {   /* 電車を待つ人 */
          at(base + q[0], yp, q[1], q[2], function () { person(q[3], q[4], q[5], q[6]); }, q[7]);
        });
        [PZ0 + 5, PZ1 - 7].forEach(function (q) {                                                            /* 屋根の無い所の照明 */
          box(base + 4.2, base + 4.3, yp, yp + 3.6, q, q + .1, 6, 6, PAL(8));
          box(base + 3.3, base + 4.3, yp + 3.5, yp + 3.6, q, q + .1, 6, 6, PAL(8));
        });
      })();

      /* 三角形を奥行きの区間ごとに並べ替えて1つにまとめる */
      var all = new Float32Array(v.length + vd.length);
      function sortCh(arr, baseTri) {
        var nT = arr.length / 30, cc = new Uint8Array(nT), cnt = [], off = [], c, i, o, acc = 0;
        for (c = 0; c < TNC; c++) cnt.push(0);
        for (i = 0; i < nT; i++) { o = i * 30; c = Math.floor((arr[o + 2] + arr[o + 12] + arr[o + 22]) / 3 / TCH); c = c < 0 ? 0 : (c > TNC - 1 ? TNC - 1 : c); cc[i] = c; cnt[c]++; }
        for (c = 0; c < TNC; c++) { off.push((baseTri + acc) * 3); var n0 = cnt[c]; cnt[c] = baseTri + acc; acc += n0; }
        off.push((baseTri + acc) * 3);
        for (i = 0; i < nT; i++) { var d = cnt[cc[i]]++ * 30; o = i * 30; for (c = 0; c < 30; c++) all[d + c] = arr[o + c]; }
        return off;
      }
      townOff = sortCh(v, 0); detOff = sortCh(vd, v.length / 30);
      townN = all.length / 10; win.__townN = townN; win.__townDet = vd.length / 10;
      gl.bindVertexArray(vaoTown); gl.bindBuffer(gl.ARRAY_BUFFER, townBuf); gl.bufferData(gl.ARRAY_BUFFER, all, gl.STATIC_DRAW);
      attr(0, 3, 10, 0); attr(1, 3, 10, 3); attr(2, 4, 10, 6);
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

    /* 影の画像：光の向きに合わせた座標で、手前〜115m先・左右の町並みが入る範囲を写す */
    /* 影を落とす向きは、色づけの光（約13度）より高い30度にしている。13度のままだと右側の建物の影が線路全体を覆ってしまうため */
    var SHN = 0, tSh = null, fbSh = null, shOn = false, shM = null, shT = null, shDm = -1, shCnt = 0;
    var shB = (function () {
      var L = [.4188, .5, .7580], rl = Math.sqrt(L[0] * L[0] + L[2] * L[2]), Rv = [L[2] / rl, 0, -L[0] / rl];
      var Uv = [L[1] * Rv[2] - L[2] * Rv[1], L[2] * Rv[0] - L[0] * Rv[2], L[0] * Rv[1] - L[1] * Rv[0]];
      var mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      [-40, 50].forEach(function (x) { [0, 42].forEach(function (y) { [-4, 115].forEach(function (z) {
        [Rv, Uv, L].forEach(function (a, i) { var d = a[0] * x + a[1] * y + a[2] * z; if (d < mn[i]) mn[i] = d; if (d > mx[i]) mx[i] = d; });
      }); }); });
      mx[2] += 170;                                                  /* 光の側にある高い建物も写るように */
      return { L: L, R: Rv, U: Uv, mn: mn, mx: mx };
    })();
    function buildShadow() {
      var n = (small || tier < 2) ? 1024 : 2048;
      if (n === SHN && tSh) return;
      if (tSh) { gl.deleteTexture(tSh); gl.deleteFramebuffer(fbSh); }
      SHN = n; shOn = false; shT = null;
      try {
        tSh = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tSh);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, n, n, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
        fbSh = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbSh);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tSh, 0);
        gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
        shOn = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      } catch (e) { shOn = false; }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    function drawShadow() {
      if (!shOn || !townN) { shM = null; return; }
      var B = shB, dm = dist % TOWN_P, wr = B.mx[0] - B.mn[0], wu = B.mx[1] - B.mn[1], wl = B.mx[2] - B.mn[2];
      /* 軽い段階では影の画像を3コマに1回だけ描き直す（間のコマは前の画像を、進んだぶんずらして読む） */
      var redraw = !lite || !shT || dm < shDm || (++shCnt % 3 === 0); shDm = dm;
      if (redraw) {
      var tr = wr / SHN, tu = wu / SHN;
      var cr = Math.round(((B.mx[0] + B.mn[0]) / 2 + dm * B.R[2]) / tr) * tr;     /* 画素の格子に合わせて、影の縁がちらつかないようにする */
      var cu = Math.round(((B.mx[1] + B.mn[1]) / 2 + dm * B.U[2]) / tu) * tu;
      var cl = (B.mx[2] + B.mn[2]) / 2 + dm * B.L[2];
      var T0 = [B.R[0] * 2 / wr, B.R[1] * 2 / wr, B.R[2] * 2 / wr, -cr * 2 / wr];
      var T1 = [B.U[0] * 2 / wu, B.U[1] * 2 / wu, B.U[2] * 2 / wu, -cu * 2 / wu];
      var T2 = [-B.L[0] * 2 / wl, -B.L[1] * 2 / wl, -B.L[2] * 2 / wl, cl * 2 / wl];
      shT = [T0, T1, T2];
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbSh); gl.viewport(0, 0, SHN, SHN);
      gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LESS);
      gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2, 4);
      gl.useProgram(pSh.p);
      gl.uniform4fv(pSh.u.uT0, T0); gl.uniform4fv(pSh.u.uT1, T1); gl.uniform4fv(pSh.u.uT2, T2);
      gl.bindVertexArray(vaoTown);
      townDraw(function (k) { gl.uniform1f(pSh.u.uK, k); }, townOff, -25, 175, 14);
      townDraw(function (k) { gl.uniform1f(pSh.u.uK, k); }, detOff, -6, 100, 3);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      }
      shM = shT.map(function (T) { return [T[0], T[1], T[2], T[3] + dm * T[2]]; });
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
      finalize();
      var r = cv.getBoundingClientRect();
      cssW = r.width; cssH = r.height;
      if (!cssW || !cssH) return;
      small = cssW < 768; lite = small || tier < 2;
      var cap = (small ? 1.2e6 : 2.6e6) * (tier < 2 ? .8 : 1);
      dpr = Math.max(Math.min(1, win.devicePixelRatio || 1), Math.min(win.devicePixelRatio || 1, small ? 2 : 2, Math.sqrt(cap / (cssW * cssH))) * qual);
      var nw = Math.round(cssW * dpr), nh = Math.round(cssH * dpr), changed = nw !== W || nh !== H;
      W = nw; H = nh;
      if (changed) { cv.width = W; cv.height = H; buildTargets(); }
      portrait = H > W * 1.05;
      if (!tBal) buildBal();
      buildShadow();

      vx0 = W * (portrait ? .6 : .66);
      hy0 = H * (portrait ? .27 : .44);
      want = portrait ? W * .27 : W * .15;
      camH = HALF * (H - hy0) / want;
      zN = 3;
      f = zN * (H - hy0) / camH;
      xR = portrait ? 2.75 : 7.35;
      sigX = portrait ? -2.0 : -2.2;
      /* 車の形（jaynet_car_mesh.js）は軽い段階でないときだけ後から読み込み、届いたら町並みを作り直す。届くまで・読めないときは今までの車 */
      if (!lite && !win.JaynetCarMesh && !carReq && SELF) {
        carReq = 1; var sc = doc.createElement('script'); sc.src = SELF.replace(/[^\/]*$/, 'jaynet_car_mesh.js');
        sc.onload = function () { if (win.JaynetCarMesh && !lost) { try { resize(); } catch (e) {} } }; doc.head.appendChild(sc);
      }
      var gk = (portrait ? 'p' : 'l') + (lite ? 1 : 0) + (win.JaynetCarMesh ? 'm' : '');
      if (geoPortrait !== gk) { geoPortrait = gk; buildRibs(); buildFast(); buildTown(); }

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
      if (u.uS3) gl.uniform4f(u.uS3, 1 / (SHN || 1), 112, shM ? 1 : 0, lite ? 1 : 0);
      if (shM) {
        if (u.uS0) gl.uniform4fv(u.uS0, shM[0]); if (u.uS1) gl.uniform4fv(u.uS1, shM[1]); if (u.uS2) gl.uniform4fv(u.uS2, shM[2]);
      }
      if (u.uSh) { gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, tSh); gl.uniform1i(u.uSh, 3); }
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
      drawShadow();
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

      /* 町並み */
      u = common(pTown); bindTex(1, tNoise, u.uNoise);
      gl.bindVertexArray(vaoTown);
      townDraw(function (k) { gl.uniform2f(u.uTw, TOWN_P, k); }, townOff, -1, FAR, 14);
      townDraw(function (k) { gl.uniform2f(u.uTw, TOWN_P, k); }, detOff, -1, 95, 3);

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
        if (q.uSun) gl.uniform4f(q.uSun, (vx + (.4706 / .8518 + kc * FAR) * f) / W, 1 - (hy - .2303 / .8518 * f) / H, lite ? 0 : 1.1, 0);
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

    var slowRuns = 0, qN = 0, qSum = 0, qStage = 0, onFreeze = null, fSlow = 0, fVery = 0, runT = 0, half = false, halfSkip = false;
    /* 確認用：?dbg=1 を付けると、コマ数や段階を画面の左下に出す */
    var dbgEl = null, dN = 0, dAcc = 0, dMax = 0, dbgGpu = '', dbgStop = '';
    if (/[?&]dbg=1/.test(win.location.search)) {
      try { var di = gl.getExtension('WEBGL_debug_renderer_info'); dbgGpu = di ? String(gl.getParameter(di.UNMASKED_RENDERER_WEBGL)).slice(0, 60) : ''; } catch (e) {}
      dbgEl = win.document.createElement('div');
      dbgEl.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:99999;background:rgba(0,0,0,.72);color:#fff;font:12px/1.5 monospace;padding:6px 8px;max-width:92vw;white-space:pre-wrap;pointer-events:none';
      win.document.body.appendChild(dbgEl);
    }
    function dbgShow(raw) {
      if (!dbgEl) return;
      dN++; dAcc += raw; if (raw > dMax) dMax = raw;
      if (dAcc > .5 || dbgStop) {
        dbgEl.textContent = Math.round(dN / Math.max(dAcc, .001)) + 'コマ/秒  最長' + Math.round(dMax * 1000) + 'ms' + (dbgStop ? '  【' + dbgStop + '】' : '') + '\n段階' + tier + ' 画質' + qual.toFixed(2) + (lite ? ' 軽い段階' : ' 標準') + (half ? ' 1コマおき' : '') + '  ' + W + 'x' + H + ' 密度' + (win.devicePixelRatio || 1) + '\n頂点' + townN + '  ' + dbgGpu;
        dN = 0; dAcc = 0; dMax = 0;
      }
    }
    function frame(now) {
      raf = 0;
      if (!running || !visible || lost) return;
      if (half && (halfSkip = !halfSkip)) { raf = win.requestAnimationFrame(frame); return; }   /* 1コマおきに描く（間隔をそろえる） */
      var raw = (now - last) / 1000, dt = Math.min(.05, raw); last = now;
      if (intro >= 1) runT += Math.min(raw, .1);
      /* 遅い端末への対応。読み込み直後の引っかかりで誤って止めないよう、動き始めて2秒たってから判定する */
      /* 極端に遅い端末（毎秒10コマ未満が続く）：まず最も軽い設定にし、それでも遅ければ動きを止めて1枚の絵として見せる */
      if (qStage < 2 && runT > 2 && raw < 3) {
        if (++qN > 2) {
          qSum += raw;
          if (qN === 10) {
            var qa = qSum / 8; qN = 0; qSum = 0;
            if (qa > .1) {
              if (qStage === 0) { qStage = 1; tier = 0; qual = Math.min(qual, .6); try { resize(); } catch (e) {} }
              else { qStage = 2; try { step(dt); draw(); } catch (e) {} running = false; dbgStop = '停止：毎秒10コマ未満'; dbgShow(raw); if (onFreeze) onFreeze(); return; }
            } else qStage = 2;
          }
        }
      }
      /* コマ落ちが続くときは、段階的に軽くする：画素を減らす → 段階を下げる → 1コマおきに描く。それでも重ければ動きを止める */
      if (runT > 2 && raw < .5 && ++fN > 10) {
        if (raw > (half ? .045 : .028)) fSlow++; if (raw > (half ? .075 : .045)) fVery++;
        if (fN === 50) {
          /* 一時的な引っかかりで誤って下げないよう、40コマのうち6割以上が遅いときだけ「遅い」とみなす */
          var slow = fSlow >= 24, very = fVery >= 24; fSlow = 0; fVery = 0;
          if (slow) {
            slowRuns++;
            if (very && (qual > .62 || tier > 0)) { qual = Math.min(qual, .62); tier = 0; resize(); }      /* とても遅い：一気に最も軽い段階へ */
            else if (qual > .62 && (win.devicePixelRatio || 1) > 1) { qual *= .8; resize(); }
            else if (tier > 0) { tier--; resize(); }
            else if (!half) { half = true; slowRuns = 0; }                                                   /* 最も軽くしても遅い：1コマおきに描いて、動きの間隔をそろえる */
            else if (very && slowRuns > 2) {                                                                /* それでも遅い：動きを止めて1枚の絵として見せる */
              dbgStop = '停止：最も軽くしても遅い';
              if (onFreeze) { try { step(dt); draw(); } catch (e) {} running = false; dbgShow(raw); onFreeze(); return; }
              if (onFail) { onFail('slow'); return; }
            }
          }
          fN = 0;
        }
      }
      dbgShow(raw);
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
      onFreeze: function (fn) { onFreeze = fn; },
      ready: function () { return compiled(); },
      warm: function () { resize(); },
      state: function () { return { t: t, dist: dist, tier: tier, qual: qual, W: W, H: H, lite: lite, townN: townN }; }
    };
  }

  /* ---------- 切り替え役：高品質版が使えればそれを、だめならこれまでの映像（2D）を使う ---------- */
  var SELF = doc.currentScript && doc.currentScript.src || '';
  /* 描画の支援（GPU）があるかを、表示を止めないよう裏（Worker）で確かめる。'hw'=あり／'soft'=なし／'unknown'=判定できず */
  var PROBE_SRC = "try{var c=new OffscreenCanvas(1,1),g=c.getContext('webgl2',{failIfMajorPerformanceCaveat:true});" +
    "if(!g){var g2=new OffscreenCanvas(1,1).getContext('webgl2');postMessage(g2?'soft':'unknown')}" +
    "else{var e=g.getExtension('WEBGL_debug_renderer_info'),r=e?String(g.getParameter(e.UNMASKED_RENDERER_WEBGL)):'';" +
    "postMessage(/swiftshader|llvmpipe|software|basic render/i.test(r)?'soft':'hw')}}catch(e){postMessage('unknown')}";
  function probeGpu(cb) {
    var done = false, w = null, url = '';
    function fin(v) {
      if (done) return; done = true;
      try { if (w) w.terminate(); if (url) win.URL.revokeObjectURL(url); } catch (e) {}
      cb(v);
    }
    try {
      if (!win.Worker || !win.OffscreenCanvas || !win.Blob || !win.URL) { fin('unknown'); return; }
      url = win.URL.createObjectURL(new win.Blob([PROBE_SRC], { type: 'text/javascript' }));
      w = new win.Worker(url);
      w.onmessage = function (e) { fin(e.data === 'hw' || e.data === 'soft' ? e.data : 'unknown'); };
      w.onerror = function () { fin('unknown'); };
      win.setTimeout(function () { fin('unknown'); }, 2000);
    } catch (e) { fin('unknown'); }
  }

  win.JaynetHero = {
    create: function (cv, Scene2D) {
      var want = true, forced = false, m = /[?&]gl=([01])/.exec(win.location.search);
      if (m) { want = m[1] === '1'; forced = want; }
      var gpu = null, gpuCb = null, pimg = null, pkey = '';
      /* 描画の支援が無い端末向け：動く映像の代わりに、同じ場面の1枚の絵を出す */
      function paintPoster() {
        if (mode !== 'poster' || !pimg || !pimg.naturalWidth) return;
        var w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
        var d = Math.min(win.devicePixelRatio || 1, 2), W = Math.round(w * d), H = Math.round(h * d);
        if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
        var c = cv.getContext('2d'); if (!c) return;
        var s = Math.max(W / pimg.naturalWidth, H / pimg.naturalHeight), dw = pimg.naturalWidth * s, dh = pimg.naturalHeight * s;
        c.drawImage(pimg, (W - dw) / 2, (H - dh) / 2, dw, dh);
        cv.style.opacity = '1';
      }
      function loadPoster() {
        var key = cv.clientHeight > cv.clientWidth ? 'p' : 'l';
        if (key === pkey) { paintPoster(); return; }
        pkey = key;
        var im = new win.Image();
        im.decoding = 'async';
        im.onload = function () { if (pkey !== key) return; pimg = im; paintPoster(); };
        im.onerror = function () { if (pkey === key && !pimg) { cv.style.opacity = '1'; doc.documentElement.classList.add('cv-off'); } };
        try { im.src = new win.URL('../assets/jaynet/hero-still-' + key + '.webp', SELF || win.location.href).href; } catch (e) { im.onerror(); }
      }
      function poster() {
        mode = 'poster'; setAttr('still:img');
        cv.style.opacity = '0'; cv.style.transition = 'opacity .5s ease';
        loadPoster();
      }
      var impl = null, glcv = null, mode = '2d', started = null, useIn = false, vis = true, skipped = false, booting = false, reqAt = 0;
      function setAttr(v) { doc.documentElement.setAttribute('data-hero', v); }
      function err(e) { win.__heroErr = String(e && e.message || e); }
      function begin() {
        if (started === 'still') impl.still();
        else if (started) { impl.start(useIn); impl.setVisible(vis); }
      }
      function to2d(why) {
        if (mode === '2d') return;
        mode = '2d';
        try { if (impl && impl.stop) impl.stop(); } catch (e) {}
        if (glcv && glcv.parentNode) glcv.parentNode.removeChild(glcv);
        glcv = null;
        cv.style.visibility = '';
        setAttr('2d' + (why ? ':' + why : ''));
        impl = Scene2D(cv);
        if (!impl) return;
        useIn = false;
        try { begin(); } catch (e) {}
      }
      /* 高品質版の準備。文字などの最初の表示が済んでから呼ぶ */
      function boot() {
        var g = null;
        try {
          glcv = cv.cloneNode(false); glcv.removeAttribute('id'); glcv.setAttribute('data-gl', '1');
          glcv.style.opacity = '0'; glcv.style.transition = 'opacity .5s ease';
          cv.parentNode.insertBefore(glcv, cv.nextSibling);
          g = SceneGL(glcv);
        } catch (e) { err(e); g = null; }
        if (!g) { to2d('nogl'); return; }
        var b0 = win.performance.now();
        (function wait() {
          if (mode !== 'pending') return;
          var ok = true;
          try { ok = g.ready(); } catch (e) { ok = true; }
          if (!ok && win.performance.now() - b0 < 6000) { win.requestAnimationFrame(wait); return; }
          try {
            g.onFail(function (why) { win.setTimeout(function () { to2d(why); }, 0); });
            g.onFreeze(function () { setAttr('gl:still'); });
            g.warm();
          } catch (e) { err(e); to2d('error'); return; }
          win.requestAnimationFrame(function () {
            if (mode !== 'pending') return;
            impl = g; mode = 'gl'; cv.style.visibility = 'hidden'; setAttr('gl');
            if (useIn && (skipped || win.performance.now() - reqAt > 1200)) useIn = false;   /* 準備が遅れたときは開幕を省く */
            try { begin(); glcv.style.opacity = '1'; } catch (e) { err(e); to2d('error'); }
          });
        })();
      }
      function request() {
        if (mode !== 'pending' || booting) return;
        booting = true; reqAt = win.performance.now();
        win.requestAnimationFrame(function () { win.requestAnimationFrame(function () { win.setTimeout(function () {
          var go = function (v) { if (mode !== 'pending') return; if (v === 'soft' && !forced) poster(); else boot(); };
          if (gpu) go(gpu); else gpuCb = go;
        }, 0); }); });
      }
      if (want) {
        mode = 'pending'; setAttr('gl:wait');
        probeGpu(function (v) { gpu = v; win.__heroGpu = v; if (gpuCb) { var f = gpuCb; gpuCb = null; f(v); } });
      }
      else { impl = Scene2D(cv); setAttr('2d'); if (!impl) return null; }
      function guard(name, args) {
        if (mode === 'pending' || mode === 'poster') return undefined;
        if (mode === 'gl') {
          try { return impl[name].apply(impl, args); } catch (e) { err(e); to2d('error'); return impl && impl[name] ? impl[name].apply(impl, args) : undefined; }
        }
        return impl ? impl[name].apply(impl, args) : undefined;
      }
      return {
        still: function () {
          started = 'still';
          if (mode === 'pending') { request(); return; }
          if (mode === 'poster') return;
          if (mode === 'gl') { try { impl.still(); return; } catch (e) { err(e); to2d('error'); return; } }
          if (impl) impl.still();
        },
        start: function (useIntro) {
          started = 'run'; useIn = !!useIntro;
          if (mode === 'pending') { request(); return; }
          if (mode === 'poster') return;
          if (mode === 'gl') { try { impl.start(useIntro); return; } catch (e) { err(e); to2d('error'); return; } }
          if (impl) impl.start(useIntro);
        },
        skip: function () { if (mode === 'pending') { skipped = true; return; } return guard('skip', []); },
        introLeft: function () { if (mode === 'pending') return useIn && !skipped ? 1500 : 0; return guard('introLeft', []) || 0; },
        setVisible: function (v) { vis = v; return guard('setVisible', [v]); },
        refit: function () { if (mode === 'poster') { loadPoster(); return; } return guard('refit', []); },
        mode: function () { return mode; },
        state: function () { return impl && impl.state ? impl.state() : null; }
      };
    }
  };
})();

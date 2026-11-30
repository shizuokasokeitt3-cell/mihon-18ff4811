/* ジェイネット FIG.01「軌道の断面と側面」の立体図（2026-11-27）。外部の部品なし。試作の元は jaynet_zu3d.html */
(function(){
'use strict';
var REDUCE=/[?&]still=1(&|$)/.test(location.search);try{REDUCE=REDUCE||window.matchMedia('(prefers-reduced-motion: reduce)').matches;}catch(e){}

function ortho(hw,hh,n,f){return [1/hw,0,0,0, 0,1/hh,0,0, 0,0,-2/(f-n),0, 0,0,-(f+n)/(f-n),1];}
function sub(a,b){return [a[0]-b[0],a[1]-b[1],a[2]-b[2]];}
function cross(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
function dot(a,b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
function norm(a){var l=Math.sqrt(dot(a,a))||1;return [a[0]/l,a[1]/l,a[2]/l];}
function lookAt(e,c,u){var z=norm(sub(e,c)),x=norm(cross(u,z)),y=cross(z,x);return [x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, -dot(x,e),-dot(y,e),-dot(z,e),1];}
function mul(a,b){var o=new Array(16),c,r,k,s;for(c=0;c<4;c++)for(r=0;r<4;r++){s=0;for(k=0;k<4;k++)s+=a[k*4+r]*b[c*4+k];o[c*4+r]=s;}return o;}

/* ---------- 形（面と、輪郭の線） ---------- */
function Geo(){this.v=[];this.l=[];}
Geo.prototype.tri=function(a,b,c,n){this.v.push(a[0],a[1],a[2],n[0],n[1],n[2],b[0],b[1],b[2],n[0],n[1],n[2],c[0],c[1],c[2],n[0],n[1],n[2]);};
Geo.prototype.quad=function(a,b,c,d,n){this.tri(a,b,c,n);this.tri(a,c,d,n);};
Geo.prototype.line=function(a,b){this.l.push(a[0],a[1],a[2],b[0],b[1],b[2]);return this;};
Geo.prototype.dash=function(a,b,len){var d=sub(b,a),L=Math.sqrt(dot(d,d)),n=Math.max(1,Math.round(L/len)),i;for(i=0;i<n;i+=2){var s=i/n,e=Math.min(1,(i+1)/n);this.line([a[0]+d[0]*s,a[1]+d[1]*s,a[2]+d[2]*s],[a[0]+d[0]*e,a[1]+d[1]*e,a[2]+d[2]*e]);}return this;};
Geo.prototype.box=function(cx,cy,cz,sx,sy,sz,mode){ /* mode: undefined=面と線, 'line'=線だけ, 'dash'=破線だけ */
  var x0=cx-sx/2,x1=cx+sx/2,y0=cy-sy/2,y1=cy+sy/2,z0=cz-sz/2,z1=cz+sz/2;
  var p=[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],e=[0,1,1,2,2,3,3,0,4,5,5,6,6,7,7,4,0,4,1,5,2,6,3,7],i;
  if(!mode){this.quad(p[4],p[5],p[6],p[7],[0,0,1]);this.quad(p[1],p[0],p[3],p[2],[0,0,-1]);this.quad(p[5],p[1],p[2],p[6],[1,0,0]);this.quad(p[0],p[4],p[7],p[3],[-1,0,0]);this.quad(p[7],p[6],p[2],p[3],[0,1,0]);this.quad(p[0],p[1],p[5],p[4],[0,-1,0]);}
  for(i=0;i<e.length;i+=2){if(mode==='dash')this.dash(p[e[i]],p[e[i+1]],.07);else this.line(p[e[i]],p[e[i+1]]);}
  return this;
};
/* XY平面の多角形（反時計回り・凸）を、Z方向に押し出す */
Geo.prototype.prismZ=function(pts,z0,z1,mode){
  var n=pts.length,i,j,a,b,nx,ny,L;
  for(i=0;i<n;i++){j=(i+1)%n;a=pts[i];b=pts[j];
    if(!mode){nx=b[1]-a[1];ny=-(b[0]-a[0]);L=Math.sqrt(nx*nx+ny*ny)||1;this.quad([a[0],a[1],z1],[b[0],b[1],z1],[b[0],b[1],z0],[a[0],a[1],z0],[nx/L,ny/L,0]);}
    var S=[[[a[0],a[1],z0],[a[0],a[1],z1]],[[a[0],a[1],z1],[b[0],b[1],z1]],[[a[0],a[1],z0],[b[0],b[1],z0]]];
    for(var k=0;k<3;k++){if(mode==='dash')this.dash(S[k][0],S[k][1],.07);else this.line(S[k][0],S[k][1]);}}
  if(!mode)for(i=1;i<n-1;i++){this.tri([pts[0][0],pts[0][1],z1],[pts[i][0],pts[i][1],z1],[pts[i+1][0],pts[i+1][1],z1],[0,0,1]);this.tri([pts[0][0],pts[0][1],z0],[pts[i+1][0],pts[i+1][1],z0],[pts[i][0],pts[i][1],z0],[0,0,-1]);}
  return this;
};
function shift(pts,dx,dy){return pts.map(function(p){return [p[0]+dx,p[1]+dy];});}

var VS='attribute vec3 aP;attribute vec3 aN;uniform mat4 uVP;uniform vec3 uOff;varying vec3 vN;void main(){vN=aN;gl_Position=uVP*vec4(aP+uOff,1.);}';
var FS='precision mediump float;varying vec3 vN;uniform vec3 uCol;uniform float uLine;'+
  'void main(){if(uLine>.5){gl_FragColor=vec4(uCol,1.);return;}'+
  'float d=max(dot(normalize(vN),normalize(vec3(-.45,.8,.55))),0.);gl_FragColor=vec4(uCol*(.945+.055*d),1.);}';

var PAPER,INK,INK2,YEL,YPAPER;   /* 色はページの今の色から取る（下の「組み込み」を参照） */

/* ---------- 模型（説明用。寸法は見やすさ優先） ---------- */
var L=3.4,RX=.56,SP=.7,N=9,SWAP=6,OUT=2.5;
var FOOT=[[-.14,0],[.14,0],[.11,.035],[-.11,.035]],WEB=[[-.022,.035],[.022,.035],[.022,.22],[-.022,.22]],HEAD=[[-.07,.22],[.07,.22],[.07,.29],[.055,.31],[-.055,.31],[-.07,.29]];
var SLP=[[-1.05,0],[1.05,0],[1.0,.2],[-1.0,.2]];
function build(add,moving){
  /* 地面：外形と、手前の斜線 */
  add(INK2,function(g){var y=-.55;g.line([-3.5,y,L],[3.5,y,L]).line([3.5,y,L],[3.5,y,-L]).line([3.5,y,-L],[-3.5,y,-L]).line([-3.5,y,-L],[-3.5,y,L]);for(var x=-3.3;x<=3.4;x+=.32)g.line([x,y-.03,L],[x-.09,y-.13,L]);},{nofill:true});
  /* 道床 */
  add(INK,function(g){g.prismZ([[-2.6,-.55],[2.6,-.55],[1.6,0],[-1.6,0]],-L,L);});
  add(INK2,function(g){var z=L+.004,t=[[-1.9,-.32],[-1.5,-.16],[-1.15,-.38],[-.75,-.14],[-.35,-.34],[.05,-.12],[.4,-.36],[.8,-.15],[1.2,-.34],[1.55,-.13],[-2.1,-.44],[1.95,-.36]];
    t.forEach(function(p){g.line([p[0]-.05,p[1]-.04,z],[p[0],p[1]+.04,z]).line([p[0],p[1]+.04,z],[p[0]+.05,p[1]-.04,z]).line([p[0]+.05,p[1]-.04,z],[p[0]-.05,p[1]-.04,z]);});},{nofill:true});
  /* 枕木（1本は交換で抜いてあり、破線で位置だけ示す） */
  add(INK,function(g){for(var k=0;k<N;k++){if(k===SWAP)continue;var z=-(N-1)/2*SP+k*SP;g.prismZ(SLP,z-.13,z+.13);}});
  var zs=-(N-1)/2*SP+SWAP*SP;
  add(INK,function(g){g.prismZ(SLP,zs-.13,zs+.13,'dash');},{nofill:true});
  /* レール（中央に継ぎ目）と継目板 */
  add(INK,function(g){[-RX,RX].forEach(function(x){[[-L,0],[0,L]].forEach(function(s){g.prismZ(shift(FOOT,x,.2),s[0],s[1]).prismZ(shift(WEB,x,.2),s[0],s[1]).prismZ(shift(HEAD,x,.2),s[0],s[1]);});});});
  add(INK,function(g){[-RX,RX].forEach(function(x){[-1,1].forEach(function(s){g.box(x+s*.036,.2+.125,0,.028,.1,.84);[-.3,-.12,.12,.3].forEach(function(z){g.box(x+s*.058,.2+.125,z,.02,.034,.034);});});});});
  /* 軌間（黄色の寸法線）と中心線 */
  add(YEL,function(g){var z=L-.05,y=.62,a=RX-.07;g.line([-a,y,z],[a,y,z]).line([-a,y-.08,z],[-a,y+.08,z]).line([a,y-.08,z],[a,y+.08,z]).dash([-a,.33,z],[-a,.54,z],.05).dash([a,.33,z],[a,.54,z],.05);},{nofill:true});
  add(INK2,function(g){g.dash([0,-.5,L+.004],[0,.9,L+.004],.09);},{nofill:true});
  /* 間隔（枕木2本の中心の間） */
  add(INK,function(g){var x=-1.45,y=.012,z0=-(N-1)/2*SP,z1=z0+SP;g.line([x,y,z0],[x,y,z1]).line([x-.07,y,z0],[x+.07,y,z0]).line([x-.07,y,z1],[x+.07,y,z1]).dash([-1.08,y,z0],[x-.02,y,z0],.05).dash([-1.08,y,z1],[x-.02,y,z1],.05);},{nofill:true});
  /* 交換する枕木（黄色）と矢印 */
  add(YEL,function(g){g.prismZ(SLP,zs-.13,zs+.13);},{fill:YPAPER,dyn:moving});
  add(YEL,function(g){var y=.1,z=zs+.42;g.line([1.25,y,z],[1.95,y,z]).line([1.25,y,z],[1.43,y,z-.1]).line([1.25,y,z],[1.43,y,z+.1]);},{nofill:true});
  return zs;
}

function Scene(root,opt){
  var self=this,stage=root.querySelector('.zu__stage'),cv=stage.querySelector('canvas'),gl=null;
  try{gl=cv.getContext('webgl',{antialias:true,alpha:true,preserveDrawingBuffer:!!opt.fixed});}catch(e){}
  if(!gl){stage.classList.add('is-nogl');return;}
  function sh(t,s){var o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);return o;}
  var pg=gl.createProgram();gl.attachShader(pg,sh(gl.VERTEX_SHADER,VS));gl.attachShader(pg,sh(gl.FRAGMENT_SHADER,FS));
  gl.bindAttribLocation(pg,0,'aP');gl.bindAttribLocation(pg,1,'aN');gl.linkProgram(pg);
  if(!gl.getProgramParameter(pg,gl.LINK_STATUS)){stage.classList.add('is-nogl');return;}
  gl.useProgram(pg);
  var U={};['uVP','uOff','uCol','uLine'].forEach(function(n){U[n]=gl.getUniformLocation(pg,n);});
  gl.enable(gl.DEPTH_TEST);gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1,1);gl.clearColor(0,0,0,0);

  var parts=[],time=0;
  function add(lcol,fn,o){o=o||{};var g=new Geo();fn(g);var p={lcol:lcol,fill:o.fill||PAPER,dyn:o.dyn||null,n:o.nofill?0:g.v.length/6,ln:g.l.length/3};
    if(p.n){p.vb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,p.vb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(g.v),gl.STATIC_DRAW);}
    p.lb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,p.lb);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(g.l),gl.STATIC_DRAW);parts.push(p);}
  /* 交換する枕木：横へ引き出し、戻す */
  function slide(t){if(opt.fixed||REDUCE)return [OUT,0,0];var c=(t%7)/7,k=c<.12?0:c<.45?(c-.12)/.33:c<.62?1:c<.95?1-(c-.62)/.33:0;k=k*k*(3-2*k);return [OUT*k,0,0];}
  var zs=build(add,slide);

  var LB=[
    {t:'軌間',p:[0,.7,L-.05],c:'lb--y lb--dim'},{t:'レール',p:[RX,.51,2.6]},{t:'枕木',p:[-.6,.2,-.7]},
    {t:'道床',p:[2.05,-.28,L]},{t:'間隔',p:[-1.75,.012,-(N-1)/2*SP+SP/2],c:'lb--dim'},{t:'枕木交換',p:[OUT,.2,zs],c:'lb--y',move:true}
  ];
  var box=stage.querySelector('.zu__labels'),labels=LB.map(function(o){var el=document.createElement('span');el.className='lb '+(o.c||'');el.textContent=o.t;box.appendChild(el);o.el=el;o.base=el.className;return o;});

  var VIEWS={naname:{yaw:.68,pitch:.5,hh:3.25,hide:''},danmen:{yaw:0,pitch:.02,hh:2.3,hide:'間隔'},sokumen:{yaw:Math.PI/2,pitch:.02,hh:3.0,hide:'軌間,枕木'},ue:{yaw:0,pitch:1.52,hh:3.7,hide:'道床,軌間'}};
  var cam={yaw:.68,pitch:.5,hh:3.25},camT={yaw:.68,pitch:.5,hh:3.25},hide='',W=0,H=0,asp=1.33,VP=null,drag=false,px=0,py=0;
  var btns=[].slice.call(root.querySelectorAll('[data-v]'));
  function setView(k){var v=VIEWS[k],y=v.yaw;while(y-camT.yaw>Math.PI)y-=2*Math.PI;while(y-camT.yaw<-Math.PI)y+=2*Math.PI;camT.yaw=y;camT.pitch=v.pitch;camT.hh=v.hh;hide=v.hide;btns.forEach(function(b){b.setAttribute('aria-pressed',b.getAttribute('data-v')===k?'true':'false');});kick();}
  btns.forEach(function(b){b.addEventListener('click',function(){setView(b.getAttribute('data-v'));});});
  if(!opt.fixed){
    cv.addEventListener('pointerdown',function(e){drag=true;px=e.clientX;py=e.clientY;cv.classList.add('is-drag');try{cv.setPointerCapture(e.pointerId);}catch(_){}});
    cv.addEventListener('pointermove',function(e){if(!drag)return;var dx=e.clientX-px,dy=e.clientY-py;px=e.clientX;py=e.clientY;camT.yaw-=dx*.007;camT.pitch=Math.max(.02,Math.min(1.52,camT.pitch+dy*.005));cam.yaw=camT.yaw;cam.pitch=camT.pitch;camT.hh=3.25;hide='';btns.forEach(function(b){b.setAttribute('aria-pressed','false');});kick();});
    var up=function(){drag=false;cv.classList.remove('is-drag');};
    cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);cv.addEventListener('lostpointercapture',up);
    cv.addEventListener('keydown',function(e){if(e.key==='ArrowLeft'||e.key==='ArrowRight'){camT.yaw+=(e.key==='ArrowLeft'?.2:-.2);btns.forEach(function(b){b.setAttribute('aria-pressed','false');});kick();e.preventDefault();}});
  }
  function draw(dt){
    var dpr=Math.min(window.devicePixelRatio||1,2),w=Math.round(cv.clientWidth*dpr),h=Math.round(cv.clientHeight*dpr);
    if(w&&h&&(w!==cv.width||h!==cv.height)){cv.width=w;cv.height=h;}
    W=cv.clientWidth;H=cv.clientHeight;asp=W/(H||1);gl.viewport(0,0,cv.width,cv.height);
    var k=REDUCE?1:1-Math.exp(-dt*5.5);cam.yaw+=(camT.yaw-cam.yaw)*k;cam.pitch+=(camT.pitch-cam.pitch)*k;cam.hh+=(camT.hh-cam.hh)*k;
    var hh=cam.hh*Math.max(1,1.2/asp),cp=Math.cos(cam.pitch),t=[.35,.02,0];
    var eye=[t[0]+30*cp*Math.sin(cam.yaw),t[1]+30*Math.sin(cam.pitch),t[2]+30*cp*Math.cos(cam.yaw)];
    VP=mul(ortho(hh*asp,hh,1,80),lookAt(eye,t,[0,1,0]));
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.uniformMatrix4fv(U.uVP,false,new Float32Array(VP));
    var mv=[0,0,0],i,p;
    for(i=0;i<parts.length;i++){p=parts[i];var o=p.dyn?p.dyn(time):[0,0,0];if(p.dyn)mv=o;gl.uniform3fv(U.uOff,o);
      if(p.n){gl.uniform1f(U.uLine,0);gl.uniform3fv(U.uCol,p.fill);gl.bindBuffer(gl.ARRAY_BUFFER,p.vb);gl.enableVertexAttribArray(0);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(0,3,gl.FLOAT,false,24,0);gl.vertexAttribPointer(1,3,gl.FLOAT,false,24,12);gl.drawArrays(gl.TRIANGLES,0,p.n);}
      gl.uniform1f(U.uLine,1);gl.uniform3fv(U.uCol,p.lcol);gl.bindBuffer(gl.ARRAY_BUFFER,p.lb);gl.enableVertexAttribArray(0);gl.disableVertexAttribArray(1);gl.vertexAttribPointer(0,3,gl.FLOAT,false,12,0);gl.drawArrays(gl.LINES,0,p.ln);}
    for(i=0;i<labels.length;i++){var Lb=labels[i],x=Lb.p[0]-(Lb.move?OUT-mv[0]:0),y=Lb.p[1],z=Lb.p[2];
      var cx=VP[0]*x+VP[4]*y+VP[8]*z+VP[12],cy=VP[1]*x+VP[5]*y+VP[9]*z+VP[13],sx=(cx*.5+.5)*W,sy=(1-(cy*.5+.5))*H,vis=sx>24&&sx<W-24&&sy>36&&sy<H-6&&(','+hide+',').indexOf(','+Lb.t+',')<0;
      Lb.el.style.transform='translate('+sx.toFixed(1)+'px,'+sy.toFixed(1)+'px) translate(-50%,-100%) translateY('+(/lb--dim/.test(Lb.base)?'-4px':'-16px')+')';
      Lb.el.className=Lb.base+(vis?' is-on':'');}
  }
  var inView=false,raf=0,prev=0;
  function tick(now){raf=0;var dt=Math.min(.05,(now-prev)/1000||0);prev=now;time+=dt;draw(dt);
    var moving=Math.abs(camT.yaw-cam.yaw)+Math.abs(camT.pitch-cam.pitch)+Math.abs(camT.hh-cam.hh)>.0005;
    if(inView&&!document.hidden&&(moving||drag||(!opt.fixed&&!REDUCE)))raf=requestAnimationFrame(tick);}
  function kick(){if(!raf&&inView&&!document.hidden){prev=performance.now();raf=requestAnimationFrame(tick);}}
  if('IntersectionObserver' in window){new IntersectionObserver(function(es){inView=es[0].isIntersecting;kick();},{rootMargin:'80px'}).observe(stage);}else{inView=true;}
  document.addEventListener('visibilitychange',kick);window.addEventListener('resize',function(){draw(0);kick();});
  cv.addEventListener('webglcontextlost',function(e){e.preventDefault();stage.classList.add('is-nogl');});
  draw(0);kick();self.ok=true;
  (window.__zu=window.__zu||[]).push({setView:setView,state:function(){return {parts:parts.length,yaw:cam.yaw,pitch:cam.pitch,w:cv.width,h:cv.height};}});
}

/* ---------- 組み込み：FIG.01 の線画を、立体図に置き換える ----------
   立体の表示ができない端末・JSが動かないときは、元の線画（.art__duo）がそのまま出る */
function rgb(s){var m=(s||'').match(/[\d.]+/g)||[0,0,0];return [m[0]/255,m[1]/255,m[2]/255,m[3]==null?1:+m[3]];}
function mix(a,b,k){return [a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k,a[2]+(b[2]-a[2])*k];}
function init(){
  var fig=document.querySelector('.art--seq'),zu=fig&&fig.querySelector('.zu');
  if(!fig||!zu)return;
  try{
    var svg=fig.querySelector('.art__svg'),sec=fig.closest?fig.closest('.sec'):null,cs=sec?getComputedStyle(sec):null;
    INK=rgb(getComputedStyle(svg).color).slice(0,3);
    /* 地の色：節の地は上から下へのぼかしなので、図の位置の色を割り出す */
    var g=cs?(cs.backgroundImage.match(/rgba?\([^)]+\)/g)||[]):[];
    if(g.length>=2){var sr=sec.getBoundingClientRect(),fr=fig.getBoundingClientRect(),k=Math.max(0,Math.min(1,(fr.top+fr.height/2-sr.top)/(sr.height||1)));PAPER=mix(rgb(g[0]),rgb(g[g.length-1]),k);}
    else{PAPER=rgb(cs&&cs.backgroundColor!=='rgba(0, 0, 0, 0)'?cs.backgroundColor:getComputedStyle(document.body).backgroundColor).slice(0,3);}
    var y=fig.querySelector('.y'),yf=fig.querySelector('.yf'),yc=rgb(y?getComputedStyle(y).stroke:'rgb(242,182,0)'),fc=rgb(yf?getComputedStyle(yf).fill:'rgba(242,182,0,.2)');
    YEL=yc.slice(0,3);YPAPER=mix(PAPER,fc,fc[3]);INK2=mix(INK,PAPER,.42);
    zu.hidden=false;
    zu.style.setProperty('--zu-paper','rgb('+PAPER.map(function(v){return Math.round(v*255);}).join(',')+')');
    var s=new Scene(zu,{fixed:false});
    if(!s.ok){zu.hidden=true;return;}
    fig.classList.add('has-zu');
  }catch(e){zu.hidden=true;fig.classList.remove('has-zu');}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();

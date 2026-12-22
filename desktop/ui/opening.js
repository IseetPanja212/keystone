// Keystone's opening: the object comes apart, shows what's inside, then locks back together.
'use strict';
const Opening = (() => {
const cl=(x)=>Math.max(0,Math.min(1,x)),mix=(a,b,k)=>a+(b-a)*k;
const io=(t,a,b)=>{const x=cl((t-a)/(b-a));return x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2},out=(t,a,b)=>1-Math.pow(1-cl((t-a)/(b-a)),4);
const back=(t,a,b)=>{const x=cl((t-a)/(b-a))-1;return x<=-1?0:1+2.2*x*x*x+1.2*x*x};
const el=(p,c,h='')=>{const e=document.createElement('div');e.className=c;e.innerHTML=h;p.append(e);return e};
// ---------- Keystone: 14 blocks and the stone that locks them
function key(st){
  const c=st.querySelector('canvas'),g=c.getContext('2d'),N=15,R0=168,R1=268,D=62;
  const names=['Logic','Leads','Lags','Link types','Hard constraints','High float','Negative float','High duration','Invalid dates','Resources','Missed tasks','Critical path','CPLI','BEI'],bad=[1,2,3,4,5,6,9,11];
  const B=[...Array(N)].map((_,i)=>{const a0=Math.PI*(1-i/N),a1=Math.PI*(1-(i+1)/N),m=(a0+a1)/2;return{i,a0,a1,m,k:i===7,n:i<7?i+1:i,z:((i*37)%11-5)/5}});
  return(t,mx,my)=>{
    const ex=back(t,1.1,2.6)*(1-io(t,4.5,5.9)),lit=cl((t-1.7)/.7)*(1-cl((t-4.6)/1)),settle=t>6.5?Math.exp(-(t-6.5)*5)*Math.sin((t-6.5)*26)*3:0;
    const ry=-.42+mx*.5+.1*Math.sin(t*.7)+ex*.12,rx=.17+my*.3,cy=Math.cos(ry),sy=Math.sin(ry),cx=Math.cos(rx),sx=Math.sin(rx);
    const pr=(x,y,z)=>{const X=x*cy+z*sy,Z=-x*sy+z*cy,Y=y*cx-Z*sx,W=y*sx+Z*cx,f=1500/(1500+W);return[750+X*f*1.78,935-Y*f*1.78+settle,W]};
    g.clearRect(0,0,1500,1260);
    const s=g.createRadialGradient(770,975,20,770,975,560);s.addColorStop(0,'rgba(30,34,40,.42)');s.addColorStop(1,'rgba(30,34,40,0)');g.save();g.translate(0,800);g.scale(1,.18);g.translate(0,0);g.fillStyle=s;g.fillRect(0,0,1500,2200);g.restore();
    const F=[];
    for(const b of B){
      const gap=.012,d=b.k?io(t,1,2.1)*(1-io(t,5.8,6.5))*105:ex*(44+12*Math.abs(b.z)),ox=Math.cos(b.m)*d,oy=Math.sin(b.m)*d+(b.k?0:0),oz=b.k?0:b.z*ex*40;
      const p=(r,a,z)=>[Math.cos(a)*r+ox,Math.sin(a)*r+oy,z+oz],a0=b.a0-gap,a1=b.a1+gap,r1=b.k?R1+16:R1,r0=b.k?R0-8:R0,h=b.k?D+7:D;
      const arc=(r,z)=>[0,.5,1].map(k=>p(r,mix(a0,a1,k),z)),fo=arc(r1,-h),fi=arc(r0,-h),bo=arc(r1,h),bi=arc(r0,h);
      const isBad=!b.k&&bad.includes(b.n),L=isBad?lit:0,base=b.k?[92,196,146]:[mix(58,222,L),mix(62,74,L),mix(69,62,L)];
      const add=(q,lum,front)=>{const P=q.map(v=>pr(...v));let A=0;for(let i=0;i<P.length;i++){const n=P[(i+1)%P.length];A+=P[i][0]*n[1]-n[0]*P[i][1]}if(A<=0)return;F.push({P,w:P.reduce((s,v)=>s+v[2],0)/P.length,c:base.map(v=>Math.min(255,v*lum)|0),b,front,q:p,r1,r0,h})};
      add([...fo,...[...fi].reverse()],1.08,true);
      add([...[...fo].reverse(),...bo],1.75);add([...fi,...[...bi].reverse()],.5);
      add([fi[0],bi[0],bo[0],fo[0]],.72);add([fo[2],bo[2],bi[2],fi[2]],.86);
    }
    F.sort((a,b)=>b.w-a.w);
    for(const f of F){g.beginPath();f.P.forEach((v,i)=>i?g.lineTo(v[0],v[1]):g.moveTo(v[0],v[1]));g.closePath();
      if(f.front){const q=f.P,gr=g.createLinearGradient(q[1][0],q[1][1],q[4][0],q[4][1]);gr.addColorStop(0,`rgb(${f.c.map(v=>Math.min(255,v*1.28)|0)})`);gr.addColorStop(1,`rgb(${f.c.map(v=>v*.8|0)})`);g.fillStyle=gr}else g.fillStyle=`rgb(${f.c})`;
      g.fill();g.strokeStyle='rgba(255,255,255,.16)';g.lineWidth=2;g.stroke();
      if(f.front){const b=f.b,rm=(f.r0+f.r1)/2,o=pr(...f.q(rm,b.m,-f.h));g.fillStyle=b.k?'#0c2a1c':'rgba(255,255,255,.9)';g.font=`700 ${b.k?0:38}px Fam`;g.textAlign='center';g.textBaseline='middle';
        if(b.k){g.strokeStyle='#0c2a1c';g.lineWidth=9;g.lineCap=g.lineJoin='round';g.beginPath();g.moveTo(o[0]-20,o[1]+2);g.lineTo(o[0]-5,o[1]+17);g.lineTo(o[0]+21,o[1]-15);g.globalAlpha=t<1.1?1:cl((t-6.4)/.3);g.stroke();g.globalAlpha=1}else g.fillText(b.n,o[0],o[1])}}
    const la=cl((t-2.4)/.5)*(1-cl((t-4.3)/.4));
    if(la>0){g.globalAlpha=la;g.font='600 27px Pub';g.textBaseline='middle';for(const b of B)if(!b.k&&bad.includes(b.n)){const d=ex*(44+12*Math.abs(b.z)),r=R1+d+(b.n===5?62:b.n===4?20:26),v=pr(Math.cos(b.m)*r,Math.sin(b.m)*r,-D+b.z*ex*40);g.fillStyle='#8e2016';g.textAlign=Math.abs(Math.cos(b.m))<.3?'center':Math.cos(b.m)<0?'right':'left';g.fillText(names[b.n-1],v[0],v[1])}g.globalAlpha=1}
  }}

const LOOK = `*{box-sizing:border-box}:host{display:block}.fit{position:relative;width:100%}.stage{position:absolute;left:0;top:0;height:630px;transform-origin:0 0}.obj{position:absolute;right:0;top:0;width:750px;height:630px}
.txt{position:absolute;left:64px;top:0;height:630px;width:430px;display:flex;flex-direction:column;justify-content:center;z-index:5;pointer-events:none}
.nm{font:700 30px Fam;margin-bottom:22px}.txt h2{font:700 54px/1.03 Fam;letter-spacing:-1.2px;margin:0 0 20px;text-wrap:balance}.txt p{margin:0;font-size:20px}
canvas{position:absolute;left:0;top:0;width:750px;height:630px}
.scene{position:absolute;right:0;top:0;width:720px;height:630px;perspective:1700px}
.iso,.iso .L{position:absolute;transform-style:preserve-3d}.iso{left:50%;top:50%}
.tag{position:absolute;left:0;top:0;font:600 17px Pub;white-space:nowrap;opacity:0;pointer-events:none;z-index:6}
.key{background:linear-gradient(165deg,#e4e7ea,#c6cbd1)}.key p{color:#444a51}`;
const about = {"name": "Keystone", "line": "Find what's wrong before your client does.", "sub": "14 checks for your P6 schedule", "bg": "linear-gradient(165deg,#e4e7ea,#c6cbd1)", "dark": false, "from": 0.9, "to": 7.1, "speed": 1.2, "still": 8.2};
// One moving picture, drawn from a clock, so it can be played, paused or photographed at any moment.
// card: with the headline beside it (the app's intro, link pictures, videos). Without: the object alone (the website).
return function Opening(host, { card = false } = {}) {
  const W = card ? 1200 : 750, root = host.attachShadow({ mode: 'open' }), sheet = new CSSStyleSheet();
  sheet.replaceSync(LOOK); root.adoptedStyleSheets = [sheet];
  root.innerHTML = `<div class="fit"><div class="stage key">${card ? `<div class="txt"><b class="nm">${about.name}</b><h2>${about.line}</h2><p>${about.sub}</p></div>` : ''}<div class="obj" aria-hidden="true"><canvas width="1500" height="1260"></canvas></div></div></div>`;
  const fit = root.querySelector('.fit'), stage = root.querySelector('.stage'), obj = root.querySelector('.obj');
  fit.style.aspectRatio = `${W}/630`; stage.style.width = W + 'px'; stage.style.background = 'none';
  const draw = key(obj);
  let t = 0, mx = 0, my = 0, tx = 0, ty = 0, on = true, run = null, raf = 0, last = 0;
  const paint = () => draw(t, mx, my);
  const size = () => { stage.style.transform = `scale(${fit.clientWidth / W})`; paint(); };
  new ResizeObserver(size).observe(fit);
  new IntersectionObserver((e) => { on = e[0].isIntersecting; if (on) wake(); }).observe(fit);
  function tick(now) {
    const d = Math.min(0.05, (now - last) / 1000); last = now; raf = 0;
    if (run) { t += d * run.speed; if (t >= run.to) { t = run.to; const r = run; run = null; r.done?.(); } }
    mx += (tx - mx) * 0.08; my += (ty - my) * 0.08; paint();
    if (on && (run || Math.abs(tx - mx) + Math.abs(ty - my) > 0.002)) raf = requestAnimationFrame(tick); // rest when nothing moves
  }
  function wake() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } }
  const area = card ? window : fit;
  area.addEventListener('pointermove', function move(e) { if (!fit.isConnected) { area.removeEventListener('pointermove', move); return; } const r = fit.getBoundingClientRect(); tx = (e.clientX - r.left) / r.width - 0.5; ty = (e.clientY - r.top) / r.height - 0.5; wake(); });
  fit.addEventListener('pointerleave', () => { tx = ty = 0; wake(); });
  Opening.ready.then(size);
  return {
    get t() { return t; },
    seek(x) { run = null; t = x; paint(); },
    play({ from = about.from, to = 8.6, speed = 1, done } = {}) { t = from; run = { to, speed, done }; wake(); },
  };
};
})();
Opening.about = {"name": "Keystone", "line": "Find what's wrong before your client does.", "sub": "14 checks for your P6 schedule", "bg": "linear-gradient(165deg,#e4e7ea,#c6cbd1)", "dark": false, "from": 0.9, "to": 7.1, "speed": 1.2, "still": 8.2};
Opening.ready = Promise.all([["Fam", 700, "familjen-grotesk-latin-700-normal"], ["Pub", 400, "public-sans-latin-400-normal"], ["Pub", 600, "public-sans-latin-600-normal"]].map(([n, w, f]) => { const x = new FontFace(n, `url(fonts/${f}.woff2)`, { weight: String(w) }); document.fonts.add(x); return x.load().catch(() => {}); }));

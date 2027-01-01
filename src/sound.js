// Original sounds computed from noise and tones, same recipes as the phone app.
const R=44100; let ctx, bank={};
const rng=s=>()=>{s=(s*16807)%2147483647;return s/1073741823.5-1};
function shot(w,seed){ const r=rng(seed),s=new Float32Array(R*(.35+.5*w)|0); let lo=0,lw=0,ph=0; const cut=.35-.2*w;
  for(let i=0;i<s.length;i++){const t=i/R,n=r(); lo+=(n-lo)*cut; lw+=(lo-lw)*.06; ph+=2*Math.PI*(45+110*Math.exp(-t*28))/R;
    s[i]=Math.tanh(1.6*(n*Math.exp(-t*160)*.9+lo*Math.exp(-t*(24-10*w))*.9+Math.sin(ph)*Math.exp(-t*(18-7*w))*(.5+.4*w)+lw*Math.exp(-t*6)*.8))*.85;} return s; }
function clicks(len,...at){ const r=rng(7),s=new Float32Array(R*len|0);
  for(const a of at)for(let i=a*R|0,n=0;i<s.length&&n<R/8;i++,n++){const t=n/R;s[i]+=(r()*Math.exp(-t*220)+.35*Math.sin(t*14765)*Math.exp(-t*90)+.25*Math.sin(t*23310)*Math.exp(-t*120))*.5;} return s; }
function tones(len,...f){ const e=R*len|0,s=new Float32Array(e*f.length+R/5);
  f.forEach((h,k)=>{for(let n=0;n<e+R/5;n++){const t=n/R,w=2*Math.PI*h*t;s[k*e+n]+=(Math.sin(w)+.3*Math.sin(2*w))*Math.min(1,t*200)*Math.exp(-t*9)*.3;}}); return s; }
/** Must be called from a tap: phones refuse sound otherwise. */
export function unlock(){
  if(!ctx){ ctx=new (window.AudioContext||window.webkitAudioContext)();
    const all={shot0:shot(.35,3),shot1:shot(.15,5),shot2:shot(1,9),reload:clicks(1.1,.05,.55,.9),empty:clicks(.15,.01),hit:tones(.05,1500),boom:shot(1,21),
      near:tones(.09,520,520),dead:tones(.16,330,247,165),beep:tones(.12,660),go:tones(.1,660,990),taken:tones(.1,587,784),capture:tones(.11,523,659,784,1047),level:tones(.1,659,880,1175),mark:tones(.06,880)};
    for(const k in all){const b=ctx.createBuffer(1,all[k].length,R);b.getChannelData(0).set(all[k]);bank[k]=b;} }
  ctx.resume();
}
export function play(k,gain=.8){ if(!ctx||!bank[k]) return; const s=ctx.createBufferSource(),g=ctx.createGain(); s.buffer=bank[k]; g.gain.value=gain; s.connect(g).connect(ctx.destination); s.start(); }

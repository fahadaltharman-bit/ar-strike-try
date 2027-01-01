// Original sounds computed from noise and tones, same recipes as the phone app.
const R=44100; let ctx, bank={}, live=new Set(), out;
const FILES=["shot0","shot1","shot2","magOut","magIn","rack","bolt","onMetal0","onMetal1","onMetal2","onWood0","onWood1","onStone0","onStone1","boom"];
const rng=s=>()=>{s=(s*16807)%2147483647;return s/1073741823.5-1};
function clicks(len,...at){ const r=rng(7),s=new Float32Array(R*len|0);
  for(const a of at)for(let i=a*R|0,n=0;i<s.length&&n<R/8;i++,n++){const t=n/R;s[i]+=(r()*Math.exp(-t*220)+.35*Math.sin(t*14765)*Math.exp(-t*90)+.25*Math.sin(t*23310)*Math.exp(-t*120))*.5;} return s; }
function tones(len,...f){ const e=R*len|0,s=new Float32Array(e*f.length+R/5);
  f.forEach((h,k)=>{for(let n=0;n<e+R/5;n++){const t=n/R,w=2*Math.PI*h*t;s[k*e+n]+=(Math.sin(w)+.3*Math.sin(2*w))*Math.min(1,t*200)*Math.exp(-t*9)*.3;}}); return s; }
/** A dull blow with a short breath of noise. */
function thud(){ const r=rng(11),s=new Float32Array(R*.28|0); let l=0; for(let i=0;i<s.length;i++){const t=i/R; l+=(r()-l)*.12; s[i]=(Math.sin(2*Math.PI*(95-90*t)*t)*Math.exp(-t*16)+l*1.6*Math.exp(-t*22))*.8;} return s; }
/** Must be called from a tap: phones refuse sound otherwise. */
export function unlock(){
  // iPhone: without this the silent switch mutes the game.
  try { if(navigator.audioSession) navigator.audioSession.type="playback"; } catch { /* older phones */ }
  if(!ctx){ ctx=new (window.AudioContext||window.webkitAudioContext)();
    const all={empty:clicks(.15,.01),hurt:thud(),hit:tones(.05,1500),kill:tones(.07,1200,1800),
      near:tones(.09,520,520),dead:tones(.16,330,247,165),beep:tones(.12,660),go:tones(.1,660,990),taken:tones(.1,587,784),capture:tones(.11,523,659,784,1047),level:tones(.1,659,880,1175),mark:tones(.06,880)};
    for(const k in all){const b=ctx.createBuffer(1,all[k].length,R);b.getChannelData(0).set(all[k]);bank[k]=b;}
    for(const f of FILES) fetch("sounds/"+f+".wav").then(r=>r.ok?r.arrayBuffer():Promise.reject(r.status)).then(d=>ctx.decodeAudioData(d)).then(b=>bank[f]=b).catch(e=>console.error("sound",f,e));
    const c=out=ctx.createDynamicsCompressor(); c.threshold.value=-10; c.ratio.value=6; c.attack.value=.001; c.release.value=.12; c.connect(ctx.destination); }
  ctx.resume();
}
export const wake=()=>{ if(ctx&&ctx.state!=="running") ctx.resume(); };
/** Some sounds have variants (onMetal0, onMetal1...). Each play differs a little so bursts do not sound like a machine. */
export function play(k,gain=.8,delay=0){
  if(!ctx) return; let n=0; while(bank[k+n]&&!bank[k]) n++; const b=bank[k]||bank[k+Math.floor(Math.random()*n)]; if(!b) return;
  const s=ctx.createBufferSource(),g=ctx.createGain(); s.buffer=b; g.gain.value=gain; if(/^(shot|on)/.test(k)) s.playbackRate.value=.96+Math.random()*.08;
  s.connect(g).connect(out); s.start(ctx.currentTime+delay);
  if(/^(mag|rack|bolt)/.test(k)){ live.add(s); s.onended=()=>live.delete(s); }
  log.push(k); if(log.length>60) log.shift();
}
export const cancel=()=>{ for(const s of live) try{s.stop()}catch{/* not started */} live.clear(); };
export const log=[], loaded=()=>FILES.filter(f=>bank[f]).length+"/"+FILES.length;

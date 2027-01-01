// Understands the real room from the points the tracker sees: where the floor is, and where furniture stands.
const BIN=.04, CELL=.16, PATIENCE=45, EYES=36, MEMORY=160;
/** Lowest wide level below the phone. Points are [x,y,z,confidence] in tracker units. */
export function findFloor(pts,camY){
  const h=new Map();
  for(const p of pts){ const d=camY-p[1]; if(d<.4||d>3) continue; const b=Math.round(p[1]/BIN); let e=h.get(b); if(!e) h.set(b,e=new Set()); e.add(Math.round(p[0]*4)+","+Math.round(p[2]*4)); }
  const s=[...h.keys()].sort((a,b)=>a-b).map(b=>{ const c=new Set(); for(const k of [b-1,b,b+1]) h.get(k)?.forEach(x=>c.add(x)); return {b,a:c.size}; });
  const need=Math.max(5,Math.max(0,...s.map(x=>x.a))*.45); let i=s.findIndex(x=>x.a>=need); if(i<0) return null;
  while(i+1<s.length&&s[i+1].b-s[i].b<=1&&s[i+1].a>s[i].a) i++;
  const y=pts.filter(p=>Math.abs(p[1]-s[i].b*BIN)<.07).map(p=>p[1]).sort((a,b)=>a-b); return {y:y[y.length>>1],area:s[i].a};
}
export class Room {
  constructor(){ this.batches=[]; this.recent=[]; this.floor=null; this.steady=0; this.playing=false; this.cells=new Map(); this.cam=[]; }
  /** Call a few times a second with fresh points and the phone position. */
  add(points,cam){
    this.batches.push(points.filter(p=>p[3]>.25)); if(this.batches.length>14) this.batches.shift();
    this.cam.push(cam[1]); if(this.cam.length>14) this.cam.shift();
    const f=findFloor(this.batches.flat(),cam[1]); if(!f) { this.steady=0; return; }
    this.recent.push(f.y); if(this.recent.length>9) this.recent.shift();
    const s=[...this.recent].sort((a,b)=>a-b); let mid=s[s.length>>1]; this.steady=s.length>=7&&s[s.length-2]-s[1]<.08&&f.area>=12?this.steady+1:0; this.settle(mid); mid=this.floor;
    this.eyes.push(cam[1]-mid); if(this.eyes.length>MEMORY) this.eyes.shift();
    if(this.steady<1) return;
    // Anything solid well above the floor: remember the column it stands in.
    const now=new Map();
    for(const p of points){ const up=p[1]-mid; if(p[3]<.35||up<.22||up>1.7) continue; const k=Math.round(p[0]/CELL)+","+Math.round(p[2]/CELL); let c=now.get(k); if(!c) now.set(k,c=[]); c.push(up); }
    for(const [k,v] of now){ let c=this.cells.get(k); if(!c) this.cells.set(k,c={n:0,h:0}); const top=v.sort((a,b)=>b-a)[v.length>3?1:0]; c.h=c.n?c.h+(top-c.h)*(top>c.h?.4:.08):top; c.n=Math.min(c.n+1,40); }
    if(++this.t%20===0) for(const [k,c] of this.cells) if((c.n-=1)<=0) this.cells.delete(k);
  }
  t=0; eyes=[]; doubt=0;
  /** Small moves of the floor are followed at once. A big jump must last, because stray points below the floor come and go. */
  settle(y){
    if(this.floor===null||Math.abs(y-this.floor)<.1||++this.doubt>(this.playing?PATIENCE:12)){ if(this.floor!==null) { const d=y-this.floor; this.eyes=this.eyes.map(e=>e-d); } this.floor=y; this.doubt=0; }
  }
  /** Tracker units per metre. The tracker's own scale drifts while you walk; the phone's height above the floor gives it away.
      Crouching for a moment must not shrink the room, so it only goes down when the phone has been low for a long time. */
  scale(height,now){
    if(this.eyes.length<8) return now;
    const at=(l,q)=>[...l].sort((a,b)=>a-b)[Math.floor(l.length*q)]/height, mid=at(this.eyes.slice(-EYES),.5), high=at(this.eyes,.9);
    return Math.min(4,Math.max(.25,mid>now?mid:high<now?high:now));
  }
  /** Phone height above the floor in tracker units. */
  get eye(){ return this.cam.reduce((a,b)=>a+b,0)/this.cam.length-this.floor; }
  /** Columns seen often enough, with a neighbour, so a stray point never makes one. [x,z,height] */
  get furniture(){
    const ok=new Map([...this.cells].filter(([,c])=>c.n>=5)), out=[];
    for(const [k,c] of ok){ const [i,j]=k.split(",").map(Number); let n=0; for(let a=-1;a<2;a++) for(let b=-1;b<2;b++) if((a||b)&&ok.has((i+a)+","+(j+b))) n++; if(n>=2) out.push([i*CELL,j*CELL,c.h]); }
    return out;
  }
  static CELL=CELL;
}

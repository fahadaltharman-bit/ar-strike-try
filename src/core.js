// Game rules, ported from the phone app so the trial plays by the same numbers. No rendering here.
export const WEAPONS = [
  {name:"SIDEARM", level:1, damage:26, mag:8, rate:5, reload:1.5, hip:1.2, aim:.3, recoil:1, auto:false, weight:.35},
  {name:"SCRAPPER", level:2, damage:15, mag:18, rate:11, reload:1.9, hip:2.6, aim:1.2, recoil:.6, auto:true, weight:.15},
  {name:"LONGSHOT", level:4, damage:90, mag:5, rate:.9, reload:2.8, hip:3.5, aim:.05, recoil:2, auto:false, weight:1},
];
export const KINDS = [
  {name:"barrier", size:[1.567,1.112,.442], cover:true},
  {name:"powerbox", size:[.92,1.12,.432], cover:true},
  {name:"crate", size:[1.242,.465,.52], cover:true},
  {name:"barrel", size:[.563,.88,.563]},
];
export const TARGET = 3;
/** Big cover hides a standing person: larger cabinets and blocks, crates stacked four high. Real proportions are kept. */
export const NEST = .88; // stacked crates sit into each other a little, so no light shows between them
const BIG = {barrier:[1.35,1], powerbox:[1.5,1], crate:[1,4]};
for (const k of KINDS) { k.real=k.size; k.scale=1; k.stack=1; }
export function coverSize(big){
  for (const k of KINDS) { const [s,n]=big&&BIG[k.name]||[1,1]; k.scale=s; k.stack=n; k.size=[k.real[0]*s,k.real[1]*s*(1+(n-1)*NEST),k.real[2]*s]; }
}
/** Two looks at the same spot on the floor from different places give its true height. */
export function triangulate(a,b){
  const d=a.d[0]*b.d[0]+a.d[1]*b.d[1]+a.d[2]*b.d[2], w=[0,1,2].map(i=>a.o[i]-b.o[i]);
  const da=w[0]*a.d[0]+w[1]*a.d[1]+w[2]*a.d[2], db=w[0]*b.d[0]+w[1]*b.d[1]+w[2]*b.d[2], n=1-d*d;
  if (n<.03) return {problem:"close"}; // under 10 degrees apart
  const s=(d*db-da)/n, t=(db-d*da)/n, p=[0,1,2].map(i=>a.o[i]+a.d[i]*s), q=[0,1,2].map(i=>b.o[i]+b.d[i]*t);
  if (s<=0||t<=0||Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2])>.2) return {problem:"missed"};
  return {height:(p[1]+q[1])/2};
}
export const XP = {target:25, capture:250, round:150, match:300};
export const xpFor = l => 50*(l-1)*(l+2);
export const levelFor = xp => { let l=1; while (xp>=xpFor(l+1)) l++; return l; };

export class Gun {
  constructor(s){ this.s=s; this.ammo=s.mag; this.cool=0; this.left=0; this.released=true; }
  get reloading(){ return this.left>0; }
  get progress(){ return this.left>0 ? 1-this.left/this.s.reload : 0; }
  tick(trigger, dt){
    this.cool=Math.max(0,this.cool-dt);
    if (this.left>0){
      this.left-=dt;
      if (this.left>0){ if(!trigger) this.released=true; return false; }
      this.left=0; this.ammo=this.s.mag;
    }
    const wants=trigger&&(this.s.auto||this.released);
    this.released=!trigger;
    if (!wants||this.cool>0){ if(wants&&!this.s.auto) this.released=true; return false; }
    if (!this.ammo){ this.reload(); return false; }
    this.ammo--; this.cool=1/this.s.rate; return true;
  }
  reload(){ if(this.left>0||this.ammo===this.s.mag) return false; this.left=this.s.reload; return true; }
  refill(){ this.left=this.cool=0; this.ammo=this.s.mag; this.released=true; }
}

// ---- floor geometry; points are [x,z] in metres, yaw in radians as three.js rotation.y ----
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
export function toLocal(p,pt){ const c=Math.cos(p.yaw),s=Math.sin(p.yaw),x=pt[0]-p.at[0],z=pt[1]-p.at[1]; return [x*c-z*s, x*s+z*c]; }
export function propDistance(p,pt){
  const l=toLocal(p,pt),k=KINDS[p.kind].size,dx=Math.abs(l[0])-k[0]/2,dz=Math.abs(l[1])-k[2]/2;
  return Math.hypot(Math.max(dx,0),Math.max(dz,0))+Math.min(Math.max(dx,dz),0);
}
export function corners(p){
  const k=KINDS[p.kind].size,c=Math.cos(p.yaw),s=Math.sin(p.yaw);
  return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>{const x=a*k[0]/2,z=b*k[2]/2;return [p.at[0]+x*c+z*s,p.at[1]-x*s+z*c]});
}
/** Metres along a ray to the prop's box, Infinity when missed. */
export function rayProp(p,o,d){
  const k=KINDS[p.kind].size,a=toLocal(p,[o[0],o[2]]),b=toLocal(p,[p.at[0]+d[0],p.at[1]+d[2]]);
  const O=[a[0],o[1]-k[1]/2,a[1]],D=[b[0],d[1],b[1]]; let near=0,far=Infinity;
  for(let i=0;i<3;i++){ const h=k[i]/2;
    if(Math.abs(D[i])<1e-6){ if(Math.abs(O[i])>h) return Infinity; continue; }
    const t=(-h-O[i])/D[i],u=(h-O[i])/D[i]; near=Math.max(near,Math.min(t,u)); far=Math.min(far,Math.max(t,u)); }
  return near<=far?near:Infinity;
}
export function contains(poly,p){ let r=false;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) r=!r;} return r; }
export function edgeDistance(poly,p){ let best=Infinity;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[j],b=poly[i],ex=b[0]-a[0],ez=b[1]-a[1];
    const t=Math.min(1,Math.max(0,((p[0]-a[0])*ex+(p[1]-a[1])*ez)/Math.max(ex*ex+ez*ez,1e-8)));
    best=Math.min(best,Math.hypot(a[0]+ex*t-p[0],a[1]+ez*t-p[1]));} return best; }
export const area=poly=>{let t=0;for(let i=0,j=poly.length-1;i<poly.length;j=i++)t+=poly[j][0]*poly[i][1]-poly[i][0]*poly[j][1];return Math.abs(t)/2};
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const crosses=(a,b,c,d)=>cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0;
export const selfCrossing=poly=>poly.some((a,i)=>poly.some((c,j)=>j>i+1&&!(i===0&&j===poly.length-1)&&crosses(a,poly[i+1],c,poly[(j+1)%poly.length])));
function fits(poly,p){ const c=corners(p); return c.every(x=>contains(poly,x))&&!poly.some((a,i)=>c.some((q,k)=>crosses(a,poly[(i+1)%poly.length],q,c[(k+1)%4]))); }
function gap(a,b){ return Math.min(propDistance(a,b.at),propDistance(b,a.at),...corners(a).map(c=>propDistance(b,c)),...corners(b).map(c=>propDistance(a,c))); }

const WALK=.8,BASE_CLEAR=.75,EDGE=.3,BODY=.3,MIN_BASES=2;
export function reachable(map,step=.2,body=BODY){
  const [s,g]=map.bases,seen=new Set(["0,0"]),q=[[0,0]];
  while(q.length){ const [i,j]=q.shift(),h=[s[0]+i*step,s[1]+j*step]; if(dist(h,g)<=step*1.01) return true;
    for(const [a,b] of [[0,1],[0,-1],[1,0],[-1,0]]){ const k=(i+a)+","+(j+b); if(seen.has(k)) continue; seen.add(k);
      const p=[s[0]+(i+a)*step,s[1]+(j+b)*step];
      if(contains(map.boundary,p)&&edgeDistance(map.boundary,p)>=body-1e-6&&map.props.every(x=>propDistance(x,p)>=body)) q.push([i+a,j+b]); } }
  return false;
}
/** Small rooms can come out without cover, so try a few layouts. Returns {map} or {problem}; the player's own base is index 0. */
export function generate(boundary,targets=3,rnd=Math.random,{covers=true,big=false,bases,clear}={}){
  coverSize(big);
  let r,best;
  for(let i=0;i<60;i++){
    if(i===40) coverSize(false); // no room for big pieces, so use ordinary ones
    // Tight rooms: cover first and pieces closer together; a walkable path is still guaranteed.
    r=layout(boundary,targets,rnd,i<12?WALK:.3,i%2===1,covers,bases,clear);
    if(r.problem) return r;
    const cover=r.map.props.some(p=>KINDS[p.kind].cover),target=r.map.props.some(p=>p.kind===TARGET);
    if((cover||!covers)&&target) return r;
    if(target||!best) best=r;
  }
  return best;
}
function layout(boundary,targets,rnd,space,coverFirst,covers,bases,clear){
  if(boundary.length<3||selfCrossing(boundary)) return {problem:"shape"};
  const A=area(boundary),step=Math.max(.2,Math.sqrt(A/900)),pts=[];
  const xs=boundary.map(p=>p[0]),zs=boundary.map(p=>p[1]);
  for(let x=Math.min(...xs);x<=Math.max(...xs);x+=step)for(let z=Math.min(...zs);z<=Math.max(...zs);z+=step){const p=[x,z];if(contains(boundary,p)&&edgeDistance(boundary,p)>=EDGE-1e-6)pts.push(p);}
  let best=0,a,b; for(let i=0;i<pts.length;i++)for(let j=i+1;j<pts.length;j++){const d=dist(pts[i],pts[j]);if(d>best){best=d;a=pts[i];b=pts[j];}}
  if(best<MIN_BASES) return {problem:"small",longest:best};
  if(rnd()<.5)[a,b]=[b,a];
  if(bases)[a,b]=bases;
  const map={boundary,bases:[a,b],props:[]}; if(!reachable(map,step)) return {problem:"split"};
  const any=n=>Math.floor(rnd()*n),pick=()=>pts[any(pts.length)],mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],across=Math.atan2(b[0]-a[0],b[1]-a[1]);
  const add=p=>{ if(!fits(boundary,p)||[...map.bases,...(clear?[clear]:[])].some(h=>propDistance(p,h)<BASE_CLEAR)||map.props.some(o=>gap(p,o)<space)) return false;
    map.props.push(p); if(reachable(map,step)) return true; map.props.pop(); return false; };
  const addTargets=n=>{for(let t=0,k=0;t<150&&k<n;t++)if(add({kind:TARGET,at:pick(),yaw:rnd()*6.28}))k++;};
  const wanted=Math.min(8,Math.max(1,Math.round(A/4)));
  if(!coverFirst) addTargets(1);
  const before=map.props.length;
  const first=any(TARGET); if(covers) for(let k=0;k<TARGET&&map.props.length===before;k++) add({kind:(first+k)%TARGET,at:mid,yaw:across});
  if(covers) for(let t=0;t<150&&map.props.length<wanted;t++){ const p={kind:any(TARGET),at:pick(),yaw:across+(rnd()-.5)*.87};
    if(add(p)&&!add({...p,at:[2*mid[0]-p.at[0],2*mid[1]-p.at[1]]})) map.props.pop(); }
  addTargets(coverFirst?targets:targets-1);
  if(covers&&!map.props.some(p=>KINDS[p.kind].cover)) for(let t=0;t<150;t++) if(add({kind:1+t%2,at:pick(),yaw:across+(any(2)?Math.PI/2:0)})) break;
  return {map};
}

// ---- walking into a barrier: warn close by, eliminate when the body is inside ----
export const WARN=.45;
export class BarrierRule {
  constructor(){ this.inside=0; }
  /** "clear" | "near" | "out" */
  tick(phone,body,dt){ this.inside=body<=0?this.inside+dt:0; return this.inside>=.15?"out":Math.min(phone,body)<WARN?"near":"clear"; }
}

// ---- capture the flag for one player: three captures win a round, two rounds win ----
export const ROUND=240, COUNTDOWN=5, RESPAWN=3, BASE_R=.9, TOUCH=.7;
export class Solo {
  constructor(map,on){ this.map=map; this.on=on; this.rounds=[0,0]; this.round=0; this.caps=0; this.targets=0; this.next(); }
  next(){ this.round++; this.score=0; this.phase="countdown"; this.time=COUNTDOWN; this.alive=true; this.wait=0; this.home(); }
  home(){ this.flag={at:this.map.bases[1],state:"home"}; }
  tick(dt,body){
    if(this.phase==="over") return;
    this.time=Math.max(0,this.time-dt);
    if(this.phase==="countdown"){ if(!this.time){this.phase="play";this.time=ROUND;this.on("go");} return; }
    if(this.phase==="break"){ if(!this.time) { this.next(); this.on("round"); } return; }
    const atBase=dist(body,this.map.bases[0]);
    if(!this.alive){ if(atBase<=BASE_R&&(this.wait-=dt)<=0){this.alive=true;this.on("back");} }
    else if(this.flag.state==="carried"){ this.flag.at=body;
      if(atBase<=TOUCH){ this.score++; this.caps++; this.home(); this.on("capture"); } }
    else if(dist(body,this.flag.at)<=TOUCH){ this.flag.state="carried"; this.on("taken"); }
    if(this.score>=3) this.end(0); else if(!this.time) this.end(1);
  }
  kill(){ if(this.phase!=="play"||!this.alive) return false; this.alive=false; this.wait=RESPAWN;
    if(this.flag.state==="carried") this.home(); this.on("dead"); return true; }
  end(w){ this.rounds[w]++; this.won=w===0; const over=this.rounds[w]>=2; this.phase=over?"over":"break"; this.time=6; this.on(over?"over":"end"); }
}

// Game rules, ported from the phone app so the trial plays by the same numbers. No rendering here.
export const WEAPONS = [
  {name:"SIDEARM", level:1, damage:26, mag:8, rate:5, reload:1.5, hip:1.2, aim:.3, recoil:1, auto:false, weight:.35},
  {name:"SCRAPPER", level:2, damage:15, mag:18, rate:11, reload:1.9, hip:2.6, aim:1.2, recoil:.6, auto:true, weight:.15},
  {name:"LONGSHOT", level:4, damage:90, mag:5, rate:.9, reload:2.8, hip:3.5, aim:.05, recoil:2, auto:false, weight:1},
];
// size: [width, height, depth] in metres. made: built from real surfaces or several pieces at the size asked for.
export const KINDS = [
  {name:"barrier", size:[1.567,1.112,.442], cover:true, hit:"stone"},
  {name:"powerbox", size:[.92,1.12,.432], cover:true, hit:"metal"},
  {name:"crate", size:[1.242,.465,.52], cover:true, hit:"wood"},
  {name:"barrel", size:[.563,.88,.563], hit:"metal"},
  {name:"cabinet", size:[.52,1.12,.432], cover:true, hit:"metal"},
  {name:"brickwall", made:true, sizes:[[1.6,1.15,.24],[2,1.75,.24],[2.4,2.15,.26]], cover:true, hit:"stone"},
  {name:"concretewall", made:true, sizes:[[1.5,1.1,.2],[1.8,1.8,.22],[2.2,2.2,.24]], cover:true, hit:"stone"},
  {name:"sandbags", made:true, sizes:[[1.9,.84,.5],[1.9,1.26,.5],[1.9,1.68,.55]], cover:true, hit:"sand"},
  {name:"tyres", made:true, sizes:[[1.26,.8,.64],[1.26,1.28,.64],[1.26,1.76,.64]], cover:true, hit:"soft"},
  {name:"roadblock", size:[1.54,.8,.63], cover:true, hit:"stone"},
  {name:"compressor", size:[1.68,1.18,.6], cover:true, hit:"metal"},
  {name:"car", size:[1.8,1.42,4.4], cover:true, hit:"metal"},
];
export const kind = name => KINDS.findIndex(k=>k.name===name);
const COVER = KINDS.map((k,i)=>i).filter(i=>KINDS[i].cover), CAR=kind("car"), BIGS=["brickwall","concretewall","sandbags","roadblock"].map(kind), SLIM=["cabinet","powerbox","tyres","crate"].map(kind);
const JOIN=["brickwall","concretewall","sandbags","crate","tyres","cabinet","powerbox"].map(kind);
export const TARGET = 3;
/** Cover by level. 1 hides most of a standing person, 2 all of them. Models grow evenly, so they never look stretched. */
export const NEST = .88; // stacked crates sit into each other a little, so no light shows between them
// The covered car keeps the size of a small city car, so it can fit a large living room or a yard.
const LEVELS = [{car:[.84,1]}, {barrier:[1.35,1], powerbox:[1.5,1], crate:[1,4], cabinet:[1.5,1], roadblock:[1.05,2], compressor:[1.15,1], car:[.84,1]},
  {barrier:[1.7,1], powerbox:[1.85,1], crate:[1.1,5], cabinet:[1.85,1], roadblock:[1.25,2], compressor:[1.3,1], car:[.9,1]}];
for (const k of KINDS) { if(k.made) k.size=k.sizes[0]; k.real=k.size; k.scale=1; k.stack=1; }
export let level=0;
export function coverSize(l){
  level=l;
  for (const k of KINDS) { if(k.made){ k.size=k.sizes[l]; continue; } const [s,n]=LEVELS[l][k.name]||[1,1]; k.scale=s; k.stack=n; k.size=[k.real[0]*s,k.real[1]*s*(1+(n-1)*NEST),k.real[2]*s]; }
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
export const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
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
      if(contains(map.boundary,p)&&edgeDistance(map.boundary,p)>=body-1e-6&&map.props.every(x=>propDistance(x,p)>=body)&&!(map.blocked||[]).some(f=>dist(f,p)<.2)) q.push([i+a,j+b]); } }
  return false;
}
/** The same walk test on a grid kept between tries, so hundreds of pieces can be tried in a moment. */
class Walk {
  constructor(map,S=.14,body=BODY+.03){
    this.S=S; this.body=body; const xs=map.boundary.map(p=>p[0]),zs=map.boundary.map(p=>p[1]); this.x=Math.min(...xs); this.z=Math.min(...zs); this.W=Math.ceil((Math.max(...xs)-this.x)/S)+1; this.H=Math.ceil((Math.max(...zs)-this.z)/S)+1;
    this.shut=new Uint8Array(this.W*this.H); this.seen=new Uint32Array(this.W*this.H); this.turn=0; this.q=new Int32Array(this.W*this.H);
    for(let n=0;n<this.shut.length;n++){ const p=this.at(n); if(!contains(map.boundary,p)||edgeDistance(map.boundary,p)<body-.05||map.blocked.some(f=>dist(f,p)<.22)) this.shut[n]=1; }
    [this.a,this.b]=map.bases.map(p=>this.near(p));
  }
  at(n){ return [this.x+n%this.W*this.S,this.z+Math.floor(n/this.W)*this.S]; }
  near(p){ let b=-1,d=.5; for(let n=0;n<this.shut.length;n++) if(!this.shut[n]){ const e=dist(this.at(n),p); if(e<d){d=e;b=n;} } return b; }
  /** Puts a piece down if people can still walk from start to start. */
  put(p){
    const k=KINDS[p.kind].size,r=Math.hypot(k[0],k[2])/2+this.body,{S,W,H,shut}=this,mine=[],i0=Math.max(0,Math.floor((p.at[0]-r-this.x)/S)),i1=Math.min(W-1,Math.ceil((p.at[0]+r-this.x)/S)),j0=Math.max(0,Math.floor((p.at[1]-r-this.z)/S)),j1=Math.min(H-1,Math.ceil((p.at[1]+r-this.z)/S));
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){ const n=j*W+i; if(!shut[n]&&propDistance(p,this.at(n))<this.body){ shut[n]=2; mine.push(n); } }
    if(this.open()){ p.cells=mine; return true; } for(const n of mine) shut[n]=0; return false;
  }
  lift(p){ for(const n of p.cells) this.shut[n]=0; }
  open(){
    const {shut,seen,q,W,H,a,b}=this; if(a<0||b<0||shut[a]||shut[b]) return false; const t=++this.turn; let h=0,e=0; q[e++]=a; seen[a]=t;
    while(h<e){ const n=q[h++]; if(n===b) return true; const x=n%W; for(const m of [x?n-1:-1,x<W-1?n+1:-1,n-W,n+W<W*H?n+W:-1]) if(m>=0&&!shut[m]&&seen[m]!==t){ seen[m]=t; q[e++]=m; } }
    return false;
  }
}
/** Small rooms can come out without cover, so try a few layouts. Returns {map} or {problem}; the player's own base is index 0. */
/** How many pieces a floor takes without feeling packed: about one for every 4 square metres. */
export const MOST=16,autoCount=A=>Math.min(14,Math.max(2,Math.round(A/4)));
/** count: pieces in all, barrels included. Left out, it follows the size of the floor. */
export function generate(boundary,targets=3,rnd=Math.random,{covers=true,level=0,bases,clear=[],blocked=[],count=0}={}){
  const A=area(boundary),total=Math.min(MOST,count||autoCount(A)),barrels=Math.min(targets,covers?Math.floor(total/(total<4?2:3)):A<9?1:A<20?2:3),wanted=covers?total-barrels:0;
  coverSize(level);
  let r,best;
  for(let i=0;i<60;i++){
    if(i===40&&level>1) coverSize(level=1); // no room for the largest
    // Tight rooms: cover first and pieces closer together; a walkable path is still guaranteed.
    r=layout(boundary,barrels,rnd,i<6?WALK:i<14?.65:.3,i%2===1,covers,bases,clear,blocked,wanted,!count);
    if(r.problem) return r;
    const cover=r.map.props.some(p=>KINDS[p.kind].cover),target=!barrels||r.map.props.some(p=>p.kind===TARGET);
    r.level=level; r.total=r.map.props.length; r.wanted=wanted+barrels;
    // Of the first good layouts, the one nearest to the number asked for wins; a car is worth having.
    const n=(cover||!covers)&&target?1+r.map.props.reduce((a,p)=>a+(p.kind===CAR?count?1.5:4:1),0):covers?cover*.5:target*.5;
    if(!best||n>best.n){ best=r; r.n=n; }
    if(best.n>=1&&(!covers||i>=(count&&best.total<total?24:5))) break;
  }
  if(best.level!==level) coverSize(best.level);
  return best;
}
function layout(boundary,targets,rnd,space,coverFirst,covers,bases,clear,blocked,wanted,auto){
  if(boundary.length<3||selfCrossing(boundary)) return {problem:"shape"};
  const A=area(boundary),step=Math.max(.2,Math.sqrt(A/900)),pts=[];
  const xs=boundary.map(p=>p[0]),zs=boundary.map(p=>p[1]);
  for(let x=Math.min(...xs);x<=Math.max(...xs);x+=step)for(let z=Math.min(...zs);z<=Math.max(...zs);z+=step){const p=[x,z];if(contains(boundary,p)&&edgeDistance(boundary,p)>=EDGE-1e-6&&!blocked.some(f=>dist(f,p)<.3))pts.push(p);}
  let best=0,a,b; for(let i=0;i<pts.length;i++)for(let j=i+1;j<pts.length;j++){const d=dist(pts[i],pts[j]);if(d>best){best=d;a=pts[i];b=pts[j];}}
  if(best<MIN_BASES) return {problem:"small",longest:best};
  if(rnd()<.5)[a,b]=[b,a];
  if(bases)[a,b]=bases;
  const map={boundary,bases:[a,b],props:[],blocked}; if(!reachable(map,step)) return {problem:"split"};
  const any=n=>Math.floor(rnd()*n),pick=()=>pts[any(pts.length)],mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],across=Math.atan2(b[0]-a[0],b[1]-a[1]);
  const walk=new Walk(map); if(!walk.open()) return {problem:"split"};
  const add=(p,joint)=>{ if(!fits(boundary,p)||blocked.some(f=>propDistance(p,f)<.15)||[...map.bases,...clear].some(h=>propDistance(p,h)<BASE_CLEAR)||map.props.some(o=>o===joint?gap(p,o)<0:gap(p,o)<space)) return false;
    if(!walk.put(p)) return false; map.props.push(p); return true; };
  const addTargets=n=>{for(let t=0,k=0;t<150&&k<n;t++)if(add({kind:TARGET,at:pick(),yaw:rnd()*6.28}))k++;};
  const turn=()=>any(2)*Math.PI/2+(rnd()-.5)*.35;
  // Most pieces follow the room's own walls, which leaves more usable floor than standing askew.
  let side=0,long=0; boundary.forEach((p,i)=>{const q=boundary[(i+1)%boundary.length],l=dist(p,q); if(l>long){long=l;side=Math.atan2(q[0]-p[0],q[1]-p[1]);}});
  const face=()=>(any(4)?side:across)+turn();
  /** Sets a piece against the end of another, in line or square to it: corners and longer walls. */
  const join=()=>{ const o=map.props[any(map.props.length)]; if(!o||!KINDS[o.kind].cover||o.kind===CAR) return; const p={kind:JOIN[any(JOIN.length)],yaw:o.yaw+(any(3)?Math.PI/2:0)},a=KINDS[o.kind].size,b=KINDS[p.kind].size,e=any(2)?1:-1,f=any(2)?1:-1,ux=[Math.cos(o.yaw),-Math.sin(o.yaw)],uz=[Math.sin(o.yaw),Math.cos(o.yaw)],square=p.yaw!==o.yaw,g=.02,x=square?e*(a[0]/2+g+b[2]/2):e*(a[0]/2+g+b[0]/2),z=square?f*(b[0]/2-a[2]/2):0;
    p.at=[o.at[0]+ux[0]*x+uz[0]*z,o.at[1]+ux[1]*x+uz[1]*z]; if(!many(p)) add(p,o); };
  const covered=()=>map.props.filter(p=>p.kind!==TARGET).length;
  const many=p=>map.props.filter(q=>q.kind===p.kind).length>=Math.max(2,wanted/4);
  if(!coverFirst) addTargets(Math.min(1,targets));
  if(covers){
    // A car first, while there is still room for one; then walls and heavy pieces, then slim ones in the gaps.
    if(A>=(auto?20:13)&&wanted>2) for(let t=0;t<400;t++){ const e=any(boundary.length),p=boundary[e],q=boundary[(e+1)%boundary.length]; // parked along one of the sides
      if(add({kind:CAR,at:pick(),yaw:Math.atan2(q[0]-p[0],q[1]-p[1])+(rnd()-.5)*.2})){ if(auto) wanted-=2; break; } } // it fills the floor of three
    const before=map.props.length,first=any(4),set=[BIGS,SLIM];
    for(const list of set) for(let k=0;k<4&&map.props.length===before;k++) add({kind:list[(first+k)%4],at:mid,yaw:across});
    for(let t=0;t<260&&covered()<wanted;t++){ const list=t<110?BIGS:COVER,p={kind:list[any(list.length)],at:pick(),yaw:face()};
      if(p.kind===CAR||many(p)) continue;
      if(add(p)&&covered()<wanted&&!add({...p,at:[2*mid[0]-p.at[0],2*mid[1]-p.at[1]],yaw:p.yaw+Math.PI})&&bases===undefined&&t<60) walk.lift(map.props.pop()); }
    // Slim pieces fill what is left; gaps stay wide enough to walk through.
    const wide=space; if(!auto) space=Math.min(space,.5); for(let t=0;t<500&&covered()<wanted;t++){ const p={kind:t%3?SLIM[any(4)]:COVER[any(COVER.length)],at:pick(),yaw:face()}; if(t%4===1) join(); else if(p.kind!==CAR&&!many(p)) add(p); } space=wide;
  }
  addTargets(coverFirst?targets:targets-Math.min(1,targets));
  if(covers&&!map.props.some(p=>KINDS[p.kind].cover)) for(let t=0;t<150;t++) if(add({kind:SLIM[t%4],at:pick(),yaw:across+(any(2)?Math.PI/2:0)})) break;
  for(const p of map.props) delete p.cells;
  return {map};
}

// ---- walking into a barrier: warn close by, eliminate when the body is inside ----
export const WARN=.45;
export class BarrierRule {
  constructor(){ this.inside=0; }
  /** "clear" | "near" | "out" */
  tick(phone,body,dt){ this.inside=body<=0?this.inside+dt:0; return this.inside>=.15?"out":Math.min(phone,body)<WARN?"near":"clear"; }
}

export const BASE_R=.9, TOUCH=.7;
/** Up to n free places on the floor, as far as possible from each other and from the given ones. */
export function spread(map,n,from=[],room=.45,rnd=Math.random){
  const pts=[],xs=map.boundary.map(p=>p[0]),zs=map.boundary.map(p=>p[1]);
  for(let x=Math.min(...xs);x<=Math.max(...xs);x+=.2)for(let z=Math.min(...zs);z<=Math.max(...zs);z+=.2){const p=[x,z]; if(free(map,p,room)) pts.push(p);}
  const out=[]; if(!pts.length) return out;
  while(out.length<n){ const all=[...from,...out]; if(!all.length){ out.push(pts[Math.floor(rnd()*pts.length)]); continue; }
    let best=-1,at; for(const p of pts){ const d=Math.min(...all.map(q=>dist(p,q))); if(d>best){best=d;at=p;} } if(best<.5) break; out.push(at); }
  return out;
}
export const free=(map,p,room=.35)=>contains(map.boundary,p)&&edgeDistance(map.boundary,p)>=Math.min(room,.3)&&map.props.every(x=>propDistance(x,p)>=room)&&!(map.blocked||[]).some(f=>dist(f,p)<.3);
/** Nothing solid between two points [x,y,z]. */
export function clearView(map,a,b){ const d=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],l=Math.hypot(...d)||1,u=d.map(v=>v/l); return !map.props.some(p=>KINDS[p.kind].cover&&rayProp(p,a,u)<l); }
/** The same floor seen by another phone: turned by a and moved by x, z. */
export const SAME={a:0,x:0,z:0};
export const turnBy=(a,v)=>{const c=Math.cos(a),s=Math.sin(a);return [v[0]*c+v[1]*s,-v[0]*s+v[1]*c]};
export const into=(t,p)=>{const q=turnBy(t.a,p);return [q[0]+t.x,q[1]+t.z]};
export const back=(t,p)=>turnBy(-t.a,[p[0]-t.x,p[1]-t.z]);
/** Turn and shift that carries points a1,a2 onto b1,b2. off: how far the two lengths disagree. */
export function match2(a1,a2,b1,b2){
  const ang=(p,q)=>Math.atan2(q[0]-p[0],q[1]-p[1]),a=ang(b1,b2)-ang(a1,a2),am=[(a1[0]+a2[0])/2,(a1[1]+a2[1])/2],bm=[(b1[0]+b2[0])/2,(b1[1]+b2[1])/2],q=turnBy(a,am);
  return {a,x:bm[0]-q[0],z:bm[1]-q[1],ratio:dist(b1,b2)/Math.max(.01,dist(a1,a2))};
}
export const moveMap=(t,m)=>({...m,boundary:m.boundary.map(p=>into(t,p)),bases:m.bases.map(p=>into(t,p)),blocked:(m.blocked||[]).map(p=>into(t,p)),props:m.props.map(p=>({...p,at:into(t,p.at),yaw:p.yaw+t.a}))});

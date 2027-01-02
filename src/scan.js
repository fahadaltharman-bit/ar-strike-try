// Learns the open floor while the camera films the room, so nobody has to mark corners. All input is in tracker units; results are in metres.
import {area, selfCrossing, contains} from "./core.js";
// DENSE: floor counts only where several points agree; a few stray ones turn up even behind walls.
const DENSE=5, C=.2, REACH=6, N=Math.ceil(REACH*2/C), SEE=4.5;
const disc=r=>{const o=[],n=Math.ceil(r/C);for(let i=-n;i<=n;i++)for(let j=-n;j<=n;j++)if(Math.hypot(i,j)*C<=r+1e-6)o.push([i,j]);return o};
const grow=(g,o)=>{const r=new Uint8Array(N*N);for(let n=0;n<g.length;n++)if(g[n]){const x=n%N,y=(n/N)|0;for(const[i,j]of o){const a=x+i,b=y+j;if(a>=0&&b>=0&&a<N&&b<N)r[b*N+a]=1}}return r};
/** outside: whether the space beyond the grid counts as empty. */
const shrink=(g,o)=>{const r=new Uint8Array(N*N);for(let n=0;n<g.length;n++)if(g[n]){const x=n%N,y=(n/N)|0;r[n]=o.every(([i,j])=>{const a=x+i,b=y+j;return a>=0&&b>=0&&a<N&&b<N&&g[b*N+a]})?1:0}return r};
const CLOSE=disc(.6),OPEN=disc(.4),FEET=disc(.45),WIDE=disc(1),SOLID=disc(.2);
export class Scan{
  constructor(){ this.pts=new Map(); this.views=[]; this.home=null; }
  /** points: [x,y,z,confidence,id]; cam and dir: where the phone is and looks. */
  add(points,cam,dir){
    this.home||=[cam[0],cam[2]];
    for(const p of points){ if(p[3]<.25) continue; const o=this.pts.get(p[4]); this.pts.set(p[4],[p[0],p[1],p[2],p[3],o?o[4]+1:1]); }
    if(this.pts.size>14000){ let n=this.pts.size-12000; for(const k of this.pts.keys()){ if(n--<=0) break; this.pts.delete(k); } }
    const l=this.views.at(-1); if(!l||Math.hypot(cam[0]-l.c[0],cam[2]-l.c[2])>.12||dir[0]*l.d[0]+dir[1]*l.d[1]+dir[2]*l.d[2]<.985){ this.views.push({c:cam,d:dir}); if(this.views.length>500) this.views.splice(0,100); }
  }
  /** floor: its height, k: tracker units per metre. Returns {cells, poly, area}; poly is null until there is a usable floor. */
  read(floor,k){
    const [hx,hz]=this.home||[0,0],at=(x,z)=>{const i=Math.floor((x-hx)/k/C+N/2),j=Math.floor((z-hz)/k/C+N/2);return i>=0&&j>=0&&i<N&&j<N?j*N+i:-1},pos=n=>[hx/k+(n%N+.5-N/2)*C,hz/k+(((n/N)|0)+.5-N/2)*C];
    const low=new Uint8Array(N*N),high=new Uint8Array(N*N),seen=new Uint8Array(N*N),feet=new Uint8Array(N*N);
    for(const [x,y,z,c] of this.pts.values()){ const up=(y-floor)/k,n=at(x,z); if(n<0) continue; if(Math.abs(up)<.1) low[n]=Math.min(9,low[n]+1); else if(up>.22&&up<1.9&&c>.35) high[n]=Math.min(9,high[n]+1); }
    for(const {c,d} of this.views){
      const f=at(c[0],c[2]); if(f>=0) feet[f]=1; const flat=Math.hypot(d[0],d[2]); if(flat<.15) continue;
      const h=(c[1]-floor)/k,pitch=Math.atan2(-d[1],flat),ux=d[0]/flat,uz=d[2]/flat,fx=(c[0]-hx)/k/C+N/2,fz=(c[2]-hz)/k/C+N/2,R=SEE/C;
      for(let j=Math.max(0,Math.floor(fz-R));j<Math.min(N,fz+R);j++)for(let i=Math.max(0,Math.floor(fx-R));i<Math.min(N,fx+R);i++){ const n=j*N+i; if(seen[n]) continue; const x=(i+.5-fx)*C,z=(j+.5-fz)*C,l=Math.hypot(x,z); if(l>SEE||x*ux+z*uz<l*.92) continue; if(Math.abs(Math.atan2(h,l)-pitch)<.42) seen[n]=1; }
    }
    // A solid thing shows several points close together; a single one is usually a mistake.
    const sum=(n,high)=>{let s=0;const x=n%N;for(let b=-1;b<2;b++)for(let a=-1;a<2;a++){const m=n+b*N+a;if(x+a>=0&&x+a<N&&m>=0&&m<N*N)s+=high[m]}return s};
    const solid=new Uint8Array(N*N); for(let n=0;n<N*N;n++) if(high[n]&&sum(n,high)>=4&&high[n]*2>=low[n]) solid[n]=1;
    // Floor seen here and there joins up across small gaps; plain floor without any texture counts when filmed and close to known floor.
    const sure=low.map((v,n)=>v&&sum(n,low)>=DENSE?1:0),walked=grow(feet,FEET),near=shrink(grow(sure,WIDE),WIDE); let g=shrink(grow(sure,CLOSE),CLOSE);
    const wall=grow(solid,SOLID); for(let n=0;n<N*N;n++) g[n]=((g[n]||near[n]&&seen[n])&&!wall[n]||walked[n]&&!solid[n])?1:0;
    g=grow(shrink(g,OPEN),OPEN); if(g.reduce((a,b)=>a+b,0)*C*C>12) g=shrink(g,SOLID); // a hand's width off the walls, where there is room for it
    // Only the part people can walk to from here.
    const comp=new Int32Array(N*N); let best=0,size=0,id=0; const score=[0];
    for(let s=0;s<N*N;s++) if(g[s]&&!comp[s]){ id++; let n=0,w=0; const q=[s]; comp[s]=id; while(q.length){ const c=q.pop(),x=c%N; n++; if(walked[c]) w++; for(const m of [x?c-1:-1,x<N-1?c+1:-1,c-N,c+N]) if(m>=0&&m<N*N&&g[m]&&!comp[m]){ comp[m]=id; q.push(m); } } score.push(n); if(w*1000+n>size){ size=w*1000+n; best=id; } }
    if(!best) return {cells:[],poly:null,area:0};
    const inside=(i,j)=>i>=0&&j>=0&&i<N&&j<N&&comp[j*N+i]===best,cells=[]; for(let n=0;n<N*N;n++) if(comp[n]===best) cells.push(pos(n));
    const poly=outline(inside,score[best]); return {cells,poly:poly&&poly.map(([i,j])=>[hx/k+(i-N/2)*C,hz/k+(j-N/2)*C]),area:score[best]*C*C};
  }
}
/** The outer edge as a simple shape with few corners. */
function outline(inside,size){
  let s=null; for(let j=0;j<N&&!s;j++)for(let i=0;i<N;i++) if(inside(i,j)){ s=[i,j]; break; } if(!s||size<20) return null;
  // Walk along the edge keeping the floor on the right.
  const D=[[1,0],[0,1],[-1,0],[0,-1]],right=(x,y,d)=>d===0?inside(x,y):d===1?inside(x-1,y):d===2?inside(x-1,y-1):inside(x,y-1),left=(x,y,d)=>d===0?inside(x,y-1):d===1?inside(x,y):d===2?inside(x-1,y):inside(x-1,y-1);
  let [x,y]=s,d=0; const p=[]; for(let t=0;t<N*N*4;t++){ p.push([x,y]); x+=D[d][0]; y+=D[d][1]; if(x===s[0]&&y===s[1]) break; for(const e of [1,0,3,2]){ const f=(d+e)%4; if(right(x,y,f)&&!left(x,y,f)){ d=f; break; } } }
  for(const tol of [2,1.4,.9,.5]){ const q=slim(p,tol).filter((a,i,l)=>{const b=l[(i+1)%l.length];return Math.hypot(a[0]-b[0],a[1]-b[1])>.5}); if(q.length>=3&&!selfCrossing(q)&&Math.abs(area(q)-area(p))<area(p)*.2) return q; }
  return null;
}
function slim(p,tol){
  let b=0,m=0; p.forEach((q,i)=>{const d=Math.hypot(q[0]-p[0][0],q[1]-p[0][1]);if(d>m){m=d;b=i}});
  const cut=l=>{ if(l.length<3) return l; const a=l[0],z=l.at(-1),n=Math.hypot(z[0]-a[0],z[1]-a[1])||1; let w=0,d=0; for(let i=1;i<l.length-1;i++){const e=Math.abs((z[0]-a[0])*(l[i][1]-a[1])-(z[1]-a[1])*(l[i][0]-a[0]))/n;if(e>d){d=e;w=i}} return d<=tol?[a,z]:[...cut(l.slice(0,w+1)).slice(0,-1),...cut(l.slice(w))]; };
  return [...cut(p.slice(0,b+1)).slice(0,-1),...cut([...p.slice(b),p[0]]).slice(0,-1)];
}
/** Width and length of the smallest box around a floor, longest first. */
export function extent(poly){ let best=null; poly.forEach((a,i)=>{ const b=poly[(i+1)%poly.length],l=Math.hypot(b[0]-a[0],b[1]-a[1])||1,u=[(b[0]-a[0])/l,(b[1]-a[1])/l],s=poly.map(p=>p[0]*u[0]+p[1]*u[1]),t=poly.map(p=>p[1]*u[0]-p[0]*u[1]),w=Math.max(...s)-Math.min(...s),h=Math.max(...t)-Math.min(...t); if(!best||w*h<best[0]*best[1]) best=[Math.max(w,h),Math.min(w,h)]; }); return best; }

import test from "node:test";import assert from "node:assert";import * as c from "./core.js";
const seeded=s=>()=>{s=(s*16807)%2147483647;return s/2147483647};
test("xp levels",()=>{assert.deepEqual([2,3,4,5].map(c.xpFor),[200,500,900,1400]);assert.equal(c.levelFor(899),3);assert.equal(c.levelFor(900),4)});
test("held fire repeats at each gun's pace, empty reloads",()=>{
 let g=new c.Gun(c.WEAPONS[0]),n=0;for(let i=0;i<100;i++)n+=g.tick(true,.016);assert(n>=6&&n<=8,"pace "+n);
 g=new c.Gun(c.WEAPONS[1]);n=0;for(let i=0;i<300;i++)n+=g.tick(true,.016);assert(n>18,"reloaded and kept firing");
 g=new c.Gun(c.WEAPONS[0]);for(let i=0;i<200&&!g.reloading;i++)g.tick(i%2==0,.11);assert(g.reloading);for(let i=0;i<20;i++)g.tick(false,.1);assert.equal(g.ammo,8)});
test("ray and distance agree with yaw",()=>{const p={kind:0,at:[0,-2],yaw:Math.PI/2};
 assert(Math.abs(c.rayProp(p,[0,.5,0],[0,0,-1])-(2-1.567/2))<1e-6);assert.equal(c.rayProp(p,[0,.5,0],[0,0,1]),Infinity);assert.equal(c.rayProp(p,[0,1.4,0],[0,0,-1]),Infinity);
 assert(Math.abs(c.propDistance(p,[0,0])-(2-1.567/2))<1e-6)});
test("maps: many rooms, always playable",()=>{
 const rooms=[[[0,0],[2.5,0],[2.5,2.5],[0,2.5]],[[0,0],[4,0],[4,3],[0,3]],[[0,0],[6,0],[6,2],[3,2],[3,5],[0,5]],[[0,0],[8,1],[7,7],[1,6]]];
 for(const r of rooms)for(let s=1;s<=25;s++){const {map,problem}=c.generate(r,3,seeded(s*77));assert(map,problem);
  assert(c.reachable(map,.08,.22));assert(map.props.some(p=>p.kind===c.TARGET),"target");assert(map.props.some(p=>c.KINDS[p.kind].cover),"cover");
  for(const p of map.props){assert(c.corners(p).every(q=>c.contains(r,q)));for(const b of map.bases)assert(c.propDistance(p,b)>=.75)}}});
test("big cover: still playable, and really covers",()=>{c.coverSize(1);
 for(const k of c.KINDS)if(k.cover&&!/car|sand|tyres/.test(k.name))assert(k.size[1]>=1.3,k.name+k.size[1]);
 for(const r of [[[0,0],[2.5,0],[2.5,2.5],[0,2.5]],[[0,0],[4,0],[4,3],[0,3]],[[0,0],[8,1],[7,7],[1,6]]])for(let s=1;s<=20;s++){const {map}=c.generate(r,3,seeded(s*91),{level:1+s%2});assert(c.reachable(map,.08,.22));assert(map.props.some(p=>c.KINDS[p.kind].cover),"cover in "+r[2]);}
 c.coverSize(0)});
test("no barriers, kept bases and a clear spot",()=>{const r=[[0,0],[4,0],[4,3],[0,3]],a=c.generate(r,3,seeded(5)).map,o=c.generate(r,3,seeded(9),{covers:false,bases:a.bases}).map;
 assert(o.props.length&&o.props.every(p=>p.kind===c.TARGET));assert.deepEqual(o.bases,a.bases);
 for(let s=1;s<20;s++)for(const p of c.generate(r,3,seeded(s*3),{bases:a.bases,clear:[[2,1.5]]}).map.props)assert(c.propDistance(p,[2,1.5])>=.75)});
test("stays off real furniture",()=>{const r=[[0,0],[5,0],[5,4],[0,4]],f=[[2.4,1.9],[2.6,1.9],[2.4,2.1],[2.6,2.1]];for(let s=1;s<20;s++){const {map}=c.generate(r,3,seeded(s*13),{level:1,blocked:f});for(const q of f){for(const p of map.props)assert(c.propDistance(p,q)>=.15);for(const b of map.bases)assert(Math.hypot(b[0]-q[0],b[1]-q[1])>=.3)}}c.coverSize(0)});
test("bad rooms are refused",()=>{assert.equal(c.generate([[0,0],[1,0],[1,1],[0,1]]).problem,"small");assert.equal(c.generate([[0,0],[3,3],[3,0],[0,3]]).problem,"shape")});
test("barrier rule",()=>{const b=new c.BarrierRule();assert.equal(b.tick(1,1,.1),"clear");assert.equal(b.tick(.3,.6,.1),"near");assert.equal(b.tick(-.1,.2,.1),"near");assert.equal(b.tick(-.1,-.1,.1),"near");assert.equal(b.tick(-.1,-.1,.1),"out")});
test("a car fits a large room, more cover in bigger rooms",()=>{const r=[[0,0],[6,0],[6,5],[0,5]];let cars=0,n=0;for(let s=1;s<=12;s++){const {map}=c.generate(r,3,seeded(s*77),{level:2});cars+=map.props.some(p=>c.KINDS[p.kind].name==="car");n+=map.props.filter(p=>c.KINDS[p.kind].cover).length;assert(c.reachable(map,.08,.22))}assert(cars>=6,"cars "+cars);assert(n/12>=2,"cover "+n/12);c.coverSize(0)});
test("pieces spread out instead of crowding",()=>{const near=(a,b)=>Math.min(...c.corners(a).map(q=>c.propDistance(b,q)),...c.corners(b).map(q=>c.propDistance(a,q)));for(const [w,h,min] of [[4,3,.65],[5,4,.9],[6,5,.9],[8,7,.9]])for(let s=1;s<=12;s++){const {map}=c.generate([[0,0],[w,0],[w,h],[0,h]],3,seeded(s*53),{level:2});map.props.forEach((a,i)=>map.props.slice(i+1).forEach(b=>assert(near(a,b)>=min,w+"x"+h+" "+near(a,b))));if(w>=5)for(const b of map.bases)assert(c.edgeDistance(map.boundary,b)>=.6)}c.coverSize(0)});
test("another phone's floor lines up",()=>{const T={a:1.1,x:2,z:-.7},p=[.3,1.9],q=c.into(T,p);assert(c.dist(c.back(T,q),p)<1e-9);const g=c.match2([0,0],[3,1],c.into(T,[0,0]),c.into(T,[3,1]));assert(c.dist(c.into(g,p),q)<1e-6&&Math.abs(g.ratio-1)<1e-6);
 const {map}=c.generate([[0,0],[4,0],[4,3],[0,3]],3,seeded(3),{level:1}),m=c.moveMap(T,map);for(let i=0;i<40;i++){const at=[i*.1,i*.07];map.props.forEach((x,k)=>assert(Math.abs(c.propDistance(x,at)-c.propDistance(m.props[k],c.into(T,at)))<1e-6))}c.coverSize(0)});
test("number of pieces follows the floor, or the number asked for",()=>{const sq=(w,h)=>[[0,0],[w,0],[w,h],[0,h]];
 for(let s=1;s<=15;s++){for(const [w,h,most] of [[2.5,2.5,2],[3,3,2],[4,3,3],[4,4,4],[5,4,5],[6,5,8]]){const {map}=c.generate(sq(w,h),3,seeded(s*71),{level:2});assert(map.props.length>=1&&map.props.length<=most,w+"x"+h+" "+map.props.length);assert(c.reachable(map,.08,.22))}
 for(const count of [1,2,4,6]){const r=c.generate(sq(6,5),3,seeded(s*37),{level:2,count});assert.equal(r.map.props.length,count)}const r=c.generate(sq(3,3),3,seeded(s*37),{level:2,count:12});assert(r.total<r.wanted&&c.reachable(r.map,.08,.22))}c.coverSize(0)});

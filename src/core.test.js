import test from "node:test";import assert from "node:assert";import * as c from "./core.js";
const seeded=s=>()=>{s=(s*16807)%2147483647;return s/2147483647};
test("xp levels",()=>{assert.deepEqual([2,3,4,5].map(c.xpFor),[200,500,900,1400]);assert.equal(c.levelFor(899),3);assert.equal(c.levelFor(900),4)});
test("semi-auto fires once per press, auto repeats, empty reloads",()=>{
 let g=new c.Gun(c.WEAPONS[0]),n=0;for(let i=0;i<100;i++)n+=g.tick(true,.016);assert.equal(n,1);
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
test("big cover: still playable, and really covers",()=>{c.coverSize(true);
 for(const k of c.KINDS)if(k.cover)assert(k.size[1]>=1.45,k.name);
 for(const r of [[[0,0],[2.5,0],[2.5,2.5],[0,2.5]],[[0,0],[4,0],[4,3],[0,3]],[[0,0],[8,1],[7,7],[1,6]]])for(let s=1;s<=20;s++){const {map}=c.generate(r,3,seeded(s*91),{big:true});if(r[2][0]>3)for(const k of c.KINDS)assert(!k.cover||k.size[1]>=1.45);assert(c.reachable(map,.08,.22));assert(map.props.some(p=>c.KINDS[p.kind].cover),"cover in "+r[2]);}
 c.coverSize(false)});
test("no barriers, kept bases and a clear spot",()=>{const r=[[0,0],[4,0],[4,3],[0,3]],a=c.generate(r,3,seeded(5)).map,o=c.generate(r,3,seeded(9),{covers:false,bases:a.bases}).map;
 assert(o.props.length&&o.props.every(p=>p.kind===c.TARGET));assert.deepEqual(o.bases,a.bases);
 for(let s=1;s<20;s++)for(const p of c.generate(r,3,seeded(s*3),{bases:a.bases,clear:[2,1.5]}).map.props)assert(c.propDistance(p,[2,1.5])>=.75)});
test("floor height from two looks",()=>{const P=[.3,-.5,-1],ray=o=>{const d=P.map((v,i)=>v-o[i]),l=Math.hypot(...d);return{o,d:d.map(v=>v/l)}};
 assert(Math.abs(c.triangulate(ray([0,1.35,0]),ray([.9,1.3,0])).height+.5)<1e-9);assert.equal(c.triangulate(ray([0,1.35,0]),ray([.05,1.35,0])).problem,"close");
 const b=ray([.9,1.3,0]);b.d=[0,-.6,.8];assert.equal(c.triangulate(ray([0,1.35,0]),b).problem,"missed")});
test("bad rooms are refused",()=>{assert.equal(c.generate([[0,0],[1,0],[1,1],[0,1]]).problem,"small");assert.equal(c.generate([[0,0],[3,3],[3,0],[0,3]]).problem,"shape")});
test("barrier rule",()=>{const b=new c.BarrierRule();assert.equal(b.tick(1,1,.1),"clear");assert.equal(b.tick(.3,.6,.1),"near");assert.equal(b.tick(-.1,.2,.1),"near");assert.equal(b.tick(-.1,-.1,.1),"near");assert.equal(b.tick(-.1,-.1,.1),"out")});
test("whole match",()=>{const ev=[],m={bases:[[0,0],[4,0]]},g=new c.Solo(m,e=>ev.push(e));
 const go=(s,p)=>{for(let i=0;i<s*20;i++)g.tick(.05,p)};go(5.2,[0,0]);assert.equal(g.phase,"play");
 go(.2,[4,0]);assert.equal(g.flag.state,"carried");assert(g.kill());assert.equal(g.flag.state,"home");go(5,[2,0]);assert(!g.alive);go(3.2,[0,0]);assert(g.alive);
 for(let r=0;r<2;r++){for(let i=0;i<3;i++){go(.1,[4,0]);go(.1,[0,0])}if(!r){assert.equal(g.phase,"break");go(12,[0,0])}}
 assert.equal(g.phase,"over");assert(g.won);assert.equal(g.caps,6)});
test("running out of time loses the round",()=>{const g=new c.Solo({bases:[[0,0],[4,0]]},()=>{});for(let i=0;i<250;i++)g.tick(1,[2,0]);assert.equal(g.rounds[1],1)});

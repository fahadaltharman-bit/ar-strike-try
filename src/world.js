// Everything drawn on top of the camera picture: props, flags, weapons, effects, light and shadows.
import * as THREE from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {MeshoptDecoder} from "three/addons/libs/meshopt_decoder.module.js";
import {RoomEnvironment} from "three/addons/environments/RoomEnvironment.js";
import {KINDS, BASE_R, NEST, level} from "./core.js";
import {ZONE_R} from "./match.js";
import {loadSurfaces, SURFACES, make as piece, drone} from "./pieces.js";

export const TEAM = [0x0a2bad, 0xb81208], EACH = [0x0a2bad, 0xb81208, 0x16803a, 0xc78a10, 0x6d28a8, 0x0d8591, 0xb3407c, 0x6a6f74];
export const colorOf = (t, teams) => (teams ? TEAM : EACH)[t % (teams ? 2 : 8)];
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const models = {};
let cloth;

export async function loadAssets(progress) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const names = [...KINDS.filter(k => !k.made).map(k => k.name), "pistols", "rifle", "bag", "tyre", "supply"], total = names.length + 1 + SURFACES.length;
  let n = 0;
  await Promise.all([
    loadSurfaces(() => progress(++n / total)),
    ...names.map(async name => { models[name] = (await loader.loadAsync(`models/${name}.glb`)).scene; progress(++n / total); }),
    new THREE.TextureLoader().loadAsync("models/cloth.webp").then(t => {
      cloth = t; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); progress(++n / total);
    }),
  ]);
}

/** Drawn once into a small canvas: a soft glow with a few spikes. */
function glowTexture(spikes) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d"), img = g.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const u = x / 64 - 1, v = y / 64 - 1, r = Math.hypot(u, v), a = Math.atan2(v, u);
    const reach = spikes ? .35 + .45 * Math.abs(Math.cos(a * 2.5)) ** 6 + .12 * Math.sin(a * 7 + 1) : .9;
    const glow = Math.max(0, 1 - r / reach), core = Math.max(0, 1 - r * 4), k = (y * 128 + x) * 4;
    const e = glow * glow * 1.6 + core * 2;
    img.data[k] = Math.min(255, 255 * e); img.data[k + 1] = Math.min(255, 165 * e + 90 * core); img.data[k + 2] = Math.min(255, 60 * e + 120 * core); img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const painted = (n, f) => { const c = document.createElement("canvas"); c.width = c.height = n; f(c.getContext("2d"), n); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
const radial = (g, n, stops) => { const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2); for (const [a, c] of stops) r.addColorStop(a, c); g.fillStyle = r; g.fillRect(0, 0, n, n); };
/** The dark line where a heavy thing meets the floor. */
const contactTexture = () => painted(128, (g, n) => { g.filter = "none"; const d = g.createImageData(n, n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = Math.abs(x / n * 2 - 1), v = Math.abs(y / n * 2 - 1), e = Math.hypot(Math.max(0, u - .62), Math.max(0, v - .62)) / .38, a = Math.max(0, 1 - e); d.data[(y * n + x) * 4 + 3] = 205 * a * a; } g.putImageData(d, 0, 0); });
const holeTexture = () => painted(64, (g, n) => { radial(g, n, [[0, "#000"], [.28, "#0a0908"], [.36, "#8d8981"], [.48, "rgba(60,56,50,.7)"], [1, "rgba(40,36,32,0)"]]); });
/** Two crossed strips one metre long. */
const tracerGeometry = () => { const g = new THREE.BufferGeometry(), w = .011, p = [], u = [], x = []; for (const [a, b] of [[w, 0], [0, w]]) { const n = p.length / 3; p.push(-a, -b, 0, a, b, 0, -a, -b, 1, a, b, 1); u.push(0, 0, 1, 0, 0, 1, 1, 1); x.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); } g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(u, 2)); g.setIndex(x); return g; };
const smokeTexture = () => painted(128, (g, n) => { for (let i = 0; i < 22; i++) { const a = i * 2.4, r = n * .22 * Math.sqrt(i / 22), x = n / 2 + Math.cos(a) * r, y = n / 2 + Math.sin(a) * r, q = g.createRadialGradient(x, y, 0, x, y, n * .24); q.addColorStop(0, "rgba(255,255,255,.2)"); q.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = q; g.fillRect(0, 0, n, n); } });
/** Half-metre squares that fade out around the player's aim; shows at a glance whether the floor is right. */
const gridMaterial = () => new THREE.ShaderMaterial({transparent: true, depthWrite: false, uniforms: {c: {value: new THREE.Vector2()}},
  vertexShader: "varying vec2 p;void main(){p=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader: "varying vec2 p;uniform vec2 c;void main(){vec2 g=abs(fract(p*2.-.5)-.5)/fwidth(p*2.);float l=1.-min(min(g.x,g.y),1.);gl_FragColor=vec4(1.,.8,.35,l*.75*smoothstep(1.8,.2,distance(p,c)));}"});

const signTexture = n => { const t = painted(128, (g, s) => { g.fillStyle = "#e0a526"; g.beginPath(); g.arc(s / 2, s / 2, s * .46, 0, 7); g.fill(); g.fillStyle = "#1b1503"; g.font = "800 84px Arial"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(n, s / 2, s / 2 + 6); }); t.colorSpace = THREE.SRGBColorSpace; return t; };
const ringMaterial = color => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, uniforms: {c: {value: new THREE.Color(color)}, by: {value: new THREE.Color(color)}, h: {value: 0}},
  vertexShader: "varying vec2 p;void main(){p=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader: `varying vec2 p;uniform vec3 c,by;uniform float h;void main(){float r=length(p),w=fwidth(r);
    float ring=smoothstep(.93-w,.93,r)*(1.-smoothstep(1.-w,1.,r)),dash=step(.12,fract(atan(p.y,p.x)*12./6.2831853));
    float full=step(fract(atan(p.x,p.y)/6.2831853+1.),h)*step(r,.93);
    gl_FragColor=vec4(mix(c,by,full),max(ring*dash*.9,max(.16*step(r,.93),full*.5)));
    #include <colorspace_fragment>
  }`,
});

/** 0 to 1 between a and b, stays, and back to 0 between c and d. */
const pulseHold = (t, a, b, c, d) => t <= a || t >= d ? 0 : t < b ? (t - a) / (b - a) : t > c ? (d - t) / (d - c) : 1;

export class World {
  constructor(scene, camera, renderer) {
    Object.assign(this, {scene, camera, renderer});
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.NeutralToneMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
    pmrem.dispose();
    this.sun = new THREE.DirectionalLight(0xfff4e2, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -.0006; this.sun.shadow.normalBias = .01; this.sun.shadow.radius = 4;
    this.renderer = renderer; if (!camera.parent) scene.add(camera);
    // Everything held in the hand. It turns with the picture when the phone lies on its side.
    this.hand = new THREE.Group(); this.side = 0; camera.add(this.hand);

    // Everything below lives in metres on the real floor; the tracker's own floor may be at another height and scale.
    const root = this.root = new THREE.Group(); scene.add(root); this.k = 1;
    root.add(this.sun, this.sun.target);
    // Only the shadow shows on the real floor.
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({opacity: .42, depthWrite: false}));
    this.floor.position.y = .002; this.floor.receiveShadow = true;
    root.add(this.floor);
    this.grid = new THREE.Mesh(new THREE.PlaneGeometry(12, 12).rotateX(-Math.PI / 2), gridMaterial()); this.grid.position.y = .003; this.grid.visible = false; root.add(this.grid);

    this.map = new THREE.Group(); root.add(this.map);
    this.marks = new THREE.Group(); root.add(this.marks);
    this.reticle = new THREE.Mesh(new THREE.RingGeometry(.07, .09, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({color: 0xffc040, toneMapped: false}));
    this.reticle.position.y = .006; this.reticle.visible = false; root.add(this.reticle);
    this.pin = new THREE.Mesh(new THREE.RingGeometry(.02, .05, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({color: 0x59d16b, toneMapped: false})); this.pin.visible = false; root.add(this.pin);

    const add = (t, s) => { const m = new THREE.Sprite(new THREE.SpriteMaterial({map: t, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true})); m.scale.setScalar(s); m.visible = false; return m; };
    this.sparks = Array.from({length: 6}, () => { const s = add(glowTexture(false), .16); s.userData.t = 0; root.add(s); return s; });
    this.tracers = Array.from({length: 10}, () => {
      const m = new THREE.Mesh(tracerGeometry(), new THREE.ShaderMaterial({transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: {head: {value: 0}, tail: {value: .1}, smoke: {value: 0}, c: {value: new THREE.Color(0xffc25a)}},
        vertexShader: "varying vec2 q;void main(){q=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
        // A hot bullet with a bright tail, and the thin line of smoke it leaves.
        fragmentShader: "varying vec2 q;uniform float head,tail,smoke;uniform vec3 c;void main(){float side=1.-abs(q.x*2.-1.),d=(head-q.y)/tail,b=d>0.&&d<1.?pow(1.-d,2.):0.;vec3 hot=mix(c,vec3(1.,.96,.85),b*b);float line=smoothstep(.55,1.,side);gl_FragColor=vec4(hot*b*pow(side,1.5)*2.2+vec3(.5)*line*smoke*step(q.y,head),1.);}"}));
      m.visible = false; m.frustumCulled = false; m.userData.t = 0; root.add(m); return m;
    });
    this.flash = add(glowTexture(true), .24);
    this.glow = new THREE.PointLight(0xffbf66, 0, 3);
    this.barrels = []; this.drones = new Map(); this.cache = new Map();
    // Lights only the weapon: everything else is out of its reach.
    this.key = new THREE.PointLight(0xfff1dd, .55, 1.1, 1.6); this.key.position.set(-.25, .28, .05); this.rim = new THREE.PointLight(0xbfd4ff, .35, 1.1, 1.6); this.rim.position.set(.4, .05, -.25); this.hand.add(this.key, this.rim);
    this.effects();
    this.buildGuns();
  }

  // ---- weapons: origin at the grip, muzzle towards -Z ----
  buildGuns() {
    const MAG = {x: -.0, y: -.0, a: 0};
    const grip = V(-.005, -.01, 0), muzzle = V(.174, .06, 0), up = V(0, .15, 0);
    const make = (src, keep, g, m, hip, aim) => {
      const root = new THREE.Group(), turn = new THREE.Group(), model = src.clone(true);
      model.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
      for (const c of [...model.children]) if (!keep(c.name)) model.remove(c);
      model.traverse(o => { if (o.isMesh) { const k = o.material = o.material.clone(); k.envMapIntensity = 1.35; for (const t of [k.map, k.normalMap, k.roughnessMap]) if (t) { t.anisotropy = 8; t.needsUpdate = true; } } });
      turn.rotation.y = Math.PI / 2;
      model.position.copy(g).negate();
      turn.add(model); root.add(turn); root.visible = false; this.hand.add(root);
      const d = m.clone().sub(g);
      const slide = model.children.find(c => /slide/.test(c.name));
      const mag = model.children.find(c => /magazine/.test(c.name)); if (mag) { mag.position.x = g.x + MAG.x; mag.position.y = g.y + MAG.y; mag.rotation.z = MAG.a; }
      return {root, hip, aim, mag, magRest: mag?.position.clone(), muzzle: V(d.z, d.y, -d.x - .03), slide, rest: slide?.position.x, bolt: model.children.find(c => /bolt_a/.test(c.name)), cycle: 9, kick: 0, raise: 1, aiming: 0, flash: 0};
    };
    const hip = V(.072, -.098, -.235), aim = V(0, -.082, -.26);
    this.guns = [
      make(models.pistols, n => n.endsWith("_a") || /magazine/.test(n), grip, muzzle, hip, aim),
      make(models.pistols, n => n.endsWith("_b") || /magazine/.test(n), grip.clone().add(up), muzzle.clone().add(up), hip, aim),
      make(models.rifle, () => true, V(-.33, -.03, 0), V(.595, .052, 0), V(.085, -.125, -.2), V(0, -.125, -.24)),
    ];
    this.last = new THREE.Quaternion(); this.sway = new THREE.Vector2();
  }

  showGun(i) {
    this.guns.forEach((g, k) => { g.root.visible = k === i; });
    this.gun = this.guns[i];
    if (this.gun) { this.gun.raise = 1; this.gun.kick = this.gun.flash = 0; this.gun.cycle = 9; this.gun.root.add(this.flash, this.glow); this.flash.position.copy(this.gun.muzzle); this.glow.position.copy(this.gun.muzzle); }
  }

  fire(recoil) {
    const g = this.gun; g.kick = Math.min(g.kick + recoil, 2.5); g.flash = .045; g.cycle = 0;
    this.flash.material.rotation = Math.random() * 6.28; this.flash.scale.setScalar((.14 + Math.random() * .08) * (.8 + recoil * .25));
    const m = this.muzzle(), ahead = this.camera.getWorldDirection(V(0, 0, 0)); this.puff(m.clone().addScaledVector(ahead, .05), 0xd8d4cc, .1 + recoil * .05, .5, .12); this.burst(m, ahead.clone().multiplyScalar(2), 3, 0xffb648, 3, .004, .18);
    if (!g.bolt) this.eject(); else this.later = .45;
  }

  /** A spent case leaves the gun to the right and bounces on the floor. */
  eject() {
    const c = this.cases[this.nextCase = (this.nextCase + 1) % this.cases.length], q = this.hand.getWorldQuaternion(new THREE.Quaternion()), side = V(1, .55, .15).applyQuaternion(q), at = this.root.worldToLocal(this.gun.root.localToWorld(V(.015, .055, -.02)));
    c.position.copy(at); c.visible = true; Object.assign(c.userData, {t: 2.5, v: side.multiplyScalar(1.3 + Math.random() * .5), s: V(Math.random() * 20, 12, Math.random() * 20)}); c.scale.setScalar(this.gun.bolt ? 1.9 : 1);
  }
  /** Muzzle in floor metres. */
  muzzle() { return this.root.worldToLocal(this.gun.root.localToWorld(this.gun.muzzle.clone())); }

  animateGun(dt, time, aimHeld, reload, lowered) {
    const g = this.gun; if (!g) return;
    const to = (v, t, s) => v < t ? Math.min(t, v + s) : Math.max(t, v - s);
    g.aiming = to(g.aiming, aimHeld && !reload ? 1 : 0, dt * 6);
    g.kick *= Math.exp(-dt * 14); g.raise = to(g.raise, lowered ? 1 : 0, dt * 4); g.flash -= dt;
    this.flash.visible = g.flash > 0; this.glow.intensity = g.flash > 0 ? 3 : 0;
    // The weapon lags slightly behind the phone's real rotation, which gives it weight.
    const e = new THREE.Euler().setFromQuaternion(this.last.invert().multiply(this.camera.quaternion), "YXZ");
    this.last.copy(this.camera.quaternion);
    const t = (this.side ? new THREE.Vector2(-e.x * this.side, e.y * this.side) : new THREE.Vector2(e.y, e.x)).multiplyScalar(57.3 * .02 / Math.max(dt, .001)).clampLength(0, 5);
    this.sway.lerp(t, 1 - Math.exp(-dt * 9));
    const loose = 1 - .75 * g.aiming, dip = Math.sin(reload * Math.PI), s = THREE.MathUtils.smoothstep(g.aiming, 0, 1);
    // A phone held upright sees a narrow slice of the room, so the weapon moves in to stay visible.
    const half = .38 / this.camera.projectionMatrix.elements[this.side ? 5 : 0];
    const hip = g.hip.clone(); hip.x = Math.min(hip.x, half * .36);
    // Steps: the phone's own movement swings the weapon a little.
    const eye = this.eye(), v = this.was ? Math.min(1.6, Math.hypot(eye.x - this.was.x, eye.z - this.was.z) / Math.max(dt, .001)) : 0; this.was = eye; this.pace = (this.pace || 0) + (v - (this.pace || 0)) * Math.min(1, dt * 5); this.stride = (this.stride || 0) + dt * (2 + this.pace * 6);
    const bob = Math.min(1, this.pace) * loose;
    g.root.position.lerpVectors(hip, g.aim, s);
    g.root.position.x += Math.sin(time * .9) * .0022 * loose + this.sway.x * .0012 * loose;
    g.root.position.y += Math.sin(time * 1.8) * .0022 * loose - this.sway.y * .0012 * loose - dip * .025 - g.raise * .25;
    g.root.position.x += Math.sin(this.stride) * .004 * bob; g.root.position.y += Math.abs(Math.cos(this.stride)) * .005 * bob;
    g.root.position.z += g.kick * .02; if (this.later > 0 && (this.later -= dt) <= 0) this.eject();
    if (g.mag) { const out = pulseHold(reload, .08, .2, .4, .52); g.mag.visible = out < .98; g.mag.position.y = g.magRest.y - out * .16; g.mag.position.x = g.magRest.x - out * .05; }
    const D = Math.PI / 180;
    g.root.rotation.set((g.kick * 3.5 + dip * 14 - g.raise * 35 - this.sway.y * .5 * loose) * D, this.sway.x * .6 * loose * D, dip * 26 * D);
    // Slide: flicks back with a shot, and is racked by hand at the end of a reload.
    const pulse = (t, a, b) => t > a && t < b ? Math.sin((t - a) / (b - a) * Math.PI) : 0;
    if (g.slide) g.slide.position.x = g.rest - .032 * Math.max(g.cycle < .09 ? 1 - g.cycle / .09 : 0, pulse(reload, .76, .9), g.raise > 0 && !lowered ? pulse(1 - g.raise, .35, .95) : 0);
    // Bolt: lifted, pulled back and pushed home after every rifle shot and at the end of a reload.
    g.cycle += dt;
    if (g.bolt) {
      g.boltRest ??= g.bolt.position.x;
      const open = Math.max(pulse(g.cycle, .3, .85), pulse(reload, .74, .95));
      g.bolt.position.x = g.boltRest - .075 * open; g.bolt.rotation.x = -Math.min(1, open * 4) * .9;
      g.root.rotation.z += .1 * open; g.root.position.y -= .012 * open;
    }
  }

  // ---- map ----
  /** Phone position in floor metres. */
  eye() { return this.root.worldToLocal(this.camera.getWorldPosition(V(0, 0, 0))); }
  /** height: real floor in the tracker's space. k: tracker units per real metre. */
  setFloor(height, k) { this.k = k; this.root.position.set(0, height, 0); this.root.scale.setScalar(k); this.root.updateMatrixWorld(true); }
  /** Change size around the player, so nothing seems to move on screen and the player keeps their place on the map. */
  rescale(k) {
    const c = this.camera.getWorldPosition(V(0, 0, 0)), f = k / this.k, p = this.root.position;
    p.x = c.x + (p.x - c.x) * f; p.z = c.z + (p.z - c.z) * f; this.k = k; this.root.scale.setScalar(k); this.root.updateMatrixWorld(true); this.fitShadow();
  }
  /** side: 1 when the picture's right edge points up, -1 when its left edge does, 0 upright. */
  turn(side) { this.side = side; this.hand.rotation.z = -side * Math.PI / 2; for (const s of this.signs || []) s.material.rotation = -side * Math.PI / 2; }
  nudge(d) { this.root.position.y += d; this.root.updateMatrixWorld(true); }

  floorPoint() {
    const o = this.eye(), d = this.camera.getWorldDirection(V(0, 0, 0));
    if (d.y > -.12) return null;
    const t = -o.y / d.y; return t > 8 ? null : [o.x + d.x * t, o.z + d.z * t];
  }

  /** Floor filmed so far, as green tiles. */
  paint(cells) {
    if (!this.tiles) { if (!cells.length) return; this.tiles = new THREE.InstancedMesh(new THREE.PlaneGeometry(.185, .185).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({color: 0x59d16b, transparent: true, opacity: .34, depthWrite: false, toneMapped: false}), 3600); this.tiles.frustumCulled = false; this.root.add(this.tiles); }
    const m = new THREE.Matrix4(), n = Math.min(3600, cells.length); for (let i = 0; i < n; i++) this.tiles.setMatrixAt(i, m.makeTranslation(cells[i][0], .004, cells[i][1])); this.tiles.count = n; this.tiles.visible = n > 0; this.tiles.instanceMatrix.needsUpdate = true;
  }
  /** Prepares every effect ahead of time, so the first shot does not make the picture stop. */
  warm() {
    const l = [this.flash, ...this.sparks, ...this.tracers, ...this.cases, ...this.puffs], was = l.map(o => o.visible), h = this.holes[0], p = h.parent; l.forEach(o => o.visible = true); if (!p) this.root.add(h);
    this.renderer.compile(this.scene, this.camera); l.forEach((o, i) => o.visible = was[i]); if (!p) h.removeFromParent();
  }

  drawMarks(points, cursor, closed, refs) {
    for (const c of [...this.marks.children]) { if (c.isMesh) c.geometry.dispose(); this.marks.remove(c); }
    (refs || []).forEach((p, i) => { const s = this.signs?.[i] || ((this.signs ||= [])[i] = new THREE.Sprite(new THREE.SpriteMaterial({map: signTexture(i + 1), depthTest: false, toneMapped: false}))); s.position.set(p[0], .32, p[1]); s.scale.setScalar(.22); s.material.rotation = -this.side * Math.PI / 2; this.marks.add(s); const pole = new THREE.Mesh(new THREE.CylinderGeometry(.006, .006, .24, 8).translate(0, .12, 0), this.markMat); pole.position.set(p[0], 0, p[1]); this.marks.add(pole); });
    const mat = this.markMat ||= new THREE.MeshBasicMaterial({color: 0xffc040, toneMapped: false});
    const bar = (a, b) => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < .02) return;
      const m = new THREE.Mesh(new THREE.BoxGeometry(.025, .004, l), mat); m.position.set((a[0] + b[0]) / 2, .004, (a[1] + b[1]) / 2); m.rotation.y = Math.atan2(b[0] - a[0], b[1] - a[1]); this.marks.add(m);
    };
    for (const p of points) { const m = new THREE.Mesh(new THREE.CylinderGeometry(.045, .045, .008, 24), mat); m.position.set(p[0], .004, p[1]); this.marks.add(m); }
    for (let i = 1; i < points.length; i++) bar(points[i - 1], points[i]);
    const n = points.length;
    if (closed) bar(points[n - 1], points[0]);
    else if (n && cursor) { bar(points[n - 1], cursor); if (n > 1) bar(cursor, points[0]); }
  }

  build(map) {
    this.clearMap();
    map.props.forEach((p, i) => {
      const g = new THREE.Group(), {name, size} = KINDS[p.kind], solid = new THREE.Group(), stand = this.template(p.kind, i);
      solid.add(...stand.clone(true).children); g.add(solid);
      g.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      const dark = new THREE.Mesh(this.blobGeo ||= new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.blobMat ||= new THREE.MeshBasicMaterial({map: contactTexture(), transparent: true, depthWrite: false, toneMapped: false}));
      dark.position.y = .0035; dark.scale.set(size[0] * 1.5, 1, size[2] * 1.5 + .12); dark.renderOrder = -1; g.add(dark);
      g.userData.prop = p; g.position.set(p.at[0], 0, p.at[1]); g.rotation.y = p.yaw; this.map.add(g);
      if (!KINDS[p.kind].cover) this.barrels.push({i, prop: p, group: g, model: solid, health: 100, back: 0, tilt: 0, spin: 0, dir: V(1, 0, 0)});
    });
    const r = Math.max(2, ...map.boundary.map(p => Math.hypot(p[0] - map.bases[0][0], p[1] - map.bases[0][1])));
    const mid = [(map.bases[0][0] + map.bases[1][0]) / 2, (map.bases[0][1] + map.bases[1][1]) / 2];
    this.sun.target.position.set(mid[0], 0, mid[1]); this.sun.position.set(mid[0] + 1.6, 5, mid[1] + 1.1);
    this.reach = r; this.fitShadow();
  }
  /** One ready-made piece per kind, size and look, shared by every copy. */
  template(k, i) {
    const {name, made, size, scale: s, stack} = KINDS[k], look = made ? i % 3 : 0, key = [name, level, s, stack, look].join(); if (this.cache.has(key)) return this.cache.get(key);
    let g = new THREE.Group();
    if (made) g = piece(name, size, models, look);
    else {
      const m = models[name].clone(true), box = new THREE.Box3().setFromObject(m), c = box.getCenter(V(0, 0, 0)), h = (box.max.y - box.min.y) * s;
      m.position.set(-c.x * s, -box.min.y * s, -c.z * s); m.scale.multiplyScalar(s);
      // Nothing is ever stacked perfectly straight.
      for (let n = 0; n < stack; n++) { const turn = new THREE.Group(); turn.add(n ? m.clone(true) : m); turn.position.y = n * h * (name === "roadblock" ? .97 : NEST); if (n) turn.rotation.y = Math.sin(n * 7.3) * .035; g.add(turn); }
    }
    this.cache.set(key, g); return g;
  }
  /** Start circles, flags and objective circles for a mode. Null takes them away. */
  arena(a) {
    this.carry(false); this.play?.removeFromParent(); this.play = this.flags = this.circles = null; this.drop = null; for (const d of this.drones.values()) d.removeFromParent(); this.drones.clear(); if (!a) return;
    const g = this.play = new THREE.Group(); this.map.add(g);
    const ring = (at, r, color) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2), ringMaterial(color)); m.userData.own = true; m.position.set(at[0], .004, at[1]); g.add(m); return m; };
    for (const h of a.homes) ring(h.at, BASE_R * (h.dim ? .5 : 1), h.color);
    if (a.flags) this.flags = a.homes.map(h => { const f = this.makeFlag(h.color); f.position.set(h.at[0], 0, h.at[1]); g.add(f); return f; });
    this.circles = a.zones.map(z => ring(z, ZONE_R, 0xd8d4ca));
  }
  objectives(flags, zones, crate) {
    if (!this.play) return;
    flags.forEach((f, t) => { const m = this.flags?.[t]; if (!m) return; if (f.by === "me") return this.carry(true, m); if (m.parent === this.hand) this.carry(false); m.position.set(f.at[0], f.by ? .55 : 0, f.at[1]); m.scale.setScalar(f.by ? .75 : 1); });
    zones.forEach((z, i) => { const u = this.circles?.[i]?.material.uniforms; if (!u) return; u.c.value.set(z.team < 0 ? 0xd8d4ca : TEAM[z.team]); u.by.value.set(z.by < 0 ? 0xd8d4ca : TEAM[z.by]); u.h.value = z.hold; });
    if (crate && !this.drop) { const d = this.drop = new THREE.Group(), m = models.supply.clone(true), b = new THREE.Box3().setFromObject(m), c = b.getCenter(V(0, 0, 0)); m.position.set(-c.x, -b.min.y, -c.z); const box = new THREE.Group(); box.add(m); box.position.y = 2.6; box.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); const ring = new THREE.Mesh(new THREE.PlaneGeometry(ZONE_R * 2, ZONE_R * 2).rotateX(-Math.PI / 2), ringMaterial(0xe0a526)); ring.position.y = .004; d.add(ring, box); Object.assign(d.userData, {box, ring, v: 0}); d.position.set(crate.at[0], 0, crate.at[1]); this.play.add(d); }
    if (!crate && this.drop) { const at = this.drop.position.clone().setY(.2); this.puff(at, 0xc9b98f, .7, .8); this.burst(at, V(0, .8, 0), 14, 0x6b6a3a, 2, .03, .8); this.drop.removeFromParent(); this.drop = null; }
    if (crate && this.drop) { this.drop.position.set(crate.at[0], 0, crate.at[1]); this.drop.userData.ring.material.uniforms.h.value = crate.hold; }
  }
  /** Training drones: where they are, which way they look and whether they are up. */
  players(list, dt, time, teams) {
    for (const p of list) {
      let d = this.drones.get(p.id); if (!d) { if (!this.play) continue; d = drone(colorOf(p.team, teams)); d.userData.at = null; this.drones.set(p.id, d); this.play.add(d); }
      d.visible = p.alive; if (!p.alive) { d.userData.at = null; continue; }
      const u = d.userData, at = V(p.at[0], p.y, p.at[1]), v = u.at ? at.clone().sub(u.at).divideScalar(Math.max(dt, .001)) : V(0, 0, 0); u.at = at; u.tilt = (u.tilt || V(0, 0, 0)).lerp(v, Math.min(1, dt * 4)); u.shake = Math.max(0, (u.shake || 0) - dt * 3);
      const l = u.tilt.clone().applyAxisAngle(V(0, 1, 0), -p.yaw); d.position.copy(at); d.rotation.y = p.yaw; u.shell.rotation.set(Math.max(-.35, Math.min(.35, l.z * .3)) + Math.sin(time * 40) * u.shake * .12, 0, Math.max(-.35, Math.min(.35, -l.x * .3)) + Math.sin(time * 33) * u.shake * .12);
      u.rotors.forEach((r, i) => { r.rotation.y += dt * (i % 2 ? 70 : -70); }); if (p.hp < 40 && Math.random() < dt * 9) this.puff(at, 0x3d3b39, .22, .9, .35);
    }
    for (const [id, d] of this.drones) if (!list.some(p => p.id === id)) { d.removeFromParent(); this.drones.delete(id); }
  }
  droneHit(id, dead) { const d = this.drones.get(id); if (!d) return; d.userData.shake = 1; if (dead) { this.blast(d.position.clone(), .55); } }
  /** Where a bullet reached a player or a drone. */
  bodyHit(at, dir, metal) { const b = dir.clone().negate(); if (metal) { this.burst(at, b, 10, 0xffb13d, 2.8, .007, .35); this.spark(at, .24); } else { this.puff(at, 0xe6ddd0, .22, .45); this.burst(at, b, 6, 0xffd9a0, 1.8, .006, .3); } }
  blast(at, s) {
    this.spark(at, 2.2 * s); this.burst(at, V(0, .8, 0), 26, 0x2b2c2e, 3, .05 * s + .01, 1.1); this.burst(at, V(0, .6, 0), 18, 0xffa53a, 4, .01, .7);
    for (let i = 0; i < 6; i++) this.puff(at.clone().add(V(Math.random() - .5, Math.random() - .3, Math.random() - .5).multiplyScalar(.6 * s)), i < 2 ? 0x8a5a33 : 0x3a3836, .9 * s, 1.3 + Math.random() * .6, .6);
  }
  fitShadow() {
    const s = this.sun.shadow.camera, e = (this.reach || 2) * this.k; s.left = s.bottom = -e; s.right = s.top = e; s.near = .5 * this.k; s.far = 9 * this.k; s.updateProjectionMatrix();
  }

  /** Invisible columns where real furniture stands, so it hides the virtual things behind it. */
  occlude(list, cell) {
    if (!this.hider) { this.hider = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0), new THREE.MeshBasicMaterial({colorWrite: false}), 400); this.hider.frustumCulled = false; this.hider.renderOrder = -10; this.root.add(this.hider); }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), n = Math.min(400, list.length);
    for (let i = 0; i < n; i++) { const [x, z, h] = list[i]; this.hider.setMatrixAt(i, m.compose(V(x, 0, z), q, V(cell * 1.05, h, cell * 1.05))); }
    this.hider.count = n; this.hider.instanceMatrix.needsUpdate = true;
  }

  clearMap() {
    this.arena(null);
    this.map.traverse(o => { if (o.userData.own) o.geometry.dispose(); });
    this.map.clear(); this.barrels = []; for (const h of this.holes) h.removeFromParent();
  }

  makeFlag(color) {
    const g = new THREE.Group(), steel = this.steel ||= new THREE.MeshStandardMaterial({color: 0xc2c4c6, metalness: 1, roughness: .38});
    const part = (geo, y) => { const m = new THREE.Mesh(geo, steel); m.position.y = y; m.castShadow = true; m.userData.own = true; g.add(m); };
    part(new THREE.CylinderGeometry(.013, .013, 1.6, 12), .8); part(new THREE.SphereGeometry(.025, 16, 12), 1.61); part(new THREE.CylinderGeometry(.13, .13, .024, 32), .012);
    const geo = new THREE.PlaneGeometry(.6, .4, 24, 8).translate(.313, 1.37, 0);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({color, map: cloth, roughness: .95, side: THREE.DoubleSide}));
    m.castShadow = true; m.userData.own = true; g.add(m); g.userData.cloth = m; g.userData.base = geo.attributes.position.array.slice();
    return g;
  }

  wave(time) {
    for (const f of this.flags || []) {
      if (!f.visible) continue;
      const a = f.userData.cloth.geometry.attributes.position, b = f.userData.base;
      for (let i = 0; i < a.count; i++) {
        const u = (b[i * 3] - .013) / .6, v = (b[i * 3 + 1] - 1.17) / .4;
        a.array[i * 3 + 1] = b[i * 3 + 1] - .05 * u * u;
        a.array[i * 3 + 2] = Math.sin(u * 7 - time * 4 + v * 1.5) * .055 * u;
      }
      a.needsUpdate = true; f.userData.cloth.geometry.computeVertexNormals();
    }
  }

  /** A carried flag rides at the player's left, out of the sights. */
  carry(on, f) {
    if (on && f.parent !== this.hand) { this.hand.add(f); f.position.set(-.42, -1.42, -1.5); f.rotation.set(-.1, Math.PI, .1); f.scale.setScalar(.7); }
    else if (!on) for (const m of this.flags || []) if (m.parent === this.hand) { if (this.play) this.play.add(m); else m.removeFromParent(); m.rotation.set(0, 0, 0); m.scale.setScalar(1); }
  }

  // ---- effects ----
  shotEffect(from, to, other) {
    const t = this.tracers.find(x => x.userData.t <= 0) || this.tracers[0], l = Math.max(.05, from.distanceTo(to)), u = t.material.uniforms;
    t.position.copy(from); t.lookAt(this.root.localToWorld(to.clone())); t.scale.set(1, 1, l); t.visible = true; Object.assign(t.userData, {t: .4, l, at: 0}); u.tail.value = Math.min(.9, 1.1 / l); u.head.value = 0; u.smoke.value = .16; u.c.value.set(other ? 0xff7a45 : 0xffc25a);
    if (other) { this.spark(from, .3); this.spark(to, .14); }
  }
  spark(at, size) { const s = this.sparks.find(x => x.userData.t <= 0) || this.sparks[0]; s.position.copy(at); s.scale.setScalar(size); s.userData.t = s.userData.life = size > .3 ? .3 : .12; s.visible = true; }

  effects() {
    const chip = new THREE.InstancedMesh(new THREE.CylinderGeometry(.5, .32, .1, 5).scale(1, 1, .62), new THREE.MeshStandardMaterial({roughness: .65, metalness: .2, flatShading: true}), 90);
    chip.frustumCulled = false; chip.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.root.add(chip); this.chips = chip;
    this.bits = Array.from({length: 90}, (_, i) => { chip.setColorAt(i, new THREE.Color(1, 1, 1)); chip.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0)); return {t: 0, p: V(0, 0, 0), v: V(0, 0, 0), s: 0}; }); this.nextBit = 0;
    this.cases = Array.from({length: 10}, () => { const c = new THREE.Mesh(this.caseGeo ||= new THREE.CylinderGeometry(.0048, .0052, .021, 10), this.brass ||= new THREE.MeshStandardMaterial({color: 0xc99a4a, metalness: 1, roughness: .28})); c.visible = false; c.userData.t = 0; this.root.add(c); return c; }); this.nextCase = 0;
    const hole = new THREE.MeshBasicMaterial({map: holeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4});
    this.holes = Array.from({length: 50}, () => new THREE.Mesh(new THREE.PlaneGeometry(.05, .05), hole)); this.nextHole = 0;
    const smoke = smokeTexture();
    this.puffs = Array.from({length: 14}, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({map: smoke, transparent: true, depthWrite: false})); s.visible = false; s.userData.t = 0; this.root.add(s); return s; }); this.nextPuff = 0;
  }
  burst(at, normal, n, color, speed, size, life = .6) {
    for (let i = 0; i < n; i++) {
      const k = this.nextBit = (this.nextBit + 1) % 90, b = this.bits[k]; b.t = life * (.6 + Math.random() * .7); b.s = size * (.5 + Math.random()); b.p.copy(at);
      b.v.set(Math.random() - .5, Math.random() * .8, Math.random() - .5).multiplyScalar(1.5).add(normal).multiplyScalar(speed * (.4 + Math.random() * .8)); this.chips.setColorAt(k, new THREE.Color(color));
    }
    this.chips.instanceColor.needsUpdate = true;
  }
  puff(at, color, size, life, rise = .2) { const s = this.puffs[this.nextPuff = (this.nextPuff + 1) % 14]; s.position.copy(at); s.material.color.set(color); s.material.rotation = Math.random() * 6; Object.assign(s.userData, {t: life, life, size, rise}); s.visible = true; }

  /** Exact point on the model, not just its box. Null when the shot slips past it. */
  strike(prop, origin, dir) {
    const g = this.map.children.find(x => x.userData.prop === prop); if (!g) return null;
    const a = this.root.localToWorld(origin.clone()), ray = this.ray ||= new THREE.Raycaster(); ray.set(a, dir); ray.near = 0; ray.far = 30 * this.k;
    const h = ray.intersectObjects([g.children[0]], true).find(x => x.face); if (!h) return null;
    const n = h.face.normal.clone().transformDirection(h.object.matrixWorld); if (n.dot(dir) > 0) n.negate();
    return {point: this.root.worldToLocal(h.point.clone()), normal: n, world: h.point, group: g};
  }
  /** What a bullet does to the thing it meets. */
  impact(hit, kind) {
    const of = kind === null ? "floor" : KINDS[kind].hit, away = hit.normal, off = hit.point.clone().addScaledVector(away, .04);
    if (of === "stone" || of === "floor") { this.burst(hit.point, away, of === "floor" ? 6 : 14, 0xb5b0a5, 1.5, .014); this.puff(off, 0xcfc9bc, .3, .7); if (of === "stone") { this.puff(off, 0xb8b1a3, .16, .4, .05); this.spark(hit.point, .12); } }
    else if (of === "wood") { this.burst(hit.point, away, 14, 0xa98556, 1.6, .016); this.puff(off, 0xb9a07a, .18, .45); } else if (of === "sand") { this.burst(hit.point, away, 18, 0xbda676, 1.1, .006); this.puff(off, 0xcbb78c, .34, .8, .05); } else if (of === "soft") { this.burst(hit.point, away, 7, 0x1c1d1e, 1.3, .012); this.puff(off, 0x6d6c69, .14, .35); }
    else { this.burst(hit.point, away, 14, 0xffb13d, 3.2, .007, .4); this.spark(hit.point, .26); this.puff(off, 0xa9a8a4, .1, .3); }
    if (!hit.group) return;
    const d = this.holes[this.nextHole = (this.nextHole + 1) % this.holes.length]; d.removeFromParent();
    const to = (KINDS[kind].cover ? hit.group : this.barrels.find(b => b.group === hit.group).model); to.updateMatrixWorld(true);
    to.add(d); d.position.copy(to.worldToLocal(hit.world.clone().addScaledVector(away, .002 * this.k)));
    const q = to.getWorldQuaternion(new THREE.Quaternion()).invert(); d.quaternion.setFromUnitVectors(V(0, 0, 1), away.clone().applyQuaternion(q)); d.rotateZ(Math.random() * 6); d.scale.setScalar({stone: 1.7, wood: 1.1, sand: .8, soft: .8}[of] || 1);
  }

  /** Rocks a struck barrel. Whether it blows up is decided by the match. */
  hitBarrel(prop, damage, dir) {
    const b = this.barrels.find(x => x.prop === prop); if (!b || b.back > 0) return;
    b.health = Math.max(1, b.health - damage); b.spin += Math.min(6, 2.2 + damage * .05); b.dir.set(dir.x, 0, dir.z).applyAxisAngle(V(0, 1, 0), -prop.yaw).normalize();
  }
  boom(i) {
    const b = this.barrels.find(x => x.i === i); if (!b) return; b.back = 12; b.group.visible = false; this.blast(b.group.position.clone().setY(.5), 1); this.burst(b.group.position.clone().setY(.5), V(0, .8, 0), 18, 0x6b0d08, 3, .06, 1.1);
    for (const h of this.holes) if (h.parent === b.model) h.removeFromParent();
  }
  standing(prop) { const b = this.barrels.find(x => x.prop === prop); return !b || b.back <= 0; }

  tick(dt, time) {
    for (const s of this.sparks) if (s.userData.t > 0) { s.userData.t -= dt; s.material.opacity = Math.max(0, s.userData.t / s.userData.life); if (s.userData.t <= 0) s.visible = false; }
    for (const t of this.tracers) if (t.userData.t > 0) { const d = t.userData, u = t.material.uniforms; d.t -= dt; d.at += dt * 65; u.head.value = d.at / d.l; u.smoke.value = .16 * Math.max(0, d.t / .4); if (d.t <= 0) t.visible = false; }
    for (const c of this.cases) if (c.userData.t > 0) { const u = c.userData; u.t -= dt; u.v.y -= 9.8 * dt; c.position.addScaledVector(u.v, dt); c.rotation.x += u.s.x * dt; c.rotation.z += u.s.z * dt; if (c.position.y < .006) { c.position.y = .006; u.v.set(u.v.x * .5, Math.abs(u.v.y) < .5 ? 0 : -u.v.y * .35, u.v.z * .5); u.s.multiplyScalar(.4); } if (u.t <= 0) c.visible = false; }
    if (this.drop) { const u = this.drop.userData, b = u.box; if (b.position.y > 0) { u.v += 6 * dt; b.position.y = Math.max(0, b.position.y - u.v * dt); if (!b.position.y) for (let i = 0; i < 4; i++) this.puff(this.drop.position.clone().add(V(Math.random() - .5, .05, Math.random() - .5)), 0xc9c0ad, .5, .9, .1); } }
    for (const b of this.barrels) {
      if (b.back > 0 && (b.back -= dt) <= 0) { b.health = 100; b.group.visible = true; }
      // A struck barrel rocks away from the shot and settles.
      b.spin += (-b.tilt * 160 - b.spin * 7) * dt; b.tilt += b.spin * dt; if (Math.abs(b.tilt) > .22) { b.tilt = Math.sign(b.tilt) * .22; b.spin *= -.3; }
      const lean = Math.abs(b.tilt); b.model.rotation.set(b.dir.z * b.tilt, 0, -b.dir.x * b.tilt); b.model.position.y = lean * .25;
      if (b.health < 50 && b.back <= 0 && Math.random() < dt * 5) this.puff(b.group.position.clone().setY(.9), 0x45423f, .3, 1.1, .5);
    }
    const m = this.mat4 ||= new THREE.Matrix4(), q = this.q4 ||= new THREE.Quaternion(), e = this.e3 ||= new THREE.Euler(), sc = this.s3 ||= V(0, 0, 0); let moved = false;
    this.bits.forEach((b, i) => {
      if (b.t <= 0) return; moved = true; b.t -= dt; b.v.y -= 9.8 * dt; b.p.addScaledVector(b.v, dt);
      if (b.p.y < .01) { b.p.y = .01; b.v.set(b.v.x * .5, -b.v.y * .3, b.v.z * .5); }
      sc.setScalar(b.t > 0 ? b.s * Math.min(1, b.t * 5) : 0); q.setFromEuler(e.set(b.t * 13 + i, b.t * 9, i)); this.chips.setMatrixAt(i, m.compose(b.p, q, sc));
    });
    if (moved) this.chips.instanceMatrix.needsUpdate = true;
    for (const s of this.puffs) if (s.userData.t > 0) { const u = s.userData; u.t -= dt; const a = 1 - u.t / u.life; s.position.y += u.rise * dt; s.scale.setScalar(u.size * (.4 + a)); s.material.opacity = .65 * (1 - a) * Math.min(1, a * 8); if (u.t <= 0) s.visible = false; }
    this.wave(time);
  }

  /** exposure from the camera picture: -1 dark, +1 bright. */
  light(exposure) { const k = THREE.MathUtils.clamp(1 + exposure * .6, .45, 1.5); this.level = THREE.MathUtils.lerp(this.level ?? 1, k, .05); this.scene.environmentIntensity = .75 * this.level; this.sun.intensity = 2.2 * this.level; }
}

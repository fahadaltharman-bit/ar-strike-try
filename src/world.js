// Everything drawn on top of the camera picture: props, flags, weapons, effects, light and shadows.
import * as THREE from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {MeshoptDecoder} from "three/addons/libs/meshopt_decoder.module.js";
import {RoomEnvironment} from "three/addons/environments/RoomEnvironment.js";
import {KINDS, BASE_R} from "./core.js";

export const TEAM = [0x0a2bad, 0xb81208]; // you, them
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const models = {};
let cloth;

export async function loadAssets(progress) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const names = [...KINDS.map(k => k.name), "pistols", "rifle"];
  let n = 0;
  await Promise.all([
    ...names.map(async name => { models[name] = (await loader.loadAsync(`models/${name}.glb`)).scene; progress(++n / (names.length + 1)); }),
    new THREE.TextureLoader().loadAsync("models/cloth.webp").then(t => {
      cloth = t; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); progress(++n / (names.length + 1));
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

const ringMaterial = color => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, uniforms: {c: {value: new THREE.Color(color)}},
  vertexShader: "varying vec2 p;void main(){p=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader: `varying vec2 p;uniform vec3 c;void main(){float r=length(p),w=fwidth(r);
    float ring=smoothstep(.93-w,.93,r)*(1.-smoothstep(1.-w,1.,r)),dash=step(.12,fract(atan(p.y,p.x)*12./6.2831853));
    gl_FragColor=vec4(c,max(ring*dash*.9,.16*step(r,.93)));
    #include <colorspace_fragment>
  }`,
});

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
    scene.add(this.sun, this.sun.target);
    if (!camera.parent) scene.add(camera);

    // Only the shadow shows on the real floor.
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({opacity: .42, depthWrite: false}));
    this.floor.position.y = .002; this.floor.receiveShadow = true;
    scene.add(this.floor);

    this.map = new THREE.Group(); scene.add(this.map);
    this.marks = new THREE.Group(); scene.add(this.marks);
    this.reticle = new THREE.Mesh(new THREE.RingGeometry(.07, .09, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({color: 0xffc040, toneMapped: false}));
    this.reticle.position.y = .006; this.reticle.visible = false; scene.add(this.reticle);

    const add = (t, s) => { const m = new THREE.Sprite(new THREE.SpriteMaterial({map: t, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true})); m.scale.setScalar(s); m.visible = false; return m; };
    this.sparks = Array.from({length: 6}, () => { const s = add(glowTexture(false), .16); s.userData.t = 0; scene.add(s); return s; });
    this.tracers = Array.from({length: 4}, () => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(.003, .003, 1, 5).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({color: 0xffd78a, transparent: true, opacity: .8, blending: THREE.AdditiveBlending, depthWrite: false}));
      m.visible = false; m.userData.t = 0; scene.add(m); return m;
    });
    this.flash = add(glowTexture(true), .24);
    this.glow = new THREE.PointLight(0xffbf66, 0, 3);
    this.barrels = [];
    this.buildGuns();
  }

  // ---- weapons: origin at the grip, muzzle towards -Z ----
  buildGuns() {
    const grip = V(-.005, -.01, 0), muzzle = V(.174, .06, 0), up = V(0, .15, 0);
    const make = (src, keep, g, m, hip, aim) => {
      const root = new THREE.Group(), turn = new THREE.Group(), model = src.clone(true);
      model.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
      for (const c of [...model.children]) if (!keep(c.name)) model.remove(c);
      turn.rotation.y = Math.PI / 2;
      model.position.copy(g).negate();
      turn.add(model); root.add(turn); root.visible = false; this.camera.add(root);
      const d = m.clone().sub(g);
      const slide = model.children.find(c => /slide/.test(c.name));
      return {root, hip, aim, muzzle: V(d.z, d.y, -d.x - .03), slide, rest: slide?.position.x, kick: 0, raise: 1, aiming: 0, flash: 0};
    };
    const hip = V(.1, -.15, -.38), aim = V(0, -.108, -.34);
    this.guns = [
      make(models.pistols, n => n.endsWith("_a"), grip, muzzle, hip, aim),
      make(models.pistols, n => n.endsWith("_b"), grip.clone().add(up), muzzle.clone().add(up), hip, aim),
      make(models.rifle, () => true, V(-.33, -.03, 0), V(.595, .052, 0), V(.12, -.17, -.33), V(0, -.145, -.3)),
    ];
    this.last = new THREE.Quaternion(); this.sway = new THREE.Vector2();
  }

  showGun(i) {
    this.guns.forEach((g, k) => { g.root.visible = k === i; });
    this.gun = this.guns[i];
    if (this.gun) { this.gun.raise = 1; this.gun.kick = this.gun.flash = 0; this.gun.root.add(this.flash, this.glow); this.flash.position.copy(this.gun.muzzle); this.glow.position.copy(this.gun.muzzle); }
  }

  fire(recoil) {
    const g = this.gun; g.kick = Math.min(g.kick + recoil, 2.5); g.flash = .045;
    this.flash.material.rotation = Math.random() * 6.28;
  }

  muzzleWorld() { return this.gun.root.localToWorld(this.gun.muzzle.clone()); }

  animateGun(dt, time, aimHeld, reload, lowered) {
    const g = this.gun; if (!g) return;
    const to = (v, t, s) => v < t ? Math.min(t, v + s) : Math.max(t, v - s);
    g.aiming = to(g.aiming, aimHeld && !reload ? 1 : 0, dt * 6);
    g.kick *= Math.exp(-dt * 14); g.raise = to(g.raise, lowered ? 1 : 0, dt * 4); g.flash -= dt;
    this.flash.visible = g.flash > 0; this.glow.intensity = g.flash > 0 ? 3 : 0;
    // The weapon lags slightly behind the phone's real rotation, which gives it weight.
    const e = new THREE.Euler().setFromQuaternion(this.last.invert().multiply(this.camera.quaternion), "YXZ");
    this.last.copy(this.camera.quaternion);
    const t = new THREE.Vector2(e.y, e.x).multiplyScalar(57.3 * .02 / Math.max(dt, .001)).clampLength(0, 5);
    this.sway.lerp(t, 1 - Math.exp(-dt * 9));
    const loose = 1 - .75 * g.aiming, dip = Math.sin(reload * Math.PI), s = THREE.MathUtils.smoothstep(g.aiming, 0, 1);
    // A phone held upright sees a narrow slice of the room, so the weapon moves in to stay visible.
    const half = .38 / this.camera.projectionMatrix.elements[0];
    const hip = g.hip.clone(); hip.x = Math.min(hip.x, half * .5);
    g.root.position.lerpVectors(hip, g.aim, s);
    g.root.position.x += Math.sin(time * .9) * .0022 * loose + this.sway.x * .0012 * loose;
    g.root.position.y += Math.sin(time * 1.8) * .0022 * loose - this.sway.y * .0012 * loose - dip * .07 - g.raise * .25;
    g.root.position.z += g.kick * .022;
    const D = Math.PI / 180;
    g.root.rotation.set((g.kick * 3.5 - dip * 28 - g.raise * 35 - this.sway.y * .5 * loose) * D, this.sway.x * .6 * loose * D, -dip * 22 * D);
    if (g.slide) g.slide.position.x = g.rest - Math.min(1, Math.max(0, g.flash + .03) / .05) * (g.kick > .05 ? .03 : 0);
  }

  // ---- map ----
  floorPoint() {
    const o = this.camera.getWorldPosition(V(0, 0, 0)), d = this.camera.getWorldDirection(V(0, 0, 0));
    if (d.y > -.12) return null;
    const t = -o.y / d.y; return t > 8 ? null : [o.x + d.x * t, o.z + d.z * t];
  }

  drawMarks(points, cursor, closed) {
    for (const c of [...this.marks.children]) { c.geometry.dispose(); this.marks.remove(c); }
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
    for (const p of map.props) {
      const g = new THREE.Group(), m = models[KINDS[p.kind].name].clone(true);
      const box = new THREE.Box3().setFromObject(m), c = box.getCenter(V(0, 0, 0));
      m.position.set(-c.x, -box.min.y, -c.z);
      m.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      g.add(m); g.position.set(p.at[0], 0, p.at[1]); g.rotation.y = p.yaw; this.map.add(g);
      if (!KINDS[p.kind].cover) this.barrels.push({prop: p, group: g, model: m, rest: m.position.x, health: 100, back: 0, shake: 0});
    }
    this.flags = map.bases.map((b, i) => {
      const ring = new THREE.Mesh(new THREE.PlaneGeometry(BASE_R * 2, BASE_R * 2).rotateX(-Math.PI / 2), ringMaterial(TEAM[i]));
      ring.position.set(b[0], .004, b[1]); this.map.add(ring);
      const f = this.makeFlag(TEAM[i]); f.position.set(b[0], 0, b[1]); this.map.add(f); return f;
    });
    const r = Math.max(2, ...map.boundary.map(p => Math.hypot(p[0] - map.bases[0][0], p[1] - map.bases[0][1])));
    const mid = [(map.bases[0][0] + map.bases[1][0]) / 2, (map.bases[0][1] + map.bases[1][1]) / 2];
    this.sun.target.position.set(mid[0], 0, mid[1]); this.sun.position.set(mid[0] + 1.6, 5, mid[1] + 1.1);
    const s = this.sun.shadow.camera; s.left = s.bottom = -r; s.right = s.top = r; s.near = 1; s.far = 9; s.updateProjectionMatrix();
  }

  clearMap() {
    this.map.traverse(o => { if (o.userData.own) o.geometry.dispose(); });
    this.map.clear(); this.barrels = []; this.flags = null;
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
  carry(on, home) {
    const f = this.flags[1];
    if (on && f.parent !== this.camera) { this.camera.add(f); f.position.set(-.5, -1.5, -1.5); f.rotation.set(-.1, Math.PI, .1); f.scale.setScalar(.85); }
    else if (!on && f.parent === this.camera) { this.map.add(f); f.position.set(home[0], 0, home[1]); f.rotation.set(0, 0, 0); f.scale.setScalar(1); }
  }

  // ---- effects ----
  shotEffect(from, to, solid) {
    const t = this.tracers.find(x => x.userData.t <= 0) || this.tracers[0], l = from.distanceTo(to);
    t.position.copy(from).lerp(to, .5); t.lookAt(to); t.scale.set(1, 1, l); t.visible = true; t.userData.t = .05;
    if (solid) this.spark(to, .16);
  }
  spark(at, size) { const s = this.sparks.find(x => x.userData.t <= 0) || this.sparks[0]; s.position.copy(at); s.scale.setScalar(size); s.userData.t = s.userData.life = size > .3 ? .3 : .12; s.visible = true; }

  /** Returns true when this hit destroyed the barrel. */
  hitBarrel(prop, damage) {
    const b = this.barrels.find(x => x.prop === prop); if (!b || b.back > 0) return false;
    b.health -= damage; b.shake = 1;
    if (b.health > 0) return false;
    b.back = 4; b.group.visible = false; this.spark(b.group.position.clone().setY(.5), 1.3); return true;
  }
  standing(prop) { const b = this.barrels.find(x => x.prop === prop); return !b || b.back <= 0; }

  tick(dt, time) {
    for (const s of this.sparks) if (s.userData.t > 0) { s.userData.t -= dt; s.material.opacity = Math.max(0, s.userData.t / s.userData.life); if (s.userData.t <= 0) s.visible = false; }
    for (const t of this.tracers) if (t.userData.t > 0 && (t.userData.t -= dt) <= 0) t.visible = false;
    for (const b of this.barrels) {
      if (b.back > 0 && (b.back -= dt) <= 0) { b.health = 100; b.group.visible = true; }
      b.shake = Math.max(0, b.shake - dt * 5); b.model.position.x = b.rest + Math.sin(time * 70) * .012 * b.shake;
    }
    this.wave(time);
  }

  /** exposure from the camera picture: -1 dark, +1 bright. */
  light(exposure) { const k = THREE.MathUtils.clamp(1 + exposure * .6, .45, 1.5); this.level = THREE.MathUtils.lerp(this.level ?? 1, k, .05); this.scene.environmentIntensity = .75 * this.level; this.sun.intensity = 2.2 * this.level; }
}

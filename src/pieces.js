// Cover that is put together here from scanned surfaces and models: ruined walls, sandbags, tyres, and the training drone.
import * as THREE from "three";
import {mergeGeometries} from "three/addons/utils/BufferGeometryUtils.js";
import {RoundedBoxGeometry} from "three/addons/geometries/RoundedBoxGeometry.js";
const seeded = s => () => ((s = (s * 16807) % 2147483647) / 2147483647);
export const SURFACES = ["brick", "plaster", "concrete", "sack"], mats = {};
export async function loadSurfaces(done) {
  const loader = new THREE.TextureLoader();
  await Promise.all(SURFACES.map(async n => {
    const [map, normalMap, roughnessMap] = await Promise.all(["c", "n", "r"].map(k => loader.loadAsync(`models/${n}_${k}.webp`)));
    map.colorSpace = THREE.SRGBColorSpace; for (const t of [map, normalMap, roughnessMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; const k = n === "sack" ? 2 : 1 / 1.6; t.repeat.set(k, k); }
    mats[n] = new THREE.MeshStandardMaterial({map, normalMap, roughnessMap, normalScale: new THREE.Vector2(1.4, 1.4)}); mats[n].color.set({sack: 0xc2ad86, concrete: 0xaaa79f, plaster: 0xd8d2c8}[n] || 0xffffff); done();
  }));
}
/** Plain numbers out of a compressed model, with its node's position applied, so copies can be joined into one. */
function plain(mesh) {
  const g = new THREE.BufferGeometry(), s = mesh.geometry; mesh.updateWorldMatrix(true, false);
  for (const [n, k] of [["position", 3], ["normal", 3], ["uv", 2]]) { const a = s.attributes[n], out = new Float32Array(a.count * k); for (let i = 0; i < a.count; i++) { out[i * k] = a.getX(i); out[i * k + 1] = a.getY(i); if (k > 2) out[i * k + 2] = a.getZ(i); } g.setAttribute(n, new THREE.BufferAttribute(out, k)); }
  if (mesh.material.map && mesh.material.map.matrix) { const t = mesh.material.map; t.updateMatrix(); } g.setIndex(s.index.clone()); return g.applyMatrix4(mesh.matrixWorld);
}
const firstMesh = o => { let m; o.traverse(x => { if (!m && x.isMesh) m = x; }); return m; };
const M4 = (x, y, z, rx = 0, ry = 0, rz = 0, s = [1, 1, 1]) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(...s));

/** A standing piece of a wall. The broken top follows brick courses, or cracks freely for concrete with its steel showing. */
function wall([w, h, d], name, seed) {
  const r = seeded(seed), shape = new THREE.Shape(), b = .012, W = w / 2 - b, top = [], brick = name !== "concrete", sx = brick ? .11 : .07, sy = .072;
  let y = h - b; const low = h * .74, side = r() < .5 ? 1 : -1; for (let x = -W; x < W - 1e-6; x += sx * (brick ? 1 + Math.floor(r() * 3) : .6 + r() * 1.6)) {
    const u = (x / W * side + 1) / 2, limit = h - b - (u > .6 ? (u - .6) / .4 * (h - low) : 0); // one shoulder has fallen away
    y = brick ? Math.min(h - b, Math.max(low, limit - Math.floor(r() * 2.4) * sy)) : Math.min(h - b, Math.max(low, limit - r() * .07)); top.push([x, y]); }
  shape.moveTo(-W, 0); top.forEach(([x, t], i) => { if (brick && i) shape.lineTo(x, top[i - 1][1]); shape.lineTo(x, t); }); if (brick) shape.lineTo(W, top.at(-1)[1]); else shape.lineTo(W, low + r() * .05); shape.lineTo(W, 0); shape.closePath();
  const g = new THREE.Group(), body = new THREE.ExtrudeGeometry(shape, {depth: d - b * 2, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 1}); body.translate(0, b, -(d - b * 2) / 2); body.deleteAttribute("color");
  const bits = [body.index ? body.toNonIndexed() : body];
  for (let i = 0; i < 12; i++) { const s = .025 + r() * .045, k = (brick ? new THREE.BoxGeometry(s * 2.2, s, s * 1.1) : new THREE.DodecahedronGeometry(s, 0)), q = k.index ? k.toNonIndexed() : k; q.applyMatrix4(M4((r() - .5) * w * .95, s * .45, (r() < .5 ? -1 : 1) * (d / 2 + r() * .07), r() * .5, r() * 6, r() * .4)); bits.push(q); }
  const mesh = new THREE.Mesh(mergeGeometries(bits), mats[name]); g.add(mesh);
  if (!brick) { const steel = wall.steel ||= new THREE.MeshStandardMaterial({color: 0x6b3d26, roughness: .85, metalness: .5}), rods = []; for (let i = 0; i < 6; i++) { const x = (i / 5 - .5) * (w - .3), t = top.find(p => p[0] >= x)?.[1] ?? low; rods.push(new THREE.CylinderGeometry(.006, .006, .2 + r() * .1, 6).applyMatrix4(M4(x, Math.min(h - .05, t + .03), (i % 2 - .5) * d * .45, (r() - .5) * .7, 0, (r() - .5) * .9))); } g.add(new THREE.Mesh(mergeGeometries(rods), steel)); }
  return g;
}
function sandbags([w, h], models, seed) {
  const r = seeded(seed), bag = plain(firstMesh(models.bag)), rows = Math.round(h / .14), list = []; bag.computeBoundingBox(); const s = bag.boundingBox.getSize(new THREE.Vector3()), c = bag.boundingBox.getCenter(new THREE.Vector3()); bag.translate(-c.x, -bag.boundingBox.min.y, -c.z);
  for (let j = 0; j < rows; j++) { const n = j % 2 ? 2 : 3, L = .65, in0 = 1 - j / rows * .12; for (let i = 0; i < n; i++) list.push(bag.clone().applyMatrix4(M4((i - (n - 1) / 2) * L * .97, j * .14, (r() - .5) * .03, (r() - .5) * .05, Math.PI / 2 + (r() - .5) * .1, (r() - .5) * .07, [.47 / s.x * in0, .168 / s.y, L / s.z])));
    if (j % 2) for (const e of [-1, 1]) list.push(bag.clone().applyMatrix4(M4(e * L * 1.21, j * .14, 0, 0, (r() - .5) * .1, 0, [.3 / s.x, .165 / s.y, .46 / s.z]))); }
  return new THREE.Group().add(new THREE.Mesh(mergeGeometries(list), mats.sack));
}
function tyres([w, h], models, seed) {
  const r = seeded(seed), src = firstMesh(models.tyre), one = plain(src), list = [], rows = Math.round(h / .16); one.center().rotateX(Math.PI / 2);
  for (const e of [-1, 1]) for (let j = 0; j < rows; j++) list.push(one.clone().applyMatrix4(M4(e * .315 + (r() - .5) * .025, .08 + j * .16, (r() - .5) * .03, 0, r() * 6, 0)));
  return new THREE.Group().add(new THREE.Mesh(mergeGeometries(list), src.material));
}
export function make(name, size, models, variant) {
  if (name === "brickwall") return wall(size, variant % 2 ? "plaster" : "brick", 31 + variant * 17); if (name === "concretewall") return wall(size, "concrete", 57 + variant * 29);
  return name === "sandbags" ? sandbags(size, models, 9 + variant) : tyres(size, models, 5 + variant);
}

/** Quadcopter about 60 cm across, nose towards -Z. Parts sharing a material are joined. */
export function drone(color) {
  const g = new THREE.Group(), dark = [], steel = [], light = []; const put = (l, geo, ...m) => l.push((geo.index ? geo.toNonIndexed() : geo).applyMatrix4(M4(...m)));
  put(dark, new RoundedBoxGeometry(.17, .07, .28, 3, .03), 0, 0, 0); put(dark, new RoundedBoxGeometry(.12, .05, .17, 3, .022), 0, .045, .02); put(steel, new RoundedBoxGeometry(.09, .045, .12, 2, .012), 0, -.05, .05); // body, battery, magazine
  const hubs = []; for (const x of [-1, 1]) for (const z of [-1, 1]) { const a = Math.atan2(x, z); put(dark, new THREE.CylinderGeometry(.013, .019, .27, 10), x * .135, .012, z * .135, Math.PI / 2, 0, 0); dark.at(-1).applyMatrix4(new THREE.Matrix4().makeTranslation(-x * .135, 0, -z * .135)).applyMatrix4(new THREE.Matrix4().makeRotationY(a)).applyMatrix4(new THREE.Matrix4().makeTranslation(x * .135, 0, z * .135));
    put(steel, new THREE.CylinderGeometry(.024, .027, .05, 16), x * .225, .03, z * .225); put(dark, new THREE.CylinderGeometry(.01, .006, .1, 8), x * .225, -.045, z * .225); put(light, new THREE.SphereGeometry(.011, 10, 8), x * .225, -.002, z * .225 + .027); hubs.push([x * .225, .062, z * .225]); }
  put(steel, new THREE.CylinderGeometry(.011, .011, .2, 12), 0, -.052, -.13, Math.PI / 2); put(steel, new THREE.CylinderGeometry(.016, .016, .05, 12), 0, -.052, -.215, Math.PI / 2); // barrel
  put(dark, new THREE.SphereGeometry(.036, 20, 14), 0, -.012, -.15); put(light, new THREE.TorusGeometry(.021, .0035, 8, 24), 0, -.01, -.184);
  const m = drone.mats ||= {dark: new THREE.MeshPhysicalMaterial({color: 0x24282a, roughness: .55, metalness: .25, clearcoat: .35, clearcoatRoughness: .4}), steel: new THREE.MeshStandardMaterial({color: 0x8b8f92, roughness: .35, metalness: 1}), glass: new THREE.MeshPhysicalMaterial({color: 0x05070a, roughness: .05, clearcoat: 1}), blade: new THREE.MeshStandardMaterial({color: 0x15181a, roughness: .5}), disc: new THREE.MeshBasicMaterial({color: 0x20252a, transparent: true, opacity: .16, depthWrite: false, side: THREE.DoubleSide})};
  const shell = new THREE.Group(); for (const [l, mat] of [[dark, m.dark], [steel, m.steel], [light, new THREE.MeshBasicMaterial({color, toneMapped: false})]]) { const x = new THREE.Mesh(mergeGeometries(l), mat); x.castShadow = mat !== light; shell.add(x); }
  const lens = new THREE.Mesh(new THREE.SphereGeometry(.018, 16, 12), m.glass); lens.position.set(0, -.01, -.176); shell.add(lens);
  const blade = new THREE.BoxGeometry(.2, .003, .016), disc = new THREE.CircleGeometry(.105, 28).rotateX(-Math.PI / 2); g.userData.rotors = hubs.map(h => { const r = new THREE.Group(); r.position.set(...h); r.add(new THREE.Mesh(blade, m.blade), new THREE.Mesh(disc, m.disc)); shell.add(r); return r; });
  shell.scale.setScalar(1.15); g.add(shell); g.userData.shell = shell; return g;
}

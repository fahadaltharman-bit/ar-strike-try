import * as THREE from "three";
import {WEAPONS, KINDS, TARGET, XP, xpFor, levelFor, Gun, generate, propDistance, rayProp, contains, edgeDistance, area, BarrierRule, Solo} from "./core.js";
import {World, loadAssets} from "./world.js";
import * as sound from "./sound.js";

const $ = id => document.getElementById(id), SIM = new URLSearchParams(location.search).has("sim");
const EYE = 1.35; // how high a standing person holds the phone; sets the scale of the room
let world, state = "menu", ready = false, running = false, tracking = "wait", trackLost = 0, time = 0;
let tilted = 0, nudged = false, tiltShown = false;
let corners = [], map, match, rule, guns, current = 0, outside = false, near = "clear", stats;
const hold = {fire: false, aim: false};
const store = {get xp() { try { return +localStorage.xp || 0; } catch { return 0; } }, set xp(v) { try { localStorage.xp = v; } catch { /* private tab */ } }};
let xp = store.xp;

function go(s) {
  state = s; document.body.className = "s-" + s; hold.fire = hold.aim = false; $("aim").classList.remove("on");
  if (world) { world.reticle.visible = false; world.marks.visible = s === "mark"; }
  setAlert(""); clearToast();
}
let toastFor = 0;
const clearToast = () => { toastFor = 0; $("toast").classList.remove("on"); };
const toast = (t, s = 2) => { $("toast").textContent = t; $("toast").classList.add("on"); toastFor = s; };
let alertNow;
function setAlert(kind, text = "") {
  const key = kind + text; if (key === alertNow) return; alertNow = key;
  $("alert").className = kind; $("alert").innerHTML = ""; const s = document.createElement("span"); s.textContent = text; $("alert").append(s);
}
function fail(title, text) { $("errTitle").textContent = title; $("errText").textContent = text; go("error"); }

// ---- marking the free floor ----
function startMark() {
  corners = []; map = match = null; world.clearMap(); world.showGun(-1); world.carry && (world.gun = null);
  go("mark"); refreshMark();
}
function refreshMark() {
  const n = corners.length;
  $("undo").disabled = !n; $("done").disabled = n < 3;
  $("corner").disabled = tracking === "wait";
  $("markText").textContent = tiltShown ? "الجوال مايل: امسكه بالطول، أو فك قفل الدوران إذا تبي تلعب بالعرض." : tracking === "wait" ? "وقف، وامسك الجوال عند صدرك، ووجّهه للأرض، وحرّكه بشويش يمين ويسار."
    : n === 0 ? "وجّه الدائرة على زاوية من المساحة الفاضية، واضغط «حط زاوية»."
    : n < 3 ? `امش للزاوية اللي بعدها (${n} من 3 على الأقل). خلّ الخط بعيد عن الجدار والأثاث.`
    : `${area(corners).toFixed(1)} متر مربع. حط زوايا زيادة، أو اضغط «ابنِ الساحة».`;
}
function addCorner() {
  const p = world.floorPoint(); if (!p) return toast("وجّه الجوال للأرض أكثر");
  if (corners.some(c => Math.hypot(c[0] - p[0], c[1] - p[1]) < .4)) return toast("ابعد عن الزاوية السابقة");
  corners.push(p); sound.play("mark"); refreshMark();
}
function buildMap() {
  const r = generate(corners);
  if (r.problem) return toast(r.problem === "small" ? `المساحة صغيرة: أطول مسافة ${r.longest.toFixed(1)} متر، ونحتاج مترين` : r.problem === "shape" ? "الخطوط متقاطعة. تراجع وامش على الزوايا بالترتيب" : "المساحة مقطوعة من النص. وسّعها", 3.5);
  map = r.map; world.build(map); startMatch();
}

// ---- match ----
function startMatch() {
  rule = new BarrierRule(); guns = WEAPONS.map(w => new Gun(w)); stats = {shots: 0, hits: 0, xp: 0};
  world.carry(false, map.bases[1]);
  match = new Solo(map, onMatch); outside = false; go("play"); pickGun(unlocked(current) ? current : 0);
  toast("روح لقاعدتك الزرقاء", 3);
}
const unlocked = i => $("all").checked || levelFor(xp) >= WEAPONS[i].level;
function pickGun(i) { current = i; guns[i].left = 0; world.showGun(i); hud(); }
function swap() {
  for (let k = 1; k < 4; k++) { const i = (current + k) % 3; if (unlocked(i)) { if (i === current) break; sound.play("empty"); return pickGun(i); } }
  const w = WEAPONS.find((_, i) => !unlocked(i)); if (w) toast(`${w.name} يفتح عند مستوى ${w.level}`);
}
function gain(n) {
  const before = levelFor(xp); xp += n; stats.xp += n; store.xp = xp;
  const now = levelFor(xp); if (now === before) return;
  sound.play("level"); const w = WEAPONS.find(x => x.level > before && x.level <= now);
  toast(w ? `مستوى ${now}: فتحت ${w.name}` : `مستوى ${now}`, 2.5);
}
function onMatch(e) {
  const m = match;
  if (e === "go") { sound.play("go"); toast("ابدأ! خذ العلم الأحمر", 2); }
  if (e === "taken") { sound.play("taken"); world.carry(true); toast("العلم معك. ارجع لقاعدتك الزرقاء", 2.5); }
  if (e === "capture") { sound.play("capture"); world.carry(false, map.bases[1]); gain(XP.capture); toast(`نقطة! ${m.score} من 3`, 2); }
  if (e === "dead") { clearToast(); sound.play("dead"); navigator.vibrate?.(300); world.carry(false, map.bases[1]); }
  if (e === "back") { sound.play("go"); guns.forEach(g => g.refill()); rule = new BarrierRule(); toast("رجعت للعب", 1.5); }
  if (e === "round") { world.carry(false, map.bases[1]); guns.forEach(g => g.refill()); toast(`الجولة ${m.round}`, 2); }
  if (e === "end" || e === "over") {
    world.carry(false, map.bases[1]); sound.play(m.won ? "capture" : "dead");
    if (m.won) gain(XP.round);
    if (e === "end") return toast(m.won ? "كسبت الجولة" : "خلص الوقت وخسرت الجولة", 4);
    if (m.won) gain(XP.match);
    $("resTitle").textContent = m.won ? "كسبت المباراة" : "خسرت المباراة";
    $("resText").textContent = `الجولات ${m.rounds[0]} - ${m.rounds[1]}، الأعلام ${m.caps}، الأهداف ${m.targets}، الدقة ${stats.shots ? Math.round(stats.hits / stats.shots * 100) : 0}%، وكسبت ${stats.xp} XP.`;
    go("result");
  }
}

const tmp = {p: new THREE.Vector3(), d: new THREE.Vector3(), u: new THREE.Vector3()};
/** The phone is held in front, so the body stands a little behind it. */
function body() {
  const {p, d, u} = tmp; world.camera.getWorldPosition(p); world.camera.getWorldDirection(d);
  let x = d.x, z = d.z;
  if (x * x + z * z < .04) { u.set(0, 1, 0).applyQuaternion(world.camera.quaternion); const s = d.y < 0 ? 1 : -1; x = u.x * s; z = u.z * s; }
  const l = Math.hypot(x, z) || 1; return [p.x - x / l * .35, p.z - z / l * .35];
}

function shoot() {
  const w = WEAPONS[current], cam = world.camera, spread = (hold.aim ? w.aim : w.hip) * Math.PI / 180;
  const o = cam.getWorldPosition(new THREE.Vector3()), r = Math.sqrt(Math.random()) * Math.tan(spread), a = Math.random() * 6.283;
  const d = new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, -1).normalize().applyQuaternion(cam.quaternion);
  let reach = d.y < 0 ? -o.y / d.y : 20, hit = null; reach = Math.min(reach, 20); const solid = reach < 20;
  for (const p of map.props) { if (!world.standing(p)) continue; const t = rayProp(p, o.toArray(), d.toArray()); if (t < reach) { reach = t; hit = p; } }
  world.fire(w.recoil); sound.play("shot" + current); stats.shots++;
  cam.updateMatrixWorld();
  world.shotEffect(world.muzzleWorld(), o.clone().addScaledVector(d, reach), hit || solid);
  if (hit?.kind !== TARGET) return;
  stats.hits++; sound.play("hit", .5); $("hitmark").classList.remove("on"); void $("hitmark").offsetWidth; $("hitmark").classList.add("on");
  if (world.hitBarrel(hit, w.damage)) { sound.play("boom", .6); match.targets++; gain(XP.target); }
}

function hud() {
  if (!match) return;
  const g = guns[current], l = levelFor(xp), set = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
  set("caps", `${match.score}/3`); set("clock", `${Math.floor(Math.ceil(match.time) / 60)}:${String(Math.ceil(match.time) % 60).padStart(2, "0")}`);
  set("round", `${match.rounds[0]} - ${match.rounds[1]}`);
  set("gunName", g.s.name); set("ammo", g.reloading ? "···" : `${g.ammo}/${g.s.mag}`); set("level", `LV ${l}`);
  $("xpbar").style.width = (xp - xpFor(l)) / (xpFor(l + 1) - xpFor(l)) * 100 + "%";
  $("cross").style.setProperty("--g", (hold.aim ? 4 : 6 + g.s.hip * 4) + "px");
  const m = match;
  set("goal", m.phase === "countdown" ? `تبدأ بعد ${Math.ceil(m.time)}` : m.phase === "break" ? `الجولة الجاية بعد ${Math.ceil(m.time)}` : !m.alive ? "ارجع لقاعدتك الزرقاء" : m.flag.state === "carried" ? "وصّل العلم لقاعدتك الزرقاء" : "خذ العلم الأحمر");
}

function play(dt) {
  const at = body(), cam = tmp.p, phone = [cam.x, cam.z], active = match.phase === "play";
  // Poor tracking must never eliminate anyone.
  if (tracking === "lost") { trackLost += dt; if (trackLost > .6) setAlert("near", "ضاع التتبع. وقف ووجّه الجوال للأرض بشويش"); world.animateGun(dt, time, false, 0, true); return; }
  trackLost = 0;
  const before = Math.ceil(match.time), phase = match.phase; match.tick(dt, at);
  if (state !== "play") return;
  if (phase === "countdown" && match.phase === phase && Math.ceil(match.time) < before && match.time < 3.1) sound.play("beep");

  const covers = map.props.filter(p => KINDS[p.kind].cover), dist = q => Math.min(...covers.map(p => propDistance(p, q)), Infinity);
  const was = near; near = rule.tick(dist(phone), dist(at), dt);
  if (near === "out" && active) match.kill();
  if (near === "near" && was === "clear") { sound.play("near", .6); navigator.vibrate?.(60); }
  const out = !contains(map.boundary, phone) && edgeDistance(map.boundary, phone) > .25;
  if (!match.alive) setAlert("dead", dist(at) <= 0 ? "دخلت الحاجز ومتّ. اطلع منه وارجع لقاعدتك" : `متّ. ارجع لقاعدتك الزرقاء${match.wait < 3 ? " وانتظر " + Math.max(1, Math.ceil(match.wait)) : ""}`);
  else if (out) setAlert("near", "طلعت من المساحة. ارجع وانتبه للي حولك");
  else if (near !== "clear") setAlert("near", "قريب من الحاجز! لا تدخله");
  else setAlert("");
  if (out && !outside) sound.play("near", .6); outside = out;

  const g = guns[current], can = match.alive && phase !== "break", dry = g.ammo === 0 && !g.reloading, r = g.reloading;
  if (can && g.tick(hold.fire, dt)) shoot();
  if (!r && g.reloading) sound.play(dry ? "reload" : "reload", .7);
  world.animateGun(dt, time, hold.aim, g.progress, !can);
  hud();
}

/** One frame, whoever drives the camera. */
function frame(dt) {
  dt = Math.min(dt, .1); time += dt;
  if (toastFor > 0 && (toastFor -= dt) <= 0) $("toast").classList.remove("on");
  if (state === "mark") {
    // On its side: either the phone's rotation is locked, or the engine missed the turn while starting.
    const side = tracking === "ok" && Math.abs(world.camera.matrixWorld.elements[1]) > .7; tilted = side ? tilted + dt : 0;
    if (tilted > 1 && !nudged) { nudged = true; dispatchEvent(new Event("orientationchange")); if (!corners.length) window.XR8?.XrController.recenter(); }
    if ((tilted > 2.5) !== tiltShown) { tiltShown = !tiltShown; refreshMark(); }
    const p = tracking === "ok" && world.floorPoint(); world.reticle.visible = !!p;
    if (p) world.reticle.position.set(p[0], .006, p[1]);
    world.drawMarks(corners, p);
  }
  if (state === "play") play(dt);
  world.tick(dt, time);
}

// ---- real phone: 8th Wall engine reads the camera and moves the three.js camera ----
const script = src => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.async = true; s.dataset.preloadChunks = "slam"; s.onload = ok; s.onerror = no; document.head.append(s); });
async function loadEngine() {
  window.THREE = {...THREE};
  const up = window.XR8 ? null : new Promise(r => addEventListener("xrloaded", r, {once: true}));
  await script("xr/xr.js"); if (!window.XR8) await up;
  await XR8.loadChunk("slam");
}
let started = false;
function fitCanvas() {
  const c = $("view"), k = Math.min(devicePixelRatio || 1, 2), w = Math.round(innerWidth * k), h = Math.round(innerHeight * k);
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
}
function runEngine() {
  let last = 0;
  fitCanvas();
  // iPhones report the new size a moment after the turn.
  for (const e of ["resize", "orientationchange"]) addEventListener(e, () => { fitCanvas(); setTimeout(fitCanvas, 300); setTimeout(fitCanvas, 900); });
  XR8.XrController.configure({enableLighting: true, disableWorldTracking: false, scale: "responsive"});
  XR8.addCameraPipelineModules([
    XR8.GlTextureRenderer.pipelineModule(), XR8.Threejs.pipelineModule(), XR8.XrController.pipelineModule(),
    {
      name: "arstrike",
      onStart() {
        const {scene, camera, renderer} = XR8.Threejs.xrScene();
        camera.position.set(0, EYE, 0); world = new World(scene, camera, renderer);
        XR8.XrController.updateCameraProjectionMatrix({origin: camera.position, facing: camera.quaternion});
        running = started = true; startMark();
      },
      onUpdate({processCpuResult}) {
        const r = processCpuResult.reality; if (!world || !r) return;
        const was = tracking;
        tracking = r.trackingStatus === "NORMAL" ? "ok" : r.trackingReason === "INITIALIZING" || tracking === "wait" ? "wait" : "lost";
        if (was !== tracking && state === "mark") refreshMark();
        if (r.lighting) world.light(r.lighting.exposure);
        const now = performance.now(); frame(last ? (now - last) / 1000 : .016); last = now;
      },
      onCameraStatusChange({status}) {
        if (status === "failed" && !started) fail("ما قدرنا نفتح الكاميرا", "اسمح بالكاميرا لهذا الموقع. في Safari: اضغط رمز الصفحة جنب العنوان، ثم إعدادات الموقع، ثم الكاميرا، واختر «سماح».");
      },
      onException(e) { console.error(e); if (!started) fail("ما اشتغل الواقع المعزز", "افتح الرابط من Safari في الآيفون (iOS 16.4 أو أحدث) أو Chrome في الأندرويد، واسمح بالكاميرا والحركة. الخطأ: " + (e?.message || e?.type || e)); },
    },
  ]);
  XR8.run({canvas: $("view"), allowedDevices: XR8.XrConfig.device().MOBILE});
}

// ---- computer test room (?sim): W A S D to walk, drag to look. Not the real thing. ----
function runSim() {
  const canvas = $("view"), renderer = new THREE.WebGLRenderer({canvas, antialias: true}), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, .01, 100);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); camera.rotation.order = "YXZ"; camera.position.set(0, EYE, 2);
  const size = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.fov = innerWidth > innerHeight ? 45 : 65; camera.updateProjectionMatrix(); }; size(); addEventListener("resize", size);
  const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"); g.fillStyle = "#8d7a63"; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? "40,30,20" : "200,180,150"},.12)`; g.fillRect(Math.random() * 256, Math.random() * 256, 40, 2); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5, 5);
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({map: t, toneMapped: false})));
  const walls = new THREE.Mesh(new THREE.BoxGeometry(10, 2.8, 10), new THREE.MeshBasicMaterial({color: 0xb9b6ad, side: THREE.BackSide, toneMapped: false})); walls.position.y = 1.39; scene.add(walls);
  world = new World(scene, camera, renderer); tracking = "ok"; running = true; startMark();
  const keys = {}; addEventListener("keydown", e => keys[e.code] = 1); addEventListener("keyup", e => keys[e.code] = 0);
  addEventListener("pointermove", e => { if (e.buttons && e.target === canvas || e.buttons && e.target.classList.contains("screen")) { camera.rotation.y -= e.movementX * .004; camera.rotation.x = Math.max(-1.5, Math.min(1.5, camera.rotation.x - e.movementY * .004)); } });
  const step = dt => {
    const f = (keys.KeyW || 0) - (keys.KeyS || 0), s = (keys.KeyD || 0) - (keys.KeyA || 0), y = camera.rotation.y;
    camera.position.x += (-Math.sin(y) * f + Math.cos(y) * s) * dt * 1.4; camera.position.z += (-Math.cos(y) * f - Math.sin(y) * s) * dt * 1.4;
    camera.updateMatrixWorld(); frame(dt); renderer.render(scene, camera);
  };
  let last = performance.now(), auto = true;
  renderer.setAnimationLoop(() => { const n = performance.now(); if (auto) step((n - last) / 1000); last = n; });
  window.sim = {step, camera, hold, world, get auto() { return auto; }, set auto(v) { auto = v; }, get s() { return {state, map, match, guns, current, xp, near, corners, tracking}; }, set tracking(v) { tracking = v; }, renderer};
}

async function begin() {
  sound.unlock(); // needs the tap
  $("start").disabled = true;
  try {
    // Both are asked within the tap itself; iPhones refuse later requests.
    const asks = SIM ? [] : [window.DeviceMotionEvent, window.DeviceOrientationEvent].filter(E => E?.requestPermission).map(E => E.requestPermission());
    if ((await Promise.all(asks)).some(a => a !== "granted"))
      return fail("نحتاج إذن الحركة", "سكّر الصفحة وافتحها من جديد، واضغط «سماح» لما يطلب الحركة والاتجاه.");
    navigator.wakeLock?.request("screen").catch(() => {});
    if (running) startMark(); else if (SIM) runSim(); else runEngine();
  } catch (e) { console.error(e); fail("صار خطأ", e.message || String(e)); }
  finally { $("start").disabled = false; }
}

// ---- controls ----
const tap = (id, fn) => $(id).addEventListener("click", fn);
const press = (id, on, off) => { const e = $(id); e.addEventListener("pointerdown", ev => { ev.preventDefault(); try { e.setPointerCapture(ev.pointerId); } catch { /* synthetic */ } on(); }); if (off) for (const n of ["pointerup", "pointercancel", "lostpointercapture"]) e.addEventListener(n, off); };
tap("start", begin); tap("corner", addCorner); tap("undo", () => { corners.pop(); refreshMark(); }); tap("done", buildMap);
press("fire", () => hold.fire = true, () => hold.fire = false);
press("aim", () => { hold.aim = !hold.aim; $("aim").classList.toggle("on", hold.aim); });
press("reload", () => { if (match?.alive && guns[current].reload()) sound.play("reload", .7); });
press("swap", () => { if (match?.alive) swap(); });
tap("pause", () => go("paused")); tap("resume", () => go("play"));
for (const id of ["remark", "remark2"]) tap(id, () => { world.carry(false, [0, 0]); startMark(); });
tap("quit", () => { world.carry(false, [0, 0]); world.clearMap(); world.showGun(-1); match = null; go("menu"); });
tap("again", startMatch); tap("retry", () => location.reload());
for (const e of ["gesturestart", "contextmenu", "dblclick"]) document.addEventListener(e, x => x.preventDefault());
document.addEventListener("visibilitychange", () => { if (document.hidden && state === "play") go("paused"); });

const phone = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
(async () => {
  try {
    if (!phone && !SIM) { $("start").textContent = "افتح الرابط من جوالك"; return; }
    await Promise.all([loadAssets(p => { $("start").textContent = `جاري التحميل ${Math.round(p * 100)}%`; }), SIM ? 0 : loadEngine()]);
    ready = true; $("start").disabled = false; $("start").textContent = "ابدأ";
  } catch (e) { console.error(e); fail("ما كمّل التحميل", "تأكد من الإنترنت وحاول مرة ثانية."); }
})();

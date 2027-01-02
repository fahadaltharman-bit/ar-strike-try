import * as THREE from "three";
import {BASE_R, MOST, WEAPONS, KINDS, TARGET, XP, xpFor, levelFor, Gun, generate, coverSize, propDistance, rayProp, contains, edgeDistance, area, dist, clearView, spread, BarrierRule, SAME, into, back, turnBy, match2, moveMap} from "./core.js";
import {MODES, LADDER, Match, modeOf, enemies, rayPlayer, shareTeams, MAX} from "./match.js";
import {World, loadAssets, colorOf} from "./world.js";
import {Room} from "./room.js";
import {Host, Guest, cleanCode} from "./net.js";
import {Scan, extent} from "./scan.js";
import * as saved from "./places.js";
import * as sound from "./sound.js";

const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search), SIM = Q.has("sim");
const all = (q, f) => document.querySelectorAll(q).forEach(f);
const EYE = 1.35; // how high a standing person holds the phone; sets the scale of the room
let world, state = "menu", ready = false, running = false, tracking = "wait", trackLost = 0, time = 0;
let side = 0, sideFor = 0; // which way the picture is turned while the phone's own rotation is locked
let step = "corners", room = new Room(), lift = 0, drift = 1, scanFor = 0, posture = "stand", occluders = true, eyeCal = 1;
const keep = (k, d) => ({get v() { try { return localStorage[k] ?? d; } catch { return d; } }, set v(x) { try { localStorage[k] = x; } catch { /* private tab */ } }});
const store = {xp: keep("xp", 0), cover: keep("cover2", "huge"), name: keep("name", ""), mode: keep("mode", "ctf"), bots: keep("bots", 2), count: keep("count", 0)};
let xp = +store.xp.v || 0;

// Who plays and what. role: "solo" (this phone alone), "host" (opened the room) or "guest".
let role = "solo", net = null, me = "me", people = [], S = null, M = null, session = 0;
const cfg = {mode: modeOf(store.mode.v).id, random: true, bots: 0, cover: store.cover.v, count: +store.count.v || 0, all: false};
let soloBots = +store.bots.v || 2;
// The floor everyone shares, and how this phone sees it.
let place = null, map = null, lmap = null, T = SAME, aligned = false, corners = [], photos = [], marks = [];
let rule, guns, current = 0, outside = false, near = "clear", stats, next = "play";
const hold = {fire: false, tap: 0, aim: false}, host = () => role !== "guest", mine = () => S?.players.find(p => p.id === me);

function go(s) {
  state = s; document.body.className = "s-" + s + (world ? " live" : ""); hold.fire = hold.aim = false; hold.tap = 0; $("aim").classList.remove("on");
  if (world) { world.reticle.visible = world.grid.visible = false; world.marks.visible = s === "mark" || s === "lobby"; }
  setAlert(""); clearToast(); if (s === "lobby") lobby();
}
let toastFor = 0, occludeIn = 0;
const clearToast = () => { toastFor = 0; $("toast").classList.remove("on"); };
const toast = (t, s = 2) => { $("toast").textContent = t; $("toast").classList.add("on"); toastFor = s; clearTimeout(toast.t); toast.t = setTimeout(() => { if (!running) clearToast(); }, s * 1000); };
let alertNow;
function setAlert(kind, text = "") {
  const key = kind + text; if (key === alertNow) return; alertNow = key;
  $("alert").className = kind; $("alert").innerHTML = ""; const s = document.createElement("span"); s.textContent = text; $("alert").append(s);
}
function fail(title, text) { $("errTitle").textContent = title; $("errText").textContent = text; go("error"); }
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const TEAMS = ["الأزرق", "الأحمر"], other = t => 1 - t, clean = n => String(n || "").replace(/[<>\n]/g, " ").trim().slice(0, 12);

// ---- finding the floor, drawing it, or finding a floor drawn before ----
const eyeHeight = () => (posture === "sit" ? .95 : EYE) * eyeCal;
/** The tracker keeps changing its mind about the floor, so follow it gently all the time. */
function followFloor(dt) {
  if (room.floor === null || step === "scan") return;
  room.playing = state === "play"; if (held()) return keepFloor(dt); fixing = false; offFor = 0; const before = world.k, goal = room.scale(eyeHeight(), world.k), most = world.k * .12 * dt, dk = goal - world.k;
  if (Math.abs(dk) > world.k * .015 && dt > 0) world.rescale(world.k + Math.sign(dk) * Math.min(Math.abs(dk), most));
  if ((drift *= world.k / before) > 1.15 || drift < .87) { room.cells.clear(); drift = 1; } // furniture was measured at the old size
  const d = room.floor + lift * world.k - world.root.position.y; if (Math.abs(d) > .012) world.nudge(d * Math.min(1, dt * 4));
}
/** Real furniture in floor metres: [x, z, height]. */
const furniture = () => room.furniture.map(([x, z, h]) => [(x - world.root.position.x) / world.k, (z - world.root.position.z) / world.k, h / world.k]);
let goalStep = "sweep", sweep = null, sweepIn = 0, sweepFor = 0, still = 0, widest = 0, found = null, turned = new Set(), pins = [];
/** Fresh points from the tracker: [x, y, z, confidence, id]. */
function learn(points, cam, dir) { room.add(points, cam); if (state === "mark" && sweep && (step === "scan" || step === "sweep")) { sweep.add(points, cam, dir); turned.add((Math.round(Math.atan2(dir[0], dir[2]) / (Math.PI / 6)) + 12) % 12); } }
/** Reads the floor filmed so far and paints it. Ends by itself once filming further adds nothing. */
function sweeping(dt) {
  if (tracking !== "ok") return; sweepFor += dt; still += dt; if ((sweepIn -= dt) > 0) return; sweepIn = .5;
  const r = sweep.read(room.floor, world.k), ox = world.root.position.x / world.k, oz = world.root.position.z / world.k, local = p => [p[0] - ox, p[1] - oz];
  found = {area: r.area, poly: r.poly?.map(local)}; world.paint(r.cells.map(local)); if (r.area > widest * 1.05 + .3) { widest = r.area; still = 0; }
  if (found.poly && r.area >= 6 && sweepFor > 7 && (still > (turned.size >= 9 ? 4 : 9) || sweepFor > 40)) return swept(); refreshMark();
}
function swept() { if (!found?.poly) return; corners = found.poly; step = "area"; sound.play("go"); refreshMark(); world.drawMarks(corners, null, true); }
const held = () => step === "area" || step.startsWith("pin") || aligned && !!place && state !== "mark";
let offFor = 0, fixing = false;
/** Once the floor is laid out, nothing on it moves. Only if the tracker has clearly lost the size or the floor for a while is it put right, in one go. */
function keepFloor(dt) {
  if (state === "mark") return; const dk = room.scale(eyeHeight(), world.k) - world.k, d = room.floor + lift * world.k - world.root.position.y;
  const wrong = Math.abs(dk) > world.k * .18 || Math.abs(d) > world.k * .13; offFor = wrong && tracking === "ok" ? offFor + dt : 0; if (offFor > 5) fixing = true; if (!fixing) return;
  if (Math.abs(dk) > world.k * .02) world.rescale(world.k + Math.sign(dk) * Math.min(Math.abs(dk), world.k * .6 * dt)); world.nudge(d * Math.min(1, dt * 6));
  if (Math.abs(dk) <= world.k * .02 && Math.abs(d) < .015) { fixing = false; offFor = 0; room.cells.clear(); }
}
/** what: "sweep" films a new floor, "corners" draws one by hand, "ref0" finds a known one again. */
function startMark(what) {
  goalStep = what; corners = []; photos = []; marks = []; pins = []; world.paint([]);
  sweep = what === "sweep" ? new Scan() : null; sweepIn = sweepFor = still = widest = 0; found = null; turned.clear();
  if (what === "sweep" || what === "corners") { aligned = false; world.clearMap(); world.showGun(-1); eyeCal = 1; }
  // Once the floor is known in this visit it stays known; only the first time needs a scan.
  if (room.floor === null || step === "scan") { world.setFloor(0, 1); step = "scan"; scanFor = 0; lift = 0; drift = 1; room.recent = []; room.eyes = []; room.steady = 0; } else step = what;
  go("mark"); refreshMark();
}
function scanned() {
  world.setFloor(room.floor, Math.min(2.6, Math.max(.45, room.eye / eyeHeight()))); step = goalStep; sound.play("go"); refreshMark(); if (step !== "sweep") toast("لقينا الأرض. الشبكة لازم تكون لاصقة فيها", 3);
}
const refPoints = () => place.refs || saved.refs(place.corners).map(i => place.corners[i]);
function refreshMark() {
  if (step === "sweep" || step === "area" || step.startsWith("pin") || step === "scan" && sweep) return sweepMark();
  const n = corners.length, floor = step === "scan", ref = step.startsWith("ref"), check = step === "check";
  $("undo").textContent = floor ? "تخطّ" : check ? "أعد الضبط" : ref ? "رجوع" : "تراجع"; $("corner").hidden = floor; $("done").hidden = floor || ref || check; $("undo").hidden = floor && scanFor < 12;
  $("corner").textContent = check ? "مضبوطة" : ref ? "هذي النقطة" : "حط زاوية"; $("undo").disabled = floor ? tracking === "wait" : ref || check ? false : !n; $("done").disabled = n < 3;
  $("corner").disabled = tracking === "wait"; $("guide").hidden = !ref; if (ref) drawPlan(step === "ref0" ? 0 : 1);
  $("markText").textContent = tracking === "wait" ? "وقف، وامسك الجوال عند صدرك، ووجّهه للأرض، وحرّكه بشويش يمين ويسار."
    : floor ? scanFor < 8 ? "نبحث عن الأرض… وجّه الجوال للأرض وامش خطوتين يمين ويسار بشويش." : "ما لقيناها للحين. ابعد عن الكرسي، ووجّه الجوال على أرض فيها نقشة أو سجادة."
    : step === "ref0" ? "وجّه الدائرة على النقطة 1، واضغط «هذي النقطة»."
    : step === "ref1" ? "الحين امش للنقطة 2، ووجّه الدائرة عليها، واضغط «هذي النقطة»."
    : check ? "الخط الأصفر لازم يمشي على حدود الساحة الحقيقية. إذا مضبوط اضغط «مضبوطة»."
    : n === 0 ? "وجّه الدائرة على زاوية من المساحة الفاضية، واضغط «حط زاوية». اختر علامة واضحة عشان تلقاها مرة ثانية."
    : n < 3 ? `امش للزاوية اللي بعدها (${n} من 3 على الأقل). خلّ الخط بعيد عن الجدار والأثاث.`
    : `${area(corners).toFixed(1)} متر مربع. حط زوايا زيادة، أو اضغط «ابنِ الساحة».`;
}
function sweepMark() {
  const s = step === "scan", w = step === "sweep", a = step === "area", size = found?.poly ? extent(found.poly) : null, m = v => v.toFixed(1); $("guide").hidden = true;
  $("corner").hidden = s; $("corner").textContent = w ? "خلّصت المسح" : a ? "ابنِ الساحة" : "هذي العلامة"; $("corner").disabled = tracking === "wait" || w && !(found?.poly && found.area >= 3);
  $("done").hidden = !a; $("done").disabled = false; $("done").textContent = "ابنِ واحفظ المكان"; $("undo").hidden = s && scanFor < 12; $("undo").disabled = tracking === "wait"; $("undo").textContent = s || w ? "ارسم الزوايا بيدك" : a ? "كمّل المسح" : "رجوع";
  $("markText").textContent = tracking === "wait" ? "وقف، وامسك الجوال عند صدرك، ووجّهه للأرض، وحرّكه بشويش يمين ويسار."
    : s ? "صوّر الأرض قدامك وامش خطوتين بشويش. نتعرف على المكان…"
    : w ? `صوّر المكان كله: امش بشويش ولف حولك والجوال مايل للأرض. الأخضر انحسب${found?.area ? `: ${found.area.toFixed(0)} متر مربع` : ""}.`
    : a ? `مكانك ${m(size[0])} × ${m(size[1])} متر. اللعب داخل الخط الأصفر، وتأكد إنه ما يدخل في جدار أو أثاث.`
    : step === "pin0" ? "عشان نلقى المكان مرة ثانية: وجّه الدائرة على علامة ثابتة في الأرض، مثل زاوية جدار أو عمود." : "والحين وجّهها على علامة ثانية بعيدة عن الأولى.";
}
/** A small plan of the floor with the two numbered spots. */
function drawPlan(now) {
  const c = place.corners, xs = c.map(p => p[0]), zs = c.map(p => p[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), k = 76 / Math.max(Math.max(...xs) - x0, Math.max(...zs) - z0, .1), at = p => [(p[0] - x0) * k + 12, (p[1] - z0) * k + 12];
  $("plan").innerHTML = `<polygon points="${c.map(p => at(p).map(v => v.toFixed(1)).join()).join(" ")}"/>` + refPoints().map((p, i) => { const [x, y] = at(p); return `<circle class="${i === now ? "on" : ""}" cx="${x}" cy="${y}" r="9"/><text x="${x}" y="${y + 4}">${i + 1}</text>`; }).join("");
  const shot = place.photos?.[now]; $("photo").hidden = !shot; if (shot) $("photo").src = shot;
}
let snap = null; // asks the next drawn frame for a small picture
/** Called right after a frame is drawn, while its picture is still readable. */
function drawn(canvas) { if (!snap) return; const f = snap; snap = null; try { const c = el("canvas"), k = Math.min(canvas.width, canvas.height) * .8; c.width = c.height = 200; const g = c.getContext("2d"); g.translate(100, 100); g.rotate(-side * Math.PI / 2); g.drawImage(canvas, (canvas.width - k) / 2, (canvas.height - k) / 2, k, k, -100, -100, 200, 200); f(c.toDataURL("image/jpeg", .6)); } catch { /* only a picture */ } }
function addCorner() {
  if (step === "check") return placeReady(); if (step === "sweep") return swept(); if (step === "area") return finishArea();
  const p = world.floorPoint(); if (!p) return toast("وجّه الجوال للأرض أكثر");
  if (step.startsWith("pin")) {
    if (pins[0] && dist(pins[0], p) < 1.5) return toast("اختر علامة أبعد، متر ونص على الأقل"); const i = pins.length; pins.push(p); sound.play("mark");
    snap = url => { photos[i] = url; if (i) finishArea(); }; if (!i) { step = "pin1"; refreshMark(); } return;
  }
  if (step.startsWith("ref")) {
    const g = world.root.localToWorld(new THREE.Vector3(p[0], 0, p[1])); marks.push(g); sound.play("mark"); if (step === "ref0") { step = "ref1"; return refreshMark(); }
    return lineUp();
  }
  if (corners.some(c => dist(c, p) < .4)) return toast("ابعد عن الزاوية السابقة");
  const i = corners.length; corners.push(p); snap = url => { photos[i] = url; }; sound.play("mark"); refreshMark();
}
function lineUp() {
  const [a, b] = refPoints(), local = v => { const q = world.root.worldToLocal(v.clone()); return [q.x, q.z]; }, r = match2(a, b, local(marks[0]), local(marks[1])), ratio = 1 / r.ratio;
  const retry = t => { marks = []; step = "ref0"; refreshMark(); toast(t, 3.5); };
  if (!(ratio > .68 && ratio < 1.47)) return retry("المسافة بين النقطتين ما تطابق الساحة. تأكد من النقطتين وحاول مرة ثانية");
  // Same two spots, so their distance also corrects this phone's sense of size.
  eyeCal = Math.min(1.6, Math.max(.6, eyeCal * ratio)); world.setFloor(world.root.position.y, world.k / ratio); room.cells.clear();
  T = match2(a, b, local(marks[0]), local(marks[1])); step = "check"; sound.play("go"); refreshMark(); world.drawMarks(place.corners.map(p => into(T, p)), null, true, refPoints().map(p => into(T, p)));
}
function undo() {
  if (sweep) {
    if (step === "area") { step = "sweep"; still = 0; sweepFor = 0; return refreshMark(); } if (step.startsWith("pin")) { pins = []; photos = []; step = "area"; return refreshMark(); }
    sweep = null; goalStep = "corners"; world.paint([]); world.drawMarks([]); if (step !== "scan") { step = "corners"; return refreshMark(); }
  }
  if (step === "scan") { step = goalStep; world.setFloor(0, EYE / eyeHeight()); } else if (step === "check") { marks = []; step = "ref0"; world.drawMarks([]); }
  else if (step.startsWith("ref")) { if (marks.length) { marks = []; step = "ref0"; } else return leaveMark(); } else { corners.pop(); photos.pop(); }
  refreshMark();
}
function leaveMark() { if (S && next === "play") return go("play"); if (role === "solo") quit(); else go("lobby"); }
const problemOf = r => r.problem === "small" ? `المساحة صغيرة: أطول مسافة ${r.longest.toFixed(1)} متر، ونحتاج مترين` : r.problem === "shape" ? "الخطوط متقاطعة. تراجع وامش على الزوايا بالترتيب" : "المساحة مقطوعة من النص. وسّعها";
/** Floor found by filming. With two marks it can be found again another day. */
function finishArea() {
  const r = generate(corners, 1, Math.random, {covers: false}); if (r.problem) { step = "sweep"; still = 0; refreshMark(); return toast(problemOf(r), 3.5); }
  T = SAME; world.paint([]); sweep = null; place = {id: String(Date.now()), name: `مكان ${area(corners).toFixed(0)} متر`, corners, scanned: true};
  if (pins.length === 2) { place.refs = pins; if (photos[0] && photos[1]) place.photos = photos.slice(0, 2); if (saved.keep(place)) toast("انحفظ المكان", 2.5); } placeReady(true);
}
/** New floor drawn on this phone. */
function finishCorners() {
  if (step === "area") { step = "pin0"; pins = []; photos = []; return refreshMark(); }
  const r = generate(corners, 1, Math.random, {covers: false}); if (r.problem) return toast(problemOf(r), 3.5);
  T = SAME; const two = saved.refs(corners); place = {id: String(Date.now()), name: `ساحة ${area(corners).toFixed(0)} متر`, corners, photos: two.map(i => photos[i]).every(Boolean) ? two.map(i => photos[i]) : undefined};
  const old = saved.places().length; if (saved.keep(place)) toast(old ? "انحفظ المكان" : "انحفظ المكان. المرة الجاية ما تحتاج ترسمه", 3); placeReady(true);
}
function placeReady(fresh) {
  aligned = true;
  if (S && next === "play") { lmap = moveMap(T, map); world.build(lmap); arena(); return go("play"); } // came from the pause screen
  if (role === "guest") { net.send({k: "ready", v: true}); return go("lobby"); }
  place.blocked = furniture().filter(f => contains(place.corners.map(p => into(T, p)), f)).map(f => back(T, [f[0], f[1]]));
  if (!newMap()) return; if (!fresh && place.photos) saved.keep(place);
  if (role === "solo") return prepare(); go("lobby"); net.send(floorMessage()); for (const p of people) if (p.id !== me) p.ready = false; sendLobby();
}
const coverOptions = () => ({covers: cfg.cover !== "off", level: {huge: 2, big: 1}[cfg.cover] || 0, count: cfg.count});
function newMap(extra = {}) {
  let r = generate(place.corners, 3, Math.random, {...coverOptions(), blocked: place.blocked || [], ...extra}), full = false;
  if (r.problem && place.blocked?.length) { r = generate(place.corners, 3, Math.random, {...coverOptions(), ...extra}); full = true; }
  if (r.problem) { toast("ما قدرنا نبني الساحة. ارسمها من جديد", 3.5); return false; }
  map = r.map; map.level = r.level; if (cfg.count && r.total < r.wanted && cfg.cover !== "off") setTimeout(() => toast(`المكان ياخذ ${r.total} بس، عشان يبقى طريق تمشي فيه`, 3.5), 60); coverSize(r.level); lmap = moveMap(T, map);
  if (full || (place.blocked || []).length > 6) setTimeout(() => toast("فيه أثاث داخل الساحة. انتبه له، والأفضل تشيله", 4), 50); return true;
}
const floorMessage = () => ({k: "floor", corners: place.corners, refs: place.refs});

function showPlaces() {
  const box = $("placeList"); box.innerHTML = "";
  const row = (title, sub, fn, tools) => { const r = el("div", "place"), b = el("button"); b.append(el("b", "", title), el("span", "", sub)); b.onclick = fn; r.append(b, ...(tools || [])); box.append(r); };
  if (place && aligned && running) row("نفس الساحة الحالية", "بدون أي تجهيز", () => placeReady());
  for (const p of saved.places()) { if (place && aligned && p.id === place.id) continue;
    const x = el("button", "tool", "حذف"), e = el("button", "tool", "سمِّ"); x.onclick = () => { saved.forget(p.id); showPlaces(); }; e.onclick = () => { const n = clean(prompt("اسم المكان", p.name)); if (n) { saved.rename(p.id, n); showPlaces(); } };
    row(p.name, `${area(p.corners).toFixed(0)} متر مربع، ${saved.ago(p.at)}. توجّه على نقطتين بس`, () => { place = p; aligned = false; withCamera(() => startMark("ref0")); }, [e, x]); }
  if (!box.children.length) return withCamera(() => startMark("sweep")); go("places");
}

// ---- rooms ----
const link = () => { const u = new URL(location.href); u.hash = ""; u.search = ""; for (const k of ["sim", "peer"]) if (Q.has(k)) u.searchParams.set(k, Q.get(k)); u.searchParams.set("room", net.code); return u.href; };
function named() { const n = clean($("name").value); $("nameErr").hidden = !!n; if (!n) { $("name").focus(); return ""; } store.name.v = n; return n; }
async function openRoom() {
  const name = named(); if (!name) return; await grant(); busy("host", "نفتح الغرفة…");
  net = new Host({join() {}, message: fromGuest, leave(id) { const p = people.find(x => x.id === id); if (!p) return; people = people.filter(x => x !== p); notice(`${p.name} طلع`); M?.leave(id); sendLobby(); }});
  try { await net.open(); role = "host"; me = "host"; people = [{id: me, name, team: -1, ready: true}]; cfg.bots = 0; cfg.all = $("all").checked; go("lobby"); } catch (e) { net.close(); net = null; $("menuErr")?.remove(); toast(e.message, 4); }
  busy();
}
async function joinRoom(code) {
  const name = named(); if (!name) return; code = cleanCode(code); if (code.length !== 5) return toast("الرمز 5 خانات", 2.5); await grant(); busy(invite ? "enter" : "join", "ندخل الغرفة…");
  net = new Guest({message: fromHost, closed() { if (role !== "guest") return; M = S = null; fail("انقطع الاتصال بالغرفة", "يمكن صاحب الغرفة طلع أو قفل جواله. افتح الرابط مرة ثانية."); }});
  try { await net.join(code); role = "guest"; people = []; aligned = false; place = null; S = null; net.code = code; net.send({k: "hello", name}); go("lobby"); } catch (e) { net.close(); net = null; toast(e.message, 4); }
  busy();
}
const IDS = {start: "العب لحالك", host: "سوّ غرفة لأصحابك", join: "ادخل غرفة", enter: "ادخل الغرفة"};
function busy(id, text) { for (const k in IDS) { $(k).disabled = !!id || !ready; $(k).textContent = k === id ? text : IDS[k]; } }
function notice(t) { toast(t, 2.5); const e = el("p", "", t); $("feed").prepend(e); setTimeout(() => e.remove(), 5000); }
const sendLobby = () => { if (role === "host") { net.send({k: "lobby", people, cfg, placed: !!map, playing: !!M}); lobby(); } };
function fromGuest(id, d) {
  const p = people.find(x => x.id === id);
  if (d.k === "hello" && !p) {
    if (people.length >= MAX) { net.send({k: "full"}, id); return setTimeout(() => net.kick(id), 500); }
    let name = clean(d.name) || "لاعب", n = 2; while (people.some(x => x.name === name)) name = `${clean(d.name).slice(0, 10)} ${n++}`;
    people.push({id, name, team: -1, ready: false}); net.send({k: "you", id}, id); if (place && map) net.send(floorMessage(), id); sound.play("mark"); notice(`${name} دخل الغرفة`); return sendLobby();
  }
  if (!p) return;
  if (d.k === "ready") { p.ready = !!d.v; sendLobby(); }
  if (d.k === "team" && !cfg.random && !M) { p.team = d.t === 1 ? 1 : 0; sendLobby(); }
  if (d.k === "pose") M?.pose(id, d.at, +d.y, +d.yaw, !!d.ok);
  if (d.k === "act") act.apply(id, d);
}
function fromHost(d) {
  if (d.k === "you") me = d.id;
  if (d.k === "full") { net.dead = true; role = "solo"; net.close(); net = null; fail("الغرفة ممتلية", `أكثر شي ${MAX} لاعبين.`); }
  if (d.k === "lobby") { const old = people; people = d.people; Object.assign(cfg, d.cfg); showCover(); cfg.placed = d.placed; cfg.playing = d.playing; if (S && S.phase !== "over" && !d.playing) { S = null; world?.clearMap(); world?.showGun(-1); go("lobby"); toast("صاحب الغرفة أنهى المباراة", 3); } if (old.length) for (const p of people) if (p.id !== me && !old.some(o => o.id === p.id)) notice(`${p.name} دخل الغرفة`); if (state === "lobby") lobby(); }
  if (d.k === "floor") { const same = place && JSON.stringify(place.corners) === JSON.stringify(d.corners); if (!same) { place = {corners: d.corners, refs: d.refs}; aligned = false; } else if (aligned) net.send({k: "ready", v: true}); if (state === "lobby") lobby(); }
  if (d.k === "start") { S = d.s; map = d.map; coverSize(map.level); if (aligned) enterMatch(); }
  if (d.k === "map") { map = d.map; coverSize(map.level); if (aligned && S) { lmap = moveMap(T, map); world.build(lmap); arena(); rule = new BarrierRule(); } }
  if (d.k === "snap" && S) { for (const p of d.s.players) { const o = S.players.find(x => x.id === p.id); p.from = o ? o.show || o.at : p.at; p.gap = 0; if (o) p.show = o.show; } S = d.s; }
  if (d.k === "ev") onEvent(d.e);
}
/** Drawn again after every change in the room. */
function lobby() {
  const H = role === "host", teams = modeOf(cfg.mode).teams, you = people.find(p => p.id === me); document.body.classList.toggle("guest", !H);
  $("lobbyCode").textContent = net?.code || ""; const box = $("people"); box.innerHTML = "";
  for (const p of people) { const r = el("li"); r.append(el("b", teams && !cfg.random && p.team >= 0 ? ["blue", "red"][p.team] : "", p.name + (p.id === me ? " (أنت)" : "")), el("span", "", p.id === "host" ? "صاحب الغرفة" : p.ready ? "جاهز" : cfg.placed || map && H ? "يضبط مكانه" : "دخل")); box.append(r); }
  $("teamRow").hidden = !H || !teams; $("pickRow").hidden = !teams || cfg.random; $("hostRows").hidden = !H; $("begin").hidden = !H;
  all("[data-team]", b => b.setAttribute("aria-pressed", you?.team === +b.dataset.team)); all("[data-random]", b => b.setAttribute("aria-pressed", cfg.random === (b.dataset.random === "1"))); all("[data-fill]", b => b.setAttribute("aria-pressed", cfg.bots === +b.dataset.fill));
  showMode(); $("lobbyMode").textContent = (H ? "" : modeOf(cfg.mode).name + ": ") + modeOf(cfg.mode).hint + (teams && cfg.random ? " الفرق تتوزع عشوائي لما تبدأ المباراة." : "");
  const late = people.filter(p => !p.ready), alone = people.length + cfg.bots < 2;
  $("place").hidden = H ? false : !place; $("place").textContent = H ? map ? "غيّر الساحة" : "جهّز الساحة" : aligned ? "أعد ضبط مكاني" : "اضبط مكانك على الساحة"; $("place").className = H ? map ? "" : "main" : aligned ? "" : "main";
  $("begin").disabled = !map || !!late.length || alone;
  $("lobbyWait").textContent = H ? !map ? "جهّز الساحة أول، وبعدها كل واحد يضبط جواله عليها." : alone ? "ننتظر أصحابك، أو أضف درونات." : late.length ? `ننتظر: ${late.map(p => p.name).join("، ")}` : "الكل جاهز." : !place ? "ننتظر صاحب الغرفة يجهّز الساحة. خلك واقف معه في نفس المكان." : !aligned ? "خلّ صاحب الغرفة يوريك النقطة 1 والنقطة 2 على الأرض." : cfg.playing ? "فيه مباراة شغّالة. تدخل مع الجاية." : "جاهز. ننتظر صاحب الغرفة يبدأ.";
  if (world && place && aligned) world.drawMarks(place.corners.map(p => into(T, p)), null, true, refPoints().map(p => into(T, p)));
}
function showMode() { all("[data-mode]", b => b.setAttribute("aria-pressed", b.dataset.mode === cfg.mode)); $("modeHint").textContent = $("modeHint3").textContent = modeOf(cfg.mode).hint; }
function setMode(id) { if (M && role !== "solo") return; cfg.mode = store.mode.v = id; showMode(); sendLobby(); }
function setCover(v) { cfg.cover = store.cover.v = v; remap(); }
/** n: 0 lets the floor's size decide. */
function setCount(n) { cfg.count = store.count.v = n; remap(); if (n && map && place && standing() < n) { cfg.count = store.count.v = standing(); showCover(); sendLobby(); } }
const standing = () => map ? map.props.length : 0;
function showCover() {
  all("[data-cover]", b => b.setAttribute("aria-pressed", b.dataset.cover === cfg.cover)); all(".count", r => r.hidden = cfg.cover === "off");
  all("[data-count=auto]", b => b.setAttribute("aria-pressed", !cfg.count)); all(".count output", o => o.textContent = cfg.count || (map ? standing() : "–"));
}
/** New pieces after a change of size or number. */
function remap() {
  rebuild(); showCover();
}
function rebuild() {
  if (!host() || !map || !place) return;
  if (!M) { newMap(); if (state === "paused") world.build(lmap); return sendLobby(); }
  // Mid-match: same starts and objectives, new pieces, never on top of anyone.
  if (!newMap({bases: map.bases, clear: [...S.players.map(p => p.home), ...S.zones.map(z => z.at), ...(S.crate ? [S.crate.at] : []), ...S.players.filter(p => p.at[0] < 900).map(p => p.at)]})) return;
  M.setMap(map); net?.send({k: "map", map}); world.build(lmap); arena(); rule = new BarrierRule();
}

// ---- settings: before a match (alone) and during one ----
function sheet(before) {
  const h = host(); $("pausedTitle").textContent = before ? "جاهز؟ عدّل اللي تبيه" : role === "solo" ? "اللعبة موقّفة" : "الإعدادات"; $("resume").textContent = before ? "ابدأ اللعب" : "كمّل اللعب";
  $("pausedNote").textContent = before || role === "solo" ? "" : h ? "المباراة مستمرة عند الباقين، والتغيير يوصل للكل." : "المباراة مستمرة عند الباقين.";
  for (const id of ["modes3", "modeHint3", "botRow", "other"]) $(id).hidden = !before; for (const id of ["realign", "fix", "quit"]) $(id).hidden = before; $("redo").hidden = before || role !== "solo"; $("allRow").hidden = !h; $("all2").checked = cfg.all;
  go("paused"); document.body.classList.toggle("guest", !h); document.body.classList.toggle("before", before); showCover(); showMode();
}
/** Alone: the floor is ready and the pieces stand on it, so changes show at once. */
function prepare() { S = M = null; role = "solo"; cfg.all = $("all").checked; world.showGun(-1); lmap = moveMap(T, map); world.build(lmap); sheet(true); }

// ---- match ----
function startMatch() {
  const M0 = modeOf(cfg.mode); if (role === "solo") { me = "me"; people = [{id: me, name: clean($("name").value) || "أنت", team: -1, ready: true}]; cfg.all = $("all").checked; cfg.bots = soloBots; cfg.random = true; }
  const list = shareTeams(people.map(p => ({...p})), cfg.random), n = [0, 1].map(t => list.filter(p => p.team === t).length);
  // Alone, every drone is an opponent. In a room they even out the teams.
  for (let i = 0; i < cfg.bots && list.length < MAX; i++) { const t = role === "solo" ? other(list[0].team) : n[0] <= n[1] ? 0 : 1; n[t]++; list.push({id: "d" + i, name: `درون ${i + 1}`, bot: true, team: t}); }
  if (role === "solo") { const at = back(T, body()), t = M0.teams ? list[0].team : 0; if (dist(at, map.bases[1 - t]) < dist(at, map.bases[t])) map = {...map, bases: [...map.bases].reverse()}; } // start at the nearer end
  M = new Match(map, cfg.mode, list, e => { if (M && /^(over|end|round)$/.test(e.k)) net?.send({k: "snap", s: brief(M.s)}); net?.send({k: "ev", e}); onEvent(e); }); S = M.s; session++;
  net?.send({k: "start", s: S, map}); enterMatch(); if (role === "host") sendLobby();
}
function enterMatch() {
  next = "play"; lmap = moveMap(T, map); rule = new BarrierRule(); guns = WEAPONS.map(w => new Gun(w)); stats = {shots: 0, hits: 0, xp: 0}; outside = false; $("feed").innerHTML = "";
  world.build(lmap); arena(); go("play"); outFor = 0; const p = mine(); pickGun(S.mode === "gun" ? LADDER[0] : unlocked(current) ? current : 0); world.warm();
  toast(modeOf(S.mode).teams ? `أنت مع ${TEAMS[p.team]}. روح لمنطقة بدايتك` : "روح لمنطقة بدايتك", 3.5);
}
/** Starts, flags and circles for the current mode, as this phone sees them. */
function arena() {
  const M0 = modeOf(S.mode), p = mine(), homes = M0.teams ? [0, 1].map(t => ({at: map.bases[t], color: colorOf(t, true)})) : S.players.map(q => ({at: q.home, color: colorOf(q.team, false), dim: q.id !== me}));
  world.arena({homes: homes.map(h => ({...h, at: into(T, h.at)})), flags: S.mode === "ctf", zones: S.zones.map(z => into(T, z.at)), mine: p && colorOf(p.team, M0.teams)});
}
const unlocked = i => cfg.all || levelFor(xp) >= WEAPONS[i].level;
function pickGun(i) { sound.cancel(); current = i; guns[i].left = 0; world.showGun(i); hud(); }
function swap() {
  if (S.mode === "gun") return toast("السلاح يتغير مع كل إقصاء");
  for (let k = 1; k < 4; k++) { const i = (current + k) % 3; if (unlocked(i)) { if (i === current) break; pickGun(i); sound.play("rack", .7); return; } }
  const w = WEAPONS.find((_, i) => !unlocked(i)); if (w) toast(`${w.name} يفتح عند مستوى ${w.level}`);
}
function gain(n, why) {
  const before = levelFor(xp); xp += n; stats.xp += n; store.xp.v = xp; if (why) feed(`+${n} XP ${why}`, "xp");
  const now = levelFor(xp); if (now === before) return;
  sound.play("level"); const w = WEAPONS.find(x => x.level > before && x.level <= now); toast(w ? `مستوى ${now}: فتحت ${w.name}` : `مستوى ${now}`, 2.5);
}
function feed(t, cls) { const e = el("p", cls, t); $("feed").prepend(e); while ($("feed").children.length > 4) $("feed").lastChild.remove(); setTimeout(() => e.remove(), 4500); }

/** What this phone did. The room's owner decides what it means. */
const act = {
  send(d) { if (host()) act.apply(me, d); else net.send({k: "act", ...d}); },
  apply(id, d) {
    if (!M) return;
    if (d.do === "hit") M.hit(id, d.to, d.w, d.part); if (d.do === "fell") M.fell(id); if (d.do === "barrel") M.barrel(id, d.i, +d.n);
    if (d.do === "shot" && Array.isArray(d.o) && Array.isArray(d.e)) { const e = {k: "shot", a: id, w: d.w, o: d.o, e: d.e}; net?.send({k: "ev", e}); if (id !== me) onEvent(e); }
  },
};
const nameOf = id => S.players.find(p => p.id === id)?.name || "", localV = a => { const q = into(T, [a[0], a[2]]); return new THREE.Vector3(q[0], a[1], q[1]); };
function onEvent(e) {
  if (!S || !aligned || !guns) return; const you = mine(), M0 = modeOf(S.mode), own = e.t !== undefined && you && e.t === you.team; if (!you) return;
  const far = at => { const q = world.eye(), l = into(T, at); return Math.min(1, 2.2 / Math.max(1.2, Math.hypot(l[0] - q.x, l[1] - q.z))); };
  if (e.k === "shot" && e.a !== me) { const a = localV(e.o), b = localV(e.e); world.shotEffect(a, b, true); sound.play("shot" + Math.min(2, e.w === 3 ? 1 : e.w), .55 * far([e.o[0], e.o[2]])); }
  if (e.k === "hurt") {
    if (e.b === me) { hurtFlash(e.from); sound.play("hurt", .7); navigator.vibrate?.(80); }
    else if (e.a === me) { stats.hits++; mark(e.dead, e.head ? `${e.n} رأس` : String(e.n)); sound.play(e.dead ? "kill" : "hit", .6); }
    const b = S.players.find(p => p.id === e.b); if (b?.bot) world.droneHit(e.b, e.dead);
  }
  if (e.k === "out") {
    feed(e.a === null ? `${nameOf(e.b)} دخل حاجز` : `${nameOf(e.a)} أقصى ${nameOf(e.b)}`, e.a === me ? "good" : e.b === me ? "bad" : "");
    if (e.b === me) { clearToast(); sound.cancel(); sound.play("dead"); navigator.vibrate?.(300); }
    if (e.bot) sound.play("boom", .5 * far(e.at)); if (e.a === me) { gain(100); if (S.mode === "gun" && LADDER[you.step + (host() ? 0 : 1)] !== undefined) setTimeout(() => S && state === "play" && sound.play("rack", .7), 250); }
  }
  if (e.k === "back" && e.a === me) { sound.play("go"); guns.forEach(g => g.refill()); rule = new BarrierRule(); toast("رجعت للعب", 1.5); }
  if (e.k === "boom") { world.boom(e.i); sound.play("boom", far(map.props[e.i].at)); if (e.a === me) { gain(XP.target); mark(true, `+${XP.target} XP`); } }
  if (e.k === "ready") toast("الكل في مكانه. استعدوا!", 2); if (e.k === "unready") toast("أحد طلع من منطقته. ارجعوا", 2.5);
  if (e.k === "go") { sound.play("go"); toast({ctf: "ابدأ! خذ علم الخصم", tdm: "ابدأ!", dom: "ابدأ! سيطر على المناطق", crate: "ابدأ! الصندوق جاي", ffa: "ابدأ! الكل ضدك", gun: "ابدأ!"}[S.mode], 1.8); }
  if (e.k === "taken") { sound.play(own ? "near" : "taken"); toast(e.a === me ? "العلم معك. ارجع لقاعدتك" : own ? `${nameOf(e.a)} أخذ علمكم!` : `${nameOf(e.a)} معه علم الخصم`, 2.2); }
  if (e.k === "dropped") feed(`طاح علم ${TEAMS[e.t]}`); if (e.k === "returned") feed(`رجع علم ${TEAMS[e.t]}`);
  if (e.k === "capture") { sound.play(own ? "capture" : "dead"); toast(own ? "نقطة لفريقك!" : "الخصم سجّل نقطة", 2); if (e.a === me) gain(XP.capture, "علم"); }
  if (e.k === "zone") { sound.play(own ? "taken" : "near"); feed(own ? "سيطرتوا على منطقة" : "الخصم أخذ منطقة", own ? "good" : "bad"); if (own && dist(you.at, S.zones[e.i].at) < 1) gain(50, "منطقة"); }
  if (e.k === "drop") { sound.play("taken"); toast("نزل صندوق إمداد!", 1.8); } if (e.k === "opened") feed(own ? "فتحتوا الصندوق" : "الخصم فتح الصندوق", own ? "good" : "bad"); if (e.k === "loot" && e.a === me) { guns.forEach(g => g.refill()); gain(75, "صندوق"); sound.play("capture"); }
  if (e.k === "round") { guns.forEach(g => g.refill()); rule = new BarrierRule(); toast(`الجولة ${S.round}. ارجع لمنطقتك`, 2.5); arena(); }
  if (e.k === "left") feed(`${e.name} طلع`);
  if (e.k === "end" || e.k === "over") {
    const won = e.w === (M0.teams ? you.team : me), draw = e.w === -1; sound.play(won ? "capture" : "dead"); if (won) gain(XP.round); if (e.k === "end") return toast(draw ? "تعادل" : won ? "كسبتوا الجولة" : "خسرتوا الجولة", 4);
    if (won) gain(XP.match - XP.round); finish(won, draw);
  }
}
function finish(won, draw) {
  const M0 = modeOf(S.mode), you = mine(), a = M0.best ? S.rounds : S.score.map(Math.floor);
  $("resTitle").textContent = draw ? "تعادل" : won ? "فوز!" : "خسارة"; $("resText").textContent = (M0.teams ? `${TEAMS[0]} ${a[0]} - ${a[1]} ${TEAMS[1]}. ` : "") + `الدقة ${stats.shots ? Math.round(Math.min(1, stats.hits / stats.shots) * 100) : 0}%، وكسبت ${stats.xp} XP.`;
  const box = $("resPeople"); box.innerHTML = ""; for (const p of [...S.players].sort((x, y) => y.kills - x.kills)) { const r = el("li"); r.append(el("b", M0.teams ? ["blue", "red"][p.team] : "", p.name + (p === you && p.name !== "أنت" ? " (أنت)" : "")), el("span", "", `${p.kills} إقصاء، ${p.deaths} موت`)); box.append(r); }
  $("again").hidden = $("change").hidden = role === "guest"; $("resWait").hidden = role !== "guest"; world.showGun(-1); world.arena(null); M = null; if (role === "host") sendLobby(); setTimeout(() => state === "play" && go("result"), 600); S = {...S, phase: "over"};
}
function rematch() { S = null; if (!newMap()) return; if (role === "host") { const late = people.filter(p => !p.ready); if (late.length) { toast(`ننتظر: ${late.map(p => p.name).join("، ")}`); return go("lobby"); } } startMatch(); }
/** Back to the menu or the lobby; the floor stays known. */
function change() { S = M = null; world.clearMap(); world.showGun(-1); role === "solo" ? newMap() ? prepare() : go("menu") : go("lobby"); }
function quit() {
  const was = role; S = M = null; world?.clearMap(); world?.showGun(-1); net?.close(); net = null; if (was === "guest") { place = map = null; aligned = false; } role = "solo"; people = []; cfg.mode = modeOf(store.mode.v).id; cfg.cover = store.cover.v; cfg.count = +store.count.v || 0; showCover(); showMode(); setInvite(""); go("menu"); busy();
}

const tmp = {p: new THREE.Vector3(), d: new THREE.Vector3(), u: new THREE.Vector3()};
/** The phone is held in front, so the body stands a little behind it. */
function body() {
  const {p, d, u} = tmp; world.camera.getWorldPosition(p); world.camera.getWorldDirection(d);
  world.root.worldToLocal(p); let x = d.x, z = d.z;
  if (x * x + z * z < .04) { u.set(0, 1, 0).applyQuaternion(world.camera.quaternion); const s = d.y < 0 ? 1 : -1; x = u.x * s; z = u.z * s; }
  const l = Math.hypot(x, z) || 1; return [p.x - x / l * .35, p.z - z / l * .35];
}
/** Another player as this phone sees them: same numbers, local floor. */
const seen = p => ({...p, at: into(T, p.show || p.at), yaw: p.yaw + T.a});

function shoot() {
  const w = WEAPONS[current], cam = world.camera, spreadBy = (hold.aim ? w.aim : w.hip * (1 + Math.min(1, heat))) * Math.PI / 180; heat += w.recoil * .25;
  const o = world.eye(), r = Math.sqrt(Math.random()) * Math.tan(spreadBy), a = Math.random() * 6.283, O = o.toArray();
  const d = new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, -1).normalize().applyQuaternion(cam.quaternion), D = d.toArray();
  let reach = d.y < 0 ? -o.y / d.y : 20, hit = null, where = null, who = null; reach = Math.min(reach, 20); const ground = reach < 20;
  // Boxes first because they are cheap, then the real shape of whatever they touch.
  const close = lmap.props.filter(p => world.standing(p)).map(p => [rayProp(p, O, D), p]).filter(x => x[0] < reach).sort((a, b) => a[0] - b[0]);
  for (const [, p] of close) { const s = world.strike(p, o, d); if (!s) continue; const t = s.point.distanceTo(o); if (t < reach) { reach = t; hit = p; where = s; } }
  const you = mine(); for (const q of S.players) { if (!q.alive || !q.ready || q.id === me || !enemies(S, you, q)) continue; const t = rayPlayer(seen(q), O, D); if (t < reach) { reach = t; who = q; } }
  world.fire(w.recoil); sound.play("shot" + current); if (S.phase === "play") stats.shots++; if (w.name === "LONGSHOT") sound.play("bolt", .8, .3);
  cam.updateMatrixWorld(); const end = o.clone().addScaledVector(d, reach), flat = v => { const q = back(T, [v.x, v.z]); return [q[0], v.y, q[1]].map(x => +x.toFixed(3)); };
  const from = world.muzzle(); world.shotEffect(from, end, false); if (role !== "solo") act.send({do: "shot", w: current, o: flat(from), e: flat(end)});
  if (who) { world.bodyHit(end, d, who.bot); if (who.bot) sound.play("onMetal", .5); act.send({do: "hit", to: who.id, w: current, part: !who.bot && end.y > who.y + .06 ? "head" : "body"}); return; }
  if (!hit) { if (ground) { world.impact({point: end, normal: new THREE.Vector3(0, 1, 0)}, null); sound.play("onStone", .35, reach * .01); } return; }
  world.impact(where, hit.kind); sound.play({stone: "onStone", sand: "onStone", wood: "onWood", soft: "onWood"}[KINDS[hit.kind].hit] || "onMetal", .75, .02 + reach * .01);
  if (hit.kind !== TARGET) return;
  world.hitBarrel(hit, w.damage, d); mark(false, String(w.damage)); act.send({do: "barrel", i: lmap.props.indexOf(hit), n: w.damage});
}
let heat = 0, outFor = 0;
/** Crossed lines on the sight and a number that floats up from it. */
function mark(dead, text) {
  const h = $("hitmark"); h.className = "hitmark" + (dead ? " dead" : ""); void h.offsetWidth; h.classList.add("on");
  const n = el("b", "num" + (dead ? " dead" : ""), text); n.style.left = 50 + (Math.random() * 8 - 1) + "%"; $("hud").append(n); setTimeout(() => n.remove(), 800);
}
/** Red edge on the side the shot came from. */
function hurtFlash(from) {
  const h = $("hurt"); let a = 0; if (from) { const q = into(T, from), e = world.eye(), f = world.camera.getWorldDirection(new THREE.Vector3()); a = Math.atan2(q[0] - e.x, -(q[1] - e.z)) - Math.atan2(f.x, -f.z); }
  h.style.setProperty("--a", a + "rad"); h.classList.remove("on"); void h.offsetWidth; h.classList.add("on");
}

/** Magazine out, magazine in, then the slide or bolt: in step with the animation. */
function reloadSound() {
  const t = WEAPONS[current].reload; sound.cancel();
  sound.play("magOut", .9, t * .08); sound.play("magIn", .9, t * .48); sound.play(current === 2 ? "bolt" : "rack", .9, t * .76);
}
const set = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
function hud() {
  const p = mine(); if (!S || !p) return; const g = guns[current], l = levelFor(xp), M0 = modeOf(S.mode), t = Math.ceil(S.phase === "gather" ? M0.time : S.time);
  if (M0.teams) { set("s0", String(Math.floor(S.score[0]))); set("s1", String(Math.floor(S.score[1]))); set("round", M0.best ? `${S.rounds[0]} - ${S.rounds[1]}` : `/${M0.goal}`); }
  else { const pts = q => S.mode === "gun" ? q.step : q.kills, best = Math.max(0, ...S.players.filter(q => q !== p).map(pts)); set("s0", String(pts(p))); set("s1", String(best)); set("round", `/${M0.goal}`); }
  set("clock", `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`);
  set("hp", String(Math.ceil(p.hp))); $("hpbar").style.width = p.hp + "%"; $("hpbar").classList.toggle("low", p.hp < 35);
  set("gunName", g.s.name); set("ammo", g.reloading ? "···" : `${g.ammo}/${g.s.mag}`); set("level", `LV ${l}`);
  $("xpbar").style.width = (xp - xpFor(l)) / (xpFor(l + 1) - xpFor(l)) * 100 + "%"; $("cross").style.setProperty("--g", (hold.aim ? 4 : 6 + g.s.hip * 4 + heat * 10) + "px"); $("cross").style.opacity = hold.aim ? .35 : 1;
  const late = S.players.filter(q => !q.ready || dist(q.at, q.home) > BASE_R), here = !late.includes(p), zone = M0.teams ? `منطقة ${TEAMS[p.team]}` : "منطقة بدايتك";
  set("goal", S.phase === "gather" ? here ? `ننتظر: ${late.map(q => q.name).join("، ")}` : `روح لـ${zone}` : S.phase === "countdown" ? `تبدأ بعد ${Math.ceil(S.time)}` : S.phase === "break" ? `الجولة الجاية بعد ${Math.ceil(S.time)}` : !p.alive ? `ارجع لـ${zone}`
    : S.mode === "ctf" ? p.carry >= 0 ? S.flags[p.team].home ? "وصّل العلم لقاعدتك" : "رجّعوا علمكم أول عشان تنحسب" : S.flags[p.team].home ? `خذ علم ${TEAMS[other(p.team)]}` : "علمكم انسرق! رجّعوه"
    : S.mode === "dom" ? "سيطر على المناطق" : S.mode === "crate" ? S.crate ? S.crate.hold > 0 ? `يفتح ${Math.round(S.crate.hold * 100)}%` : "افتح الصندوق" : "ننتظر الصندوق" : S.mode === "gun" ? `السلاح ${Math.min(p.step + 1, M0.goal)} من ${M0.goal}` : "أقصِ الخصوم");
}
/** Where the player should walk next, on the shared floor. */
function aimFor(p) {
  if (S.phase === "gather" || S.phase === "countdown" || !p.alive) return dist(p.at, p.home) > .6 ? p.home : null; if (S.phase !== "play") return null;
  if (S.mode === "ctf") return p.carry >= 0 ? p.home : S.flags[p.team].home ? S.flags[other(p.team)].at : S.flags[p.team].at;
  if (S.mode === "dom") return S.zones.filter(z => z.team !== p.team).sort((a, b) => dist(a.at, p.at) - dist(b.at, p.at))[0]?.at; if (S.mode === "crate") return S.crate?.at; return null;
}
const v3 = new THREE.Vector3();
/** Screen position of a floor point, {x, y} in percent, or null behind the phone. */
function project(at, y) { v3.set(at[0], y, at[1]); world.root.localToWorld(v3); v3.applyMatrix4(world.camera.matrixWorldInverse); if (v3.z > -.05) return null; v3.applyMatrix4(world.camera.projectionMatrix); const a = (v3.x + 1) * 50, b = (1 - v3.y) * 50; return side > 0 ? {x: b, y: 100 - a} : side ? {x: 100 - b, y: a} : {x: a, y: b}; }
function overlays(p) {
  const at = aimFor(p), w = $("way"); w.hidden = !at;
  if (at) {
    const l = into(T, at), e = world.eye(), d = Math.hypot(l[0] - e.x, l[1] - e.z), q = project(l, .9), f = world.camera.getWorldDirection(v3).clone(); let side = Math.atan2(l[0] - e.x, -(l[1] - e.z)) - Math.atan2(f.x, -f.z); side = Math.atan2(Math.sin(side), Math.cos(side));
    const on = q && q.x > 8 && q.x < 92 && q.y > 15 && q.y < 80; w.className = on ? "on" : side > 0 ? "right" : "left"; w.style.left = on ? q.x + "%" : ""; w.style.top = on ? q.y + "%" : ""; set("way", ""); w.lastChild?.tagName || (w.append(el("i"), el("span"))); w.lastChild.textContent = d < 1 ? "" : `${d.toFixed(0)} م`;
  }
  const box = $("tags"), teams = modeOf(S.mode).teams; let n = 0;
  for (const q of S.players) {
    if (q.id === me || !q.alive || q.at[0] > 900 || !q.ready) continue; const s = seen(q), friend = teams && q.team === p.team, top = project(s.at, q.bot ? q.y + .36 : q.y + .42); if (!top || top.x < 0 || top.x > 100 || top.y < 0 || top.y > 95) continue;
    // Opponents are named only while nothing stands between, so cover still hides them.
    const e = world.eye(); if (!friend && !clearView(lmap, [e.x, e.y, e.z], [s.at[0], q.y * .9, s.at[1]])) continue;
    const t = box.children[n] || box.appendChild(el("div")); n++; t.hidden = false; if (!t.firstChild) t.append(el("b"), el("s")), t.lastChild.append(el("i")); t.className = teams ? ["blue", "red"][q.team] : "foe"; t.style.left = top.x + "%"; t.style.top = Math.max(high() < 500 ? 24 : 14, top.y) + "%"; if (t.firstChild.textContent !== q.name) t.firstChild.textContent = q.name; t.lastChild.firstChild.style.width = q.hp + "%";
  }
  for (let i = n; i < box.children.length; i++) box.children[i].hidden = true;
}

let poseIn = 0, snapIn = 0;
const brief = s => ({...s, players: s.players.map(p => ({...p, at: p.at.map(v => +v.toFixed(3)), y: +p.y.toFixed(2), yaw: +p.yaw.toFixed(2), hp: Math.round(p.hp), gate: undefined, hurtAt: undefined, show: undefined, from: undefined}))});
/** The match itself moves on even while this phone shows a menu, unless it plays alone. */
function runMatch(dt) {
  if (!S) return; const at = body(), e = world.eye(), ok = state === "play" && tracking === "ok" && aligned, f = world.camera.getWorldDirection(v3), c = back(T, at), yaw = Math.atan2(-f.x, -f.z) - T.a;
  if (M) { if (role === "solo" && (state !== "play" || tracking !== "ok")) return; M.pose(me, c, e.y, yaw, role === "solo" || ok); const s = M; M.tick(dt); if (role === "host" && M === s && (snapIn -= dt) <= 0) { snapIn = .08; net.send({k: "snap", s: brief(M.s)}); } }
  else if (role === "guest") { if ((poseIn -= dt) <= 0) { poseIn = .08; net.send({k: "pose", at: c.map(v => +v.toFixed(3)), y: +e.y.toFixed(2), yaw: +yaw.toFixed(2), ok}); } if (["countdown", "play", "break"].includes(S.phase)) S.time = Math.max(0, S.time - dt); const p = mine(); if (p) p.at = c; }
  // Glide between reports instead of jumping.
  for (const p of S.players) { if (p.id === me) { p.show = null; continue; } const o = p.show || p.at, k = dist(o, p.at) > 2 ? 1 : Math.min(1, dt * 11); p.show = [o[0] + (p.at[0] - o[0]) * k, o[1] + (p.at[1] - o[1]) * k]; }
}
function play(dt) {
  const at = body(), eye = world.eye(), phone = [eye.x, eye.z], p = mine(); if (!p) return; heat = Math.max(0, heat - dt * 2.5);
  // Poor tracking must never eliminate anyone.
  if (tracking === "lost") { trackLost += dt; if (trackLost > 1) setAlert("edge", "ضاع التتبع. وجّه الجوال للأرض بشويش"); return handle(p, dt); }
  if (trackLost) setAlert(""); trackLost = 0;
  if (S.phase === "countdown") { const n = Math.ceil(S.time); if (n !== play.beep && n < 4) sound.play("beep"); play.beep = n; }
  const active = S.phase === "play", covers = lmap.props.filter(q => KINDS[q.kind].cover), gap = q => Math.min(...covers.map(c => propDistance(c, q)), Infinity);
  const was = near; near = rule.tick(gap(phone), gap(at), dt); if (near === "out" && active && p.alive && !play.fell) { play.fell = true; act.send({do: "fell"}); } if (near !== "out") play.fell = false;
  if (near === "near" && was === "clear") { sound.play("near", .6); navigator.vibrate?.(60); }
  outFor = !contains(lmap.boundary, phone) && edgeDistance(lmap.boundary, phone) > .5 ? outFor + dt : 0; const out = outFor > 1, home = dist(p.at, p.home) <= BASE_R;
  if (!p.alive) setAlert("dead", gap(at) <= 0 ? "دخلت الحاجز ومتّ. اطلع منه وارجع لمنطقتك" : `متّ. ارجع لمنطقتك${home ? " وانتظر " + Math.max(1, Math.ceil(p.wait)) : ""}`);
  else if (near !== "clear") setAlert("near", "قريب من الحاجز! لا تدخله"); else if (out) setAlert("edge", outFor < 4 ? "برّا الساحة. انتبه للي حولك" : ""); else setAlert("");
  if (out && !outside) sound.play("near", .6); outside = out;
  // Gun game hands out the weapon.
  if (S.mode === "gun") { const w = LADDER[Math.min(p.step, LADDER.length - 1)]; if (w !== current || play.step !== p.step) { if (play.step !== undefined && p.step) { guns[w].refill(); pickGun(w); } else if (w !== current) pickGun(w); play.step = p.step; } }
  handle(p, dt);
}
/** The weapon always answers, also before the match begins and while tracking is poor; the match decides what counts. */
function handle(p, dt) {
  const g = guns[current], can = p.alive, r = g.reloading;
  if (can && g.tick(hold.fire || hold.tap > 0, dt)) { hold.tap = 0; shoot(); } hold.tap -= dt; if (!r && g.reloading) reloadSound();
  world.animateGun(dt, time, hold.aim, g.progress, !can); hud(); overlays(p);
}

/** Held on its side with rotation locked, the page stays upright, so the game turns its own buttons, words and weapon. */
function watchSide(dt) {
  if (tracking !== "ok") return; const e = world.camera.matrixWorld.elements; if (Math.hypot(e[1], e[5]) < .35) return; // aimed straight down: no telling
  const a = Math.atan2(e[1], e[5]) * 57.3, want = Math.abs(a) > (side ? 35 : 55) && Math.abs(a) < 145 ? Math.sign(a) : Math.abs(a) >= 145 ? side : 0;
  if (want === side) { sideFor = 0; return; } if ((sideFor += dt) > .7) setSide(want); // longer than the phone needs to turn the page by itself
}
const tall = () => (innerHeight > innerWidth) === !side, high = () => side ? innerWidth : innerHeight;
function setSide(v) { side = v; sideFor = 0; const c = document.documentElement.classList; c.toggle("turn1", v === 1); c.toggle("turn-1", v === -1); c.toggle("tall", tall()); world?.turn(v); }
let wide0 = innerWidth > innerHeight; setSide(0);
addEventListener("resize", () => { const w = innerWidth > innerHeight; setSide(w === wide0 ? side : 0); wide0 = w; });

/** One frame, whoever drives the camera. */
function frame(dt) {
  dt = Math.min(dt, .1); time += dt;
  watchSide(dt);
  if (toastFor > 0 && (toastFor -= dt) <= 0) $("toast").classList.remove("on");
  if (state === "mark") {
    const p = tracking === "ok" && world.floorPoint(), on = step === "corners" || step.startsWith("ref") || step.startsWith("pin"); world.reticle.visible = world.grid.visible = !!p && on;
    if (p) { world.reticle.position.set(p[0], .006, p[1]); world.grid.material.uniforms.c.value.set(p[0], p[1]); }
    if (step === "corners") world.drawMarks(corners, p); else if (step === "ref1") { const q = world.root.worldToLocal(marks[0].clone()); world.drawMarks([[q.x, q.z]], p); } else if (step.startsWith("pin")) world.drawMarks(pins, p); else if (step !== "check" && step !== "area") world.drawMarks([]);
  }
  if (state === "mark" && step === "scan" && tracking === "ok") { const was = scanFor; scanFor += dt; if (room.steady >= 4) scanned(); else for (const t of [8, 12]) if (was < t && scanFor >= t) refreshMark(); }
  if (state === "mark" && step === "sweep") sweeping(dt);
  followFloor(dt);
  if ((occludeIn -= dt) < 0) { occludeIn = .5; world.occlude(S && occluders && room.floor !== null ? furniture() : [], Room.CELL / world.k); }
  runMatch(dt); if (state === "play" && S) play(dt);
  world.players(S && S.phase !== "over" && state !== "mark" ? S.players.filter(p => p.bot).map(seen) : [], dt, time, S && S.phase !== "over" && modeOf(S.mode).teams);
  if (S && S.phase !== "over") world.objectives(S.flags.map((f, t) => ({at: into(T, f.by && f.by !== me ? S.players.find(p => p.id === f.by)?.show || f.at : f.at), by: f.by === null ? "" : f.by === me ? "me" : "other"})), S.zones, S.crate && {at: into(T, S.crate.at), hold: S.crate.hold});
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
  let last = 0, frames = 0;
  fitCanvas();
  // iPhones report the new size a moment after the turn.
  for (const e of ["resize", "orientationchange"]) addEventListener(e, () => { fitCanvas(); setTimeout(fitCanvas, 300); setTimeout(fitCanvas, 900); });
  XR8.XrController.configure({enableLighting: true, enableWorldPoints: true, disableWorldTracking: false, scale: "responsive"});
  XR8.addCameraPipelineModules([
    XR8.GlTextureRenderer.pipelineModule(), XR8.Threejs.pipelineModule(), XR8.XrController.pipelineModule(),
    {
      name: "arstrike",
      onStart() {
        const {scene, camera, renderer} = XR8.Threejs.xrScene();
        camera.position.set(0, EYE, 0); world = new World(scene, camera, renderer);
        XR8.XrController.updateCameraProjectionMatrix({origin: camera.position, facing: camera.quaternion});
        running = started = true; begun();
      },
      onUpdate({processCpuResult}) {
        const r = processCpuResult.reality; if (!world || !r) return;
        const was = tracking;
        tracking = r.trackingStatus === "NORMAL" ? "ok" : r.trackingReason === "INITIALIZING" || tracking === "wait" ? "wait" : "lost";
        if (was !== tracking && state === "mark") refreshMark();
        if (r.lighting) world.light(r.lighting.exposure);
        if (tracking === "ok" && ++frames % 8 === 0 && r.worldPoints?.length) learn(r.worldPoints.map(w => [w.position.x, w.position.y, w.position.z, w.confidence, w.id]), world.camera.position.toArray(), world.camera.getWorldDirection(v3).toArray());
        const now = performance.now(); frame(last ? (now - last) / 1000 : .016); last = now;
      },
      onRender() { drawn($("view")); },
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
  const off = +new URLSearchParams(location.search).get("off") || 0, stage = new THREE.Group(); stage.position.y = off; scene.add(stage);
  stage.add(new THREE.Mesh(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({map: t, toneMapped: false})));
  const walls = new THREE.Mesh(new THREE.BoxGeometry(10, 2.8, 10), new THREE.MeshBasicMaterial({color: 0xb9b6ad, side: THREE.BackSide, toneMapped: false})); walls.position.y = 1.39; stage.add(walls);
  world = new World(scene, camera, renderer); tracking = "ok"; running = true; begun();
  const keys = {}; addEventListener("keydown", e => keys[e.code] = 1); addEventListener("keyup", e => keys[e.code] = 0);
  addEventListener("pointermove", e => { if (e.buttons && e.target === canvas || e.buttons && e.target.classList.contains("screen")) { camera.rotation.y -= e.movementX * .004; camera.rotation.x = Math.max(-1.5, Math.min(1.5, camera.rotation.x - e.movementY * .004)); } });
  const advance = dt => {
    const f = (keys.KeyW || 0) - (keys.KeyS || 0), s = (keys.KeyD || 0) - (keys.KeyA || 0), y = camera.rotation.y;
    camera.position.x += (-Math.sin(y) * f + Math.cos(y) * s) * dt * 1.4; camera.position.z += (-Math.cos(y) * f - Math.sin(y) * s) * dt * 1.4;
    camera.updateMatrixWorld(); frame(dt); renderer.render(scene, camera); drawn(canvas);
  };
  let last = performance.now(), auto = true;
  renderer.setAnimationLoop(() => { const n = performance.now(); if (auto) advance((n - last) / 1000); last = n; });
  window.sim = {sound, learn, get room() { return room; }, step: advance, camera, hold, world, get auto() { return auto; }, set auto(v) { auto = v; }, get s() { return {state, role, me, people, cfg, place, map, lmap, T, aligned, S, M, guns, current, xp, near, corners, tracking, step, eyeCal, found}; }, set tracking(v) { tracking = v; }, renderer};
}

let granted = false, afterStart = null;
/** Motion access has to be asked within a tap; iPhones refuse later requests. */
async function grant() {
  sound.unlock(); navigator.wakeLock?.request("screen").catch(() => {}); if (granted || SIM) return true;
  const asks = [window.DeviceMotionEvent, window.DeviceOrientationEvent].filter(E => E?.requestPermission).map(E => E.requestPermission());
  try { granted = !(await Promise.all(asks)).some(a => a !== "granted"); } catch { granted = false; } return granted;
}
async function withCamera(then) {
  if (!await grant()) return fail("نحتاج إذن الحركة", "سكّر الصفحة وافتحها من جديد، واضغط «سماح» لما يطلب الحركة والاتجاه.");
  if (running) return then(); afterStart = then; $("markText").textContent = "نفتح الكاميرا…"; go("mark"); for (const id of ["undo", "corner", "done", "guide"]) $(id).hidden = true;
  try { if (SIM) runSim(); else runEngine(); } catch (e) { console.error(e); fail("صار خطأ", e.message || String(e)); }
}
const begun = () => { const f = afterStart; afterStart = null; f?.(); };

// ---- controls ----
const tap = (id, fn) => $(id).addEventListener("click", fn);
const press = (id, on, off) => { const e = $(id); e.addEventListener("pointerdown", ev => { ev.preventDefault(); try { e.setPointerCapture(ev.pointerId); } catch { /* synthetic */ } on(); }); if (off) for (const n of ["pointerup", "pointercancel", "lostpointercapture"]) e.addEventListener(n, off); };
let invite = "";
function setInvite(code) { invite = code; $("invited").hidden = !code; $("choices").hidden = !!code; $("inviteCode").textContent = code; }
for (const id of ["modes", "modes2", "modes3"]) for (const m of MODES) { const b = el("button", "", m.name); b.dataset.mode = m.id; b.onclick = () => setMode(m.id); $(id).append(b); }
all("[data-bots]", b => { const show = () => all("[data-bots]", x => x.setAttribute("aria-pressed", +x.dataset.bots === soloBots)); b.onclick = () => { soloBots = store.bots.v = +b.dataset.bots; show(); }; show(); });
all("[data-fill]", b => b.onclick = () => { cfg.bots = +b.dataset.fill; sendLobby(); });
all("[data-random]", b => b.onclick = () => { cfg.random = b.dataset.random === "1"; if (!cfg.random) shareTeams(people, false); sendLobby(); });
all("[data-team]", b => b.onclick = () => { if (role === "host") { people[0].team = +b.dataset.team; sendLobby(); } else net.send({k: "team", t: +b.dataset.team}); });
all("[data-cover]", b => b.addEventListener("click", () => setCover(b.dataset.cover)));
const setPosture = v => { posture = v; all("[data-posture]", b => b.setAttribute("aria-pressed", b.dataset.posture === v)); };
all("[data-posture]", b => b.addEventListener("click", () => setPosture(b.dataset.posture))); setPosture("stand"); showCover(); showMode();
all("[data-count]", b => b.addEventListener("click", () => { const d = b.dataset.count, now = cfg.count || (map ? standing() : 4); setCount(d === "auto" ? 0 : Math.min(MOST, Math.max(1, now + +d))); }));
$("all2").addEventListener("change", () => { cfg.all = $("all").checked = $("all2").checked; sendLobby(); });
$("name").value = store.name.v; $("name").addEventListener("input", () => { $("nameErr").hidden = true; store.name.v = clean($("name").value); });
tap("start", async () => { role = "solo"; cfg.mode = modeOf(store.mode.v).id; await grant(); showPlaces(); });
tap("host", openRoom); tap("join", () => joinRoom($("code").value)); tap("enter", () => joinRoom(invite)); tap("noInvite", () => { history.replaceState(null, "", location.pathname + (SIM ? "?sim" : "")); setInvite(""); });
tap("share", async () => { const url = link(), text = `ادخل معي AR STRIKE. الرمز ${net.code}`; if (navigator.share) try { return await navigator.share({title: "AR STRIKE", text, url}); } catch (e) { if (e.name === "AbortError") return; } try { await navigator.clipboard.writeText(url); toast("انتسخ الرابط. أرسله لأصحابك", 2.5); } catch { prompt("انسخ الرابط", url); } });
tap("place", () => { next = "lobby"; role === "host" ? showPlaces() : withCamera(() => startMark("ref0")); }); tap("begin", startMatch); tap("leave", quit);
tap("newPlace", () => withCamera(() => { T = SAME; aligned = false; startMark("sweep"); })); tap("placesBack", () => role === "solo" ? go("menu") : go("lobby"));
tap("corner", addCorner); tap("undo", undo); tap("done", finishCorners);
press("fire", () => { hold.fire = true; hold.tap = .3; }, () => hold.fire = false);
press("aim", () => { hold.aim = !hold.aim; $("aim").classList.toggle("on", hold.aim); });
press("reload", () => { if (mine()?.alive && guns[current].reload()) reloadSound(); });
press("swap", () => { if (mine()?.alive) swap(); });
tap("up", () => { lift += .03; world.nudge(.03 * world.k); }); tap("down", () => { lift -= .03; world.nudge(-.03 * world.k); });
tap("hide", () => { occluders = !occluders; $("hide").setAttribute("aria-pressed", occluders); $("hide").textContent = occluders ? "شغّال" : "مطفي"; occludeIn = 0; });
const pause = () => sheet(false);
tap("pause", pause); tap("resume", () => S ? go("play") : role === "solo" ? map ? startMatch() : go("menu") : go("lobby")); tap("redo", change); tap("other", () => { world.clearMap(); showPlaces(); }); tap("realign", () => {
  if (role === "guest" || place.refs || !place.scanned) { next = "play"; return startMark("ref0"); }
  next = "lobby"; S = M = null; map = null; world.clearMap(); world.showGun(-1); startMark("sweep"); sendLobby(); // no marks to aim at, so film it again
}); tap("quit", () => role === "host" ? change() || sendLobby() : quit());
tap("again", rematch); tap("change", change); tap("retry", () => location.reload());
// A lifted finger always stops the gun, even if the button missed it.
for (const e of ["touchend", "touchcancel"]) document.addEventListener(e, x => { if (!x.touches.length) hold.fire = false; }, true);
// Calls and other apps can silence the page; the next touch brings the sound back.
document.addEventListener("pointerdown", () => sound.wake(), true);
for (const e of ["gesturestart", "contextmenu", "dblclick"]) document.addEventListener(e, x => x.preventDefault());
document.addEventListener("visibilitychange", () => { if (document.hidden && state === "play") pause(); });

const phone = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
setInvite(cleanCode(Q.get("room")));
(async () => {
  try {
    if (!phone && !SIM) { for (const id of ["start", "enter"]) $(id).textContent = "افتح الرابط من جوالك"; return; }
    await Promise.all([loadAssets(p => { for (const id of ["start", "enter"]) $(id).textContent = `جاري التحميل ${Math.round(p * 100)}%`; }), SIM ? 0 : loadEngine()]);
    ready = true; busy();
  } catch (e) { console.error(e); fail("ما كمّل التحميل", "تأكد من الإنترنت وحاول مرة ثانية."); }
})();
if (Q.has("debug")) window.dbg = {get room() { return room; }, get world() { return world; }, get s() { return {state, step, map, corners, tracking, S, T, eyeCal}; }};

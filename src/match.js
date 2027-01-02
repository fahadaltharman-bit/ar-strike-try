// Every game mode, for one to eight players. Runs on the phone that opened the room; the others report what they did.
import {WEAPONS, KINDS, TARGET, BASE_R, TOUCH, dist, spread, free, clearView, contains} from "./core.js";
export const MODES = [
  {id:"ctf", name:"خطف العلم", teams:true, goal:3, best:3, time:240, unit:"أعلام", hint:"خذ علم الخصم ورجّعه لقاعدتك، وعلمك لازم يكون في مكانه."},
  {id:"tdm", name:"مواجهة الفرق", teams:true, goal:15, time:300, unit:"إقصاء", hint:"أول فريق يوصل 15 إقصاء يفوز."},
  {id:"dom", name:"السيطرة", teams:true, goal:60, time:300, unit:"نقطة", hint:"اوقف في المنطقة 3 ثواني وتصير لكم، وكل منطقة تعطي نقطة كل ثانية."},
  {id:"crate", name:"صناديق الإمداد", teams:true, goal:5, time:300, unit:"صناديق", hint:"اوقف عند الصندوق 4 ثواني وافتحه قبل الخصم."},
  {id:"ffa", name:"الكل ضد الكل", goal:10, time:300, unit:"إقصاء", hint:"ما فيه فرق. أول واحد يوصل 10 يفوز."},
  {id:"gun", name:"سباق الأسلحة", goal:6, time:300, unit:"سلاح", hint:"كل إقصاء يعطيك السلاح اللي بعده. أول واحد يخلّصها يفوز."},
];
export const modeOf = id => MODES.find(m => m.id === id) || MODES[0];
export const LADDER = [0, 1, 2, 1, 0, 2];
export const ZONE_R = .75, COUNTDOWN = 5, RESPAWN = 3, SHIELD = 2, MAX = 8, BODY_R = .28, DRONE_R = .3;
const HOLD = 3, OPEN = 4, RETURN = 15, HEAL_AFTER = 5, BREAK = 7, ROUNDS = 5;
const fin = v => Array.isArray(v) && v.every(x => Number.isFinite(x) && Math.abs(x) < 500);
export const enemies = (s, a, b) => a.id !== b.id && (!modeOf(s.mode).teams || a.team !== b.team);

/** Metres along a ray to a player, Infinity when missed. People are upright cylinders around where they stand; drones are balls. */
export function rayPlayer(p, o, d) {
  if (p.bot) {
    const c = [p.at[0] - o[0], p.y - o[1], p.at[1] - o[2]], b = c[0] * d[0] + c[1] * d[1] + c[2] * d[2], q = b * b - (c[0] ** 2 + c[1] ** 2 + c[2] ** 2) + DRONE_R ** 2;
    return q < 0 || b < 0 ? Infinity : Math.max(0, b - Math.sqrt(q));
  }
  const x = o[0] - p.at[0], z = o[2] - p.at[1], a = d[0] ** 2 + d[2] ** 2, b = x * d[0] + z * d[2], c = x * x + z * z - BODY_R ** 2, q = b * b - a * c;
  if (a < 1e-6 || q < 0) return Infinity; const t = (-b - Math.sqrt(q)) / a; if (t < 0) return Infinity;
  const y = o[1] + d[1] * t; return y >= 0 && y <= p.y + .3 ? t : Infinity;
}

export class Match {
  /** people: [{id, name, team, bot}] */
  constructor(map, mode, people, on, rnd = Math.random) {
    this.on = on; this.rnd = rnd; this.clock = 0; this.ai = new Map();
    const M = this.M = modeOf(mode), alone = people.length;
    // Without teams everyone gets a start of their own, spread over the floor.
    const spots = M.teams ? map.bases : [...map.bases, ...spread(map, Math.max(0, alone - 2), map.bases, .5, rnd)];
    this.s = {mode, phase:"gather", time:0, round:0, rounds:[0, 0], score:[0, 0], winner:null, zones:[], flags:[], crate:null, players:people.map((p, i) => ({
      id:p.id, name:p.name, bot:!!p.bot, team:M.teams ? p.team : i, home:M.teams ? map.bases[p.team] : spots[i % spots.length], at:p.bot ? (M.teams ? map.bases[p.team] : spots[i % spots.length]) : [999, 999], y:1.35, yaw:0,
      hp:100, alive:true, wait:0, shield:0, kills:0, deaths:0, step:0, carry:-1, ready:true}))};
    this.setMap(map); if (M.teams) this.partBots(); this.nextRound();
  }
  setMap(map) { this.map = map; this.barrels = map.props.map(p => p.kind === TARGET ? {hp:100, back:0} : null); this.nav = null; }
  /** Drones of one team wait side by side, not inside each other or over a person's start. */
  partBots() {
    for (const t of [0, 1]) { const base = this.map.bases[t], team = this.s.players.filter(p => p.team === t), used = team.some(p => !p.bot) ? [base] : [];
      for (const p of team) { if (!p.bot) continue; let best = null, d = 2.4; if (used.length) for (let x = -2.2; x <= 2.2; x += .2) for (let z = -2.2; z <= 2.2; z += .2) { const q = [base[0] + x, base[1] + z], l = Math.hypot(x, z); if (l < d && used.every(u => dist(u, q) >= .85) && free(this.map, q, .35)) { d = l; best = q; } }
        p.home = p.at = best || base; used.push(p.home); } }
  }
  get(id) { return this.s.players.find(p => p.id === id); }
  has(p) { return p.alive && p.ready; }
  atHome(p, r = BASE_R) { return dist(p.at, p.home) <= r; }

  nextRound() {
    const s = this.s; s.round++; s.score = [0, 0]; s.phase = "gather"; s.time = 0; s.winner = null;
    for (const p of s.players) { Object.assign(p, {hp:100, alive:true, wait:0, shield:0, carry:-1}); }
    s.flags = s.mode === "ctf" ? [0, 1].map(t => ({at:this.map.bases[t], by:null, home:true, back:0})) : [];
    if (s.mode === "dom") { s.zones = spread(this.map, 3, this.map.bases, .5, this.rnd).map(at => ({at, team:-1, by:-1, hold:0})); }
    if (s.mode === "crate") { s.crate = null; this.drop = 3; }
  }
  /** Everyone stands at their own start before anything begins. */
  waiting(r) { return this.s.players.filter(p => !p.bot && (!this.atHome(p, r) || !p.ready)); }

  pose(id, at, y, yaw, ready = true) { const p = this.get(id); if (!p || p.bot || !fin(at) || !fin([y, yaw])) return; p.at = at; p.y = Math.min(2.2, Math.max(.3, y)); p.yaw = yaw; p.ready = ready; }
  leave(id) { const p = this.get(id); if (!p) return; this.dropFlag(p); this.s.players.splice(this.s.players.indexOf(p), 1); this.on({k:"left", a:id, name:p.name}); }

  /** A phone says its bullet reached someone. part: "head" or "body". */
  hit(id, target, weapon, part) {
    const a = this.get(id), b = this.get(target), w = WEAPONS[weapon]; if (this.s.phase !== "play" || !a || !b || !w || !this.has(a) || !this.has(b) || !enemies(this.s, a, b)) return;
    if (this.s.mode === "gun" && weapon !== LADDER[a.step]) return;
    a.gate = Math.max(a.gate || 0, this.clock - .3); if (a.gate > this.clock + .05) return; a.gate += .8 / w.rate; // no faster than the gun can fire
    this.hurt(b, Math.round(w.damage * (part === "head" ? 1.6 : 1)), a, part === "head");
  }
  hurt(b, damage, a, head) {
    if (!b.alive || b.shield > 0) return; b.hp = Math.max(0, b.hp - damage); b.hurtAt = this.clock;
    this.on({k:"hurt", a:a?.id ?? null, b:b.id, n:damage, from:a?.at, dead:!b.hp, head:!!head}); if (!b.hp) this.out(b, a);
  }
  out(b, a) {
    b.alive = false; b.hp = 0; b.wait = b.bot ? RESPAWN + 2 : RESPAWN; b.deaths++; this.dropFlag(b);
    if (a && a !== b) { a.kills++; if (this.s.mode === "tdm") this.s.score[a.team]++; if (this.s.mode === "gun") a.step++; }
    this.on({k:"out", a:a && a !== b ? a.id : null, b:b.id, at:b.at, y:b.y, bot:b.bot});
    if (b.bot) { const ai = this.ai.get(b.id); if (ai) ai.path = null; }
  }
  /** Walked into a virtual barrier. */
  fell(id) { const p = this.get(id); if (p && p.alive && this.s.phase === "play") this.out(p, null); }
  barrel(id, i, damage) {
    const b = this.barrels[i]; if (!b || b.back > 0 || this.s.phase !== "play" || !(damage > 0)) return; b.hp -= Math.min(200, damage); if (b.hp > 0) return;
    b.back = 12; b.hp = 100; const at = this.map.props[i].at, a = this.get(id); this.on({k:"boom", i, a:id});
    for (const p of this.s.players) { const d = dist(p.at, at); if (d < 1.5 && p.alive && a && (p === a || enemies(this.s, a, p)) && clearView(this.map, [at[0], .6, at[1]], [p.at[0], p.y * .8, p.at[1]])) this.hurt(p, Math.round(90 * (1 - d / 2)), a); }
  }
  dropFlag(p) { if (p.carry < 0) return; const f = this.s.flags[p.carry]; f.by = null; f.at = contains(this.map.boundary, p.at) ? p.at : this.map.bases[p.carry]; f.home = false; f.back = RETURN; this.on({k:"dropped", a:p.id, t:p.carry}); p.carry = -1; }
  sendHome(t) { Object.assign(this.s.flags[t], {at:this.map.bases[t], by:null, home:true, back:0}); }

  tick(dt) {
    const s = this.s; if (s.phase === "over") return; this.clock += dt;
    if (s.phase === "gather") { if (s.players.length && !this.waiting().length) { s.phase = "countdown"; s.time = COUNTDOWN; this.on({k:"ready"}); } return this.bots(dt); }
    s.time = Math.max(0, s.time - dt);
    if (s.phase === "countdown") { if (this.waiting(BASE_R + .7).length) { s.phase = "gather"; return this.on({k:"unready"}); } this.bots(dt); if (!s.time) { s.phase = "play"; s.time = this.M.time; for (const p of s.players) { p.shield = SHIELD; if (p.bot && !this.atHome(p)) p.at = p.home; } this.on({k:"go"}); } return; }
    if (s.phase === "break") { if (!s.time) { this.nextRound(); this.on({k:"round"}); } return this.bots(dt); }
    for (const b of this.barrels) if (b && b.back > 0) b.back -= dt;
    for (const p of s.players) {
      p.shield = Math.max(0, p.shield - dt);
      if (!p.alive) { if (p.bot ? (p.at = p.home) : p.ready && this.atHome(p)) if ((p.wait -= dt) <= 0) { Object.assign(p, {alive:true, hp:100, wait:0, shield:SHIELD}); this.on({k:"back", a:p.id}); } }
      else if (p.hp < 100 && this.clock - (p.hurtAt || 0) > HEAL_AFTER) p.hp = Math.min(100, p.hp + 18 * dt);
    }
    this.bots(dt); this[s.mode]?.(dt); if (s.phase === "play") this.judge();
  }
  ctf(dt) {
    const s = this.s;
    s.flags.forEach((f, t) => {
      const by = f.by !== null && this.get(f.by); if (f.by !== null && !by) return this.sendHome(t);
      if (by) { f.at = by.at; if (dist(by.at, this.map.bases[by.team]) <= TOUCH && s.flags[by.team].home) { by.carry = -1; this.sendHome(t); s.score[by.team]++; this.on({k:"capture", a:by.id, t:by.team}); } return; }
      if (!f.home && (f.back -= dt) <= 0) { this.sendHome(t); return this.on({k:"returned", t, a:null}); }
      for (const p of s.players) { if (!this.has(p) || dist(p.at, f.at) > TOUCH) continue;
        if (p.team !== t && p.carry < 0) { p.carry = t; f.by = p.id; f.home = false; this.on({k:"taken", a:p.id, t}); break; }
        if (p.team === t && !f.home) { this.sendHome(t); this.on({k:"returned", t, a:p.id}); break; } }
    });
  }
  /** The team alone inside a circle: 0, 1, -1 for nobody, -2 for both. */
  inside(at, r) { const t = new Set(this.s.players.filter(p => this.has(p) && dist(p.at, at) <= r).map(p => p.team)); return t.size === 1 ? [...t][0] : t.size ? -2 : -1; }
  dom(dt) {
    for (const z of this.s.zones) {
      const t = this.inside(z.at, ZONE_R);
      if (t >= 0 && t !== z.team) { if (z.by !== t) { z.by = t; z.hold = 0; } z.hold += dt / HOLD; if (z.hold >= 1) { z.team = t; z.hold = 0; z.by = -1; this.on({k:"zone", t, i:this.s.zones.indexOf(z)}); } }
      else if (t !== -2) { z.hold = Math.max(0, z.hold - dt / HOLD); if (!z.hold) z.by = -1; }
      if (z.team >= 0) this.s.score[z.team] += dt;
    }
  }
  crate(dt) {
    const s = this.s; if (!s.crate) { if ((this.drop -= dt) > 0) return; const from = [...this.map.bases, ...(this.last ? [this.last] : [])], list = spread(this.map, 5, from, .5, this.rnd); if (!list.length) return; s.crate = {at:list[Math.floor(this.rnd() * list.length)], by:-1, hold:0}; this.last = s.crate.at; return this.on({k:"drop", at:s.crate.at}); }
    const c = s.crate, t = this.inside(c.at, ZONE_R); if (t >= 0) { if (c.by !== t) { c.by = t; c.hold = 0; } c.hold += dt / OPEN; if (c.hold >= 1) { s.score[t]++; for (const p of s.players) if (p.team === t && dist(p.at, c.at) <= ZONE_R) { p.hp = 100; this.on({k:"loot", a:p.id}); } this.on({k:"opened", t}); s.crate = null; this.drop = 5; } }
    else if (t === -1) c.hold = Math.max(0, c.hold - dt / OPEN);
  }
  judge() {
    const s = this.s, M = this.M, end = !s.time;
    if (M.teams) { const t = s.score[0] >= M.goal ? 0 : s.score[1] >= M.goal ? 1 : -1; if (t >= 0) return this.finish(t); if (end) { const a = Math.floor(s.score[0]), b = Math.floor(s.score[1]); this.finish(a === b ? -1 : a > b ? 0 : 1); } return; }
    const pts = p => s.mode === "gun" ? p.step : p.kills, list = [...s.players].sort((a, b) => pts(b) - pts(a)); if (!list.length) return;
    if (pts(list[0]) >= M.goal) this.finish(list[0].id); else if (end) this.finish(list[1] && pts(list[1]) === pts(list[0]) ? -1 : list[0].id);
  }
  /** w: a team, a player id where there are no teams, or -1 for a draw. */
  finish(w) {
    const s = this.s, M = this.M; s.winner = w; if (M.teams && w >= 0) s.rounds[w]++;
    const over = !M.best || w >= 0 && s.rounds[w] > M.best / 2 || s.round >= ROUNDS; if (over && M.best) s.winner = s.rounds[0] === s.rounds[1] ? -1 : s.rounds[0] > s.rounds[1] ? 0 : 1;
    s.phase = over ? "over" : "break"; s.time = BREAK; this.on({k:over ? "over" : "end", w:s.winner});
  }

  // ---- training drones ----
  grid() {
    if (this.nav) return this.nav; const S = .15, m = this.map, xs = m.boundary.map(p => p[0]), zs = m.boundary.map(p => p[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), W = Math.ceil((Math.max(...xs) - x0) / S) + 1, H = Math.ceil((Math.max(...zs) - z0) / S) + 1, ok = [];
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) ok.push(free(m, [x0 + i * S, z0 + j * S], .27));
    return this.nav = {S, x0, z0, W, H, ok, at:n => [x0 + n % W * S, z0 + Math.floor(n / W) * S], near:p => { let b = -1, d = 1e9; ok.forEach((o, n) => { if (!o) return; const e = Math.hypot(x0 + n % W * S - p[0], z0 + Math.floor(n / W) * S - p[1]); if (e < d) { d = e; b = n; } }); return b; }};
  }
  path(from, to) {
    const g = this.grid(), a = g.near(from), b = g.near(to); if (a < 0 || b < 0) return []; const prev = new Map([[a, -1]]), q = [a];
    for (let h = 0; h < q.length && !prev.has(b); h++) { const n = q[h], x = n % g.W; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const nx = x + dx, m = n + dx + dy * g.W; if (nx < 0 || nx >= g.W || m < 0 || m >= g.ok.length || !g.ok[m] || prev.has(m)) continue; if (dx && dy && !(g.ok[n + dx] && g.ok[n + dy * g.W])) continue; prev.set(m, n); q.push(m); } }
    if (!prev.has(b)) return []; const out = []; for (let n = b; n !== a && n >= 0; n = prev.get(n)) out.unshift(g.at(n)); return out;
  }
  goal(p, foe) {
    const s = this.s, own = s.flags[p.team], other = s.flags[1 - p.team];
    if (s.mode === "ctf") return p.carry >= 0 ? this.map.bases[p.team] : own.by !== null || !own.home ? own.at : this.ai.get(p.id).role ? other.at : foe ? foe.at : other.at;
    if (s.mode === "dom") { const z = s.zones.filter(z => z.team !== p.team); return (z.length ? z : s.zones).slice().sort((a, b) => dist(a.at, p.at) - dist(b.at, p.at))[0]?.at; }
    if (s.mode === "crate" && s.crate) return s.crate.at; return foe?.at;
  }
  bots(dt) {
    const s = this.s; let n = 0;
    for (const p of s.players) { if (!p.bot) continue; const k = n++; let ai = this.ai.get(p.id); if (!ai) this.ai.set(p.id, ai = {role:k % 2 === 0, think:0, aim:1.2, strafe:0});
      if (s.phase === "over" || !p.alive) { p.y = 1.35 + (k % 3) * .25; continue; }
      if (s.phase !== "play") { // between rounds they fly back to their own start
        p.y = 1.3 + (k % 3) * .25 + Math.sin(this.clock * 1.7 + k * 2) * .08; if (dist(p.at, p.home) < .6) { ai.path = []; ai.think = 0; continue; }
        if ((ai.think -= dt) <= 0) { ai.think = 1; ai.path = this.path(p.at, p.home); if (!ai.path?.length) ai.path = [p.home]; } const w = ai.path?.[0]; if (w) { const d = dist(w, p.at), m = 1.1 * dt; if (d <= m + .03) { p.at = w; ai.path.shift(); } else p.at = [p.at[0] + (w[0] - p.at[0]) / d * m, p.at[1] + (w[1] - p.at[1]) / d * m]; p.yaw = Math.atan2(p.at[0] - w[0], p.at[1] - w[1]); } continue;
      }
      p.y = 1.3 + (k % 3) * .25 + Math.sin(this.clock * 1.7 + k * 2) * .08;
      const foes = s.players.filter(q => this.has(q) && enemies(s, p, q)).sort((a, b) => dist(a.at, p.at) - dist(b.at, p.at)), seen = foes.find(f => f.shield <= 0 && dist(f.at, p.at) < 9 && clearView(this.map, [p.at[0], p.y, p.at[1]], [f.at[0], f.y * .85, f.at[1]]));
      if ((ai.think -= dt) <= 0) { ai.think = .9 + this.rnd() * .6; const g = this.goal(p, foes[0]); ai.path = g ? this.path(p.at, g) : []; }
      // Keeps off real people: a drone never closes in below an arm's length, but may always back away.
      const next = ai.path?.[0], close = next && s.players.some(f => f !== p && f.alive && dist(f.at, p.at) < (f.bot ? .75 : 1) && (!f.bot || f.id < p.id) && dist(f.at, next) < dist(f.at, p.at)), hold = seen && (s.mode === "tdm" || s.mode === "ffa" || s.mode === "gun") && dist(seen.at, p.at) < 2.6;
      if (next && !close && !hold) { const d = dist(next, p.at), m = .75 * dt; if (d <= m + .03) { p.at = next; ai.path.shift(); } else p.at = [p.at[0] + (next[0] - p.at[0]) / d * m, p.at[1] + (next[1] - p.at[1]) / d * m]; }
      const look = seen ? seen.at : next || p.at, want = Math.atan2(p.at[0] - look[0], p.at[1] - look[1]); if (seen || next) { let d = (want - p.yaw) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; p.yaw += d * Math.min(1, dt * 5); }
      if (!seen) { ai.aim = Math.min(1.2, ai.aim + dt); continue; }
      if ((ai.aim -= dt) > 0) continue; ai.aim = .8 + this.rnd() * .7; const d = dist(seen.at, p.at), hit = this.rnd() < .62 - d * .05;
      this.on({k:"shot", a:p.id, w:3, o:[p.at[0], p.y - .1, p.at[1]], e:[seen.at[0] + (hit ? 0 : this.rnd() - .5), seen.y * .8 + (hit ? 0 : (this.rnd() - .5) * .6), seen.at[1] + (hit ? 0 : this.rnd() - .5)]}); if (hit) this.hurt(seen, 7, p);
    }
  }
}
/** Shares people out over two teams. Random, or keeps what they chose and only fills in the undecided. */
export function shareTeams(people, random, rnd = Math.random) {
  const list = [...people], n = [0, 0]; if (random) for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  const start = Math.floor(rnd() * 2); for (const p of list) if (!random && (p.team === 0 || p.team === 1)) n[p.team]++; else p.team = -1;
  for (const p of list) if (p.team === -1) { p.team = n[0] === n[1] ? (random ? (start + n[0]) % 2 : 0) : n[0] < n[1] ? 0 : 1; n[p.team]++; }
  return people;
}

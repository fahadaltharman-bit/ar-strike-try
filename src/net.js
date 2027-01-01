// Phones talk to each other directly (WebRTC). A public meeting server only introduces them by room code; game data does not pass through it.
import Peer from "peerjs";
const PREFIX = "arstrike-try-v1-", OPTS = () => { const q = new URLSearchParams(location.search).get("peer"); if (!q) return {}; const u = new URL(q); return {host:u.hostname, port:+u.port, path:"/", secure:false}; };
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789", newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), x => LETTERS[x % LETTERS.length]).join("");
export const cleanCode = t => (t || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
const WHY = {"peer-unavailable":"ما لقينا غرفة بهذا الرمز", "browser-incompatible":"هذا المتصفح ما يدعم اللعب الجماعي"};

/** on: {message(id, data), join(id), leave(id)} */
export class Host {
  constructor(on) { this.on = on; this.links = new Map(); this.n = 0; }
  open(tries = 3) {
    return new Promise((ok, no) => {
      this.code = newCode(); const peer = this.peer = new Peer(PREFIX + this.code, {debug:0, ...OPTS()}), late = setTimeout(() => { peer.destroy(); no(new Error("ما قدرنا نفتح الغرفة. تأكد من الإنترنت")); }, 15000);
      peer.on("open", () => { clearTimeout(late); ok(this.code); });
      peer.on("error", e => { if (e.type === "unavailable-id" && tries) { clearTimeout(late); peer.destroy(); this.open(tries - 1).then(ok, no); } else if (e.type !== "peer-unavailable") { clearTimeout(late); no(new Error(WHY[e.type] || "ما قدرنا نفتح الغرفة. تأكد من الإنترنت")); } });
      // The room stays open to newcomers even if the meeting server drops for a moment.
      peer.on("disconnected", () => { if (!peer.destroyed) setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 1500); });
      peer.on("connection", c => {
        const id = "g" + ++this.n; const gone = () => { if (this.links.delete(id)) this.on.leave(id); };
        c.on("open", () => { this.links.set(id, {c, seen:Date.now()}); this.on.join(id); });
        c.on("data", d => { const l = this.links.get(id); if (!l || typeof d !== "object" || !d) return; l.seen = Date.now(); if (d.k !== "ping") this.on.message(id, d); });
        c.on("close", gone); c.on("error", gone);
      });
      this.watch = setInterval(() => { for (const [id, l] of [...this.links]) { if (Date.now() - l.seen > 12000) { l.c.close(); if (this.links.delete(id)) this.on.leave(id); } } this.send({k:"ping"}); }, 2000);
    });
  }
  send(d, to) { for (const [id, l] of this.links) if (!to || id === to) if (l.c.open && (d.k !== "snap" || (l.c.dataChannel?.bufferedAmount || 0) < 60000)) l.c.send(d); }
  kick(id) { const l = this.links.get(id); if (l) { l.c.close(); this.links.delete(id); } }
  close() { clearInterval(this.watch); this.peer?.destroy(); this.links.clear(); }
}
/** on: {message(data), closed()} */
export class Guest {
  constructor(on) { this.on = on; }
  join(code) {
    return new Promise((ok, no) => {
      const peer = this.peer = new Peer({debug:0, ...OPTS()}); let open = false; const end = m => { clearTimeout(late); if (!open) { peer.destroy(); no(new Error(m)); } };
      const late = setTimeout(() => end("ما قدرنا نوصل للغرفة. خلّوا الجوالات على نفس الواي فاي وحاولوا مرة ثانية"), 15000);
      peer.on("error", e => end(WHY[e.type] || "ما قدرنا نوصل للغرفة. تأكد من الإنترنت"));
      peer.on("open", () => {
        const c = this.c = peer.connect(PREFIX + code, {reliable:true, serialization:"json"});
        c.on("open", () => { open = true; clearTimeout(late); this.seen = Date.now(); this.beat = setInterval(() => { if (Date.now() - this.seen > 12000) return this.lost(); this.send({k:"ping"}); }, 2000); ok(); });
        c.on("data", d => { this.seen = Date.now(); if (d && d.k !== "ping") this.on.message(d); }); c.on("close", () => open && this.lost());
      });
    });
  }
  lost() { if (this.dead) return; this.close(); this.on.closed(); }
  send(d) { if (this.c?.open) this.c.send(d); }
  close() { this.dead = true; clearInterval(this.beat); this.peer?.destroy(); }
}

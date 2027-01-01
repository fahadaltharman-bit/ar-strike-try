// Floors drawn before, kept on this phone for a week so they need not be drawn again.
const KEY = "places", WEEK = 7 * 864e5, KEEP = 6;
export function places() { try { return (JSON.parse(localStorage.getItem(KEY)) || []).filter(p => p.corners?.length > 2 && Date.now() - p.at < WEEK); } catch { return []; } }
const write = l => { for (;;) try { localStorage.setItem(KEY, JSON.stringify(l)); return true; } catch { const old = [...l].reverse().find(p => p.photos); if (!old) return false; delete old.photos; } }; // full: drop the oldest pictures first
export function keep(p) { const l = places().filter(x => x.id !== p.id); l.unshift({...p, at:Date.now()}); return write(l.slice(0, KEEP)); }
export const forget = id => write(places().filter(p => p.id !== id));
export const rename = (id, name) => write(places().map(p => p.id === id ? {...p, name} : p));
/** First corner drawn and the one farthest from it: the two spots a phone aims at to find the floor again. */
export function refs(corners) { let b = 1, d = 0; corners.forEach((c, i) => { const e = Math.hypot(c[0] - corners[0][0], c[1] - corners[0][1]); if (e > d) { d = e; b = i; } }); return [0, b]; }
export const ago = t => { const d = Math.floor((Date.now() - t) / 864e5), h = Math.floor((Date.now() - t) / 36e5); return d > 1 ? `قبل ${d} أيام` : d === 1 ? "أمس" : h ? "اليوم" : "قبل شوي"; };

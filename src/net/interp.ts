/** Estimates another machine's clock from message timestamps, using the fastest trip seen lately. */
export class Clock {
  private off = Infinity;
  sync(remote: number) {
    const d = performance.now() - remote;
    this.off = Math.min(Number.isFinite(this.off) ? this.off + 0.15 : d, d);
  }
  get now() { return performance.now() - (Number.isFinite(this.off) ? this.off : performance.now()); }
}
/** How far behind the sender we render, so there is nearly always a newer sample to move toward. */
export const DELAY = 110;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Timestamped samples blended between updates. Index `angle` is treated as a yaw. */
export class Track {
  private s: { t: number; v: number[] }[] = [];
  constructor(private angle: number) {}
  push(t: number, v: number[]) {
    const last = this.s[this.s.length - 1];
    if (last && t <= last.t) return;
    this.s.push({ t, v });
    if (this.s.length > 12) this.s.shift();
  }
  get empty() { return !this.s.length; }
  at(t: number, out: number[]) {
    const s = this.s;
    let i = s.length - 1;
    while (i > 0 && s[i - 1].t > t) i--;
    const b = s[i], a = s[i - 1];
    // Slightly past the newest sample: carry on in a straight line, but not for long
    const k = a ? Math.min(1 + 120 / (b.t - a.t), Math.max(0, (t - a.t) / (b.t - a.t))) : 1;
    for (let j = 0; j < b.v.length; j++) out[j] = !a ? b.v[j] : j === this.angle ? a.v[j] + wrap(b.v[j] - a.v[j]) * k : a.v[j] + (b.v[j] - a.v[j]) * k;
    return out;
  }
}

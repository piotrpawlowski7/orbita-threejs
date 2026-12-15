// Procedural sound effects with Web Audio: no sample files.
export class Sfx {
  constructor() { this.ctx = null; this.on = true; }

  unlock() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain(); this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.25;
    this.master.connect(comp).connect(ctx.destination);
    const len = ctx.sampleRate * 3, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    const bb = ctx.createBuffer(1, len, ctx.sampleRate), bd = bb.getChannelData(0);
    for (let i = 0; i < len; i++) { b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[i] = b * 3.5; }
    this.brownBuf = bb;
    if (ctx.state !== 'running') ctx.resume();
  }
  setOn(v) { this.on = v; if (this.master) this.master.gain.value = v ? 0.9 : 0; }
  get ok() { return this.ctx && this.on; }

  _noise(brown = false) {
    const s = this.ctx.createBufferSource();
    s.buffer = brown ? this.brownBuf : this.noiseBuf; s.loop = true;
    return s;
  }
  _env(g, t, peak, attack, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  // size ~0.1 (bomblet) .. 1 (big bomb) .. 3 (nuke)
  boom(size = 0.5, delay = 0) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime + delay, s = Math.min(size, 3);
    const n = this._noise(), lp = c.createBiquadFilter(), g = c.createGain();
    lp.type = 'lowpass'; lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(600 + s * 1800, t);
    lp.frequency.exponentialRampToValueAtTime(50 + s * 10, t + 0.4 + s * 1.2);
    this._env(g, t, Math.min(1.2, 0.35 + s * 0.45), 0.006, 0.5 + s * 1.6);
    n.connect(lp).connect(g).connect(this.master);
    n.start(t, Math.random() * 2); n.stop(t + 0.6 + s * 2);
    const o = c.createOscillator(), og = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(95 + 30 / (0.4 + s), t);
    o.frequency.exponentialRampToValueAtTime(28, t + 0.35 + s * 0.6);
    this._env(og, t, Math.min(1.3, 0.5 + s * 0.5), 0.004, 0.35 + s * 0.9);
    o.connect(og).connect(this.master);
    o.start(t); o.stop(t + 0.5 + s * 1.2);
    const cr = this._noise(), hp = c.createBiquadFilter(), cg = c.createGain();
    hp.type = 'highpass'; hp.frequency.value = 1800;
    this._env(cg, t, 0.25 + s * 0.1, 0.002, 0.08 + s * 0.05);
    cr.connect(hp).connect(cg).connect(this.master);
    cr.start(t, Math.random() * 2); cr.stop(t + 0.3);
  }

  rumble(dur = 2, level = 0.6, delay = 0) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime + delay;
    const n = this._noise(true), lp = c.createBiquadFilter(), g = c.createGain();
    lp.type = 'lowpass'; lp.frequency.value = 140;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + Math.min(0.4, dur * 0.2));
    g.gain.setValueAtTime(level, t + dur * 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(lp).connect(g).connect(this.master);
    n.start(t, Math.random()); n.stop(t + dur + 0.1);
  }

  crumble(size = 0.5) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime;
    const n = this._noise(), bp = c.createBiquadFilter(), g = c.createGain();
    bp.type = 'bandpass'; bp.frequency.value = 300 + Math.random() * 300; bp.Q.value = 0.8;
    const d = 0.8 + size * 1.5;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18 + size * 0.2, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    n.connect(bp).connect(g).connect(this.master);
    n.start(t, Math.random() * 2); n.stop(t + d + 0.05);
  }

  whistle(dur) {
    if (!this.ok) return null;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(1400 + Math.random() * 200, t);
    o.frequency.exponentialRampToValueAtTime(380, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.045, t + Math.min(0.3, dur * 0.4));
    g.gain.setValueAtTime(0.045, t + dur * 0.9);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.1);
    return { stop: () => { try { g.gain.cancelScheduledValues(c.currentTime); g.gain.setTargetAtTime(0.0001, c.currentTime, 0.02); o.stop(c.currentTime + 0.1); } catch { /* already stopped */ } } };
  }

  pop() {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.12);
    this._env(g, t, 0.35, 0.003, 0.14);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.2);
  }

  laser() {
    if (!this.ok) return null;
    const c = this.ctx, t = c.currentTime;
    const out = c.createGain(); out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.16, t + 0.06);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 2.5;
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 13; lg.gain.value = 500;
    lfo.connect(lg).connect(bp.frequency);
    const o1 = c.createOscillator(), o2 = c.createOscillator();
    o1.type = 'sawtooth'; o1.frequency.value = 92; o2.type = 'square'; o2.frequency.value = 184.7;
    const n = this._noise(), hp = c.createBiquadFilter(), ng = c.createGain();
    hp.type = 'highpass'; hp.frequency.value = 3500; ng.gain.value = 0.25;
    o1.connect(bp); o2.connect(bp); bp.connect(out);
    n.connect(hp).connect(ng).connect(out);
    out.connect(this.master);
    [o1, o2, lfo, n].forEach((s) => s.start(t));
    return {
      stop: () => {
        const now = c.currentTime;
        out.gain.cancelScheduledValues(now); out.gain.setTargetAtTime(0.0001, now, 0.04);
        [o1, o2, lfo, n].forEach((s) => s.stop(now + 0.25));
      },
    };
  }

  click() {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.frequency.value = 1200; this._env(g, t, 0.05, 0.002, 0.04);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.06);
  }
}

// Audio: generative synth (Web Audio) or microphone, both analysed with an FFT
// that drives the visuals (bass / mid / high / beat + raw spectrum).
const mtof = m => 440 * 2 ** ((m - 69) / 12);

class Synth {
  constructor(ctx, analyser) {
    this.ctx = ctx; this.bpm = 122; this.step = 0;
    this.master = ctx.createGain(); this.master.gain.value = 0;
    this.master.gain.setTargetAtTime(0.75, ctx.currentTime, 0.6);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.15;
    this.master.connect(comp); comp.connect(ctx.destination); comp.connect(analyser);
    this.out = comp;

    this.delay = ctx.createDelay(1); this.delay.delayTime.value = (60 / this.bpm) * 0.75;
    const fb = ctx.createGain(); fb.gain.value = 0.38;
    const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 2600;
    this.delay.connect(dlp); dlp.connect(fb); fb.connect(this.delay); dlp.connect(this.master);

    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Am – F – C – G
    this.chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
    this.roots = [33, 29, 36, 31];
  }
  start() { this.next = this.ctx.currentTime + 0.12; this.timer = setInterval(() => this.tick(), 25); }
  stop() {
    clearInterval(this.timer);
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(0, t, 0.08);
    setTimeout(() => { this.master.disconnect(); this.out.disconnect(); }, 700);
  }
  tick() {
    const spb = 60 / this.bpm / 4;
    while (this.next < this.ctx.currentTime + 0.12) { this.play(this.step, this.next, spb); this.next += spb; this.step++; }
  }
  play(s, t, spb) {
    const barN = Math.floor(s / 16), bar = barN % 4, st = s % 16, section = barN % 8;
    const chord = this.chords[bar];
    const drums = barN >= 2 && section !== 7;
    if (st === 0) this.pad(t, chord, spb * 16);
    if (drums && st % 4 === 0) this.kick(t);
    if (barN >= 1) { if (st % 4 === 2) this.hat(t, 0.16, 0.07); else if (st % 2 === 1) this.hat(t, 0.045, 0.03); }
    if (drums && (st === 4 || st === 12)) this.clap(t);
    const bp = [1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1];
    if (barN >= 2 && bp[st]) this.bass(t, mtof(this.roots[bar] + (st === 14 ? 12 : 0)));
    if (st % 2 === 0 && Math.random() < 0.7) this.pluck(t, mtof(chord[(st / 2) % 3] + (st % 8 === 0 ? 24 : 12)));
  }
  env(g, t, peak, a, dec) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }
  kick(t) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
    this.env(g, t, 1.0, 0.002, 0.42);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.5);
  }
  noiseHit(t, type, freq, q, peak, dec) {
    const c = this.ctx, n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    n.buffer = this.noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
    this.env(g, t, peak, 0.001, dec);
    n.connect(f); f.connect(g); g.connect(this.master);
    n.start(t, Math.random() * 0.5); n.stop(t + dec + 0.05);
    return g;
  }
  hat(t, v, dec) { this.noiseHit(t, 'highpass', 8000, 0.7, v, dec); }
  clap(t) { const g = this.noiseHit(t, 'bandpass', 1600, 0.8, 0.35, 0.18); g.connect(this.delay); }
  bass(t, f) {
    const c = this.ctx, o = c.createOscillator(), lp = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o.frequency.value = f;
    lp.type = 'lowpass'; lp.Q.value = 9;
    lp.frequency.setValueAtTime(2200, t); lp.frequency.exponentialRampToValueAtTime(160, t + 0.18);
    this.env(g, t, 0.22, 0.004, 0.22);
    o.connect(lp); lp.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.3);
  }
  pluck(t, f) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    this.env(g, t, 0.07, 0.003, 0.25);
    o.connect(g); g.connect(this.master); g.connect(this.delay); o.start(t); o.stop(t + 0.3);
  }
  pad(t, chord, dur) {
    const c = this.ctx, lp = c.createBiquadFilter(), g = c.createGain();
    lp.type = 'lowpass'; lp.frequency.value = 900;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.8);
    g.gain.setTargetAtTime(0.0001, t + dur - 0.3, 0.25);
    lp.connect(g); g.connect(this.master);
    for (const m of chord) for (const det of [-8, 8]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = det;
      o.connect(lp); o.start(t); o.stop(t + dur + 1.2);
    }
  }
}

export class AudioEngine {
  constructor() {
    this.ctx = null; this.analyser = null; this.mode = null;
    this.freq = new Uint8Array(256);
    this.bass = 0; this.mid = 0; this.high = 0; this.level = 0; this.beat = 0;
    this._bassAvg = 0; this._lastBeat = 0;
  }
  _ensure() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.72;
  }
  async startMic() {
    this.stop(); this._ensure(); await this.ctx.resume();
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } });
    this.micSrc = this.ctx.createMediaStreamSource(this.stream);
    this.micSrc.connect(this.analyser);
    this.mode = 'mic';
  }
  startSynth() {
    this.stop(); this._ensure(); this.ctx.resume();
    this.synth = new Synth(this.ctx, this.analyser); this.synth.start();
    this.mode = 'synth';
  }
  stop() {
    if (this.synth) { this.synth.stop(); this.synth = null; }
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.micSrc.disconnect(); this.stream = null; }
    this.mode = null;
  }
  update(dt) {
    const f = this.freq;
    if (!this.mode) {
      for (let i = 0; i < f.length; i++) f[i] *= 0.9;
      const k = Math.exp(-dt * 4);
      this.bass *= k; this.mid *= k; this.high *= k; this.level *= k; this.beat *= Math.exp(-dt * 6);
      return;
    }
    this.analyser.getByteFrequencyData(f);
    const avg = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += f[i]; return s / ((b - a) * 255); };
    this.bass = avg(0, 4); this.mid = avg(4, 40); this.high = avg(40, 128);
    this.level = this.bass * 0.5 + this.mid * 0.35 + this.high * 0.15;
    this._bassAvg += (this.bass - this._bassAvg) * 0.04;
    const now = performance.now();
    if (this.bass > this._bassAvg * 1.18 + 0.04 && this.bass > 0.35 && now - this._lastBeat > 230) {
      this.beat = 1; this._lastBeat = now;
    }
    this.beat *= Math.exp(-dt * 6);
  }
}

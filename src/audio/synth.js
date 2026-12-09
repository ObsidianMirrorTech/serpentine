/**
 * Procedural Web Audio synth: eat blips, combo arpeggios, power-up sweeps,
 * death thud, wall bump, crystal shatter and UI clicks. All sounds
 * synthesized at runtime — zero audio assets.
 * @module audio/synth
 */

export class Synth {
  constructor() {
    /** @type {AudioContext|null} */
    this.ctx = null;
    this.master = null;
    this.muted = false;
  }

  /** Lazily create the AudioContext (must follow a user gesture). */
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx;
    }
    const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(this.ctx.destination);
    return this.ctx;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  _env(gainNode, t0, a, peak, d) {
    const g = gainNode.gain;
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a);
    g.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  }

  _tone(type, freq, t0, a, peak, d, dest, detune = 0) {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    osc.detune.value = detune;
    this._env(g, t0, a, peak, d);
    osc.connect(g);
    g.connect(dest ?? this.master);
    osc.start(t0);
    osc.stop(t0 + a + d + 0.05);
  }

  _noise(t0, dur, peak, filterFreq) {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = filterFreq;
    const g = ctx.createGain();
    this._env(g, t0, 0.005, peak, dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.master);
    src.start(t0);
  }

  eat(comboLevel) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    const base = 420 * Math.pow(1.12, Math.min(comboLevel, 12));
    this._tone('square', base, t, 0.005, 0.22, 0.09);
    this._tone('square', base * 1.5, t + 0.05, 0.005, 0.16, 0.08);
  }

  golden() {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    [660, 880, 1100, 1320].forEach((f, i) => {
      this._tone('triangle', f, t + i * 0.06, 0.005, 0.2, 0.12);
    });
  }

  power(kind) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    if (kind === 'ring') {
      this._tone('sawtooth', 300, t, 0.02, 0.14, 0.5);
      this._sweep(300, 1200, t, 0.45, 0.12);
    } else if (kind === 'chill') {
      this._sweep(900, 250, t, 0.6, 0.14);
    } else if (kind === 'prism') {
      [520, 660, 780, 1040].forEach((f, i) => {
        this._tone('sawtooth', f, t + i * 0.045, 0.01, 0.12, 0.2, undefined, i * 8);
      });
    }
  }

  _sweep(f0, f1, t0, dur, peak) {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    this._env(g, t0, 0.02, peak, dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.1);
  }

  die() {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    this._tone('sawtooth', 220, t, 0.01, 0.3, 0.7);
    this._sweep(220, 40, t, 0.8, 0.25);
    this._noise(t, 0.4, 0.25, 900);
  }

  bump() {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    this._tone('sine', 90, t, 0.004, 0.25, 0.12);
    this._noise(t, 0.08, 0.12, 500);
  }

  shatter() {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    this._noise(t, 0.25, 0.2, 4000);
    this._tone('triangle', 1400, t, 0.004, 0.1, 0.2);
  }

  crystalSpawn() {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    this._tone('sine', 180, t, 0.05, 0.12, 0.6);
    this._sweep(120, 320, t, 0.5, 0.08);
  }

  click() {
    const ctx = this.ensure();
    if (!ctx) return;
    this._tone('square', 880, ctx.currentTime, 0.003, 0.08, 0.04);
  }
}
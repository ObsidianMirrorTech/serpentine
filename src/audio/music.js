/**
 * Procedural background music: 12 seamless loops across 6 moods, all
 * synthesized at runtime — zero audio assets, zero dependencies.
 *
 * The engine is a lookahead scheduler (the "two clocks" pattern): a 25 ms
 * timer schedules every note ~120 ms ahead against the precise
 * AudioContext clock, so loops are gap-free and drift-free — the loop point
 * is mathematically exact. Each track is a fixed step pattern (16th notes ×
 * bars) that wraps forever; patterns resolve back to their tonic at the loop
 * point so repetition feels natural rather than mechanical.
 *
 * Moods (2 tracks each):
 *   drift   — ambient pads + sparse bells; menus, unwinding
 *   pulse   — mid-tempo arpeggios; focused, clean runs
 *   drive   — driving basslines; tight corridors, combo chains
 *   void    — dark, sparse, sub-heavy; the Blank, the edge
 *   crystal — shimmering bells; the classic arena
 *   neon    — retro synthwave; the arcade high-score chase
 *
 * Signal path: voices → trackGain (per-track fade = instant switching)
 * → bus (music level + gameplay ducking) → synth.master (global mute).
 * Shell-side only: never touches sim state or the replay log.
 *
 * @module audio/music
 */

/** Music level under the master bus; ducked while playing/countdown. */
const MUSIC_GAIN = 0.22;
const DUCK_GAIN = 0.085;

/** Scheduler timing: lookahead window + timer interval. */
const LOOKAHEAD_S = 0.12;
const TICK_MS = 25;

/** Mood parameter sets: chord colour + per-voice character. */
export const MOODS = Object.freeze({
  drift: Object.freeze({
    chord: [0, 3, 7, 10], pad: 'sine', padGain: 0.10,
    bass: 'drone', bassWave: 'sine',
    lead: 'pluck', leadWave: 'sine',
    perc: 'none', leadOct: 12, filter: 2400,
  }),
  pulse: Object.freeze({
    chord: [0, 4, 7, 11], pad: 'triangle', padGain: 0.05,
    bass: 'beat', bassWave: 'triangle',
    lead: 'arp8', leadWave: 'square',
    perc: 'soft', leadOct: 12, filter: 3200,
  }),
  drive: Object.freeze({
    chord: [0, 3, 7, 10], pad: 'sawtooth', padGain: 0.035,
    bass: 'eighth', bassWave: 'sawtooth',
    lead: 'arp16', leadWave: 'sawtooth',
    perc: 'four', leadOct: 12, filter: 3600,
  }),
  void: Object.freeze({
    chord: [0, 3, 7, 12], pad: 'sine', padGain: 0.09,
    bass: 'sub', bassWave: 'sine',
    lead: 'sparse', leadWave: 'triangle',
    perc: 'none', leadOct: 12, filter: 1500,
  }),
  crystal: Object.freeze({
    chord: [0, 4, 7, 11], pad: 'sine', padGain: 0.06,
    bass: 'half', bassWave: 'sine',
    lead: 'shimmer', leadWave: 'sine',
    perc: 'none', leadOct: 24, filter: 5200,
  }),
  neon: Object.freeze({
    chord: [0, 4, 7, 10], pad: 'sawtooth', padGain: 0.03,
    bass: 'octave', bassWave: 'sawtooth',
    lead: 'arp8', leadWave: 'square',
    perc: 'hat8', leadOct: 12, filter: 3000,
  }),
});

/**
 * The 12 tracks. `prog` = per-bar chord roots in semitones from `root`
 * (cycled over the bar loop); `root` = tonic frequency in Hz (bass
 * register). `name` = the track's full name — the MUSIC picker labels are
generated from TRACKS (single source of truth), no hardcoded SONG N text.
 */
export const TRACKS = Object.freeze([
  // Drift — ambient, spacious. Menus, unwinding, letting the world breathe.
  { id: 1, name: 'Slow Tide', mood: 'drift', bpm: 68, bars: 4, root: 110.00, prog: [0, 8, 3, 10] },
  { id: 2, name: 'Amber Drift', mood: 'drift', bpm: 60, bars: 4, root: 98.00, prog: [0, 5, 3, 8] },
  // Pulse — mid-tempo focus. The clean-run hum.
  { id: 3, name: 'Clean Run', mood: 'pulse', bpm: 100, bars: 4, root: 110.00, prog: [0, 5, 8, 3] },
  { id: 4, name: 'Steady Signal', mood: 'pulse', bpm: 112, bars: 4, root: 123.47, prog: [0, 3, 8, 5] },
  // Drive — fast and insistent. Tight corridors, combo chains.
  { id: 5, name: 'Tight Corridors', mood: 'drive', bpm: 128, bars: 4, root: 82.41, prog: [0, 8, 3, 10] },
  { id: 6, name: 'Combo Chain', mood: 'drive', bpm: 140, bars: 4, root: 92.50, prog: [0, 10, 8, 5] },
  // Void — dark and sparse. The Blank, the edge, nowhere to go.
  { id: 7, name: 'The Blank', mood: 'void', bpm: 84, bars: 4, root: 73.42, prog: [0, 1, 0, 3] },
  { id: 8, name: 'Nowhere To Go', mood: 'void', bpm: 96, bars: 4, root: 65.41, prog: [0, 0, 5, 3] },
  // Crystal — shimmering bells. The classic arena, light on its feet.
  { id: 9, name: 'Light On Its Feet', mood: 'crystal', bpm: 104, bars: 4, root: 130.81, prog: [0, 5, 9, 7] },
  { id: 10, name: 'Classic Arena', mood: 'crystal', bpm: 120, bars: 4, root: 146.83, prog: [0, 7, 9, 5] },
  // Neon — retro arcade. Cabinet glow, high-score chase.
  { id: 11, name: 'Cabinet Glow', mood: 'neon', bpm: 118, bars: 4, root: 110.00, prog: [0, 7, 9, 5] },
  { id: 12, name: 'High-Score Chase', mood: 'neon', bpm: 132, bars: 4, root: 123.47, prog: [0, 5, 7, 3] },
]);

/** Deterministic per-(track, bar, step) pseudo-random in [0, 1). */
function rand01(id, bar, s) {
  let h = (Math.imul(id, 374761393) + Math.imul(bar, 668265263) + Math.imul(s, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Equal-tempered frequency `n` semitones above `root`. */
const semi = (root, n) => root * Math.pow(2, n / 12);

export class MusicEngine {
  /**
   * @param {{ctx: AudioContext|null, ensure(): (AudioContext|null),
   *          master: GainNode}} synth the shared SFX synth (owns the ctx)
   */
  constructor(synth) {
    /** @type {{ctx: AudioContext|null, ensure: Function, master: GainNode}} */
    this.synth = synth;
    /** @type {number} 0 = off, 1..TRACKS.length */
    this.trackId = 0;
    /** @type {number|null} scheduler interval handle */
    this.timer = null;
    this.step = 0;
    this.nextTime = 0;
    /** @type {GainNode|null} per-track fade node */
    this.trackGain = null;
    /** @type {GainNode|null} music bus (level + duck) */
    this.bus = null;
    this.ducked = false;
    /** @type {AudioBuffer|null} shared noise buffer for hats */
    this._noiseBuf = null;
  }

  /**
   * Switch tracks instantly: 0 = OFF, 1..TRACKS.length. Safe to call
   * before any user gesture — playback actually starts in resume().
   */
  setTrack(id) {
    id = Number.isInteger(id) && id >= 0 && id <= TRACKS.length ? id : 0;
    if (id === this.trackId && (id === 0 || this.timer)) return;
    this._fadeOut();
    this.trackId = id;
    this.step = 0;
    this.nextTime = 0;
    if (id === 0) { this._stopTimer(); return; }
    if (!this.synth.ctx) return; // no gesture yet — resume() starts it
    this._newTrackGain();
    this._startTimer();
  }

  /** Call on first user gesture (and after tab resume): start/continue playback. */
  resume() {
    if (this.trackId === 0) return;
    const ctx = this.synth.ensure();
    if (!ctx) return;
    if (!this.trackGain) this._newTrackGain();
    this._startTimer();
  }

  /** Duck the music level during gameplay. No-op when unchanged. */
  duck(on) {
    on = !!on;
    if (on === this.ducked) return;
    this.ducked = on;
    const ctx = this.synth.ctx;
    if (ctx && this.bus) {
      this.bus.gain.setTargetAtTime(on ? DUCK_GAIN : MUSIC_GAIN, ctx.currentTime, 0.12);
    }
  }

  _newTrackGain() {
    const ctx = this.synth.ctx;
    if (!this.bus) {
      this.bus = ctx.createGain();
      this.bus.gain.value = this.ducked ? DUCK_GAIN : MUSIC_GAIN;
      this.bus.connect(this.synth.master);
    }
    this.trackGain = ctx.createGain();
    this.trackGain.gain.value = 1;
    this.trackGain.connect(this.bus);
  }

  _fadeOut() {
    const g = this.trackGain;
    this.trackGain = null;
    if (!g || !this.synth.ctx) return;
    const t = this.synth.ctx.currentTime;
    g.gain.setTargetAtTime(0.0001, t, 0.05);
    setTimeout(() => { try { g.disconnect(); } catch { /* already gone */ } }, 400);
  }

  _stopTimer() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  _startTimer() {
    if (this.timer || !this.synth.ctx || !this.trackGain) return;
    const ctx = this.synth.ctx;
    // Re-anchor after suspension/stalls so we never schedule into the past.
    if (!this.nextTime || this.nextTime < ctx.currentTime) {
      this.nextTime = ctx.currentTime + 0.05;
    }
    this.timer = setInterval(() => this._tick(), TICK_MS);
  }

  _tick() {
    const ctx = this.synth.ctx;
    const tr = TRACKS[this.trackId - 1];
    if (!ctx || !tr || !this.trackGain) return;
    const stepDur = 60 / tr.bpm / 4; // 16th notes
    const total = tr.bars * 16;
    while (this.nextTime < ctx.currentTime + LOOKAHEAD_S) {
      this._scheduleStep(tr, this.step, this.nextTime, stepDur);
      this.step = (this.step + 1) % total;
      this.nextTime += stepDur;
    }
  }

  /** Schedule every voice for one 16th-note step. */
  _scheduleStep(tr, step, t, stepDur) {
    const mood = MOODS[tr.mood];
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const p = tr.prog[bar % tr.prog.length];
    const barDur = stepDur * 16;
    const chord = mood.chord.map((iv) => semi(tr.root, p + iv));

    if (s === 0) this._pad(chord, t, barDur * 0.96, mood);

    // Bass
    const bassAt = (oct = 0, dur = stepDur * 1.7) => this._bass(semi(tr.root, p + oct), t, dur, mood);
    switch (mood.bass) {
      case 'drone': if (s === 0) bassAt(0, barDur * 0.95); break;
      case 'sub': if (s === 0) bassAt(-12, barDur * 0.98); break;
      case 'beat': if (s === 0 || s === 8) bassAt(0, stepDur * 3.5); break;
      case 'half': if (s === 0 || s === 8) bassAt(0, stepDur * 7); break;
      case 'eighth': if (s % 2 === 0) bassAt(0); break;
      case 'octave': if (s % 2 === 0) bassAt(s % 4 === 0 ? 0 : 12); break;
    }

    // Lead
    const updown = [...mood.chord, ...mood.chord.slice(1, -1).reverse()];
    const leadAt = (iv, dur) => this._lead(semi(tr.root, p + iv + mood.leadOct), t, dur, mood);
    switch (mood.lead) {
      case 'arp8':
        if (s % 2 === 0) leadAt(mood.chord[(s / 2) % mood.chord.length], stepDur * 1.8);
        break;
      case 'arp16':
        leadAt(mood.chord[s % mood.chord.length], stepDur * 1.2);
        break;
      case 'shimmer':
        if (s % 2 === 0) leadAt(updown[(s / 2) % updown.length], stepDur * 1.4);
        break;
      case 'pluck':
        if (s % 4 === 0 && rand01(tr.id, bar, s) < 0.6) {
          leadAt(mood.chord[Math.floor(rand01(tr.id, bar, s + 100) * mood.chord.length)], 0.7);
        }
        break;
      case 'sparse':
        if (s % 2 === 0 && rand01(tr.id, bar, s) < 0.24) {
          leadAt(mood.chord[Math.floor(rand01(tr.id, bar, s + 100) * mood.chord.length)], 0.45);
        }
        break;
    }

    // Percussion
    switch (mood.perc) {
      case 'soft':
        if (s === 0 || s === 8) this._kick(t);
        if (s === 4 || s === 12) this._hat(t, 0.05);
        break;
      case 'four':
        if (s % 4 === 0) this._kick(t);
        if (s % 4 === 2) this._hat(t, 0.045);
        break;
      case 'hat8':
        if (s === 0) this._kick(t);
        if (s % 2 === 0) this._hat(t, 0.04);
        break;
    }
  }

  _bass(freq, t, dur, mood) {
    const ctx = this.synth.ctx;
    const osc = ctx.createOscillator();
    osc.type = mood.bassWave;
    osc.frequency.value = freq;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 750;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.30, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(filt); filt.connect(g); g.connect(this.trackGain);
    osc.start(t); osc.stop(t + dur + 0.05);
  }

  _lead(freq, t, dur, mood) {
    const ctx = this.synth.ctx;
    const osc = ctx.createOscillator();
    osc.type = mood.leadWave;
    osc.frequency.value = freq;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = mood.filter;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.13, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(filt); filt.connect(g); g.connect(this.trackGain);
    osc.start(t); osc.stop(t + dur + 0.05);
  }

  _pad(chord, t, dur, mood) {
    const ctx = this.synth.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(mood.padGain, t + Math.min(0.5, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.trackGain);
    for (const f of chord) {
      const osc = ctx.createOscillator();
      osc.type = mood.pad;
      osc.frequency.value = f;
      osc.connect(g);
      osc.start(t); osc.stop(t + dur + 0.05);
    }
  }

  _kick(t) {
    const ctx = this.synth.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.10);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.42, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    osc.connect(g); g.connect(this.trackGain);
    osc.start(t); osc.stop(t + 0.2);
  }

  _hat(t, peak) {
    const ctx = this.synth.ctx;
    if (!this._noiseBuf) {
      const len = Math.floor(ctx.sampleRate * 0.5);
      this._noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this._noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'highpass';
    filt.frequency.value = 6500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    src.connect(filt); filt.connect(g); g.connect(this.trackGain);
    src.start(t); src.stop(t + 0.08);
  }
}
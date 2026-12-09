/**
 * Particle pool for pickups, deaths, shatters and crystal spawns.
 * Fixed-capacity typed arrays; deterministic given injected time.
 * @module view/particles
 */

const MAX = 512;
const FLOATS_PER = 10; // pos3 vel3 color4 life

export class ParticleSystem {
  constructor() {
    this.data = new Float32Array(MAX * FLOATS_PER);
    this.count = 0;
    this._cursor = 0;
  }

  /**
   * Spawn a burst.
   * @param {number} x @param {number} y @param {number} z
   * @param {[number,number,number]} rgb
   * @param {number} n count
   * @param {number} speed cell-units/sec
   * @param {number} life seconds
   */
  burst(x, y, z, rgb, n, speed = 4, life = 0.7) {
    this._ensureMeta();
    for (let i = 0; i < n; i++) {
      const slot = this._cursor;
      this._cursor = (this._cursor + 1) % MAX;
      if (this.count < MAX) this.count++;
      const o = slot * FLOATS_PER;
      // deterministic-ish isotropic direction from slot index (no RNG needed)
      const phi = ((slot * 2654435761) % 1000) / 1000 * Math.PI * 2;
      const cosT = ((slot * 40503) % 1000) / 1000 * 2 - 1;
      const sinT = Math.sqrt(1 - cosT * cosT);
      const sp = speed * (0.5 + ((slot * 1103515245) % 1000) / 1000 * 0.5);
      this.data[o] = x; this.data[o + 1] = y; this.data[o + 2] = z;
      this.data[o + 3] = Math.cos(phi) * sinT * sp;
      this.data[o + 4] = cosT * sp + speed * 0.35;
      this.data[o + 5] = Math.sin(phi) * sinT * sp;
      this.data[o + 6] = rgb[0]; this.data[o + 7] = rgb[1];
      this.data[o + 8] = rgb[2]; this.data[o + 9] = 1;
      this._life[slot] = life;
      this._age[slot] = 0;
    }
  }

  _ensureMeta() {
    if (!this._life) {
      this._life = new Float32Array(MAX);
      this._age = new Float32Array(MAX);
    }
  }

  /** Advance by dt seconds; compacts dead particles. */
  update(dt) {
    this._ensureMeta();
    let w = 0;
    for (let r = 0; r < MAX; r++) {
      const o = r * FLOATS_PER;
      this._age[r] += dt;
      if (this._age[r] >= this._life[r]) continue;
      // integrate
      this.data[o] += this.data[o + 3] * dt;
      this.data[o + 1] += this.data[o + 4] * dt;
      this.data[o + 2] += this.data[o + 5] * dt;
      this.data[o + 4] -= 9.0 * dt; // gravity
      const fade = 1 - this._age[r] / this._life[r];
      this.data[o + 9] = fade;
      if (w !== r) {
        const wo = w * FLOATS_PER;
        for (let i = 0; i < FLOATS_PER; i++) this.data[wo + i] = this.data[o + i];
        this._life[w] = this._life[r];
        this._age[w] = this._age[r];
      }
      w++;
    }
    this.count = w;
  }

  reset() {
    this.count = 0;
    this._cursor = 0;
    if (this._life) {
      this._life.fill(0);
      this._age.fill(0);
    }
  }
}
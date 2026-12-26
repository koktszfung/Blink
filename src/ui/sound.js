/**
 * BLINK— Grounded Tactile Procedural Web Audio Foley Engine
 * Zero external audio files; pink/white noise buffers cached once on audio unlock.
 * Applies ±4% micro-randomization to pitch and filter cutoff so repeated gestures feel organic.
 */
export class SoundEngine {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.whiteBuf = null;
    this.pinkBuf = null;
  }

  ensure() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    if (!this.whiteBuf || !this.pinkBuf) {
      this._initNoiseBuffers(this.ctx);
    }
    return this.ctx;
  }

  _initNoiseBuffers(ctx) {
    const len = Math.floor(ctx.sampleRate * 0.35);
    const white = ctx.createBuffer(1, len, ctx.sampleRate);
    const pink = ctx.createBuffer(1, len, ctx.sampleRate);
    const wData = white.getChannelData(0);
    const pData = pink.getChannelData(0);

    // Paul Kellet's refined pink-noise filter
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      wData[i] = w;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      pData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }

    this.whiteBuf = white;
    this.pinkBuf = pink;
  }

  /** ±4% organic micro-randomization multiplier */
  _jitter() {
    return 0.96 + Math.random() * 0.08;
  }

  _playNoise(ctx, buf, { start = 0, dur = 0.04, filterType = 'bandpass', freq = 1400, Q = 1.2, gain = 0.04 }) {
    const now = ctx.currentTime + start;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const maxOffset = Math.max(0, buf.duration - dur - 0.01);
    const offset = Math.random() * maxOffset;

    const flt = ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(freq * this._jitter(), now);
    if (filterType === 'bandpass') flt.Q.setValueAtTime(Q, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(gain, now + Math.min(0.005, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0005, now + dur);

    src.connect(flt).connect(g).connect(ctx.destination);
    src.start(now, offset, dur + 0.008);
  }

  _playThud(ctx, { start = 0, dur = 0.045, f0 = 145, f1 = 58, type = 'triangle', gain = 0.075 }) {
    const now = ctx.currentTime + start;
    const j = this._jitter();
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0 * j, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, f1 * j), now + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0005, now + dur);

    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.008);
  }

  /** Soft airy 30ms high-passed paper-lift brush (1800–3500 Hz) */
  playPickup() {
    const ctx = this.ensure();
    if (!ctx) return;
    const freq = 1800 + Math.random() * 1700;
    this._playNoise(ctx, this.whiteBuf, {
      dur: 0.03,
      filterType: 'highpass',
      freq,
      gain: 0.022,
    });
  }

  /**
   * Place scrap onto board:
   * - 'opaque': warm damped cardstock thump + bandpass pink noise
   * - 'red' | 'blue': lighter body + crisper acetate whisper (+ soft double-settle on overlap)
   */
  playPlaceScrap(kind = 'opaque', createdOverlapPocket = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    if (kind === 'opaque') {
      this._playThud(ctx, { dur: 0.045, f0: 145, f1: 58, type: 'triangle', gain: 0.08 });
      this._playNoise(ctx, this.pinkBuf, {
        dur: 0.05,
        filterType: 'bandpass',
        freq: 1300,
        Q: 1.2,
        gain: 0.055,
      });
    } else {
      this._playThud(ctx, { dur: 0.035, f0: 170, f1: 75, type: 'triangle', gain: 0.05 });
      this._playNoise(ctx, this.whiteBuf, {
        dur: 0.028,
        filterType: 'bandpass',
        freq: 3100,
        Q: 1.8,
        gain: 0.032,
      });
      if (createdOverlapPocket) {
        this._playThud(ctx, { start: 0.024, dur: 0.035, f0: 120, f1: 54, type: 'sine', gain: 0.042 });
        this._playNoise(ctx, this.pinkBuf, {
          start: 0.024,
          dur: 0.032,
          filterType: 'bandpass',
          freq: 1500,
          Q: 1.3,
          gain: 0.026,
        });
      }
    }
  }

  /** Chess piece settling on thick cloth/paper: warm wooden knock + sub-thud + felt brush */
  playPlaceArrow() {
    const ctx = this.ensure();
    if (!ctx) return;
    // Two short damped wooden bandpass resonances (310 Hz & 760 Hz, Q=6)
    this._playNoise(ctx, this.pinkBuf, {
      dur: 0.032,
      filterType: 'bandpass',
      freq: 310,
      Q: 6,
      gain: 0.11,
    });
    this._playNoise(ctx, this.pinkBuf, {
      dur: 0.025,
      filterType: 'bandpass',
      freq: 760,
      Q: 6,
      gain: 0.075,
    });
    // Soft table sub-thud (105 Hz -> 50 Hz, 35ms)
    this._playThud(ctx, { dur: 0.035, f0: 105, f1: 50, type: 'sine', gain: 0.07 });
    // 15ms low-passed felt contact brush (850 Hz)
    this._playNoise(ctx, this.whiteBuf, {
      dur: 0.015,
      filterType: 'lowpass',
      freq: 850,
      gain: 0.024,
    });
  }

  /** Short dry paper slide when returning a piece to the tray or clearing */
  playReturn() {
    const ctx = this.ensure();
    if (!ctx) return;
    this._playNoise(ctx, this.pinkBuf, {
      dur: 0.035,
      filterType: 'bandpass',
      freq: 900,
      Q: 1.1,
      gain: 0.032,
    });
  }

  /** Soft dull muted double-tap for invalid Switcheroo drop (never a harsh buzzer) */
  playInvalid() {
    const ctx = this.ensure();
    if (!ctx) return;
    this._playThud(ctx, { start: 0, dur: 0.032, f0: 130, f1: 72, type: 'sine', gain: 0.055 });
    this._playThud(ctx, { start: 0.052, dur: 0.036, f0: 118, f1: 65, type: 'sine', gain: 0.048 });
  }

  /** Soft paper whisper for Blink start / Rewind / z-order pill tap */
  swish(freq = 1400, dur = 0.045, vol = 0.026) {
    const ctx = this.ensure();
    if (!ctx) return;
    this._playNoise(ctx, this.pinkBuf, {
      dur,
      filterType: 'bandpass',
      freq,
      Q: 1.3,
      gain: vol,
    });
  }

  stepTick() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const j = this._jitter();
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340 * j, now);
    osc.frequency.exponentialRampToValueAtTime(150 * j, now + 0.026);
    g.gain.setValueAtTime(0.026, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.03);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.034);
  }

  bumpTap() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const j = this._jitter();
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(580 * j, now);
    osc.frequency.exponentialRampToValueAtTime(220 * j, now + 0.05);
    g.gain.setValueAtTime(0.042, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.056);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  clashSpark() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const j = this._jitter();
    [820, 1230].forEach((f) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f * j, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.72 * j, now + 0.07);
      g.gain.setValueAtTime(0.028, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.075);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    });
  }

  freezeClick() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const j = this._jitter();
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1120 * j, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.026, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  solveChord() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.068;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.038, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.52);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.56);
    });
  }
}

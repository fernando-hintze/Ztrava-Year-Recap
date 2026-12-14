/* Generative soundtrack — one mood per section, synthesised in the browser.
   No audio files, no copyright worries, works offline. */
(function () {
  "use strict";

  const MOODS = [
    { // 0 cover
      name: "Amanecer", type: "ambient", bpm: 76, root: 57, bright: 780, gain: 0.9,
      prog: [[0, [0, 3, 7, 10]], [8, [0, 4, 7, 11]], [5, [0, 4, 7, 10]], [3, [0, 3, 7, 10]]],
    },
    { // 1 hours
      name: "Horas", type: "groove", bpm: 96, root: 53, bright: 1150, gain: 1,
      prog: [[0, [0, 3, 7, 10]], [5, [0, 4, 7, 11]], [3, [0, 4, 7, 10]], [7, [0, 3, 7, 11]]],
    },
    { // 2 km
      name: "Kilómetros", type: "pulse", bpm: 108, root: 55, bright: 1500, gain: 0.95,
      prog: [[0, [0, 4, 7, 11]], [7, [0, 4, 7, 10]], [9, [0, 3, 7, 10]], [5, [0, 4, 7, 10]]],
    },
    { // 3 months
      name: "Ritmo", type: "groove", bpm: 100, root: 50, bright: 1050, gain: 0.95,
      prog: [[0, [0, 3, 7, 10]], [8, [0, 4, 7, 10]], [5, [0, 4, 7, 11]], [3, [0, 3, 7, 10]]],
    },
    { // 4 map
      name: "Territorio", type: "ambient", bpm: 84, root: 55, bright: 720, gain: 0.9,
      prog: [[0, [0, 5, 7, 12]], [5, [0, 4, 7, 12]], [7, [0, 3, 7, 10]], [3, [0, 5, 7, 10]]],
    },
    { // 5 elevation
      name: "Cumbre", type: "ambient", bpm: 70, root: 52, bright: 620, gain: 1,
      prog: [[0, [0, 3, 7, 10]], [3, [0, 5, 7, 12]], [8, [0, 4, 7, 11]], [7, [0, 3, 7, 10]]],
    },
    { // 6 heart
      name: "Pulso", type: "heart", bpm: 118, root: 57, bright: 900, gain: 0.95,
      prog: [[0, [0, 3, 7, 10]], [8, [0, 3, 7, 10]], [5, [0, 4, 7, 10]], [3, [0, 4, 7, 11]]],
    },
    { // 7 records
      name: "Récords", type: "pulse", bpm: 112, root: 58, bright: 1750, gain: 1,
      prog: [[0, [0, 3, 7, 10]], [7, [0, 3, 7, 10]], [5, [0, 4, 7, 11]], [3, [0, 4, 7, 10]]],
    },
    { // 8 share
      name: "Comparte", type: "outro", bpm: 80, root: 60, bright: 900, gain: 0.9,
      prog: [[0, [0, 4, 7, 11]], [5, [0, 4, 7, 12]], [9, [0, 3, 7, 10]], [7, [0, 4, 7, 10]]],
    },
  ];

  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  class WrappedAudio {
    constructor() {
      this.ctx = null;
      this.started = false;
      this.muted = false;
      this.moodIndex = 0;
      this.step = 0;
      this.bar = 0;
      this.nextTime = 0;
      this.timer = null;
    }

    get trackName() { return MOODS[this.moodIndex].name; }

    async start() {
      if (this.started) {
        if (this.ctx.state === "suspended") await this.ctx.resume();
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = 0;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 24;
      comp.ratio.value = 3.5;
      comp.attack.value = 0.004;
      comp.release.value = 0.22;
      master.connect(comp).connect(ctx.destination);

      const bus = ctx.createGain();
      bus.gain.value = 1;
      bus.connect(master);

      const conv = ctx.createConvolver();
      conv.buffer = this._impulse(ctx, 2.4, 2.6);
      const wet = ctx.createGain();
      wet.gain.value = 0.5;
      conv.connect(wet).connect(bus);

      this.master = master;
      this.bus = bus;
      this.wet = conv;

      // soft hiss / air
      const noise = ctx.createBufferSource();
      noise.buffer = this._noise(ctx, 3);
      noise.loop = true;
      const nf = ctx.createBiquadFilter();
      nf.type = "bandpass";
      nf.frequency.value = 2400;
      nf.Q.value = 0.4;
      const ng = ctx.createGain();
      ng.gain.value = 0.012;
      noise.connect(nf).connect(ng).connect(bus);
      noise.start();

      this.noiseBuf = this._noise(ctx, 1.2);

      this.started = true;
      this.nextTime = ctx.currentTime + 0.08;
      this.step = 0;
      this.bar = 0;
      master.gain.setTargetAtTime(this.muted ? 0 : 0.62, ctx.currentTime, 0.4);
      this.timer = setInterval(() => this._tick(), 60);
      document.addEventListener("visibilitychange", () => {
        if (!this.ctx) return;
        if (document.hidden) this.ctx.suspend();
        else if (!this.muted) this.ctx.resume();
      });
    }

    setMood(i) {
      if (i === this.moodIndex || !this.started) {
        this.moodIndex = i;
        return;
      }
      const ctx = this.ctx;
      const now = ctx.currentTime;
      this.bus.gain.cancelScheduledValues(now);
      this.bus.gain.setTargetAtTime(0.0, now, 0.09);
      this.moodIndex = i;
      clearTimeout(this._moodTimer);
      this._moodTimer = setTimeout(() => {
        if (!this.started) return;
        this.step = 0;
        this.bar = 0;
        this.nextTime = Math.max(this.nextTime, this.ctx.currentTime + 0.05);
        this.bus.gain.setTargetAtTime(1, this.ctx.currentTime, 0.35);
      }, 340);
    }

    toggleMute() {
      this.muted = !this.muted;
      if (this.ctx) {
        this.master.gain.setTargetAtTime(this.muted ? 0 : 0.62, this.ctx.currentTime, 0.12);
        if (!this.muted && this.ctx.state === "suspended") this.ctx.resume();
      }
      return this.muted;
    }

    // ------------------------------------------------------------- engine --
    _tick() {
      const ctx = this.ctx;
      if (!ctx) return;
      const m = MOODS[this.moodIndex];
      const stepDur = 60 / m.bpm / 4;
      while (this.nextTime < ctx.currentTime + 0.22) {
        this._schedule(this.step, this.nextTime, stepDur, m);
        this.nextTime += stepDur;
        this.step = (this.step + 1) % 16;
        if (this.step === 0) this.bar++;
      }
    }

    _schedule(step, t, stepDur, m) {
      const barDur = stepDur * 16;
      if (step === 0) {
        const [off, chord] = m.prog[this.bar % m.prog.length];
        this._pad(t, barDur, m.root + off, chord, m);
        this._bass(t, m.root + off - 12, stepDur * 6, m);
        if (m.type === "pulse") this._bass(t + stepDur * 6, m.root + off - 12, stepDur * 2, m);
        if (m.type === "groove") this._bass(t + stepDur * 10, m.root + off - 12, stepDur * 3, m);
      }

      const drums = m.type;
      if (drums === "pulse") {
        if (step % 4 === 0) this._kick(t, 0.95);
        if (step % 4 === 2) this._hat(t, 0.09, 0.03);
        if (step % 2 === 1) this._hat(t, 0.03, 0.02);
      } else if (drums === "groove") {
        if (step === 0 || step === 8 || step === 11) this._kick(t, 0.8);
        if (step % 2 === 0) this._hat(t, 0.055, 0.035);
        if (step === 6 || step === 14) this._snare(t, 0.1);
      } else if (drums === "heart") {
        if (step === 0 || step === 8) this._kick(t, 0.9);
        if (step === 2 || step === 10) this._kick(t + stepDur * 0.35, 0.35);
        if (step === 12) this._snare(t, 0.07);
      }

      // arpeggio
      const arpOn = m.type === "ambient" || m.type === "outro" ? step % 4 === 0 || step === 6 : step % 2 === 0;
      if (arpOn) {
        const [off, chord] = m.prog[this.bar % m.prog.length];
        const deg = chord[(this.bar * 3 + step) % chord.length];
        const oct = step % 8 >= 4 ? 12 : 0;
        this._pluck(t, m.root + off + deg + 12 + oct, m, step === 0 ? 0.5 : 0.34);
      }
      if (m.type === "outro" && step === 0) {
        const [off, chord] = m.prog[this.bar % m.prog.length];
        this._bell(t, m.root + off + chord[chord.length - 1] + 24, 0.9);
      }
    }

    // -------------------------------------------------------- instruments --
    _pad(t, dur, midi, chord, m) {
      const ctx = this.ctx;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.075 * m.gain, t + Math.min(1.1, dur * 0.4));
      g.gain.setValueAtTime(0.075 * m.gain, t + dur * 0.75);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur * 1.05);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(m.bright * 0.5, t);
      lp.frequency.linearRampToValueAtTime(m.bright, t + dur * 0.6);
      lp.Q.value = 0.6;
      lp.connect(g);
      g.connect(this.bus);
      g.connect(this.wet);
      chord.slice(0, 3).forEach((iv, i) => {
        [-5, 5].forEach((det) => {
          const o = ctx.createOscillator();
          o.type = i === 0 ? "sawtooth" : "triangle";
          o.frequency.value = mtof(midi + iv);
          o.detune.value = det;
          const og = ctx.createGain();
          og.gain.value = i === 0 ? 0.5 : 0.3;
          o.connect(og).connect(lp);
          o.start(t);
          o.stop(t + dur * 1.1);
        });
      });
    }

    _bass(t, midi, dur, m) {
      const ctx = this.ctx;
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = mtof(midi);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 420;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0006, t + dur);
      o.connect(lp).connect(g).connect(this.bus);
      o.start(t);
      o.stop(t + dur + 0.05);
    }

    _pluck(t, midi, m, vel) {
      const ctx = this.ctx;
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = mtof(midi);
      const o2 = ctx.createOscillator();
      o2.type = "sine";
      o2.frequency.value = mtof(midi + 12);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.07 * vel, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.5);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(5200, t);
      lp.frequency.exponentialRampToValueAtTime(900, t + 0.4);
      o.connect(lp);
      const g2 = ctx.createGain();
      g2.gain.value = 0.25;
      o2.connect(g2).connect(lp);
      lp.connect(g).connect(this.bus);
      const send = ctx.createGain();
      send.gain.value = 0.7;
      g.connect(send).connect(this.wet);
      o.start(t); o2.start(t);
      o.stop(t + 0.55); o2.stop(t + 0.55);
    }

    _bell(t, midi, vel) {
      const ctx = this.ctx;
      [0, 7, 12].forEach((iv, i) => {
        const o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.value = mtof(midi + iv);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.05 * vel / (i + 1), t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0004, t + 2.6);
        o.connect(g);
        g.connect(this.bus);
        g.connect(this.wet);
        o.start(t);
        o.stop(t + 2.7);
      });
    }

    _kick(t, vel) {
      const ctx = this.ctx;
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(145, t);
      o.frequency.exponentialRampToValueAtTime(44, t + 0.13);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.9 * vel, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0006, t + 0.3);
      o.connect(g).connect(this.bus);
      o.start(t);
      o.stop(t + 0.34);
    }

    _hat(t, vel, dur) {
      const ctx = this.ctx;
      const s = ctx.createBufferSource();
      s.buffer = this.noiseBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 7800;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel, t);
      g.gain.exponentialRampToValueAtTime(0.0004, t + dur);
      s.connect(hp).connect(g).connect(this.bus);
      s.start(t);
      s.stop(t + dur + 0.02);
    }

    _snare(t, vel) {
      const ctx = this.ctx;
      const s = ctx.createBufferSource();
      s.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1900;
      bp.Q.value = 0.9;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel, t);
      g.gain.exponentialRampToValueAtTime(0.0004, t + 0.16);
      s.connect(bp).connect(g).connect(this.bus);
      g.connect(this.wet);
      s.start(t);
      s.stop(t + 0.18);
    }

    _noise(ctx, seconds) {
      const len = Math.floor(ctx.sampleRate * seconds);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return buf;
    }

    _impulse(ctx, seconds, decay) {
      const rate = ctx.sampleRate;
      const len = Math.floor(rate * seconds);
      const buf = ctx.createBuffer(2, len, rate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) {
          d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
        }
      }
      return buf;
    }
  }

  window.WrappedAudio = WrappedAudio;
  window.MOODS = MOODS;
})();

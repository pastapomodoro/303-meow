// Motore TB-303 per il browser: oscillatore, ladder, inviluppi e sequencer.
// Lo stesso file gira in due posti: come modulo AudioWorklet, e come script
// della pagina per il fallback ScriptProcessor (pagina aperta da file://).
(function (root) {
  "use strict";

  const TWO_PI = 2 * Math.PI;
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const decayCoeff = (seconds, sr) => Math.exp(-1 / (seconds * sr));

  // Inviluppo ad attacco esponenziale e decadimento RC.
  class Envelope {
    constructor(attack, decay) { this.att = attack; this.dec = decay; this.val = 0; this.state = 0; }
    trigger() { this.state = 1; }
    tick() {
      if (this.state === 0) this.val = 0;
      else if (this.state === 1) {
        this.val = 1 - (1 - this.val) * this.att;
        if (this.val >= 0.999) { this.val = 1; this.state = 2; }
      } else {
        this.val *= this.dec;
        if (this.val < 1e-6) { this.val = 0; this.state = 0; }
      }
      return this.val;
    }
  }

  // tanh con anti-aliasing per antiderivata (ADAA del primo ordine).
  class AdaaTanh {
    constructor() { this.x = 0; this.f = 0; }
    process(x) {
      const a = Math.abs(x);
      const f = a + Math.log1p(Math.exp(-2 * a)) - Math.LN2;
      const dx = x - this.x;
      const y = Math.abs(dx) < 1e-5 ? Math.tanh(0.5 * (x + this.x)) : (f - this.f) / dx;
      this.x = x; this.f = f;
      return y;
    }
  }

  function polyBlep(t, dt) {
    if (t < dt) { t /= dt; return t + t - t * t - 1; }
    if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
    return 0;
  }

  class TB303Dsp {
    constructor(sampleRate, emit) {
      const sr = this.sr = sampleRate;
      this.emit = emit;

      // Oscillatore + sub un'ottava sotto
      this.phase = 0; this.subPhase = 0;
      this.curFreq = 440; this.tgtFreq = 440; this.sliding = false;
      this.slideCoeff = decayCoeff(0.025, sr);
      this.waveform = 0; this.tuningCents = 0; this.subVol = 0;
      this.noteFreq = 130.8128;

      // Filtro
      this.stage = [0, 0, 0, 0]; this.stageT = [0, 0, 0, 0];
      this.prevIn = 0; this.dcX = 0; this.dcY = 0;
      this.baseCutoff = 800; this.resonance = 0.5; this.envMod = 0.5; this.accent = 0.5;

      // Inviluppi: filtro, ampiezza, accento
      this.filterEnv = new Envelope(decayCoeff(0.003, sr), decayCoeff(0.3, sr));
      this.ampEnv = new Envelope(decayCoeff(0.003, sr), decayCoeff(0.180, sr));
      this.accentEnv = new Envelope(decayCoeff(0.001, sr), decayCoeff(0.2, sr));

      // Uscita
      this.volume = 0.8; this.distortion = 0; this.level = 1;
      this.vcaSat = new AdaaTanh(); this.distSat = new AdaaTanh();
      this.distX = 0; this.distY = 0;
      this.toneZ = 0; this.setTone(1);
      this.bassLp = 0; this.bassCoeff = 1 - Math.exp(-TWO_PI * 180 / sr);

      // Sequencer
      this.pattern = []; this.len = 16; this.bpm = 160; this.res = 4;
      this.playing = false; this.step = 0; this.counter = 0; this.fire = false;
      this.prevSlide = false;
      this.transpose = 0;
      this.swing = 0;       // 0..0.45
      this.swingOdd = false;
      this.pending = null;  // { steps, id }: entra allo step 0
    }

    // ── Messaggi dalla pagina ────────────────────────────────────────────
    onMessage(d) {
      switch (d.type) {
        case "param": this.setParam(d.id, d.value); break;
        case "pattern":
          if (d.queue && this.playing) this.pending = { steps: d.steps, id: d.id };
          else this.usePattern(d.steps);
          break;
        case "cancelQueue": this.pending = null; break;
        case "transport":
          if (d.playing) this.start();
          else { this.playing = false; this.pending = null; }
          break;
        case "transpose": this.transpose = d.semitones | 0; break;
      }
    }

    setParam(id, v) {
      switch (id) {
        case "cutoff": this.baseCutoff = v; break;
        case "resonance": this.resonance = v; break;
        case "envMod": this.envMod = v; break;
        case "decay": this.filterEnv.dec = decayCoeff(Math.max(0.005, v), this.sr); break;
        case "accent": this.accent = v; break;
        case "volume": this.volume = v; break;
        case "distortion": this.distortion = v; break;
        case "distTone": this.setTone(v); break;
        case "distLevel": this.level = Math.pow(10, (v - 0.5) * 24 / 20); break;
        case "tuning": this.setTuning(v * 100); break;
        case "waveform": this.waveform = v ? 1 : 0; break;
        case "subOsc": this.subVol = clamp(v, 0, 1); break;
        case "tempo": this.bpm = v; break;
        case "resolution": this.res = v | 0; break;
        case "swing": this.swing = clamp(v / 200, 0, 0.45); break;   // 75 % → 0.375 di step
      }
    }

    // Vale anche per la nota che sta suonando.
    setTuning(cents) {
      const ratio = Math.pow(2, (cents - this.tuningCents) / 1200);
      this.tuningCents = cents;
      this.curFreq *= ratio; this.tgtFreq *= ratio; this.noteFreq *= ratio;
    }

    setTone(t) {
      const hz = 800 * Math.pow(13000 / 800, clamp(t, 0, 1));
      this.toneCoeff = 1 - Math.exp(-TWO_PI * hz / this.sr);
    }

    usePattern(steps) { this.pattern = steps; this.len = steps.length || 16; }

    // ── Sequencer ────────────────────────────────────────────────────────
    start() {
      this.playing = true; this.step = 0; this.swingOdd = false;
      this.counter = 0; this.fire = true; this.prevSlide = false;
    }

    advance() {
      this.step = (this.step + 1) % this.len;
      this.swingOdd = !this.swingOdd;
      if (this.step === 0 && this.pending) {
        const { steps, id } = this.pending;
        this.pending = null;
        this.usePattern(steps);
        this.emit({ type: "patternApplied", id });
      }
      this.fire = true;
    }

    playStep() {
      const s = this.pattern[this.step];
      if (!s || !s.gate) { this.prevSlide = false; return; }
      const note = clamp(s.note + (s.octave || 0) * 12 + this.transpose, 0, 127);
      this.noteOn(note, s.accent, this.prevSlide);
      this.prevSlide = !!s.slide;
    }

    noteToHz(n) { return 440 * Math.pow(2, (n - 69 + this.tuningCents / 100) / 12); }

    // Durante lo slide gli inviluppi non ripartono: le note restano legate.
    // Se la precedente si è già spenta non c'è nulla da legare.
    noteOn(note, accent, slide) {
      this.noteFreq = this.tgtFreq = this.noteToHz(note);
      this.sliding = slide && this.ampEnv.val > 0.01;
      if (this.sliding) return;
      this.curFreq = this.tgtFreq;
      this.filterEnv.trigger(); this.ampEnv.trigger();
      if (accent) this.accentEnv.trigger();
    }

    // ── Voce ─────────────────────────────────────────────────────────────
    oscillator() {
      if (this.sliding) {
        if (Math.abs(this.tgtFreq - this.curFreq) < 0.01) { this.curFreq = this.tgtFreq; this.sliding = false; }
        else this.curFreq += (this.tgtFreq - this.curFreq) * (1 - this.slideCoeff);
      }
      const inc = this.curFreq / this.sr;
      let out;
      if (this.waveform === 0) out = 2 * this.phase - 1 - polyBlep(this.phase, inc);
      else {
        const half = this.phase + 0.5 >= 1 ? this.phase - 0.5 : this.phase + 0.5;
        out = (this.phase < 0.5 ? 1 : -1) + polyBlep(this.phase, inc) - polyBlep(half, inc);
      }

      // Il sub gira anche a volume zero, così riaprendolo non fa scalini.
      const subInc = inc * 0.5;
      const subHalf = this.subPhase + 0.5 >= 1 ? this.subPhase - 0.5 : this.subPhase + 0.5;
      const sub = (this.subPhase < 0.5 ? 1 : -1) + polyBlep(this.subPhase, subInc) - polyBlep(subHalf, subInc);
      this.subPhase += subInc; if (this.subPhase >= 1) this.subPhase -= 1;
      if (this.subVol > 1e-4) out = (out + this.subVol * 0.8 * sub) / (1 + this.subVol * 0.7);

      this.phase += inc; if (this.phase >= 1) this.phase -= 1;
      return out;
    }

    // Un passo del ladder. Il feedback torna dal quarto stadio, l'uscita è
    // presa al terzo polo: 18 dB/ottava.
    ladderStep(input, g, feedback) {
      const drive = Math.tanh((input - feedback * this.stage[3]) * 0.5);
      for (let i = 0; i < 4; i++) {
        const src = i === 0 ? drive : this.stageT[i - 1];
        this.stage[i] += 2 * (g * (src - this.stageT[i]));
        this.stageT[i] = Math.tanh(this.stage[i] * 0.5);
      }
      return this.stageT[2];
    }

    filter(input, env, acc) {
      const octaves = Math.log2(clamp(this.baseCutoff, 20, 18000))
        + (0.35 + 4.2 * this.envMod) * this.envMod * Math.pow(clamp(env, 0, 1), 0.72)
        + this.accent * 1.1 * acc
        + 0.32 * Math.log2(this.noteFreq / 130.81278265);      // inseguimento di tastiera
      const hz = clamp(Math.pow(2, octaves), 20, this.sr * 0.45);
      const res = clamp(this.resonance + acc * this.accent * 0.10, 0, 0.985);

      // 1.9 riporta il punto a -3 dB sul valore indicato dalla manopola.
      const sr4 = this.sr * 4;
      const t = Math.tan(Math.PI * clamp(hz * 1.9, 20, sr4 * 0.45) / sr4);
      const g = t / (1 + t), feedback = 4 * res;

      // Oversampling 4× per interpolazione lineare
      const x = input * (1 + res * 0.5);
      let out = 0;
      for (let k = 1; k <= 4; k++) out = this.ladderStep(this.prevIn + (x - this.prevIn) * k * 0.25, g, feedback);
      this.prevIn = x;

      const xn = out * (1.65 + 0.35 * res);
      const yn = xn - this.dcX + 0.9995 * this.dcY;
      this.dcX = xn; this.dcY = yn;
      return Number.isFinite(yn) ? yn : 0;
    }

    output(x) {
      const amp = Math.min(this.ampEnv.val + this.accentEnv.val * this.accent, 2);
      const v = this.vcaSat.process(x * amp * this.volume);

      const shaped = this.distSat.process(v * (1 + this.distortion * 6)) / (1 + this.distortion * 0.65);
      const o = v + (shaped - v) * (this.distortion * 0.82);
      const y = o - this.distX + 0.9995 * this.distY;
      this.distX = o; this.distY = y;

      this.toneZ += this.toneCoeff * (y - this.toneZ);
      return this.toneZ * this.level;
    }

    render(left, right) {
      const samplesPerStep = 60 / this.bpm / this.res * this.sr;
      for (let i = 0; i < left.length; i++) {
        if (this.playing) {
          if (this.counter <= 0 && !this.fire) this.advance();
          if (this.fire) {
            this.playStep();
            this.emit({ type: "step", step: this.step });
            this.fire = false;
          }
          // Lo step pari si allunga e il dispari si accorcia: il tempo non deriva.
          if (this.counter <= 0) this.counter += samplesPerStep * (1 + (this.swingOdd ? -this.swing : this.swing));
          this.counter -= 1;
        }
        const env = this.filterEnv.tick(), acc = (this.ampEnv.tick(), this.accentEnv.tick());
        let s = 0;
        if (this.playing || this.ampEnv.val > 1e-5) {
          const f = this.filter(this.oscillator() * (1.08 + this.distortion * 1.65), env, acc);
          // Il ladder svuota il basso salendo di risonanza: uno shelf lo restituisce.
          this.bassLp += this.bassCoeff * (f - this.bassLp);
          s = this.output(f + 0.5 * this.bassLp);
        }
        left[i] = s;
        if (right !== left) right[i] = s;
      }
    }
  }

  if (typeof registerProcessor === "function") {
    registerProcessor("tb303-processor", class extends AudioWorkletProcessor {
      constructor() {
        super();
        this.dsp = new TB303Dsp(sampleRate, m => this.port.postMessage(m));
        this.port.onmessage = e => this.dsp.onMessage(e.data);
      }
      process(_inputs, [out]) { this.dsp.render(out[0], out[1] || out[0]); return true; }
    });
  } else {
    root.TB303Dsp = TB303Dsp;
  }
})(globalThis);

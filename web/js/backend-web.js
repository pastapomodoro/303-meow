// Backend del browser: possiede lo stato e suona con WebAudio.
// Stessa interfaccia di backend-juce.js, così il pannello non sa chi c'è sotto.
(function (Acid) {
  "use strict";

  const { factory, synth, banks, initialBank } = ACID_PRESETS;
  const STORAGE_KEY = "acidlab-stato-v1";
  const DSP_URL = "js/tb303-dsp.js";

  class WebBackend {
    constructor() {
      this.isPlugin = false;
      this.params = Acid.defaults();
      this.patterns = banks[initialBank].map(Acid.cloneSteps);
      this.pattern = 0;
      this.preset = initialBank;
      this.synthPreset = -1;
      this.resolution = 4;
      this.queue = null;          // { patterns, pattern, id }: entra a fine giro
      this.queueId = 0;
      this.chain = [];
      this.step = 0;
      this.running = false;
      this.held = [];

      this.ctx = null; this.node = null; this.fx = null;
      this.starting = null;
      this.wave = null;
      this.saveTimer = 0;
    }

    connect(view) {
      this.view = view;
      this.loadPreset(initialBank);
      this.restore();
      this.view.onStatus("Audio · premi PLAY");
      addEventListener("pagehide", () => this.save());
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) this.save(); else this.resume();
      });
    }

    // ── Parametri ────────────────────────────────────────────────────────
    beginGesture() {}
    endGesture() {}

    setParam(id, value) {
      this.params[id] = value;
      this.applyParam(id);
      if (id === "play") this.updateTransport();
      else if (id === "midiMode") this.changeMode();
      else if (id === "tempo") this.emitState();
      this.saveSoon();
    }

    setParams(values) {
      for (const [id, v] of Object.entries(values)) {
        this.params[id] = v;
        this.applyParam(id);
        this.view.onParam(id, v);
      }
      this.saveSoon();
    }

    applyParam(id) {
      const p = this.params;
      if (id === "distOn" || id === "distortion" || id === "distTone" || id === "distLevel") {
        this.postParam("distortion", p.distOn ? p.distortion : 0);
        this.postParam("distTone", p.distOn ? p.distTone : 1);
        this.postParam("distLevel", p.distOn ? p.distLevel : 0.5);
      } else if (/^(delay|reverb|chorus)/.test(id)) {
        this.applyFx(id);
      } else if (id !== "play" && id !== "midiMode") {
        this.postParam(id, p[id]);
      }
    }

    // ── Pattern e sequencer ──────────────────────────────────────────────
    steps() { return this.patterns[this.pattern]; }

    setStep(i, step) {
      this.steps()[i] = { ...step };
      this.patternEdited();
    }

    setPattern(steps) {
      this.patterns[this.pattern] = Acid.cloneSteps(steps);
      this.patternEdited();
    }

    patternEdited() {
      this.post({ type: "pattern", steps: this.steps() });
      this.emitState();
      this.saveSoon();
    }

    selectPattern(i) {
      this.chain = [];
      const bank = this.queue ? this.queue.patterns : this.patterns;
      if (bank === this.patterns && i === this.pattern) this.cancelQueue();
      else this.goTo(bank, i);
      this.emitState();
      this.saveSoon();
    }

    setChain(list) {
      if (list.length < 2 || !this.running) {
        this.chain = [];
        if (list.length) this.selectPattern(list[0]);
        else { this.cancelQueue(); this.emitState(); }
        return;
      }
      this.chain = list.slice();
      this.goTo(this.patterns, list[0] === this.pattern ? list[1] : list[0]);
      this.emitState();
    }

    // In riproduzione il cambio aspetta la fine del giro.
    goTo(patterns, pattern) {
      const id = ++this.queueId;
      this.queue = { patterns, pattern, id };
      if (this.running) this.post({ type: "pattern", steps: patterns[pattern], queue: true, id });
      else this.applyQueue();
    }

    cancelQueue() {
      this.queue = null;
      this.post({ type: "cancelQueue" });
    }

    applyQueue() {
      if (!this.queue) return;
      this.patterns = this.queue.patterns;
      this.pattern = this.queue.pattern;
      this.queue = null;
      if (!this.running) this.post({ type: "pattern", steps: this.steps() });
      if (this.chain.length > 1) {
        const at = this.chain.indexOf(this.pattern);
        this.goTo(this.patterns, this.chain[(at + 1) % this.chain.length]);
      }
      this.saveSoon();
    }

    setResolution(r) {
      this.resolution = r;
      this.postParam("resolution", r);
      this.emitState();
      this.saveSoon();
    }

    // ── Preset ───────────────────────────────────────────────────────────
    loadPreset(i) {
      const d = factory[i];
      this.preset = i;
      this.synthPreset = synth.findIndex((s, j) => j >= factory.length && s.name === d.name);
      this.chain = [];
      this.setParams({ tempo: d.tempo, ...Acid.presetParams(synth[this.synthPreset]) });
      this.goTo(banks[i].map(Acid.cloneSteps), 0);
      this.emitState();
    }

    loadSynthPreset(i) {
      this.synthPreset = i;
      this.setParams(Acid.presetParams(synth[i]));
      this.emitState();
    }

    // ── Trasporto ────────────────────────────────────────────────────────
    changeMode() {
      this.held = [];
      this.post({ type: "transpose", semitones: 0 });
      this.updateTransport();
    }

    // In MIDI mode il sequencer gira solo finché c'è un tasto premuto.
    wantsToRun() { return this.params.midiMode ? this.held.length > 0 : this.params.play; }

    async updateTransport() {
      if (this.wantsToRun() && !(await this.ensureAudio())) {
        this.held = [];
        this.params.play = false;
        this.view.onParam("play", false);
      }
      const run = this.wantsToRun();
      if (run !== this.running) {
        this.running = run;
        this.step = 0;
        if (run) this.post({ type: "pattern", steps: this.steps() });
        this.post({ type: "transport", playing: run });
        if (!run) { this.chain = []; this.applyQueue(); }
      }
      this.emitState();
    }

    noteOn(semitone) {
      if (!this.params.midiMode || this.held.includes(semitone)) return;
      this.held.push(semitone);
      this.transposeToHeld();
      this.updateTransport();
    }

    noteOff(semitone) {
      this.held = this.held.filter(n => n !== semitone);
      this.transposeToHeld();
      this.updateTransport();
    }

    // Priorità all'ultimo tasto premuto.
    transposeToHeld() {
      if (this.held.length) this.post({ type: "transpose", semitones: this.held[this.held.length - 1] });
    }

    // ── Stato verso il pannello ──────────────────────────────────────────
    emitState() {
      this.view.onState({
        step: this.step, playing: this.running,
        pattern: this.pattern, pendingPattern: this.queue ? this.queue.pattern : -1,
        chain: this.chain, resolution: this.resolution,
        preset: this.preset, synthPreset: this.synthPreset,
        hostTempo: false, hostTransport: false, tempo: this.params.tempo,
        steps: this.steps(),
      });
    }

    onDspMessage(m) {
      if (m.type === "step") {
        this.step = m.step;
        this.view.onPlayhead({ step: m.step, playing: this.running });
      } else if (m.type === "patternApplied" && this.queue && m.id === this.queue.id) {
        this.applyQueue();
        this.emitState();
      }
    }

    // ── Salvataggio ──────────────────────────────────────────────────────
    saveSoon() {
      if (!this.saveTimer) this.saveTimer = setTimeout(() => this.save(), 250);
    }

    save() {
      clearTimeout(this.saveTimer);
      this.saveTimer = 0;
      const target = this.queue || this;
      const { play, midiMode, ...params } = this.params;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          v: 2, params, resolution: this.resolution,
          preset: this.preset, synthPreset: this.synthPreset,
          patterns: target.patterns, pattern: target.pattern,
        }));
      } catch (_) { /* spazio pieno o navigazione privata */ }
    }

    restore() {
      let s = null;
      try { s = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"); } catch (_) {}
      const params = Acid.savedParams(s);
      if (!params) return;

      const index = (v, n, fallback) => (Number.isInteger(+v) && +v >= 0 && +v < n ? +v : fallback);
      if (s.v === 1) {
        this.preset = index(s.banco, banks.length, initialBank);
        this.synthPreset = index(s.timbro, synth.length, -1);
        this.pattern = index(s.variazione, 9, 0);
        this.patterns = banks[this.preset].map(Acid.cloneSteps);
        if (s.pattern && s.pattern.length) this.patterns[this.pattern] = Acid.cloneSteps(s.pattern);
      } else {
        this.preset = index(s.preset, banks.length, -1);
        this.synthPreset = index(s.synthPreset, synth.length, -1);
        this.pattern = index(s.pattern, 9, 0);
        if (Array.isArray(s.patterns) && s.patterns.length === 9) this.patterns = s.patterns.map(Acid.cloneSteps);
      }
      const res = +(s.resolution || s.params.resolution);
      if ([1, 2, 4].includes(res)) this.resolution = res;
      this.setParams(params);
      this.emitState();
    }

    // ── WebAudio ─────────────────────────────────────────────────────────
    post(m) { if (this.node) this.node.port.postMessage(m); }
    postParam(id, value) { this.post({ type: "param", id, value }); }

    ensureAudio() {
      if (!this.starting) {
        this.starting = this.startAudio().catch(e => {
          console.error("WebAudio non disponibile", e);
          this.view.onStatus("Audio non disponibile");
          this.node = null; this.starting = null;
          return false;
        });
      }
      return this.starting.then(ok => ok && this.resume()).then(() => !!this.node);
    }

    async startAudio() {
      this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)();
      let mode = "AudioWorklet";
      let node;
      try {
        await this.ctx.audioWorklet.addModule(DSP_URL);
        node = new AudioWorkletNode(this.ctx, "tb303-processor",
          { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      } catch (e) {
        mode = "ScriptProcessor";
        node = this.createFallbackNode();
      }
      node.port.onmessage = e => this.onDspMessage(e.data);
      this.buildFx(node);
      this.node = node;

      this.post({ type: "pattern", steps: this.steps() });
      this.postParam("resolution", this.resolution);
      Object.keys(this.params).forEach(id => this.applyParam(id));
      this.view.onStatus(mode + " · ready");
      return true;
    }

    createFallbackNode() {
      const node = this.ctx.createScriptProcessor(2048, 0, 2);
      const port = { onmessage: null };
      const dsp = new TB303Dsp(this.ctx.sampleRate, data => port.onmessage && port.onmessage({ data }));
      port.postMessage = m => dsp.onMessage(m);
      node.onaudioprocess = e => dsp.render(e.outputBuffer.getChannelData(0), e.outputBuffer.getChannelData(1));
      Object.defineProperty(node, "port", { value: port });
      return node;
    }

    async resume() {
      if (this.ctx && this.ctx.state === "suspended") {
        try { await this.ctx.resume(); } catch (_) {}
      }
    }

    // iOS sblocca l'audio solo dentro a un gesto: lo chiama shell.js al primo tocco.
    unlock() { return this.ensureAudio(); }

    impulse(size) {
      const { ctx } = this, len = Math.max(1, (ctx.sampleRate * (0.4 + size * 2.6)) | 0);
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
      }
      return buf;
    }

    buildFx(node) {
      const { ctx } = this;
      const gain = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
      const filter = (type, hz) => {
        const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; return f;
      };

      const master = gain(0.92);
      const highpass = filter("highpass", 26); highpass.Q.value = 0.7;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -6; limiter.knee.value = 6; limiter.ratio.value = 12;
      limiter.attack.value = 0.003; limiter.release.value = 0.12;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0;
      node.connect(master).connect(highpass).connect(limiter).connect(ctx.destination);
      limiter.connect(analyser);

      // Il passa-basso nel feedback scurisce ogni ripetizione.
      const delay = ctx.createDelay(1.5), damper = filter("lowpass", 4500);
      const feedback = gain(0), delayWet = gain(0);
      node.connect(delay).connect(damper).connect(feedback).connect(delay);
      delay.connect(delayWet).connect(master);

      const reverb = ctx.createConvolver(), reverbDamp = filter("lowpass", 6000), reverbWet = gain(0);
      node.connect(reverb).connect(reverbDamp).connect(reverbWet).connect(master);

      const chorus = ctx.createDelay(0.05); chorus.delayTime.value = 0.022;
      const lfo = ctx.createOscillator(), lfoDepth = gain(0), chorusWet = gain(0);
      lfo.connect(lfoDepth).connect(chorus.delayTime); lfo.start();
      node.connect(chorus).connect(chorusWet).connect(master);

      this.fx = { analyser, delay, feedback, delayWet, reverb, reverbDamp, reverbWet, lfo, lfoDepth, chorusWet, size: -1 };
      this.wave = new Float32Array(analyser.fftSize);
    }

    applyFx(id) {
      const { fx, params: p } = this;
      if (!fx) return;
      switch (id) {
        case "delayTime": fx.delay.delayTime.value = p.delayTime; break;
        case "delayFeedback": fx.feedback.gain.value = p.delayFeedback; break;
        case "delayMix": case "delayOn": fx.delayWet.gain.value = p.delayOn ? p.delayMix : 0; break;
        case "reverbSize":
          // Rigenerare l'impulso costa: solo per spostamenti udibili.
          if (Math.abs(p.reverbSize - fx.size) > 0.04) { fx.size = p.reverbSize; fx.reverb.buffer = this.impulse(fx.size); }
          break;
        case "reverbDamp": fx.reverbDamp.frequency.value = 1500 + (1 - p.reverbDamp) * 9000; break;
        case "reverbMix": case "reverbOn": fx.reverbWet.gain.value = p.reverbOn ? p.reverbMix : 0; break;
        case "chorusRate": fx.lfo.frequency.value = 0.2 + p.chorusRate * 4; break;
        case "chorusDepth": fx.lfoDepth.gain.value = p.chorusDepth * 0.008; break;
        case "chorusMix": case "chorusOn": fx.chorusWet.gain.value = p.chorusOn ? p.chorusMix : 0; break;
      }
    }

    // Forma d'onda e picco d'uscita, letti da oscilloscopio e VU meter.
    readAudio() {
      if (!this.fx) return null;
      this.fx.analyser.getFloatTimeDomainData(this.wave);
      let level = 0;
      for (const v of this.wave) level = Math.max(level, Math.abs(v));
      return { wave: this.wave, level: Math.min(1, level) };
    }
  }

  Acid.WebBackend = WebBackend;
})(window.Acid);

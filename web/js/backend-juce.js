// Backend del plugin: lo stato e il suono stanno nel C++, qui c'è solo il ponte.
// Protocollo di juce_gui_extra/native/javascript/index.js (JUCE 8).
(function (Acid) {
  "use strict";

  const EDIT_CALLS = new Set(["setStep", "setPattern"]);
  const PLAYHEAD_TIMEOUT = 300;   // ms senza notizie: il livello torna a zero

  class JuceBackend {
    constructor() {
      this.isPlugin = true;
      this.juce = window.__JUCE__.backend;
      this.intervals = {};
      this.gestures = new Set();
      this.promises = new Map();
      this.nextPromise = 0;
      this.pendingEdits = 0;
      this.audio = { wave: null, level: 0 };
      this.lastPlayhead = 0;
    }

    connect(view) {
      this.view = view;
      const { juce } = this;

      juce.addEventListener("__juce__complete", ({ promiseId, result }) => {
        const done = this.promises.get(promiseId);
        this.promises.delete(promiseId);
        if (done) done(result);
      });
      juce.addEventListener("stateUpdate", s => this.receiveState(s));
      juce.addEventListener("playhead", p => {
        this.lastPlayhead = performance.now();
        this.audio = { level: +p.level || 0, wave: p.wave && p.wave.length ? p.wave : null };
        view.onPlayhead(p);
      });

      for (const id in Acid.PARAMS) {
        juce.addEventListener("__juce__slider" + id, e => {
          if (e.eventType === "valueChanged") view.onParam(id, e.value);
          else if (e.eventType === "propertiesChanged") {
            this.intervals[id] = e.interval || 0;
            view.onRange(id, { min: e.start, max: e.end, skew: e.skew });
          }
        });
        juce.emitEvent("__juce__slider" + id, { eventType: "requestInitialUpdate" });
      }
      for (const id in Acid.SWITCHES) {
        juce.addEventListener("__juce__toggle" + id, e => {
          if (e.eventType === "valueChanged") view.onParam(id, !!e.value);
        });
        juce.emitEvent("__juce__toggle" + id, { eventType: "requestInitialUpdate" });
      }

      view.onStatus("Plugin · DSP nativo");
      this.call("requestState");
    }

    // ── Parametri ────────────────────────────────────────────────────────
    beginGesture(id) {
      if (!(id in Acid.PARAMS) || this.gestures.has(id)) return;
      this.gestures.add(id);
      this.juce.emitEvent("__juce__slider" + id, { eventType: "sliderDragStarted" });
    }

    endGesture(id) {
      if (!this.gestures.delete(id)) return;
      this.juce.emitEvent("__juce__slider" + id, { eventType: "sliderDragEnded" });
    }

    setParam(id, value) {
      if (id in Acid.SWITCHES) {
        this.juce.emitEvent("__juce__toggle" + id, { eventType: "valueChanged", value: !!value });
        return;
      }
      const { min, max } = Acid.PARAMS[id], step = this.intervals[id];
      if (step) value = Acid.clamp(min + step * Math.round((value - min) / step), min, max);
      const single = !this.gestures.has(id);
      if (single) this.beginGesture(id);
      this.juce.emitEvent("__juce__slider" + id, { eventType: "valueChanged", value });
      if (single) this.endGesture(id);
    }

    setParams(values) {
      for (const [id, v] of Object.entries(values)) { this.setParam(id, v); this.view.onParam(id, v); }
    }

    // ── Funzioni native: rispondono tutte con lo stato completo ──────────
    call(name, ...params) {
      const isEdit = EDIT_CALLS.has(name);
      if (isEdit) this.pendingEdits++;
      const resultId = this.nextPromise++;
      this.promises.set(resultId, state => {
        if (isEdit) this.pendingEdits--;
        this.receiveState(state);
      });
      this.juce.emitEvent("__juce__invoke", { name, params, resultId });
    }

    // Con altre modifiche in viaggio gli step ricevuti sono già vecchi:
    // si aspetta l'ultima risposta, o la nota appena disegnata lampeggia.
    receiveState(state) {
      if (!state) return;
      if (this.pendingEdits > 0) { const { steps, ...rest } = state; state = rest; }
      if (!state.playing) this.audio = { wave: null, level: 0 };
      this.view.onState(state);
    }

    setStep(i, step) { this.call("setStep", i, step); }
    setPattern(steps) { this.call("setPattern", steps); }
    selectPattern(i) { this.call("selectPattern", i); }
    setChain(list) { this.call("setChain", list); }
    setResolution(r) { this.call("setResolution", r); }
    loadPreset(i) { this.call("loadPreset", i); }
    loadSynthPreset(i) { this.call("loadSynthPreset", i); }

    readAudio() {
      if (performance.now() - this.lastPlayhead > PLAYHEAD_TIMEOUT) return null;
      return this.audio;
    }
  }

  Acid.JuceBackend = JuceBackend;
})(window.Acid);

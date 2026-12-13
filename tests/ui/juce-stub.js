// Finto host JUCE: si inietta prima della pagina e riproduce il contratto del
// plugin (relay dei parametri, funzioni native, eventi di stato).
(() => {
  const RANGES = {
    cutoff: [120, 8000, 0.4], decay: [0.05, 2, 0.4], tuning: [-12, 12, 1], tempo: [60, 200, 1],
    swing: [0, 75, 1], delayTime: [0.02, 0.75, 1], delayFeedback: [0, 0.9, 1],
  };
  const SLIDERS = ["cutoff", "resonance", "envMod", "decay", "accent", "volume", "tuning", "distortion", "subOsc",
    "tempo", "swing", "delayTime", "delayFeedback", "delayMix", "reverbSize", "reverbDamp", "reverbMix",
    "chorusRate", "chorusDepth", "chorusMix", "distTone", "distLevel"];
  const TOGGLES = ["play", "waveform", "midiMode", "distOn", "delayOn", "reverbOn", "chorusOn"];

  const params = {
    cutoff: 4321, resonance: 0.33, envMod: 0.44, decay: 0.5, accent: 0.61, volume: 0.7, tuning: 0,
    distortion: 0.1, subOsc: 0, tempo: 97, swing: 0, delayTime: 0.3, delayFeedback: 0.2, delayMix: 0,
    reverbSize: 0.35, reverbDamp: 0.5, reverbMix: 0, chorusRate: 0.3, chorusDepth: 0.4, chorusMix: 0,
    distTone: 1, distLevel: 0.5, play: false, waveform: false, midiMode: false,
    distOn: true, delayOn: false, reverbOn: false, chorusOn: false,
  };
  const step = (note, gate, accent, slide) => ({ note, gate, accent, slide, octave: 0 });
  const patterns = Array.from({ length: 9 }, (_, p) =>
    Array.from({ length: 16 }, (_, i) => step(48 + (i + p) % 12, i % (p + 2) === 0, i === 4, i === 8)));
  const state = {
    step: 0, playing: false, pattern: 2, pendingPattern: -1, chain: [], resolution: 4,
    preset: -1, synthPreset: -1, hostTempo: false, hostTransport: false, tempo: 97, steps: patterns[2],
  };

  const listeners = {};
  const log = [];
  const copy = v => JSON.parse(JSON.stringify(v));
  const emit = (id, payload) => setTimeout(() =>
    (listeners[id] || []).forEach(fn => fn(copy(payload))), 0);       // il WebView è asincrono

  const pushState = () => emit("stateUpdate", state);
  const pushParam = id => emit((TOGGLES.includes(id) ? "__juce__toggle" : "__juce__slider") + id,
    { eventType: "valueChanged", value: params[id] });

  const native = {
    requestState() {},
    selectPattern(i) { state.pattern = i; state.steps = patterns[i]; state.chain = []; },
    setChain(list) { state.chain = list; if (list.length) native.setPatternNow(list[0]); },
    setPatternNow(i) { state.pattern = i; state.steps = patterns[i]; },
    setStep(i, s) { state.steps[i] = s; state.preset = -1; },
    setPattern(steps) { patterns[state.pattern] = state.steps = steps; },
    setResolution(r) { state.resolution = r; },
    loadPreset(i) { state.preset = i; state.synthPreset = 12 + i; params.cutoff = 1000 + i; pushParam("cutoff"); },
    loadSynthPreset(i) { state.synthPreset = i; params.cutoff = 2000 + i; pushParam("cutoff"); },
  };

  function receive(id, payload) {
    const [, kind, name] = id.match(/^__juce__(slider|toggle|invoke)(.*)$/) || [];
    if (kind === "invoke") {
      native[payload.name](...payload.params);
      emit("__juce__complete", { promiseId: payload.resultId, result: state });
      pushState();
    } else if (payload.eventType === "requestInitialUpdate") {
      if (kind === "slider") {
        const [start, end, skew] = RANGES[name] || [0, 1, 1];
        emit(id, { eventType: "propertiesChanged", start, end, skew, name, label: "", numSteps: 0, interval: 0, parameterIndex: 0 });
      }
      pushParam(name);
    } else if (payload.eventType === "valueChanged") {
      params[name] = payload.value;
    }
  }

  window.__JUCE__ = {
    initialisationData: {
      __juce__platform: ["macos"], __juce__functions: Object.keys(native),
      __juce__sliders: SLIDERS, __juce__toggles: TOGGLES, __juce__comboBoxes: [],
    },
    backend: {
      addEventListener(id, fn) { (listeners[id] = listeners[id] || []).push(fn); return [id, listeners[id].length]; },
      removeEventListener() {},
      emitEvent(id, payload) { payload = copy(payload); log.push({ id, ...payload }); receive(id, payload); },
    },
  };

  // Comandi per i test
  window.__host = {
    log, params, state, emit, pushState,
    setState(change) { Object.assign(state, change); pushState(); },
    setParam(id, v) { params[id] = v; pushParam(id); },
  };
})();

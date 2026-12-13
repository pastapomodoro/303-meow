// Controller del pannello. Mostra lo stato che arriva dal backend e gli
// rimanda i gesti: non sa se sotto c'è WebAudio o il plugin.
(function (Acid) {
  "use strict";

  const { $, $$, setText, clamp, toNorm, toValue, PARAMS } = Acid;
  const { factory, synth, banks } = ACID_PRESETS;
  const KEYMAP = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14 };
  const RESOLUTION = { 1: "1/4", 2: "1/8", 4: "1/16" };
  const PITCH_CLASSES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  const DRAG_PX = 150;                      // corsa completa di una manopola
  const two = n => String(n).padStart(2, "0");

  const backend = window.__JUCE__ ? new Acid.JuceBackend() : new Acid.WebBackend();
  const values = Acid.defaults();
  const touched = new Set();                // parametri sotto le dita: niente echi
  let state = {
    step: 0, playing: false, pattern: 0, pendingPattern: -1, chain: [], resolution: 4,
    preset: -1, synthPreset: -1, hostTempo: false, hostTransport: false, tempo: 0,
    steps: Acid.cloneSteps(),
  };

  // ── Formati ────────────────────────────────────────────────────────────
  const VOICE_FORMAT = {
    cutoff: v => Math.round(v) + "Hz",
    decay: v => v.toFixed(2) + "s",
    tuning: v => v.toFixed(1),
  };
  const FX_FORMAT = {
    delayTime: v => Math.round(v * 1000) + "ms",
    distLevel: v => { const db = (v - 0.5) * 24; return (db > 0 ? "+" : "") + db.toFixed(1) + "dB"; },
  };
  const voiceText = (id, v) => (VOICE_FORMAT[id] || (x => x.toFixed(2)))(v);
  const fxText = (id, v) => (FX_FORMAT[id] || (x => Math.round(x * 100) + "%"))(v);
  const LCD = { cutoff: "cut", resonance: "res", envMod: "env", decay: "dec", accent: "acc" };

  // ── Parametri: un solo percorso dal valore allo schermo ────────────────
  const renderers = {};                     // id → [(valore, normalizzato) => …]
  const onRender = (id, fn) => (renderers[id] = renderers[id] || []).push(fn);

  function render(id) {
    const v = values[id], r = PARAMS[id];
    (renderers[id] || []).forEach(fn => fn(v, r ? toNorm(r, v) : 0));
  }

  function setParam(id, v) {
    values[id] = v;
    render(id);
    backend.setParam(id, v);
  }

  const begin = id => { touched.add(id); backend.beginGesture(id); };
  const end = id => { if (touched.delete(id)) backend.endGesture(id); };

  function wireKnobs() {
    $$(".knob[data-param]").forEach(knob => {
      const id = knob.dataset.param;
      const label = knob.closest(".knob-wrap").querySelector(".knob-val");
      const text = knob.closest(".fxk") ? fxText : voiceText;
      Acid.mountKnob(knob);
      onRender(id, (v, n) => { Acid.setKnob(knob, n); label.textContent = text(id, v); });

      // Maiusc = regolazione fine, doppio clic = valore iniziale.
      let y = 0, n = 0;
      Acid.drag(knob, {
        start: e => { y = e.clientY; n = toNorm(PARAMS[id], values[id]); begin(id); },
        move: e => {
          n = clamp(n + (y - e.clientY) / DRAG_PX * (e.shiftKey ? 0.1 : 1), 0, 1);
          y = e.clientY;
          setParam(id, toValue(PARAMS[id], n));
        },
        end: () => end(id),
      });
      knob.addEventListener("dblclick", () => setParam(id, PARAMS[id].def));
    });
  }

  function wireFader() {
    const bay = document.querySelector(".fader-bay"), fader = $("vol-fader"), INSET = 7;
    onRender("volume", v => { bay.style.setProperty("--fv", v.toFixed(4)); setText("vol-val", v.toFixed(2)); });
    const follow = e => {
      const r = fader.getBoundingClientRect(), inset = INSET * Acid.scaleOf(fader);
      setParam("volume", clamp(1 - (e.clientY - r.top - inset) / Math.max(1, r.height - inset * 2), 0, 1));
    };
    Acid.drag(fader, {
      start: e => { begin("volume"); follow(e); },
      move: follow,
      end: () => end("volume"),
    });
  }

  // Cursori orizzontali; perUnit converte il valore del cursore in quello del parametro.
  function wireSlider(inputId, labelId, id, perUnit) {
    const input = $(inputId);
    onRender(id, v => {
      const pos = Math.round(v / perUnit);
      input.value = pos;
      input.style.setProperty("--p", (pos / input.max * 100) + "%");
      setText(labelId, pos + "%");
    });
    input.addEventListener("input", () => { begin(id); setParam(id, input.value * perUnit); });
    input.addEventListener("change", () => end(id));
  }

  function wireReadouts() {
    for (const [id, key] of Object.entries(LCD)) {
      const bar = $("lcd-" + key + "-b");
      onRender(id, (v, n) => {
        setText("lcd-" + key, id === "cutoff" ? Math.round(v) : v.toFixed(2));
        bar.style.width = (n * 100).toFixed(1) + "%";
      });
    }
    const curve = () => {
      const knee = 28 + toNorm(PARAMS.cutoff, values.cutoff) * 52;
      const peak = 7 - Math.min(.9, values.resonance) * 4;
      $("lcd-vcf-curve").setAttribute("d",
        `M0 7 C${Math.max(8, knee - 26)} 7 ${Math.max(12, knee - 10)} 7 ${knee - 4} ${peak} C${knee + 3} ${peak} ${knee + 7} 18 100 22`);
    };
    onRender("cutoff", curve);
    onRender("resonance", curve);

    for (const id in PARAMS) {
      const value = $("dsp-" + id), bar = $("bar-" + id);
      if (value) onRender(id, v => { value.textContent = fxText(id, v); });
      if (bar) onRender(id, (_, n) => { bar.style.width = (n * 100).toFixed(1) + "%"; });
    }
  }

  function wireSwitches() {
    for (const fx of ["delay", "reverb", "dist", "chorus"]) {
      const id = fx + "On", unit = $("fxunit-" + fx), power = unit.querySelector(".fxpower");
      power.onclick = () => setParam(id, !values[id]);
      onRender(id, on => { unit.classList.toggle("off", !on); power.classList.toggle("on", on); });
    }

    $$("[data-wave]").forEach(b => {
      const square = b.dataset.wave === "square";
      b.onclick = () => setParam("waveform", square);
      onRender("waveform", v => b.classList.toggle("active", v === square));
    });
    onRender("waveform", square => {
      setText("wave-lcd", square ? "SQR" : "SAW");
      $("lcd-vco-wave").setAttribute("d", square
        ? "M0 21 L0 3 L25 3 L25 21 L50 21 L50 3 L75 3 L75 21 L100 21"
        : "M0 21 L25 3 L25 21 L50 3 L50 21 L75 3 L75 21 L100 3");
    });

    $("midi-switch").onclick = () => setParam("midiMode", !values.midiMode);
    $$("[data-source]").forEach(b => {
      const midi = b.dataset.source === "midi";
      b.onclick = () => setParam("midiMode", midi);
      onRender("midiMode", v => b.classList.toggle("on", v === midi));
    });
    onRender("midiMode", midi => {
      $("midi-switch").classList.toggle("on", midi);
      $("midi-switch").setAttribute("aria-checked", String(midi));
      setText("midi-lbl", midi ? "ON" : "OFF");
      $("srcmode-thumb").style.transform = `translateX(${midi ? 0 : 100}%)`;
    });

    $("shuffle-btn").onclick = () => setParam("swing", values.swing > 0 ? 0 : 50);
    onRender("swing", v => $("shuffle-btn").classList.toggle("acid", v > 0));
  }

  // ── Trasporto ──────────────────────────────────────────────────────────
  const togglePlay = () => setParam("play", !values.play);

  function renderTransport() {
    const { playing } = state;
    // PLAY premuto, ma si aspetta il trasporto della DAW o un tasto in MIDI mode.
    const armed = values.play && !playing && (state.hostTransport || values.midiMode);
    const on = playing || values.play;
    $$('[data-action="play"]').forEach(b => {
      b.classList.toggle("acid", on);
      b.classList.toggle("transport-playing", playing);
      b.classList.toggle("transport-armed", armed);
    });
    $$('[data-action="stop"]').forEach(b => b.classList.toggle("acid", !on));
    for (const led of [document.querySelector(".led-run"), $("play-ind")]) {
      led.classList.toggle("on", playing);
      led.classList.toggle("armed", armed);
    }
    setText("run-state", playing ? "Active" : armed ? "Armed" : "Standby");
  }

  function wireTransport() {
    $$('[data-action="play"]').forEach(b => { b.onclick = togglePlay; });
    $$('[data-action="stop"]').forEach(b => { b.onclick = () => setParam("play", false); });
    onRender("play", renderTransport);
    onRender("midiMode", renderTransport);

    const typing = t => /INPUT|TEXTAREA|SELECT/.test(t.tagName || "") || t.isContentEditable;
    addEventListener("keydown", e => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      if (e.code === "Space") { e.preventDefault(); e.stopPropagation(); togglePlay(); return; }
      const note = KEYMAP[e.key.toLowerCase()];
      if (backend.noteOn && values.midiMode && note !== undefined) { e.preventDefault(); backend.noteOn(note); }
    });
    addEventListener("keyup", e => {
      const note = KEYMAP[(e.key || "").toLowerCase()];
      if (backend.noteOff && values.midiMode && note !== undefined) backend.noteOff(note);
    });
  }

  // ── Tempo ──────────────────────────────────────────────────────────────
  const bpm = () => Math.round(state.hostTempo ? state.tempo : values.tempo);

  function renderTempo() {
    $$("[data-bpm]").forEach(e => { if (e !== document.activeElement) e.textContent = bpm(); });
    $("bpm-display").contentEditable = String(!state.hostTempo);
    document.body.classList.toggle("host-tempo", state.hostTempo);
  }

  function setTempo(v) {
    if (state.hostTempo || !Number.isFinite(v)) { renderTempo(); return; }
    setParam("tempo", clamp(Math.round(v), PARAMS.tempo.min, PARAMS.tempo.max));
  }

  function wireTempo() {
    onRender("tempo", renderTempo);

    const wheel = $("bpm-wheel"), ridges = wheel.querySelector(".tw-ridges"), RIDGE = 7, PX_PER_BPM = 3;
    let y0 = 0, bpm0 = 0, spin = 0, spin0 = 0;
    Acid.drag(wheel, {
      start: e => { if (state.hostTempo) return; y0 = e.clientY; bpm0 = bpm(); spin0 = spin; begin("tempo"); },
      move: e => {
        if (!touched.has("tempo")) return;
        const dy = y0 - e.clientY;
        spin = spin0 - dy;
        ridges.style.setProperty("--tw", ((spin % RIDGE) + RIDGE) % RIDGE + "px");
        const target = bpm0 + Math.round(dy / PX_PER_BPM);
        if (target !== bpm()) setTempo(target);
      },
      end: () => end("tempo"),
    });

    const display = $("bpm-display");
    display.inputMode = "numeric";
    display.onfocus = () => getSelection().selectAllChildren(display);
    display.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); display.blur(); } };
    display.onblur = () => setTempo(parseInt(display.textContent.replace(/\D/g, ""), 10));

    let nudge = 1, taps = [];
    $$("[data-nudge]").forEach(b => { b.onclick = () => setTempo(bpm() + b.dataset.nudge * nudge); });
    $$("[data-nudge-size]").forEach(b => {
      b.onclick = () => {
        nudge = +b.dataset.nudgeSize;
        $$("[data-nudge-size]").forEach(o => o.classList.toggle("acid", o === b));
      };
    });
    $("tap-btn").onclick = () => {
      const now = performance.now();
      if (now - taps[taps.length - 1] > 2000) taps = [];
      taps = [...taps, now].slice(-4);
      if (taps.length > 1) setTempo(60000 * (taps.length - 1) / (now - taps[0]));
      $("tap-btn").classList.add("active");
      setTimeout(() => $("tap-btn").classList.remove("active"), 120);
    };
  }

  // ── Pattern ────────────────────────────────────────────────────────────
  let draftChain = [];                      // tasti toccati nel trascinamento in corso

  function renderPatterns() {
    const chain = draftChain.length ? draftChain : state.chain || [];
    const paint = (el, i) => {
      const current = i === state.pattern, queued = i === state.pendingPattern;
      el.classList.toggle("active", current);
      el.classList.toggle("queued", queued);
      el.classList.toggle("chain-sel", chain.includes(i) && !current && !queued);
      return current;
    };
    [...$("pat-btns").children].forEach(paint);
    [...$("pat-btns-seq").children].forEach((b, i) => b.classList.toggle("acid", paint(b, i)));
    const n = two(state.pattern + 1);
    ["lcd-pat", "seq-pat", "pr-pat", "pr-title-pat"].forEach(id => setText(id, n));
  }

  function wirePatterns() {
    const keys = $("pat-btns"), mini = $("pat-btns-seq");
    for (let i = 0; i < 9; i++) {
      const key = document.createElement("div");
      key.className = "keycap pat-btn";
      key.innerHTML = `<div class="keycap-base"><div class="keycap-top"><span class="keycap-num">${i + 1}</span><span class="keycap-led"></span></div></div>`;
      keys.appendChild(key);

      const b = document.createElement("button");
      b.className = "btn sm pat-mini";
      b.textContent = i + 1;
      b.onclick = () => backend.selectPattern(i);
      mini.appendChild(b);

      // Un clic sceglie il pattern; trascinando su più tasti si fa una catena.
      Acid.drag(key, {
        start: () => { draftChain = [i]; renderPatterns(); },
        move: e => {
          const hit = document.elementFromPoint(e.clientX, e.clientY);
          const at = [...keys.children].indexOf(hit && hit.closest(".keycap"));
          if (at >= 0 && !draftChain.includes(at)) { draftChain.push(at); renderPatterns(); }
        },
        end: () => {
          const list = draftChain;
          draftChain = [];
          if (list.length > 1) backend.setChain(list); else backend.selectPattern(i);
          renderPatterns();
        },
      });
    }
  }

  // ── Step ───────────────────────────────────────────────────────────────
  const roll = new Acid.PianoRoll({ onStep: editStep });
  let pads = [];

  function editStep(i, change) {
    const step = { ...state.steps[i], ...change };
    state.steps = state.steps.map((s, j) => (j === i ? step : s));
    renderSteps();
    backend.setStep(i, step);
  }

  function replaceSteps(steps) {
    state.steps = Acid.cloneSteps(steps);
    renderSteps();
    backend.setPattern(state.steps);
  }

  function renderSteps(recenter) {
    state.steps.forEach((s, i) => {
      pads[i].pad.classList.toggle("on", s.gate);
      pads[i].accent.classList.toggle("on", s.accent);
      pads[i].slide.classList.toggle("on", s.slide);
    });
    setText("seq-gate", two(state.steps.filter(s => s.gate).length));
    roll.setSteps(state.steps, recenter);
  }

  function renderPlayhead() {
    const at = state.playing ? state.step : -1;
    pads.forEach((p, i) => p.pad.classList.toggle("cur", i === at));
    setText("seq-step", at < 0 ? "--" : two(at + 1));
    setText("slcd", two(Math.max(at, 0) + 1));
    roll.setPlayhead(at);
  }

  function wireSteps() {
    pads = state.steps.map((_, i) => {
      const cell = document.createElement("div");
      cell.className = "padcell" + (i % 4 === 0 ? " beat" : "");
      cell.innerHTML = `<div class="pad-num">${two(i + 1)}</div>
        <button class="pad" type="button" title="Step ${i + 1} — gate"><span class="pad-face"></span><span class="pad-led"></span></button>
        <div class="pad-mods"><span class="pmod acc" title="Accent"></span><span class="pmod sld" title="Slide"></span></div>`;
      $("seq-pads").appendChild(cell);
      const part = (sel, field) => {
        const el = cell.querySelector(sel);
        el.onclick = () => editStep(i, { [field]: !state.steps[i][field] });
        return el;
      };
      return { pad: part(".pad", "gate"), accent: part(".acc", "accent"), slide: part(".sld", "slide") };
    });

    $("random-btn").onclick = () => replaceSteps(roll.randomSteps());
    $("clear-btn").onclick = () => replaceSteps([]);
    $$("[data-res]").forEach(b => { b.onclick = () => backend.setResolution(+b.dataset.res); });
  }

  function renderResolution() {
    $$("[data-res]").forEach(b => b.classList.toggle("acid", +b.dataset.res === state.resolution));
    setText("res-lcd", RESOLUTION[state.resolution]);
  }

  // ── Preset ─────────────────────────────────────────────────────────────
  let libraryName = "";                     // voce della libreria caricata per ultima

  function renderPreset() {
    const d = factory[state.preset];
    setText("lcd-preset", d ? d.name : "Custom");
    setText("lcd-bank", d ? two(state.preset + 1) : "--");
    if (d) { $("factory-select").value = state.preset; renderFactoryCard(state.preset); }
    $("synth-select").value = state.synthPreset;          // -1: nessuna voce scelta
    renderSynthCard(synth[state.synthPreset] || currentVoice());
    renderLoaded();
  }

  function renderLoaded() {
    const d = factory[$("factory-select").value];
    setText("loaded-name", libraryName || d.name);
    setText("loaded-type", libraryName ? "User Library" : `Factory Pattern · ${d.tempo} BPM`);
  }

  function renderFactoryCard(i) {
    const pattern = banks[i][0], on = pattern.filter(s => s.gate);
    const classes = [...new Set(on.map(s => s.note % 12))].sort((a, b) => a - b);
    setText("fp-tempo", factory[i].tempo + " BPM");
    setText("fp-gate", on.length + "/16");
    setText("fp-artic", on.filter(s => s.accent).length + " · " + on.filter(s => s.slide).length);
    setText("fp-scale", classes.map(c => PITCH_CLASSES[c]).join(" "));
    $("fp-preview").replaceChildren(...pattern.map(s => {
      const cell = document.createElement("div");
      cell.className = "fp-cell" + (s.accent ? " accent" : "") + (s.slide ? " slide" : "");
      if (s.gate) {
        const bar = document.createElement("i");
        bar.style.height = clamp((s.note - 36) / 36 * 100, 18, 100).toFixed(0) + "%";
        cell.appendChild(bar);
      }
      return cell;
    }));
  }

  const currentVoice = () => ({
    name: "Custom", cut: toNorm(PARAMS.cutoff, values.cutoff), res: values.resonance,
    env: values.envMod, dec: Math.min(1, values.decay), acc: values.accent,
  });

  function renderSynthCard(d) {
    setText("sp-name", d.name);
    $("synth-bars").innerHTML = [["CUTOFF", d.cut], ["RESO", d.res], ["ENV", d.env], ["DECAY", d.dec], ["ACCENT", d.acc]]
      .map(([label, v]) => `<div class="synth-bar"><span class="dsp-k">${label}</span>
        <div class="dsp-bar"><i style="width:${Math.round(v * 100)}%"></i></div>
        <span class="dsp-v">${Math.round(v * 100)}%</span></div>`).join("");

    const x = 48 + d.cut * 205, base = 31, peak = Math.max(8, base - d.res * 25);
    const fall = Math.min(288, x + 38 + d.cut * 16);
    $("sp-curve").setAttribute("d",
      `M0 ${base} C${x * .42} ${base} ${Math.max(0, x - 38)} ${base} ${x} ${peak} C${x + 17} ${peak} ${fall} 91 300 102`);
    $("sp-res-dot").setAttribute("cx", x.toFixed(1));
    $("sp-res-dot").setAttribute("cy", peak.toFixed(1));
  }

  function loadPreset(i) {
    libraryName = "";
    backend.loadPreset(i);
  }

  function wirePresets() {
    const fill = (select, list) => list.forEach((d, i) => select.add(new Option(`${two(i + 1)} — ${d.name}`, i)));
    const factorySelect = $("factory-select"), synthSelect = $("synth-select"), load = $("load-preset-btn");
    fill(factorySelect, factory);
    fill(synthSelect, synth);
    factorySelect.value = ACID_PRESETS.initialBank;
    factorySelect.onchange = () => loadPreset(+factorySelect.value);
    synthSelect.onchange = () => backend.loadSynthPreset(+synthSelect.value);

    const jump = d => loadPreset((Math.max(state.preset, 0) + d + factory.length) % factory.length);
    $("pnav-prev").onclick = () => jump(-1);
    $("pnav-next").onclick = () => jump(1);

    const label = load.textContent;
    let timer = 0;
    load.onclick = () => {
      loadPreset(+factorySelect.value);
      clearTimeout(timer);
      load.classList.add("confermato");
      load.textContent = "CARICATO";
      timer = setTimeout(() => { load.classList.remove("confermato"); load.textContent = label; }, 850);
    };
    renderFactoryCard(+factorySelect.value);
  }

  // ── Navigazione ────────────────────────────────────────────────────────
  function wireTabs() {
    $$(".tab").forEach(tab => {
      tab.onclick = () => {
        $$(".tab").forEach(t => t.classList.toggle("active", t === tab));
        $$(".page").forEach(p => p.classList.toggle("active", p.id === "page-" + tab.dataset.page));
        roll.draw();
      };
    });
  }

  // ── Dal backend allo schermo ───────────────────────────────────────────
  const view = {
    onParam(id, v) {
      if (touched.has(id)) return;
      values[id] = v;
      render(id);
    },
    onRange(id, range) {
      if (!(range.max > range.min)) return;
      Object.assign(PARAMS[id], range);
      render(id);
    },
    onState(next) {
      const before = state;
      state = { ...before, ...next };
      if (next.steps) state.steps = Acid.cloneSteps(next.steps);
      const recenter = !view.ready || state.pattern !== before.pattern || state.preset !== before.preset;
      view.ready = true;
      renderSteps(recenter);
      renderPatterns();
      renderPlayhead();
      renderResolution();
      renderPreset();
      renderTransport();
      renderTempo();
    },
    onPlayhead({ step, playing }) {
      const changed = playing !== state.playing;
      if (!changed && step === state.step) return;
      state.step = step;
      state.playing = playing;
      renderPlayhead();
      if (changed) renderTransport();
    },
    onStatus(text) { setText("audio-status", text); },
  };

  // Usato dalla libreria utente
  Acid.app = {
    backend,
    snapshot() {
      const { play, midiMode, ...params } = values;
      return { v: 2, params };
    },
    loadSnapshot(name, saved, steps) {
      const params = Acid.savedParams(saved);
      if (params) backend.setParams(params);
      state.steps = Acid.cloneSteps(steps);
      renderSteps(true);
      backend.setPattern(state.steps);
      libraryName = name;
      renderLoaded();
    },
    steps: () => state.steps,
  };

  document.body.classList.add(backend.isPlugin ? "is-plugin" : "is-web");
  wireTabs();
  wireKnobs();
  wireFader();
  wireSlider("swing-range", "swing-val", "swing", 1);
  wireSlider("accamt-range", "accamt-val", "accent", 0.01);
  wireReadouts();
  wireSwitches();
  wireTransport();
  wireTempo();
  wirePatterns();
  wireSteps();
  wirePresets();
  Object.keys(values).forEach(render);
  new Acid.Displays(() => backend.readAudio());
  document.addEventListener("acid:scale", () => roll.draw());
  backend.connect(view);
})(window.Acid);

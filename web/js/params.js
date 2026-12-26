// Parametri del synth: range, valori iniziali e conversioni.
// Gli id e le unità sono gli stessi dei parametri del plugin.
window.Acid = window.Acid || {};

(function (Acid) {
  "use strict";

  const unit = def => ({ min: 0, max: 1, skew: 1, def });

  const PARAMS = {
    cutoff:        { ...ACID_PRESETS.cutoffRange, def: 420 },
    resonance:     unit(0.74),
    envMod:        unit(0.72),
    decay:         { min: 0.05, max: 2, skew: 0.4, def: 0.22 },
    accent:        unit(0.76),
    volume:        unit(0.70),
    tuning:        { min: -12, max: 12, skew: 1, def: 0 },
    distortion:    unit(0.05),
    subOsc:        unit(0),
    tempo:         { min: 60, max: 200, skew: 1, def: 128 },
    swing:         { min: 0, max: 75, skew: 1, def: 0 },
    delayTime:     { min: 0.02, max: 0.75, skew: 1, def: 0.375 },
    delayFeedback: { min: 0, max: 0.9, skew: 1, def: 0.28 },
    delayMix:      unit(0),
    reverbSize:    unit(0.35),
    reverbDamp:    unit(0.55),
    reverbMix:     unit(0),
    chorusRate:    unit(0.3),
    chorusDepth:   unit(0.4),
    chorusMix:     unit(0),
    distTone:      unit(1),
    distLevel:     unit(0.5),
  };

  const SWITCHES = {
    play: false, waveform: false, midiMode: false,
    distOn: true, delayOn: false, reverbOn: false, chorusOn: false,
  };

  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const toNorm = (r, v) => Math.pow(clamp((v - r.min) / (r.max - r.min), 0, 1), r.skew);
  const toValue = (r, n) => r.min + (r.max - r.min) * Math.pow(clamp(n, 0, 1), 1 / r.skew);

  function defaults() {
    const out = { ...SWITCHES };
    for (const id in PARAMS) out[id] = PARAMS[id].def;
    return out;
  }

  const fxSwitches = p => ({
    delayOn: p.delayMix > 0, reverbOn: p.reverbMix > 0, distOn: p.distortion > 0,
  });

  // Voce di fabbrica → valori dei parametri.
  function presetParams(d) {
    const p = {
      cutoff: toValue(ACID_PRESETS.cutoffRange, d.cut),
      resonance: d.res, envMod: d.env, decay: d.dec, accent: d.acc, volume: d.vol,
      distortion: d.dis, waveform: d.wave === "SQR", subOsc: d.sub,
      delayTime: d.dlyT, delayFeedback: d.dlyF, delayMix: d.dlyM,
      reverbSize: d.rvbS, reverbMix: d.rvbM,
    };
    return Object.assign(p, fxSwitches(p));
  }

  // Parametri di uno stato salvato. Il formato 1 teneva l'accordatura in cent
  // e gli effetti in un oggetto a parte.
  function savedParams(saved) {
    if (!saved || !saved.params) return null;
    const out = {};
    const take = (id, v) => {
      if (id in PARAMS) { if (Number.isFinite(+v)) out[id] = clamp(+v, PARAMS[id].min, PARAMS[id].max); }
      else if (id in SWITCHES && id !== "play" && id !== "midiMode") out[id] = !!v;
    };
    for (const [id, v] of Object.entries(saved.params)) take(id, v);

    if (saved.v === 1) {
      if (saved.params.tuning != null) take("tuning", saved.params.tuning / 100);
      const fx = saved.fx;
      if (fx) {
        take("delayTime", fx.dlyT); take("delayFeedback", fx.dlyF); take("delayMix", fx.dlyM);
        take("reverbSize", fx.rvbS); take("reverbMix", fx.rvbM); take("distortion", fx.dis);
        Object.assign(out, fxSwitches(out));
      }
    }
    return out;
  }

  const cloneSteps = steps => Array.from({ length: 16 }, (_, i) => {
    const s = (steps && steps[i]) || {};
    return {
      note: Number.isFinite(s.note) ? clamp(s.note | 0, 0, 127) : 48,
      gate: !!s.gate, accent: !!s.accent, slide: !!s.slide, octave: s.octave | 0,
    };
  });

  Object.assign(Acid, { PARAMS, SWITCHES, clamp, toNorm, toValue, defaults, presetParams, savedParams, cloneSteps });
})(window.Acid);

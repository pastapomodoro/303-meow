#!/usr/bin/env node
// Genera Source/Presets.h da web/js/presets.js, unica sorgente dei preset.
// Con --check non scrive: esce con 1 se il file C++ non e' aggiornato.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "web/js/presets.js");
const target = path.join(root, "Source/Presets.h");

const context = vm.createContext({});
vm.runInContext(fs.readFileSync(source, "utf8"), context, { filename: source });
const { factory, synth, banks, cutoffRange, initialBank } = context.ACID_PRESETS;

const f = (x) => {
  const s = String(+(+x).toFixed(4));
  return (s.includes(".") ? s : s + ".0") + "f";
};
const hz = (n) => Math.round((cutoffRange.min + (cutoffRange.max - cutoffRange.min) * n ** (1 / cutoffRange.skew)) * 10) / 10;
const str = (s) => JSON.stringify(s);

const voices = synth.map((p) =>
  `    { ${[str(p.name), f(hz(p.cut)), f(p.res), f(p.env), f(p.dec), f(p.acc), f(p.vol), f(p.dis),
            p.wave === "SQR", f(p.sub ?? 0), f(p.dlyT), f(p.dlyF), f(p.dlyM), f(p.rvbS), f(p.rvbM)].join(", ")} },`);

const full = factory.map((p, i) => {
  const voice = synth.findIndex((s) => s.name === p.name);
  if (voice < 0) throw new Error(`nessuna voce synth per "${p.name}"`);
  const rows = banks[i].map((pattern) => {
    if (pattern.length !== 16) throw new Error(`"${p.name}": pattern di ${pattern.length} step`);
    return "        {{ " + pattern.map((s) =>
      `{${s.note},${+!!s.gate},${+!!s.accent},${+!!s.slide},${s.octave | 0}}`).join(",") + " }},";
  });
  return `    { ${str(p.name)}, ${f(p.tempo)}, ${voice}, {{\n${rows.join("\n")}\n    }} },`;
});

const out = `#pragma once
// Generato da scripts/generate-presets.mjs: modificare web/js/presets.js.
#include "Sequencer/StepSequencer.h"
#include <array>

struct SynthPreset
{
    const char* name;
    float cutoff, resonance, envMod, decay, accent, volume, distortion;
    bool  square;
    float subOsc, delayTime, delayFeedback, delayMix, reverbSize, reverbMix;
};

struct PresetStep
{
    int note, gate, accent, slide, octave;
    operator Step() const { return { note, gate != 0, accent != 0, slide != 0, octave }; }
};

struct FactoryPreset
{
    const char* name;
    float tempo;
    int   synthPreset;
    std::array<std::array<PresetStep, Pattern::MAX_STEPS>, StepSequencer::NUM_PATTERNS> patterns;
};

inline constexpr int INITIAL_PRESET = ${initialBank};

inline constexpr std::array<SynthPreset, ${synth.length}> SYNTH_PRESETS {{
${voices.join("\n")}
}};

inline constexpr std::array<FactoryPreset, ${factory.length}> FACTORY_PRESETS {{
${full.join("\n")}
}};
`;

if (process.argv.includes("--check")) {
  if (fs.readFileSync(target, "utf8") !== out) {
    console.error("Source/Presets.h non e' aggiornato: lancia node scripts/generate-presets.mjs");
    process.exit(1);
  }
} else {
  fs.writeFileSync(target, out);
}

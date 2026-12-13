// Confronta il motore C++ con web/js/tb303-dsp.js: stesso preset, stessi
// campioni. Uso: node parity.mjs <AcidLabTests>
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

const root = path.join(import.meta.dirname, "..");
const context = vm.createContext({});
for (const file of ["web/js/presets.js", "web/js/tb303-dsp.js"])
  vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context);
const { ACID_PRESETS: presets, TB303Dsp } = context;

const SAMPLE_RATE = 48000, SECONDS = 4;
const { min, max, skew } = presets.cutoffRange;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "acidlab-"));
let failed = false;

presets.factory.forEach((preset, i) => {
  const voice = presets.synth.find((s) => s.name === preset.name);
  const dsp = new TB303Dsp(SAMPLE_RATE, () => {});
  const params = {
    cutoff: Math.round((min + (max - min) * voice.cut ** (1 / skew)) * 10) / 10,
    resonance: voice.res, envMod: voice.env, decay: voice.dec, accent: voice.acc, volume: voice.vol,
    distortion: voice.dis, subOsc: voice.sub, waveform: voice.wave === "SQR", tempo: preset.tempo,
    tuning: 0, swing: 0, resolution: 4, distTone: 1, distLevel: 0.5,
  };
  for (const [id, value] of Object.entries(params)) dsp.onMessage({ type: "param", id, value });
  dsp.onMessage({ type: "pattern", steps: presets.banks[i][0] });
  dsp.onMessage({ type: "transport", playing: true });
  const web = new Float32Array(SAMPLE_RATE * SECONDS);
  dsp.render(web, web);

  const file = path.join(dir, `${i}.f32`);
  execFileSync(process.argv[2], ["--render", String(i), String(web.length), file]);
  const cpp = new Float32Array(fs.readFileSync(file).buffer.slice(0));

  let error = 0, signal = 0;
  web.forEach((x, n) => { error += (x - cpp[n]) ** 2; signal += x * x; });
  const db = 10 * Math.log10(error / signal);
  const ok = cpp.length === web.length && db < -40;
  failed ||= !ok;
  console.log(`${ok ? "ok " : "NO "} ${preset.name.padEnd(16)} differenza ${db.toFixed(1)} dB`);
});

fs.rmSync(dir, { recursive: true });
process.exit(failed ? 1 : 0);

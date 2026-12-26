// Prove dell'interfaccia in un browser vero, senza finestra.
// Uso: npm install && npm test   (CHROME_PATH per indicare un altro browser)
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright-core");
const { createServer } = require("../../scripts/serve.js");

const SHOTS = path.join(__dirname, "screenshots");
const TABS = ["synth", "seq", "fx", "preset", "settings"];

function findBrowser() {
  const cache = path.join(os.homedir(), process.platform === "darwin" ? "Library/Caches/ms-playwright" : ".cache/ms-playwright");
  const cached = !fs.existsSync(cache) ? [] : fs.readdirSync(cache)
    .filter(d => d.startsWith("chromium")).sort().reverse()
    .flatMap(d => fs.readdirSync(path.join(cache, d)).map(sub => path.join(cache, d, sub)))
    .flatMap(d => ["chrome-headless-shell", "headless_shell", "chrome",
      "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
      "Chromium.app/Contents/MacOS/Chromium"].map(bin => path.join(d, bin)));
  const found = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    ...cached,
  ].find(p => p && fs.existsSync(p));
  if (!found) throw new Error("Nessun Chrome trovato: imposta CHROME_PATH");
  return found;
}

let server, browser, origin;

before(async () => {
  server = createServer();
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: findBrowser(), args: ["--autoplay-policy=no-user-gesture-required"] });
  fs.mkdirSync(SHOTS, { recursive: true });
});
after(async () => {
  await browser.close();
  server.close();
});

// Apre la pagina e tiene nota di ogni errore, 404 o richiesta verso l'esterno.
async function open({ plugin = false, width = 1160, height = 700, storage = {} } = {}) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  const problems = [];
  page.on("console", m => { if (["error", "warning"].includes(m.type())) problems.push(m.text()); });
  page.on("pageerror", e => problems.push(e.message));
  page.on("response", r => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
  page.on("request", r => { if (!/^(data|blob):/.test(r.url()) && !r.url().startsWith(origin)) problems.push("esterna " + r.url()); });
  await page.addInitScript(items => {
    window.__audioContexts = 0;
    const Real = window.AudioContext;
    window.AudioContext = class extends Real { constructor(...a) { super(...a); window.__audioContexts++; } };
    if (!sessionStorage.seeded) {
      sessionStorage.seeded = 1;
      for (const k in items) localStorage.setItem(k, items[k]);
    }
  }, storage);
  if (plugin) await page.addInitScript({ path: path.join(__dirname, "juce-stub.js") });
  await page.goto(origin);
  await page.waitForTimeout(150);
  return Object.assign(page, { problems, done: async () => { assert.deepEqual(problems, []); await context.close(); } });
}

const tab = (page, name) => page.click(`[data-page="${name}"]`);
const text = (page, sel) => page.locator(sel).first().innerText();
const count = (page, sel) => page.locator(sel).count();
const value = (page, id) => page.locator(`.page.active [data-param="${id}"]`).evaluate(k => +k.style.getPropertyValue("--v"));

async function dragKnob(page, id, dy, moves = 5) {
  const box = await page.locator(`.page.active [data-param="${id}"]`).boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy, { steps: moves });
  await page.mouse.up();
}

// Centro della cella (step, riga) del piano roll, in pixel di schermo.
async function cell(page, step, row, rows = 8) {
  const b = await page.locator("#piano-roll-canvas").boundingBox();
  return [b.x + (step + 0.5) * b.width / 16, b.y + (row + 0.5) * b.height / rows];
}

async function shoot(page, prefix) {
  for (const name of TABS) {
    await tab(page, name);
    await page.mouse.move(1, 1);
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(SHOTS, `${prefix}-${name}.png`) });
  }
}

describe("web", () => {
  test("si apre pulita in ogni scheda", async () => {
    const page = await open();
    assert.equal(await count(page, ".pad"), 16);
    assert.equal(await count(page, "#pat-btns .keycap"), 9);
    assert.equal(await count(page, "#pat-btns-seq button"), 9);
    assert.equal(await text(page, "#lcd-preset"), "Night Drive");
    assert.equal(await page.evaluate(() => window.__audioContexts), 0);
    await shoot(page, "web");
    await page.done();
  });

  test("PLAY avvia il sequencer, STOP lo ferma", async () => {
    const page = await open();
    await page.click('.page.active [data-action="play"]');
    await page.waitForFunction(() => document.querySelector(".led-run").classList.contains("on"));
    const seen = new Set();
    for (let i = 0; i < 12; i++) { seen.add(await text(page, "#seq-step")); await page.waitForTimeout(70); }
    assert.ok(seen.size > 3, `step visti: ${[...seen]}`);
    assert.equal(await count(page, ".pad.cur"), 1);
    await page.waitForFunction(() => document.querySelector(".scope-wrap").classList.contains("live"));
    await page.waitForFunction(() => +document.getElementById("hy-needle").style.getPropertyValue("--psi") > 0.2);
    assert.equal(await text(page, "#run-state"), "Active".toUpperCase());

    await page.keyboard.press("Space");
    await page.waitForFunction(() => !document.querySelector(".led-run").classList.contains("on"));
    assert.equal(await count(page, ".pad.cur"), 0);
    await page.done();
  });

  test("i preset muovono manopole, LCD e menu", async () => {
    const page = await open();
    const cutoff = await value(page, "cutoff"), bpm = await text(page, ".bpm-num");
    await page.click("#pnav-next");
    assert.equal(await text(page, "#lcd-preset"), "Deep Squelch");
    assert.equal(await text(page, "#lcd-bank"), "05");
    assert.notEqual(await value(page, "cutoff"), cutoff);
    assert.notEqual(await text(page, ".bpm-num"), bpm);
    await tab(page, "preset");
    assert.equal(await page.inputValue("#factory-select"), "4");
    assert.equal(await page.inputValue("#synth-select"), "16");
    await page.selectOption("#synth-select", "2");
    assert.equal(await text(page, "#sp-name"), "Rubber Square");
    await tab(page, "synth");
    assert.equal(await text(page, "#wave-lcd"), "SQR");
    await page.done();
  });

  test("la manopola aggiorna etichetta e LCD, e lo stesso parametro altrove", async () => {
    const page = await open();
    await dragKnob(page, "cutoff", -60);
    const label = await page.locator('[data-param="cutoff"] ~ .knob-val').innerText();
    assert.equal(label, (await text(page, "#lcd-cut")) + "Hz");
    await dragKnob(page, "distortion", -45);
    const drive = await value(page, "distortion");
    await tab(page, "fx");
    assert.equal(await value(page, "distortion"), drive);
    assert.equal(await text(page, "#dsp-distortion"), Math.round(drive * 100) + "%");
    await dragKnob(page, "distTone", 60);
    assert.notEqual(await text(page, "#dsp-distTone"), "100%");
    await page.click("#fxunit-chorus .fxpower");
    assert.equal(await count(page, "#fxunit-chorus.off"), 0);
    await page.done();
  });

  test("il fader del volume segue il dito", async () => {
    const page = await open();
    const b = await page.locator("#vol-fader").boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + b.height - 2);
    assert.equal(await text(page, "#vol-val"), "0.00");
    await page.mouse.click(b.x + b.width / 2, b.y + 2);
    assert.equal(await text(page, "#vol-val"), "1.00");
    await page.done();
  });

  test("pattern: da fermi cambia subito, in corsa a fine giro, trascinando fa la catena", async () => {
    const page = await open();
    const key = n => page.locator("#pat-btns .keycap").nth(n);
    await key(3).click();
    assert.equal(await text(page, "#lcd-pat"), "04");

    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press("Space");
    await page.waitForFunction(() => document.querySelector(".led-run").classList.contains("on"));
    await key(0).click();
    assert.equal(await count(page, "#pat-btns .queued"), 1);
    assert.equal(await text(page, "#lcd-pat"), "04");
    await page.waitForFunction(() => document.getElementById("lcd-pat").textContent === "01", null, { timeout: 6000 });

    const from = await key(0).boundingBox(), to = await key(2).boundingBox();
    await page.mouse.move(from.x + 10, from.y + 10);
    await page.mouse.down();
    await page.mouse.move(to.x + 10, to.y + 10, { steps: 12 });
    await page.mouse.up();
    assert.equal(await count(page, "#pat-btns .chain-sel"), 1);              // 1 attivo, 1 in coda, 1 in catena
    assert.equal(await count(page, "#pat-btns .queued"), 1);
    await page.done();
  });

  test("piano roll: scrive, cancella, accenta; la striscia dei 16 step segue", async () => {
    const page = await open();
    await tab(page, "seq");
    await page.click("#clear-btn");
    assert.equal(await count(page, ".pad.on"), 0);
    await page.mouse.click(...await cell(page, 5, 7));
    await page.locator("#accent-row > *").nth(5).click();
    assert.equal(await count(page, ".pad.on"), 1);
    assert.equal(await page.locator(".padcell").nth(5).locator(".on").count(), 2);
    await page.mouse.click(...await cell(page, 5, 7));
    assert.equal(await count(page, ".pad.on"), 0);

    const [x0, y] = await cell(page, 8, 3), [x1] = await cell(page, 11, 3);
    await page.mouse.move(x0, y);
    await page.mouse.down();
    await page.mouse.move(x1, y, { steps: 20 });
    await page.mouse.up();
    assert.equal(await count(page, ".pad.on"), 4);
    await page.click("#random-btn");
    assert.ok(await count(page, ".pad.on") > 2);
    await page.done();
  });

  test("tempo: rotella, campo numerico, ± e TAP", async () => {
    const page = await open();
    const bpm = () => text(page, "[data-bpm]").then(Number);
    const start = await bpm();
    const w = await page.locator("#bpm-wheel").boundingBox();
    await page.mouse.move(w.x + 10, w.y + 30);
    await page.mouse.down();
    await page.mouse.move(w.x + 10, w.y, { steps: 10 });
    await page.mouse.up();
    assert.equal(await bpm(), start + 10);
    await tab(page, "settings");
    await page.click("#bpm-display");
    await page.keyboard.type("999");
    await page.keyboard.press("Enter");
    assert.equal(await bpm(), 200);
    await page.click('[data-nudge-size="10"]');
    await page.click('[data-nudge="-1"]');
    assert.equal(await bpm(), 190);
    for (let i = 0; i < 4; i++) { await page.click("#tap-btn"); await page.waitForTimeout(450); }
    assert.ok(Math.abs(await bpm() - 125) < 25, `tap: ${await bpm()}`);
    await page.done();
  });

  test("MIDI mode: la tastiera del computer tiene in moto il pattern", async () => {
    const page = await open();
    await page.click("#midi-switch");
    assert.equal(await text(page, "#midi-lbl"), "ON");
    await page.keyboard.down("d");
    await page.waitForFunction(() => document.querySelector(".led-run").classList.contains("on"));
    await page.keyboard.up("d");
    await page.waitForFunction(() => !document.querySelector(".led-run").classList.contains("on"));
    await tab(page, "settings");
    assert.equal(await count(page, '.mode.on[data-source="midi"]'), 1);
    await page.done();
  });

  test("manopola: doppio clic torna al valore iniziale, Maiusc regola fine", async () => {
    const page = await open();
    const start = await value(page, "resonance");
    await page.keyboard.down("Shift");
    await dragKnob(page, "resonance", 50);
    await page.keyboard.up("Shift");
    const fine = Math.abs(await value(page, "resonance") - start);
    assert.ok(fine > 0 && fine < 0.06, `passo fine: ${fine}`);
    await page.locator('[data-param="resonance"].knob').first().dblclick();
    assert.ok(Math.abs(await value(page, "resonance") - 0.74) < 0.01);
    await page.done();
  });

  test("lo stato sopravvive al ricaricamento", async () => {
    const page = await open();
    await page.locator(".pad").nth(3).click();
    const pads = () => page.$$eval(".pad", p => p.map(x => +x.classList.contains("on")).join(""));
    await dragKnob(page, "resonance", 70);
    const saved = [await pads(), await value(page, "resonance")];
    await page.waitForTimeout(350);
    await page.reload();
    assert.deepEqual([await pads(), await value(page, "resonance")], saved);
    await page.done();
  });

  test("legge il salvataggio delle versioni precedenti", async () => {
    const old = {
      v: 1, banco: 1, variazione: 2, timbro: 4, resolution: 2,
      params: { cutoff: 1000, resonance: 0.5, tuning: 300, tempo: 140, waveform: true },
      pattern: Array.from({ length: 16 }, (_, i) => ({ note: 50, gate: i < 5, accent: false, slide: false, octave: 0 })),
    };
    const page = await open({ storage: { "acidlab-stato-v1": JSON.stringify(old) } });
    assert.equal(await text(page, "#lcd-pat"), "03");
    assert.equal(await text(page, "#lcd-preset"), "Rollin Acid");
    assert.equal(await text(page, "#lcd-cut"), "1000");
    assert.equal(await text(page, ".bpm-num"), "140");
    assert.equal(await text(page, "#res-lcd"), "1/8");
    assert.equal(await count(page, ".pad.on"), 5);
    await tab(page, "settings");
    assert.equal(await page.locator('[data-param="tuning"] ~ .knob-val').innerText(), "3.0");
    await page.done();
  });

  test("libreria utente: salva, ricarica, elimina, non interpreta HTML", async () => {
    const page = await open();
    await dragKnob(page, "cutoff", -50);
    const cutoff = await text(page, "#lcd-cut"), on = await count(page, ".pad.on");
    await tab(page, "preset");
    await page.fill("#ul-name", "<img src=x onerror=boom>");
    await page.click("#ul-save");
    assert.equal(await count(page, "#ul-list img"), 0);
    await page.selectOption("#factory-select", "0");
    await page.click("#ul-list .ul-btn >> nth=0");
    assert.equal(await text(page, "#loaded-name"), "<img src=x onerror=boom>");
    await tab(page, "synth");
    assert.equal(await text(page, "#lcd-cut"), cutoff);
    assert.equal(await count(page, ".pad.on"), on);
    await tab(page, "preset");
    await page.click("#ul-list .ul-btn >> nth=1");
    assert.equal(await count(page, ".ul-empty"), 1);
    await page.done();
  });
});

describe("plugin", () => {
  const log = page => page.evaluate(() => window.__host.log.splice(0));
  const host = (page, fn, arg) => page.evaluate(fn, arg).then(() => page.waitForTimeout(60));
  const calls = list => list.filter(e => e.id === "__juce__invoke").map(e => [e.name, ...e.params]);

  test("all'avvio chiede e non impone; nessun audio dal browser", async () => {
    const page = await open({ plugin: true, storage: { "acidlab-stato-v1": '{"v":1,"params":{"cutoff":200}}' } });
    const sent = await log(page);
    assert.equal(sent.filter(e => e.eventType === "requestInitialUpdate").length, 29);
    assert.deepEqual(calls(sent), [["requestState"]]);
    assert.equal(sent.length, 30);

    assert.equal(await count(page, ".pad"), 16);
    assert.equal(await count(page, "#pat-btns .keycap"), 9);
    assert.equal(await text(page, "#lcd-cut"), "4321");
    assert.equal(await text(page, "#lcd-pat"), "03");
    assert.equal(await text(page, "#lcd-preset"), "Custom");
    assert.equal(await text(page, ".bpm-num"), "97");
    assert.equal(await count(page, ".pad.on"), 4);
    await shoot(page, "plugin");
    assert.equal(await page.evaluate(() => window.__audioContexts), 0);
    assert.equal(await page.evaluate(() => localStorage["acidlab-stato-v1"]), '{"v":1,"params":{"cutoff":200}}');
    assert.deepEqual(await log(page), []);
    await page.done();
  });

  test("una manopola emette il suo parametro, con un solo inizio e una sola fine", async () => {
    const page = await open({ plugin: true });
    await log(page);
    await dragKnob(page, "cutoff", -30);
    const sent = await log(page);
    assert.deepEqual([...new Set(sent.map(e => e.id))], ["__juce__slidercutoff"]);
    const types = sent.map(e => e.eventType);
    assert.equal(types[0], "sliderDragStarted");
    assert.equal(types.at(-1), "sliderDragEnded");
    assert.equal(types.filter(t => t !== "valueChanged").length, 2);
    // Corsa di 150 px sul range dichiarato dal plugin (120–8000, skew .4)
    const n = Math.pow((4321 - 120) / 7880, 0.4) + 30 / 150;
    assert.ok(Math.abs(sent.at(-2).value - Math.min(8000, 120 + 7880 * Math.pow(Math.min(1, n), 2.5))) < 1);

    await tab(page, "settings");
    await log(page);
    const r = await page.locator("#swing-range").boundingBox();
    await page.mouse.move(r.x + 8, r.y + 3);
    await page.mouse.down();
    await page.mouse.move(r.x + 90, r.y + 3, { steps: 6 });
    await page.mouse.up();
    const swing = (await log(page)).map(e => e.eventType);
    assert.equal(swing.filter(t => t === "sliderDragStarted").length, 1);
    assert.equal(swing.at(-1), "sliderDragEnded");
    await page.done();
  });

  test("i valori dall'host aggiornano tutto e non tornano indietro", async () => {
    const page = await open({ plugin: true });
    await log(page);
    await host(page, () => {
      window.__host.setParam("cutoff", 1000);
      window.__host.setParam("distortion", 0.5);
      window.__host.setParam("waveform", true);
      window.__host.setParam("delayOn", true);
    });
    assert.equal(await text(page, "#lcd-cut"), "1000");
    assert.equal(await page.locator('[data-param="cutoff"] ~ .knob-val').innerText(), "1000Hz");
    assert.ok(Math.abs(await value(page, "cutoff") - Math.pow(880 / 7880, 0.4)) < 0.001);
    assert.equal(await text(page, "#wave-lcd"), "SQR");
    await tab(page, "fx");
    assert.equal(await text(page, "#dsp-distortion"), "50%");
    assert.equal(await count(page, "#fxunit-delay.off"), 0);
    assert.deepEqual(await log(page), []);
    await page.done();
  });

  test("pattern, step, catena, risoluzione e preset chiamano le funzioni native", async () => {
    const page = await open({ plugin: true });
    await log(page);
    await page.locator("#pat-btns .keycap").nth(5).click();
    await page.waitForTimeout(50);
    assert.equal(await text(page, "#lcd-pat"), "06");
    const before = await count(page, ".pad.on");
    await page.locator(".pad").nth(1).click();
    await page.waitForTimeout(50);
    assert.equal(await count(page, ".pad.on"), before + 1);
    await page.click('.res3[data-res="2"]');
    await page.click("#pnav-next");
    await page.waitForTimeout(50);
    assert.equal(await text(page, "#lcd-preset"), "Rollin Acid");
    assert.equal(await text(page, "#lcd-cut"), "1001");
    const sent = calls(await log(page));
    assert.deepEqual(sent[0], ["selectPattern", 5]);
    assert.equal(sent[1][0], "setStep");
    assert.equal(sent[1][1], 1);
    assert.deepEqual(Object.keys(sent[1][2]).sort(), ["accent", "gate", "note", "octave", "slide"]);
    assert.deepEqual(sent.slice(2), [["setResolution", 2], ["loadPreset", 1]]);

    const key = n => page.locator("#pat-btns .keycap").nth(n).boundingBox();
    const a = await key(0), b = await key(2);
    await page.mouse.move(a.x + 9, a.y + 9);
    await page.mouse.down();
    await page.mouse.move(b.x + 9, b.y + 9, { steps: 12 });
    await page.mouse.up();
    await tab(page, "seq");
    await page.click("#random-btn");
    const more = calls(await log(page));
    assert.deepEqual(more[0], ["setChain", [0, 1, 2]]);
    assert.equal(more[1][0], "setPattern");
    assert.equal(more[1][1].length, 16);
    await tab(page, "preset");
    await page.selectOption("#synth-select", "3");
    await page.waitForTimeout(50);
    assert.deepEqual(calls(await log(page)), [["loadSynthPreset", 3]]);
    assert.equal(await text(page, "#sp-name"), "Sub Pressure");
    await page.done();
  });

  test("interruttori: FX, forma d'onda, MIDI mode, PLAY", async () => {
    const page = await open({ plugin: true });
    await log(page);
    await page.click('.page.active [data-action="play"]');
    await page.click("#midi-switch");
    await tab(page, "fx");
    await page.click("#fxunit-delay .fxpower");
    await page.click("#fxunit-dist .fxpower");
    await tab(page, "settings");
    await page.click('[data-wave="square"]');
    assert.deepEqual((await log(page)).map(e => [e.id.slice(14), e.value]),
      [["play", true], ["midiMode", true], ["delayOn", true], ["distOn", false], ["waveform", true]]);
    assert.equal(await page.evaluate(() => window.__audioContexts), 0);
    await page.done();
  });

  test("PLAY a trasporto fermo: armato; in corsa: acceso", async () => {
    const page = await open({ plugin: true });
    const led = cls => page.locator(".led-run").evaluate((l, c) => l.classList.contains(c), cls);
    await host(page, () => { window.__host.setState({ hostTransport: true }); window.__host.setParam("play", true); });
    assert.equal(await text(page, "#run-state"), "ARMED");
    assert.deepEqual([await led("armed"), await led("on")], [true, false]);
    await page.screenshot({ path: path.join(SHOTS, "plugin-armed.png") });

    await host(page, () => window.__host.emit("playhead", { step: 6, playing: true, level: 0.8 }));
    assert.equal(await text(page, "#run-state"), "ACTIVE");
    assert.deepEqual([await led("armed"), await led("on")], [false, true]);
    assert.ok(await page.locator(".pad").nth(6).evaluate(p => p.classList.contains("cur")));
    for (let i = 0; i < 8; i++) await host(page, () => window.__host.emit("playhead", { step: 7, playing: true, level: 0.8 }));
    assert.equal(await count(page, ".scope-wrap.live"), 1);
    const vu = () => page.locator("#hy-needle").evaluate(n => +n.style.getPropertyValue("--psi"));
    assert.ok(await vu() > 0.6, `vu ${await vu()}`);
    await page.waitForTimeout(2500);
    assert.ok(await vu() < 0.5);
    await page.done();
  });

  test("con il tempo della DAW il BPM si legge e basta", async () => {
    const page = await open({ plugin: true });
    await host(page, () => window.__host.setState({ hostTempo: true, tempo: 133.4 }));
    await log(page);
    assert.equal(await text(page, ".bpm-num"), "133");
    const w = await page.locator("#bpm-wheel").boundingBox();
    await page.mouse.move(w.x + 10, w.y + 30);
    await page.mouse.down();
    await page.mouse.move(w.x + 10, w.y, { steps: 5 });
    await page.mouse.up();
    await tab(page, "settings");
    assert.equal(await page.getAttribute("#bpm-display", "contenteditable"), "false");
    assert.deepEqual(await log(page), []);
    await page.done();
  });

  for (const width of [870, 1160, 2320]) {
    test(`a ${width} px scala tutto e i bersagli restano giusti`, async () => {
      const page = await open({ plugin: true, width, height: Math.round(width * 700 / 1160) });
      const box = await page.locator("#app-scale").boundingBox();
      assert.ok(Math.abs(box.width - width) < 1, `largo ${box.width}`);
      assert.ok(box.y >= -0.5 && box.y + box.height <= width * 700 / 1160 + 0.5);
      await log(page);
      await dragKnob(page, "resonance", -20);
      assert.equal((await log(page))[0].id, "__juce__sliderresonance");
      await tab(page, "seq");
      await page.click("#clear-btn");
      await page.mouse.click(...await cell(page, 13, 7));
      const last = calls(await log(page)).at(-1);
      assert.deepEqual([last[0], last[1], last[2].note], ["setStep", 13, 48]);
      const sharp = await page.locator("#piano-roll-canvas").evaluate(c => c.width / c.getBoundingClientRect().width);
      assert.ok(Math.abs(sharp - 1) < 0.02, `canvas ${sharp}`);
      await page.screenshot({ path: path.join(SHOTS, `plugin-${width}.png`) });
      await page.done();
    });
  }
});

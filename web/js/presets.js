// Banchi e timbri di fabbrica. Solo dati e logica pura, niente DOM:
// lo legge la pagina e lo legge il generatore di Source/Presets.h.
(function (root) {
  "use strict";

  // cut è normalizzato su cutoffRange; gli altri campi sono in unità reali.
  const cutoffRange = { min: 120, max: 5000, skew: 0.4 };

  const factory = [
    { name: "Classic Acid",    tempo: 128, wave: "SAW", cut: "420Hz",  res: .74, env: .72, dec: .22, acc: .76, vol: .70, dis: .05, sub: .00, dlyT: .375, dlyF: .28, dlyM: .00, rvbS: .35, rvbM: .00 },
    { name: "Rollin Acid",     tempo: 134, wave: "SAW", cut: "340Hz",  res: .80, env: .78, dec: .14, acc: .82, vol: .59, dis: .30, sub: .12, dlyT: .250, dlyF: .36, dlyM: .06, rvbS: .36, rvbM: .02 },
    { name: "Munich Sequence", tempo: 124, wave: "SAW", cut: "1150Hz", res: .38, env: .26, dec: .17, acc: .58, vol: .77, dis: .02, sub: .55, dlyT: .300, dlyF: .26, dlyM: .18, rvbS: .55, rvbM: .14 },
    { name: "Night Drive",     tempo: 116, wave: "SAW", cut: "520Hz",  res: .52, env: .40, dec: .32, acc: .60, vol: .76, dis: .06, sub: .45, dlyT: .500, dlyF: .42, dlyM: .16, rvbS: .60, rvbM: .10 },
    { name: "Deep Squelch",    tempo: 126, wave: "SQR", cut: "240Hz",  res: .80, env: .74, dec: .30, acc: .68, vol: .66, dis: .12, sub: .70, dlyT: .250, dlyF: .44, dlyM: .12, rvbS: .52, rvbM: .08 },
    { name: "Phrygian Drive",  tempo: 140, wave: "SQR", cut: "380Hz",  res: .82, env: .80, dec: .16, acc: .86, vol: .38, dis: .34, sub: .26, dlyT: .214, dlyF: .38, dlyM: .05, rvbS: .40, rvbM: .03 },
  ];

  const synth = [
    { name: "Classic Acid 303", cut: .270544, res: .74, env: .72, dec: .22, acc: .76, vol: .70, dis: .05, wave: "SAW", sub: .00, dlyT: .375, dlyF: .28, dlyM: .00, rvbS: .35, rvbM: .00 },
    { name: "Wet Squelch",      cut: .151157, res: .88, env: .95, dec: .60, acc: .82, vol: .67, dis: .06, wave: "SAW", sub: .10, dlyT: .250, dlyF: .30, dlyM: .00, rvbS: .35, rvbM: .00 },
    { name: "Rubber Square",    cut: .274116, res: .62, env: .58, dec: .24, acc: .72, vol: .73, dis: .10, wave: "SQR", sub: .22, dlyT: .188, dlyF: .28, dlyM: .00, rvbS: .30, rvbM: .00 },
    { name: "Sub Pressure",     cut: .142118, res: .34, env: .38, dec: .42, acc: .58, vol: .72, dis: .12, wave: "SQR", sub: .78, dlyT: .375, dlyF: .24, dlyM: .00, rvbS: .30, rvbM: .00 },
    { name: "Hollow Resonance", cut: .356985, res: .97, env: .22, dec: .85, acc: .64, vol: .58, dis: .02, wave: "SAW", sub: .00, dlyT: .375, dlyF: .30, dlyM: .00, rvbS: .36, rvbM: .00 },
    { name: "Short Circuit",    cut: .425386, res: .42, env: .30, dec: .08, acc: .74, vol: .70, dis: .28, wave: "SAW", sub: .00, dlyT: .188, dlyF: .24, dlyM: .00, rvbS: .25, rvbM: .00 },
    { name: "Warehouse Bite",   cut: .303538, res: .70, env: .66, dec: .16, acc: .82, vol: .68, dis: .34, wave: "SAW", sub: .10, dlyT: .188, dlyF: .28, dlyM: .04, rvbS: .28, rvbM: .00 },
    { name: "Rubber Sub",       cut: .187526, res: .52, env: .48, dec: .30, acc: .66, vol: .71, dis: .16, wave: "SQR", sub: .62, dlyT: .250, dlyF: .28, dlyM: .00, rvbS: .30, rvbM: .00 },
    { name: "Dub Acid",         cut: .259379, res: .64, env: .56, dec: .28, acc: .68, vol: .68, dis: .08, wave: "SAW", sub: .18, dlyT: .375, dlyF: .46, dlyM: .22, rvbS: .55, rvbM: .06 },
    { name: "Needle Peak",      cut: .396486, res: .96, env: .86, dec: .09, acc: .74, vol: .56, dis: .03, wave: "SQR", sub: .00, dlyT: .188, dlyF: .24, dlyM: .00, rvbS: .25, rvbM: .00 },
    { name: "Midnight Roll",    cut: .220546, res: .68, env: .44, dec: .46, acc: .62, vol: .70, dis: .12, wave: "SQR", sub: .46, dlyT: .500, dlyF: .38, dlyM: .10, rvbS: .45, rvbM: .04 },
    { name: "Controlled Burn",  cut: .347268, res: .44, env: .68, dec: .24, acc: .72, vol: .42, dis: .62, wave: "SQR", sub: .08, dlyT: .250, dlyF: .25, dlyM: .00, rvbS: .28, rvbM: .00 },
    // Le voci dei sei banchi, accoppiate per nome.
    { name: "Classic Acid",     cut: .327703, res: .74, env: .72, dec: .22, acc: .76, vol: .70, dis: .05, wave: "SAW", sub: .00, dlyT: .375, dlyF: .28, dlyM: .00, rvbS: .35, rvbM: .00 },
    { name: "Rollin Acid",      cut: .289468, res: .80, env: .78, dec: .14, acc: .82, vol: .59, dis: .30, wave: "SAW", sub: .12, dlyT: .250, dlyF: .36, dlyM: .06, rvbS: .36, rvbM: .02 },
    { name: "Munich Sequence",  cut: .536744, res: .38, env: .26, dec: .17, acc: .58, vol: .77, dis: .02, wave: "SAW", sub: .55, dlyT: .300, dlyF: .26, dlyM: .18, rvbS: .55, rvbM: .14 },
    { name: "Night Drive",      cut: .367668, res: .52, env: .40, dec: .32, acc: .60, vol: .76, dis: .06, wave: "SAW", sub: .45, dlyT: .500, dlyF: .42, dlyM: .16, rvbS: .60, rvbM: .10 },
    { name: "Deep Squelch",     cut: .227146, res: .80, env: .74, dec: .30, acc: .68, vol: .66, dis: .12, wave: "SQR", sub: .70, dlyT: .250, dlyF: .44, dlyM: .12, rvbS: .52, rvbM: .08 },
    { name: "Phrygian Drive",   cut: .309472, res: .82, env: .80, dec: .16, acc: .86, vol: .38, dis: .34, wave: "SQR", sub: .26, dlyT: .214, dlyF: .38, dlyM: .05, rvbS: .40, rvbM: .03 },
  ];

  // Linea base di ogni banco: [nota, gate, accent, slide, ottava], root C3 = 48.
  const BASES = [
    // Classic Acid — gradi 0 3 7 10
    [[48,1,1,0,0],[51,1,0,0,0],[48,1,0,1,0],[51,1,0,0,0],[55,1,1,0,0],[48,0,0,0,0],[58,1,0,0,0],[48,0,0,0,0],[48,1,1,0,0],[58,1,0,0,0],[55,1,0,1,0],[51,1,0,0,0],[48,0,0,0,0],[48,0,0,0,0],[58,1,0,0,0],[51,1,0,0,0]],
    // Rollin Acid — gradi 0 1 3 7 10
    [[48,1,1,0,0],[51,1,0,0,0],[49,1,0,1,0],[51,1,0,0,0],[55,1,1,0,0],[51,1,0,1,0],[48,0,0,0,0],[58,1,0,1,0],[48,1,1,0,0],[51,1,0,0,0],[58,1,0,1,0],[48,0,0,0,0],[49,1,0,0,0],[51,1,0,0,0],[48,0,0,0,0],[51,1,1,0,0]],
    // Munich Sequence — gradi 0 3 7
    [[48,1,1,0,0],[51,1,0,0,0],[55,1,0,0,0],[51,1,0,0,1],[55,1,0,0,0],[51,1,0,0,0],[48,1,0,0,0],[51,1,0,0,0],[48,1,1,0,0],[51,1,0,0,0],[55,1,0,0,0],[51,1,0,0,1],[55,1,0,0,1],[51,1,0,0,1],[55,1,0,0,0],[51,1,0,0,0]],
    // Night Drive — gradi 0 3 5 10
    [[48,1,1,0,0],[48,0,0,0,0],[48,0,0,0,0],[51,1,0,1,0],[53,1,0,0,0],[48,0,0,0,0],[58,1,0,1,0],[48,0,0,0,0],[51,1,1,0,0],[48,0,0,0,0],[58,1,0,0,0],[48,0,0,0,0],[53,1,0,1,0],[48,0,0,0,0],[51,1,0,0,0],[48,0,0,0,0]],
    // Deep Squelch — gradi 0 3 8 10
    [[48,1,1,0,0],[48,0,0,0,0],[51,1,0,1,0],[56,1,0,1,0],[58,1,0,0,0],[48,0,0,0,0],[56,1,0,1,0],[48,0,0,0,0],[51,1,1,0,0],[48,0,0,0,0],[58,1,0,1,0],[56,1,0,0,0],[48,0,0,0,0],[51,1,0,1,0],[48,1,0,0,0],[48,0,0,0,0]],
    // Phrygian Drive — gradi 0 1 3 6 10
    [[48,1,1,0,0],[49,1,0,0,0],[51,1,1,0,0],[54,1,0,0,0],[51,1,0,0,0],[49,1,0,0,0],[48,0,0,0,0],[54,1,0,1,0],[48,1,1,0,0],[51,1,0,0,0],[54,1,1,0,0],[58,1,0,0,0],[51,1,0,0,0],[48,0,0,0,0],[51,1,0,0,0],[48,0,0,0,0]],
  ];

  const toStep = ([note, gate, accent, slide, octave]) =>
    ({ note, gate: !!gate, accent: !!accent, slide: !!slide, octave });

  // I nove tasti sono un arco di energia sulla stessa frase:
  // 1 tema, 2-3 riduzioni, 4-6 microvariazioni, 7-9 build.
  function makeVariation(base, variation) {
    const played = base.filter(s => s.gate).map(s => ({ note: s.note, octave: s.octave }));
    const motif = played.length ? played : [{ note: 48, octave: 0 }];

    const result = base.map((src, pos) => {
      const out = { ...src };
      const quarter = pos % 4 === 0;
      const offbeat = pos % 2 === 1;

      // Le pause si riempiono col motivo del banco, così resta il suo colore.
      if (!out.gate) {
        const m = motif[pos % motif.length];
        out.gate = true; out.note = m.note; out.octave = m.octave;
      }

      switch (variation) {
        case 1:                                   // pedale di tonica sui controtempi
          if (offbeat) { out.note = 48; out.octave = 0; }
          out.accent = quarter;
          out.slide = false;
          break;
        case 2:                                   // accenti sugli ottavi in levare
          out.accent = pos % 4 === 2;
          out.slide = false;
          break;
        case 3:                                   // accenti sull'ultimo sedicesimo
          out.accent = pos % 4 === 3;
          break;
        case 4:                                   // legato, i quarti tengono il polso
          out.slide = !quarter;
          break;
        case 5:                                   // due risposte all'ottava
          if (pos === 6 || pos === 14) { out.octave += 1; out.accent = pos === 14; }
          break;
        case 6:                                   // build: ottava nella seconda metà
          if (pos >= 8 && offbeat) out.octave += 1;
          out.accent = out.accent || pos === 6 || pos === 14;
          break;
        case 7:                                   // build: ottava su tutti i controtempi
          if (offbeat) out.octave += 1;
          out.accent = out.accent || pos === 6 || pos === 14;
          break;
        case 8:                                   // picco
          if (offbeat || pos === 12) out.octave += 1;
          out.accent = quarter || pos === 7;
          out.slide = pos % 4 === 2;
          break;
      }

      if (pos === 0) {
        // L'attacco è sempre la tonica accentata: tiene consonante il cambio banco.
        Object.assign(out, { note: 48, octave: 0, gate: true, accent: true, slide: false });
      } else if (pos === 15) {
        out.slide = false;
        if (variation <= 2) { out.note = 48; out.octave = 0; }
      }
      return out;
    });

    // Uno slide ha senso solo se lo step dopo suona.
    result.forEach((s, i) => { if (s.slide && !result[(i + 1) % result.length].gate) s.slide = false; });
    return result;
  }

  const banks = BASES.map(rows => {
    const base = rows.map(toStep);
    return Array.from({ length: 9 }, (_, v) => makeVariation(base, v));
  });

  root.ACID_PRESETS = { factory, synth, banks, cutoffRange, initialBank: 3 };
})(globalThis);

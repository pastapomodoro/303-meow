// Piano roll: le righe sono i gradi della scala scelta, più l'ottava.
// Mostra gli step che riceve e segnala ogni modifica con onStep(i, { ... }).
(function (Acid) {
  "use strict";

  const { $, clamp, scaleOf } = Acid;
  const STEPS = 16;
  const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const SCALES = {
    minor:      [0, 2, 3, 5, 7, 8, 10],
    phrygian:   [0, 1, 3, 5, 7, 8, 10],
    harmonic:   [0, 2, 3, 5, 7, 8, 11],
    pentatonic: [0, 3, 5, 7, 10],
    major:      [0, 2, 4, 5, 7, 9, 11],
    chromatic:  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  };
  const FONT = "monospace";
  const mod12 = n => ((n % 12) + 12) % 12;
  const noteName = n => NAMES[mod12(n)] + (Math.floor(n / 12) - 1);
  const pitch = s => s.note + s.octave * 12;

  class PianoRoll {
    constructor({ onStep }) {
      this.onStep = onStep;
      this.steps = Acid.cloneSteps();
      this.root = 0; this.scale = "minor"; this.scaleOn = true;
      this.base = 48;              // ottava più bassa a schermo
      this.head = -1;
      this.keysFor = "";

      this.canvas = $("piano-roll-canvas");
      this.keys = $("piano-keys");
      this.rows = { slide: $("slide-row"), accent: $("accent-row") };

      this.buildModRows();
      this.wireScale();
      this.wireKeys();
      this.wireGrid();
      this.resizer = new ResizeObserver(() => this.draw());
      this.resizer.observe(this.canvas.parentElement);
    }

    // ── Geometria ────────────────────────────────────────────────────────
    get chromatic() { return !this.scaleOn || this.scale === "chromatic"; }
    get degrees() { return this.chromatic ? SCALES.chromatic : [...SCALES[this.scale], 12]; }
    get tonic() { return this.base - mod12(this.base - this.root); }
    get rowHeight() { return (this.canvas.parentElement.clientHeight || 432) / this.degrees.length; }

    noteAt(row) { const d = this.degrees; return this.tonic + d[d.length - 1 - row]; }

    // Riga di una nota; fuori finestra o fuori scala va sulla più vicina.
    place(note) {
      const d = this.degrees, last = d.length - 1, offset = note - this.tonic;
      if (offset > d[last]) return { row: 0, where: "above" };
      if (offset < 0) return { row: last, where: "below" };
      let best = 0;
      d.forEach((g, i) => { if (Math.abs(g - offset) < Math.abs(d[best] - offset)) best = i; });
      return { row: last - best, where: d[best] === offset ? "exact" : "offscale" };
    }

    // ── Dati ─────────────────────────────────────────────────────────────
    setSteps(steps, recenter) {
      this.steps = steps;
      if (recenter) {
        const notes = steps.filter(s => s.gate).map(pitch);
        if (notes.length) this.base = clamp(Math.floor(Math.min(...notes) / 12) * 12, 24, 84);
      }
      for (const kind in this.rows) {
        [...this.rows[kind].children].forEach((c, i) => c.classList.toggle("on", steps[i][kind]));
      }
      this.draw();
    }

    setPlayhead(step) {
      if (step === this.head) return;
      this.head = step;
      this.draw();
    }

    randomSteps() {
      const rows = this.degrees.length;
      return Array.from({ length: STEPS }, () => {
        const gate = Math.random() < 0.7;
        return {
          note: gate ? this.noteAt((Math.random() * rows) | 0) : 48, octave: 0, gate,
          slide: gate && Math.random() < 0.18, accent: gate && Math.random() < 0.28,
        };
      });
    }

    // ── Controlli ────────────────────────────────────────────────────────
    buildModRows() {
      for (const kind in this.rows) {
        for (let i = 0; i < STEPS; i++) {
          const c = document.createElement("div");
          c.className = "pr-mod";
          c.onclick = () => this.onStep(i, { [kind]: !this.steps[i][kind] });
          this.rows[kind].appendChild(c);
        }
      }
    }

    wireScale() {
      const root = $("scale-root"), type = $("scale-type"), sw = $("scale-sw");
      NAMES.forEach((n, i) => root.add(new Option(n, i)));
      const apply = () => { this.root = +root.value; this.scale = type.value; this.draw(); };
      root.onchange = type.onchange = apply;
      sw.onclick = () => {
        this.scaleOn = !this.scaleOn;
        sw.classList.toggle("on", this.scaleOn);
        sw.setAttribute("aria-pressed", String(this.scaleOn));
        sw.closest(".scale-sel").classList.toggle("off", !this.scaleOn);
        this.draw();
      };
    }

    shiftOctave(d) {
      this.base = clamp(this.base + d * 12, 24, 84);
      this.draw();
    }

    // Trascinare la tastiera in verticale cambia ottava.
    wireKeys() {
      let y0 = 0, moved = 0;
      Acid.drag(this.keys, {
        start: e => { y0 = e.clientY; moved = 0; },
        move: e => {
          const unit = Math.max(28, this.rowHeight * 0.8) * scaleOf(this.keys);
          const n = Math.round((e.clientY - y0) / unit);
          if (n !== moved) { this.shiftOctave(moved - n); moved = n; }
        },
      });
    }

    wireGrid() {
      const { canvas } = this;
      const cellAt = e => {
        const r = canvas.getBoundingClientRect();
        if (!r.width || !r.height) return null;     // pagina nascosta a dito ancora giù
        const step = Math.floor((e.clientX - r.left) / (r.width / STEPS));
        const row = Math.floor((e.clientY - r.top) / (r.height / this.degrees.length));
        return step >= 0 && step < STEPS && row >= 0 && row < this.degrees.length ? { step, row } : null;
      };

      // Il primo tocco decide se il gesto scrive o cancella.
      let erase = false, last = "";
      const paint = cell => {
        const key = cell.step + ":" + cell.row;
        if (key === last) return;
        last = key;
        this.onStep(cell.step, erase ? { gate: false } : { gate: true, note: this.noteAt(cell.row), octave: 0 });
      };
      Acid.drag(canvas, {
        start: e => {
          last = "";
          const cell = cellAt(e);
          if (!cell) return;
          const s = this.steps[cell.step];
          erase = s.gate && pitch(s) === this.noteAt(cell.row);
          paint(cell);
        },
        move: e => { const cell = cellAt(e); if (cell && last) paint(cell); },
      });

      canvas.addEventListener("wheel", e => {
        if (Math.abs(e.deltaY) < 4) return;
        e.preventDefault();
        this.shiftOctave(e.deltaY > 0 ? -1 : 1);
      }, { passive: false });
    }

    // ── Disegno ──────────────────────────────────────────────────────────
    drawKeys() {
      const h = this.rowHeight, rows = this.degrees.length;
      const key = [h, rows, this.tonic, this.chromatic].join();
      if (key === this.keysFor) return;
      this.keysFor = key;
      this.keys.replaceChildren(...this.degrees.map((_, r) => {
        const note = this.noteAt(r), k = document.createElement("div");
        k.className = "pr-key"
          + (this.chromatic && noteName(note).includes("#") ? " black" : "")
          + (mod12(note - this.root) === 0 ? " tonic" : "");
        k.style.height = h + "px";
        k.textContent = noteName(note);
        return k;
      }));
    }

    draw() {
      const { canvas } = this;
      const W = canvas.parentElement.offsetWidth;
      if (!W) return;                               // pagina nascosta
      this.drawKeys();

      const rows = this.degrees.length, cH = this.rowHeight, cW = W / STEPS, H = rows * cH;
      const ratio = (window.devicePixelRatio || 1) * scaleOf(canvas.parentElement);
      const pw = Math.round(W * ratio), ph = Math.round(H * ratio);
      if (canvas.width !== pw) canvas.width = pw;
      if (canvas.height !== ph) canvas.height = ph;
      canvas.style.width = W + "px";
      canvas.style.height = H + "px";

      const ctx = canvas.getContext("2d");
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, W, H);

      for (let r = 0; r < rows; r++) {
        const note = this.noteAt(r);
        ctx.fillStyle = this.chromatic && noteName(note).includes("#") ? "#1c1c1c" : "#2c2c2c";
        ctx.fillRect(0, r * cH, W, cH);
        ctx.fillStyle = mod12(note - this.root) === 0 ? "rgba(136,255,0,.16)" : "rgba(136,255,0,.07)";
        ctx.fillRect(0, r * cH, W, cH);
      }

      const line = (x1, y1, x2, y2, style, width) => {
        ctx.strokeStyle = style; ctx.lineWidth = width;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      };
      for (let r = 0; r <= rows; r++) {
        const edge = r === 0 || r === rows;
        line(0, r * cH, W, r * cH, edge ? "rgba(255,255,255,.18)" : "rgba(255,255,255,.05)", edge ? 1 : .4);
      }
      for (let s = 0; s <= STEPS; s++) {
        const beat = s % 4 === 0;
        line(s * cW, 0, s * cW, H, beat ? "rgba(255,255,255,.22)" : "rgba(255,255,255,.06)", beat ? 1.2 : .4);
      }

      ctx.textAlign = "center";
      for (let s = 0; s < STEPS; s++) {
        const beat = s % 4 === 0;
        ctx.fillStyle = beat ? "rgba(255,255,255,.6)" : "rgba(255,255,255,.22)";
        ctx.font = `${beat ? 700 : 400} 9px ${FONT}`;
        ctx.fillText(s + 1, s * cW + cW / 2, 12);
      }

      this.steps.forEach((s, i) => { if (s.gate) this.drawNote(ctx, i, pitch(s), cW, cH); });

      if (this.head >= 0) {
        ctx.fillStyle = "rgba(255,255,255,.07)";
        ctx.fillRect(this.head * cW, 0, cW, H);
        line(this.head * cW, 0, this.head * cW, H, "rgba(255,255,255,.85)", 1.5);
      }
    }

    drawNote(ctx, step, note, cW, cH) {
      const { row, where } = this.place(note);
      const x = step * cW + 1.5, y = row * cH + 1.5, w = cW - 3, h = cH - 3, mid = x + w / 2;

      // Fuori finestra: una freccia al bordo.
      if (where === "above" || where === "below") {
        const up = where === "above", cy = up ? y + 5 : y + h - 5, d = up ? 1 : -1;
        ctx.fillStyle = "rgba(136,255,0,.85)";
        ctx.beginPath();
        ctx.moveTo(mid, cy - 5 * d); ctx.lineTo(mid - 5, cy + 3 * d); ctx.lineTo(mid + 5, cy + 3 * d);
        ctx.closePath(); ctx.fill();
        ctx.font = `700 8px ${FONT}`;
        ctx.fillStyle = "rgba(136,255,0,.7)";
        ctx.fillText(noteName(note), mid, up ? cy + 13 : cy - 9);
        return;
      }

      const off = where === "offscale";             // ambra: non ha una riga sua
      const g = ctx.createLinearGradient(x, y, x, y + h);
      (off ? ["#ffd98a", "#ffab1f", "#b06f00"] : ["#ccff55", "#88ff00", "#55aa00"])
        .forEach((c, i) => g.addColorStop(i / 2, c));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.roundRect(x, y, w, h, 3); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.3)";
      ctx.beginPath(); ctx.roundRect(x + 1, y + 1, w - 2, Math.min(h * .4, 5), 1); ctx.fill();
      if (cH >= 26) {
        ctx.font = `700 9px ${FONT}`;
        ctx.fillStyle = off ? "rgba(60,30,0,.75)" : "rgba(20,45,0,.65)";
        ctx.fillText(noteName(note), mid, y + h / 2 + 3.5);
      }
    }
  }

  Acid.PianoRoll = PianoRoll;
})(window.Acid);

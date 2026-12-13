// Strumenti animati della pagina SYNTH: oscilloscopio, VU e bargraph.
(function (Acid) {
  "use strict";

  const { $, clamp, scaleOf } = Acid;
  const SCOPE_MS = 45, METER_MS = 80;

  // Media dei campioni fra a e b: filtra prima di sottocampionare.
  function mean(buf, a, b) {
    let sum = 0;
    for (let i = a; i < b; i++) sum += buf[i];
    return sum / (b - a);
  }

  class Displays {
    constructor(read) {
      this.read = read;                       // () → { wave, level } | null
      this.scope = $("scope");
      this.needle = $("hy-needle");
      this.meter = $("led-meter");
      this.level = 0; this.shown = -1; this.clipUntil = 0;
      this.lastScope = 0; this.lastMeter = 0;
      const loop = t => { requestAnimationFrame(loop); this.tick(t); };
      requestAnimationFrame(loop);
    }

    tick(t) {
      if (!this.scope.offsetParent || t - this.lastScope < SCOPE_MS) return;   // pagina non visibile
      this.lastScope = t;
      const audio = this.read();
      this.drawScope(audio && audio.wave, audio ? audio.level : 0);
      if (t - this.lastMeter >= METER_MS) {
        this.lastMeter = t;
        this.drawMeter(audio ? clamp(audio.level, 0, 1) : 0);
      }
    }

    drawMeter(target) {
      // Attacco rapido, rilascio lento
      this.level = target > this.level ? this.level * .30 + target * .70 : this.level * .82 + target * .18;
      if (this.level < 0.001) this.level = 0;

      const now = performance.now();
      if (this.level >= 0.94) this.clipUntil = now + 2000;
      this.meter.classList.toggle("clip", now < this.clipUntil);

      const db = 20 * Math.log10(Math.max(this.level, 0.0001));
      const vu = +clamp((db + 36) / 39, 0, 1).toFixed(3);      // scala -36…+3 dB
      if (vu === this.shown) return;
      this.shown = vu;
      this.needle.style.setProperty("--psi", vu);
      this.meter.style.setProperty("--vu-cut", (100 - vu * 100).toFixed(1) + "%");
    }

    drawScope(wave, level) {
      const cv = this.scope, ctx = cv.getContext("2d");
      const dpr = Math.min((window.devicePixelRatio || 1) * scaleOf(cv), 2);
      const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
      if (W < 2 || H < 2) return;
      if (cv.width !== W) cv.width = W;
      if (cv.height !== H) cv.height = H;

      let peak = 0;
      if (wave) for (const v of wave) peak = Math.max(peak, Math.abs(v));
      const drawable = peak > 2 / 128;
      cv.parentElement.classList.toggle("live", drawable || level > 2 / 128);   // il plugin può mandare il solo livello
      ctx.clearRect(0, 0, W, H);
      if (!drawable) return;

      // Aggancio sul fronte di salita: tre cicli fermi sullo schermo.
      const N = wave.length;
      const rising = (from, to) => {
        for (let i = from; i < to; i++) if (wave[i - 1] < 0 && wave[i] >= 0) return i;
        return -1;
      };
      const start = Math.max(0, rising(1, N >> 1));
      const next = rising(start + 12, N - 1);
      const period = next > start ? next - start : 0;
      const span = Math.min(N - start, period > 8 ? period * 3 : N >> 1);

      const points = Math.max(2, Math.min(span, W >> 1)), step = span / points;
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.beginPath();
      for (let i = 0; i < points; i++) {
        const a = start + Math.floor(i * step);
        const b = Math.min(N, Math.max(a + 1, start + Math.floor((i + 1) * step)));
        const y = clamp(H / 2 - mean(wave, a, b) * (H / 2) * 1.075, 2, H - 2);
        ctx.lineTo(i / (points - 1) * W, y);
      }
      ctx.strokeStyle = "rgba(136,255,0,.30)"; ctx.lineWidth = 5 * dpr; ctx.stroke();
      ctx.strokeStyle = "#b6ff5a"; ctx.lineWidth = 1.5 * dpr; ctx.stroke();
    }
  }

  Acid.Displays = Displays;
})(window.Acid);

// Guscio: scala il pannello a misura di schermo e toglie i gesti del browser.
(function (Acid) {
  "use strict";

  const DESIGN_W = 1160;
  const { backend } = Acid.app;
  const MAX_SCALE = backend.isPlugin ? Infinity : 1.5;   // oltre, le texture si ammorbidiscono
  const scaler = Acid.$("app-scale");
  const viewport = window.visualViewport;

  const snap = v => Math.round(v) - v;

  function fit() {
    const vw = viewport ? viewport.width : innerWidth, vh = viewport ? viewport.height : innerHeight;
    const s = Math.min(vw / DESIGN_W, vh / (scaler.offsetHeight || 700), MAX_SCALE);
    document.documentElement.style.setProperty("--vvh", vh + "px");
    const scale = `scale(${s.toFixed(4)})`;
    scaler.style.transform = scale;
    // Centrato a mezzo pixel il pannello esce sfocato: si arrotonda la posizione.
    const { left, top } = scaler.getBoundingClientRect();
    scaler.style.transform = `translate(${snap(left)}px, ${snap(top)}px) ${scale}`;
    // Sotto questa scala le scritte non si leggono: meglio chiedere di girare il tablet.
    document.body.classList.toggle("is-portrait", !backend.isPlugin && vh > vw && s < 0.78);
    document.dispatchEvent(new Event("acid:scale"));
  }

  fit();
  addEventListener("resize", fit);
  if (viewport) viewport.addEventListener("resize", fit);
  addEventListener("load", fit);
  document.fonts.ready.then(fit);
  new ResizeObserver(fit).observe(scaler);

  const block = e => e.preventDefault();
  ["gesturestart", "gesturechange", "gestureend", "contextmenu", "dragstart"]
    .forEach(type => document.addEventListener(type, block, { passive: false }));
  document.addEventListener("touchmove", e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

  if (!backend.isPlugin) {
    // 'playback' fa suonare iPhone e iPad anche con la levetta silenziosa.
    if (navigator.audioSession) navigator.audioSession.type = "playback";
    addEventListener("pointerdown", () => backend.unlock(), { capture: true, once: true });
  }
})(window.Acid);

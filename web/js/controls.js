// Pezzi di interfaccia riusabili: trascinamento, manopole, scritte.
(function (Acid) {
  "use strict";

  const $ = id => document.getElementById(id);
  const $$ = sel => [...document.querySelectorAll(sel)];
  const setText = (id, t) => { const e = $(id); if (e) e.textContent = t; };

  // Trascinamento unico per mouse, penna e dito, agganciato al controllo
  // anche quando il puntatore ne esce.
  function drag(el, { start, move, end }) {
    let id = null;
    el.style.touchAction = "none";
    el.addEventListener("pointerdown", e => {
      if (id !== null || (e.pointerType === "mouse" && e.button !== 0)) return;
      id = e.pointerId;
      try { el.setPointerCapture(id); } catch (_) { /* puntatore già rilasciato */ }
      if (start) start(e);
      e.preventDefault();
    });
    el.addEventListener("pointermove", e => {
      if (e.pointerId !== id) return;
      if (move) move(e);
      e.preventDefault();
    });
    const release = e => {
      if (e.pointerId !== id) return;
      id = null;
      if (end) end(e);
    };
    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
  }

  // Rapporto fra pixel a schermo e pixel di layout: il pannello è scalato.
  const scaleOf = el => (el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1) || 1;

  // Tre finiture: alluminio (k-d) per la manopola dominante di ogni effetto,
  // liscia (k-c) per le altre degli effetti, zigrinata (k-e) per la voce.
  function mountKnob(el) {
    const fx = el.closest(".fxk");
    const skin = el.classList.contains("fx-master") ? "k-d" : fx ? "k-c" : "k-e";
    const parts = ["k-trk", "k-arc", "k-body", ...(skin === "k-c" ? [] : ["k-cap"]), "knob-ind"];
    el.classList.add(skin);
    el.replaceChildren(...parts.map(c => {
      const d = document.createElement("div"); d.className = c; return d;
    }));
  }

  function setKnob(el, norm) {
    el.style.setProperty("--v", norm.toFixed(4));
    el.lastElementChild.style.transform = `rotate(${(-135 + norm * 270).toFixed(2)}deg)`;
  }

  Object.assign(Acid, { $, $$, setText, drag, scaleOf, mountKnob, setKnob });
})(window.Acid);

// Libreria utente: pattern e timbri salvati in localStorage.
(function (Acid) {
  "use strict";

  const { $, setText, app } = Acid;
  const KEY = "acidlab-user-lib";

  function read() {
    try { const list = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(list) ? list : []; }
    catch (_) { return []; }
  }

  function write(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); }
    catch (e) { console.warn("Libreria non salvata", e); }
    render();
  }

  function save() {
    const input = $("ul-name");
    const name = input.value.trim() || "Pattern " + new Date().toLocaleTimeString();
    write([...read(), { name, pattern: app.steps(), stato: app.snapshot(), date: new Date().toISOString() }]);
    input.value = "";
  }

  function button(text, title, onclick) {
    const b = document.createElement("button");
    b.className = "ul-btn"; b.textContent = text; b.title = title; b.onclick = onclick;
    return b;
  }

  function render() {
    const list = read();
    setText("ul-count", list.length + (list.length === 1 ? " PATTERN" : " PATTERNS"));
    if (!list.length) {
      $("ul-list").innerHTML = '<div class="ul-empty"><i class="ul-empty-icon"></i><strong>EMPTY MEMORY</strong>'
        + "<span>Name the current pattern and press SAVE to store it locally.</span></div>";
      return;
    }
    $("ul-list").replaceChildren(...list.map((item, i) => {
      const row = document.createElement("div"), name = document.createElement("span");
      row.className = "preset-item";
      name.className = "ul-name";
      name.textContent = name.title = item.name;
      row.append(name,
        button("▶", "Carica", () => app.loadSnapshot(item.name, item.stato, item.pattern)),
        button("✕", "Elimina", () => write(read().filter((_, j) => j !== i))));
      return row;
    }));
  }

  $("ul-save").onclick = save;
  $("ul-name").onkeydown = e => { if (e.key === "Enter") save(); };
  render();
})(window.Acid);

/*!
 * Bin
 * © 2026 MALIMABI. Все права защищены. Проприетарное ПО.
 */
// Выбор направлений
const bridgeSetup = window.binClean;
const ICONS = {
  video: '<rect x="2" y="5" width="11" height="10" rx="2"/><path d="M13 9l5-3v8l-5-3"/>',
  photo: '<path d="M3 7h3l1.5-2h5L14 7h3v9H3z"/><circle cx="10" cy="11.5" r="3"/>',
  design: '<path d="M4 16l2-6 7-7 3 3-7 7z"/><path d="M11 5l3 3"/>',
  motion: '<path d="M10 2l7 4v8l-7 4-7-4V6z"/><path d="M3 6l7 4 7-4M10 10v8"/>',
  audio: '<path d="M8 15V4l9-2v11"/><circle cx="6" cy="15" r="2"/><circle cx="15" cy="13" r="2"/>',
  print3d: '<path d="M4 3h12v5H4zM6 8v4h8V8M5 17h10M8 12l-1 5M12 12l1 5"/>',
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let chosen = new Set();

function render(all) {
  document.getElementById("grid").innerHTML = all.map((p) => `
    <button class="card" data-id="${p.id}" style="--c:var(--${p.id})" aria-pressed="${chosen.has(p.id)}">
      <div class="ic"><svg viewBox="0 0 20 20">${ICONS[p.id] || ""}</svg></div>
      <b>${esc(p.name)}</b><span>${esc(p.desc)}</span>
      <div class="ex">${esc(p.example)}</div>
      <div class="tick"><svg viewBox="0 0 12 12"><path d="M2.5 6.2l2.3 2.3L9.5 3.5"/></svg></div>
    </button>`).join("");
  document.getElementById("done").disabled = !chosen.size;
}

(async () => {
  const info = await bridgeSetup.professions();
  if (info.vibrancy) document.body.classList.add("vib");
  chosen = new Set(info.chosen || ["video"]);
  render(info.all);
  document.getElementById("grid").addEventListener("click", (e) => {
    const b = e.target.closest(".card");
    if (!b) return;
    chosen.has(b.dataset.id) ? chosen.delete(b.dataset.id) : chosen.add(b.dataset.id);
    render(info.all);
    document.querySelector(`.card[data-id="${b.dataset.id}"]`).focus();
  });
  document.getElementById("done").addEventListener("click", () => bridgeSetup.setProfessions([...chosen]));
})();

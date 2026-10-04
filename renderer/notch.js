/*!
 * Bin
 * © 2026 MILAMABI. Все права защищены. Проприетарное ПО.
 */
// Чёлка: свёрнута в невидимую полоску; раскрывается, когда к ней тащат файл,
// наводят мышь или когда есть что сказать (разложил, вопрос, ошибка).
const bridge = window.api;   // не «api»: это имя уже занято мостиком из preload
const island = document.getElementById("island");

const ICONS = {
  FOOTAGE: "M2 4h9a1 1 0 0 1 1 1v1.5l3-2v7l-3-2V11a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z",
  MUSIC: "M6 2.5 14 1v9.2A2.3 2.3 0 1 1 12.5 8V4.2L7.5 5v7.2A2.3 2.3 0 1 1 6 10z",
  SOUND: "M1 7h2v2H1zm3-3h2v8H4zm3-3h2v14H7zm3 4h2v6h-2zm3 1h2v4h-2z",
  LUTS: "M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm0 2v10A5 5 0 0 1 8 3z",
  PRESETS: "M3 2h2v4.2a2 2 0 0 1 0 3.6V14H3V9.8a2 2 0 0 1 0-3.6zm4 0h2v8.2a2 2 0 0 1 0 3.6V14H7v-.2a2 2 0 0 1 0-3.6zm4 0h2v2.2a2 2 0 0 1 0 3.6V14h-2V7.8a2 2 0 0 1 0-3.6z",
  IMAGES: "M2 3h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm1 8h10l-3.2-4-2.4 3-1.6-2zM11 5.2a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z",
  GRAPHICS: "M11.5 1.5 14.5 4.5 6 13H3v-3zM2 14h12v1H2z",
  FONTS: "M6.6 2h2.8L14 14h-2.4l-1.1-3H5.5l-1.1 3H2zm-.4 7h3.6L8 4.2z",
  DOCS: "M3 1h6l4 4v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1zm5 1v4h4z",
  OTHER: "M8 1 14.5 4.5v7L8 15l-6.5-3.5v-7zm0 2.2L4 5.4 8 7.6l4-2.2z",
  PLUGINS: "M6 1h4v3h2a1 1 0 0 1 1 1v2h-1.5a1.5 1.5 0 0 0 0 3H13v2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-2h1.5a1.5 1.5 0 0 0 0-3H3V5a1 1 0 0 1 1-1h2z",
  APPS: "M2 2h5v5H2zm7 0h5v5H9zM2 9h5v5H2zm7 0h5v5H9z",
  RAW: "M2 5h3l1.2-2h3.6L11 5h3v8H2zm6 2a2.3 2.3 0 1 0 0 4.6A2.3 2.3 0 0 0 8 7z",
  MIDI: "M2 3h12v10H2zm2 0v6h1.5V3zm3.2 0v6h1.6V3zm3.3 0v6H12V3z",
  MODELS: "M8 1 14.5 4.5v7L8 15l-6.5-3.5v-7zM3 5.3v5.4L7.3 13V7.6zm10 0L8.7 7.6V13L13 10.7z",
  TEXTURES: "M2 2h5v5H2zm7 0h5v5H9zM2 9h5v5H2zm7 0h5v5H9z",
  HDRI: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zm0 2a4 4 0 0 1 0 8z",
  GCODE: "M4 2h8v4H4zm-1 5h10l-1 3H4zm2 4h6v3H5z",
  PROJECT: "M2 6h12v7a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1zm.2-1.5L13 2l.6 2.4L2.8 7z",
  TEMP: "M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm0 2a5 5 0 1 1 0 10A5 5 0 0 1 8 3zm-.8 1.5v4.2l3.3 2 .8-1.2-2.6-1.6V4.5z",
  SHELF: "M2 9h12v5H2zm1 1.5v2h10v-2zM4 2h3v6H4zm4 1h3v5H8zm4-1h1.5v6H12z",
  DROP: "M7 1h2v8.2l2.6-2.6 1.4 1.4L8 13 3 8l1.4-1.4L7 9.2zM2 14h12v1.5H2z",
  WARN: "M8 1 15 14H1zm-1 5v4h2V6zm0 5v2h2v-2z",
  UNDO: "M5.5 3 1.5 7l4 4V8.2c3.5 0 6 .9 7.5 3.8-.6-4-3-6.6-7.5-7V3z",
};
const LABEL = { DOCS: "DOCS", PROJECT: "PROJECTS" };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const TINT = { SHELF: "#bf5af2", DROP: "var(--ok)", WARN: "var(--err)", UNDO: "var(--SOUND)", PROJECT: "var(--PRESETS)" };
const ico = (kind) => `<span class="ico" style="--c:${TINT[kind] || `var(--${kind},var(--OTHER))`}"><svg viewBox="0 0 16 16"><path d="${ICONS[kind] || ICONS.OTHER}"/></svg></span>`;
const pill = (kind, extra = "") => `<button class="pill ${extra}" data-kind="${kind}" style="--c:var(--${kind})"><i></i>${LABEL[kind] || kind}</button>`;

let st = null;                 // состояние из главного процесса
let mode = "idle";             // idle | hover | drag | card
let hideTimer = null, hoverTimer = null, leaveTimer = null, askTimer = null;
let inside = false;
const asks = [];               // очередь вопросов
let batch = { list: [], at: 0 };

/* ---------- показать / спрятать ---------- */

const PAD = 22;                // поля под тень — как margin у .island
function fit() {
  const w = parseInt(island.style.width, 10);
  bridge.resize(w + PAD * 2, island.offsetHeight + PAD);
}

function show(next, html, width) {
  clearTimeout(hideTimer);
  mode = next;
  const wasHidden = island.hidden;
  island.innerHTML = html;
  island.hidden = false;
  island.classList.remove("out");
  if (!wasHidden) island.style.animation = "none";     // уже открыт — без повторной анимации
  else island.style.animation = "";
  island.style.width = width + "px";
  document.body.classList.add("open");
  fit();
}

function hide() {
  clearTimeout(hideTimer);
  if (asks.length) return showAsk();                    // сначала ответь на вопросы
  if (island.hidden) { mode = "idle"; return; }
  island.classList.add("out");
  mode = "idle";
  setTimeout(() => {
    if (mode !== "idle") return;
    island.hidden = true;
    document.body.classList.remove("open");
    bridge.resize(0, 0);
  }, 180);
}

function hideLater(ms) {
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => { if (!inside) hide(); }, ms);
}

/* ---------- наведение: последние действия ---------- */

let shelf = [];
async function showHover() {
  st = await bridge.getState();
  shelf = await bridge.shelf().catch(() => []);
  if (mode !== "idle" && mode !== "hover") return;       // пока ждали — начали тащить файл или пришла карточка
  const modes = [["ask", "Спрашивать"], ["auto", "Сам"], ["off", "Выкл"]]
    .map(([m, t]) => `<button data-mode="${m}" class="${st.settings.downloads === m ? "on" : ""}">${t}</button>`).join("");
  const items = st.history.slice(0, 3).map((e) => `
    <div class="item">${ico(e.kind)}
      <div class="grow"><div class="name">${esc(e.name)}</div><div class="where link" data-reveal="${esc(e.dest)}">${esc(e.where)}</div></div>
      <button class="iconbtn" data-undo="${esc(e.id)}" title="Отменить — вернуть на место" aria-label="Отменить"><svg viewBox="0 0 16 16"><path d="${ICONS.UNDO}"/></svg></button>
    </div>`).join("");
  show("hover", `
    <div class="row">
      <div class="grow"><div class="title">Bin</div><div class="sub">Брось файл — разложу</div></div>
      <button class="x" data-cleanup title="Почистить кэш, разобрать старое, проекты">Уборка</button>
      <div class="sub">Загрузки</div>
      <div class="modes" title="Что делать с новыми файлами в Загрузках">${modes}</div>
    </div>
    ${shelfBlock()}
    ${recentBlock(items)}`, 500);
}

// последние действия: можно свернуть, чтобы не засоряли чёлку (запоминается)
function recentBlock(items) {
  if (!items) return shelf.length ? "" : `<div class="hint">Пока ничего не раскладывал</div>`;
  const hidden = !!st.settings.hideRecent;
  return `<div class="shelfhead"><div class="label">Последнее</div>
      <button class="textbtn" data-recent-toggle>${hidden ? "Показать" : "Скрыть"}</button></div>
    ${hidden ? "" : `<div class="list">${items}</div>`}`;
}

/* ---------- полка ---------- */

function shelfBlock() {
  if (!shelf.length) return "";
  const tiles = shelf.slice(0, 7).map((f) => `
    <div class="tile${f.video ? " video" : ""}" draggable="true" data-shelf="${esc(f.path)}" title="${esc(f.name)} — перетащи, куда нужно">
      ${f.icon ? `<img src="${f.icon}" alt="">` : ico("OTHER")}
      <span>${esc(f.name)}</span>
      <button class="del" data-shelf-del="${esc(f.path)}" title="Убрать с полки">×</button>
    </div>`).join("");
  const all = shelf.length > 1 ? `<div class="tile all" draggable="true" data-shelf-all title="Перетащи все сразу">
      <b>${shelf.length}</b><span>все сразу</span></div>` : "";
  return `
    <div class="shelfhead"><div class="label">Полка <span>· перетащи файл, куда нужно</span></div><button class="textbtn" data-shelf-clear>Очистить</button></div>
    <div class="shelf">${tiles}${all}</div>`;
}

let draggingOut = false, outTimer = null;
document.addEventListener("dragstart", (e) => {
  const t = e.target.closest && e.target.closest("[data-shelf],[data-shelf-all]");
  if (!t) return;
  e.preventDefault();                                     // тащит система, а не браузер — так файл настоящий
  draggingOut = true;
  clearTimeout(outTimer);
  outTimer = setTimeout(() => { draggingOut = false; }, 15000);
  bridge.shelfDrag("shelfAll" in t.dataset ? shelf.map((f) => f.path) : [t.dataset.shelf]);
});

/* ---------- перетаскивание ---------- */

function showDrag() {
  st = st || { categories: [] };
  const cats = (st.categories || []).map((k) => pill(k)).join("");
  show("drag", `
    <div class="drop">
      <div class="zones">
        <div class="zone" data-zone="auto">${ico("DROP")}
          <div class="grow"><div class="title">Разложить</div>
          <div class="sub">сам или на папку ниже</div></div>
        </div>
        <div class="zone shelfzone" data-zone="shelf">${ico("SHELF")}
          <div class="grow"><div class="title">На полку</div>
          <div class="sub">подержу, потом вытащишь</div></div>
        </div>
      </div>
      <div class="cats">${cats}</div>
    </div>`, 580);
}

let lastHot = null;
function markHot(target) {
  const el = target && target.closest ? target.closest("[data-kind],[data-zone]") : null;
  if (el === lastHot) return;
  if (lastHot) lastHot.classList.remove("hot");
  if (el) el.classList.add("hot");
  lastHot = el;
}

let dragLogged = false;
document.addEventListener("dragenter", (e) => {
  e.preventDefault();
  if (draggingOut) return;                                // это наш файл уходит с полки
  if (!dragLogged) { dragLogged = true; console.log("drag: enter", [...(e.dataTransfer.types || [])].join(",")); }
  clearTimeout(leaveTimer);
  if (mode !== "drag") showDrag();
});
document.addEventListener("dragover", (e) => {
  e.preventDefault();
  if (draggingOut) return;
  clearTimeout(leaveTimer);
  // Finder разрешает «переместить», браузер и часть программ — только «скопировать»;
  // если предложить не то, macOS отменит бросок и файл улетит обратно
  const allowed = e.dataTransfer.effectAllowed || "all";
  e.dataTransfer.dropEffect = /all|move/i.test(allowed) ? "move" : /copy/i.test(allowed) ? "copy" : "link";
  if (mode !== "drag") showDrag();
  markHot(e.target);
});
document.addEventListener("dragleave", (e) => {
  if (e.relatedTarget) return;                           // перешли между элементами внутри окна
  if (draggingOut) { draggingOut = false; return; }       // файл с полки ушёл из чёлки
  clearTimeout(leaveTimer);
  leaveTimer = setTimeout(() => { if (mode === "drag") { hide(); dragLogged = false; bridge.dragging(false); } }, 140);
});
document.addEventListener("drop", async (e) => {
  e.preventDefault();
  if (draggingOut) return;
  dragLogged = false;
  bridge.dragging(false);
  console.log("drag: drop", e.dataTransfer.files.length);
  clearTimeout(leaveTimer);
  const el = e.target.closest && e.target.closest("[data-kind]");
  const kind = el ? el.dataset.kind : null;
  const toShelf = !!(e.target.closest && e.target.closest('[data-zone="shelf"]'));
  markHot(null);
  const files = Array.from(e.dataTransfer.files || []);
  const paths = files.map((f) => bridge.pathOf(f)).filter(Boolean);
  console.log("drag: paths", paths.length, "of", files.length);
  if (!paths.length) { showNote("Не получилось взять файл — попробуй перетащить из Finder", true); return; }
  if (toShelf) {
    await bridge.shelfAdd(paths);
    mode = "idle";
    await showHover();
    hideLater(3500);
    return;
  }
  showBusy(paths.length > 1 ? `Раскладываю ${paths.length} шт.…` : "Раскладываю…");
  batch = { list: [], at: Date.now() };
  try { await bridge.drop(paths, kind); }
  catch (err) { console.error("drop", err && err.message); showNote("Не получилось разложить: " + (err && err.message), true); }
});

/* ---------- карточки ---------- */

function showBusy(text) {
  show("card", `<div class="row"><span class="spin"></span><div class="grow name">${esc(text)}</div></div>`, 420);
}

function showDone(entry) {
  if (Date.now() - batch.at > 4000) batch = { list: [], at: Date.now() };
  batch.list.push(entry);
  const more = batch.list.length > 1 ? ` <span class="sub">и ещё ${batch.list.length - 1}</span>` : "";
  show("card", `
    <div class="row">${ico(entry.kind)}
      <div class="grow"><div class="name">${esc(entry.name)}${more}</div>
      <div class="where link" data-reveal="${esc(entry.dest)}">→ ${esc(entry.where)}</div></div>
      <button class="x" data-undo="${esc(entry.id)}">${batch.list.length > 1 ? "Отменить последний" : "Отменить"}</button>
    </div>
    <div class="bar"><b style="animation-duration:4.5s"></b></div>`, 460);
  hideLater(4600);
}

function showNote(text, isErr) {
  show("card", `<div class="row ${isErr ? "err" : ""}">${ico(isErr ? "WARN" : "UNDO")}<div class="grow name" style="white-space:normal">${esc(text)}</div></div>`, 440);
  hideLater(isErr ? 7000 : 3000);
}

function showAsk() {
  const a = asks[0];
  if (!a) return hide();
  clearTimeout(askTimer);
  let buttons;
  if (a.installer) {
    buttons = a.choices.map((k) => pill(k, k === a.kind ? "hot" : "")).join("") +
      `<button class="pill trash" data-trash>В Корзину</button><button class="pill quiet" data-skip>Оставить</button>`;
  } else if (a.choices) {
    buttons = a.choices.map((k) => pill(k, k === a.kind ? "hot" : "")).join("") +
      (a.download ? `<button class="pill quiet" data-skip>Оставить</button>` : "");
  } else {
    buttons = `<button class="pill main" data-kind="${a.kind}">Разложить в ${LABEL[a.kind] || a.kind}</button>
      <button class="pill quiet" data-other>Другая папка</button>
      <button class="pill quiet" data-skip>Оставить</button>`;
  }
  const head = a.installer ? (a.download ? "Скачан установщик — что это?" : "Что это?")
    : a.download ? "Скачано" : "Звук или музыка?";
  show("card", `
    <div class="row">${ico(a.kind)}
      <div class="grow"><div class="sub">${head}</div><div class="name">${esc(a.name)}</div>
      <div class="where">→ ${esc(a.dest)}</div></div>
    </div>
    <div class="actions" id="acts">${buttons}</div>
    <div class="bar"><b style="animation-duration:25s"></b></div>`, 460);
  // молчание = «оставить» для загрузок и «как я решил» для перетащенного
  askTimer = setTimeout(() => answer(a.download ? "skip" : a.kind), 25000);
}

function showOtherFolders() {
  const a = asks[0];
  const acts = document.getElementById("acts");
  if (!a || !acts) return;
  acts.innerHTML = (st.categories || []).map((k) => pill(k, k === a.kind ? "hot" : "")).join("") +
    `<button class="pill quiet" data-skip>Оставить</button>`;
  acts.style.justifyContent = "center";
  fit();
}

async function answer(choice) {
  clearTimeout(askTimer);
  const a = asks.shift();
  if (!a) return;
  if (choice === "skip" || choice === "trash") { await bridge.decide(a.id, choice); return asks.length ? showAsk() : (choice === "skip" ? hide() : null); }
  showBusy("Раскладываю…");
  await bridge.decide(a.id, choice);
}

/* ---------- клики ---------- */

island.addEventListener("click", (e) => {
  const t = e.target.closest("button,[data-reveal],[data-shelf]");
  if (!t) return;
  if (t.dataset.shelfDel) { bridge.shelfRemove(t.dataset.shelfDel); return; }
  if ("shelfClear" in t.dataset) { bridge.shelfClear(); return; }
  if ("recentToggle" in t.dataset) { st.settings.hideRecent = !st.settings.hideRecent; bridge.setHideRecent(st.settings.hideRecent); showHover(); return; }
  if (t.dataset.shelf) return bridge.reveal(t.dataset.shelf);
  if (t.dataset.reveal) return bridge.reveal(t.dataset.reveal);
  if (t.dataset.undo) { bridge.undo(t.dataset.undo); return; }
  if (t.dataset.mode) { bridge.setMode(t.dataset.mode); island.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("on", b === t)); return; }
  if ("other" in t.dataset) return showOtherFolders();
  if ("skipRemind" in t.dataset) return hide();
  if ("update" in t.dataset) { showBusy("Скачиваю обновление…"); bridge.installUpdate(); return; }
  if ("updateLater" in t.dataset) { bridge.updateLater(); return hide(); }
  if ("skip" in t.dataset) return answer("skip");
  if ("trash" in t.dataset) return answer("trash");
  if ("cleanup" in t.dataset) { bridge.openCleanup(); hide(); return; }
  if (t.dataset.kind && mode === "card" && asks.length) return answer(t.dataset.kind);
});

/* ---------- мышь ---------- */

document.documentElement.addEventListener("mouseenter", (e) => {
  inside = true;
  clearTimeout(hideTimer);
  if ((e.buttons & 1) && !draggingOut) {
    // мышь зажата — значит, к чёлке что-то тащат: сразу пилюли, а не «последние действия»
    console.log("drag: mouse with button");
    bridge.dragging(true);
    if (mode !== "drag") showDrag();
    return;
  }
  if (mode === "idle") {
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => { if (inside && mode === "idle") showHover(); }, 180);
  }
});
document.documentElement.addEventListener("mouseleave", () => {
  inside = false;
  clearTimeout(hoverTimer);
  if (mode === "drag") { clearTimeout(leaveTimer); leaveTimer = setTimeout(() => { if (mode === "drag" && !inside) { hide(); bridge.dragging(false); } }, 400); }
  if (mode === "hover") hideLater(350);
  else if (mode === "card" && !asks.length) hideLater(1500);
});

/* ---------- события из главного процесса ---------- */

bridge.onEvent((m) => {
  if (m.type === "busy") return showBusy(m.text);
  if (m.type === "done") return asks.length ? null : showDone(m.entry);
  if (m.type === "ask") { asks.push(m); if (asks.length === 1) showAsk(); return; }
  if (m.type === "error") return showNote(m.text, true);
  if (m.type === "undone") return showNote(m.text, false);
  if (m.type === "mode" && st) st.settings.downloads = m.mode;
  if (m.type === "profile" && st) st.categories = m.categories;
  if (m.type === "peek") { showHover(); hideLater(6000); return; }
  if (m.type === "dragout-done") { if (st && st.platform === "win32") setTimeout(() => { draggingOut = false; }, 300); return; }
  if (m.type === "shelf") { if (mode === "hover") showHover(); return; }
  if (m.type === "remind") {
    if (mode !== "idle") return;
    show("card", `
      <div class="row">${ico("OTHER")}
        <div class="grow"><div class="name">Можно освободить место</div>
        <div class="where" style="white-space:normal">${esc(m.text)} — заглянем в Уборку?</div></div>
      </div>
      <div class="actions"><button class="pill main" data-cleanup>Открыть Уборку</button><button class="pill quiet" data-skip-remind>Потом</button></div>`, 440);
    hideLater(12000);
    return;
  }
  if (m.type === "update") {
    if (mode === "drag" || asks.length) return;
    show("card", `
      <div class="row">${ico("DROP")}
        <div class="grow"><div class="name">Есть Bin ${esc(m.version)}</div>
        <div class="where" style="white-space:normal">${m.notes ? esc(m.notes) : `Сейчас у тебя ${esc(m.current)}`}</div></div>
      </div>
      <div class="actions"><button class="pill main" data-update>Обновить</button><button class="pill quiet" data-update-later>Позже</button></div>`, 460);
    hideLater(20000);
    return;
  }
  if (m.type === "hello") {
    if (mode !== "idle") return;
    show("card", `
      <div class="row">${ico("DROP")}
        <div class="grow"><div class="name">Bin на месте</div>
        <div class="where" style="white-space:normal">${m.first ? "Перетащи файл к чёлке — разложу по папкам. Наведи мышь — покажу последнее." : "Перетаскивай файлы к чёлке"}</div></div>
      </div>`, 460);
    hideLater(m.first ? 7000 : 2500);
  }
});

(async () => {
  st = await bridge.getState();
  const bar = st.hasNotch ? st.idle.h : 0;
  document.documentElement.style.setProperty("--bar", bar + "px");
  if (!st.hasNotch) document.body.classList.add("flat");
})();

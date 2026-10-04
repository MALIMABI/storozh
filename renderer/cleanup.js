/*!
 * Bin
 * © 2026 MILAMABI. Все права защищены. Проприетарное ПО.
 */
// Окно «Уборка»: Чистка, Разбор, Проекты.
const bin = window.binClean;            // не «api»: имена из preload заняты мостиком
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = (p) => (state.home ? p.replace(state.home, "~") : p);
function human(n) {
  const u = ["Б", "КБ", "МБ", "ГБ", "ТБ"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${i < 2 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
}
const plural = (n, one, few, many) => {
  const m = n % 10, mm = n % 100;
  return `${n} ${m === 1 && mm !== 11 ? one : m >= 2 && m <= 4 && (mm < 12 || mm > 14) ? few : many}`;
};
const days = (n) => {
  const m = n % 10, mm = n % 100;
  const w = m === 1 && mm !== 11 ? "день" : m >= 2 && m <= 4 && (mm < 12 || mm > 14) ? "дня" : "дней";
  return `${n} ${w}`;
};

const state = { view: "clean", data: null, scanning: false, progress: "", running: {}, sel: { clean: new Set(), tidy: new Map(), proj: new Set() }, open: new Set(), home: "", busy: false };

/* ---------- навигация ---------- */

document.querySelectorAll(".nav button").forEach((b) => b.addEventListener("click", () => {
  state.view = b.dataset.view;
  document.querySelectorAll(".nav button").forEach((x) => x.toggleAttribute("aria-current", x === b));
  document.querySelectorAll(".nav button[aria-current]").forEach((x) => x.setAttribute("aria-current", "page"));
  render();
}));
$("rescan").addEventListener("click", () => scan());

function toast(text, ms = 4500) {
  const t = $("toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, ms);
}

/* ---------- осмотр ---------- */

async function scan() {
  if (state.scanning) return;
  state.scanning = true;
  state.progress = "Начинаю…";
  render();
  try {
    const res = await bin.scan();
    state.data = res.data;
    state.running = res.running;
    state.home = res.home;
    // по умолчанию всё отмечено, кроме того, что сейчас нельзя
    state.sel.clean = new Set(res.data.clean.filter((c) => !blocked(c)).map((c) => c.id));
    state.sel.tidy = new Map(res.data.tidy.filter((i) => !i.skip).map((i) => [i.src, i.kind]));
  } catch (e) {
    toast("Не получилось осмотреть: " + e.message, 8000);
  }
  state.scanning = false;
  render();
}
bin.onProgress((text) => {
  state.progress = text;
  const el = document.getElementById("progress");
  if (el) el.textContent = text;
});

const blocked = (c) => c.app && state.running[c.app];

/* ---------- отрисовка ---------- */

function render() {
  const titles = { clean: "Чистка", tidy: "Разбор", projects: "Проекты" };
  $("title").textContent = titles[state.view];
  const d = state.data;
  $("when").innerHTML = d ? `Проверено <b>${new Date(d.at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</b>` : "Ещё не смотрел";
  if (d) {
    $("b-clean").textContent = human(d.clean.reduce((s, c) => s + c.size, 0));
    $("b-tidy").textContent = d.tidy.filter((i) => !i.skip).length || "";
    $("b-proj").textContent = d.projects.length || "";
  }
  const v = $("view");
  const bar = $("bar");
  bar.hidden = true;
  if (state.scanning || !d) {
    $("subtitle").textContent = "";
    v.innerHTML = `<div class="loading"><span class="spin"></span><div id="progress">${esc(state.progress || "Смотрю диск…")}</div>
      <div class="note">Первый раз может занять пару минут — Bin читает все папки и проекты.</div></div>`;
    return;
  }
  ({ clean: renderClean, tidy: renderTidy, projects: renderProjects })[state.view](v, bar);
}

/* ---------- Чистка ---------- */

const CLEAN_HINT = {
  autosaves: "Последние 5 и всё за 2 недели остаются",
  unpacked: "Рядом уже лежит распакованная папка",
  temp: "Скриншоты, записи экрана и звуки под рилс, к которым давно не прикасались; из проектов в работе — не трогаю",
  installers: "Программа уже стоит или рядом есть версия новее — скачать заново можно всегда",
  dups: "Остаётся копия, которая используется в проекте или лежит удачнее; перед удалением сверяю побайтово",
  "cache:projects": "Превью рендера и пики аудио — монтажка пересоберёт",
};

// сколько держать временное (скриншоты, звуки под рилс) — от этого зависит, когда оно попадёт в Чистку
function tempDaysNote() {
  const cur = (state.data.clean.find((c) => c.id === "temp") || {}).days || state.tempDays || 14;
  return `<div class="note">Временное (MEDIA/TEMP, скриншоты, записи экрана) держу
    <select class="inline-select" data-temp-days>${[3, 7, 14, 30].map((d) => `<option value="${d}" ${d === cur ? "selected" : ""}>${d} дн.</option>`).join("")}</select>
    — потом предложу убрать.</div>`;
}

function renderClean(v, bar) {
  const items = state.data.clean;
  const total = items.filter((c) => state.sel.clean.has(c.id)).reduce((s, c) => s + c.size, 0);
  $("subtitle").textContent = "Кэш, автосейвы и копии — всё пересоздаётся или лежит в другом месте";
  if (!items.length) {
    v.innerHTML = `<div class="empty"><b>Чисто ✨</b>Нечего убирать.</div>` + tempDaysNote();
    return;
  }
  v.innerHTML = `
    <div class="summary"><span class="big num">${human(items.reduce((s, c) => s + c.size, 0))}</span><span class="note">можно освободить</span></div>
    <div class="group">${items.map((c) => {
      const off = blocked(c);
      const hint = off ? `<span class="warn">${esc(c.app)} открыт — закрой, чтобы почистить</span>` : esc(CLEAN_HINT[c.id] || "Пересоздаётся само");
      const count = c.groups ? plural(c.groups.length, "группа", "группы", "групп") : c.count != null ? `${c.count} шт.` : `${c.paths.length} шт.`;
      const det = state.open.has(c.id) ? `<div class="details">${(c.groups
        ? c.groups.slice(0, 8).map((g) => `<div>оставлю ${esc(short(g.keep))} · убираю ${g.extra.length}</div>`)
        : c.paths.slice(0, 8).map((p) => `<div>${esc(short(p))}${c.why && c.why[p] ? ` <span class="note">— ${esc(c.why[p])}</span>` : ""}</div>`)).join("")}${(c.groups || c.paths).length > 8 ? `<div>…и ещё ${(c.groups || c.paths).length - 8}</div>` : ""}</div>` : "";
      return `<div class="row ${off ? "off" : ""}">
          <input type="checkbox" data-clean="${esc(c.id)}" ${state.sel.clean.has(c.id) ? "checked" : ""} ${off ? "disabled" : ""}>
          <div class="grow"><div class="title">${esc(c.label)}</div><div class="meta wrap">${count} · ${hint}</div></div>
          <button class="more" data-open="${esc(c.id)}">${state.open.has(c.id) ? "Скрыть" : "Что внутри"}</button>
          <div class="size">${human(c.size)}</div>
        </div>${det}`;
    }).join("")}</div>
    <div class="note">Всё уходит в Корзину — пока она не очищена, любой файл можно вернуть.</div>
    ${tempDaysNote()}`;
  bar.hidden = false;
  bar.innerHTML = `<div class="grow">Выбрано: ${human(total)}</div>
    <button class="btn primary" id="doClean" ${!total || state.busy ? "disabled" : ""}>Убрать в Корзину</button>`;
  $("doClean").onclick = async () => {
    state.busy = true; render();
    const r = await bin.trash([...state.sel.clean]);
    state.busy = false;
    toast(r.error ? "Ошибка: " + r.error : `Готово: освобождено ${human(r.freed)}${r.skipped ? ` · пропустил ${r.skipped} (копии не совпали)` : ""}`, 7000);
    await scan();
  };
}

/* ---------- Разбор ---------- */

const TIDY_ORDER = ["FOOTAGE", "RAW", "MUSIC", "SOUND", "STEMS", "LOOPS", "MIDI", "LUTS", "PRESETS", "IMAGES", "GRAPHICS",
  "MOCKUPS", "ICONS", "REFS", "MODELS", "TEXTURES", "HDRI", "GCODE", "FONTS", "TEMP", "PLUGINS", "APPS", "DOCS", "OTHER", "EMPTY", "TRASH"];
const KIND_NAME = { DOCS: "Документы", OTHER: "Прочее", EMPTY: "Пустые папки → в Корзину", PROJECT: "Проекты", TRASH: "В Корзину", TEMP: "Временное — скриншоты, записи экрана, звуки под рилс" };
const OPT_NAME = { TRASH: "В Корзину" };

function renderTidy(v, bar) {
  const items = state.data.tidy;
  const todo = items.filter((i) => !i.skip);
  const skip = items.filter((i) => i.skip);
  $("subtitle").textContent = "Рабочий стол и Загрузки → MEDIA, Документы";
  if (!todo.length) {
    v.innerHTML = `<div class="empty"><b>Порядок 👌</b>На Рабочем столе и в Загрузках разбирать нечего.</div>` +
      (skip.length ? skipBlock(skip) : "");
    return;
  }
  const groups = {};
  for (const i of todo) {
    const k = state.sel.tidy.get(i.src) || i.kind;
    (groups[k] = groups[k] || []).push(i);
  }
  v.innerHTML = `<div class="group">${TIDY_ORDER.filter((k) => groups[k]).map((k) => `
      <h3><span class="dot" style="--c:var(--${k});display:inline-block;margin-right:6px;width:8px;height:8px"></span>${esc(KIND_NAME[k] || k)} · ${groups[k].length}</h3>
      ${groups[k].map((i) => {
        const chosen = state.sel.tidy.get(i.src);
        // любой файл можно отправить в Корзину прямо из разбора
        const base = i.sortKind || i.kind;
        const cur = chosen || i.kind;
        const opts = i.empty ? [] : [...new Set([...(i.choices || [base]), base, "TRASH"])];
        const choice = opts.length ? `<select class="kind" style="--c:var(--${cur})" data-kind="${esc(i.src)}">${opts.map((c) => `<option value="${c}" ${c === cur ? "selected" : ""}>${OPT_NAME[c] || c}</option>`).join("")}</select>` : "";
        return `<div class="row">
          <input type="checkbox" data-tidy="${esc(i.src)}" ${state.sel.tidy.has(i.src) ? "checked" : ""}>
          <div class="grow"><div class="title">${esc(i.name)}</div><div class="meta">→ ${esc(destLabel(i))}</div></div>
          ${choice}<div class="size">${human(i.size)}</div></div>`;
      }).join("")}`).join("")}
    </div>` + (skip.length ? skipBlock(skip) : "");
  const n = state.sel.tidy.size;
  bar.hidden = false;
  bar.innerHTML = `<div class="grow">Выбрано: ${n} · ${human(todo.filter((i) => state.sel.tidy.has(i.src)).reduce((s, i) => s + i.size, 0))}</div>
    ${state.lastBatch ? `<button class="btn" id="undoTidy">Вернуть как было</button>` : ""}
    <button class="btn primary" id="doTidy" ${!n || state.busy ? "disabled" : ""}>Разложить</button>`;
  $("doTidy").onclick = async () => {
    state.busy = true; render();
    const list = [...state.sel.tidy].map(([src, kind]) => ({ src, kind }));
    const r = await bin.tidy(list);
    state.busy = false;
    state.lastBatch = r.batch;
    toast(r.error ? "Ошибка: " + r.error : `Разложено: ${r.moved}${r.trashed ? ` · в Корзину: ${r.trashed}` : ""}${r.failed ? ` · не вышло: ${r.failed}` : ""}`, 7000);
    await scan();
  };
  const u = $("undoTidy");
  if (u) u.onclick = async () => {
    const r = await bin.undoBatch(state.lastBatch);
    state.lastBatch = null;
    toast(`Вернул на место: ${r.back}`);
    await scan();
  };
}

// куда поедет: папка назначения с учётом выбранного типа (SOUND/MUSIC, PLUGINS/APPS)
function destLabel(i) {
  if (i.empty) return "в Корзину";
  const k = state.sel.tidy.get(i.src) || i.kind;
  if (k === "TRASH") return "в Корзину" + (i.why ? ` — ${i.why}` : "");
  const base = i.sortKind || i.kind;
  let dir = i.dest.slice(0, i.dest.length - i.name.length - 1);
  if (k !== base) dir = dir.replace(new RegExp(`([\\/])${base}(?=$|[\\/])`), `$1${k}`);
  return short(dir);
}

function skipBlock(skip) {
  const open = state.open.has("skip");
  return `<div class="group"><div class="row"><div class="grow"><div class="title">Не трогаю: ${skip.length}</div>
      <div class="meta">Проекты и файлы, подключённые в проектах</div></div>
      <button class="more" data-open="skip">${open ? "Скрыть" : "Показать"}</button></div>
    ${open ? `<div class="details">${skip.map((i) => `<div>${esc(i.name)} — ${esc(i.skip)}</div>`).join("")}</div>` : ""}</div>`;
}

/* ---------- Проекты ---------- */

const STATUS = { active: "в работе", cooling: "остывает", archive: "давно не трогался" };

function renderProjects(v, bar) {
  const ps = state.data.projects;
  $("subtitle").textContent = "Свежесть — по последнему изменению живых файлов, без кэша и автосейвов";
  if (!ps.length) { v.innerHTML = `<div class="empty"><b>Проектов не нашёл</b>Bin ищет в PROJECTS, Фильмах, Документах, на Рабочем столе и в Загрузках.</div>`; return; }
  for (const r of [...state.sel.proj]) if (!ps.some((p) => p.path === r)) state.sel.proj.delete(r);
  const groups = ["archive", "cooling", "active"].map((s) => [s, ps.filter((p) => p.status === s)]).filter(([, l]) => l.length);
  v.innerHTML = groups.map(([s, list]) => `
    <div class="group"><h3>${esc({ archive: "Давно не трогались — кандидаты в архив", cooling: "Остывают", active: "В работе" }[s])}</h3>
      ${list.map((p) => `<div class="row">
        <input type="checkbox" data-proj="${esc(p.path)}" ${state.sel.proj.has(p.path) ? "checked" : ""}>
        <span class="dot status-${p.status}"></span>
        <div class="grow"><div class="title"><button class="link" data-reveal="${esc(p.path)}" title="${esc(short(p.path))} — показать в Finder">${esc(p.name)}</button></div>
          <div class="meta">${esc(p.apps.join(", "))} · ${p.age === 0 ? "сегодня" : days(p.age) + " назад"}${p.cache + p.proxies ? ` · кэш и прокси ${human(p.cache + p.proxies)}` : ""}</div>
          ${p.usedBy && p.usedBy.length ? `<div class="meta warn">Его файлы нужны: ${esc(p.usedBy.join(", "))}</div>` : ""}</div>
        <div class="size">${human(p.total)}</div>
        ${p.status !== "active" ? `<button class="btn sm" data-archive="${esc(p.path)}">В архив…</button>` : ""}
        <button class="btn sm ghost-danger" data-trash-proj="${esc(p.path)}" title="Удалить папку проекта в Корзину">Удалить</button>
      </div>`).join("")}
    </div>`).join("") +
    `<div class="note">Нажми на название — откроется в Finder. «В архив…» копирует проект на выбранный диск без кэша и прокси, сверяет каждый файл и только потом отправляет оригинал в Корзину.
      «Удалить» отправляет папку проекта в Корзину целиком — пока Корзина не очищена, всё можно вернуть.</div>`;
  const n = state.sel.proj.size;
  if (!n) return;
  const size = ps.filter((p) => state.sel.proj.has(p.path)).reduce((s, p) => s + p.total, 0);
  bar.hidden = false;
  bar.innerHTML = `<div class="grow">Выбрано проектов: ${n} · ${human(size)}</div>
    <button class="btn" id="projNone">Снять выбор</button>
    <button class="btn danger" id="projTrash" ${state.busy ? "disabled" : ""}>В Корзину</button>`;
  $("projNone").onclick = () => { state.sel.proj.clear(); render(); };
  $("projTrash").onclick = () => trashProjects([...state.sel.proj]);
}

async function trashProjects(roots) {
  state.busy = true; render();
  const r = await bin.trashProjects(roots);
  state.busy = false;
  if (r.cancelled) return render();
  for (const x of roots) state.sel.proj.delete(x);
  toast(r.error ? "Ошибка: " + r.error : `В Корзине: ${r.trashed} · освобождено ${human(r.freed)}${r.failed && r.failed.length ? ` · не вышло: ${r.failed.join(", ")}` : ""}`, 8000);
  await scan();
}

/* ---------- клики ---------- */

document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.clean) { t.checked ? state.sel.clean.add(t.dataset.clean) : state.sel.clean.delete(t.dataset.clean); render(); }
  if (t.dataset.tidy) {
    const it = state.data.tidy.find((i) => i.src === t.dataset.tidy);
    t.checked ? state.sel.tidy.set(it.src, it.kind) : state.sel.tidy.delete(it.src);
    render();
  }
  if (t.dataset.kind) { state.sel.tidy.set(t.dataset.kind, t.value); render(); }
  if ("tempDays" in t.dataset) { state.tempDays = +t.value; bin.setTempDays(+t.value).then(() => scan()); return; }
  if (t.dataset.proj) { t.checked ? state.sel.proj.add(t.dataset.proj) : state.sel.proj.delete(t.dataset.proj); render(); }
});

document.addEventListener("click", async (e) => {
  const t = e.target.closest("button");
  if (!t) return;
  if (t.dataset.open) { state.open.has(t.dataset.open) ? state.open.delete(t.dataset.open) : state.open.add(t.dataset.open); render(); }
  if (t.dataset.reveal) bin.reveal(t.dataset.reveal);
  if (t.dataset.trashProj) return trashProjects([t.dataset.trashProj]);
  if (t.dataset.archive) {
    t.disabled = true;
    t.textContent = "Копирую…";
    const r = await bin.archive(t.dataset.archive);
    if (r.cancelled) { t.disabled = false; t.textContent = "В архив…"; return; }
    toast(r.error ? "Архив не сделан: " + r.error : `В архиве: ${short(r.dest)} (${human(r.total)}). Оригинал — в Корзине.`, 9000);
    if (!r.error) await scan();
    else { t.disabled = false; t.textContent = "В архив…"; }
  }
});

/* ---------- старт ---------- */

(async () => {
  const info = await bin.info();
  if (info.vibrancy) document.body.classList.add("vib");
  if (info.platform === "darwin") document.body.classList.add("mac");
  state.home = info.home;
  if (info.view) {
    state.view = info.view;
    document.querySelectorAll(".nav button").forEach((x) => x.toggleAttribute("aria-current", x.dataset.view === info.view));
    document.querySelectorAll(".nav button[aria-current]").forEach((x) => x.setAttribute("aria-current", "page"));
  }
  scan();
})();

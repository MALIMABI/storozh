/*!
 * Bin
 * © 2026 MALIMABI. Все права защищены. Проприетарное ПО.
 */
// Окно «Уборка»: Чистка, Разбор, Проекты.
const bin = window.binClean;            // не «api»: имена из preload заняты мостиком
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// ~/… для дома, «SSD/…» для внешних дисков
const short = (p) => (state.home ? p.replace(state.home, "~") : p).replace(/^\/Volumes\//, "");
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

const state = { folder: { data: null, busy: false, sel: new Set(), shown: {}, recent: [], days: 180 }, place: "mac", disks: [], view: "clean", data: null, scanning: false, progress: "", running: {}, sel: { clean: new Set(), tidy: new Map(), proj: new Set() }, open: new Set(), home: "", busy: false };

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
  renderDisks();
  try {
    const res = await bin.scan();
    state.data = res.data;
    state.running = res.running;
    state.home = res.home;
    // по умолчанию всё отмечено, кроме того, что сейчас нельзя
    state.sel.clean = new Set(res.data.clean.filter((c) => !blocked(c)).map((c) => c.id));
    // по умолчанию: всё с Мака и файлы с дисков; папки на дисках — на выбор человека
    state.sel.tidy = new Map(res.data.tidy.filter((i) => !i.skip && !(i.disk && i.isDir)).map((i) => [i.src, i.kind]));
    if (state.place !== "mac" && !res.data.tidy.some((i) => i.disk === state.place)) state.place = "mac";
  } catch (e) {
    toast("Не получилось осмотреть: " + e.message, 8000);
  }
  state.scanning = false;
  render();
  renderDisks();
}
bin.onProgress((text) => {
  state.progress = text;
  const el = document.getElementById("progress");
  if (el) el.textContent = text;
});

const blocked = (c) => c.app && state.running[c.app];

/* ---------- отрисовка ---------- */

function render() {
  const titles = { clean: "Чистка", tidy: "Разбор", projects: "Проекты", folder: "Проверка папки" };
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
  const fd = state.folder.data;
  $("b-folder").textContent = fd && fd.total ? human(fd.total) : "";
  if (state.view === "folder") return renderFolder(v, bar);       // не ждёт общего осмотра
  if (state.scanning || !d) {
    $("subtitle").textContent = "";
    v.innerHTML = `<div class="loading"><span class="spin"></span><div id="progress">${esc(state.progress || "Смотрю диск…")}</div>
      <div class="note">Первый раз может занять пару минут — Bin читает все папки и проекты${(state.disks || []).some((d) => d.on && d.mounted) ? ", большие диски — дольше" : ""}.</div></div>`;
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

// вкладки «Мак / диски» — когда в осмотре есть диски
function placesBar(all) {
  const ds = (state.data.disks || []).map((d) => d.name);
  if (!ds.length) return "";
  const count = (pl) => all.filter((i) => (i.disk || "mac") === pl && !i.skip).length;
  return `<div class="places">${["mac", ...ds].map((pl) => `<button data-place="${esc(pl)}" aria-pressed="${state.place === pl}">${esc(pl === "mac" ? "Мак" : pl)} · ${count(pl)}</button>`).join("")}</div>`;
}

function renderTidy(v, bar) {
  const all = state.data.tidy;
  const items = all.filter((i) => (i.disk || "mac") === state.place);
  const todo = items.filter((i) => !i.skip);
  const skip = items.filter((i) => i.skip);
  const onDisk = state.place !== "mac";
  $("subtitle").textContent = onDisk ? `Бесхозное на «${state.place}» → MEDIA на том же диске` : "Рабочий стол и Загрузки → MEDIA, Документы";
  const places = placesBar(all);
  if (!todo.length) {
    v.innerHTML = places + `<div class="empty"><b>Порядок 👌</b>${onDisk ? "На этом диске разбирать нечего." : "На Рабочем столе и в Загрузках разбирать нечего."}</div>` +
      (skip.length ? skipBlock(skip) : "");
    renderTidyBar(bar, all);
    return;
  }
  const groups = {};
  for (const i of todo) {
    const k = state.sel.tidy.get(i.src) || i.kind;
    (groups[k] = groups[k] || []).push(i);
  }
  v.innerHTML = places + (onDisk ? `<div class="note">Проекты и всё, что в них используется, остаются на месте. Файлы отмечены сразу, папки — на твой выбор: они переедут целиком.</div>` : "") +
    `<div class="group">${TIDY_ORDER.filter((k) => groups[k]).map((k) => `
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
          <div class="grow"><div class="title">${esc(i.name)}</div><div class="meta">${i.disk ? esc(short(i.src.slice(0, i.src.length - i.name.length - 1)) || "") + " " : ""}→ ${esc(destLabel(i))}</div></div>
          ${choice}<div class="size">${human(i.size)}</div></div>`;
      }).join("")}`).join("")}
    </div>` + (skip.length ? skipBlock(skip) : "");
  renderTidyBar(bar, all);
}

function renderTidyBar(bar, all) {
  const n = state.sel.tidy.size;
  if (!n && !state.lastBatch) return;
  bar.hidden = false;
  bar.innerHTML = `<div class="grow">Выбрано: ${n} · ${human(all.filter((i) => state.sel.tidy.has(i.src)).reduce((s, i) => s + i.size, 0))}</div>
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
  if (!ps.length) { v.innerHTML = `<div class="empty"><b>Проектов не нашёл</b>Bin ищет в PROJECTS, Фильмах, Документах, на Рабочем столе, в Загрузках и на дисках, отмеченных слева.</div>`; return; }
  for (const r of [...state.sel.proj]) if (!ps.some((p) => p.path === r)) state.sel.proj.delete(r);
  const groups = ["archive", "cooling", "active"].map((s) => [s, ps.filter((p) => p.status === s)]).filter(([, l]) => l.length);
  v.innerHTML = groups.map(([s, list]) => `
    <div class="group"><h3>${esc({ archive: "Давно не трогались — кандидаты в архив", cooling: "Остывают", active: "В работе" }[s])}</h3>
      ${list.map((p) => `<div class="row">
        <input type="checkbox" data-proj="${esc(p.path)}" ${state.sel.proj.has(p.path) ? "checked" : ""}>
        <span class="dot status-${p.status}"></span>
        <div class="grow"><div class="title"><button class="link" data-reveal="${esc(p.path)}" title="${esc(short(p.path))} — показать в Finder">${esc(p.name)}</button></div>
          <div class="meta">${p.disk ? `${esc(p.disk)} · ` : ""}${esc(p.apps.join(", "))} · ${p.age === 0 ? "сегодня" : days(p.age) + " назад"}${p.cache + p.proxies ? ` · кэш и прокси ${human(p.cache + p.proxies)}` : ""}</div>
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

/* ---------- Проверка папки ---------- */

const F = state.folder;
async function inspect(dir) {
  if (F.busy) return;
  F.busy = true; F.dir = dir; F.data = null; state.progress = "Начинаю…";
  render();
  const r = await bin.inspect(dir, F.days);
  F.busy = false;
  if (r.error) { toast("Не получилось проверить: " + r.error, 8000); }
  else {
    F.data = r.data;
    F.sel = new Set(r.data.groups.filter((g) => g.on).flatMap((g) => g.items.filter((i) => !i.active).map((i) => i.path)));
    F.shown = {};
  }
  const info = await bin.inspectInfo();
  F.recent = info.recent;
  render();
}

function renderFolder(v, bar) {
  $("subtitle").textContent = "Старое и ненужное внутри одной папки или диска";
  const daysSel = `<select class="inline-select" data-folder-days>${[[90, "3 мес."], [180, "полгода"], [365, "год"], [730, "2 года"]]
    .map(([d, t]) => `<option value="${d}" ${d === F.days ? "selected" : ""}>${t}</option>`).join("")}</select>`;
  if (F.busy) {
    v.innerHTML = `<div class="loading"><span class="spin"></span><div id="progress">${esc(state.progress || "Смотрю папку…")}</div>
      <div class="note">${esc(short(F.dir || ""))}</div></div>`;
    return;
  }
  const d = F.data;
  if (!d) {
    const quick = [...(state.disks || []).filter((x) => x.mounted).map((x) => ({ path: x.path, mounted: true })),
      ...F.recent.filter((r) => !(state.disks || []).some((x) => x.path === r.path))];
    v.innerHTML = `<div class="empty" style="padding-bottom:24px"><b>Что проверить?</b>Bin посмотрит внутри и предложит, что убрать:<br>
        кэш, старые автосейвы, дубли, мусор, пустые папки и файлы, которые давно не менялись и не нужны проектам.</div>
      <div><button class="btn primary" id="pickFolder">Выбрать папку…</button></div>
      ${quick.length ? `<div class="recent">${quick.map((r) => `<button data-inspect="${esc(r.path)}" ${r.mounted ? "" : "disabled"}>${esc(short(r.path))}<small>${r.mounted ? "" : "не подключена"}</small></button>`).join("")}</div>` : ""}
      <div class="note">Старыми считаю файлы, которые не менялись дольше, чем ${daysSel}</div>`;
    return;
  }
  const head = `<div class="folderhead"><span class="path" title="${esc(d.dir)}">${esc(short(d.dir))}</span>
      <button class="btn sm" data-inspect="${esc(d.dir)}">Проверить заново</button><button class="btn sm" id="pickFolder">Другая папка…</button></div>`;
  if (!d.groups.length) {
    v.innerHTML = head + `<div class="empty"><b>Чисто ✨</b>Тут нечего убирать.</div><div class="note">Старыми считаю файлы старше: ${daysSel}</div>`;
    return;
  }
  const selSize = d.groups.flatMap((g) => g.items).filter((i) => F.sel.has(i.path)).reduce((s, i) => s + (i.size || 0), 0);
  v.innerHTML = head + `
    <div class="summary"><span class="big num">${human(d.total)}</span><span class="note">можно освободить${d.projects.length ? ` · проектов внутри: ${d.projects.length}, нужные им файлы не предлагаю` : ""}</span></div>
    <div class="group">${d.groups.map((g) => {
      const n = g.items.filter((i) => F.sel.has(i.path)).length;
      const all = n === g.items.length;
      const open = state.open.has("f:" + g.id);
      const lim = F.shown[g.id] || 100;
      return `<div class="row">
          <input type="checkbox" data-fgroup="${esc(g.id)}" ${all ? "checked" : ""}>
          <div class="grow"><div class="title">${esc(g.label)}</div><div class="meta wrap">${plural(g.items.length, "шт.", "шт.", "шт.")}${n && !all ? ` · отмечено ${n}` : ""} · ${esc(g.hint)}</div></div>
          <button class="more" data-open="f:${esc(g.id)}">${open ? "Скрыть" : "Что внутри"}</button>
          <div class="size">${human(g.size)}</div></div>
        ${open ? `<div class="items">${g.items.slice(0, lim).map((i) => `<label title="${esc(i.path)}">
            <input type="checkbox" data-fitem="${esc(i.path)}" ${F.sel.has(i.path) ? "checked" : ""}>
            <span class="p">${esc(rel(d.dir, i.path))}</span><span class="w">${esc(i.why || "")}</span><span class="s">${i.size ? human(i.size) : ""}</span></label>`).join("")}
          ${g.items.length > lim ? `<button class="more" data-fmore="${esc(g.id)}">Показать ещё ${Math.min(200, g.items.length - lim)} из ${g.items.length - lim}</button>` : ""}</div>` : ""}`;
    }).join("")}</div>
    <div class="note">Всё уходит в Корзину — пока она не очищена, любой файл можно вернуть. Дубли перед удалением сверяю побайтово.
      Старыми считаю файлы старше: ${daysSel}</div>`;
  bar.hidden = false;
  bar.innerHTML = `<div class="grow">Выбрано: ${F.sel.size} · ${human(selSize)}</div>
    <button class="btn primary" id="folderTrash" ${!F.sel.size || state.busy ? "disabled" : ""}>Убрать в Корзину</button>`;
  $("folderTrash").onclick = async () => {
    state.busy = true; render();
    const r = await bin.inspectTrash([...F.sel]);
    state.busy = false;
    toast(r.error ? "Ошибка: " + r.error : `Готово: в Корзине ${r.trashed}, освобождено ${human(r.freed)}${r.skipped ? ` · пропустил ${r.skipped}` : ""}`, 7000);
    await inspect(d.dir);
  };
}
const rel = (base, p) => { const b = base.replace(/[\\/]+$/, ""); return p.startsWith(b) ? p.slice(b.length + 1) || p : short(p); };

/* ---------- диски ---------- */

function renderDisks() {
  const el = $("disks");
  const list = state.disks;
  el.innerHTML = `<h4>Где смотреть</h4>
    <label><input type="checkbox" checked disabled><span>Этот Мак</span></label>
    ${list.map((d) => `<label class="${d.mounted ? "" : "off"}" title="${esc(d.path)}">
      <input type="checkbox" data-disk="${esc(d.path)}" ${d.on ? "checked" : ""} ${state.scanning ? "disabled" : ""}>
      <span>${esc(d.name)}</span><small>${d.mounted ? (d.free != null ? human(d.free) + " своб." : "") : "не подключён"}</small></label>`).join("")}
    ${list.length ? "" : `<div class="note" style="padding:0 10px">Подключи SSD или флешку — появится тут</div>`}
    <button class="add" id="addFolder" ${state.scanning ? "disabled" : ""}>+ Папка…</button>`;
}
async function loadDisks() {
  try { state.disks = await bin.disks(); } catch { state.disks = []; }
  renderDisks();
}
setInterval(() => { if (!state.scanning) loadDisks(); }, 5000);   // подключили или вынули диск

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
  if (t.dataset.fgroup) {
    const g = F.data.groups.find((x) => x.id === t.dataset.fgroup);
    for (const i of g.items) t.checked ? F.sel.add(i.path) : F.sel.delete(i.path);
    render(); return;
  }
  if (t.dataset.fitem) { t.checked ? F.sel.add(t.dataset.fitem) : F.sel.delete(t.dataset.fitem); render(); return; }
  if ("folderDays" in t.dataset) { F.days = +t.value; if (F.data) inspect(F.data.dir); return; }
  if (t.dataset.disk) {
    bin.setDisk(t.dataset.disk, t.checked).then((list) => { state.disks = list; renderDisks(); scan(); });
    return;
  }
  if (t.dataset.proj) { t.checked ? state.sel.proj.add(t.dataset.proj) : state.sel.proj.delete(t.dataset.proj); render(); }
});

document.addEventListener("click", async (e) => {
  const t = e.target.closest("button");
  if (!t) return;
  if (t.id === "addFolder") {
    const r = await bin.addFolder();
    state.disks = r.list; renderDisks();
    if (!r.cancelled) scan();
    return;
  }
  if (t.id === "pickFolder") { const dir = await bin.pickFolder(); if (dir) inspect(dir); return; }
  if (t.dataset.inspect) { inspect(t.dataset.inspect); return; }
  if (t.dataset.fmore) { F.shown[t.dataset.fmore] = (F.shown[t.dataset.fmore] || 100) + 200; render(); return; }
  if (t.dataset.place) { state.place = t.dataset.place; render(); return; }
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
  await loadDisks();
  try { const fi = await bin.inspectInfo(); F.recent = fi.recent; F.days = fi.days; } catch { /* ок */ }
  scan();
})();

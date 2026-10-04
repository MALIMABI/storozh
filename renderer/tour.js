/*!
 * Bin
 * © 2026 MALIMABI. Все права защищены. Проприетарное ПО.
 */
// Знакомство с Bin: несколько экранов о главном. При первом запуске — с выбором направлений.
const tour = window.binTour;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const P = {
  DROP: "M7 1h2v8.2l2.6-2.6 1.4 1.4L8 13 3 8l1.4-1.4L7 9.2zM2 14h12v1.5H2z",
  SHELF: "M2 9h12v5H2zm1 1.5v2h10v-2zM4 2h3v6H4zm4 1h3v5H8zm4-1h1.5v6H12z",
  TEMP: "M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm0 2a5 5 0 1 1 0 10A5 5 0 0 1 8 3zm-.8 1.5v4.2l3.3 2 .8-1.2-2.6-1.6V4.5z",
  SOUND: "M1 7h2v2H1zm3-3h2v8H4zm3-3h2v14H7zm3 4h2v6h-2zm3 1h2v4h-2z",
  MUSIC: "M6 2.5 14 1v9.2A2.3 2.3 0 1 1 12.5 8V4.2L7.5 5v7.2A2.3 2.3 0 1 1 6 10z",
};
const ICONS = {
  video: '<rect x="2" y="5" width="11" height="10" rx="2"/><path d="M13 9l5-3v8l-5-3"/>',
  photo: '<path d="M3 7h3l1.5-2h5L14 7h3v9H3z"/><circle cx="10" cy="11.5" r="3"/>',
  design: '<path d="M4 16l2-6 7-7 3 3-7 7z"/><path d="M11 5l3 3"/>',
  motion: '<path d="M10 2l7 4v8l-7 4-7-4V6z"/><path d="M3 6l7 4 7-4M10 10v8"/>',
  audio: '<path d="M8 15V4l9-2v11"/><circle cx="6" cy="15" r="2"/><circle cx="15" cy="13" r="2"/>',
  print3d: '<path d="M4 3h12v5H4zM6 8v4h8V8M5 17h10M8 12l-1 5M12 12l1 5"/>',
};
const ico = (k, c) => `<span class="ico" style="--c:${c}"><svg viewBox="0 0 16 16"><path d="${P[k]}"/></svg></span>`;
const pill = (k, hot) => `<span class="pill ${hot ? "hot" : ""}" style="--c:var(--${k})"><i></i>${k}</span>`;
const cursor = `<svg viewBox="0 0 14 20"><path d="M1 1v16l4.2-4 2.8 6.2 2.6-1.2-2.8-6H13z" fill="#fff" stroke="#000" stroke-width="1.2"/></svg>`;

let info = { categories: ["FOOTAGE", "MUSIC", "SOUND", "LUTS", "PRESETS", "IMAGES", "TEMP", "OTHER"], tempDays: 14, all: [], chosen: ["video"] };
let chosen = new Set();
let steps = [];
let i = 0;

/* ---------- экраны ---------- */

const S = {
  hello: () => ({
    plain: true,
    stage: `<div class="hero"><img src="icon.png" alt=""></div>`,
    title: "Привет, это Bin",
    lead: "Чёлка твоего Мака теперь принимает файлы и сама раскладывает их по папкам, а Bin следит, чтобы диск не зарастал кэшем и старьём. Покажу главное — это займёт минуту.",
    next: "Поехали",
  }),

  prof: () => ({
    plain: true,
    stage: `<div class="grid" id="grid">${info.all.map((p) => `
      <button class="card" data-id="${p.id}" style="--c:var(--${p.id})" aria-pressed="${chosen.has(p.id)}">
        <b>${esc(p.name)}</b><span>${esc(p.desc)}</span><div class="ex">${esc(p.example)}</div>
        <div class="tick"><svg viewBox="0 0 12 12"><path d="M2.5 6.2l2.3 2.3L9.5 3.5"/></svg></div>
      </button>`).join("")}</div>`,
    title: "Чем занимаешься?",
    lead: "Под это Bin подстроит папки в MEDIA, пилюли в чёлке и то, какой кэш чистить. Можно выбрать несколько — поменять потом можно в меню Bin → «Направления».",
    canNext: () => chosen.size > 0,
    leave: async () => { info.categories = await tour.setProfessions([...chosen]); },
  }),

  notch: () => ({
    stage: `<div class="menubar"></div>
      <div class="island" style="width:440px">
        <div class="zones">
          <div class="zone hot">${ico("DROP", "var(--ok)")}<div><b>Разложить</b><span>сам или на папку ниже</span></div></div>
          <div class="zone">${ico("SHELF", "#bf5af2")}<div><b>На полку</b><span>подержу, потом вытащишь</span></div></div>
        </div>
        <div class="pills">${info.categories.filter((c) => !["APPS", "DOCS", "OTHER", "PLUGINS"].includes(c)).slice(0, 8).map((c, n) => pill(c, n === 0)).join("")}</div>
      </div>
      <div class="file" style="left:120px;top:190px;--dx:200px;--dy:-120px;--fc:var(--FOOTAGE)">.MOV</div>`,
    title: "Перетащи файл к чёлке",
    lead: "Она раскроется. Отпусти на <b>«Разложить»</b> — Bin сам поймёт, что это: видео уедет в FOOTAGE, звук — в SOUND или MUSIC, луты — в LUTS. Или брось прямо на нужную папку-пилюлю.",
  }),

  where: () => ({
    stage: `<div class="tree">
        <div class="fold" style="--c:var(--FOOTAGE)"><span class="dot"></span><b>MEDIA/FOOTAGE</b><span>2026-10</span></div>
        <div class="fold" style="--c:var(--SOUND)"><span class="dot"></span><b>MEDIA/SOUND</b><span>паки целиком</span></div>
        <div class="fold" style="--c:var(--MUSIC)"><span class="dot"></span><b>MEDIA/MUSIC</b><span>2026-10</span></div>
        <div class="fold" style="--c:var(--LUTS)"><span class="dot"></span><b>MEDIA/LUTS</b><span>паки целиком</span></div>
        <div class="fold" style="--c:var(--PLUGINS)"><span class="dot"></span><b>MEDIA/PLUGINS · APPS</b><span>библиотекой</span></div>
        <div class="fold" style="--c:#5e5ce6"><span class="dot"></span><b>PROJECTS</b><span>проекты</span></div>
        <div class="fold" style="--c:var(--DOCS)"><span class="dot"></span><b>Documents</b><span>2026-10</span></div>
        <div class="fold" style="--c:var(--TEMP)"><span class="dot"></span><b>MEDIA/TEMP</b><span>на время</span></div>
      </div>`,
    title: "Всё по полочкам — и всё можно вернуть",
    lead: "Файлы ложатся в <b>~/MEDIA</b> по типам и месяцам, паки звуков и лутов — папкой целиком, проекты — в <b>~/PROJECTS</b>. Наведи мышь на чёлку — там последние действия, каждое можно отменить.",
  }),

  shelf: () => ({
    stage: `<div class="menubar"></div>
      <div class="island" style="width:400px">
        <div class="row" style="justify-content:space-between"><span class="label">Полка · перетащи файл, куда нужно</span><span class="sub">Очистить</span></div>
        <div class="tiles">
          <div class="tile"><div class="th" style="background:linear-gradient(135deg,#ff9f0a,#ff375f)"></div><span>A001_C003.MOV</span></div>
          <div class="tile"><div class="th" style="background:linear-gradient(135deg,#64d2ff,#0a84ff)"></div><span>ref.png</span></div>
          <div class="tile"><div class="th" style="background:linear-gradient(135deg,#bf5af2,#5e5ce6)"></div><span>logo.ai</span></div>
        </div>
      </div>
      <div class="file" style="left:212px;top:96px;--dx:-120px;--dy:110px;--fc:#ff9f0a;animation-direction:normal">.MOV</div>`,
    title: "Полка — подержать файл",
    lead: "Брось файл на <b>«На полку»</b> — сам файл остаётся на месте. Потом наведи на чёлку и вытащи его куда угодно: в таймлайн Premiere, в Telegram, в другую папку. Можно все сразу.",
  }),

  downloads: () => ({
    stage: `<div class="menubar"></div>
      <div class="island" style="width:420px">
        <div class="row">${ico("SOUND", "var(--SOUND)")}<div><div class="sub">Скачано</div><div class="name">snaptik_beat.mp3</div><div class="sub">→ ~/MEDIA/SOUND/2026-10</div></div></div>
        <div class="pills" style="justify-content:flex-start;margin-top:12px">${pill("SOUND", true)}${pill("MUSIC")}${pill("TEMP")}<span class="pill quiet">Оставить</span></div>
      </div>
      <div class="seg">Загрузки<div><b class="on">Спрашивать</b><b>Сам</b><b>Выкл</b></div></div>`,
    title: "Скачал — разложу",
    lead: "Bin следит за Загрузками: спросит, куда положить, или разложит сам. Режим — <b>Спрашивать / Сам / Выкл</b> — меняется, если навести мышь на чёлку. Недокачанные файлы Bin не трогает.",
  }),

  temp: () => ({
    stage: `<div class="timeline">
        <div class="step"><div class="big">${ico("TEMP", "var(--TEMP)")}</div><small>скриншоты, записи экрана, звуки под рилс → TEMP</small></div>
        <div class="arrow"></div>
        <div class="step"><div class="big" style="font:700 20px var(--display)">${info.tempDays} дн.</div><small>лежат, пока нужны</small></div>
        <div class="arrow"></div>
        <div class="step"><div class="big"><svg viewBox="0 0 16 16" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round"><path d="M3 4h10M6 4V2.5h4V4M4.5 4l.7 9.5h5.6l.7-9.5"/></svg></div><small>Bin предложит убрать в Корзину</small></div>
      </div>`,
    title: "Временное не копится",
    lead: `Скриншоты, записи экрана и то, что скачано из TikTok и Instagram, само едет в <b>TEMP</b>. Через ${info.tempDays} дней Уборка предложит это убрать — кроме файлов, которые нужны проекту в работе.`,
  }),

  cleanup: () => ({
    stage: `<div class="mini">
        <div class="sb"><div class="on">Чистка<span>7.6 ГБ</span></div><div>Разбор<span>6</span></div><div>Проекты<span>12</span></div></div>
        <div class="main"><h4>Чистка</h4><div class="gb">7.6 ГБ <span style="font:500 11px var(--font);color:#a1a1a6">можно освободить</span></div>
          <div class="ln">Premiere — Media Cache<span>5.0 ГБ</span></div>
          <div class="ln">Старые автосейвы<span>438 МБ</span></div>
          <div class="ln">Дубликаты<span>343 МБ</span></div>
        </div>
      </div>`,
    title: "Уборка",
    lead: "Значок Bin в строке меню → <b>«Уборка…»</b>: кэш Premiere и After Effects, старые автосейвы, дубликаты, разбор Рабочего стола и старые проекты — в архив или в Корзину. Файлы из проектов Bin не трогает, а всё удалённое можно вернуть из Корзины.",
    extra: `<button class="btn" id="openCleanup">Открыть Уборку</button>`,
  }),

  done: () => ({
    plain: true,
    stage: `<div class="hero"><img src="icon.png" alt=""></div>`,
    title: "Готово 🙌",
    lead: "Попробуй прямо сейчас — перетащи любой файл к чёлке. Всё остальное живёт в значке Bin в строке меню: Уборка, этот тур и «Сообщить о проблеме», если что-то пойдёт не так.",
    next: "Начать",
  }),
};

/* ---------- показ ---------- */

function render() {
  const s = steps[i]();
  const stage = $("stage");
  stage.className = "stage" + (s.plain ? " plain" : "");
  stage.innerHTML = s.stage;
  const text = $("text");
  text.classList.remove("screen"); void text.offsetWidth; text.classList.add("screen");
  text.innerHTML = `<h1>${s.title}</h1><p class="lead">${s.lead}</p>${s.extra ? `<div style="margin-top:12px">${s.extra}</div>` : ""}`;
  $("dots").innerHTML = steps.map((_, n) => `<i class="${n === i ? "on" : ""}"></i>`).join("");
  $("back").hidden = i === 0;
  $("skip").hidden = i === steps.length - 1 || steps[i] === S.prof;
  $("next").textContent = s.next || "Далее";
  $("next").disabled = s.canNext ? !s.canNext() : false;
  const oc = $("openCleanup");
  if (oc) oc.onclick = () => tour.openCleanup();
}

async function go(d) {
  const s = steps[i]();
  if (d > 0 && s.leave) await s.leave();
  if (d > 0 && i === steps.length - 1) return tour.done();
  i = Math.max(0, Math.min(steps.length - 1, i + d));
  render();
}

$("next").onclick = () => go(1);
$("back").onclick = () => go(-1);
$("skip").onclick = () => tour.done();
document.addEventListener("keydown", (e) => {
  if ((e.key === "ArrowRight" || e.key === "Enter") && !$("next").disabled) { e.preventDefault(); go(1); }
  if (e.key === "ArrowLeft" && i > 0) go(-1);
});
$("stage").addEventListener("click", (e) => {
  const b = e.target.closest(".card");
  if (!b) return;
  chosen.has(b.dataset.id) ? chosen.delete(b.dataset.id) : chosen.add(b.dataset.id);
  render();
});

(async () => {
  info = { ...info, ...(await tour.info()) };
  chosen = new Set(info.chosen || ["video"]);
  steps = info.withProfessions
    ? [S.hello, S.prof, S.notch, S.where, S.shelf, S.downloads, S.temp, S.cleanup, S.done]
    : [S.hello, S.notch, S.where, S.shelf, S.downloads, S.temp, S.cleanup, S.done];
  render();
})();

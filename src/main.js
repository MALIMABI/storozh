/*!
 * Сторож
 * © 2026 MILAMABI. Все права защищены. Проприетарное ПО.
 */
// Главный процесс: окно-зона над чёлкой, трей, слежка за Загрузками, история и отмена.
const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, screen, shell } = require("electron");
const fs = require("fs");
const fsp = fs.promises;
const os = require("os");
const path = require("path");
const S = require("./sorter");
const { Store } = require("./store");

const isMac = process.platform === "darwin";

/* ---------------- журнал: где окно, какой экран, какие ошибки ---------------- */

let logFile = null;
function log(...args) {
  const line = `[${new Date().toISOString()}] ` + args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ");
  console.log(line);
  try {
    if (!logFile) {
      const dir = app.getPath("logs");
      fs.mkdirSync(dir, { recursive: true });
      logFile = path.join(dir, "storozh.log");
      if (fs.existsSync(logFile) && fs.statSync(logFile).size > 2_000_000) fs.renameSync(logFile, logFile + ".old");
    }
    fs.appendFileSync(logFile, line + "\n");
  } catch { /* журнал не обязателен */ }
}
process.on("uncaughtException", (e) => log("ОШИБКА", e && e.stack ? e.stack : String(e)));
process.on("unhandledRejection", (e) => log("ОШИБКА (promise)", e && e.stack ? e.stack : String(e)));

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let notch = null;
let tray = null;
let store = null;
let watcher = null;
const pending = new Map();      // вопросы, ждущие ответа: id → { plan, zip, source }
let seq = 0;
const newId = () => `${Date.now().toString(36)}-${(seq++).toString(36)}`;

const roots = () => ({ ...S.defaultRoots(), ...(store.state.settings.roots || {}) });
const short = (p) => p.replace(os.homedir(), "~");
const asset = (name) => app.isPackaged
  ? path.join(process.resourcesPath, "assets", name)
  : path.join(__dirname, "..", "assets", name);

function send(msg) {
  if (notch && !notch.isDestroyed()) notch.webContents.send("event", msg);
}

/* ---------------- окно над чёлкой ---------------- */

// Высота строки меню: на Маках с чёлкой она ~37 pt, без чёлки ~24.
function geometry() {
  const d = screen.getPrimaryDisplay();
  const bar = Math.max(0, d.workArea.y - d.bounds.y);
  const hasNotch = isMac && bar >= 30;
  return { d, bar, hasNotch };
}

// Свёрнутое состояние — невидимая полоска на месте чёлки, куда можно «бросить» файл.
// Без чёлки полоска тонкая, чтобы не мешать строке меню.
function idleSize() {
  const { bar, hasNotch } = geometry();
  if (hasNotch) return { w: 200, h: bar };
  return { w: 240, h: isMac ? 5 : 6 };
}

let current = { w: 0, h: 0 };            // реальный размер выставит createNotch — screen доступен только после ready
function place(w, h) {
  const { d } = geometry();
  current = { w: Math.round(w), h: Math.round(h) };
  const x = Math.round(d.bounds.x + (d.bounds.width - current.w) / 2);
  const want = { x, y: d.bounds.y, width: current.w, height: current.h };
  notch.setBounds(want);
  const got = notch.getBounds();
  if (got.x !== want.x || got.y !== want.y || got.width !== want.width || got.height !== want.height) {
    log("окно встало не туда: хотел", want, "получилось", got);
  }
}

function createNotch() {
  const s = idleSize();
  notch = new BrowserWindow({
    width: s.w,
    height: s.h,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    movable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    focusable: false,                 // клик по чёлке не уводит фокус из Premiere
    acceptFirstMouse: true,
    hiddenInMissionControl: true,
    enableLargerThanScreen: true,     // чтобы окно могло встать поверх строки меню, на место чёлки
    title: "Сторож",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: false, nodeIntegration: false },
  });
  notch.setAlwaysOnTop(true, "screen-saver");
  if (isMac) notch.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  const { d, bar, hasNotch } = geometry();
  log("запуск", { version: app.getVersion(), platform: process.platform, os: os.release() },
    "экран", { bounds: d.bounds, workArea: d.workArea, scale: d.scaleFactor }, { bar, hasNotch, idle: s });

  const wc = notch.webContents;
  wc.on("console-message", (_e, level, message, line, source) => log("окно:", { level, message, line, source: path.basename(source || "") }));
  wc.on("preload-error", (_e, p, err) => log("ОШИБКА preload", p, err && err.stack));
  wc.on("render-process-gone", (_e, details) => log("ОШИБКА окно упало", details));
  wc.on("did-fail-load", (_e, code, desc) => log("ОШИБКА загрузки окна", code, desc));

  let shown = false;
  const reveal = (why) => {
    if (shown || !notch || notch.isDestroyed()) return;
    shown = true;
    place(s.w, s.h);
    notch.showInactive();
    log("окно показано", why, notch.getBounds(), { visible: notch.isVisible() });
    // при запуске на пару секунд показываемся, чтобы было видно, что Сторож на месте
    setTimeout(() => send({ type: "hello", first: !store.state.settings.greeted }), 900);
    if (!store.state.settings.greeted) { store.state.settings.greeted = true; store.changed(); }
  };
  notch.once("ready-to-show", () => reveal("ready-to-show"));
  // запасной путь: если система не прислала «готово» — показываем сами
  wc.once("did-finish-load", () => setTimeout(() => reveal("did-finish-load"), 1500));
  notch.loadFile(path.join(__dirname, "..", "renderer", "notch.html"));
  notch.on("closed", () => { notch = null; });
}

// Окно могло пропасть (сон, смена мониторов) — возвращаем на место
function keepAlive() {
  if (!notch || notch.isDestroyed()) return createNotch();
  if (!notch.isVisible()) notch.showInactive();
  if (!notch.isAlwaysOnTop()) notch.setAlwaysOnTop(true, "screen-saver");
}

/* ---------------- раскладка ---------------- */

async function processPath(src, { forced = null, source = "drop" } = {}) {
  try {
    if (!fs.existsSync(src)) return;
    let target = src, zip = null;
    // zip: распаковываем, раскладываем содержимое, архив — в Корзину
    if (!forced || forced !== "OTHER") {
      if (S.extOf(src) === ".zip" && (await fsp.stat(src)).isFile()) {
        send({ type: "busy", text: `Распаковываю ${path.basename(src)}…` });
        const inner = await S.unpackZip(src);
        if (inner) { target = inner; zip = src; }
      }
    }
    const plan = await S.plan(target, roots(), forced);
    if (plan.kind === "EMPTY") {
      await shell.trashItem(target);
      return send({ type: "done", text: `Пустая папка «${path.basename(target)}» — в Корзину` });
    }
    const askDownload = source === "downloads" && store.state.settings.downloads === "ask";
    if (plan.ask || askDownload) {
      const id = newId();
      pending.set(id, { plan, zip, source });
      return send({
        type: "ask", id, name: path.basename(zip || src), kind: plan.kind,
        dest: short(path.dirname(plan.dest)), choices: plan.ask, download: source === "downloads",
        installer: plan.installer,
      });
    }
    await execute(plan, zip);
  } catch (e) {
    console.error(e);
    send({ type: "error", text: `${path.basename(src)}: ${e.message}` });
  }
}

async function execute(plan, zip) {
  const dest = await S.move(plan.src, plan.dest);
  if (zip) { try { await shell.trashItem(zip); } catch { /* архив можно удалить и вручную */ } }
  const entry = { id: newId(), from: plan.src, dest, kind: plan.kind, zip, at: Date.now() };
  store.addHistory(entry);
  updateTray();
  send({ type: "done", entry: { ...entry, name: path.basename(dest), where: short(path.dirname(dest)) } });
}

async function decide(id, choice) {
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  if (choice === "trash") {
    try {
      await shell.trashItem(p.plan.src);
      if (p.zip && fs.existsSync(p.zip)) await shell.trashItem(p.zip);
      send({ type: "undone", text: `«${path.basename(p.zip || p.plan.src)}» — в Корзине` });
    } catch (e) { send({ type: "error", text: e.message }); }
    return;
  }
  if (choice === "skip") {
    // «Оставить»: если архив уже распакован — возвращаем как было
    if (p.zip && fs.existsSync(p.plan.src)) await fsp.rm(p.plan.src, { recursive: true, force: true });
    return;
  }
  try {
    const plan = choice && choice !== p.plan.kind ? await S.plan(p.plan.src, roots(), choice) : p.plan;
    await execute(plan, p.zip);
  } catch (e) {
    send({ type: "error", text: e.message });
  }
}

async function undo(id) {
  const h = store.state.history;
  const i = id ? h.findIndex((e) => e.id === id) : 0;
  const e = h[i];
  if (!e) return;
  try {
    if (!fs.existsSync(e.dest)) throw new Error("файла уже нет на новом месте");
    const back = fs.existsSync(e.from) ? await S.unique(e.from) : e.from;
    await S.move(e.dest, back);
    h.splice(i, 1);
    store.changed();
    updateTray();
    send({ type: "undone", text: `Вернул «${path.basename(back)}»` + (e.zip ? " (архив — в Корзине)" : "") });
  } catch (err) {
    send({ type: "error", text: `Не вышло отменить: ${err.message}` });
  }
}

/* ---------------- слежка за Загрузками ---------------- */

function downloadsDir() {
  return app.getPath("downloads");
}

function startWatcher() {
  stopWatcher();
  if (store.state.settings.downloads === "off") return;
  const dir = downloadsDir();
  const seen = new Set();
  try { for (const n of fs.readdirSync(dir)) seen.add(n); } catch (e) {
    send({ type: "error", text: "Нет доступа к Загрузкам — разреши в Настройках → Конфиденциальность → Файлы и папки" });
    return;
  }
  const timers = new Map();
  try {
    watcher = fs.watch(dir, (_ev, name) => {
      if (!name || seen.has(name) || S.isHidden(name) || S.isPartial(name)) return;
      clearTimeout(timers.get(name));
      timers.set(name, setTimeout(() => settle(path.join(dir, name), name, seen, timers), 1500));
    });
  } catch (e) {
    send({ type: "error", text: `Не могу следить за Загрузками: ${e.message}` });
  }
}

// Ждём, пока файл докачается (размер перестанет меняться), и только потом раскладываем
// Раскладываем, только когда размер не меняется 3 проверки подряд (~6 с)
// и рядом нет недокачанного файла с тем же именем.
async function settle(full, name, seen, timers, last = -1, tries = 0, stable = 0) {
  timers.delete(name);
  if (!fs.existsSync(full) || seen.has(name)) return;
  let size;
  try { size = await S.sizeOf(full); } catch { return; }
  const dir = path.dirname(full);
  const stem = name.replace(/\.[^.]+$/, "");
  let busy = false;
  try { busy = fs.readdirSync(dir).some((n) => n !== name && S.isPartial(n) && n.startsWith(stem)); } catch { /* ок */ }
  stable = size === last && size > 0 && !busy ? stable + 1 : 0;
  if (stable < 3 && tries < 600) {
    timers.set(name, setTimeout(() => settle(full, name, seen, timers, size, tries + 1, stable), 2000));
    return;
  }
  seen.add(name);
  processPath(full, { source: "downloads" });
}

function stopWatcher() {
  if (watcher) { watcher.close(); watcher = null; }
}

function setMode(mode) {
  store.state.settings.downloads = mode;
  store.changed();
  startWatcher();
  updateTray();
  send({ type: "mode", mode });
}

/* ---------------- трей ---------------- */

function createTray() {
  let img;
  if (isMac) {
    img = nativeImage.createFromPath(asset("trayTemplate.png"));
    img.setTemplateImage(true);
  } else {
    img = nativeImage.createFromPath(asset("tray.png"));
  }
  tray = new Tray(img);
  tray.setToolTip("Сторож");
  updateTray();
}

function updateTray() {
  if (!tray) return;
  const st = store.state.settings;
  const r = roots();
  const recent = store.state.history.slice(0, 5).map((e) => ({
    label: `${path.basename(e.dest)}  →  ${e.kind}`,
    click: () => shell.showItemInFolder(e.dest),
  }));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Показать чёлку", click: () => send({ type: "peek" }) },
    { type: "separator" },
    { label: "Новые файлы в Загрузках", enabled: false },
    { label: "Спрашивать, куда положить", type: "radio", checked: st.downloads === "ask", click: () => setMode("ask") },
    { label: "Раскладывать самому", type: "radio", checked: st.downloads === "auto", click: () => setMode("auto") },
    { label: "Не следить", type: "radio", checked: st.downloads === "off", click: () => setMode("off") },
    { type: "separator" },
    ...(recent.length ? [{ label: "Последнее", enabled: false }, ...recent,
      { label: "Отменить последнее", click: () => undo() }, { type: "separator" }] : []),
    { label: "Открыть MEDIA", click: () => { fs.mkdirSync(r.media, { recursive: true }); shell.openPath(r.media); } },
    { label: "Открыть PROJECTS", click: () => { fs.mkdirSync(r.projects, { recursive: true }); shell.openPath(r.projects); } },
    { type: "separator" },
    {
      label: "Запускать при входе", type: "checkbox", checked: !!st.openAtLogin,
      click: (item) => { st.openAtLogin = item.checked; store.changed(); applyLogin(); },
    },
    { label: "Открыть журнал", click: () => { log("открыт журнал"); if (logFile) shell.showItemInFolder(logFile); } },
    { label: "Выйти из Сторожа", role: "quit" },
  ]));
}

function applyLogin() {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: !!store.state.settings.openAtLogin, openAsHidden: true });
}

/* ---------------- связь с окном ---------------- */

ipcMain.on("notch:resize", (_e, w, h) => {
  if (!notch) return;
  if (w) log("чёлка раскрывается", { w, h });
  const idle = idleSize();
  place(w || idle.w, h || idle.h);
});

ipcMain.handle("state:get", () => ({
  settings: store.state.settings,
  history: store.state.history.slice(0, 5).map((e) => ({
    ...e, name: path.basename(e.dest), where: short(path.dirname(e.dest)),
  })),
  categories: S.CATEGORIES,
  idle: idleSize(),
  hasNotch: geometry().hasNotch,
  platform: process.platform,
}));

ipcMain.handle("drop", async (_e, paths, kind) => {
  for (const p of paths) await processPath(p, { forced: kind, source: "drop" });
});
ipcMain.handle("decide", (_e, id, choice) => decide(id, choice));
ipcMain.handle("undo", (_e, id) => undo(id));
ipcMain.handle("reveal", (_e, p) => shell.showItemInFolder(p));
ipcMain.handle("mode:set", (_e, mode) => setMode(mode));

/* ---------------- запуск ---------------- */

app.whenReady().then(() => {
  if (isMac && app.dock) app.dock.hide();     // живём в чёлке и трее, без иконки в Доке
  store = new Store(app.getPath("userData"));
  applyLogin();
  createTray();
  createNotch();
  startWatcher();
  screen.on("display-metrics-changed", () => notch && place(current.w, current.h));
  screen.on("display-added", () => notch && place(idleSize().w, idleSize().h));
  screen.on("display-removed", () => notch && place(idleSize().w, idleSize().h));
  setInterval(keepAlive, 5000);
});

app.on("second-instance", () => keepAlive());
app.on("window-all-closed", (e) => e.preventDefault());
app.on("before-quit", () => { stopWatcher(); if (store) store.flush(); });

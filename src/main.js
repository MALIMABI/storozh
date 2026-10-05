/*!
 * Bin
 * © 2026 MALIMABI. Все права защищены. Проприетарное ПО.
 */
// Главный процесс: окно-зона над чёлкой, трей, слежка за Загрузками, история и отмена.
const electron = require("electron");
const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, screen, shell, dialog } = electron;
try { if (electron.crashReporter) electron.crashReporter.start({ uploadToServer: false }); } catch {}
const { execFile } = require("child_process");
const fs = require("fs");
const fsp = fs.promises;
const os = require("os");
const path = require("path");
const S = require("./sorter");
const { Store } = require("./store");
const C = require("./cleanup");
const Prof = require("./professions");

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
      logFile = path.join(dir, "bin.log");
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

// Уровень окна: над строкой меню, но не «заставка» — окна уровня screen-saver macOS
// не считает местом, куда можно бросить файл (файл улетает обратно). Так же стоит NotchDrop.
const TOP = isMac ? ["status", 8] : ["screen-saver"];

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
    title: "Bin",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: false, nodeIntegration: false },
  });
  notch.setAlwaysOnTop(true, ...TOP);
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
    // при запуске на пару секунд показываемся, чтобы было видно, что Bin на месте
    // (до знакомства — без подсказки: её покажем, когда закончится тур)
    setTimeout(() => send({ type: "hello", first: !!store.state.settings.tutorialSeen && !store.state.settings.greeted }), 900);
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
  if (!notch.isAlwaysOnTop()) notch.setAlwaysOnTop(true, ...TOP);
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
        dest: short(path.dirname(plan.dest)), download: source === "downloads",
        // для скачанного медиа — сразу и вариант «Временное» (под рилс, на пару дней)
        choices: plan.ask || (source === "downloads" && ["FOOTAGE", "IMAGES", "SOUND", "MUSIC"].includes(plan.kind) ? [plan.kind, "TEMP"] : null),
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
  const { dest, companions } = await S.moveWithCompanions(plan.src, plan.dest);
  if (zip) { try { await shell.trashItem(zip); } catch { /* архив можно удалить и вручную */ } }
  const entry = { id: newId(), from: plan.src, dest, kind: plan.kind, zip, at: Date.now(), companions };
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
    for (const c of e.companions || []) if (fs.existsSync(c.dest) && !fs.existsSync(c.from)) await S.move(c.dest, c.from);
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


/* ---------------- окно «Уборка» ---------------- */

let cleanWin = null;
let lastScan = null;              // результат последнего осмотра — по нему выполняем действия
let scanning = null;

// Открыты ли сейчас программы, чьи кэши мы чистим (список — из выбранных направлений)
const escRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function runningApps() {
  const apps = S.profile().apps;
  return new Promise((resolve) => {
    const [cmd, args] = process.platform === "win32" ? ["tasklist", ["/fo", "csv", "/nh"]] : ["ps", ["-axo", "command"]];
    execFile(cmd, args, { maxBuffer: 32 * 1024 * 1024, windowsHide: true }, (err, out) => {
      const res = {};
      for (const [app, names] of Object.entries(apps)) {
        const re = process.platform === "win32" ? new RegExp(escRe(names.win), "i")
          : new RegExp(`/${escRe(names.mac)}[^/]*\\.app/Contents/MacOS/`);
        res[app] = !err && re.test(String(out));
      }
      resolve(res);
    });
  });
}

function openCleanup(view) {
  if (cleanWin && !cleanWin.isDestroyed()) {
    if (view) cleanWin.webContents.executeJavaScript(`document.querySelector('[data-view="${view}"]')?.click()`).catch(() => {});
    cleanWin.show();
    cleanWin.focus();
    return;
  }
  const vib = isMac;
  cleanWin = new BrowserWindow({
    width: 960, height: 700, useContentSize: true, minWidth: 720, minHeight: 520, show: false, title: "Bin — Уборка",
    ...(isMac
      ? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 18, y: 18 }, backgroundColor: "#1e1e20" }
      : { backgroundColor: "#1c1c1e" }),
    webPreferences: { preload: path.join(__dirname, "cleanup-preload.js"), contextIsolation: true, sandbox: false, nodeIntegration: false },
  });
  fitWindow(cleanWin);
  cleanWin.pendingView = view || null;
  const wc = cleanWin.webContents;
  wc.on("console-message", (_e, level, message, line, source) => { if (level >= 2) log("уборка:", { level, message, line, source: path.basename(source || "") }); });
  wc.on("render-process-gone", (_e, d) => log("ОШИБКА окно уборки упало", d));
  cleanWin.loadFile(path.join(__dirname, "..", "renderer", "cleanup.html"));
  cleanWin.once("ready-to-show", () => {
    cleanWin.show();
    bringToFront(cleanWin);
  });
  cleanWin.on("closed", () => {
    cleanWin = null;
  });
}

function progress(text) {
  if (cleanWin && !cleanWin.isDestroyed()) cleanWin.webContents.send("clean:progress", text);
}

ipcMain.handle("clean:info", () => {
  const v = cleanWin && cleanWin.pendingView;
  if (cleanWin) cleanWin.pendingView = null;
  return { platform: process.platform, vibrancy: false, home: os.homedir(), view: v };
});

const tempDays = () => store.state.settings.tempDays || 14;
ipcMain.handle("clean:tempDays", (_e, d) => { store.state.settings.tempDays = [3, 7, 14, 30].includes(d) ? d : 14; store.changed(); });

// Осмотр — в отдельном процессе (utilityProcess). Падение там не роняет Bin.
let lastPhase = "";
function scanProgress(text) {
  progress(text);
  const phase = text.replace(/[\d/%]+.*$/, "").trim();
  if (phase && phase !== lastPhase) { lastPhase = phase; log("осмотр:", text); }
}
// Какие внешние диски и папки смотреть в Уборке (выбор сохраняется)
const scanDisks = () => (store.state.settings.scanDisks || []).filter((d) => typeof d === "string");
function disksInfo() {
  const sel = new Set(scanDisks());
  const list = C.listDisks().map((d) => ({ ...d, on: sel.has(d.path), mounted: true }));
  for (const p of sel) {
    if (list.some((d) => d.path === p)) continue;
    const mounted = fs.existsSync(p);
    list.push({ path: p, name: path.basename(p.replace(/[\\/]+$/, "")) || p, on: true, mounted, folder: true });
  }
  return list;
}
ipcMain.handle("clean:disks", () => disksInfo());
ipcMain.handle("clean:setDisk", (_e, p, on) => {
  const cur = new Set(scanDisks());
  on ? cur.add(p) : cur.delete(p);
  store.state.settings.scanDisks = [...cur];
  store.changed();
  return disksInfo();
});
ipcMain.handle("clean:addFolder", async () => {
  const pick = await dialog.showOpenDialog(cleanWin, {
    title: "Какую папку или диск смотреть?", buttonLabel: "Смотреть",
    properties: ["openDirectory"],
  });
  if (pick.canceled || !pick.filePaths[0]) return { cancelled: true, list: disksInfo() };
  const cur = new Set(scanDisks());
  cur.add(pick.filePaths[0]);
  store.state.settings.scanDisks = [...cur];
  store.changed();
  return { list: disksInfo() };
});

function runScan(mediaRoot) {
  const up = electron.utilityProcess;
  const disks = scanDisks().filter((d) => fs.existsSync(d));
  if (!up) return C.scan({ onProgress: scanProgress, mediaRoot, disks, tempDays: tempDays() });
  return new Promise((resolve, reject) => {
    let finished = false;
    const child = up.fork(path.join(__dirname, "scan-worker.js"), [], { serviceName: "Bin — осмотр", stdio: "ignore" });
    child.on("message", (m) => {
      if (m.type === "progress") scanProgress(m.text);
      else if (m.type === "done") { finished = true; resolve(m.data); child.kill(); }
      else if (m.type === "error") { finished = true; log("ОШИБКА осмотра", m.message); reject(new Error(m.message.split("\n")[0])); child.kill(); }
    });
    child.on("exit", (code) => {
      if (finished) return;
      log("ОШИБКА осмотр упал", { code, phase: lastPhase });
      reject(new Error(`осмотр прервался на шаге «${lastPhase || "старт"}» — подробности в журнале`));
    });
    child.postMessage({ professions: S.profile().ids, mediaRoot, disks, tempDays: tempDays() });
  });
}

/* ---------- проверка одной папки ---------- */

let lastInspect = null;
const under = (p, d) => p === d || p.startsWith(d.replace(/[\\/]+$/, "") + path.sep);
function runInspect(dir, olderDays) {
  const extraRefs = lastScan && lastScan.refs ? lastScan.refs.paths : [];
  const up = electron.utilityProcess;
  if (!up) return C.inspectFolder(dir, { olderDays, extraRefs, onProgress: scanProgress });
  return new Promise((resolve, reject) => {
    let finished = false;
    const child = up.fork(path.join(__dirname, "scan-worker.js"), [], { serviceName: "Bin — проверка папки", stdio: "ignore" });
    child.on("message", (m) => {
      if (m.type === "progress") scanProgress(m.text);
      else if (m.type === "done") { finished = true; resolve(m.data); child.kill(); }
      else if (m.type === "error") { finished = true; log("ОШИБКА проверки папки", m.message); reject(new Error(m.message.split("\n")[0])); child.kill(); }
    });
    child.on("exit", () => { if (!finished) reject(new Error("проверка прервалась — подробности в журнале")); });
    child.postMessage({ mode: "inspect", professions: S.profile().ids, dir, olderDays, extraRefs });
  });
}
ipcMain.handle("clean:pickFolder", async () => {
  const pick = await dialog.showOpenDialog(cleanWin, {
    title: "Какую папку проверить?", buttonLabel: "Проверить", properties: ["openDirectory"],
  });
  return pick.canceled || !pick.filePaths[0] ? null : pick.filePaths[0];
});
ipcMain.handle("clean:inspect", async (_e, dir, olderDays) => {
  if (!dir || !fs.existsSync(dir)) return { error: "папка не найдена — диск отключён?" };
  const days = [90, 180, 365, 730].includes(olderDays) ? olderDays : 180;
  store.state.settings.inspectDays = days;
  const recent = [dir, ...(store.state.settings.inspectRecent || []).filter((d) => d !== dir)].slice(0, 5);
  store.state.settings.inspectRecent = recent;
  store.changed();
  try {
    // общий осмотр знает, какие файлы нужны проектам на всём Маке — дождёмся его
    if (scanning) { progress("Жду общий осмотр…"); await scanning.catch(() => {}); }
    const t0 = Date.now();
    const data = await runInspect(dir, days);
    lastInspect = data;
    log("проверка папки", { ms: Date.now() - t0, groups: data.groups.map((g) => [g.id, g.items.length, g.size]) });
    return { data, running: await runningApps() };
  } catch (e) { return { error: e.message }; }
});
ipcMain.handle("clean:inspectInfo", () => ({
  recent: (store.state.settings.inspectRecent || []).map((d) => ({ path: d, mounted: fs.existsSync(d) })),
  days: store.state.settings.inspectDays || 180,
}));
// В Корзину — только то, что было в последней проверке; дубли сверяем побайтово
ipcMain.handle("clean:inspectTrash", async (_e, paths) => {
  if (!lastInspect) return { error: "сначала нужна проверка" };
  const byPath = new Map(lastInspect.groups.flatMap((g) => g.items.map((i) => [i.path, { ...i, group: g.id }])));
  let freed = 0, trashed = 0, skipped = 0, i = 0;
  for (const p of paths) {
    const it = byPath.get(p);
    if (!it || !fs.existsSync(p) || !under(p, lastInspect.dir)) { skipped++; continue; }
    if (++i % 25 === 0) progress(`В Корзину: ${i}/${paths.length}`);
    try {
      if (it.keep) {
        progress(`Сверяю ${path.basename(p)}…`);
        if (!fs.existsSync(it.keep) || !(await C.sameContent(it.keep, p))) { skipped++; continue; }
      }
      const size = await S.sizeOf(p).catch(() => it.size || 0);
      await shell.trashItem(p);
      freed += size; trashed++;
    } catch (e) { log("ОШИБКА проверки папки: удаление", p, e.message); skipped++; }
  }
  log("проверка папки: в Корзину", { trashed, freed, skipped });
  return { trashed, freed, skipped };
});

ipcMain.handle("clean:scan", async () => {
  if (!scanning) {
    scanning = (async () => {
      const r = roots();
      const t0 = Date.now();
      const data = await runScan(r.media);
      log("осмотр", { ms: Date.now() - t0, disks: (data.disks || []).length, clean: data.clean.map((c) => [c.id, c.size]), tidy: data.tidy.length, projects: data.projects.length });
      lastScan = data;
      store.state.settings.lastScan = { at: data.at, size: data.clean.reduce((s, c) => s + c.size, 0) };
      store.changed();
      return data;
    })().finally(() => { scanning = null; });
  }
  const data = await scanning;
  return { data, running: await runningApps(), home: os.homedir() };
});

ipcMain.handle("clean:trash", async (_e, ids) => {
  if (!lastScan) return { error: "сначала нужен осмотр" };
  const running = await runningApps();
  let freed = 0, skipped = 0;
  try {
    for (const id of ids) {
      const c = lastScan.clean.find((x) => x.id === id);
      if (!c || (c.app && running[c.app])) continue;
      if (c.id === "dups") {
        for (const g of c.groups) {
          if (!fs.existsSync(g.keep)) { skipped += g.extra.length; continue; }
          for (const x of g.extra) {
            progress(`Сверяю ${path.basename(x)}…`);
            if (fs.existsSync(x) && await C.sameContent(g.keep, x)) { await shell.trashItem(x); freed += g.size; }
            else skipped++;
          }
        }
        continue;
      }
      let i = 0;
      for (const p of c.paths) {
        if (++i % 25 === 0) progress(`${c.label}: ${i}/${c.paths.length}`);
        if (!fs.existsSync(p)) continue;
        const size = await S.sizeOf(p).catch(() => 0);
        await shell.trashItem(p);
        freed += size;
      }
    }
  } catch (e) {
    log("ОШИБКА чистки", e.stack);
    return { freed, skipped, error: e.message };
  }
  log("чистка", { ids, freed, skipped });
  return { freed, skipped };
});

ipcMain.handle("clean:tidy", async (_e, list) => {
  if (!lastScan) return { error: "сначала нужен осмотр" };
  const batch = newId();
  let moved = 0, failed = 0, trashed = 0;
  for (const { src, kind } of list) {
    const item = lastScan.tidy.find((i) => i.src === src);
    if (!item || item.skip || !fs.existsSync(src)) { failed++; continue; }
    try {
      progress(`Раскладываю ${item.name}…`);
      if (item.empty || kind === "TRASH") { await shell.trashItem(src); trashed++; continue; }
      const base = item.sortKind || item.kind;
      // на внешнем диске раскладываем в MEDIA того же диска
      const plan = await S.plan(src, item.roots || roots(), kind !== base ? kind : null);
      const { dest, companions } = await S.moveWithCompanions(src, plan.dest);
      store.addHistory({ id: newId(), batch, from: src, dest, kind: plan.kind, at: Date.now(), companions });
      moved++;
    } catch (e) {
      log("ОШИБКА разбора", src, e.message);
      failed++;
    }
  }
  updateTray();
  log("разбор", { moved, trashed, failed });
  return { batch, moved, trashed, failed };
});

ipcMain.handle("clean:undoBatch", async (_e, batch) => {
  const h = store.state.history;
  let back = 0;
  for (const e of h.filter((x) => x.batch === batch)) {
    try {
      if (!fs.existsSync(e.dest)) continue;
      await S.move(e.dest, fs.existsSync(e.from) ? await S.unique(e.from) : e.from);
      for (const c of e.companions || []) if (fs.existsSync(c.dest) && !fs.existsSync(c.from)) await S.move(c.dest, c.from);
      h.splice(h.indexOf(e), 1);
      back++;
    } catch (err) { log("ОШИБКА отмены", err.message); }
  }
  store.changed();
  updateTray();
  return { back };
});

// Удалить проекты целиком (в Корзину) — с подтверждением
ipcMain.handle("clean:trashProjects", async (_e, roots) => {
  if (!lastScan) return { error: "сначала нужен осмотр" };
  const list = roots.map((r) => lastScan.projects.find((p) => p.path === r)).filter(Boolean);
  if (!list.length) return { trashed: 0 };
  const size = list.reduce((s, p) => s + p.total, 0);
  const active = list.filter((p) => p.status === "active");
  const shared = list.filter((p) => p.usedBy && p.usedBy.length);
  const names = list.slice(0, 6).map((p) => "• " + p.name).join("\n") + (list.length > 6 ? `\n…и ещё ${list.length - 6}` : "");
  const warn = [
    active.length ? `В работе: ${active.map((p) => p.name).join(", ")}.` : "",
    shared.length ? `Файлы из ${shared.map((p) => `«${p.name}»`).join(", ")} используются в других проектах — они уйдут в офлайн.` : "",
  ].filter(Boolean).join("\n");
  const ok = await dialog.showMessageBox(cleanWin, {
    type: warn ? "warning" : "question",
    buttons: [`В Корзину (${C.human(size)})`, "Отмена"], defaultId: warn ? 1 : 0, cancelId: 1,
    message: list.length === 1 ? `Удалить проект «${list[0].name}»?` : `Удалить проекты: ${list.length}?`,
    detail: `${names}\n\nПапки целиком уйдут в Корзину — пока она не очищена, всё можно вернуть.${warn ? "\n\n" + warn : ""}`,
  });
  if (ok.response !== 0) return { cancelled: true };
  let trashed = 0, freed = 0;
  const failed = [];
  for (const p of list) {
    try { await shell.trashItem(p.path); trashed++; freed += p.total; }
    catch (e) { failed.push(p.name); log("ОШИБКА удаления проекта", p.path, e.message); }
  }
  log("проекты в Корзину", { trashed, freed, failed: failed.length });
  return { trashed, freed, failed };
});

ipcMain.handle("clean:archive", async (_e, root) => {
  const pick = await dialog.showOpenDialog(cleanWin, {
    title: "Куда сложить архив?", buttonLabel: "Архивировать сюда",
    properties: ["openDirectory", "createDirectory"],
  });
  if (pick.canceled || !pick.filePaths[0]) return { cancelled: true };
  const destRoot = pick.filePaths[0];
  if (S.sameDisk && S.sameDisk(root, destRoot)) {
    const ok = await dialog.showMessageBox(cleanWin, {
      type: "warning", buttons: ["Всё равно архивировать", "Отмена"], defaultId: 1, cancelId: 1,
      message: "Это тот же диск", detail: "Архив на тот же диск место не освободит. Лучше выбрать внешний диск.",
    });
    if (ok.response !== 0) return { cancelled: true };
  }
  try {
    const r = await C.archiveProject(root, path.join(destRoot, "Архив проектов"), progress);
    await shell.trashItem(root);
    log("архив", { root, dest: r.dest, total: r.total });
    return r;
  } catch (e) {
    log("ОШИБКА архива", root, e.message);
    return { error: e.message };
  }
});

/* ---------------- «Чем занимаешься?» ---------------- */

// Без иконки в Доке живём за счёт LSUIElement; Док не дёргаем — переключение show/hide роняло Bin на свежих macOS.
function bringToFront(win) {
  try { if (isMac) app.focus({ steal: true }); win.focus(); } catch (e) { log("focus", e.message); }
}

// Окна на Windows: без строки меню (File, Edit…) и без отступа под «светофор» Мака —
// иначе содержимое не влезает и нижние кнопки уезжают за край.
const WIN_CSS = ".wrap{padding-top:24px!important}.drag{display:none!important}";
function fitWindow(win) {
  if (isMac) return;
  win.removeMenu();
  win.webContents.on("did-finish-load", () => win.webContents.insertCSS(WIN_CSS).catch(() => {}));
}

let setupWin = null;
function openSetup() {
  if (setupWin && !setupWin.isDestroyed()) { setupWin.show(); setupWin.focus(); return; }
  setupWin = new BrowserWindow({
    width: 760, height: 540, useContentSize: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    show: false, title: "Bin — Чем занимаешься?",
    ...(isMac
      ? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 18, y: 18 }, backgroundColor: "#1e1e20" }
      : { backgroundColor: "#1c1c1e" }),
    webPreferences: { preload: path.join(__dirname, "cleanup-preload.js"), contextIsolation: true, sandbox: false, nodeIntegration: false },
  });
  fitWindow(setupWin);
  setupWin.webContents.on("console-message", (_e, level, message, line, source) => { if (level >= 2) log("настройка:", { message, line, source: path.basename(source || "") }); });
  setupWin.loadFile(path.join(__dirname, "..", "renderer", "setup.html"));
  setupWin.once("ready-to-show", () => { setupWin.show(); bringToFront(setupWin); });
  setupWin.on("closed", () => { setupWin = null; });
}

/* ---------------- знакомство с Bin ---------------- */
// При первом запуске: привет → чем занимаешься → главные функции. Потом — из меню «Как пользоваться Bin».

let tourWin = null, tourWithProf = false;
function openTour({ withProfessions = false } = {}) {
  if (tourWin && !tourWin.isDestroyed()) { tourWin.show(); tourWin.focus(); return; }
  tourWithProf = withProfessions;
  tourWin = new BrowserWindow({
    width: 780, height: 560, useContentSize: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    show: false, title: "Знакомство с Bin",
    ...(isMac ? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 18, y: 18 }, backgroundColor: "#1e1e20" } : { backgroundColor: "#1c1c1e" }),
    webPreferences: { preload: path.join(__dirname, "tour-preload.js"), contextIsolation: true, sandbox: false, nodeIntegration: false },
  });
  fitWindow(tourWin);
  tourWin.webContents.on("console-message", (_e, level, message, line, source) => { if (level >= 2) log("знакомство:", { message, line, source: path.basename(source || "") }); });
  tourWin.loadFile(path.join(__dirname, "..", "renderer", "tour.html"));
  tourWin.once("ready-to-show", () => { tourWin.show(); bringToFront(tourWin); });
  tourWin.on("closed", () => {
    tourWin = null;
    finishTour(false);
  });
}
function finishTour(done) {
  const st = store.state.settings;
  if (!st.professions) applyProfessions(S.profile().ids);     // закрыл, не выбрав, — остаёмся на «Видео», больше не спрашиваем
  if (!st.tutorialSeen) {
    st.tutorialSeen = true;
    store.changed();
    log("знакомство", done ? "пройдено" : "закрыто");
    setTimeout(() => send({ type: "hello", first: true }), 600);
  }
}
ipcMain.handle("tour:info", () => ({
  withProfessions: tourWithProf,
  all: Prof.PROFESSIONS.map((p) => ({ id: p.id, name: p.name, desc: p.desc, example: p.example })),
  chosen: store.state.settings.professions || S.profile().ids,
  categories: S.categories(),
  tempDays: tempDays(),
  platform: process.platform,
}));
ipcMain.handle("tour:prof", (_e, ids) => { applyProfessions(ids); log("направления", S.profile().ids); return S.categories(); });
ipcMain.handle("tour:done", () => { finishTour(true); if (tourWin && !tourWin.isDestroyed()) tourWin.close(); });
ipcMain.handle("tour:cleanup", () => openCleanup());

function applyProfessions(ids) {
  S.setProfessions(ids);
  store.state.settings.professions = S.profile().ids;
  store.changed();
  send({ type: "profile", categories: S.categories() });
  updateTray();
}

ipcMain.handle("prof:get", () => ({
  all: Prof.PROFESSIONS.map((p) => ({
    id: p.id, name: p.name, desc: p.desc, example: p.example,
    caches: p.caches().map(([label]) => label), projects: [...new Set(Object.values(p.projects || {}))],
  })),
  chosen: store.state.settings.professions || null,
  vibrancy: false, platform: process.platform,
}));
ipcMain.handle("prof:set", (_e, ids) => {
  applyProfessions(ids);
  log("направления", S.profile().ids);
  if (setupWin && !setupWin.isDestroyed()) setupWin.close();
  return S.profile().ids;
});

/* ---------------- напоминание раз в неделю ---------------- */

async function maybeRemind() {
  const st = store.state.settings;
  const now = Date.now();
  if (st.lastRemind && now - st.lastRemind < 3 * 86400000) return;
  // быстро: только кэши программ, без полного осмотра
  let size = 0;
  for (const [, dir] of C.globalCaches()) size += await S.sizeOf(dir).catch(() => 0);
  st.lastRemind = now;
  store.changed();
  const old = await C.expiredTemp(roots().media, tempDays()).catch(() => ({ count: 0, size: 0 }));
  const parts = [];
  if (size > 2 * 1024 ** 3) parts.push(`кэш — ${C.human(size)}`);
  if (old.count >= 5 || old.size > 300 * 1024 ** 2) parts.push(`временное отлежалось — ${old.count} шт., ${C.human(old.size)}`);
  if (parts.length) send({ type: "remind", text: parts.join(", ").replace(/^./, (c) => c.toUpperCase()), size });
}

/* ---------------- полка ---------------- */
// Полка — как буфер для файлов: бросил в чёлку «подержать», потом вытащил куда надо
// (в Premiere, в другую папку, в Telegram). Файлы не двигаем — помним только путь.

const SHELF_MAX = 30;
const thumbs = new Map();
function shelfList() {
  const all = store.state.shelf || [];
  const alive = all.filter((i) => fs.existsSync(i.path));
  if (alive.length !== all.length) { store.state.shelf = alive; store.changed(); }
  return alive;
}
const VIDEO_RE = /\.(mov|mp4|m4v|mxf|avi|mkv|mts|webm|braw|r3d)$/i;
const PREVIEW_RE = /\.(jpe?g|png|heic|heif|tiff?|gif|webp|psd|pdf|cr3|cr2|nef|arw|dng|mov|mp4|m4v|mxf|avi|mkv|mts|webm)$/i;
// Превью через Quick Look (qlmanage) — как в Finder; понимает ProRes, HEVC и прочее видео,
// на котором createThumbnailFromPath часто отдаёт пустую картинку
function quickLookThumb(p) {
  return new Promise((resolve) => {
    const dir = path.join(os.tmpdir(), "Bin-thumbs", String(Date.now()) + Math.random().toString(36).slice(2, 6));
    fs.mkdirSync(dir, { recursive: true });
    execFile("qlmanage", ["-t", "-s", "240", "-o", dir, p], { timeout: 8000 }, () => {
      let url = "";
      try {
        const png = fs.readdirSync(dir).find((n) => n.endsWith(".png"));
        if (png) { const im = nativeImage.createFromPath(path.join(dir, png)); if (!im.isEmpty()) url = im.resize({ height: 120 }).toDataURL(); }
      } catch { /* нет превью */ }
      fs.rm(dir, { recursive: true, force: true }, () => {});
      resolve(url);
    });
  });
}
async function thumbOf(p) {
  let key = p;
  try { key = p + ":" + fs.statSync(p).mtimeMs; } catch { /* ок */ }
  if (thumbs.has(key)) return thumbs.get(key);
  let url = "";
  if (PREVIEW_RE.test(p)) {
    if (isMac && VIDEO_RE.test(p)) url = await quickLookThumb(p);
    if (!url) {
      try {
        const im = await nativeImage.createThumbnailFromPath(p, { width: 160, height: 120 });
        if (im && !im.isEmpty()) url = im.toDataURL();
      } catch { /* превью нет — возьмём значок */ }
    }
    if (!url && isMac) url = await quickLookThumb(p);
  }
  if (!url) { try { url = (await app.getFileIcon(p, { size: "large" })).toDataURL(); } catch { /* без значка */ } }
  thumbs.set(key, url);
  return url;
}
function shelfChanged() { store.changed(); send({ type: "shelf" }); updateTray(); }

ipcMain.handle("shelf:get", async () => Promise.all(shelfList().map(async (i) => ({
  path: i.path, name: path.basename(i.path), icon: await thumbOf(i.path), video: VIDEO_RE.test(i.path),
}))));
ipcMain.handle("shelf:add", (_e, paths) => {
  const shelf = store.state.shelf || (store.state.shelf = []);
  for (const p of paths) {
    if (!fs.existsSync(p)) continue;
    const at = shelf.findIndex((i) => i.path === p);
    if (at >= 0) shelf.splice(at, 1);
    shelf.unshift({ path: p, at: Date.now() });
  }
  shelf.length = Math.min(shelf.length, SHELF_MAX);
  log("на полку", { n: paths.length, всего: shelf.length });
  shelfChanged();
});
ipcMain.handle("shelf:remove", (_e, p) => {
  store.state.shelf = (store.state.shelf || []).filter((i) => i.path !== p);
  for (const k of [...thumbs.keys()]) if (k === p || k.startsWith(p + ":")) thumbs.delete(k);
  shelfChanged();
});
ipcMain.handle("recent:hide", (_e, on) => { store.state.settings.hideRecent = !!on; store.changed(); });
ipcMain.handle("shelf:clear", () => { store.state.shelf = []; thumbs.clear(); shelfChanged(); });
// вытаскиваем файлы с полки: настоящее системное перетаскивание
ipcMain.on("shelf:drag", (e, paths) => {
  const files = (paths || []).filter((p) => fs.existsSync(p));
  if (!files.length) return;
  let icon = null;
  try {
    const url = [...thumbs].find(([k]) => k === files[0] || k.startsWith(files[0] + ":"))?.[1];
    if (url) icon = nativeImage.createFromDataURL(url).resize({ width: 64 });
  } catch { /* ниже запасной значок */ }
  if (!icon || icon.isEmpty()) icon = nativeImage.createFromPath(asset(isMac ? "trayTemplate@2x.png" : "tray.png"));
  try { e.sender.startDrag({ file: files[0], files, icon }); }
  catch (err) { log("ОШИБКА перетаскивания с полки", err.message); }
  e.sender.send("event", { type: "dragout-done" });
});

/* ---------------- «О Bin» и отчёт о проблеме ---------------- */

const PKG = require("../package.json");
const SUPPORT_TG = ((PKG.binSupport || {}).telegram || "").replace(/^@/, "");
let aboutWin = null;
function openAbout() {
  if (aboutWin && !aboutWin.isDestroyed()) { aboutWin.show(); aboutWin.focus(); return; }
  aboutWin = new BrowserWindow({
    width: 560, height: 520, useContentSize: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    show: false, title: "О Bin",
    ...(isMac ? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 16, y: 16 }, backgroundColor: "#1e1e20" } : { backgroundColor: "#1c1c1e" }),
    webPreferences: { preload: path.join(__dirname, "about-preload.js"), contextIsolation: true, sandbox: false, nodeIntegration: false },
  });
  fitWindow(aboutWin);
  aboutWin.webContents.on("console-message", (_e, level, message) => { if (level >= 2) log("о программе:", message); });
  aboutWin.loadFile(path.join(__dirname, "..", "renderer", "about.html"));
  aboutWin.once("ready-to-show", () => { aboutWin.show(); bringToFront(aboutWin); });
  aboutWin.on("closed", () => { aboutWin = null; });
}

const tilde = (t) => String(t).split(os.homedir()).join("~");
async function buildReport(text) {
  const st = store.state.settings;
  const lines = [
    "Bin — отчёт о проблеме",
    `Когда: ${new Date().toLocaleString("ru-RU")}`,
    `Версия: ${app.getVersion()} · Electron ${process.versions.electron}`,
    `Система: ${process.platform} ${process.getSystemVersion ? process.getSystemVersion() : os.release()} · ${process.arch}`,
    `Направления: ${S.profile().ids.join(", ")} · Загрузки: ${st.downloads}`,
    "",
    "— Что случилось —",
    (text || "").trim() || "(не описано)",
    "",
  ];
  // падения за неделю — отчёты macOS
  if (isMac) {
    const dir = path.join(os.homedir(), "Library", "Logs", "DiagnosticReports");
    try {
      const crashes = (await fsp.readdir(dir)).filter((n) => /^Bin/i.test(n))
        .map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs })).filter((c) => Date.now() - c.t < 7 * 86400000)
        .sort((a, b) => b.t - a.t);
      lines.push(`— Падения за неделю: ${crashes.length} —`);
      if (crashes[0]) lines.push((await fsp.readFile(path.join(dir, crashes[0].n), "utf8")).split("\n").slice(0, 80).join("\n"));
      lines.push("");
    } catch { /* нет доступа — не страшно */ }
  }
  lines.push("— Журнал (последнее) —");
  try { lines.push((await fsp.readFile(logFile, "utf8")).split("\n").slice(-400).join("\n")); } catch { lines.push("(журнала нет)"); }
  return tilde(lines.join("\n"));
}

ipcMain.handle("about:info", () => ({ version: app.getVersion(), platform: isMac ? "macOS" : "Windows", telegram: SUPPORT_TG }));
ipcMain.handle("about:checkUpdate", () => checkUpdate({ manual: true }));
ipcMain.handle("about:page", () => shell.openExternal(`https://github.com/${U.REPO}`));
ipcMain.handle("about:log", () => { if (logFile) shell.showItemInFolder(logFile); });
ipcMain.handle("about:report", async (_e, text) => {
  try {
    const stamp = new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", "-");
    const name = `Bin — отчёт ${stamp}.txt`;
    const file = path.join(app.getPath("desktop"), name);
    await fsp.writeFile(file, await buildReport(text));
    log("отчёт о проблеме сохранён");
    shell.showItemInFolder(file);
    if (SUPPORT_TG) setTimeout(() => shell.openExternal(`https://t.me/${SUPPORT_TG}`), 600);
    return { name };
  } catch (e) {
    log("ОШИБКА отчёта", e.message);
    return { error: e.message };
  }
});

/* ---------------- обновления ---------------- */

const U = require("./updater");
let update = null;          // { version, notes, url, … } — если есть новее
let updating = false;

async function checkUpdate({ manual = false } = {}) {
  if (updating) return;
  if (!app.isPackaged && !process.env.BIN_UPDATE_TEST) {
    if (manual) send({ type: "undone", text: "Обновления проверяются только в собранном Bin" });
    return;
  }
  try {
    const fetchImpl = electron.net && electron.net.fetch ? electron.net.fetch.bind(electron.net) : fetch;
    update = await U.check(fetchImpl, app.getVersion());
    updateTray();
    const st = store.state.settings;
    if (!update) { if (manual) send({ type: "undone", text: `У тебя последняя версия — ${app.getVersion()}` }); return; }
    log("есть обновление", { version: update.version });
    const snoozed = st.updateSnooze && st.updateSnooze.version === update.version && Date.now() < st.updateSnooze.until;
    if (manual || !snoozed) send({ type: "update", version: update.version, notes: update.notes, current: app.getVersion() });
  } catch (e) {
    log("ОШИБКА проверки обновлений", e.message);
    if (manual) send({ type: "error", text: `Не смог проверить обновления: ${e.message}` });
  }
}

async function installUpdate() {
  if (!update || updating) return;
  updating = true;
  const info = update;
  try {
    let appPath = null;
    if (isMac) {
      appPath = U.currentAppPath();
      const why = U.canReplace(appPath);
      if (why) throw new Error(why);
    }
    const fetchImpl = electron.net && electron.net.fetch ? electron.net.fetch.bind(electron.net) : fetch;
    send({ type: "busy", text: `Скачиваю Bin ${info.version}…` });
    const file = await U.download(fetchImpl, info, (pct) => send({ type: "busy", text: `Скачиваю Bin ${info.version} — ${pct}%` }));
    log("обновление скачано", { file: path.basename(file) });
    send({ type: "busy", text: "Ставлю обновление — Bin перезапустится" });
    if (isMac) {
      const job = await U.prepareMac(file, appPath);
      U.launch("/bin/bash", [job.script, ...job.args, path.join(app.getPath("logs"), "bin.log")]);
    } else {
      U.launch(file, []);
    }
    setTimeout(() => app.quit(), 600);
  } catch (e) {
    updating = false;
    log("ОШИБКА обновления", e.message);
    send({ type: "error", text: `Обновление не встало: ${e.message}` });
  }
}

function snoozeUpdate() {
  if (!update) return;
  store.state.settings.updateSnooze = { version: update.version, until: Date.now() + 86400000 };
  store.changed();
}

ipcMain.handle("update:install", () => installUpdate());
ipcMain.handle("update:later", () => snoozeUpdate());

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
  tray.setToolTip("Bin");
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
    ...(update ? [{ label: `Обновить до ${update.version}…`, click: () => installUpdate() }, { type: "separator" }] : []),
    { label: "Уборка…", click: () => openCleanup() },
    { label: `Направления: ${S.profile().ids.map((id) => Prof.byId(id).name).join(", ")}…`, click: () => openSetup() },
    { label: (store.state.shelf || []).length ? `Показать чёлку · на полке ${(store.state.shelf || []).length}` : "Показать чёлку", click: () => send({ type: "peek" }) },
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
    { label: "Как пользоваться Bin", click: () => openTour() },
    { label: "О Bin и сообщить о проблеме…", click: () => openAbout() },
    { label: "Открыть журнал", click: () => { log("открыт журнал"); if (logFile) shell.showItemInFolder(logFile); } },
    { label: `Проверить обновления (сейчас ${app.getVersion()})`, click: () => checkUpdate({ manual: true }) },
    { label: "Выйти из Bin", role: "quit" },
  ]));
}

function applyLogin() {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: !!store.state.settings.openAtLogin, openAsHidden: true });
}

/* ---------------- связь с окном ---------------- */

ipcMain.on("notch:dragging", (_e, on) => log("перетаскивание", on ? "началось" : "кончилось"));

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
  categories: S.categories(),
  idle: idleSize(),
  hasNotch: geometry().hasNotch,
  platform: process.platform,
}));

ipcMain.handle("drop", async (_e, paths, kind) => {
  log("брошено в чёлку", { n: paths.length, kind: kind || "сам", first: path.basename(paths[0] || "") });
  for (const p of paths) await processPath(p, { forced: kind, source: "drop" });
});
ipcMain.handle("decide", (_e, id, choice) => decide(id, choice));
ipcMain.handle("undo", (_e, id) => undo(id));
ipcMain.handle("reveal", (_e, p) => shell.showItemInFolder(p));
ipcMain.handle("mode:set", (_e, mode) => setMode(mode));
ipcMain.handle("cleanup:open", (_e, view) => openCleanup(view));

/* ---------------- запуск ---------------- */

app.whenReady().then(() => {
  log("запуск", { version: app.getVersion(), electron: process.versions.electron, os: process.getSystemVersion ? process.getSystemVersion() : "" });
  store = new Store(app.getPath("userData"));
  S.setProfessions(store.state.settings.professions || ["video"]);
  applyLogin();
  createTray();
  createNotch();
  startWatcher();
  // первый запуск — знакомство с выбором направлений; у тех, кто уже пользуется, — только функции
  const firstRun = !store.state.settings.professions;
  if (firstRun || !store.state.settings.tutorialSeen) {
    setTimeout(() => { try { openTour({ withProfessions: firstRun }); } catch (e) { log("ОШИБКА окно знакомства", e.stack); } }, firstRun ? 2500 : 4000);
  }   // первый запуск — спросим, чем занимаешься
  screen.on("display-metrics-changed", () => notch && place(current.w, current.h));
  screen.on("display-added", () => notch && place(idleSize().w, idleSize().h));
  screen.on("display-removed", () => notch && place(idleSize().w, idleSize().h));
  setInterval(keepAlive, 5000);
  setTimeout(() => maybeRemind().catch((e) => log("ОШИБКА напоминания", e.message)), 60000);
  setInterval(() => maybeRemind().catch(() => {}), 6 * 3600000);
  setTimeout(() => checkUpdate(), 20000);
  setInterval(() => checkUpdate(), 4 * 3600000);
});

app.on("second-instance", () => keepAlive());
app.on("window-all-closed", (e) => e.preventDefault());
app.on("before-quit", () => { stopWatcher(); if (store) store.flush(); });

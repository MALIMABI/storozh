// Прогон главного процесса без Electron: node test/main.smoke.js
// Electron подменяется заглушкой, всё остальное — настоящий код приложения.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "storozh-main-"));
const HOME = path.join(tmp, "home");
const dirs = { desktop: path.join(HOME, "Desktop"), downloads: path.join(HOME, "Downloads"), userData: path.join(tmp, "data"), logs: path.join(tmp, "logs") };
fs.mkdirSync(dirs.downloads, { recursive: true });
fs.mkdirSync(path.join(HOME, ".Trash"), { recursive: true });
process.env.HOME = HOME;                       // os.homedir() → наш временный дом
process.env.USERPROFILE = HOME;                // то же для Windows
process.env.APPDATA = path.join(HOME, "AppData", "Roaming");
process.env.LOCALAPPDATA = path.join(HOME, "AppData", "Local");

let ready = false;
const events = [];
const handlers = {};
const bounds = [];
const fakeElectron = {
  app: {
    requestSingleInstanceLock: () => true,
    whenReady: () => new Promise((r) => setTimeout(() => { ready = true; r(); }, 50)),
    getPath: (n) => dirs[n],
    isPackaged: false,
    getVersion: () => "test",
    getFileIcon: async () => ({ toDataURL: () => "data:image/png;base64,AA==" }),
    dock: { hide() {}, show() {} },
    on() {}, quit() {}, setLoginItemSettings() {},
  },
  BrowserWindow: class {
    constructor(opts) {
      this.opts = opts || {};
      wins.push(this);
      this.handlers = {};
      this.css = [];
      this.webContents = {
        send: (_ch, msg) => events.push(msg),
        on: (ev, cb) => { if (ev === "did-finish-load") setTimeout(cb, 10); },
        insertCSS: async (c) => { this.css.push(c); },
        once: (ev, cb) => { if (ev === "did-finish-load") setTimeout(cb, 10); },
      };
    }
    getBounds() { return bounds.at(-1); }
    removeMenu() { this.menuRemoved = true; }
    close() {} show() {} focus() {} executeJavaScript() { return Promise.resolve(); }
    setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} loadFile() {}
    once(_e, cb) { setTimeout(cb, 5); } on() {} showInactive() {}
    setBounds(b) { bounds.push(b); }
    isDestroyed() { return false; } isVisible() { return true; } isAlwaysOnTop() { return true; }
  },
  Tray: class { setToolTip() {} setContextMenu(m) { this.menu = m; } },
  Menu: { buildFromTemplate: (t) => t },
  nativeImage: {
    createFromPath: () => ({ setTemplateImage() {}, isEmpty: () => false }),
    createFromDataURL: () => ({ resize() { return this; }, isEmpty: () => false }),
  },
  dialog: { showOpenDialog: async () => ({ canceled: true }), showMessageBox: async () => ({ response: 1 }) },
  ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; }, on: (ch, fn) => { handlers[ch] = fn; } },
};
// как в настоящем Electron: взять screen можно сразу, а вызывать — только после ready
const notReady = () => { if (!ready) throw new Error("The 'screen' module can't be used before the app 'ready' event"); };
const screenImpl = {
  getPrimaryDisplay: () => notReady() || ({ bounds: { x: 0, y: 0, width: 1512, height: 982 }, workArea: { x: 0, y: 37, width: 1512, height: 945 } }),
  on() { notReady(); },
};
Object.assign(fakeElectron, {
  screen: screenImpl,
  shell: {
    trashItem: async (p) => fs.renameSync(p, path.join(HOME, ".Trash", path.basename(p))),
    showItemInFolder() {}, openPath() {}, openExternal: async () => {},
  },
});
// FAKE_MAC=1 — проверить ветку macOS (окно на месте чёлки) на любой системе
if (process.env.FAKE_MAC) Object.defineProperty(process, "platform", { value: "darwin" });
const MAC = process.platform === "darwin";
const IDLE_H = MAC ? 37 : 6;
const realLoad = Module._load;
Module._load = function (req, ...rest) { return req === "electron" ? fakeElectron : realLoad.call(this, req, ...rest); };

const S = require("../src/sorter");
const month = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; })();
const MEDIA = path.join(HOME, "MEDIA");
const wins = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lastOf = (type) => [...events].reverse().find((e) => e.type === type);
async function waitFor(type, ms = 20000) {
  const start = Date.now(), n = events.filter((e) => e.type === type).length;
  while (Date.now() - start < ms) {
    if (events.filter((e) => e.type === type).length > n) return lastOf(type);
    await sleep(100);
  }
  throw new Error(`не дождался события ${type}`);
}
function wav(p, seconds) {
  const rate = 8000, data = rate * seconds, b = Buffer.alloc(44 + data);
  b.write("RIFF", 0); b.writeUInt32LE(36 + data, 4); b.write("WAVE", 8); b.write("fmt ", 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(data, 40);
  fs.writeFileSync(p, b);
}

let passed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log("  ✓", name); }
  catch (e) { console.error("  ✗", name, "\n   ", e.message); process.exitCode = 1; }
}

(async () => {
  require("../src/main");
  await sleep(300);
  console.log("Главный процесс:");

  await t("окно встаёт на место чёлки, по центру, вплотную к верху", async () => {
    const b = bounds[0];
    assert.strictEqual(b.y, 0);
    assert.strictEqual(b.height, IDLE_H);
    assert.strictEqual(b.x, Math.round((1512 - b.width) / 2));
  });

  await t("состояние для окна: есть чёлка, категории, режим «спрашивать»", async () => {
    const st = await handlers["state:get"]();
    assert.strictEqual(st.hasNotch, MAC);
    assert.strictEqual(st.settings.downloads, "ask");
    assert.ok(st.categories.includes("LUTS"));
  });

  await t("отчёт о проблеме: файл на Рабочем столе, с текстом и журналом, без пути к дому", async () => {
    fs.mkdirSync(dirs.desktop, { recursive: true });
    const r = await handlers["about:report"](null, "чёлка не раскрылась");
    assert.ok(!r.error, r.error);
    const txt = fs.readFileSync(path.join(dirs.desktop, r.name), "utf8");
    assert.match(txt, /чёлка не раскрылась/);
    assert.match(txt, /Журнал/);
    assert.ok(!txt.includes(HOME), "путь к дому заменён на ~");
    fs.unlinkSync(path.join(dirs.desktop, r.name));
  });

  await t("полка: положил, файл на месте, вытаскивание, убрал", async () => {
    const f = path.join(HOME, "Desktop", "ref.png");
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, "png");
    await handlers["shelf:add"](null, [f, f]);
    let list = await handlers["shelf:get"]();
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].name, "ref.png");
    assert.ok(list[0].icon.startsWith("data:"));
    assert.ok(fs.existsSync(f), "с полкой файл никуда не уезжает");
    let dragged = null;
    handlers["shelf:drag"]({ sender: { startDrag: (o) => { dragged = o; }, send() {} } }, [f]);
    assert.deepStrictEqual(dragged.files, [f]);
    fs.unlinkSync(f);
    assert.strictEqual((await handlers["shelf:get"]()).length, 0, "удалённый файл пропадает с полки");
    fs.writeFileSync(f, "png");
    await handlers["shelf:add"](null, [f]);
    await handlers["shelf:remove"](null, f);
    assert.strictEqual((await handlers["shelf:get"]()).length, 0);
    fs.unlinkSync(f);
  });

  await t("бросил видео в чёлку → MEDIA/FOOTAGE/<месяц>", async () => {
    const src = path.join(HOME, "Desktop", "clip.mov");
    fs.mkdirSync(path.dirname(src), { recursive: true }); fs.writeFileSync(src, "video");
    await handlers.drop(null, [src], null);
    const e = lastOf("done");
    assert.strictEqual(e.entry.dest, path.join(MEDIA, "FOOTAGE", month, "clip.mov"));
    assert.ok(fs.existsSync(e.entry.dest) && !fs.existsSync(src));
  });

  await t("бросил на пилюлю LUTS — едет туда, куда указал", async () => {
    const src = path.join(HOME, "Desktop", "weird.bin"); fs.writeFileSync(src, "x");
    await handlers.drop(null, [src], "LUTS");
    assert.ok(lastOf("done").entry.dest.startsWith(path.join(MEDIA, "LUTS")));
  });

  await t("звук на 40 с — вопрос, ответ MUSIC → MEDIA/MUSIC", async () => {
    const src = path.join(HOME, "Desktop", "jingle.wav"); wav(src, 40);
    await handlers.drop(null, [src], null);
    const a = lastOf("ask");
    assert.deepStrictEqual(a.choices, ["SOUND", "MUSIC", "TEMP"]);
    await handlers.decide(null, a.id, "MUSIC");
    assert.ok(lastOf("done").entry.dest.startsWith(path.join(MEDIA, "MUSIC")));
  });

  await t("«Отменить» возвращает файл на место", async () => {
    const d = lastOf("done").entry;
    await handlers.undo(null, d.id);
    assert.ok(fs.existsSync(path.join(HOME, "Desktop", "jingle.wav")));
    assert.ok(!fs.existsSync(d.dest));
    assert.ok(lastOf("undone"));
  });

  await t("бросил установщик → вопрос «что это?», ответ PLUGINS → MEDIA/PLUGINS", async () => {
    const src = path.join(HOME, "Desktop", "FilmConvert_Nitrate.dmg"); fs.writeFileSync(src, "dmg");
    await handlers.drop(null, [src], null);
    const a = lastOf("ask");
    assert.ok(a.installer);
    assert.strictEqual(a.kind, "PLUGINS");
    await handlers.decide(null, a.id, "PLUGINS");
    assert.ok(fs.existsSync(path.join(MEDIA, "PLUGINS", "FilmConvert_Nitrate.dmg")));
  });

  await t("установщик программы → «В Корзину»", async () => {
    const src = path.join(HOME, "Desktop", "steam.dmg"); fs.writeFileSync(src, "dmg");
    await handlers.drop(null, [src], null);
    const a = lastOf("ask");
    assert.strictEqual(a.kind, "APPS");
    await handlers.decide(null, a.id, "trash");
    assert.ok(!fs.existsSync(src) && fs.existsSync(path.join(HOME, ".Trash", "steam.dmg")));
  });

  await t("пустая папка → в Корзину", async () => {
    const src = path.join(HOME, "Desktop", "New Folder"); fs.mkdirSync(src);
    await handlers.drop(null, [src], null);
    assert.ok(!fs.existsSync(src) && fs.existsSync(path.join(HOME, ".Trash", "New Folder")));
  });

  await t("новый файл в Загрузках → вопрос «Скачано… разложить?»", async () => {
    fs.writeFileSync(path.join(dirs.downloads, "Inter.ttf"), "font");
    const a = await waitFor("ask");
    assert.ok(a.download);
    assert.strictEqual(a.kind, "FONTS");
    await handlers.decide(null, a.id, a.kind);
    assert.ok(fs.existsSync(path.join(MEDIA, "FONTS", month, "Inter.ttf")));
  });

  await t("«Оставить» — файл остаётся в Загрузках", async () => {
    fs.writeFileSync(path.join(dirs.downloads, "keep.pdf"), "doc");
    const a = await waitFor("ask");
    await handlers.decide(null, a.id, "skip");
    assert.ok(fs.existsSync(path.join(dirs.downloads, "keep.pdf")));
  });

  await t("недокачанный .crdownload и «Не подтверждено…» не трогаются", async () => {
    fs.writeFileSync(path.join(dirs.downloads, "Не подтверждено 174788.~"), "partial");
    fs.writeFileSync(path.join(dirs.downloads, "big.mov.crdownload"), "partial");
    await sleep(2500);
    assert.ok(fs.existsSync(path.join(dirs.downloads, "big.mov.crdownload")));
    assert.ok(fs.existsSync(path.join(dirs.downloads, "Не подтверждено 174788.~")));
  });

  if (!process.env.FAKE_MAC) await t("режим «сам»: zip с паком LUT распаковался в LUTS, архив — в Корзину", async () => {
    await handlers["mode:set"](null, "auto");
    const work = path.join(tmp, "zipwork", "Film LUTs");
    fs.mkdirSync(work, { recursive: true });
    for (const n of ["a", "b"]) fs.writeFileSync(path.join(work, n + ".cube"), "LUT");
    const zip = path.join(tmp, "Film LUTs.zip");
    try { require("child_process").execFileSync("zip", ["-qr", zip, "Film LUTs"], { cwd: path.dirname(work) }); }
    catch { console.log("    (zip не установлен — пропускаю)"); return; }
    fs.renameSync(zip, path.join(dirs.downloads, "Film LUTs.zip"));
    const d = await waitFor("done");
    assert.strictEqual(d.entry.dest, path.join(MEDIA, "LUTS", "Film LUTs"));
    assert.ok(fs.existsSync(path.join(d.entry.dest, "a.cube")));
    assert.ok(fs.existsSync(path.join(HOME, ".Trash", "Film LUTs.zip")));
  });

  await t("история и настройки сохраняются на диск", async () => {
    await sleep(500);
    const saved = JSON.parse(fs.readFileSync(path.join(dirs.userData, "bin-data.json"), "utf8"));
    assert.strictEqual(saved.settings.downloads, process.env.FAKE_MAC ? "ask" : "auto");
    assert.ok(saved.history.length >= 2);
  });

  await t("размер окна: раскрытие и сворачивание", async () => {
    handlers["notch:resize"](null, 580, 220);
    assert.deepStrictEqual(bounds.at(-1), { x: Math.round((1512 - 580) / 2), y: 0, width: 580, height: 220 });
    handlers["notch:resize"](null, 0, 0);
    assert.strictEqual(bounds.at(-1).height, IDLE_H);
  });

  await t("Уборка: осмотр видит кэш, автосейвы и план разбора", async () => {
    const cache = process.platform === "win32"
      ? path.join(HOME, "AppData/Roaming/Adobe/Common/Media Cache Files/x.cfa")
      : path.join(HOME, "Library/Application Support/Adobe/Common/Media Cache Files/x.cfa");
    fs.mkdirSync(path.dirname(cache), { recursive: true }); fs.writeFileSync(cache, Buffer.alloc(5000));
    const old = path.join(HOME, "Desktop", "old_clip.mp4"); fs.writeFileSync(old, "video");
    const t0 = new Date(Date.now() - 40 * 86400000); fs.utimesSync(old, t0, t0);
    const r = await handlers["clean:scan"]();
    assert.ok(r.data.clean.some((c) => c.id.startsWith("cache:Premiere")), "нет кэша Premiere");
    assert.ok(r.data.tidy.some((i) => i.name === "old_clip.mp4" && i.kind === "FOOTAGE"), "нет клипа в разборе");
    assert.strictEqual(typeof r.running.Premiere, "boolean");
  });

  await t("Уборка: «Убрать в Корзину» и «Разложить» + «Вернуть как было»", async () => {
    const r1 = await handlers["clean:trash"](null, ["cache:Premiere — Media Cache"]);
    assert.ok(r1.freed >= 5000, "кэш не убран");
    const r2 = await handlers["clean:tidy"](null, [{ src: path.join(HOME, "Desktop", "old_clip.mp4"), kind: "FOOTAGE" }]);
    assert.strictEqual(r2.moved, 1);
    assert.ok(!fs.existsSync(path.join(HOME, "Desktop", "old_clip.mp4")));
    const r3 = await handlers["clean:undoBatch"](null, r2.batch);
    assert.strictEqual(r3.back, 1);
    assert.ok(fs.existsSync(path.join(HOME, "Desktop", "old_clip.mp4")));
  });

  await t("Уборка: внешний диск — выбор, осмотр, разбор в MEDIA на диске и возврат", async () => {
    const D = path.join(HOME, "..", "FakeSSD");
    fs.mkdirSync(D, { recursive: true });
    const clip = path.join(D, "stray clip.mp4"); fs.writeFileSync(clip, "video");
    const t0 = new Date(Date.now() - 40 * 86400000); fs.utimesSync(clip, t0, t0);
    let list = await handlers["clean:setDisk"](null, D, true);
    assert.ok(list.some((d) => d.path === D && d.on && d.mounted), "диск не выбран");
    const r = await handlers["clean:scan"]();
    const item = r.data.tidy.find((i) => i.src === clip);
    assert.ok(item && item.disk === "FakeSSD", "нет файла с диска в разборе");
    const r2 = await handlers["clean:tidy"](null, [{ src: clip, kind: "FOOTAGE" }]);
    assert.strictEqual(r2.moved, 1);
    assert.ok(!fs.existsSync(clip));
    assert.ok(fs.existsSync(path.join(D, "MEDIA", "FOOTAGE")), "уехал не в MEDIA на диске");
    await handlers["clean:undoBatch"](null, r2.batch);
    assert.ok(fs.existsSync(clip), "не вернулся");
    list = await handlers["clean:setDisk"](null, D, false);
    assert.ok(!list.some((d) => d.path === D), "диск не снят");
  });

  await t("Проверка папки: находит старое и дубли, в Корзину — только из проверки", async () => {
    const X = path.join(HOME, "..", "CheckMe");
    fs.mkdirSync(X, { recursive: true });
    const old = path.join(X, "old.mov"); fs.writeFileSync(old, Buffer.alloc(2 * 1048576, 1));
    const t0 = new Date(Date.now() - 400 * 86400000); fs.utimesSync(old, t0, t0);
    const a = path.join(X, "a.mov"); fs.writeFileSync(a, Buffer.alloc(6 * 1048576, 5));
    const b = path.join(X, "b.mov"); fs.copyFileSync(a, b);
    const outside = path.join(HOME, "Desktop", "not-checked.mov"); fs.writeFileSync(outside, "x");
    const r = await handlers["clean:inspect"](null, X, 180);
    assert.ok(!r.error, r.error);
    const items = r.data.groups.flatMap((g) => g.items.map((i) => i.path));
    assert.ok(items.includes(old) && items.includes(b), "нет старого или дубля");
    const tr = await handlers["clean:inspectTrash"](null, [old, b, outside]);
    assert.strictEqual(tr.trashed, 2);
    assert.strictEqual(tr.skipped, 1, "чужой файл не тронут");
    assert.ok(fs.existsSync(outside) && fs.existsSync(a));
    const info = await handlers["clean:inspectInfo"]();
    assert.strictEqual(info.recent[0].path, X);
  });

  await t("окна: размер по содержимому; на Windows без строки меню и отступа под «светофор»", async () => {
    await handlers["tour:cleanup"]();
    await sleep(30);
    const w = wins.find((x) => x.opts.title === "Bin — Уборка");
    assert.ok(w, "окно Уборки не открылось");
    assert.strictEqual(w.opts.useContentSize, true);
    if (process.env.FAKE_MAC || process.platform === "darwin") assert.ok(!w.menuRemoved);
    else {
      assert.ok(w.menuRemoved, "строка меню осталась");
      assert.ok(w.css.some((c) => c.includes("padding-top")), "отступ сверху не убран");
    }
  });

  await t("первый запуск: спрашиваем направления; выбор меняет пилюли", async () => {
    const info = await handlers["prof:get"]();
    assert.strictEqual(info.all.length, 6);
    assert.strictEqual(info.chosen, null);
    await handlers["prof:set"](null, ["video", "photo"]);
    const st = await handlers["state:get"]();
    assert.ok(st.categories.includes("RAW") && st.categories.includes("LUTS"));
    assert.ok(events.some((e) => e.type === "profile"));
  });

  await t("знакомство: выбор направлений и «Начать» — больше не показываем", async () => {
    const info = await handlers["tour:info"]();
    assert.strictEqual(info.all.length, 6);
    assert.ok(info.categories.includes("TEMP"));
    const cats = await handlers["tour:prof"](null, ["audio"]);
    assert.ok(cats.includes("STEMS"));
    events.length = 0;
    await handlers["tour:done"]();
    await new Promise((r) => setTimeout(r, 700));
    assert.ok(events.some((e) => e.type === "hello" && e.first), "после тура — подсказка в чёлке");
    const data = JSON.parse(fs.readFileSync(path.join(dirs.userData, "bin-data.json"), "utf8").trim() || "{}");
    assert.ok(data.settings === undefined || data.settings.tutorialSeen !== false);
  });

  await t("журнал пишется: экран, показ окна, раскрытие", async () => {
    const txt = fs.readFileSync(path.join(dirs.logs, "bin.log"), "utf8");
    assert.ok(txt.includes("экран"), "нет строки про экран");
    assert.ok(txt.includes("окно показано"), "нет строки про показ окна");
    assert.ok(txt.includes("чёлка раскрывается"), "нет строки про раскрытие");
  });

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${passed} проверок прошло${process.exitCode ? ", есть ошибки" : ""}`);
  process.exit(process.exitCode || 0);
})();

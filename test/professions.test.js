// Направления: node test/professions.test.js
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bin-prof-"));
const H = path.join(tmp, "home");
process.env.HOME = H;
process.env.USERPROFILE = H;
process.env.APPDATA = path.join(H, "AppData", "Roaming");
process.env.LOCALAPPDATA = path.join(H, "AppData", "Local");
const S = require("../src/sorter");
const C = require("../src/cleanup");
const Prof = require("../src/professions");

const DAY = 86400000;
const roots = { media: path.join(H, "MEDIA"), docs: path.join(H, "Documents"), projects: path.join(H, "PROJECTS") };
function mk(rel, bytes = 1000, daysAgo = 30, content = null) {
  const p = path.join(H, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content != null ? content : Buffer.alloc(bytes, 1));
  const t = new Date(Date.now() - daysAgo * DAY);
  fs.utimesSync(p, t, t);
  return p;
}
const kind = async (rel, ids, bytes) => { S.setProfessions(ids); return (await S.plan(mk(rel, bytes), roots)).kind; };

let passed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log("  ✓", name); }
  catch (e) { console.error("  ✗", name, "\n   ", e.stack.split("\n").slice(0, 3).join("\n    ")); process.exitCode = 1; }
}

(async () => {
  console.log("Направления:");
  await t("видео: пилюли как раньше, RAW — просто картинка, .xmp — пресет", async () => {
    S.setProfessions(["video"]);
    assert.deepStrictEqual(S.categories().slice(0, 4), ["FOOTAGE", "MUSIC", "SOUND", "LUTS"]);
    assert.ok(!S.categories().includes("RAW"));
    assert.strictEqual(await kind("Downloads/a.CR3", ["video"]), "IMAGES");
    assert.strictEqual(await kind("Downloads/look.xmp", ["video"]), "PRESETS");
  });
  await t("фото: RAW в свою папку, пресеты Lightroom — в PRESETS", async () => {
    assert.strictEqual(await kind("Downloads/IMG_1.CR3", ["photo"]), "RAW");
    assert.strictEqual(await kind("Downloads/b.NEF", ["photo"]), "RAW");
    assert.strictEqual(await kind("Downloads/Film.xmp", ["photo"]), "PRESETS");
    assert.ok(S.categories().includes("RAW"));
  });
  await t("дизайн: .fig и .sketch — GRAPHICS, папка мокапов — MOCKUPS", async () => {
    assert.strictEqual(await kind("Downloads/app.fig", ["design"]), "GRAPHICS");
    assert.strictEqual(await kind("Downloads/ui.sketch", ["design"]), "GRAPHICS");
    mk("Downloads/iPhone Mockups Pack/m1.psd"); mk("Downloads/iPhone Mockups Pack/m2.psd");
    S.setProfessions(["design"]);
    assert.strictEqual((await S.plan(path.join(H, "Downloads/iPhone Mockups Pack"), roots)).kind, "MOCKUPS");
  });
  await t("3D: модели, HDRI, текстуры", async () => {
    assert.strictEqual(await kind("Downloads/car.fbx", ["motion"]), "MODELS");
    assert.strictEqual(await kind("Downloads/studio.hdr", ["motion"]), "HDRI");
    mk("Downloads/Wood PBR/albedo.png"); mk("Downloads/Wood PBR/normal.png");
    assert.strictEqual((await S.plan(path.join(H, "Downloads/Wood PBR"), roots)).kind, "TEXTURES");
  });
  await t("звук: MIDI, пресеты синтов, папка стемов", async () => {
    assert.strictEqual(await kind("Downloads/beat.mid", ["audio"]), "MIDI");
    assert.strictEqual(await kind("Downloads/bass.fxp", ["audio"]), "PRESETS");
    mk("Downloads/Track Stems/kick.wav", 300); mk("Downloads/Track Stems/bass.wav", 300);
    assert.strictEqual((await S.plan(path.join(H, "Downloads/Track Stems"), roots)).kind, "STEMS");
  });
  await t("3D-печать: .stl — MODELS, .gcode — GCODE", async () => {
    assert.strictEqual(await kind("Downloads/benchy.stl", ["print3d"]), "MODELS");
    assert.strictEqual(await kind("Downloads/benchy.gcode", ["print3d"]), "GCODE");
  });
  await t("проекты узнаются всегда: .als у видеографа — всё равно проект", async () => {
    assert.strictEqual(await kind("Downloads/song.als", ["video"]), "PROJECT");
    S.setProfessions(["video"]);
    fs.mkdirSync(path.join(H, "Downloads/Album.logicx/Alternatives"), { recursive: true });
    assert.strictEqual((await S.plan(path.join(H, "Downloads/Album.logicx"), roots)).kind, "PROJECT");
  });
  await t("видео + фото вместе: RAW побеждает, LUTS и FOOTAGE на месте", async () => {
    S.setProfessions(["video", "photo"]);
    const c = S.categories();
    assert.ok(c.includes("RAW") && c.includes("LUTS") && c.includes("FOOTAGE"));
    assert.strictEqual(await kind("Downloads/x.ARW", ["video", "photo"]), "RAW");
  });

  console.log("Спутники:");
  await t("RAW едет вместе со своими .xmp (оба варианта имени)", async () => {
    S.setProfessions(["photo"]);
    const raw = mk("Desktop/shoot/IMG_7.CR3");
    mk("Desktop/shoot/IMG_7.xmp", 10); mk("Desktop/shoot/IMG_7.CR3.xmp", 10); mk("Desktop/shoot/IMG_8.xmp", 10);
    assert.ok(S.isSidecar(path.join(H, "Desktop/shoot/IMG_7.xmp")));
    assert.ok(!S.isSidecar(path.join(H, "Desktop/shoot/IMG_8.xmp")), "у IMG_8 нет RAW — это пресет, не спутник");
    const dest = path.join(roots.media, "RAW", "2026-01", "IMG_7.CR3");
    const r = await S.moveWithCompanions(raw, dest);
    assert.strictEqual(r.companions.length, 2);
    assert.ok(fs.existsSync(path.join(path.dirname(dest), "IMG_7.xmp")));
    assert.ok(fs.existsSync(path.join(path.dirname(dest), "IMG_7.CR3.xmp")));
    assert.ok(fs.existsSync(path.join(H, "Desktop/shoot/IMG_8.xmp")));
  });

  console.log("Уборка для фото:");
  // каталог Lightroom в ~/Pictures: корень — Загрузки, внутри папка wedding; рядом превью
  const lr = path.join(H, "Pictures/Lightroom/Catalog.lrcat");
  mk("Downloads/wedding/DSC_1.NEF", 2000);
  mk("Downloads/other/DSC_9.NEF", 2000);
  mk("Downloads/loose.NEF", 2000);
  const dl = path.join(H, "Downloads") + "/";
  mk(path.relative(H, lr), 0, 30, Buffer.concat([Buffer.from("SQLite format 3\x00"), Buffer.alloc(100),
    Buffer.from(`\x01${dl}\x02`), Buffer.from("\x03wedding/\x04"), Buffer.alloc(50)]));
  mk("Pictures/Lightroom/Catalog Previews.lrdata/A/a.lrprev", 9000);
  mk("Pictures/Lightroom/Catalog Smart Previews.lrdata/A/a.dng", 9000);
  S.setProfessions(["photo"]);
  const res = await C.scan({ roots: C.defaultRoots() });
  const T = (name) => res.tidy.find((i) => i.name === name);
  await t("папка из каталога Lightroom не трогается", async () => assert.match(T("wedding").skip || "", /Lightroom/));
  await t("папка, которой нет в каталоге, — разбирается", async () => assert.ok(T("other") && !T("other").skip));
  await t("фото прямо в корне каталога (Загрузки) не трогаются", async () => assert.match(T("loose.NEF").skip || "", /Lightroom/));
  await t("превью Lightroom — в Чистке, Smart Previews — нет", async () => {
    const c = res.clean.find((x) => x.id === "cache:Lightroom — превью каталога");
    assert.ok(c, "нет превью в чистке");
    assert.ok(c.paths.every((p) => !p.includes("Smart Previews")));
  });
  await t("каталог Lightroom — в Проектах", async () => assert.ok(res.projects.some((p) => p.apps.includes("Lightroom"))));

  console.log("Ссылки в чужих проектах:");
  await t("Ableton .als (gzip XML) — путь к сэмплу виден", async () => {
    const sample = mk("Downloads/kick_01.wav", 200);
    const als = mk("Music/song.als", 0, 1, zlib.gzipSync(`<Ableton><FileRef><Path Value="${sample}"/></FileRef></Ableton>`));
    const r = await C.projectRefs([als]);
    assert.ok(r.paths.has(sample));
  });
  await t("путь в UTF-16 (Cinema 4D, FL Studio) тоже виден", async () => {
    const tex = mk("Downloads/wood.jpg", 200);
    const c4d = mk("Documents/scene.c4d", 0, 1, Buffer.concat([Buffer.from("QC4DC4D6"), Buffer.from(tex + "\u0000", "utf16le")]));
    const r = await C.projectRefs([c4d]);
    assert.ok(r.paths.has(tex));
  });

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${passed} проверок прошло${process.exitCode ? ", есть ошибки" : ""}`);
})();

// Проверка логики раскладки: node test/sorter.test.js
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const S = require("../src/sorter");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "storozh-"));
const roots = { media: path.join(tmp, "MEDIA"), docs: path.join(tmp, "Documents"), projects: path.join(tmp, "PROJECTS") };
const dl = path.join(tmp, "Downloads");
fs.mkdirSync(dl);

function mk(rel, bytes = 1000) {
  const p = path.join(dl, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, Buffer.alloc(bytes, 1));
  return p;
}
// настоящий WAV-заголовок нужной длительности
function wav(rel, seconds) {
  const rate = 8000, data = rate * seconds;
  const b = Buffer.alloc(44 + data);
  b.write("RIFF", 0); b.writeUInt32LE(36 + data, 4); b.write("WAVE", 8);
  b.write("fmt ", 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
  b.write("data", 36); b.writeUInt32LE(data, 40);
  const p = path.join(dl, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, b);
  return p;
}

const month = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; })();
let passed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log("  ✓", name); }
  catch (e) { console.error("  ✗", name, "\n   ", e.message); process.exitCode = 1; }
}

(async () => {
  console.log("Раскладка:");

  await t("видео → MEDIA/FOOTAGE/<месяц>", async () => {
    const p = await S.plan(mk("clip.MOV"), roots);
    assert.strictEqual(p.kind, "FOOTAGE");
    assert.strictEqual(p.dest, path.join(roots.media, "FOOTAGE", month, "clip.MOV"));
  });

  await t("короткий wav (3 с) → SOUND, длинный (90 с) → MUSIC", async () => {
    assert.strictEqual((await S.plan(wav("whoosh.wav", 3), roots)).kind, "SOUND");
    assert.strictEqual((await S.plan(wav("track.wav", 90), roots)).kind, "MUSIC");
  });

  await t("wav на 40 с — спрашиваем SOUND или MUSIC", async () => {
    const p = await S.plan(wav("jingle.wav", 40), roots);
    assert.deepStrictEqual(p.ask, ["SOUND", "MUSIC", "TEMP"]);
  });

  await t("выбор пользователя побеждает", async () => {
    const p = await S.plan(wav("jingle2.wav", 40), roots, "MUSIC");
    assert.strictEqual(p.kind, "MUSIC");
    assert.strictEqual(p.ask, null);
  });

  await t("LUT, пресет, шрифт, картинка, psd", async () => {
    assert.strictEqual((await S.plan(mk("film.cube"), roots)).kind, "LUTS");
    assert.strictEqual((await S.plan(mk("title.mogrt"), roots)).kind, "PRESETS");
    assert.strictEqual((await S.plan(mk("Inter.ttf"), roots)).kind, "FONTS");
    assert.strictEqual((await S.plan(mk("shot.PNG"), roots)).kind, "IMAGES");
    assert.strictEqual((await S.plan(mk("cover.psd"), roots)).kind, "GRAPHICS");
  });

  await t("документ → Documents/<месяц>, непонятное → MEDIA/OTHER/<месяц>", async () => {
    assert.strictEqual((await S.plan(mk("contract.pdf"), roots)).dest, path.join(roots.docs, month, "contract.pdf"));
    assert.strictEqual((await S.plan(mk("data.bin"), roots)).dest, path.join(roots.media, "OTHER", month, "data.bin"));
  });

  await t("пак звуков — папкой целиком в SOUND, без месяца", async () => {
    for (let i = 0; i < 12; i++) wav(`SFX Pack/w${i}.wav`, 1);
    mk("SFX Pack/readme.pdf");
    const p = await S.plan(path.join(dl, "SFX Pack"), roots);
    assert.strictEqual(p.kind, "SOUND");
    assert.strictEqual(p.dest, path.join(roots.media, "SOUND", "SFX Pack"));
  });

  await t("пак LUT с тяжёлым демо-видео — всё равно LUTS", async () => {
    mk("GLOAT LUT pack/demo.mp4", 500000); mk("GLOAT LUT pack/a.cube"); mk("GLOAT LUT pack/b.cube");
    assert.strictEqual((await S.plan(path.join(dl, "GLOAT LUT pack"), roots)).kind, "LUTS");
  });

  await t("пауэргрейд без подсказки в имени — PRESETS", async () => {
    mk("Odyssey/odyssey.drx"); mk("Odyssey/preview.mp4", 400000);
    assert.strictEqual((await S.plan(path.join(dl, "Odyssey"), roots)).kind, "PRESETS");
  });

  await t("папка с плагином — OTHER, папка проекта — PROJECTS", async () => {
    mk("RSMB/readme.pdf"); mk("RSMB/RSMB.zip");
    assert.strictEqual((await S.plan(path.join(dl, "RSMB"), roots)).kind, "OTHER");
    mk("reel/reel.prproj"); mk("reel/a.mov");
    assert.strictEqual((await S.plan(path.join(dl, "reel"), roots)).dest, path.join(roots.projects, "reel"));
  });

  await t("одиночный проект — в свою папку PROJECTS/<имя>", async () => {
    assert.strictEqual((await S.plan(mk("vlog.prproj"), roots)).dest, path.join(roots.projects, "vlog", "vlog.prproj"));
  });

  await t("пустая папка помечается EMPTY", async () => {
    fs.mkdirSync(path.join(dl, "New Folder"));
    assert.strictEqual((await S.plan(path.join(dl, "New Folder"), roots)).kind, "EMPTY");
  });

  await t("имя занято — добавляется (2)", async () => {
    const dest = path.join(roots.media, "IMAGES", month, "dup.png");
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, "x");
    assert.strictEqual((await S.plan(mk("dup.png"), roots)).dest, path.join(roots.media, "IMAGES", month, "dup (2).png"));
  });

  await t("перенос работает и создаёт папки", async () => {
    const src = mk("move-me.mp4");
    const p = await S.plan(src, roots);
    await S.move(p.src, p.dest);
    assert.ok(fs.existsSync(p.dest) && !fs.existsSync(src));
  });

  await t("распаковка zip с одной папкой внутри даёт эту папку", async () => {
    const { execFileSync } = require("child_process");
    const work = path.join(tmp, "zipwork");
    fs.mkdirSync(path.join(work, "LUT Pack"), { recursive: true });
    for (const n of ["a", "b", "c"]) fs.writeFileSync(path.join(work, "LUT Pack", n + ".cube"), "LUT");
    const zip = path.join(dl, "LUT Pack.zip");
    try { execFileSync("zip", ["-qr", zip, "LUT Pack"], { cwd: work }); } catch { console.log("    (zip не установлен — пропускаю)"); return; }
    const inner = await S.unpackZip(zip);
    assert.strictEqual(path.basename(inner), "LUT Pack");
    assert.strictEqual((await S.plan(inner, roots)).kind, "LUTS");
  });

  await t("установщик плагина: спрашиваем, подсвечен PLUGINS, кладём в MEDIA/PLUGINS без месяца", async () => {
    for (const n of ["FilmConvert_Nitrate_FCPX_3.22.dmg", "PVFeather1.7.1AEInstaller.dmg", "aescripts + aeplugins zxp installer (setup).dmg"]) {
      const p = await S.plan(mk(n), roots);
      assert.strictEqual(p.kind, "PLUGINS", n);
      assert.deepStrictEqual(p.ask, ["PLUGINS", "APPS"]);
      assert.ok(p.installer);
    }
    assert.strictEqual((await S.plan(mk("Inst.dmg"), roots, "PLUGINS")).dest, path.join(roots.media, "PLUGINS", "Inst.dmg"));
  });

  await t("установщик программы: подсвечен APPS", async () => {
    for (const n of ["Topaz Video AI 7.0.1 macOS.dmg", "obs-studio-32.1.2-macos-apple.dmg", "Setup.exe"]) {
      assert.strictEqual((await S.plan(mk(n), roots)).kind, "APPS", n);
    }
  });

  await t(".zxp и папка с .plugin — сразу PLUGINS, без вопроса", async () => {
    const z = await S.plan(mk("tool.zxp"), roots);
    assert.strictEqual(z.kind, "PLUGINS"); assert.strictEqual(z.ask, null);
    mk("Twixtor/Twixtor.plugin/Contents/x"); mk("Twixtor/readme.txt");
    assert.strictEqual((await S.plan(path.join(dl, "Twixtor"), roots)).kind, "PLUGINS");
  });

  await t("папка с .dmg внутри — тоже спрашиваем", async () => {
    mk("ReVision Effections mac/ReVision.dmg"); mk("ReVision Effections mac/serial.txt");
    const p = await S.plan(path.join(dl, "ReVision Effections mac"), roots);
    assert.deepStrictEqual(p.ask, ["PLUGINS", "APPS"]);
    assert.strictEqual(p.kind, "PLUGINS");
  });

  await t("недокачанные файлы распознаются", async () => {
    assert.ok(S.isPartial("video.mp4.crdownload"));
    assert.ok(S.isPartial("pack.zip.download"));
    assert.ok(!S.isPartial("video.mp4"));
    assert.ok(S.isPartial("Не подтверждено 174788.crdownload"));
    assert.ok(S.isPartial("Не подтверждено 174788.~"));
    assert.ok(S.isPartial("Unconfirmed 551203.crdownload"));
    assert.ok(S.isPartial("clip.mov~"));
    assert.ok(!S.isPartial("Bin-macOS-AppleSilicon (2).zip"));
  });

  await t("временное: скриншоты, записи экрана и скачанное из соцсетей → MEDIA/TEMP", async () => {
    for (const n of ["Снимок экрана 2026-10-04 в 12.00.01.png", "Screenshot 2026-10-04 at 12.00.png", "Запись экрана 2026-10-04 в 13.10.mov",
      "ScreenRecording_10-05-2026 00-58-05_1.MP4", "RPReplay_Final1712345.MP4", "ssstik.io_1712345.mp4", "snaptik_beat.mp3"]) {
      const p = await S.plan(mk(n), roots);
      assert.strictEqual(p.kind, "TEMP", n);
      assert.strictEqual(p.dest, path.join(roots.media, "TEMP", month, n));
    }
    assert.ok(!S.isTemp("A001_C002.MOV"));
    assert.ok(!S.isTemp("Screenshot tutorial.pdf"), "pdf — не скриншот");
    assert.ok(S.categories().includes("TEMP"));
  });

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${passed} проверок прошло${process.exitCode ? ", есть ошибки" : ""}`);
})();

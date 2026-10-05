// Движок уборки: node test/cleanup.test.js
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bin-clean-"));
const H = path.join(tmp, "home");
process.env.HOME = H;
process.env.USERPROFILE = H;
process.env.APPDATA = path.join(H, "AppData", "Roaming");          // Windows ищет кэши Adobe тут
process.env.LOCALAPPDATA = path.join(H, "AppData", "Local");
const WIN = process.platform === "win32";
// где на этой системе лежат кэши (относительно дома)
const PREMIERE_CACHE = WIN ? "AppData/Roaming/Adobe/Common/Media Cache Files" : "Library/Application Support/Adobe/Common/Media Cache Files";
const CAPCUT_CACHE = WIN ? "AppData/Local/CapCut/User Data/Cache" : "Movies/CapCut/User Data/Cache";
const C = require("../src/cleanup");

const DAY = 86400000;
function mk(rel, bytes = 1000, daysAgo = 0, fill = null) {
  const p = path.join(H, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const b = Buffer.alloc(bytes, fill == null ? Math.floor(Math.random() * 255) : fill);
  if (fill == null) b.write(Math.random().toString(36), 0);         // разное содержимое
  fs.writeFileSync(p, b);
  const t = new Date(Date.now() - daysAgo * DAY);
  fs.utimesSync(p, t, t);
  return p;
}
function prproj(rel, refs, daysAgo = 0) {
  const p = path.join(H, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const xml = `<?xml version="1.0"?><PremiereData>${refs.map((r) => `<ActualMediaFilePath>${r.replace(/&/g, "&amp;")}</ActualMediaFilePath>`).join("")}</PremiereData>`;
  fs.writeFileSync(p, zlib.gzipSync(xml));
  const t = new Date(Date.now() - daysAgo * DAY);
  fs.utimesSync(p, t, t);
  return p;
}

let passed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log("  ✓", name); }
  catch (e) { console.error("  ✗", name, "\n   ", e.stack.split("\n").slice(0, 3).join("\n    ")); process.exitCode = 1; }
}

(async () => {
  // --- раскладка «как у Миши» ---
  const W = "Desktop/old wedding";
  mk(`${W}/A001.MOV`, 60000, 160);
  const music = mk("Downloads/music & beat.mp3", 8000, 400);
  prproj(`${W}/Project/wed.prproj`, [path.join(H, W, "A001.MOV"), music], 156);
  mk(`${W}/Proxies/A001_Proxy.mov`, 10000, 156);
  mk(`${W}/Project/Adobe Premiere Pro Video Previews/x.mxf`, 5000, 1);       // свежий кэш не делает проект свежим
  for (let i = 1; i <= 8; i++) mk(`${W}/Project/Adobe Premiere Pro Auto-Save/w${i}.prproj`, 100, 150 + i);
  mk(`${W}/Footage/A001.pek`, 300, 1);

  const R = "Desktop/active reel";
  const beat = mk("Downloads/beat.wav", 7 * 1048576, 60, 7);
  fs.mkdirSync(path.join(H, R), { recursive: true });
  fs.copyFileSync(beat, path.join(H, R, "beat.wav"));                      // дубликат: тот, что в проекте, не используется
  prproj(`${R}/reel.prproj`, [beat, path.join(H, W, "A001.MOV")], 2);     // рилс берёт кадр со свадьбы

  mk("Desktop/malimabi/A/a.prproj", 100, 10);                              // контейнер с двумя проектами
  mk("Desktop/malimabi/B/b.prproj", 100, 50);
  mk("Desktop/loose.prproj", 100, 200);                                    // проект прямо на столе
  mk("Desktop/скрин.png", 100, 0.003);                                     // ~4 минуты назад

  const dup1 = mk("Downloads/IMG_5071.MOV", 6 * 1048576, 300, 3);
  fs.copyFileSync(dup1, path.join(H, "Downloads/IMG_5071 2.MOV"));

  mk(`${PREMIERE_CACHE}/a.cfa`, 20000, 3);
  mk(`${CAPCUT_CACHE}/x.png`, 3000, 3);
  for (let i = 1; i <= 9; i++) mk(`Documents/Adobe/Premiere Pro/26.0/Auto-Save/x${i}.prproj`, 200, 30 * i);

  mk("Downloads/Pack.zip", 3000, 30); fs.mkdirSync(path.join(H, "Downloads/Pack"));
  mk("Downloads/tool.dmg", 9000, 30);
  for (let i = 0; i < 12; i++) mk(`Downloads/SFX Pack/w${i}.wav`, 300, 300);
  mk("Downloads/contract.pdf", 1000, 40);

  const res = await C.scan({ roots: C.defaultRoots() });
  const P = (name) => res.projects.find((p) => p.name === name);

  console.log("Проекты:");
  await t("свадьба — старая (по живым файлам, кэш не в счёт)", async () => {
    const p = P("old wedding");
    assert.ok(p, "проект не найден");
    assert.strictEqual(p.status, "archive");
    assert.ok(p.age >= 155 && p.age <= 157, `возраст ${p.age}`);
    assert.strictEqual(p.latestFile, path.join("Project", "wed.prproj"));
  });
  await t("рилс — активный", async () => assert.strictEqual(P("active reel").status, "active"));
  await t("свадьба: видно, что её файлы нужны рилсу (удалять опасно)", async () => {
    assert.deepStrictEqual(P("old wedding").usedBy, ["active reel"]);
    assert.deepStrictEqual(P("active reel").usedBy, []);
  });
  await t("контейнер malimabi не сливает проекты в один", async () => {
    assert.ok(P("A") && P("B"));
    assert.ok(!P("malimabi"));
    assert.ok(!P("Desktop"));
  });

  console.log("Чистка:");
  const C_ = (id) => res.clean.find((c) => c.id === id);
  await t("общие кэши: Premiere и CapCut", async () => {
    assert.ok(C_("cache:Premiere — Media Cache"));
    assert.ok(C_("cache:CapCut — кэш"));
  });
  await t("кэш превью и пики в проектах", async () => {
    const c = C_("cache:projects");
    assert.ok(c.paths.some((p) => p.endsWith("Video Previews")));
    assert.ok(c.paths.some((p) => p.endsWith("A001.pek")));
  });
  await t("автосейвы: 5 свежих оставлены, старше 14 дней — убрать", async () => {
    const a = C_("autosaves");
    assert.strictEqual(a.paths.filter((p) => p.includes("old wedding")).length, 3);
    assert.strictEqual(a.paths.filter((p) => p.includes("Documents")).length, 4);
  });
  await t("распакованный архив найден", async () => assert.deepStrictEqual(C_("unpacked").paths, [path.join(H, "Downloads/Pack.zip")]));
  await t("дубликаты: оставлен используемый трек, лишняя копия IMG — та, что с « 2»", async () => {
    const d = C_("dups");
    const g1 = d.groups.find((g) => g.keep.endsWith("beat.wav"));
    assert.strictEqual(g1.keep, beat);
    assert.deepStrictEqual(g1.extra, [path.join(H, R, "beat.wav")]);
    const g2 = d.groups.find((g) => g.keep.endsWith("IMG_5071.MOV"));
    assert.deepStrictEqual(g2.extra, [path.join(H, "Downloads/IMG_5071 2.MOV")]);
  });
  await t("полная сверка содержимого перед удалением", async () => {
    assert.ok(await C.sameContent(dup1, path.join(H, "Downloads/IMG_5071 2.MOV")));
    assert.ok(!(await C.sameContent(dup1, beat)));
  });

  console.log("Разбор:");
  const T = (name) => res.tidy.find((i) => i.name === name);
  await t("трек из проекта не трогаем, имя с & прочитано из XML", async () => assert.ok(T("music & beat.mp3").skip));
  await t("проекты — в свой раздел, не в разбор", async () => {
    assert.strictEqual(T("old wedding").kind, "PROJECT");
    assert.ok(T("old wedding").skip);
  });
  await t("свежий скриншот (полчаса) пока не трогаем", async () => assert.ok(!T("скрин.png")));
  await t("пак звуков → SOUND, договор → Documents, установщик — спросить", async () => {
    assert.strictEqual(T("SFX Pack").kind, "SOUND");
    assert.ok(T("contract.pdf").dest.includes(path.join("Documents")));
    assert.deepStrictEqual(T("tool.dmg").choices, ["PLUGINS", "APPS"]);
  });

  console.log("Архив:");
  await t("архив проекта: без кэша, прокси и автосейвов, с _АРХИВ.txt", async () => {
    const dest = path.join(tmp, "ArchiveDisk");
    const r = await C.archiveProject(path.join(H, W), dest);
    const got = [];
    (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name)) : got.push(path.relative(r.dest, path.join(d, e.name))); })(r.dest);
    assert.deepStrictEqual(got.sort(), ["A001.MOV", path.join("Project", "wed.prproj"), "_АРХИВ.txt"].sort());
  });

  await t("старые установщики: новее остаётся, повторы и установленное — в Корзину", async () => {
    mk("Downloads/Foo-1.2.0-arm64.dmg", 500, 3);
    mk("Downloads/Foo-1.10.0-arm64.dmg", 500, 5);
    mk("MEDIA/APPS/Foo-1.3.dmg", 500, 2);
    mk("Downloads/Bar-macOS (1).zip", 500, 2);
    mk("Downloads/Bar-0.4.2-arm64.dmg", 500, 2);
    mk("Downloads/Lonely Pack.zip", 500, 2);
    mk("MEDIA/PLUGINS/FilmConvert_3.42_AE.pkg", 500, 9);
    mk("MEDIA/PLUGINS/FilmConvert_3.50_AE.pkg", 500, 1);
    const st = await C.staleInstallers(path.join(H, "MEDIA"), { installed: new Map([["bar", "Bar.app"]]) });
    const has = (rel) => st.has(path.join(H, rel));
    assert.ok(!has("Downloads/Foo-1.10.0-arm64.dmg"), "1.10 новее 1.2 и 1.3");
    assert.ok(has("Downloads/Foo-1.2.0-arm64.dmg") && has("MEDIA/APPS/Foo-1.3.dmg"));
    assert.match(st.get(path.join(H, "MEDIA/APPS/Foo-1.3.dmg")).why, /новее/);
    assert.ok(has("Downloads/Bar-macOS (1).zip") && has("Downloads/Bar-0.4.2-arm64.dmg"), "Bar уже установлен");
    assert.ok(!has("Downloads/Lonely Pack.zip"), "просто архив не трогаем");
    assert.ok(has("MEDIA/PLUGINS/FilmConvert_3.42_AE.pkg") && !has("MEDIA/PLUGINS/FilmConvert_3.50_AE.pkg"));
  });

  await t("временное: старое — в Чистку, свежее и нужное живому проекту — нет", async () => {
    const old = mk("MEDIA/TEMP/2026-09/snaptik_old.mp3", 2000, 30);
    const fresh = mk("MEDIA/TEMP/2026-10/reel sound.mp3", 2000, 1);
    const shot = mk("Desktop/Снимок экрана 2026-09-01 в 10.00.00.png", 500, 40);
    const used = mk("MEDIA/TEMP/2026-09/used beat.mp3", 2000, 30);
    // ctime файла не подделать — даём «давность» через опцию: всё, что тронуто раньше чем через минуту, считаем старым
    prproj("Desktop/hot reel/hot.prproj", [used], 1);
    const r = await C.scan({ roots: C.defaultRoots(), tempDays: -1 / 1440 });
    const temp = r.clean.find((c) => c.id === "temp");
    assert.ok(temp, "нет пункта «Временное»");
    assert.ok(temp.paths.includes(old) && temp.paths.includes(shot) && temp.paths.includes(fresh));
    assert.ok(!temp.paths.includes(used), "звук из рилса в работе не трогаем");
    const tidyShot = r.tidy.find((x) => x.src === shot);
    assert.strictEqual(tidyShot.kind, "TRASH");
    const e = await C.expiredTemp(path.join(H, "MEDIA"), 3650);
    assert.strictEqual(e.count, 0, "за 10 лет ничего не отлежалось");
  });

  console.log("Внешний диск:");
  {
    // «SSD»: проекты, контейнер с проектами, бесхозное, уже разложенное, бэкап-копия файла с Мака
    const D = path.join(tmp, "Volumes", "SSD");
    const dk = (rel, bytes, daysAgo, fill) => mk(path.relative(H, path.join(D, rel)), bytes, daysAgo, fill);
    const dp = (rel, refs, daysAgo) => prproj(path.relative(H, path.join(D, rel)), refs, daysAgo);
    dk("Clients/Nike/A001.MOV", 5000, 200);
    const usedLoose = dk("Clients/logo.png", 300, 200);                          // лежит в контейнере, нужен проекту
    dp("Clients/Nike/nike.prproj", [path.join(D, "Clients/Nike/A001.MOV"), usedLoose], 200);
    dk("Clients/Nike/Adobe Premiere Pro Video Previews/p.mxf", 4000, 1);
    dp("Clients/Puma/puma.prproj", [], 5);
    const stray = dk("Clients/whoosh.wav", 300, 100);                             // бесхозный звук в контейнере
    dk("random clip.mp4", 2000, 50);
    for (let i = 0; i < 3; i++) dk(`Old LUTs/l${i}.cube`, 100, 300);
    dk("FOOTAGE/already.mov", 1000, 30);                                          // уже разложено
    dk("MEDIA/MUSIC/2026-01/x.mp3", 1000, 30);
    dk("$RECYCLE.BIN/junk.mov", 1000, 30);
    const backup = dk("Backup/IMG_5071.MOV", 6 * 1048576, 300, 3);                // копия файла с Мака
    const dr = await C.scan({ roots: C.defaultRoots(), disks: [D, path.join(tmp, "Volumes", "Нет такого")] });
    const DP = (n) => dr.projects.find((p) => p.name === n);
    const DT = (src) => dr.tidy.find((i) => i.src === path.join(D, src));

    await t("проекты на диске найдены и подписаны диском", async () => {
      assert.ok(DP("Nike") && DP("Puma"), "проекты не найдены");
      assert.strictEqual(DP("Nike").disk, "SSD");
      assert.strictEqual(DP("Nike").status, "archive");
      assert.ok(!DP("Clients"), "контейнер — не проект");
      assert.ok(!DP("old wedding").disk, "проект с Мака без диска");
    });
    await t("кэш превью проекта на диске — в Чистку", async () =>
      assert.ok(dr.clean.find((c) => c.id === "cache:projects").paths.some((p) => p.startsWith(D))));
    await t("бесхозное раскладывается в MEDIA того же диска", async () => {
      assert.strictEqual(DT("random clip.mp4").kind, "FOOTAGE");
      assert.ok(DT("random clip.mp4").dest.startsWith(path.join(D, "MEDIA", "FOOTAGE")));
      assert.ok(DT("Clients/whoosh.wav").dest.startsWith(path.join(D, "MEDIA")), "звук из контейнера");
      assert.strictEqual(DT("Old LUTs").kind, "LUTS");
      assert.ok(DT("Old LUTs").isDir);
      assert.strictEqual(DT("random clip.mp4").disk, "SSD");
    });
    await t("нужное проекту, сами проекты и разложенное — не трогаем", async () => {
      assert.ok(DT("Clients/logo.png").skip, "логотип нужен проекту");
      assert.ok(!DT("Clients/Nike") && !DT("Clients/Puma") && !DT("Clients"));
      assert.ok(!DT("FOOTAGE") && !DT("MEDIA") && !DT("$RECYCLE.BIN"));
      assert.ok(!dr.tidy.some((i) => i.src.startsWith(path.join(D, "MEDIA"))));
    });
    await t("копия на другом диске — не дубликат (может быть бэкапом)", async () => {
      const dups = dr.clean.find((c) => c.id === "dups");
      assert.ok(!dups.paths.includes(backup) && !dups.groups.some((g) => g.keep === backup));
    });
    await t("отключённый диск пропущен, в итоге один диск", async () =>
      assert.deepStrictEqual(dr.disks.map((d) => d.name), ["SSD"]));
    void stray;
  }

  console.log("Проверка папки:");
  {
    const X = path.join(tmp, "Volumes", "Work");
    const xk = (rel, bytes, daysAgo, fill) => mk(path.relative(H, path.join(X, rel)), bytes, daysAgo, fill);
    const xp = (rel, refs, daysAgo) => prproj(path.relative(H, path.join(X, rel)), refs, daysAgo);
    const oldBig = xk("misc/old render.mov", 2 * 1048576, 400);
    const oldSmall = xk("misc/tiny.txt", 100, 400);                               // меньше 1 МБ — не предлагаем
    const fresh = xk("misc/new.mov", 2 * 1048576, 10);
    const neededOld = xk("assets/logo old.mov", 2 * 1048576, 500);               // старый, но нужен проекту в работе
    xp("Live/live.prproj", [neededOld], 3);
    xk("Live/Adobe Premiere Pro Video Previews/p.mxf", 3000, 1);
    xk("Live/Proxies/a_proxy.mov", 3000, 3);
    const deadFile = xk("Dead/clip.mov", 2 * 1048576, 400);                       // старый проект — его файлы можно
    xp("Dead/dead.prproj", [deadFile], 400);
    const appleDouble = xk("misc/._old render.mov", 4096, 30);
    const part = xk("misc/thing.crdownload", 500, 5);
    fs.mkdirSync(path.join(X, "empty/inner"), { recursive: true });
    const d1 = xk("misc/dup A.mov", 6 * 1048576, 20, 9);
    fs.copyFileSync(d1, path.join(X, "misc/sub/dup A copy.mov".replace("sub/", "")));
    fs.mkdirSync(path.join(X, "MEDIA/FOOTAGE"), { recursive: true });
    const inMedia = xk("MEDIA/FOOTAGE/ancient.mov", 2 * 1048576, 800);          // MEDIA тоже смотрим
    const externalUse = xk("misc/used elsewhere.wav", 2 * 1048576, 400);          // нужен проекту на Маке

    const r = await C.inspectFolder(X, { olderDays: 180, extraRefs: [externalUse] });
    const G = (id) => r.groups.find((g) => g.id === id) || { items: [] };
    const has = (id, p) => G(id).items.some((i) => i.path === p);

    await t("старое и крупное — предлагаю, мелочь и свежее — нет", async () => {
      assert.ok(has("old", oldBig) && has("old", inMedia));
      assert.ok(!has("old", oldSmall) && !has("old", fresh));
      assert.ok(!G("old").on, "старое не отмечено само");
    });
    await t("нужное проектам — не предлагаю (внутри папки и на Маке)", async () => {
      assert.ok(!has("old", neededOld) && !has("old", externalUse));
    });
    await t("файлы, подключённые в старом проекте, и сам проект — не предлагаю", async () => {
      assert.ok(!has("old", deadFile), "используется в своём проекте — не трогаем");
      assert.ok(!G("old").items.some((i) => i.path.endsWith("dead.prproj")), "файл проекта не предлагаем");
    });
    await t("кэш — да, прокси проекта в работе — не отмечены", async () => {
      assert.ok(G("cache").items.some((i) => i.path.includes("Video Previews")));
      const px = G("proxies").items.find((i) => i.path.endsWith("Proxies"));
      assert.ok(px && px.active && !G("proxies").on);
    });
    await t("мусор ._, недокачки, пустые папки (только верхняя)", async () => {
      assert.ok(has("junk", appleDouble) && has("partial", part));
      assert.deepStrictEqual(G("empty").items.map((i) => i.path), [path.join(X, "empty")]);
    });
    await t("дубли: убирается копия, остаётся оригинал", async () => {
      assert.ok(has("dups", path.join(X, "misc/dup A copy.mov")) && !has("dups", d1));
    });
    await t("подписи возраста по-русски", async () => {
      assert.match(G("old").label, /полгода|6 мес/);
      assert.match(G("old").items.find((i) => i.path === inMedia).why, /^2 года/);
    });
  }

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${passed} проверок прошло${process.exitCode ? ", есть ошибки" : ""}`);
})();

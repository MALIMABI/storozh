/*!
 * Bin
 * © 2026 MILAMABI. Все права защищены. Проприетарное ПО.
 */
// Логика раскладки: что это за файл или папка и куда его положить.
// Правила те же, что у скрипта disk_guard_scan.py, который уже обкатан на живых данных:
//   медиа          → MEDIA/<ТИП>/<месяц>/файл       (паки-папки — MEDIA/<ТИП>/<папка>, без месяца)
//   документы      → Documents/<месяц>/
//   проекты        → PROJECTS/<имя>/
//   установщики и всё прочее → MEDIA/OTHER/<месяц>/
// Месяц — когда файл появился на компьютере (дата добавления), а не когда снят.

const fs = require("fs");
const fsp = fs.promises;
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const Inst = require("./installers");

const isMac = process.platform === "darwin";
const isWin = process.platform === "win32";

const Prof = require("./professions");

// Профиль из выбранных направлений: какие типы файлов в какие папки
let PROFILE = Prof.buildProfile(["video"]);
function setProfessions(ids) { PROFILE = Prof.buildProfile(ids && ids.length ? ids : ["video"]); }
function profile() { return PROFILE; }

// Проекты узнаём по любому направлению — даже если оно не выбрано, проект растаскивать нельзя
const ALL_PROJECT_EXT = new Set(Prof.PROFESSIONS.flatMap((p) => Object.keys(p.projects || {})).concat([".fcpbundle"]));
const ALL_PACKAGE_EXT = new Set(Prof.PROFESSIONS.flatMap((p) => p.packages || []));
const isProjectExt = (ext) => ALL_PROJECT_EXT.has(ext) || ALL_PACKAGE_EXT.has(ext);
const INSTALLER = [".pkg", ".dmg", ".plugin", ".app", ".zxp", ".bundle", ".mpkg", ".aex", ".ofx", ".exe", ".msi"];
const ARCHIVE = [".zip", ".rar", ".7z"];
const PARTIAL = [".crdownload", ".download", ".part", ".partial", ".tmp", ".opdownload"];

// Пилюли в чёлке — из профиля
const categories = () => PROFILE.categories;
const INSTALLER_CHOICES = ["PLUGINS", "APPS"];

const extOf = (p) => path.extname(p).toLowerCase();
const isHidden = (name) => name.startsWith(".") || name === "Icon\r" || name === "desktop.ini" || name === "Thumbs.db";

function defaultRoots() {
  const home = os.homedir();
  return {
    media: path.join(home, "MEDIA"),
    docs: path.join(home, "Documents"),
    projects: path.join(home, "PROJECTS"),
  };
}

// Временное: скриншоты, записи экрана, видео и звуки, скачанные из соцсетей под рилс.
// Такие файлы нужны на день-два — они едут в MEDIA/TEMP, а Уборка предложит убрать их через пару недель.
const TEMP_NAME = /^(Снимок экрана|Скриншот|Screenshot|Screen Shot|CleanShot|Запись экрана|Screen Recording|ScreenRecording|RPReplay|Simulator Screen)/i;
const TEMP_SOURCE = /(ssstik|snaptik|savefrom|ssyoutube|tiktok|snapinsta|igram|instasave|reels?[_ -]|yt1s|y2mate|ytmp3|cobalt|savetik|musicaldown)/i;
const TEMP_EXT = new Set([".png", ".jpg", ".jpeg", ".heic", ".gif", ".webp", ".mov", ".mp4", ".m4v", ".webm", ".mp3", ".m4a", ".wav", ".aac", ".ogg"]);
function isTemp(name) {
  return TEMP_EXT.has(extOf(name)) && (TEMP_NAME.test(name) || TEMP_SOURCE.test(name));
}

function kindOfExt(ext) {
  if (isProjectExt(ext)) return "PROJECT";
  return PROFILE.ext.get(ext) || "OTHER";
}

/* ---------- длительность звука: звук или музыка ---------- */

function run(cmd, args, timeout = 8000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true }, (err, stdout) => resolve(err ? null : String(stdout)));
  });
}

// Длительность WAV по заголовку — работает на любой системе
async function wavSeconds(file) {
  let fh;
  try {
    fh = await fsp.open(file, "r");
    const buf = Buffer.alloc(4096);
    const { bytesRead } = await fh.read(buf, 0, 4096, 0);
    if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") return null;
    let pos = 12, byteRate = 0;
    while (pos + 8 <= bytesRead) {
      const id = buf.toString("ascii", pos, pos + 4);
      const size = buf.readUInt32LE(pos + 4);
      if (id === "fmt ") byteRate = buf.readUInt32LE(pos + 16);
      if (id === "data" && byteRate) return size / byteRate;
      pos += 8 + size + (size % 2);
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fh) await fh.close();
  }
}

async function audioSeconds(file) {
  if (isMac) {
    const out = await run("mdls", ["-raw", "-name", "kMDItemDurationSeconds", file]);
    const n = parseFloat(out);
    if (Number.isFinite(n) && n > 0) return n;
  }
  if (extOf(file) === ".wav") return wavSeconds(file);
  return null;
}

// Короче 30 с — звук, длиннее 60 с — музыка, между — спрашиваем
async function audioKind(file) {
  const sec = await audioSeconds(file);
  if (sec != null) {
    if (sec <= 30) return { kind: "SOUND" };
    if (sec >= 60) return { kind: "MUSIC" };
    return { kind: sec > 45 ? "MUSIC" : "SOUND", ask: ["SOUND", "MUSIC", "TEMP"], seconds: sec };
  }
  const size = (await fsp.stat(file)).size;
  const mb = size / 1048576;
  if (mb < 2) return { kind: "SOUND" };
  if (mb > 6) return { kind: "MUSIC" };
  return { kind: mb > 4 ? "MUSIC" : "SOUND", ask: ["SOUND", "MUSIC", "TEMP"] };
}

/* ---------- что это ---------- */

async function walk(dir, onFile, limit = 20000) {
  let count = 0;
  const stack = [dir];
  while (stack.length && count < limit) {
    const cur = stack.pop();
    let entries;
    try { entries = await fsp.readdir(cur, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (isHidden(e.name)) continue;
      const full = path.join(cur, e.name);
      if (e.isDirectory()) {
        if (onFile(full, e.name, true) === false) return;
        if (!INSTALLER.includes(extOf(e.name))) stack.push(full);
      } else if (e.isFile()) {
        count++;
        if (onFile(full, e.name, false) === false) return;
      }
    }
  }
}

async function classifyFolder(dir) {
  const name = path.basename(dir).toLowerCase();
  let marker = null;
  const count = {};
  await walk(dir, (full, n, isDir) => {
    const ext = extOf(n);
    if (Inst.PLUGIN_EXT.includes(ext)) { marker = "PLUGINS"; return; }
    if (Inst.INSTALLER_EXT.includes(ext)) { if (marker !== "PLUGINS") marker = "INSTALLER"; return; }
    if (INSTALLER.includes(ext) || ARCHIVE.includes(ext)) { marker = marker || "OTHER"; return; }
    if (isDir) return;
    if (isProjectExt(ext)) { marker = "PROJECT"; return false; }
    const k = kindOfExt(ext);
    count[k] = (count[k] || 0) + 1;
  });
  if (marker === "PROJECT") return { kind: "PROJECT" };
  if (marker === "PLUGINS") return { kind: "PLUGINS" };
  if (marker === "INSTALLER") return { kind: Inst.guess(path.basename(dir)), ask: INSTALLER_CHOICES, installer: true };
  if (marker === "OTHER") return { kind: "OTHER" };
  const total = Object.values(count).reduce((a, b) => a + b, 0);
  if (!total) return { kind: "EMPTY" };
  // подсказки по названию: пак LUT'ов с демо-роликом внутри не уедет в FOOTAGE
  for (const [cat, keys] of PROFILE.hints) if (keys.some((k) => name.includes(k))) return { kind: cat };
  const media = total - (count.DOCS || 0) - (count.OTHER || 0);
  if (media < 0.6 * total) return { kind: (count.DOCS || 0) >= (count.OTHER || 0) ? "DOCS" : "OTHER" };
  if (count.AUDIO) {
    // в паке со звуками: много коротких файлов — SOUND, иначе MUSIC
    count[count.AUDIO >= 10 ? "SOUND" : "MUSIC"] = count.AUDIO;
    delete count.AUDIO;
  }
  for (const c of ["LUTS", "PRESETS"]) if (count[c] && count[c] >= (count.FOOTAGE || 0) + (count.RAW || 0)) return { kind: c };
  const media_only = Object.entries(count).filter(([k]) => k !== "DOCS" && k !== "OTHER");
  media_only.sort((a, b) => b[1] - a[1]);
  return { kind: media_only[0][0] };
}

async function classify(p) {
  const st = await fsp.stat(p);
  const ext = extOf(p);
  if (st.isDirectory() && !INSTALLER.includes(ext) && !isProjectExt(ext)) return { ...(await classifyFolder(p)), isDir: true };
  if (isProjectExt(ext)) return { kind: "PROJECT", isDir: st.isDirectory() };
  if (Inst.PLUGIN_EXT.includes(ext)) return { kind: "PLUGINS", isDir: st.isDirectory() };
  if (Inst.INSTALLER_EXT.includes(ext)) {
    // плагин или программа — спросим, а по названию только подсветим догадку
    return { kind: Inst.guess(path.basename(p)), ask: INSTALLER_CHOICES, installer: true, isDir: st.isDirectory() };
  }
  if (!st.isDirectory() && isTemp(path.basename(p))) return { kind: "TEMP", isDir: false };
  if (PROFILE.ext.get(ext) === "AUDIO") return { ...(await audioKind(p)), isDir: false };
  return { kind: kindOfExt(ext), isDir: st.isDirectory() };
}

/* ---------- файлы-спутники (.xmp, .aae…) ---------- */

// Спутники файла: IMG_1234.xmp и IMG_1234.CR3.xmp рядом с IMG_1234.CR3
function companions(file) {
  const list = PROFILE.sidecars;
  if (!list.length) return [];
  const dir = path.dirname(file);
  const name = path.basename(file);
  const stem = name.slice(0, name.length - path.extname(name).length);
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  const lower = new Map(names.map((n) => [n.toLowerCase(), n]));
  const out = [];
  for (const ext of list) {
    for (const cand of [stem + ext, name + ext]) {
      const real = lower.get(cand.toLowerCase());
      if (real && real !== name) out.push(path.join(dir, real));
    }
  }
  return [...new Set(out)];
}

// Это спутник, у которого рядом лежит «главный» файл? Тогда он едет с ним, а не сам по себе
function isSidecar(file) {
  const ext = extOf(file);
  if (!PROFILE.sidecars.includes(ext)) return false;
  const dir = path.dirname(file);
  const base = path.basename(file, path.extname(file));
  const stem = base.toLowerCase();
  let names;
  try { names = fs.readdirSync(dir); } catch { return false; }
  return names.some((n) => {
    const l = n.toLowerCase();
    if (l === path.basename(file).toLowerCase() || PROFILE.sidecars.includes(extOf(n))) return false;
    return l === stem || l.slice(0, l.length - path.extname(l).length) === stem;
  });
}

// Переносит файл вместе со спутниками
async function moveWithCompanions(src, dest) {
  const comps = companions(src);
  const moved = await move(src, dest);
  const out = [];
  for (const c of comps) {
    if (!fs.existsSync(c)) continue;
    const target = await unique(path.join(path.dirname(moved), path.basename(c)));
    out.push({ from: c, dest: await move(c, target) });
  }
  return { dest: moved, companions: out };
}

/* ---------- куда ---------- */

async function dateAdded(p) {
  if (isMac) {
    const out = await run("mdls", ["-raw", "-name", "kMDItemDateAdded", p]);
    const m = out && out.match(/^(\d{4})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}`;
  }
  const st = await fsp.stat(p);
  const d = st.birthtimeMs > 0 ? st.birthtime : st.mtime;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

async function destFor(p, kind, isDir, roots) {
  const name = path.basename(p);
  if (kind === "PROJECT") {
    return isDir ? path.join(roots.projects, name)
      : path.join(roots.projects, path.basename(name, path.extname(name)), name);
  }
  const month = await dateAdded(p);
  if (kind === "DOCS") return path.join(roots.docs, month, name);
  if (kind === "OTHER") return path.join(roots.media, "OTHER", month, name);
  // установщики — библиотекой, без разбивки по месяцам
  if (kind === "PLUGINS" || kind === "APPS") return path.join(roots.media, kind, name);
  // медиа: пак-папка — целиком без месяца, отдельный файл — по месяцу
  return isDir ? path.join(roots.media, kind, name) : path.join(roots.media, kind, month, name);
}

async function exists(p) {
  try { await fsp.lstat(p); return true; } catch { return false; }
}

async function unique(dest) {
  if (!(await exists(dest))) return dest;
  const ext = path.extname(dest);
  const stem = ext ? dest.slice(0, -ext.length) : dest;
  for (let i = 2; ; i++) {
    const cand = `${stem} (${i})${ext}`;
    if (!(await exists(cand))) return cand;
  }
}

/* ---------- перенос ---------- */

async function sizeOf(p) {
  const st = await fsp.lstat(p);
  if (!st.isDirectory()) return st.size;
  let total = 0;
  await walk(p, (full, n, isDir) => { if (!isDir) total += fs.statSync(full).size; }, Infinity);
  return total;
}

// Переносит src в dest. На одном диске — мгновенно (rename).
// С другого диска — копия, сверка размера и только потом удаление оригинала.
async function move(src, dest) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  try {
    await fsp.rename(src, dest);
    return dest;
  } catch (e) {
    if (e.code !== "EXDEV") throw e;
  }
  const before = await sizeOf(src);
  await fsp.cp(src, dest, { recursive: true, preserveTimestamps: true, errorOnExist: true, force: false });
  const after = await sizeOf(dest);
  if (after !== before) {
    await fsp.rm(dest, { recursive: true, force: true });
    throw new Error("копия не совпала с оригиналом — оригинал не тронут");
  }
  await fsp.rm(src, { recursive: true, force: true });
  return dest;
}

/* ---------- архивы ---------- */

// Распаковывает .zip рядом с ним и возвращает путь к тому, что внутри
async function unpackZip(zip) {
  const base = path.basename(zip, path.extname(zip));
  const out = await unique(path.join(path.dirname(zip), `${base} — распаковка`));
  await fsp.mkdir(out, { recursive: true });
  let ok;
  if (isMac) ok = await run("ditto", ["-x", "-k", zip, out], 600000);
  else if (isWin) ok = await run("powershell.exe", ["-NoProfile", "-Command",
    `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${out.replace(/'/g, "''")}' -Force`], 600000);
  else ok = await run("unzip", ["-q", zip, "-d", out], 600000);
  if (ok == null) {
    await fsp.rm(out, { recursive: true, force: true });
    return null;
  }
  // мусор от архиваторов
  await fsp.rm(path.join(out, "__MACOSX"), { recursive: true, force: true });
  const inner = (await fsp.readdir(out)).filter((n) => !isHidden(n));
  if (inner.length === 1 && (await fsp.stat(path.join(out, inner[0]))).isDirectory()) {
    // внутри одна папка — её и берём, обёртку убираем
    const single = await unique(path.join(path.dirname(zip), inner[0]));
    await fsp.rename(path.join(out, inner[0]), single);
    await fsp.rm(out, { recursive: true, force: true });
    return single;
  }
  if (inner.length === 1) {
    const single = await unique(path.join(path.dirname(zip), inner[0]));
    await fsp.rename(path.join(out, inner[0]), single);
    await fsp.rm(out, { recursive: true, force: true });
    return single;
  }
  const named = await unique(path.join(path.dirname(zip), base));
  await fsp.rename(out, named);
  return named;
}

/* ---------- план для одного файла ---------- */

// Возвращает план: что это, куда поедет, нужно ли спросить пользователя.
async function plan(p, roots = defaultRoots(), forced = null) {
  const info = await classify(p);
  let kind = forced || info.kind;
  if (kind === "AUDIO") kind = "SOUND";
  if (kind === "EMPTY") return { src: p, kind, isDir: true, dest: null };
  const dest = await unique(await destFor(p, kind, info.isDir, roots));
  return {
    src: p,
    kind,
    isDir: info.isDir,
    dest,
    ask: forced ? null : info.ask || null,
    installer: !!info.installer,
    archive: !info.isDir && extOf(p) === ".zip",
  };
}

// Файл ещё скачивается?
// Файл ещё качается? Браузеры пишут во временные файлы с особыми именами.
function isPartial(name) {
  const e = extOf(name);
  return PARTIAL.includes(e) || name.endsWith(".download") || name.endsWith("~") ||
    /^(Unconfirmed|Не подтверждено|Неподтвержд)/i.test(name) || /\.(!ut|!qb|aria2|crswap|sb-[a-z0-9]+)$/i.test(name);
}

// Один ли это диск (перенос мгновенный, архив места не освободит)
function sameDisk(a, b) {
  try { return fs.statSync(a).dev === fs.statSync(b).dev; } catch { return false; }
}

module.exports = {
  sameDisk, setProfessions, profile, categories, companions, isSidecar, moveWithCompanions, isProjectExt,
  defaultRoots, classify, classifyFolder, plan, destFor, unique, move, unpackZip,
  dateAdded, audioKind, wavSeconds, isPartial, isHidden, extOf, sizeOf, isTemp,
};

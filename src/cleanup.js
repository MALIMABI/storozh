/*!
 * Bin
 * © 2026 MALIMABI. Все права защищены. Проприетарное ПО.
 */
// Уборка: тот же движок, что у скрипта disk_guard_scan.py, обкатанного на живых данных,
// только на JavaScript — чтобы работало и на Mac, и на Windows без Python.
//
//   scan()            — что можно почистить, что разложить, какие проекты где
//   trashPaths()      — в Корзину (через систему, с «Вернуть»)
//   archiveProject()  — копия на другой диск без кэша и прокси, сверка, оригинал в Корзину

const fs = require("fs");
const fsp = fs.promises;
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");
const S = require("./sorter");
const Inst = require("./installers");

const isMac = process.platform === "darwin";
const isWin = process.platform === "win32";
const DAY = 86400000;
const MB = 1048576;

// форматы проектов — из выбранных направлений (см. professions.js)
const projectExt = () => S.profile().projects;
const GENERIC_PARENT = new Set(["project", "projects", "проект", "проекты", "premiere", "prproj", "pr",
  "ae", "after effects", "aftereffects", "resolve", "davinci", "edit", "монтаж"]);
const AUTOSAVE_DIRS = new Set(["Adobe Premiere Pro Auto-Save", "Adobe After Effects Auto-Save"]);
const CACHE_DIRS = new Set(["Adobe Premiere Pro Video Previews", "Adobe Premiere Pro Audio Previews",
  "Media Cache", "Media Cache Files", "CacheClip"]);
const PROXY_DIRS = new Set(["Proxies", "Proxy", "ProxyMedia", "OptimizedMedia"]);
const CACHE_EXT = new Set([".pek", ".cfa", ".ims", ".mcdb"]);
const SKIP_SUFFIX = [".app", ".fcpbundle", ".photoslibrary", ".bundle", ".framework", ".plugin"];

function home() { return os.homedir(); }

function defaultRoots() {
  const h = home();
  const roots = ["PROJECTS", "Movies", "Videos", "Pictures", "Music", "Desktop", "Documents", "Downloads"]
    .map((d) => path.join(h, d)).filter((d) => fs.existsSync(d));
  return roots;
}

// Внешние диски и флешки: на Маке — /Volumes (кроме системного), на Windows — буквы кроме C:
const SYSTEM_VOLUMES = new Set(["Recovery", "Preboot", "VM", "Update", "Data", "com.apple.TimeMachine.localsnapshots"]);
function listDisks() {
  const out = [];
  const add = (p, name) => {
    try {
      const s = fs.statfsSync ? fs.statfsSync(p) : null;
      out.push({ path: p, name, free: s ? s.bavail * s.bsize : null, total: s ? s.blocks * s.bsize : null });
    } catch { /* не читается — пропускаем */ }
  };
  if (isMac) {
    let names = [];
    try { names = fs.readdirSync("/Volumes"); } catch { /* ок */ }
    for (const n of names) {
      if (n.startsWith(".") || SYSTEM_VOLUMES.has(n)) continue;
      const p = path.join("/Volumes", n);
      try { if (fs.realpathSync(p) === "/") continue; } catch { continue; }    // системный диск — это и есть Мак
      add(p, n);
    }
  } else if (isWin) {
    const sys = (process.env.SystemDrive || "C:").toUpperCase();
    for (const l of "DEFGHIJKLMNOPQRSTUVWXYZ") {
      const d = l + ":";
      if (d === sys) continue;
      if (fs.existsSync(d + "\\")) add(d + "\\", `Диск ${d}`);
    }
  }
  return out;
}

// Папки на внешних дисках, куда Bin внутрь не смотрит
const DISK_SKIP = new Set(["$RECYCLE.BIN", "System Volume Information", "Архив проектов", "Backups.backupdb", "lost+found"]);
// Корни для раскладки на диске: всё остаётся на том же диске
function diskRoots(disk) {
  return { media: path.join(disk, "MEDIA"), docs: path.join(disk, "Documents"), projects: path.join(disk, "PROJECTS") };
}
const diskOf = (p, disks) => disks.find((d) => under(p, d.replace(/[\\/]+$/, "")) || p.startsWith(d));

function globalCaches() {
  return S.profile().caches().filter(([, p]) => p && fs.existsSync(p));
}

function excluded() {
  const h = home();
  return new Set([
    path.join(h, "Documents", "Adobe"),
    path.join(h, "Movies", "CapCut", "User Data", "Cache"),
    path.join(h, "Documents", "Topaz VideoAI Projects"),
    path.join(h, "MEDIA"),
  ]);
}

const under = (p, dir) => p === dir || p.startsWith(dir + path.sep);
const skipDirName = (n) => n.startsWith(".") || SKIP_SUFFIX.some((s) => n.toLowerCase().endsWith(s));

/* ---------- обход файлов ---------- */

// Один проход по всем папкам: файлы с размером и датой. Служебное пропускаем.
async function collect(roots, onProgress, signal, found = { innerCaches: [] }, disks = [], o = {}) {
  const files = [];
  const prof = S.profile();
  const packages = new Set(Object.keys(prof.projects).concat(prof.packages));
  const seen = new Set();
  const ex = o.all ? new Set() : excluded();                              // проверка папки смотрит и MEDIA
  for (const d of disks) ex.add(path.join(d, "MEDIA"));                  // уже разложенное на диске
  for (const base of roots) {
    const stack = [base];
    const vol = disks.includes(base) ? base : "";                          // на каком диске: "" — Мак
    let n = 0;
    while (stack.length) {
      if (signal && signal.aborted) throw new Error("отменено");
      const dir = stack.pop();
      if (++n % 200 === 0 && onProgress) onProgress(`Смотрю ${dir.replace(home(), "~")}`);
      let entries;
      try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isSymbolicLink()) continue;
        if (e.isDirectory()) {
          // кэш внутри папок (превью каталога Lightroom) — в Чистку, внутрь не идём
          const ic = prof.innerCaches.find((c) => e.name.endsWith(c.suffix) && !e.name.endsWith(c.not));
          if (ic) { found.innerCaches.push({ ...ic, path: full }); continue; }
          // проект-пакет (Logic .logicx, каталог Capture One, библиотека Final Cut) — это один «файл»
          const pext = path.extname(e.name).toLowerCase();
          if (packages.has(pext)) {
            let st;
            try { st = await fsp.stat(full); } catch { continue; }
            files.push({ path: full, size: 0, mtime: st.mtimeMs, base, vol, pkg: true });
            continue;
          }
          if (skipDirName(e.name) || ex.has(full) || DISK_SKIP.has(e.name) || AUTOSAVE_DIRS.has(e.name) || CACHE_DIRS.has(e.name) || PROXY_DIRS.has(e.name)) continue;
          stack.push(full);
        } else if (e.isFile() && !e.name.startsWith(".")) {
          let st;
          try { st = await fsp.stat(full); } catch { continue; }
          const key = `${st.dev}:${st.ino}`;
          if (seen.has(key)) continue;
          seen.add(key);
          files.push({ path: full, size: st.size, mtime: st.mtimeMs, base, vol });
        }
      }
    }
  }
  return files;
}

/* ---------- проекты ---------- */

function findProjects(files, roots) {
  const cand = new Map();
  for (const f of files) {
    const ext = path.extname(f.path).toLowerCase();
    const PROJECT_EXT = projectExt();
    if (!PROJECT_EXT[ext] && !(f.pkg && PACKAGE_APP[ext]) || path.basename(f.path).startsWith("._")) continue;
    let root = path.dirname(f.path);
    if (GENERIC_PARENT.has(path.basename(root).toLowerCase()) && root !== f.base) root = path.dirname(root);
    const c = cand.get(root) || { apps: new Set(), files: [] };
    c.apps.add(PROJECT_EXT[ext] || PACKAGE_APP[ext]);
    c.files.push(f.path);
    cand.set(root, c);
  }
  // корень сканирования и папка с 2+ отдельными проектами — контейнер, не проект
  const bases = new Set(roots);
  const keys = [...cand.keys()];
  for (const [p, c] of cand) {
    const subs = new Set(keys.filter((q) => q.startsWith(p + path.sep)).map((q) => path.relative(p, q).split(path.sep)[0]));
    c.loose = bases.has(p) || subs.size >= 2;
  }
  const merged = new Map();
  for (const p of keys.sort((a, b) => a.length - b.length)) {
    const parent = [...merged.keys()].find((m) => !merged.get(m).loose && p.startsWith(m + path.sep));
    if (parent) {
      const m = merged.get(parent);
      cand.get(p).apps.forEach((a) => m.apps.add(a));
      m.files.push(...cand.get(p).files);
    } else merged.set(p, cand.get(p));
  }
  return merged;
}

async function analyzeProject(root, loose, opts) {
  const res = { path: root, name: path.basename(root), live: 0, cache: 0, proxies: 0, latest: 0, latestFile: null,
    cachePaths: [], proxyPaths: [], autosaves: [] };
  const now = Date.now();
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (AUTOSAVE_DIRS.has(e.name)) res.autosaves.push(...(await listFiles(full)));
        else if (CACHE_DIRS.has(e.name)) { res.cache += await S.sizeOf(full); res.cachePaths.push(full); }
        else if (PROXY_DIRS.has(e.name)) { res.proxies += await S.sizeOf(full); res.proxyPaths.push(full); }
        else if (!loose && !skipDirName(e.name)) stack.push(full);
        continue;
      }
      if (!e.isFile() || e.name === ".DS_Store" || e.name.startsWith("._")) continue;
      let st;
      try { st = await fsp.stat(full); } catch { continue; }
      const ext = path.extname(e.name).toLowerCase();
      if (CACHE_EXT.has(ext)) { res.cache += st.size; res.cachePaths.push(full); continue; }
      if (loose && !projectExt()[ext]) continue;
      res.live += st.size;
      if (st.mtimeMs > now + DAY) continue;                 // дата из будущего — сбитые часы камеры
      if (st.mtimeMs > res.latest) { res.latest = st.mtimeMs; res.latestFile = path.relative(root, full); }
    }
  }
  res.autosaves.sort((a, b) => b.mtime - a.mtime);
  res.oldAutosaves = res.autosaves.filter((a, i) => i >= opts.keepAutosaves && a.mtime < now - opts.autosaveDays * DAY);
  res.age = res.latest ? Math.floor((now - res.latest) / DAY) : 9999;
  res.status = res.age >= opts.archiveDays ? "archive" : res.age >= opts.activeDays ? "cooling" : "active";
  res.total = res.live + res.cache + res.proxies + res.autosaves.reduce((s, a) => s + a.size, 0);
  return res;
}

async function listFiles(dir) {
  const out = [];
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries;
    try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.isFile() && !e.name.startsWith(".")) {
        try { const st = await fsp.stat(full); out.push({ path: full, size: st.size, mtime: st.mtimeMs }); } catch { /* ок */ }
      }
    }
  }
  return out;
}

/* ---------- какие файлы используются в проектах ---------- */

const PACKAGE_APP = { ".logicx": "Logic", ".band": "GarageBand", ".cocatalog": "Capture One", ".fcpbundle": "Final Cut" };

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// абсолютные пути к файлам: /Users/…, /Volumes/…, C:\…, плюс домашняя папка, где бы она ни была
function pathRe(extra = []) {
  const more = extra.map((d) => "|" + escRe(d.replace(/[\\/]+$/, "") + path.sep)).join("");
  return new RegExp(`((?:\\/(?:Users|Volumes)\\/|[A-Za-z]:\\\\|${escRe(home() + path.sep)}${more})[^<>"\\x00\\r\\n]+?\\.[A-Za-z0-9]{2,5})(?=[<"\\x00\\r\\n]|$)`, "g");
}
const unescapeXml = (s) => s.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" }[e]));

const MAX_READ = 300 * MB;

// Проекты читаем потоком, кусками по 4 МБ: распакованный .prproj бывает в гигабайты,
// целиком в память его тащить нельзя — так Bin падал на больших проектах.
const CHUNK = 4 * MB;
async function eachProjectText(pf, onText) {
  let st;
  try { st = await fsp.stat(pf); } catch { return; }
  if (st.isDirectory() || st.size > MAX_READ) return;       // пакеты (Logic) — внутрь не читаем
  let gz = false;
  try {
    const fh = await fsp.open(pf, "r");
    const head = Buffer.alloc(2);
    await fh.read(head, 0, 2, 0);
    await fh.close();
    gz = head[0] === 0x1f && head[1] === 0x8b;
  } catch { return; }
  await new Promise((resolve) => {
    let src = fs.createReadStream(pf, { highWaterMark: CHUNK });
    const stream = gz ? src.pipe(zlib.createGunzip({ chunkSize: 1 * MB })) : src;
    let tail8 = "", tail16 = "", odd = null, total = 0;
    const done = () => { src.destroy(); resolve(); };
    stream.on("data", (buf) => {
      total += buf.length;
      if (total > MAX_UNPACKED) { done(); return; }
      // пути бывают и в UTF-8 (Premiere, Ableton, After Effects), и в UTF-16 (Cinema 4D, FL Studio)
      const t8 = tail8 + buf.toString("utf8");
      let b16 = odd ? Buffer.concat([odd, buf]) : buf;
      odd = b16.length % 2 ? b16.subarray(b16.length - 1) : null;
      if (odd) b16 = b16.subarray(0, b16.length - 1);
      const t16 = tail16 + b16.toString("utf16le");
      try { onText(t8); onText(t16); } catch { /* битый кусок — дальше */ }
      tail8 = t8.slice(-1024); tail16 = t16.slice(-1024);
    });
    stream.on("end", done);
    stream.on("error", done);
    src.on("error", done);
  });
}
const MAX_UNPACKED = 3 * 1024 * MB;

// для совместимости: небольшой текст проекта целиком (только для мелких файлов)
async function readProjectText(pf) {
  const parts = [];
  let len = 0;
  await eachProjectText(pf, (t) => { if (len < 64 * MB) { parts.push(t); len += t.length; } });
  return parts.join("\n");
}

async function projectRefs(projectFiles, onProgress, disks = []) {
  const paths = new Map();
  const names = new Map();
  const re = pathRe(disks);
  let i = 0;
  for (const pf of projectFiles) {
    if (onProgress && ++i % 5 === 0) onProgress(`Читаю проекты ${i}/${projectFiles.length}`);
    await eachProjectText(pf, (text) => {
      for (const m of text.matchAll(re)) {
        const ref = unescapeXml(m[1]);
        if (!paths.has(ref)) paths.set(ref, new Set());
        paths.get(ref).add(pf);
        const nm = path.basename(ref).toLowerCase();
        if (!names.has(nm)) names.set(nm, new Set());
        names.get(nm).add(pf);
      }
    });
  }
  return { paths, names };
}

// Каталоги Lightroom и Capture One помнят папки с фото: «корень» (абсолютный путь)
// и папки относительно него. Базы большие — читаем потоком. Возвращаем:
//   abs — абсолютные папки, rel — относительные пути (wedding/, 2025/shoot/…)
const dirRe = () => new RegExp(`((?:\\/(?:Users|Volumes)\\/|[A-Za-z]:[\\\\/]|${escRe(home() + path.sep)})[^\\x00-\\x1f"<>|]{1,400}?[\\\\/])(?=[\\x00-\\x1f]|$)`, "g");
const REL_RE = /(?:^|[\x00-\x1f])([^\x00-\x1f\/\\"<>|:]{1,200}(?:\/[^\x00-\x1f\/\\"<>|:]{1,200}){0,8}\/)(?=[\x00-\x1f]|$)/g;
async function catalogRoots(catalogFiles) {
  const abs = new Map();
  const rel = new Set();
  for (const file of catalogFiles) {
    let fh;
    try {
      fh = await fsp.open(file, "r");
      const size = (await fh.stat()).size;
      const chunk = Buffer.alloc(8 * MB);
      let tail = "";
      for (let pos = 0; pos < size; pos += chunk.length) {
        const { bytesRead } = await fh.read(chunk, 0, chunk.length, pos);
        const text = tail + chunk.subarray(0, bytesRead).toString("utf8");
        for (const m of text.matchAll(dirRe())) {
          let dir = m[1].replace(/[\\/]+$/, "");
          if (path.sep === "\\") dir = dir.replace(/\//g, "\\");
          if (dir.length > 3) abs.set(dir, file);
        }
        if (rel.size < 200000) for (const m of text.matchAll(REL_RE)) rel.add(m[1].replace(/\/$/, ""));
        tail = text.slice(-2048);
      }
    } catch { /* каталог занят или повреждён — пропускаем */ } finally { if (fh) await fh.close(); }
  }
  return { abs, rel };
}

// Какие папки на Рабочем столе и в Загрузках нельзя трогать из-за каталогов
function protectedByCatalogs(cat, bases) {
  const out = new Map();                                  // папка → файл каталога
  const loose = new Map();                                // корень каталога = сама папка Загрузок/Стола
  if (!cat) return { dirs: out, loose };
  const tops = new Map(bases.map((b) => { try { return [b, new Set(fs.readdirSync(b))]; } catch { return [b, new Set()]; } }));
  for (const [root, file] of cat.abs) {
    const base = bases.find((b) => under(b, root));       // корень выше или равен Загрузкам/Столу
    if (!base) { out.set(root, file); continue; }
    if (root === base) loose.set(base, file);
    for (const r of cat.rel) {
      const d = path.join(root, ...r.split("/"));
      if (!under(d, base) || d === base) continue;
      const first = path.relative(base, d).split(path.sep)[0];
      if (tops.get(base).has(first) && fs.existsSync(d)) out.set(d, file);
    }
  }
  return { dirs: out, loose };
}

async function findCatalogFiles(files) {
  const exts = S.profile().catalogs;
  if (!exts.length) return [];
  const out = files.filter((f) => !f.pkg && exts.includes(path.extname(f.path).toLowerCase())).map((f) => f.path);
  // Capture One: база лежит внутри пакета .cocatalog
  for (const f of files.filter((x) => x.pkg && x.path.toLowerCase().endsWith(".cocatalog"))) {
    try {
      for (const n of await fsp.readdir(f.path)) if (n.toLowerCase().endsWith(".cocatalogdb")) out.push(path.join(f.path, n));
    } catch { /* ок */ }
  }
  return out;
}

/* ---------- дубликаты ---------- */

async function quickHash(file, size) {
  const h = crypto.createHash("sha1").update(String(size));
  let fh;
  try {
    fh = await fsp.open(file, "r");
    const buf = Buffer.alloc(MB);
    for (const off of [0, Math.max(0, Math.floor(size / 2) - MB / 2), Math.max(0, size - MB)]) {
      const { bytesRead } = await fh.read(buf, 0, MB, off);
      h.update(buf.subarray(0, bytesRead));
    }
    return h.digest("hex");
  } catch { return null; } finally { if (fh) await fh.close(); }
}

// Полная побайтовая сверка — перед тем как отправить копию в Корзину
async function sameContent(a, b) {
  const [sa, sb] = await Promise.all([fsp.stat(a), fsp.stat(b)]);
  if (sa.size !== sb.size) return false;
  const [fa, fb] = await Promise.all([fsp.open(a, "r"), fsp.open(b, "r")]);
  try {
    const ba = Buffer.alloc(4 * MB), bb = Buffer.alloc(4 * MB);
    for (let pos = 0; pos < sa.size;) {
      const [ra, rb] = await Promise.all([fa.read(ba, 0, ba.length, pos), fb.read(bb, 0, bb.length, pos)]);
      if (ra.bytesRead !== rb.bytesRead || !ba.subarray(0, ra.bytesRead).equals(bb.subarray(0, rb.bytesRead))) return false;
      if (!ra.bytesRead) break;
      pos += ra.bytesRead;
    }
    return true;
  } finally { await fa.close(); await fb.close(); }
}

async function findDuplicates(files, minSize, onProgress) {
  const bySize = new Map();
  // ключ — размер и диск: копия на другом диске может быть бэкапом, её не трогаем
  for (const f of files) {
    if (f.size < minSize) continue;
    const k = `${f.size}:${f.vol || ""}`;
    (bySize.get(k) || bySize.set(k, []).get(k)).push(f.path);
  }
  const groups = [];
  const cand = [...bySize].filter(([, ps]) => ps.length > 1);
  let i = 0;
  for (const [key, ps] of cand) {
    const size = +key.split(":")[0];
    if (onProgress && ++i % 20 === 0) onProgress(`Сравниваю похожие файлы ${i}/${cand.length}`);
    const byHash = new Map();
    for (const p of ps) {
      const h = await quickHash(p, size);
      if (h) (byHash.get(h) || byHash.set(h, []).get(h)).push(p);
    }
    for (const g of byHash.values()) if (g.length > 1) groups.push({ size, paths: g });
  }
  return groups.sort((a, b) => b.size * (b.paths.length - 1) - a.size * (a.paths.length - 1));
}

/* ---------- полный осмотр ---------- */

const DEFAULTS = { activeDays: 30, archiveDays: 90, keepAutosaves: 5, autosaveDays: 14, minDupMB: 5 };

async function scan({ roots = defaultRoots(), disks = [], onProgress = () => {}, signal, mediaRoot, tempDays } = {}, o = {}) {
  const opts = { ...DEFAULTS, ...o };
  const now = Date.now();
  disks = disks.filter((d) => fs.existsSync(d));                          // отключённые пропускаем
  roots = roots.concat(disks.filter((d) => !roots.includes(d)));
  onProgress("Собираю список файлов…");
  const found0 = { innerCaches: [] };
  const files = await collect(roots, onProgress, signal, found0, disks);

  onProgress("Ищу проекты…");
  const found = findProjects(files, roots);
  const projects = [];
  for (const [root, meta] of found) {
    const p = await analyzeProject(root, meta.loose, opts);
    p.apps = [...meta.apps];
    p.loose = meta.loose;
    p.projectFiles = meta.files;
    if (p.loose) p.name = `Файлы проектов прямо в «${path.basename(root)}»`;
    projects.push(p);
  }

  onProgress("Читаю, какие файлы используются в проектах…");
  const refs = await projectRefs(projects.flatMap((p) => p.projectFiles), onProgress, disks);
  const catalogs = await findCatalogFiles(files);
  if (catalogs.length) onProgress("Читаю каталоги Lightroom / Capture One…");
  refs.catalogRoots = await catalogRoots(catalogs);
  const used = (p) => refs.paths.has(p) || refs.names.has(path.basename(p).toLowerCase());

  // кэши программ
  const caches = [];
  for (const [label, dir, app] of globalCaches()) {
    let inner = [];
    try { inner = (await fsp.readdir(dir)).filter((n) => n !== ".DS_Store").map((n) => path.join(dir, n)); } catch { /* ок */ }
    const size = await sumSizes(inner);
    if (size) caches.push({ id: "cache:" + label, label, app, paths: inner, size });
  }
  // кэш внутри папок: превью каталогов Lightroom
  const byLabel = new Map();
  for (const ic of found0.innerCaches) {
    const c = byLabel.get(ic.label) || { id: "cache:" + ic.label, label: ic.label, app: ic.app, paths: [], size: 0 };
    c.paths.push(ic.path);
    c.size += await S.sizeOf(ic.path).catch(() => 0);
    byLabel.set(ic.label, c);
  }
  caches.push(...byLabel.values());
  const projCache = projects.flatMap((p) => p.cachePaths);
  const projCacheSize = projects.reduce((s, p) => s + p.cache, 0);
  if (projCacheSize) caches.push({ id: "cache:projects", label: "Кэш превью в проектах", app: "Premiere", paths: projCache, size: projCacheSize });

  // автосейвы: в проектах и общие в Документах
  const autos = projects.flatMap((p) => p.oldAutosaves);
  const docsAdobe = path.join(home(), "Documents", "Adobe");
  if (fs.existsSync(docsAdobe)) {
    const all = (await listFiles(docsAdobe)).filter((f) => /Auto-Save/.test(f.path)).sort((a, b) => b.mtime - a.mtime);
    autos.push(...all.filter((a, i) => i >= opts.keepAutosaves && a.mtime < now - opts.autosaveDays * DAY));
  }
  const autosaves = { id: "autosaves", label: "Старые автосейвы", app: "Premiere",
    paths: autos.map((a) => a.path), size: autos.reduce((s, a) => s + a.size, 0), count: autos.length };

  // архивы, которые уже распакованы рядом
  const dl = path.join(home(), "Downloads");
  const unpacked = files.filter((f) => path.dirname(f.path) === dl && [".zip", ".rar", ".7z"].includes(path.extname(f.path).toLowerCase())
    && f.mtime < now - 7 * DAY && fs.existsSync(f.path.replace(/\.(zip|rar|7z)$/i, "")));
  const archives = { id: "unpacked", label: "Архивы, которые уже распакованы", paths: unpacked.map((f) => f.path),
    size: unpacked.reduce((s, f) => s + f.size, 0), count: unpacked.length };

  // дубликаты: оставляем копию, которая используется в проекте или лежит удачнее
  onProgress("Ищу дубликаты…");
  const projectRoots = projects.filter((p) => !p.loose).map((p) => p.path);
  const media = mediaRoot || path.join(home(), "MEDIA");
  const score = (p) => projectRoots.some((r) => under(p, r)) ? 1 : under(p, media) ? 2 : under(p, dl) ? 5 : 3;
  const dupGroups = [];
  for (const g of await findDuplicates(files, opts.minDupMB * MB, onProgress)) {
    const refd = g.paths.filter((p) => refs.paths.has(p));
    let keep;
    if (refd.length >= 2) continue;                    // разные проекты ссылаются на разные копии — решает человек
    if (refd.length === 1) keep = refd[0];
    else if (g.paths.some(used)) continue;             // ссылка только по имени — непонятно на какую копию
    else keep = [...g.paths].sort((a, b) => score(a) - score(b) || path.basename(a).length - path.basename(b).length || a.localeCompare(b))[0];
    const extra = g.paths.filter((p) => p !== keep && !refs.paths.has(p));
    if (extra.length) dupGroups.push({ size: g.size, keep, extra });
  }
  const dups = { id: "dups", label: "Дубликаты", groups: dupGroups, paths: dupGroups.flatMap((g) => g.extra),
    size: dupGroups.reduce((s, g) => s + g.size * g.extra.length, 0), count: dupGroups.length };

  // временное, которое отлежалось: файлы из живых проектов не трогаем
  onProgress("Смотрю временные файлы…");
  const days = tempDays || o.tempDays || 14;
  const statusOf = new Map(projects.filter((p) => !p.loose).map((p) => [p.path, p]));
  const projOf = (pf) => [...statusOf.values()].find((p) => under(pf, p.path));
  const tempWhy = {};
  const tempList = [];
  for (const f of await tempFiles(mediaRoot)) {
    if (f.touched >= now - days * DAY) continue;
    const users = [...(refs.paths.get(f.path) || [])].map(projOf).filter(Boolean);
    if (users.some((p) => p.status !== "archive")) continue;          // нужен проекту, который ещё в работе
    tempList.push(f);
    const age = Math.floor((now - f.touched) / DAY);
    tempWhy[f.path] = users.length ? `${age} дн., был в старом проекте «${users[0].name}»` : `${age} дн. без дела`;
  }
  const temps = { id: "temp", label: `Временное старше ${days} дн.`, days, paths: tempList.map((f) => f.path), why: tempWhy,
    size: tempList.reduce((s, f) => s + f.size, 0), count: tempList.length };

  // старые установщики: программа уже стоит или скачана версия новее
  onProgress("Ищу старые установщики…");
  const stale = await staleInstallers(mediaRoot);
  const staleList = [...stale].filter(([p]) => !refs.paths.has(p) && !dupGroups.some((g) => g.extra.includes(p)));
  const installers = { id: "installers", label: "Старые установщики", paths: staleList.map(([p]) => p),
    why: Object.fromEntries(staleList.map(([p, v]) => [p, v.why])),
    size: staleList.reduce((s, [, v]) => s + v.size, 0), count: staleList.length };

  // разбор Рабочего стола и Загрузок
  onProgress("Составляю план разбора…");
  const toss = new Map(stale);
  for (const f of tempList) toss.set(f.path, { why: `временное — ${tempWhy[f.path]}`, size: f.size });
  const tidy = await planTidy(refs, mediaRoot, toss);
  if (disks.length) {
    onProgress("Составляю план разбора для дисков…");
    tidy.push(...await planDiskTidy(disks, refs, projects.filter((p) => !p.loose).map((p) => p.path)));
  }

  // чьи файлы лежат в папке проекта: если другой проект на них ссылается, удалять папку опасно
  const real = projects.filter((p) => !p.loose);
  const ownerOf = (pf) => real.find((q) => under(pf, q.path));
  const usedBy = new Map();
  for (const [ref, pfs] of refs.paths) {
    const home_ = real.find((q) => under(ref, q.path));
    if (!home_) continue;
    for (const pf of pfs) {
      const o = ownerOf(pf);
      if (o === home_) continue;
      if (!usedBy.has(home_.path)) usedBy.set(home_.path, new Set());
      usedBy.get(home_.path).add(o ? o.name : path.basename(pf));
    }
  }

  const list = projects.filter((p) => !p.loose).sort((a, b) => b.total - a.total).map((p) => ({
    usedBy: [...(usedBy.get(p.path) || [])].slice(0, 5),
    path: p.path, name: p.name, apps: p.apps, status: p.status, age: p.age, latest: p.latest, latestFile: p.latestFile,
    total: p.total, cache: p.cache, proxies: p.proxies, projectFiles: p.projectFiles,
    usesAE: p.apps.includes("After Effects"),
    disk: (() => { const d = diskOf(p.path, disks); return d ? diskName(d) : null; })(),
  }));

  return { at: now, clean: [...caches, autosaves, temps, archives, installers, dups].filter((c) => c.size > 0), tidy, projects: list,
    refs: { paths: [...refs.paths.keys()] }, disks: disks.map((d) => ({ path: d, name: diskName(d) })) };
}

async function sumSizes(paths) {
  let s = 0;
  for (const p of paths) { try { s += await S.sizeOf(p); } catch { /* ок */ } }
  return s;
}

/* ---------- план разбора ---------- */

async function planTidy(refs, mediaRoot, stale = new Map()) {
  const h = home();
  const roots = { ...S.defaultRoots(), ...(mediaRoot ? { media: mediaRoot } : {}) };
  const items = [];
  const now = Date.now();
  const refList = [...refs.paths.keys()];
  const bases = [path.join(h, "Desktop"), path.join(h, "Downloads")];
  const prot = protectedByCatalogs(refs.catalogRoots, bases);
  for (const base of [path.join(h, "Desktop"), path.join(h, "Downloads")]) {
    let names;
    try { names = await fsp.readdir(base); } catch { continue; }
    for (const name of names) {
      if (S.isHidden(name) || S.isPartial(name)) continue;
      if (S.isSidecar(path.join(base, name))) continue;           // .xmp и т.п. едут вместе со своим файлом
      const src = path.join(base, name);
      let st;
      try { st = await fsp.lstat(src); } catch { continue; }
      if (st.isSymbolicLink() || (st.isFile() && now - st.mtimeMs < 10 * 60000)) continue;   // файл мог ещё качаться
      const usedInside = refs.paths.has(src) || (st.isDirectory() && refList.some((r) => under(r, src)));
      const cat = [...prot.dirs.keys()].find((r) => under(src, r) || under(r, src))
        || (prot.loose.has(base) && st.isFile() && ["RAW", "IMAGES"].includes(S.profile().ext.get(path.extname(name).toLowerCase())) ? base : null);
      let plan;
      try { plan = await S.plan(src, roots); } catch { continue; }
      if (plan.kind === "PROJECT") {
        items.push({ src, name, kind: "PROJECT", size: await S.sizeOf(src), skip: "проект — его место в разделе «Проекты»" });
        continue;
      }
      const old = stale.get(src);
      items.push({
        src, name, kind: old && !usedInside ? "TRASH" : plan.kind, sortKind: plan.kind, why: old ? old.why : null,
        dest: plan.dest, isDir: plan.isDir, choices: plan.ask, size: await S.sizeOf(src),
        skip: usedInside ? "используется в проекте — перенос сломает ссылки"
          : cat ? `в каталоге ${/cocatalog/i.test(prot.dirs.get(cat) || prot.loose.get(cat) || "") ? "Capture One" : "Lightroom"} — перенос сломает каталог` : null,
        empty: plan.kind === "EMPTY",
      });
    }
  }
  return items;
}

/* ---------- разбор на внешних дисках ---------- */

function diskName(d) {
  const b = path.basename(d.replace(/[\\/]+$/, ""));
  return b || d.replace(/[\\/]+$/, "");
}

// Бесхозное на диске: всё, что не проект, не в проекте и не используется проектами,
// раскладывается в MEDIA на том же диске (перенос мгновенный, место на Маке не тратится).
// Папка-контейнер с проектами внутри — заходим в неё; папка без проектов — едет целиком, как пак.
// Папки, которые уже похожи на разложенные (FOOTAGE, MUSIC, PROJECTS…), не трогаем.
async function planDiskTidy(disks, refs, projectRoots) {
  const items = [];
  const now = Date.now();
  const refList = [...refs.paths.keys()];
  const sorted = new Set(["MEDIA", "PROJECTS", "DOCUMENTS", "DOCS", "ДОКУМЕНТЫ", "ПРОЕКТЫ",
    ...TIDY_KINDS, ...S.categories().map((c) => String(c).toUpperCase())]);
  for (const disk of disks) {
    const roots = diskRoots(disk);
    const name = diskName(disk);
    const visit = async (dir, depth) => {
      let entries;
      try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const n = e.name;
        if (S.isHidden(n) || S.isPartial(n) || DISK_SKIP.has(n) || e.isSymbolicLink()) continue;
        const src = path.join(dir, n);
        if (S.isSidecar(src)) continue;
        if (projectRoots.some((r) => under(src, r))) continue;                           // сам проект — в «Проектах»
        if (e.isDirectory() && projectRoots.some((r) => under(r, src))) {                 // внутри есть проекты
          if (depth < 6) await visit(src, depth + 1);
          continue;
        }
        if (e.isDirectory() && dir === disk && sorted.has(n.toUpperCase())) continue;     // уже разложено
        if (e.isDirectory() && skipDirName(n)) continue;
        let st;
        try { st = await fsp.lstat(src); } catch { continue; }
        if (st.isFile() && now - st.mtimeMs < 10 * 60000) continue;                     // мог ещё копироваться
        let plan;
        try { plan = await S.plan(src, roots); } catch { continue; }
        const size = await S.sizeOf(src).catch(() => 0);
        const usedInside = refs.paths.has(src) || (st.isDirectory() && refList.some((r) => under(r, src)));
        if (plan.kind === "PROJECT") {
          items.push({ src, name: n, kind: "PROJECT", size, disk: name, skip: "проект — его место в разделе «Проекты»" });
          continue;
        }
        items.push({
          src, name: n, kind: plan.kind, sortKind: plan.kind, dest: plan.dest, isDir: plan.isDir, choices: plan.ask, size,
          disk: name, roots,
          skip: usedInside ? "используется в проекте — перенос сломает ссылки" : null,
          empty: plan.kind === "EMPTY",
        });
      }
    };
    await visit(disk, 0);
  }
  return items;
}
const TIDY_KINDS = ["FOOTAGE", "RAW", "MUSIC", "SOUND", "STEMS", "LOOPS", "MIDI", "LUTS", "PRESETS", "IMAGES", "GRAPHICS",
  "MOCKUPS", "ICONS", "REFS", "MODELS", "TEXTURES", "HDRI", "GCODE", "FONTS", "TEMP", "PLUGINS", "APPS", "OTHER"];

/* ---------- проверка одной папки ---------- */

// Мусор, который не нужен никогда: служебные файлы чужих систем и брошенные недокачки
const JUNK_NAME = (n) => n.startsWith("._") || n === "Thumbs.db" || n === "ehthumbs.db" || n === ".DS_Store";

// Смотрит одну папку (или целый диск) и предлагает, что убрать.
// Группы: кэш, прокси, старые автосейвы, мусор, недокачки, дубли, распакованные архивы,
// пустые папки, давно не менявшиеся файлы. Нужное проектам (внутри папки и найденным
// при общем осмотре — extraRefs) не предлагаем; файлы проектов в работе — тоже.
async function inspectFolder(dir, { olderDays = 180, minOldMB = 1, extraRefs = [], onProgress = () => {}, signal } = {}) {
  const now = Date.now();
  const opts = { ...DEFAULTS };
  onProgress("Собираю список файлов…");
  const files = await collect([dir], onProgress, signal, { innerCaches: [] }, [], { all: true });

  onProgress("Ищу проекты…");
  const found = findProjects(files, [dir]);
  const projects = [];
  for (const [root, meta] of found) {
    const p = await analyzeProject(root, meta.loose, opts);
    p.loose = meta.loose; p.projectFiles = meta.files;
    projects.push(p);
  }
  onProgress("Читаю, какие файлы используются в проектах…");
  const refs = await projectRefs(projects.flatMap((p) => p.projectFiles), onProgress, [dir]);
  for (const r of extraRefs) if (!refs.paths.has(r)) refs.paths.set(r, new Set());
  const extraNames = new Set(extraRefs.map((r) => path.basename(r).toLowerCase()));
  const used = (p) => refs.paths.has(p) || refs.names.has(path.basename(p).toLowerCase()) || extraNames.has(path.basename(p).toLowerCase());
  const real = projects.filter((p) => !p.loose);
  const projOf = (f) => real.find((p) => under(f, p.path));
  const projFiles = new Set(projects.flatMap((p) => p.projectFiles));

  // кэш, прокси, автосейвы — из проектов; если проектов нет, ищем такие папки по всему дереву
  onProgress("Ищу кэш и автосейвы…");
  const loose = await analyzeProject(dir, false, opts);
  const inProj = new Set(real.flatMap((p) => [...p.cachePaths, ...p.proxyPaths]));
  const cacheItems = loose.cachePaths.map((p) => ({ path: p, why: inProj.has(p) || projOf(p) ? `кэш проекта «${(projOf(p) || {}).name || path.basename(dir)}»` : "кэш монтажки" }));
  const proxyItems = loose.proxyPaths.map((p) => {
    const pr = projOf(p);
    return { path: p, why: pr ? `проект «${pr.name}» — ${STATUS_RU[pr.status]}` : "прокси" , active: pr && pr.status === "active" };
  });
  const autoItems = loose.oldAutosaves.map((a) => ({ path: a.path, size: a.size, why: `${Math.floor((now - a.mtime) / DAY)} дн.` }));

  // мусор и недокачки: обходим отдельно — collect пропускает файлы с точкой
  onProgress("Ищу мусор и пустые папки…");
  const junk = [], partial = [], empty = [];
  const walkAll = async (d) => {
    let entries;
    try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch { return false; }
    let kept = 0;
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isSymbolicLink()) { kept++; continue; }
      if (e.isDirectory()) {
        if (skipDirName(e.name) || DISK_SKIP.has(e.name) || CACHE_DIRS.has(e.name) || PROXY_DIRS.has(e.name) || AUTOSAVE_DIRS.has(e.name)) { kept++; continue; }
        if (await walkAll(full)) kept++;
        else empty.push({ path: full, why: "пустая папка" });
        continue;
      }
      if (e.name === ".DS_Store") continue;                 // Finder создаст заново — пустоту папки не меняет
      let st;
      try { st = await fsp.stat(full); } catch { kept++; continue; }
      if (JUNK_NAME(e.name)) { junk.push({ path: full, size: st.size, why: e.name.startsWith("._") ? "служебная копия macOS на чужом диске" : "служебный файл Windows" }); continue; }
      if (S.isPartial(e.name) && now - st.mtimeMs > DAY) { partial.push({ path: full, size: st.size, why: "недокачанный файл" }); continue; }
      kept++;
    }
    return kept > 0;
  };
  await walkAll(dir);
  // вложенные пустые папки: оставляем только верхние
  const emptyTop = empty.filter((e) => !empty.some((o) => o !== e && under(e.path, o.path)));

  // распакованные архивы: рядом лежит папка с тем же именем
  const unpacked = files.filter((f) => /\.(zip|rar|7z)$/i.test(f.path) && !used(f.path)
    && fs.existsSync(f.path.replace(/\.(zip|rar|7z)$/i, ""))).map((f) => ({ path: f.path, size: f.size, why: "рядом уже распакованная папка" }));

  // дубли: оставляем копию из проекта или с самым коротким путём
  onProgress("Ищу дубликаты…");
  const dupItems = [];
  for (const g of await findDuplicates(files, opts.minDupMB * MB, onProgress)) {
    const refd = g.paths.filter((p) => refs.paths.has(p));
    if (refd.length >= 2) continue;
    if (!refd.length && g.paths.some(used)) continue;
    const keep = refd[0] || [...g.paths].sort((a, b) => (projOf(a) ? 0 : 1) - (projOf(b) ? 0 : 1) || a.length - b.length || a.localeCompare(b))[0];
    for (const x of g.paths) if (x !== keep && !refs.paths.has(x)) dupItems.push({ path: x, size: g.size, keep, why: `копия ${path.relative(dir, keep)}` });
  }
  const taken = new Set([...unpacked, ...dupItems, ...partial, ...junk].map((i) => i.path));

  // давно не менялись: не нужны проектам, не файлы проектов, не в проекте, который в работе или остывает
  onProgress("Ищу старые файлы…");
  const edge = now - olderDays * DAY;
  const old = [];
  for (const f of files) {
    if (f.pkg || f.size < minOldMB * MB || f.mtime > edge || taken.has(f.path) || projFiles.has(f.path) || used(f.path)) continue;
    if (S.isProjectExt(path.extname(f.path).toLowerCase())) continue;
    const pr = projOf(f.path);
    if (pr && pr.status !== "archive") continue;
    const age = Math.floor((now - f.mtime) / DAY);
    old.push({ path: f.path, size: f.size, why: `${ageText(age)} без изменений${pr ? ` · старый проект «${pr.name}»` : ""}` });
  }
  old.sort((a, b) => b.size - a.size);

  const withSize = async (list) => { for (const i of list) if (i.size == null) i.size = await S.sizeOf(i.path).catch(() => 0); return list; };
  const groups = [
    { id: "cache", label: "Кэш превью и пики", hint: "Монтажка пересоберёт сама", on: true, items: await withSize(cacheItems) },
    { id: "autosaves", label: "Старые автосейвы", hint: "Последние 5 и всё за 2 недели остаются", on: true, items: autoItems },
    { id: "junk", label: "Служебный мусор", hint: "Файлы ._, Thumbs.db — системы создают их сами", on: true, items: junk },
    { id: "partial", label: "Недокачанные файлы", hint: "Брошенные загрузки старше суток", on: true, items: partial },
    { id: "dups", label: "Дубликаты", hint: "Остаётся копия из проекта или с самым коротким путём; перед удалением сверяю побайтово", on: true, items: dupItems },
    { id: "unpacked", label: "Распакованные архивы", hint: "Рядом лежит распакованная папка", on: true, items: unpacked },
    { id: "empty", label: "Пустые папки", hint: "Внутри ничего нет", on: true, items: emptyTop.map((e) => ({ ...e, size: 0 })) },
    { id: "proxies", label: "Прокси", hint: "Пересоздаются, но это долго — у проектов в работе не отмечаю", on: false, items: await withSize(proxyItems) },
    { id: "old", label: `Не менялись больше ${olderText(olderDays)}`, hint: "Не используются в проектах — проверь глазами перед удалением", on: false, items: old },
  ].filter((g) => g.items.length).map((g) => ({ ...g, size: g.items.reduce((s, i) => s + (i.size || 0), 0) }));

  return { at: now, dir, olderDays, groups, total: groups.reduce((s, g) => s + g.size, 0),
    projects: real.map((p) => ({ path: p.path, name: p.name, status: p.status })) };
}
const STATUS_RU = { active: "в работе", cooling: "остывает", archive: "давно не трогался" };
// «2 года», «5 лет», «7 мес.», «40 дн.»
function ageText(d) {
  if (d >= 365) {
    const y = Math.floor(d / 365), m = y % 10, mm = y % 100;
    return `${y} ${m === 1 && mm !== 11 ? "год" : m >= 2 && m <= 4 && (mm < 12 || mm > 14) ? "года" : "лет"}`;
  }
  if (d >= 60) return `${Math.floor(d / 30)} мес.`;
  return `${d} дн.`;
}
// «больше года», «больше 2 лет», «больше 6 мес.»
function olderText(d) {
  if (d >= 365) { const y = Math.floor(d / 365); return y === 1 ? "года" : `${y} лет`; }
  return ageText(d);
}

/* ---------- временное ---------- */

// Временные файлы: всё в MEDIA/TEMP и скриншоты/записи экрана, забытые на Рабочем столе и в Загрузках.
// Возраст — с последнего касания: перенос в TEMP тоже считается (ctime меняется при переносе).
async function tempFiles(mediaRoot) {
  const h = home();
  const media = mediaRoot || path.join(h, "MEDIA");
  const out = [];
  const visit = async (dir, depth, onlyTemp) => {
    let entries = [];
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (S.isHidden(e.name) || S.isPartial(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth > 0) await visit(full, depth - 1, onlyTemp); continue; }
      if (!e.isFile() || (onlyTemp && !S.isTemp(e.name))) continue;
      let st;
      try { st = await fsp.stat(full); } catch { continue; }
      out.push({ path: full, size: st.size, touched: Math.max(st.mtimeMs, st.ctimeMs) });
    }
  };
  await visit(path.join(media, "TEMP"), 3, false);
  await visit(path.join(h, "Desktop"), 0, true);
  await visit(path.join(h, "Downloads"), 0, true);
  return out;
}

// Быстро, без чтения проектов: сколько временного отлежалось (для напоминания в чёлке)
async function expiredTemp(mediaRoot, days = 14) {
  const edge = Date.now() - days * DAY;
  const list = (await tempFiles(mediaRoot)).filter((f) => f.touched < edge);
  return { count: list.length, size: list.reduce((s, f) => s + f.size, 0) };
}

/* ---------- старые установщики ---------- */

// Программы, которые уже стоят: /Applications и ~/Applications (на Маке)
async function installedApps() {
  const out = new Map();
  if (process.platform !== "darwin") return out;
  for (const dir of ["/Applications", path.join(home(), "Applications")]) {
    let names = [];
    try { names = await fsp.readdir(dir); } catch { continue; }
    for (const n of names) if (n.endsWith(".app")) { const k = Inst.productKey(n.slice(0, -4)); if (k) out.set(k, n); }
  }
  return out;
}

// Установщики, которые больше не нужны: программа уже стоит или рядом лежит версия новее.
// Смотрим Загрузки, Рабочий стол, MEDIA/APPS, MEDIA/PLUGINS и архивы в MEDIA/OTHER.
// Возвращаем Map: путь → почему.
async function staleInstallers(mediaRoot, o = {}) {
  const h = home();
  const media = mediaRoot || path.join(h, "MEDIA");
  const now = Date.now();
  const files = [];
  const add = async (dir, depth = 0, where = "") => {
    let entries = [];
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (S.isHidden(e.name) || S.isPartial(e.name)) continue;
      const full = path.join(dir, e.name);
      const ext = path.extname(e.name).toLowerCase();
      if (Inst.INSTALLER_EXT.includes(ext) || ext === ".zip") {
        let st;
        try { st = await fsp.stat(full); } catch { continue; }
        if (now - st.mtimeMs < 10 * 60000) continue;                // мог ещё качаться
        files.push({ path: full, name: e.name, ext, mtime: st.mtimeMs, size: st.isDirectory() ? await S.sizeOf(full) : st.size, where });
      } else if (e.isDirectory() && depth > 0 && !e.name.endsWith(".app")) await add(full, depth - 1, where);
    }
  };
  await add(path.join(h, "Downloads"));
  await add(path.join(h, "Desktop"));
  await add(path.join(media, "APPS"), 1);
  await add(path.join(media, "PLUGINS"), 1, "plugins");
  await add(path.join(media, "OTHER"), 2);

  const installed = o.installed || await installedApps();
  const groups = new Map();
  for (const f of files) {
    f.key = Inst.productKey(f.name);
    if (!f.key || f.key.length < 2) continue;
    if (!groups.has(f.key)) groups.set(f.key, []);
    groups.get(f.key).push(f);
  }
  const findApp = (key) => installed.get(key) || [...installed].find(([k]) => key.startsWith(k + " ") || k.startsWith(key + " "))?.[1];
  const out = new Map();
  for (const [key, list] of groups) {
    // одиночный zip без установщика рядом и без установленной программы — это может быть что угодно
    const hasInstaller = list.some((f) => f.ext !== ".zip");
    const app = list.every((f) => f.where !== "plugins") ? findApp(key) : null;
    if (!hasInstaller && !app && !list.some((f) => /\(\d+\)\.zip$/i.test(f.name))) continue;
    if (app) {
      for (const f of list) out.set(f.path, { why: `уже установлено: ${app.replace(/\.app$/, "")}`, size: f.size });
      continue;
    }
    if (list.length < 2) continue;
    list.sort((a, b) => {
      const va = Inst.versionOf(a.name), vb = Inst.versionOf(b.name);
      if (va && vb && Inst.cmpVersion(va, vb)) return Inst.cmpVersion(vb, va);
      return b.mtime - a.mtime;
    });
    const keep = list[0];
    for (const f of list.slice(1)) out.set(f.path, { why: `есть новее: ${keep.name}`, size: f.size });
  }
  return out;
}

/* ---------- архив проекта ---------- */

// Копирует проект без кэша, прокси и автосейвов, сверяет каждый файл, пишет _АРХИВ.txt
async function archiveProject(root, destRoot, onProgress = () => {}) {
  const items = [];
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (!CACHE_DIRS.has(e.name) && !PROXY_DIRS.has(e.name) && !AUTOSAVE_DIRS.has(e.name)) stack.push(full);
      } else if (e.isFile() && e.name !== ".DS_Store" && !e.name.startsWith("._") && !CACHE_EXT.has(path.extname(e.name).toLowerCase())) {
        items.push(full);
      }
    }
  }
  let total = 0;
  for (const f of items) total += (await fsp.stat(f)).size;
  await fsp.mkdir(destRoot, { recursive: true });
  const free = await freeSpace(destRoot);
  if (free != null && total * 1.02 > free) throw new Error(`не хватает места: нужно ${human(total)}, свободно ${human(free)}`);
  const dest = await S.unique(path.join(destRoot, path.basename(root)));
  let done = 0;
  for (const f of items) {
    const rel = path.relative(root, f);
    const target = path.join(dest, rel);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.copyFile(f, target);
    const [a, b] = await Promise.all([fsp.stat(f), fsp.stat(target)]);
    if (a.size !== b.size || (await quickHash(f, a.size)) !== (await quickHash(target, b.size))) {
      throw new Error(`копия ${rel} не совпала с оригиналом — оригинал не тронут`);
    }
    await fsp.utimes(target, a.atime, a.mtime);
    done += a.size;
    onProgress(`Копирую ${Math.round((done / Math.max(total, 1)) * 100)}% — ${rel}`);
  }
  await fsp.writeFile(path.join(dest, "_АРХИВ.txt"),
    `Проект «${path.basename(root)}»\nОткуда: ${root}\nКогда: ${new Date().toLocaleString("ru-RU")}\n` +
    `Файлов: ${items.length}, ${human(total)}\nКэш, прокси и автосейвы не копировались — монтажка пересоберёт их сама.\n`);
  return { dest, total, files: items.length };
}

async function freeSpace(dir) {
  try { const s = await fsp.statfs(dir); return s.bavail * s.bsize; } catch { return null; }
}

function human(n) {
  const u = ["Б", "КБ", "МБ", "ГБ", "ТБ"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${i < 2 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
}

module.exports = {
  scan, collect, findProjects, analyzeProject, projectRefs, findDuplicates, sameContent, planTidy,
  archiveProject, globalCaches, defaultRoots, listDisks, diskRoots, planDiskTidy, inspectFolder, human, DEFAULTS, catalogRoots, readProjectText, staleInstallers, tempFiles, expiredTemp,
};

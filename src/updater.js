/*!
 * Bin
 * © 2026 MALIMABI. Все права защищены. Проприетарное ПО.
 */
// Обновления: готовые сборки лежат в открытом репозитории MALIMABI/bin (Releases).
// Код Bin остаётся в закрытом репо — сюда выкладываются только .dmg и .exe.
//
// Мак: качаем .dmg, монтируем, после выхода Bin маленький скрипт подменяет
// приложение и запускает новое. Скачанное через Node не получает «карантин»,
// поэтому macOS второй раз не спрашивает «Всё равно открыть».
// Windows: качаем установщик и запускаем его.

const fs = require("fs");
const fsp = fs.promises;
const os = require("os");
const path = require("path");
const { spawn, execFile } = require("child_process");

const REPO = "MALIMABI/bin";
const API = `https://api.github.com/repos/${REPO}/releases/latest`;

function parse(v) { return String(v || "").replace(/^v/i, "").split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0); }
function newer(a, b) {
  const x = parse(a), y = parse(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

// какой файл из релиза нам нужен
function pickAsset(assets, platform = process.platform, arch = process.arch) {
  const list = assets || [];
  if (platform === "darwin") {
    const want = arch === "arm64" ? /arm64\.dmg$/i : /(x64|intel)\.dmg$/i;
    return list.find((a) => want.test(a.name)) || null;
  }
  if (platform === "win32") return list.find((a) => /\.exe$/i.test(a.name)) || null;
  return null;
}

// заметки к релизу — первые строки, без служебных хвостов
function notesOf(body) {
  return String(body || "").split("\n").map((s) => s.trim())
    .filter((s) => s && !/^(Co-Authored-By|Claude-Session|🤖)/i.test(s)).slice(0, 4).join(" · ").slice(0, 220);
}

async function check(fetchImpl, currentVersion, platform = process.platform, arch = process.arch) {
  const res = await fetchImpl(API, { headers: { Accept: "application/vnd.github+json", "User-Agent": "Bin-updater" } });
  if (res.status === 404) return null;                       // релизов ещё нет
  if (!res.ok) throw new Error(`GitHub ответил ${res.status}`);
  const rel = await res.json();
  const version = String(rel.tag_name || "").replace(/^v/i, "");
  if (!version || !newer(version, currentVersion)) return null;
  const asset = pickAsset(rel.assets, platform, arch);
  if (!asset) return null;
  return { version, notes: notesOf(rel.body), url: asset.browser_download_url, name: asset.name, size: asset.size, page: rel.html_url };
}

async function download(fetchImpl, info, onProgress) {
  const dir = path.join(os.tmpdir(), "Bin-update");
  await fsp.rm(dir, { recursive: true, force: true });
  await fsp.mkdir(dir, { recursive: true });
  const file = path.join(dir, info.name);
  const res = await fetchImpl(info.url, { headers: { "User-Agent": "Bin-updater" } });
  if (!res.ok || !res.body) throw new Error(`не скачалось (${res.status})`);
  const total = Number(res.headers.get("content-length")) || info.size || 0;
  const out = fs.createWriteStream(file);
  const reader = res.body.getReader();
  let got = 0, lastPct = -1;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      if (!out.write(Buffer.from(value))) await new Promise((r) => out.once("drain", r));
      const pct = total ? Math.floor((got / total) * 100) : 0;
      if (pct !== lastPct && onProgress) { lastPct = pct; onProgress(pct); }
    }
  } finally {
    await new Promise((r) => out.end(r));
  }
  if (info.size && got !== info.size) throw new Error("файл скачался не полностью");
  return file;
}

const run = (cmd, args) => new Promise((resolve, reject) =>
  execFile(cmd, args, { maxBuffer: 8 * 1024 * 1024 }, (err, out, errOut) => (err ? reject(new Error(String(errOut || err.message).trim())) : resolve(String(out)))));

// путь к самому Bin.app (из .../Bin.app/Contents/MacOS/Bin)
function currentAppPath(execPath = process.execPath) {
  const m = execPath.match(/^(.*?\.app)\/Contents\/MacOS\//);
  return m ? m[1] : null;
}

// Можно ли подменить приложение на месте
function canReplace(appPath) {
  if (!appPath) return "не нашёл, где лежит Bin";
  if (/AppTranslocation|^\/Volumes\//.test(appPath)) return "Bin запущен не из Программ — перетащи его в Программы и запусти оттуда";
  try { fs.accessSync(path.dirname(appPath), fs.constants.W_OK); } catch { return "нет прав записи в папку с Bin"; }
  return null;
}

// Мак: монтируем образ, проверяем, что внутри Bin.app, и готовим подмену после выхода
async function prepareMac(dmg, appPath) {
  const mnt = path.join(os.tmpdir(), "Bin-update", "mnt");
  await fsp.mkdir(mnt, { recursive: true });
  await run("hdiutil", ["attach", dmg, "-nobrowse", "-noautoopen", "-noverify", "-mountpoint", mnt]);
  const name = (await fsp.readdir(mnt)).find((n) => n.endsWith(".app"));
  if (!name) { await run("hdiutil", ["detach", mnt, "-quiet"]).catch(() => {}); throw new Error("в образе нет приложения"); }
  const script = path.join(os.tmpdir(), "Bin-update", "install.sh");
  await fsp.writeFile(script, `#!/bin/bash
APP="$1"; NEW="$2"; PID="$3"; MNT="$4"; LOG="$5"
exec >>"$LOG" 2>&1
echo "[обновление] жду, пока Bin закроется"
for i in $(seq 1 100); do kill -0 "$PID" 2>/dev/null || break; sleep 0.2; done
rm -rf "$APP.old"
if mv "$APP" "$APP.old" && ditto "$NEW" "$APP"; then
  rm -rf "$APP.old"; echo "[обновление] поставлено"
else
  echo "[обновление] не вышло, возвращаю старое"; rm -rf "$APP"; mv "$APP.old" "$APP"
fi
xattr -dr com.apple.quarantine "$APP" 2>/dev/null
hdiutil detach "$MNT" -quiet || hdiutil detach "$MNT" -force -quiet
open "$APP"
`, { mode: 0o755 });
  return { script, args: [appPath, path.join(mnt, name), String(process.pid), mnt] };
}

// Запуск подмены: отдельный процесс переживёт выход Bin
function launch(cmd, args) {
  const child = spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: false });
  child.unref();
}

module.exports = { REPO, newer, pickAsset, notesOf, check, download, currentAppPath, canReplace, prepareMac, launch };

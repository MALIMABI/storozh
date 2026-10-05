// Обновления: node test/updater.test.js
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const U = require("../src/updater");

let passed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log("  ✓", name); }
  catch (e) { console.error("  ✗", name, "\n   ", e.stack.split("\n").slice(0, 3).join("\n    ")); process.exitCode = 1; }
}
const assets = [
  { name: "Bin-0.5.0-arm64.dmg", browser_download_url: "https://x/arm.dmg", size: 5 },
  { name: "Bin-0.5.0-x64.dmg", browser_download_url: "https://x/x64.dmg", size: 5 },
  { name: "Bin-Setup-0.5.0.exe", browser_download_url: "https://x/win.exe", size: 5 },
];
const fakeFetch = (json, status = 200) => async () => ({ status, ok: status < 400, json: async () => json });

(async () => {
  console.log("Обновления:");
  await t("сравнение версий", () => {
    assert.ok(U.newer("0.5.0", "0.4.7"));
    assert.ok(U.newer("v0.4.10", "0.4.9"));
    assert.ok(!U.newer("0.4.7", "0.4.7"));
    assert.ok(!U.newer("0.4.6", "0.4.7"));
  });
  await t("нужный файл: Apple Silicon, Intel, Windows", () => {
    assert.strictEqual(U.pickAsset(assets, "darwin", "arm64").name, "Bin-0.5.0-arm64.dmg");
    assert.strictEqual(U.pickAsset(assets, "darwin", "x64").name, "Bin-0.5.0-x64.dmg");
    assert.strictEqual(U.pickAsset(assets, "win32", "x64").name, "Bin-Setup-0.5.0.exe");
    assert.strictEqual(U.pickAsset([], "darwin", "arm64"), null);
    // новые понятные имена: их находят и старые версии (по окончанию arm64.dmg / Intel.dmg / .exe)
    const named = [{ name: "Bin-1.0.0-macOS-Apple-Silicon-arm64.dmg" }, { name: "Bin-1.0.0-macOS-Intel.dmg" }, { name: "Bin-1.0.0-Windows-Setup.exe" }];
    assert.strictEqual(U.pickAsset(named, "darwin", "arm64").name, "Bin-1.0.0-macOS-Apple-Silicon-arm64.dmg");
    assert.strictEqual(U.pickAsset(named, "darwin", "x64").name, "Bin-1.0.0-macOS-Intel.dmg");
    assert.strictEqual(U.pickAsset(named, "win32", "x64").name, "Bin-1.0.0-Windows-Setup.exe");
  });
  await t("заметки без служебных строк", () => {
    assert.strictEqual(U.notesOf("Bin 0.5.0: обновления\n\nCo-Authored-By: X\nClaude-Session: y"), "Bin 0.5.0: обновления");
  });
  await t("проверка: новее — есть, та же — нет, релизов нет — нет", async () => {
    const r = await U.check(fakeFetch({ tag_name: "v0.5.0", body: "что нового", assets }), "0.4.7", "darwin", "arm64");
    assert.ok(r && r.version === "0.5.0" && r.url);
    assert.strictEqual(await U.check(fakeFetch({ tag_name: "v0.4.7", assets }), "0.4.7"), null);
    assert.strictEqual(await U.check(fakeFetch({}, 404), "0.4.7"), null);
    await assert.rejects(U.check(fakeFetch({}, 500), "0.4.7"));
  });
  await t("скачивание с прогрессом и проверкой размера", async () => {
    const data = Buffer.from("hello world, bin!");
    const stream = () => new ReadableStream({ start(c) { c.enqueue(data.subarray(0, 5)); c.enqueue(data.subarray(5)); c.close(); } });
    const f = async () => ({ ok: true, status: 200, body: stream(), headers: { get: () => String(data.length) } });
    const seen = [];
    const file = await U.download(f, { name: "Bin-0.5.0-arm64.dmg", url: "u", size: data.length }, (p) => seen.push(p));
    assert.deepStrictEqual(fs.readFileSync(file), data);
    assert.strictEqual(seen[seen.length - 1], 100);
    await assert.rejects(U.download(f, { name: "a.dmg", url: "u", size: data.length + 1 }), /не полностью/);
  });
  await t("где лежит Bin.app и можно ли его заменить", () => {
    assert.strictEqual(U.currentAppPath("/Applications/Bin.app/Contents/MacOS/Bin"), "/Applications/Bin.app");
    assert.strictEqual(U.currentAppPath("/usr/bin/node"), null);
    assert.match(U.canReplace("/private/var/folders/x/AppTranslocation/1/d/Bin.app"), /Программы/);
    assert.match(U.canReplace("/Volumes/Bin/Bin.app"), /Программы/);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bin-up-"));
    assert.strictEqual(U.canReplace(path.join(dir, "Bin.app")), null);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  console.log(`\n${passed} проверок прошло${process.exitCode ? ", есть ошибки" : ""}`);
})();

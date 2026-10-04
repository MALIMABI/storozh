// Код окна должен загружаться рядом с мостиком из preload: node test/renderer.test.js
// contextBridge кладёт window.api неизменяемым свойством, и объявление «const api»
// на верхнем уровне скрипта падает с SyntaxError ещё до выполнения первой строки.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

// окна при старте сразу зовут мостик; тут он пустой — асинхронные ошибки от этого не важны,
// проверяем только, что код вообще загружается (нет SyntaxError и конфликтов имён)
process.on("unhandledRejection", () => {});

// каждое окно и имя, которое кладёт его preload
for (const [file, bridge] of [["notch.js", "api"], ["cleanup.js", "binClean"], ["setup.js", "binClean"], ["about.js", "binAbout"], ["tour.js", "binTour"]]) {
  const code = fs.readFileSync(path.join(__dirname, "..", "renderer", file), "utf8");
  const ctx = vm.createContext({});
  // как делает contextBridge: свойство на самом глобальном объекте окна, неизменяемое
  vm.runInContext(`Object.defineProperty(globalThis, "${bridge}", { value: {}, writable: false, configurable: false });
    globalThis.window = globalThis;`, ctx);
  try {
    new vm.Script(code, { filename: file }).runInContext(ctx);
  } catch (e) {
    // ReferenceError/TypeError про document — нормально: DOM тут нет. Важно, что не SyntaxError.
    assert.ok(e.name !== "SyntaxError", `${file} не загрузится в настоящем окне: ${e.message}`);
  }
  console.log(`  ✓ ${file} загружается рядом с мостиком preload`);
}
// превью на полке — data:-картинки; без img-src data: окно покажет «битую картинку»
for (const f of ["notch", "cleanup", "setup", "about", "tour"]) {
  const js = fs.readFileSync(path.join(__dirname, "..", "renderer", f + ".js"), "utf8");
  const html = fs.readFileSync(path.join(__dirname, "..", "renderer", f + ".html"), "utf8");
  if (/<img src=|url\("data:/.test(js + html)) assert.match(html, /img-src[^;"]*data:/, `${f}.html: CSP не пускает data:-картинки`);
}
console.log("  ✓ CSP пускает картинки-превью");
console.log("\n6 проверок прошло");

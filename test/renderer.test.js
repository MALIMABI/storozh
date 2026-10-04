// Код окна должен загружаться рядом с мостиком из preload: node test/renderer.test.js
// contextBridge кладёт window.api неизменяемым свойством, и объявление «const api»
// на верхнем уровне скрипта падает с SyntaxError ещё до выполнения первой строки.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const file = path.join(__dirname, "..", "renderer", "notch.js");
const code = fs.readFileSync(file, "utf8");
const ctx = vm.createContext({});
// как делает contextBridge: свойство на самом глобальном объекте окна, неизменяемое
vm.runInContext(`Object.defineProperty(globalThis, "api", { value: {}, writable: false, configurable: false });
  globalThis.window = globalThis;`, ctx);
try {
  new vm.Script(code, { filename: "notch.js" }).runInContext(ctx);
} catch (e) {
  // ReferenceError про document — нормально: DOM тут нет. Важно, что не SyntaxError.
  assert.ok(!(e instanceof vm.runInContext("SyntaxError", ctx)) && e.name !== "SyntaxError",
    "notch.js не загрузится в настоящем окне: " + e.message);
}
console.log("Окно:\n  ✓ notch.js загружается рядом с мостиком preload\n\n1 проверок прошло");

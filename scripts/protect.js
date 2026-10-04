// Защита кода перед сборкой: исходники в src/ и renderer/ превращаются в нечитаемый,
// но рабочий код. Запускается только в сборке на GitHub (файлы там одноразовые) —
// локальные исходники не трогает, если не передать --force.
const fs = require("fs");
const path = require("path");

if (!process.env.CI && !process.argv.includes("--force")) {
  console.error("protect: запускается только в CI (или с --force) — иначе перепишет твои исходники");
  process.exit(1);
}
const JO = require("javascript-obfuscator");
const root = path.join(__dirname, "..");
const BANNER = "/*! Bin © 2026 MILAMABI. Все права защищены. Копирование, изменение и декомпиляция запрещены. */\n";

const base = {
  compact: true,
  simplify: true,
  identifierNamesGenerator: "hexadecimal",
  renameGlobals: false,            // верхнеуровневые имена нужны HTML и мостикам
  stringArray: true,
  stringArrayEncoding: ["base64"],
  stringArrayThreshold: 0.75,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  splitStrings: false,
  controlFlowFlattening: false,    // не тормозим осмотр диска
  deadCodeInjection: false,
  selfDefending: false,
  transformObjectKeys: false,      // ключи уходят по IPC и в настройки — не трогаем
  unicodeEscapeSequence: false,
  numbersToExpressions: false,
};

let n = 0;
for (const [dir, target] of [["src", "node"], ["renderer", "browser"]]) {
  for (const name of fs.readdirSync(path.join(root, dir))) {
    if (!name.endsWith(".js")) continue;
    const file = path.join(root, dir, name);
    const code = fs.readFileSync(file, "utf8").replace(/^#!.*\n/, "");
    const out = JO.obfuscate(code, { ...base, target }).getObfuscatedCode();
    fs.writeFileSync(file, BANNER + out);
    n++;
    console.log(`  🔒 ${dir}/${name}  ${code.length} → ${out.length}`);
  }
}
console.log(`protect: защищено файлов: ${n}`);

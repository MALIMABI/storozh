/*!
 * Bin
 * © 2026 MILAMABI. Все права защищены. Проприетарное ПО.
 */
// Установщики (.dmg, .pkg, .exe…): плагин это или программа — спрашиваем при раскладке.
// По названию только угадываем, какой вариант подсветить заранее.

const INSTALLER_EXT = [".dmg", ".pkg", ".mpkg", ".exe", ".msi"];
const PLUGIN_EXT = [".zxp", ".aex", ".ofx", ".plugin", ".vst", ".vst3", ".component", ".aaxplugin", ".fxplug"];

const PLUGIN_NAME = [
  "plugin", "plug in", "plug-in", "ofx", "aex", "zxp", "cep", "extension", "for ae", "for pr", "ae pr", "aepr",
  "aeinstaller", "after effects", "premiere", "fcpx", "davinci", "resolve", "aescripts", "aeplugins",
  "red giant", "maxon", "trapcode", "magic bullet", "universe", "boris", "sapphire", "continuum", "mocha",
  "twixtor", "rsmb", "revision", "filmconvert", "dehancer", "neat video", "element 3d", "optical flares",
  "saber", "deep glow", "pvfeather", "film emulation", "powergrade", "插件",
];

function guess(name) {
  const n = name.toLowerCase().replace(/[_\-.+()\[\]]+/g, " ");
  return PLUGIN_NAME.some((k) => n.includes(k)) ? "PLUGINS" : "APPS";
}

// «Имя программы» без версии, архитектуры и «(1)»: Bin-0.4.2-arm64.dmg и Bin-macOS-AppleSilicon (3).zip → «bin»
const NOISE = new Set(["arm64", "arm", "x64", "x86", "x86_64", "amd64", "intel", "universal", "applesilicon", "apple", "silicon",
  "mac", "macos", "osx", "darwin", "win", "win64", "win32", "windows", "setup", "installer", "install", "full", "latest",
  "release", "stable", "beta", "dmg", "pkg", "zip", "x86-64", "64bit", "32bit", "build", "update"]);
function productKey(name) {
  let n = name.toLowerCase().replace(/\.(dmg|pkg|mpkg|exe|msi|zip)$/i, "");
  n = n.replace(/\s*\(\d+\)\s*$/, "");                           // «(1)» — повторное скачивание
  const words = n.split(/[\s_\-.+()\[\]]+/).filter(Boolean)
    .filter((w) => !NOISE.has(w) && !/^v?\d+[a-z]?$/.test(w) && !/^(r|b|build)\d+$/.test(w));
  return words.join(" ");
}
// версия для сравнения: «0.4.10» → [0,4,10]
function versionOf(name) {
  const m = name.match(/(?:^|[\s_\-v])(\d+(?:\.\d+){1,3})(?=$|[\s_\-.(])/i);
  return m ? m[1].split(".").map(Number) : null;
}
function cmpVersion(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; }
  return 0;
}

module.exports = { INSTALLER_EXT, PLUGIN_EXT, guess, productKey, versionOf, cmpVersion };

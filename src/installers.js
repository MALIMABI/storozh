/*!
 * Сторож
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

module.exports = { INSTALLER_EXT, PLUGIN_EXT, guess };

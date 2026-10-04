/*!
 * Bin
 * © 2026 MILAMABI. Все права защищены. Проприетарное ПО.
 */
// Направления — как в Playhead. От выбора зависит:
//   • какие папки есть в MEDIA и какие пилюли в чёлке;
//   • какие форматы — проекты (их Bin не растаскивает и смотрит, какие файлы в них подключены);
//   • какие кэши безопасно чистить;
//   • какие каталоги (Lightroom, Capture One) помнят пути к файлам — их папки Bin не трогает.
//
// В кэши попадает только то, что программа гарантированно пересоберёт сама.

const os = require("os");
const path = require("path");

const isWin = process.platform === "win32";
const h = () => os.homedir();
const appData = () => process.env.APPDATA || path.join(h(), "AppData", "Roaming");
const localData = () => process.env.LOCALAPPDATA || path.join(h(), "AppData", "Local");

// Общее для всех: обычные медиа и документы
const BASE = {
  categories: [
    { id: "FOOTAGE", ext: [".mov", ".mp4", ".m4v", ".mxf", ".avi", ".mkv", ".mts", ".webm"] },
    { id: "AUDIO", ext: [".wav", ".mp3", ".aif", ".aiff", ".m4a", ".flac", ".ogg", ".caf", ".aac"] },   // → SOUND или MUSIC по длительности
    // RAW без направления «Фото» — просто картинки; с ним — своя папка RAW
    { id: "IMAGES", ext: [".png", ".jpg", ".jpeg", ".heic", ".tif", ".tiff", ".gif", ".webp", ".bmp",
      ".dng", ".cr2", ".cr3", ".arw", ".nef", ".raf", ".orf", ".rw2"] },
    { id: "GRAPHICS", ext: [".psd", ".ai", ".svg", ".eps"] },
    { id: "FONTS", ext: [".ttf", ".otf", ".woff", ".woff2"], hints: ["font", "шрифт"] },
    { id: "DOCS", ext: [".pdf", ".doc", ".docx", ".txt", ".rtf", ".pages", ".key", ".numbers", ".xls", ".xlsx",
      ".csv", ".ppt", ".pptx", ".md", ".odt", ".ods", ".epub", ".srt"] },
  ],
  hints: [["SOUND", ["sfx", "sound", "звук", "foley"]], ["MUSIC", ["music", "музык"]]],
};

const PROFESSIONS = [
  {
    id: "video", name: "Видео", desc: "Монтаж, цвет, звук, графика", example: "FOOTAGE · LUTS · PRESETS",
    categories: [
      { id: "FOOTAGE", ext: [".braw", ".r3d", ".insv", ".lrv", ".crm", ".ari"] },
      { id: "LUTS", ext: [".cube", ".3dl", ".look", ".lut", ".mga"], hints: ["lut"] },
      { id: "PRESETS", ext: [".ffx", ".prfpset", ".mogrt", ".drfx", ".setting", ".drx", ".dctl", ".xmp", ".lrtemplate"],
        hints: ["powergrade", "preset", "пресет", "mogrt", "template", "шаблон", "transition", "переход"] },
      { id: "IMAGES", ext: [".exr", ".dpx"] },
    ],
    projects: { ".prproj": "Premiere", ".aep": "After Effects", ".drp": "DaVinci", ".prin": "Premiere" },
    packages: [".fcpbundle"],
    apps: {
      "Premiere": { mac: "Adobe Premiere Pro", win: "Adobe Premiere Pro.exe" },
      "After Effects": { mac: "Adobe After Effects", win: "AfterFX.exe" },
      "DaVinci": { mac: "DaVinci Resolve", win: "Resolve.exe" },
      "CapCut": { mac: "CapCut", win: "CapCut.exe" },
    },
    caches: () => isWin ? [
      ["Premiere — Media Cache", path.join(appData(), "Adobe", "Common", "Media Cache Files"), "Premiere"],
      ["Premiere — Media Cache (база)", path.join(appData(), "Adobe", "Common", "Media Cache"), "Premiere"],
      ["After Effects — дисковый кэш", path.join(localData(), "Temp", "Adobe", "After Effects", "Disk Cache"), "After Effects"],
      ["CapCut — кэш", path.join(localData(), "CapCut", "User Data", "Cache"), "CapCut"],
    ] : [
      ["Premiere — Media Cache", path.join(h(), "Library/Application Support/Adobe/Common/Media Cache Files"), "Premiere"],
      ["Premiere — Media Cache (база)", path.join(h(), "Library/Application Support/Adobe/Common/Media Cache"), "Premiere"],
      ["After Effects — дисковый кэш", path.join(h(), "Library/Caches/Adobe/After Effects"), "After Effects"],
      ["DaVinci — CacheClip", path.join(h(), "Movies/CacheClip"), "DaVinci"],
      ["CapCut — кэш", path.join(h(), "Movies/CapCut/User Data/Cache"), "CapCut"],
    ],
  },
  {
    id: "photo", name: "Фото", desc: "Отбор, проявка, ретушь", example: "RAW · PRESETS · LUTS",
    categories: [
      { id: "RAW", ext: [".cr2", ".cr3", ".crw", ".nef", ".nrw", ".arw", ".srf", ".sr2", ".raf", ".orf", ".rw2",
        ".dng", ".pef", ".srw", ".3fr", ".iiq", ".x3f", ".erf", ".mos"], hints: ["raw"] },
      { id: "PRESETS", ext: [".xmp", ".lrtemplate", ".costyle", ".copreset", ".atn"], hints: ["preset", "пресет", "lightroom"] },
      { id: "LUTS", ext: [".cube", ".3dl", ".look"], hints: ["lut"] },
    ],
    // файлы-спутники: едут вместе с RAW (обработка Lightroom/Camera Raw, правки iPhone)
    sidecars: [".xmp", ".aae", ".thm", ".pp3", ".dop", ".cos"],
    projects: { ".lrcat": "Lightroom", ".cosessiondb": "Capture One" },
    packages: [".cocatalog", ".cosessionbundle"],
    // каталоги помнят, где лежат фото: папки из них Bin не трогает
    catalogs: [".lrcat", ".cocatalogdb"],
    // превью Lightroom пересобираются; «Smart Previews» — нет (для работы без дисков), их не трогаем
    innerCaches: [{ suffix: " Previews.lrdata", not: "Smart Previews.lrdata", label: "Lightroom — превью каталога", app: "Lightroom" }],
    apps: {
      "Lightroom": { mac: "Adobe Lightroom Classic", win: "Lightroom.exe" },
      "Camera Raw": { mac: "Adobe Photoshop", win: "Photoshop.exe" },
      "Capture One": { mac: "Capture One", win: "CaptureOne.exe" },
    },
    caches: () => isWin ? [
      ["Camera Raw — кэш", path.join(localData(), "Adobe", "CameraRaw", "Cache"), "Camera Raw"],
    ] : [
      ["Camera Raw — кэш", path.join(h(), "Library/Caches/Adobe Camera Raw 2"), "Camera Raw"],
      ["Camera Raw — кэш (старый)", path.join(h(), "Library/Caches/Adobe Camera Raw"), "Camera Raw"],
    ],
  },
  {
    id: "design", name: "Дизайн", desc: "Интерфейсы, графика, вёрстка", example: "GRAPHICS · MOCKUPS · FONTS",
    categories: [
      { id: "GRAPHICS", ext: [".sketch", ".fig", ".xd", ".afdesign", ".afphoto", ".afpub", ".indd", ".idml", ".cdr"] },
      { id: "MOCKUPS", ext: [], hints: ["mockup", "мокап"] },
      { id: "ICONS", ext: [".icns", ".ico"], hints: ["icon", "иконк"] },
      { id: "REFS", ext: [], hints: ["ref", "референс", "moodboard", "мудборд", "inspiration"] },
    ],
    projects: {},
    apps: {
      "Figma": { mac: "Figma", win: "Figma.exe" },
    },
    caches: () => isWin ? [
      ["Figma — кэш", path.join(appData(), "Figma", "DesktopProfile", "v2", "Cache"), "Figma"],
    ] : [
      ["Figma — кэш", path.join(h(), "Library/Caches/com.figma.Desktop"), "Figma"],
    ],
  },
  {
    id: "motion", name: "Моушн и 3D", desc: "Анимация, 3D, композ", example: "MODELS · TEXTURES · HDRI",
    categories: [
      { id: "MODELS", ext: [".fbx", ".obj", ".gltf", ".glb", ".usd", ".usdz", ".usdc", ".abc", ".3ds", ".dae"], hints: ["model", "модел"] },
      { id: "TEXTURES", ext: [".tga", ".sbsar", ".sbs"], hints: ["texture", "текстур", "pbr", "material", "материал"] },
      { id: "HDRI", ext: [".hdr"], hints: ["hdri", "hdr"] },
      { id: "IMAGES", ext: [".exr"] },
      { id: "PRESETS", ext: [".ffx", ".mogrt", ".lib4d"], hints: ["preset", "пресет"] },
    ],
    projects: { ".c4d": "Cinema 4D", ".blend": "Blender", ".hip": "Houdini", ".hiplc": "Houdini", ".hipnc": "Houdini",
      ".ma": "Maya", ".mb": "Maya", ".max": "3ds Max", ".aep": "After Effects" },
    apps: {
      "Redshift": { mac: "Cinema 4D", win: "Cinema 4D.exe" },
      "After Effects": { mac: "Adobe After Effects", win: "AfterFX.exe" },
    },
    caches: () => isWin ? [
      ["Redshift — кэш текстур", path.join(localData(), "Redshift", "Cache"), "Redshift"],
      ["After Effects — дисковый кэш", path.join(localData(), "Temp", "Adobe", "After Effects", "Disk Cache"), "After Effects"],
    ] : [
      ["Redshift — кэш текстур", path.join(h(), "Library/Caches/Redshift"), "Redshift"],
      ["After Effects — дисковый кэш", path.join(h(), "Library/Caches/Adobe/After Effects"), "After Effects"],
    ],
  },
  {
    id: "audio", name: "Звук и музыка", desc: "Запись, сведение, мастеринг", example: "SOUND · STEMS · MIDI",
    categories: [
      { id: "MIDI", ext: [".mid", ".midi"], hints: ["midi"] },
      { id: "PRESETS", ext: [".fxp", ".fxb", ".vstpreset", ".aupreset", ".adg", ".adv", ".nmsv", ".h2p", ".patchwork"], hints: ["preset", "пресет", "bank"] },
      { id: "STEMS", ext: [], hints: ["stem", "стем", "multitrack", "мультитрек"] },
      { id: "LOOPS", ext: [".rx2", ".rex"], hints: ["loop", "луп"] },
      { id: "SOUND", ext: [], hints: ["sample", "сэмпл", "kit", "drum", "one shot", "oneshot"] },
    ],
    projects: { ".als": "Ableton", ".flp": "FL Studio", ".ptx": "Pro Tools", ".rpp": "Reaper", ".cpr": "Cubase", ".song": "Studio One" },
    packages: [".logicx", ".band"],
    apps: {},
    caches: () => [],
  },
  {
    id: "print3d", name: "3D-печать", desc: "Моделинг, слайсинг, печать", example: "MODELS · GCODE",
    categories: [
      { id: "MODELS", ext: [".stl", ".3mf", ".obj", ".step", ".stp", ".amf", ".ply"], hints: ["model", "модел", "stl"] },
      { id: "GCODE", ext: [".gcode", ".bgcode", ".ufp", ".gx"] },
    ],
    projects: { ".f3d": "Fusion", ".f3z": "Fusion", ".blend": "Blender" },
    apps: {},
    caches: () => [],
  },
];

// Порядок важен: более «узкие» направления первыми (RAW у фото раньше, чем общие картинки)
const PRIORITY = ["photo", "print3d", "audio", "motion", "design", "video"];
const PILL_ORDER = ["FOOTAGE", "RAW", "MUSIC", "SOUND", "STEMS", "LOOPS", "MIDI", "LUTS", "PRESETS", "IMAGES", "GRAPHICS",
  "MOCKUPS", "ICONS", "REFS", "MODELS", "TEXTURES", "HDRI", "GCODE", "FONTS", "TEMP", "PLUGINS", "APPS", "DOCS", "OTHER"];

function byId(id) { return PROFESSIONS.find((p) => p.id === id); }

// Собирает профиль из выбранных направлений
function buildProfile(ids) {
  const chosen = PRIORITY.filter((id) => ids.includes(id)).map(byId);
  const ext = new Map();
  const hints = [];
  const cats = new Set();
  const add = (c) => {
    for (const e of c.ext || []) if (!ext.has(e)) ext.set(e, c.id);
    if (c.hints && c.hints.length) hints.push([c.id, c.hints]);
    if (c.id !== "AUDIO") cats.add(c.id);
  };
  for (const p of chosen) p.categories.forEach(add);
  BASE.categories.forEach(add);
  hints.push(...BASE.hints);
  cats.add("SOUND"); cats.add("MUSIC");                   // звук и музыка нужны всем
  ["TEMP", "PLUGINS", "APPS", "OTHER"].forEach((c) => cats.add(c));   // TEMP — временное (скриншоты, звуки под рилс)
  const projects = Object.assign({}, ...chosen.map((p) => p.projects || {}));
  return {
    ids: chosen.map((p) => p.id),
    ext,
    hints,
    categories: PILL_ORDER.filter((c) => cats.has(c)),
    projects,
    packages: [...new Set(chosen.flatMap((p) => p.packages || []))],
    sidecars: [...new Set(chosen.flatMap((p) => p.sidecars || []))],
    catalogs: [...new Set(chosen.flatMap((p) => p.catalogs || []))],
    innerCaches: chosen.flatMap((p) => p.innerCaches || []),
    caches: () => {
      const seen = new Set();
      return chosen.flatMap((p) => p.caches()).filter(([, dir]) => !seen.has(dir) && seen.add(dir));
    },
    apps: Object.assign({}, ...chosen.map((p) => p.apps || {})),
  };
}

module.exports = { PROFESSIONS, buildProfile, byId };

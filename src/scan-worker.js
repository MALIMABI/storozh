// Осмотр диска в отдельном процессе: если он упадёт или съест память, Bin останется жив.
const S = require("./sorter");
const C = require("./cleanup");

const port = process.parentPort;
port.on("message", async (e) => {
  const { professions, mediaRoot, disks, tempDays, mode, dir, olderDays, extraRefs } = e.data || {};
  try {
    S.setProfessions(professions || ["video"]);
    const progress = (text) => port.postMessage({ type: "progress", text });
    const data = mode === "inspect"
      ? await C.inspectFolder(dir, { olderDays, extraRefs: extraRefs || [], onProgress: progress })
      : await C.scan({ mediaRoot, disks: disks || [], tempDays, onProgress: (text) => port.postMessage({ type: "progress", text }) });
    port.postMessage({ type: "done", data });
  } catch (err) {
    port.postMessage({ type: "error", message: (err && err.stack) || String(err) });
  }
});

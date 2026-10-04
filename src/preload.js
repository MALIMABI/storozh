/*!
 * Bin
 * © 2026 MILAMABI. Все права защищены. Проприетарное ПО.
 */
const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("api", {
  getState: () => ipcRenderer.invoke("state:get"),
  resize: (w, h) => ipcRenderer.send("notch:resize", w, h),
  dragging: (on) => ipcRenderer.send("notch:dragging", !!on),
  // пути к перетащенным файлам (в новых Electron File.path больше нет)
  // FileList целиком через мостик не проходит — передаём по одному File, как в документации Electron
  pathOf: (file) => { try { return webUtils.getPathForFile(file) || ""; } catch { return ""; } },
  drop: (paths, kind) => ipcRenderer.invoke("drop", paths, kind || null),
  decide: (id, choice) => ipcRenderer.invoke("decide", id, choice),
  undo: (id) => ipcRenderer.invoke("undo", id),
  reveal: (p) => ipcRenderer.invoke("reveal", p),
  setMode: (mode) => ipcRenderer.invoke("mode:set", mode),
  openCleanup: (view) => ipcRenderer.invoke("cleanup:open", view),
  installUpdate: () => ipcRenderer.invoke("update:install"),
  shelf: () => ipcRenderer.invoke("shelf:get"),
  setHideRecent: (on) => ipcRenderer.invoke("recent:hide", !!on),
  shelfAdd: (paths) => ipcRenderer.invoke("shelf:add", paths),
  shelfRemove: (p) => ipcRenderer.invoke("shelf:remove", p),
  shelfClear: () => ipcRenderer.invoke("shelf:clear"),
  shelfDrag: (paths) => ipcRenderer.send("shelf:drag", paths),
  updateLater: () => ipcRenderer.invoke("update:later"),
  onEvent: (fn) => ipcRenderer.on("event", (_e, msg) => fn(msg)),
});

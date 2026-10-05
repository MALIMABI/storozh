/*!
 * Bin
 * © 2026 MALIMABI. Все права защищены. Проприетарное ПО.
 */
// Мостик для окна «Уборка»
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("binClean", {
  info: () => ipcRenderer.invoke("clean:info"),
  scan: () => ipcRenderer.invoke("clean:scan"),
  trash: (ids) => ipcRenderer.invoke("clean:trash", ids),
  tidy: (list) => ipcRenderer.invoke("clean:tidy", list),
  undoBatch: (batch) => ipcRenderer.invoke("clean:undoBatch", batch),
  trashProjects: (roots) => ipcRenderer.invoke("clean:trashProjects", roots),
  setTempDays: (d) => ipcRenderer.invoke("clean:tempDays", d),
  disks: () => ipcRenderer.invoke("clean:disks"),
  setDisk: (p, on) => ipcRenderer.invoke("clean:setDisk", p, on),
  addFolder: () => ipcRenderer.invoke("clean:addFolder"),
  pickFolder: () => ipcRenderer.invoke("clean:pickFolder"),
  inspect: (dir, days) => ipcRenderer.invoke("clean:inspect", dir, days),
  inspectInfo: () => ipcRenderer.invoke("clean:inspectInfo"),
  inspectTrash: (paths) => ipcRenderer.invoke("clean:inspectTrash", paths),
  archive: (p) => ipcRenderer.invoke("clean:archive", p),
  reveal: (p) => ipcRenderer.invoke("reveal", p),
  professions: () => ipcRenderer.invoke("prof:get"),
  setProfessions: (ids) => ipcRenderer.invoke("prof:set", ids),
  onProgress: (fn) => ipcRenderer.on("clean:progress", (_e, text) => fn(text)),
});

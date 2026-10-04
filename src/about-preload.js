/*!
 * Bin
 * © 2026 MILAMABI. Все права защищены. Проприетарное ПО.
 */
// Мостик для окна «О Bin»
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("binAbout", {
  info: () => ipcRenderer.invoke("about:info"),
  checkUpdate: () => ipcRenderer.invoke("about:checkUpdate"),
  openPage: () => ipcRenderer.invoke("about:page"),
  openLog: () => ipcRenderer.invoke("about:log"),
  report: (text) => ipcRenderer.invoke("about:report", text),
});

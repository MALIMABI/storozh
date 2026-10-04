/*!
 * Bin
 * © 2026 MALIMABI. Все права защищены. Проприетарное ПО.
 */
// Мостик для окна «Знакомство с Bin»
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("binTour", {
  info: () => ipcRenderer.invoke("tour:info"),
  setProfessions: (ids) => ipcRenderer.invoke("tour:prof", ids),
  done: () => ipcRenderer.invoke("tour:done"),
  openCleanup: () => ipcRenderer.invoke("tour:cleanup"),
});

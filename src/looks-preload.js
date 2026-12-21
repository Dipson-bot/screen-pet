const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("pet", {
  get: () => ipcRenderer.invoke("get"),
  set: (patch) => ipcRenderer.invoke("set", patch),
  openFile: (kind) => ipcRenderer.invoke("open-file", kind),
  fetchLooks: (link) => ipcRenderer.invoke("fetch-looks", link),
  clipLink: () => ipcRenderer.invoke("clip-link"),
  timer: (min, label) => ipcRenderer.invoke("timer", min, label),
  reminders: (list) => ipcRenderer.invoke("reminders", list),
  tab: () => ipcRenderer.invoke("tab"),
  onTab: (fn) => ipcRenderer.on("tab", (e, t) => fn(t)),
  onState: (fn) => ipcRenderer.on("state", (e, s) => fn(s)),
});

const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("pet", {
  get: () => ipcRenderer.invoke("get"),
  set: (patch) => ipcRenderer.invoke("set", patch),
  openFile: (kind) => ipcRenderer.invoke("open-file", kind),
  onState: (fn) => ipcRenderer.on("state", (e, s) => fn(s)),
});

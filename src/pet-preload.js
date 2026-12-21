const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("pet", {
  get: () => ipcRenderer.invoke("get"),
  onState: (fn) => ipcRenderer.on("state", (e, s) => fn(s)),
  menu: () => ipcRenderer.send("menu"),
  drag: (kind, x, y) => ipcRenderer.send("drag", kind, x, y),
});

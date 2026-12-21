const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("pet", {
  get: () => ipcRenderer.invoke("get"),
  look: (i) => ipcRenderer.invoke("look", i),
  onState: (fn) => ipcRenderer.on("state", (e, s) => fn(s)),
  onSay: (fn) => ipcRenderer.on("say", (e, m) => fn(m)),
  menu: () => ipcRenderer.send("menu"),
  mouse: (over) => ipcRenderer.send("mouse", !!over),
  drag: (kind, x, y) => ipcRenderer.send("drag", kind, x, y),
  timer: (min) => ipcRenderer.invoke("timer", min),
});

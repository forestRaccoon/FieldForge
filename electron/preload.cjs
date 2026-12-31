// Мост страницы к главному процессу: только обновление программы (Node в страницу не попадает).
const { contextBridge, ipcRenderer } = require('electron')

function subscribe(channel, callback) {
    const handler = (_event, state) => callback(state)
    ipcRenderer.on(channel, handler)
    return () => ipcRenderer.removeListener(channel, handler)
}

contextBridge.exposeInMainWorld('fieldforgeDesktop', {
    getUpdate: () => ipcRenderer.invoke('update:get'),
    checkUpdate: () => ipcRenderer.invoke('update:check'),
    restartToUpdate: () => ipcRenderer.invoke('update:restart'),
    onUpdate: (callback) => subscribe('update:state', callback),
    onUpdateNotice: (callback) => subscribe('update:notice', callback),
})

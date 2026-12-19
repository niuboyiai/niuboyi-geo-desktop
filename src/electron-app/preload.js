const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('desk',{
  send:(op,data)=>ipcRenderer.invoke('desk',op,data),
  listen:callback=>ipcRenderer.on('state',(_,state)=>callback(state))
})

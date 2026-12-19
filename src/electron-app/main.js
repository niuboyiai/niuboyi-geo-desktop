'use strict'
const {app,BrowserWindow,WebContentsView,session,ipcMain,Menu,dialog,shell}=require('electron')
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto')
app.setName('NIUBOYI Desk')
app.setPath('userData',path.join(app.getPath('appData'),'NIUBOYI-Desk'))
const file=path.join(app.getPath('userData'),'accounts.json')
// Numeric keys are permanent: 0 and 5 are reserved for legacy accounts.
const platforms=[
 null,
 ['百家号','https://baijiahao.baidu.com/','百','#3466ef','https://baijiahao.baidu.com/builder/rc/edit'],
 ['今日头条','https://mp.toutiao.com/','头','#e34c38','https://mp.toutiao.com/profile_v4/graphic/publish'],
 ['知乎','https://www.zhihu.com/creator','知','#1772eb','https://zhuanlan.zhihu.com/write'],
 ['抖音','https://creator.douyin.com/','抖','#242730','https://creator.douyin.com/creator-micro/content/upload'],
 null,
 ['CSDN','https://mp.csdn.net/','C','#e74532','https://editor.csdn.net/md/'],
 ['博客园','https://i.cnblogs.com/','园','#315b9a','https://i.cnblogs.com/posts/edit'],
 ['搜狐博客','https://blog.sohu.com/','狐','#f3a51a','https://blog.sohu.com/manage/entry.do?m=add&t=index']
]
const order=[2,3,6,7,8,1,4]
const editors=new Map()
const fde='https://www.niuboyi.com/fde/'
let quitting=false
let win,accounts=[],active='',overlay=false,busy=false
const tabs=new Map(),sessions=new Map(),popups=new Map()
const prefs={sandbox:true,nodeIntegration:false,contextIsolation:true,webSecurity:true,webviewTag:false}
const get=id=>accounts.find(a=>a.id===id)
const write=list=>{
 fs.writeFileSync(file+'.tmp',JSON.stringify(list,null,2),{mode:0o600,flush:true})
 fs.renameSync(file+'.tmp',file)
 accounts=list
}
function state(){
 const tab=tabs.get(active)
 return {accounts:accounts.filter(a=>order.includes(a.p)),platforms,order,editing:editors.has(active),active,opened:[...tabs.keys()],site:tab?.host||'',error:tab?.error||'',loading:!!tab?.view.webContents.isLoading()}
}
function emit(){if(win&&!win.isDestroyed())win.webContents.send('state',state())}
function layout(){
 if(!win||win.isDestroyed())return
 const [w,h]=win.getContentSize()
 for(const [id,t] of tabs){
 const visible=active===id&&!overlay
 t.view.setVisible(visible)
 t.view.webContents.setAudioMuted(!visible)
 if(visible)t.view.setBounds({x:264,y:84,width:w-264,height:h-84})
 }
}
function profile(id){
 if(sessions.has(id))return sessions.get(id)
 const s=session.fromPartition('persist:nb-'+id)
 s.setPermissionRequestHandler((wc,p,cb)=>cb(p==='clipboard-sanitized-write'))
 s.setPermissionCheckHandler((wc,p)=>p==='clipboard-sanitized-write')
 sessions.set(id,s)
 return s
}
function secure(wc,id){
 wc.on('context-menu',(_,info)=>{
 const items=[]
 if(info.isEditable)items.push({label:'撤销',role:'undo',enabled:info.editFlags.canUndo},{label:'重做',role:'redo',enabled:info.editFlags.canRedo},{type:'separator'},{label:'剪切',role:'cut',enabled:info.editFlags.canCut})
 items.push({label:'复制',role:'copy',enabled:info.editFlags.canCopy})
 if(info.isEditable)items.push({label:'粘贴',role:'paste',enabled:info.editFlags.canPaste},{label:'粘贴为纯文本',role:'pasteAndMatchStyle',enabled:info.editFlags.canPaste})
 items.push({label:'全选',role:'selectAll'})
 Menu.buildFromTemplate(items).popup({window:BrowserWindow.fromWebContents(wc)||win})
 })
 for(const event of ['will-navigate','will-redirect']){
 wc.on(event,(e,url)=>{
 const target=String(e.url||url?.url||url)
 if(target.startsWith('https://'))return
 e.preventDefault()
 if(/^http:\/\/(i\.sohu\.com|blog\.sohu\.com|zhuanlan\.zhihu\.com)\//.test(target)&&!wc.nbUpgrading){
 wc.nbUpgrading=true
 setImmediate(()=>{if(!wc.isDestroyed())wc.loadURL(target.replace(/^http:/,'https:')).catch(()=>{}).finally(()=>wc.nbUpgrading=false)})
 }else{
 const tab=tabs.get(id);if(tab){tab.error='已阻止非 HTTPS 跳转，请从平台首页重新进入';emit()}
 }
 })
 }
 wc.setWindowOpenHandler(({url})=>{
 if(!get(id)||(!url.startsWith('https://')&&url!=='about:blank'))return {action:'deny'}
 return {action:'allow',overrideBrowserWindowOptions:{parent:win,width:1000,height:750,autoHideMenuBar:true,webPreferences:{...prefs,session:profile(id)}}}
 })
 wc.on('did-create-window',child=>attachChild(child,id,false))
}
function confirmExit(parent,message,detail){
 return dialog.showMessageBoxSync(parent,{type:'warning',buttons:['取消','继续'],defaultId:0,cancelId:0,message,detail})===1
}
function attachChild(child,id,editor){
 popups.set(child,id)
 const c=child.webContents
 secure(c,id)
 const title=()=>{
 const a=get(id)
 if(!child.isDestroyed()&&a)child.setTitle(platforms[a.p][0]+' · '+a.name+'  |  '+(editor?'创作窗口  |  ':'')+host(c.getURL()))
 }
 child.nbRefreshTitle=title;child.on('page-title-updated',e=>{e.preventDefault();title()})
 c.on('did-navigate',title);title()
 child.on('closed',()=>{popups.delete(child);if(editors.get(id)===child)editors.delete(id);emit()})
 if(editor){
 child.on('close',e=>{
 if(!quitting&&!confirmExit(child,'关闭创作窗口？','请先在平台内保存草稿，并确认上传已经完成。'))e.preventDefault()
 })
 c.on('did-fail-load',(_,code,msg,url,main)=>{
 if(main&&code!==-3&&!child.isDestroyed())dialog.showMessageBox(child,{message:'创作页面加载失败',detail:'请在账号主窗口登录后，从平台首页进入发布页。错误代码 '+code})
 })
 c.on('did-navigate',(_,url,code)=>{
 if(code>=400&&!child.isDestroyed())dialog.showMessageBox(child,{message:'发布入口返回 '+code,detail:'请从平台首页尝试进入。工作台不会自动重发或提交内容。'})
 })
 }
}
function compose(id){
 const a=get(id)
 if(!a||!platforms[a.p])return
 const previous=editors.get(id)
 if(previous&&!previous.isDestroyed()){
 if(previous.isMinimized())previous.restore()
 previous.show();previous.focus();return
 }
 const child=new BrowserWindow({width:1220,height:820,minWidth:760,minHeight:500,autoHideMenuBar:true,webPreferences:{...prefs,session:profile(id)}})
 editors.set(id,child)
 attachChild(child,id,true)
 child.loadURL(platforms[a.p][4]).catch(()=>{})
}
function host(url){try{return new URL(url).host}catch{return ''}}
function closeTab(id){
 for(const [child,key] of popups)if(key===id&&!child.isDestroyed())child.destroy()
 const t=tabs.get(id)
 if(!t)return
 tabs.delete(id)
 win.contentView.removeChildView(t.view)
 t.view.webContents.close({waitForBeforeUnload:false})
 if(active===id)active=''
}
function open(id){
 const a=get(id)
 if(!a||!order.includes(a.p))throw Error('未找到账号')
 active=id;overlay=false
 if(!tabs.has(id)){
 const view=new WebContentsView({webPreferences:{...prefs,session:profile(id)}})
 const wc=view.webContents,url=platforms[a.p][1]
 const t={view,host:host(url),error:''}
 tabs.set(id,t)
 win.contentView.addChildView(view)
 secure(wc,id)
 wc.on('did-start-loading',()=>{t.error='';emit()})
 wc.on('did-stop-loading',emit)
 wc.on('did-navigate',(_,u,code)=>{t.host=host(u);if(code>=400)t.error=t.host+' · HTTP '+code+'，请尝试平台首页';emit()})
 wc.on('did-fail-load',(_,code,msg,u,main)=>{if(main&&code!==-3){t.error='加载失败 '+msg+' · 点击刷新重试';emit()}})
 wc.on('render-process-gone',()=>{t.error='网页已关闭，请返回平台首页';emit()})
 wc.loadURL(url).catch(()=>{})
 }
 layout()
}
async function command(e,op,v){
 if(e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame)throw Error('无权限')
 if(op==='state')return state()
 if(busy)return state()
 busy=true
 try{
 const t=tabs.get(active),wc=t?.view.webContents
 if(wc&&['home','back','reload'].includes(op)&&!t.error&&!(op==='back'&&!wc.navigationHistory.canGoBack())){
 if(!confirmExit(win,'离开或刷新当前网页？','如果正在编辑或上传，请先取消并保存草稿。'))return state()
 }
 switch(op){
 case 'fde':await shell.openExternal(fde);break
 case 'compose':if(wc)compose(active);break
 case 'overlay':overlay=!!v;layout();break
 case 'open':open(v);break
 case 'desk':active='';overlay=false;layout();break
 case 'save':{
 const name=String(v.name||'').trim()
 if(!name||name.length>32||!Number.isInteger(v.p)||!platforms[v.p])throw Error('请检查平台和备注')
 if(accounts.some(a=>a.p===v.p&&a.name===name&&a.id!==v.id))throw Error('该平台已有同名备注，请换一个')
 if(v.id){
 if(!get(v.id)||get(v.id).p!==v.p)throw Error('账号不匹配')
 write(accounts.map(a=>a.id===v.id?{...a,name}:a));for(const [child,id] of popups)if(id===v.id)child.nbRefreshTitle();overlay=false;layout()
 }else{
 const id=randomUUID()
 write([...accounts,{id,name,p:v.p}]);open(id)
 }
 break}
 case 'remove':{
 const a=get(v)
 if(!a||!order.includes(a.p))break
 const r=await dialog.showMessageBox(win,{type:'warning',buttons:['取消','移除并清除本地数据'],defaultId:0,cancelId:0,message:'移除「'+a.name+'」？',detail:'将关闭对应网页，清除本机登录状态和站点数据。未保存的内容可能丢失。平台账号本身不受影响。'})
 if(r.response===1){
 const s=profile(v);closeTab(v)
 await s.clearData();await s.clearCache();await s.cookies.flushStore()
 write(accounts.filter(a=>a.id!==v));sessions.delete(v)
 }
 overlay=false;layout();break}
 case 'home':if(wc)wc.loadURL(platforms[get(active).p][1]).catch(()=>{});break
 case 'reload':if(wc){if(t.error)wc.loadURL(platforms[get(active).p][1]).catch(()=>{});else wc.reload()}break
 case 'back':if(wc?.navigationHistory.canGoBack())wc.navigationHistory.goBack();break
 case 'close':if(t){const result=await dialog.showMessageBox(win,{buttons:['取消','关闭网页'],message:'关闭当前网页？',detail:'该账号的创作窗口与弹窗也将关闭。未保存的内容可能丢失，请先保存草稿。',cancelId:0});if(result.response===1)closeTab(active)}break
 }
 return state()
 }finally{busy=false;emit()}
}
async function start(){
 if(fs.existsSync(file)){
 accounts=JSON.parse(fs.readFileSync(file,'utf8'))
 if(!Array.isArray(accounts)||!accounts.every(a=>/^[0-9a-f-]{36}$/.test(a.id)&&typeof a.name==='string'&&Number.isInteger(a.p)&&(order.includes(a.p)||a.p===0||a.p===5))||new Set(accounts.map(a=>a.id)).size!==accounts.length)throw Error('账号列表异常，已停止载入，原文件保留。')
 }
 Menu.setApplicationMenu(null)
 win=new BrowserWindow({width:1380,height:880,minWidth:990,minHeight:650,title:'NIUBOYI · 矩阵工作台',backgroundColor:'#f5f6fa',webPreferences:{...prefs,preload:path.join(__dirname,'preload.js')}})
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 win.webContents.on('will-navigate',e=>e.preventDefault())
 win.webContents.on('zoom-changed',()=>win.webContents.setZoomFactor(1))
 win.on('resize',layout)
 win.on('close',e=>{
 if(quitting)return
 if((tabs.size||popups.size)&&!confirmExit(win,'退出矩阵工作台？','所有账号网页与创作窗口都将关闭。请先保存草稿并检查上传进度。')){e.preventDefault();return}
 quitting=true
 for(const ses of sessions.values())ses.flushStorageData()
 for(const child of [...popups.keys()])if(!child.isDestroyed())child.destroy()
 })
 win.on('closed',()=>{for(const t of tabs.values())if(!t.view.webContents.isDestroyed())t.view.webContents.close();tabs.clear();app.quit()})
 ipcMain.handle('desk',command)
 await win.loadFile(path.join(__dirname,'index.html'))
}
if(!app.requestSingleInstanceLock())app.quit()
else{
 app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus()}})
 app.whenReady().then(start).catch(e=>{dialog.showErrorBox('无法启动',e.message);app.quit()})
}

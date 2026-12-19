'use strict'
const $=id=>document.getElementById(id)
let state,editing=''
const el=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n}
function badge(p){const n=el('b',p[2]);n.className='badge';n.style.background=p[3];return n}
function list(){
 const box=$('list'),q=$('search').value.trim().toLowerCase(),y=box.scrollTop
 box.replaceChildren()
 state.order.forEach(i=>{const p=state.platforms[i]
 const matches=state.accounts.filter(a=>a.p===i&&(p[0]+a.name).toLowerCase().includes(q))
 if(matches.length)box.append(el('small',p[0]+'  ·  '+matches.length))
 for(const a of matches){
 const b=el('button','');b.title=a.name;b.append(badge(p),el('span',a.name))
 if(a.id===state.active)b.className='chosen'
 if(state.opened.includes(a.id)){const dot=el('em','');dot.title='网页已打开';b.append(dot)}
 b.onclick=()=>send('open',a.id);box.append(b)
 }
 })
 if(!box.childElementCount)box.append(el('small',q?'未找到匹配账号':'添加后，账号会出现在这里'))
 box.scrollTop=y
}
function draw(s){
 state=s;list()
 const a=s.accounts.find(x=>x.id===s.active)
 $('tools').hidden=!a;$('landing').hidden=!!a;$('all').className=a?'':'selected'
 $('name').textContent=a?s.platforms[a.p][0]+'  /  '+a.name:'工作台首页'
 $('site').textContent=a?(s.error||((s.loading?'加载中 · ':'')+s.site)):'共 '+s.accounts.length+' 个账号　·　已打开 '+s.opened.length+' 个网页'
 $('compose').textContent=s.editing?'回到稿件':a?.p===4?'上传视频':'去发布'
 $('site').title=$('site').textContent
 if(!a){
 $('platforms').replaceChildren()
 s.order.forEach(i=>{const p=s.platforms[i]
 const b=el('button',''),label=el('div',p[0]),n=s.accounts.filter(x=>x.p===i).length
 label.append(el('small',n?'已添加 '+n+' 个账号':i===8?'旧版入口 · 待验证':'添加首个账号'))
 b.append(badge(p),label);b.onclick=()=>modal(i);$('platforms').append(b)
 })
 }
}
async function send(op,data){try{draw(await desk.send(op,data));return true}catch(e){const message=e.message.split('Error: ').pop();if($('modal').open)$('err').textContent=message;else alert(message);return false}}
async function modal(p=2,a=null,help=false){
 await send('overlay',true)
 editing=a?.id||''
 $('guide').hidden=!help;$('form').hidden=help
 $('heading').textContent=a?'管理账号':'添加账号'
 $('platform').replaceChildren(...state.order.map(i=>new Option(state.platforms[i][0],i)))
 $('platform').value=p;$('platform').disabled=!!a
 $('remark').value=a?.name||'';$('err').textContent=''
 $('remove').hidden=!a;$('save').textContent=a?'保存备注':'保存并打开'
 $('modal').showModal();if(!help)$('remark').focus()
}
$('modal').onclose=()=>send('overlay',false)
$('form').onsubmit=async e=>{
 e.preventDefault();$('save').disabled=true
 const success=await send('save',{p:Number($('platform').value),id:editing,name:$('remark').value})
 $('save').disabled=false
 if(success){$('search').value='';$('modal').close()}
}
$('remove').onclick=async()=>{if(await send('remove',editing))$('modal').close()}
$('cancel').onclick=$('ok').onclick=()=>$('modal').close()
$('all').onclick=()=>send('desk')
$('search').oninput=list
$('add').onclick=()=>modal()
$('help').onclick=()=>modal(2,null,true)
$('edit').onclick=()=>{const a=state.accounts.find(x=>x.id===state.active);if(a)modal(a.p,a)}
for(const op of ['home','reload','back','close','compose','fde'])$(op).onclick=()=>send(op)
desk.listen(draw);send('state')

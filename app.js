'use strict';
const $=id=>document.getElementById(id);
const enc=new TextEncoder(), dec=new TextDecoder();
const types={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',avif:'image/avif',mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime',m4v:'video/mp4'};
const typeOf=name=>types[name.toLowerCase().split('.').pop()]||'';
const recent='@recent', rootId='root';
const state={parent:null,vault:null,cfg:null,key:null,mode:'',code:'',side:'outer',outer:recent,inner:recent,roots:[],dirs:[],media:[],files:[],publicDirs:[],seen:null,skips:0};
let busy=false,epoch=0,dialogPicker=false,wantLock=false,paint=false,gesture=null,view=null,viewerURL='',streamToken='',reply=null;
let items=[],sel=new Set(),urls=[];
const say=s=>{$('status').textContent=s};
const err=e=>({AbortError:'操作を中止しました。',NotAllowedError:'フォルダのアクセス許可が必要です。',OperationError:'PIN・復旧コード・旧パスフレーズが違うか、データが破損しています。',QuotaExceededError:'端末の空き容量が足りません。'}[e.name]||e.message||e.name);
function guard(){if(wantLock||!state.key)throw Error('画面が閉じられたため処理を中断しました。')}
const exclusive=fn=>navigator.locks.request('kura-xiaomi-v1',{ifAvailable:true},l=>{if(!l)throw Error('別のタブが処理中です。');return fn()});
function act(fn){return async(...args)=>{
  if(busy)return;busy=true;$('work').setAttribute('aria-busy','true');
  try{await fn(...args)}catch(e){say(err(e))}finally{busy=false;$('work').removeAttribute('aria-busy');if(wantLock){wantLock=false;await lock()}}
}}
function ask(title,text,button,label='',password=false){
  if(document.hidden)return Promise.resolve(null);
  $('askTitle').textContent=title;$('askText').textContent=text;$('yes').textContent=button;$('askLabel').textContent=label;
  $('answer').hidden=!label;$('answer').value='';$('answer').type=password?'password':'text';$('ask').showModal();
  if(label)$('answer').focus();return new Promise(resolve=>{reply=ok=>{const result=ok?(label?$('answer').value:true):null;$('answer').value='';$('ask').close();$('askText').textContent='';reply=null;resolve(result)}});
}
$('yes').onclick=()=>reply?.(true);$('no').onclick=()=>reply?.(false);$('ask').oncancel=e=>{e.preventDefault();reply?.(false)};
async function pickDir(id){dialogPicker=true;try{return await showDirectoryPicker({id,mode:'readwrite'})}finally{dialogPicker=false}}
async function permitted(h,prompt=false){
  if(await h.queryPermission({mode:'readwrite'})==='granted')return true;
  if(!prompt)return false;
  dialogPicker=true;try{return await h.requestPermission({mode:'readwrite'})==='granted'}finally{dialogPicker=false}
}
function resetGrid(){urls.forEach(u=>URL.revokeObjectURL(u));urls=[];items=[];sel.clear();$('grid').replaceChildren();$('bar').hidden=true}
function closeView(){if($('viewer').open)$('viewer').close();$('preview').replaceChildren();$('viewName').textContent=$('viewPath').textContent='';if(viewerURL)URL.revokeObjectURL(viewerURL);view=null;viewerURL=streamToken=''}
function clearFields(){for(const id of ['pin','repeat','code','proof'])$(id).value='';state.code='';$('newCode').textContent=''}
async function lock(){
  epoch++;reply?.(false);closeView();resetGrid();clearFields();Object.assign(state,{key:null,side:'outer',outer:recent,inner:recent,dirs:[],files:[],media:[],roots:[],publicDirs:[],seen:null});gesture=null;paint=false;
  for(const id of ['folders','location','dest'])$(id).replaceChildren();
  $('title').textContent='';$('where').textContent='';$('work').hidden=$('lock').hidden=true;$('setup').hidden=false;$('settings').open=false;
  authUI(state.cfg?'unlock':'pick');say('金庫をロックしました。');
}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state.key&&!dialogPicker){wantLock=true;closeView();reply?.(false);if(!busy){wantLock=false;void lock()}}});
function authUI(mode){
 state.mode=mode;const fresh=mode==='create',reset=mode==='recover';
 $('choose').hidden=mode!=='pick'&&mode!=='unlock'&&mode!=='recover';$('choose').textContent=mode==='pick'?'金庫の親フォルダを選ぶ':'保存場所を選び直す';$('credentials').hidden=mode==='pick';$('registration').hidden=!fresh&&!reset;$('recovery').hidden=!reset;$('backup').hidden=!fresh;
 $('recover').hidden=mode!=='unlock';$('enter').textContent=fresh?'金庫を作成':reset?'新しいPINを登録':'開錠';
 $('authTitle').textContent=fresh?'金庫を作成':reset?'PINを再登録':'金庫を開く';
 $('intro').textContent=mode==='pick'?'初回は保存場所を1か所選びます。実験版で Pictures を使っていた場合は、同じ場所を選んでください。':fresh?'この場所に「.金庫」を作成します。表フォルダはあとで追加できます。':reset?'復旧コードで金庫を開き、この端末のPINを設定します。':'この端末に登録した6桁のPINを入力してください。';
 if(fresh){state.code=Keys.recovery();$('newCode').textContent=state.code}
}
async function attach(parent,allowNew){
 const old=await Storage.get('home');
 if(parent.name==='.金庫')throw Error('「.金庫」を含む、ひとつ上の親フォルダを選んでください。');
 let v;
 try{v=await parent.getDirectoryHandle('.金庫')}catch(e){
   if(e.name!=='NotFoundError')throw e;
   if(old||!allowNew)throw Error('登録済みの「.金庫」が見つかりません。以前の親フォルダを選んでください。');
   v=await parent.getDirectoryHandle('.金庫',{create:true});
 }
 if(v.name!=='.金庫')throw Error('この保存場所は隠しフォルダ名に対応していません。');
 const cfg=await Keys.config(v);if(old&&(!cfg||old.id!==cfg.id))throw Error('登録してある金庫と異なります。以前の親フォルダを選んでください。');
 Object.assign(state,{parent,vault:v,cfg});authUI(!cfg?'create':await Storage.get('pin:'+cfg.id)?'unlock':'recover');
}
$('choose').onclick=act(async()=>{const parent=await pickDir('kura-parent');await attach(parent,true);say('')});
$('recover').onclick=()=>{if(!busy){clearFields();authUI('recover')}};
$('enter').onclick=act(async()=>{
 const pin=$('pin').value,mode=state.mode;if(!/^\d{6}$/.test(pin))throw Error('PINは数字6桁で入力してください。');
 if(mode!=='unlock'&&pin!==$('repeat').value)throw Error('2回のPINが一致しません。');
 if(!await permitted(state.parent,true))throw Error('保存場所への許可が必要です。「保存場所を選び直す」から再選択できます。');
 if(!state.vault){await attach(state.parent,false)}
 await exclusive(async()=>{
  if(mode==='create'){
   if($('proof').value.trim().toUpperCase()!==state.code.slice(-6))throw Error('控えた復旧コードの最後の6文字を入力してください。');
   await Keys.create(state.vault,pin,state.code);
  }else if(mode==='recover'){await Keys.recover(state.vault,pin,$('code').value)}
  const key=await Keys.unlock(state.vault,pin),cfg=await Keys.config(state.vault);
  await Storage.set('home',{id:cfg.id,parent:state.parent});
  state.cfg=cfg;state.key=key;
 });
 clearFields();state.roots=await Storage.get('roots:'+state.cfg.id)||[];state.side='outer';state.outer=state.inner=recent;
 $('lock').hidden=$('work').hidden=false;$('setup').hidden=true;say('');await refresh();
});
$('pin').onkeydown=e=>{if(e.key==='Enter'&&state.mode==='unlock')$('enter').click()};
$('lock').onclick=()=>{if(busy){wantLock=true;reply?.(false)}else void lock()};
async function initialize(){
 if(!window.isSecureContext||!window.showDirectoryPicker||!crypto.subtle||!navigator.locks)throw Error('Android版Chromeで公開URLを直接開いてください。');
 authUI('pick');const home=await Storage.get('home');
 if(home){
   if(await permitted(home.parent))await attach(home.parent,false);
   else{state.parent=home.parent;state.cfg={id:home.id};authUI(await Storage.get('pin:'+home.id)?'unlock':'recover')}
 }
}
const publicPath=(id,path)=>JSON.stringify([id,path]);
async function scanOuter(){
 const result=[],dirs=[];let skipped=0;const seenKey='seen:'+state.cfg.id;
 // First scan of a directory seeds dates from the filesystem. Later discoveries use the scan date.
 const prior=await Storage.get(seenKey);const seen=prior?JSON.parse(dec.decode(await Kura.open(state.key,prior,'recent-index'))):{};
 const updated={...seen};const now=Date.now();let changed=false;
 async function walk(handle,root,path){
   guard();const id=publicPath(root.id,path),label=[root.handle.name,...path].join(' / ');dirs.push({id,label,handle});
   const baseline=seen[id];const names=Object.create(null);
   for await(const h of handle.values()){
    guard();if(h.name.startsWith('.')||h.name==='Kura-Xiaomi')continue;
    if(h.kind==='directory'){try{await walk(h,root,[...path,h.name])}catch(e){guard();if(!['NotFoundError','NotAllowedError'].includes(e.name))throw e;skipped++}continue}
    const type=typeOf(h.name);if(!type)continue;
    try{const f=await h.getFile();const sig=f.size+'/'+f.lastModified;const prev=baseline&&Object.hasOwn(baseline,h.name)?baseline[h.name]:null;
     const stamp=prev?.[0]===sig?prev[1]:baseline?now:f.lastModified;
     names[h.name]=[sig,stamp];result.push({name:h.name,type,file:f,handle:h,parent:handle,folder:id,path:label,date:stamp});
    }catch(e){if(!['NotFoundError','NotAllowedError'].includes(e.name))throw e;skipped++}
   }
   if(JSON.stringify(names)!==JSON.stringify(baseline)){updated[id]=names;changed=true}
 }
 for(const root of state.roots){if(!await permitted(root.handle)){skipped++;continue}await walk(root.handle,root,[])}
 if(changed){const sealed=await Kura.seal(state.key,enc.encode(JSON.stringify(updated)),'recent-index');await Storage.set(seenKey,sealed)}
 state.files=result;state.publicDirs=dirs;state.skips=skipped;
}
async function scanVault(){
 const folders=[],rows=[];let broken=0;
 async function walk(handle,id,path,parent){
  guard();folders.push({handle,id,path,parent});
  for await(const h of handle.values()){
   guard();try{
    if(h.kind==='directory'&&/^d-[0-9a-f-]+$/.test(h.name)){
     const doc=await (await h.getFileHandle('label')).getFile();const name=dec.decode(await Kura.open(state.key,doc,h.name+'/label'));
     await walk(h,h.name,[...path,name],id);
    }else if(h.kind==='file'&&/^[a-f0-9-]+\.kv2$/.test(h.name)){
     const {meta}=await Media.open(handle,state.key,h.name);rows.push({...meta,id:h.name,parent:handle,folder:id,path:['金庫',...path].join(' / '),date:meta.added});
    }
   }catch{guard();broken++}
  }
 }
 await walk(state.vault,rootId,[],null);state.dirs=folders;state.media=rows;return broken;
}
async function refresh(){const broken=await scanVault();await scanOuter();guard();draw();if(broken||state.skips)say([broken?broken+' 件の金庫項目を読み込めませんでした。':'',state.skips?'表側に未許可または移動済みの場所があります。「表フォルダを追加」で再選択できます。':''].filter(Boolean).join(' '))}
function options(s,rows){s.replaceChildren();for(const [v,label] of rows){const o=document.createElement('option');o.value=v;o.textContent=label;s.append(o)}}
const vaultLabel=f=>['金庫',...f.path].join(' / ');
function draw(){
 const outer=state.side==='outer';resetGrid();$('publicTab').setAttribute('aria-pressed',outer);$('privateTab').setAttribute('aria-pressed',!outer);
 const list=outer?state.publicDirs.map(d=>[d.id,d.label]):state.dirs.map(d=>[d.id,vaultLabel(d)]);
 let loc=outer?state.outer:state.inner;if(!list.some(([v])=>v===loc))loc=recent;if(outer)state.outer=loc;else state.inner=loc;
 options($('location'),[[recent,'最近（全フォルダ）'],...list]);$('location').value=loc;
 $('title').textContent=loc===recent?'最近':(list.find(([v])=>v===loc)?.[1].split(' / ').pop()||'金庫');
 $('where').textContent=outer?(loc===recent?'許可した表フォルダを横断し、新しく見つかった順に表示します。初回は更新日時順です。':'選択したフォルダ直下の写真・動画'):(loc===recent?'金庫全体の追加日時順':'保存場所：'+(list.find(([v])=>v===loc)?.[1]||'金庫'));
 $('addSource').hidden=!outer;$('newFolder').hidden=outer;$('folders').replaceChildren();
 if(!outer&&loc!==recent)for(const f of state.dirs.filter(x=>x.parent===loc)){const b=document.createElement('button');b.textContent='▱ '+f.path.at(-1);b.onclick=()=>{if(!busy){state.inner=f.id;draw()}};$('folders').append(b)}
 options($('dest'),state.dirs.map(d=>[d.id,vaultLabel(d)]));$('dest').value=state.inner===recent?rootId:state.inner;
 items=(outer?state.files:state.media).filter(r=>loc===recent||r.folder===loc).sort((a,b)=>b.date-a.date||a.name.localeCompare(b.name,'ja'));
 $('total').textContent=items.length+' 件';$('transfer').textContent=outer?'金庫に入れる':'裏フォルダへ移す';paintUI();
 const grid=$('grid');for(const [i,r] of items.entries()){
  const b=document.createElement('button');b.className='tile';b.dataset.i=i;b.setAttribute('aria-pressed',false);
  let url='';if(outer&&r.type.startsWith('image/')){url=URL.createObjectURL(r.file);urls.push(url)}else if(!outer&&r.thumb?.startsWith('data:image/jpeg;base64,'))url=r.thumb;
  if(url){const img=new Image();img.src=url;img.alt='';img.draggable=false;img.loading='lazy';b.append(img)}else{const icon=document.createElement('span');icon.className='poster';icon.textContent=r.type.startsWith('video/')?'▷':'▧';b.append(icon)}
  const name=document.createElement('b');name.textContent=r.name;const date=document.createElement('small');date.textContent=new Date(r.date).toLocaleDateString('ja-JP')+' · '+r.path;b.append(name,date);
  b.onclick=e=>{if(busy||(paint&&e.detail!==0))return;if(outer||paint||sel.size)pick(i,!sel.has(i));else act(()=>openView(r))()};grid.append(b)
 }
 if(!items.length){const p=document.createElement('p');p.textContent=outer&&!state.roots.length?'「表フォルダを追加」から Camera や Screenshots を選んでください。':'ここにはまだ写真・動画がありません。';grid.append(p)}
}
function paintUI(){$('grid').classList.toggle('paint',paint);$('drag').setAttribute('aria-pressed',paint);$('drag').textContent='なぞって選択：'+(paint?'オン':'オフ')}
function pick(i,on){if(on)sel.add(i);else sel.delete(i);$('grid').children[i].setAttribute('aria-pressed',on);$('count').textContent=sel.size+'件を選択';$('bar').hidden=!sel.size}
$('drag').onclick=()=>{if(!busy){paint=!paint;paintUI()}};
$('grid').onpointerdown=e=>{const b=e.target.closest('.tile');if(!b||busy||!paint||!e.isPrimary||e.button!==0)return;const i=+b.dataset.i;gesture={id:e.pointerId,i,on:!sel.has(i)};$('grid').setPointerCapture(e.pointerId);pick(i,gesture.on);e.preventDefault()};
$('grid').onpointermove=e=>{if(!gesture||gesture.id!==e.pointerId)return;const el=document.elementFromPoint(e.clientX,e.clientY)?.closest('.tile');if(!el||!$('grid').contains(el))return;const i=+el.dataset.i;for(let j=Math.min(i,gesture.i);j<=Math.max(i,gesture.i);j++)pick(j,gesture.on);gesture.i=i};
for(const ev of ['pointercancel','pointerup','lostpointercapture'])$('grid').addEventListener(ev,()=>gesture=null);
$('clear').onclick=()=>{if(!busy)for(const i of [...sel])pick(i,false)};$('selectAll').onclick=()=>{if(!busy)items.forEach((_,i)=>pick(i,true))};
function side(v){if(busy)return;say('');state.side=v;paint=false;draw()}
$('publicTab').onclick=()=>side('outer');$('privateTab').onclick=()=>side('inner');
$('refresh').onclick=act(refresh);$('location').onchange=()=>{if(busy)return;if(state.side==='outer')state.outer=$('location').value;else state.inner=$('location').value;draw()};
$('addSource').onclick=act(async()=>{
 const h=await pickDir('kura-import');if(h.name.startsWith('.')||await state.vault.resolve(h)!==null)throw Error('金庫の外の表フォルダを選んでください。');
 const roots=[...state.roots];let replaced=false;
 for(const r of roots){if(await r.handle.isSameEntry(h)){r.handle=h;replaced=true;break}
 if(await r.handle.resolve(h)!==null||await h.resolve(r.handle)!==null)throw Error('登録済みの表フォルダと範囲が重複しています。')}
 if(!replaced)roots.push({id:crypto.randomUUID(),handle:h});await Storage.set('roots:'+state.cfg.id,roots);state.roots=roots;state.outer=recent;say('');await refresh()
});
$('newFolder').onclick=act(()=>exclusive(async()=>{
 const parentId=state.inner===recent?rootId:state.inner;const parent=state.dirs.find(d=>d.id===parentId);
 const value=await ask('子フォルダを作る','作成先：'+vaultLabel(parent),'作成','フォルダ名');if(!value)return;
 const name=value.trim();if(!name||name.length>80||/[\/\\\u0000-\u001f]/.test(name)||['.','..'].includes(name))throw Error('フォルダ名は1〜80文字で入力してください。');
 await scanVault();if(state.dirs.some(d=>d.parent===parentId&&d.path.at(-1)===name))throw Error('同じ場所に同名のフォルダがあります。');
 const id='d-'+crypto.randomUUID();const dir=await parent.handle.getDirectoryHandle(id,{create:true});
 await Kura.create(dir,'label',await Kura.seal(state.key,enc.encode(name),id+'/label'));state.inner=id;await scanVault();draw();say('フォルダを作成しました。')
}));
async function ensureConfig(){
 const cfg=await Keys.config(state.vault);if(!cfg||cfg.id!==state.cfg.id||cfg.box!==state.cfg.box)throw Error('金庫設定が変更されています。');
}
async function importOne(file,name,type,dest){
 guard();const hash=await Media.hash(file,guard);
 const existing=state.media.find(m=>m.folder===dest.id&&m.hash===hash&&m.name===name);
 let id=existing?.id;
 if(!id){
  const meta={name,type,size:file.size,hash,added:Date.now(),modified:file.lastModified||Date.now(),thumb:await Media.thumb(file)};
  id=await Media.write(dest.handle,state.key,file,meta,guard);
 }
 const reader=await Media.open(dest.handle,state.key,id);
 if(reader.meta.hash!==hash||reader.meta.name!==name)throw Error('金庫内のデータと原本が一致しません。');
 await Media.verify(reader,guard);
 if(!existing)state.media.push({...reader.meta,id,folder:dest.id,parent:dest.handle});
 return {dest:dest.handle,id,hash,name};
}
async function moveInside(row,dest){
 if(row.folder===dest.id)return false;
 const src=await Media.open(row.parent,state.key,row.id),old=await (await row.parent.getFileHandle(row.id)).getFile();
 const target=await Kura.lookup(dest.handle,row.id);
 if(!target)await Kura.create(dest.handle,row.id,old);
 let copy=await Media.open(dest.handle,state.key,row.id);await Media.verify(copy,guard);
 if(copy.meta.hash!==src.meta.hash||copy.meta.name!==src.meta.name)throw Error('移動先の照合に失敗しました。');
 await ensureConfig();guard();await row.parent.removeEntry(row.id);return true;
}
$('transfer').onclick=act(()=>exclusive(async()=>{
 const batch=[...sel].map(i=>items[i]),dest=state.dirs.find(d=>d.id===$('dest').value);if(!dest||!batch.length)return;
 const errors=[];if(state.side==='inner'){
  let moved=0;for(const r of batch){guard();try{if(await moveInside(r,dest))moved++}catch(e){errors.push(r.name+'：'+err(e))}}
  await scanVault();draw();say(moved+'件を '+vaultLabel(dest)+' に移しました。'+(errors.length?'\n'+errors.join('\n'):''));return
 }
 const ready=[];let k=0;for(const r of batch){
  guard();say('金庫へ保存・照合中 '+(++k)+' / '+batch.length);
  try{const f=await r.handle.getFile();ready.push({...await importOne(f,r.name,r.type,dest),row:r})}catch(e){errors.push(r.name+'：'+err(e))}
 }
 let deleted=0;guard();
 if(ready.length&&await ask('元ファイルを削除しますか？',vaultLabel(dest)+' に保存し、内容を照合しました。\n'+ready.map(x=>x.row.path+' / '+x.name).join('\n')+'\nキャンセルすると両方に残ります。',ready.length+'件の元を削除')){
  for(const rec of ready){guard();try{
   const {row}=rec;await ensureConfig();const reader=await Media.open(rec.dest,state.key,rec.id);await Media.verify(reader,guard);
   const h=await row.parent.getFileHandle(row.name);if(reader.meta.hash!==rec.hash||!await h.isSameEntry(row.handle)||reader.meta.hash!==await Media.hash(await h.getFile(),guard))throw Error('元が変更されたため保持しました。');
   guard();await row.parent.removeEntry(row.name);deleted++;
  }catch(e){errors.push(rec.row.name+'：'+err(e))}}
 }
 await refresh();say('金庫で照合済み '+ready.length+'件 ／ 元を削除 '+deleted+'件。'+(ready.length>deleted?' 元が両方にある項目：'+(ready.length-deleted)+'件。':'')+(errors.length?'\n'+errors.join('\n'):''));
}));
$('legacy').onclick=act(()=>exclusive(async()=>{
 const h=await pickDir('kura-old');if(!await Kura.lookup(h,'kura-v1.key'))throw Error('旧 Kura-Xiaomi 内の Vault フォルダを選んでください。');
 const pass=await ask('実験版を引き継ぐ','元の金庫を残したまま、「金庫 / 実験版から」にコピーします。','コピーする','旧パスフレーズ',true);if(!pass)return;
 const old=await Kura.unlock(h,pass,pass);await scanVault();let dest=state.dirs.find(d=>d.parent===rootId&&d.path.at(-1)==='実験版から');
 if(!dest){const id='d-'+crypto.randomUUID();const handle=await state.vault.getDirectoryHandle(id,{create:true});await Kura.create(handle,'label',await Kura.seal(state.key,enc.encode('実験版から'),id+'/label'));dest={handle,id}}
 let count=0,bad=0;for await(const e of h.values()){guard();if(e.kind!=='file'||!e.name.endsWith('.kura'))continue;
 try{const {meta,bytes}=await Kura.read(old,h,e.name,true);const file=new File([bytes],meta.name,{type:meta.type});await importOne(file,meta.name,meta.type,dest);count++}catch{guard();bad++}}
 state.inner=dest.id;state.side='inner';await refresh();say('旧金庫から '+count+'件を照合しました。'+(bad?' 読み込み失敗 '+bad+'件。':'')+' 旧データは保持しています。');
}));
async function openView(row){
 const reader=await Media.open(row.parent,state.key,row.id);guard();closeView();view=reader;
 $('viewName').textContent=row.name;$('viewPath').textContent=row.path;const movie=row.type.startsWith('video/');
 const el=document.createElement(movie?'video':'img');
 if(movie&&navigator.serviceWorker?.controller){
  streamToken=crypto.randomUUID();el.src=new URL('./__play/'+streamToken,location.href).href;el.controls=true;el.playsInline=true;
 }else{
  if(movie&&row.size>64*1024*1024)throw Error('長い動画の再生には、オフライン準備完了後にアプリを開き直してください。');
  const parts=[];await Media.verify(reader,guard,b=>parts.push(b));guard();viewerURL=URL.createObjectURL(new Blob(parts,{type:row.type}));el.src=viewerURL;if(movie){el.controls=true;el.playsInline=true}else el.alt=row.name;
 }
 el.onerror=()=>{$('viewPath').textContent='この端末で表示・再生できない形式か、データが読み込めません。復元コピーは可能です。'};
 $('preview').append(el);$('viewer').showModal();
}
$('close').onclick=closeView;$('viewer').oncancel=e=>{e.preventDefault();closeView()};
$('restore').onclick=act(()=>exclusive(async()=>{
 const reader=view;if(!reader)return;const d=await pickDir('kura-restore');guard();
 if(await state.vault.resolve(d)!==null)throw Error('復元先には金庫の外の表フォルダを選んでください。');
 let name=reader.meta.name;const existing=await Kura.lookup(d,name);
 if(existing){if(await Media.hash(await existing.getFile(),guard)===reader.meta.hash){closeView();say('選択先に同じ内容のファイルがあります。金庫にも残っています。');return}
 name='復元-'+crypto.randomUUID().slice(0,8)+'-'+name}
 if(await Kura.lookup(d,name))throw Error('復元先に同名ファイルがあります。');
 const h=await d.getFileHandle(name,{create:true}),w=await h.createWritable();
 try{await Media.verify(reader,guard,b=>w.write(b));guard();await w.close()}catch(e){try{await w.abort()}catch{}throw e}
 if(await Media.hash(await h.getFile(),guard)!==reader.meta.hash)throw Error('復元結果が一致しません。金庫は保持しています。');
 closeView();await refresh();say(d.name+' に '+name+' を復元しました。金庫にも残っています。');
}));
function parseRange(range,size){
 if(!range)return {start:0,end:size-1,status:200};
 const m=/^bytes=(\d*)-(\d*)$/.exec(range);
 if(!m||(!m[1]&&!m[2])||!size)return null;
 const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
 const end=m[1]&&m[2]?Math.min(size-1,Number(m[2])):size-1;
 return Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&start<=end&&start<size?{start,end,status:206}:null;
}
if('serviceWorker' in navigator){
 navigator.serviceWorker.addEventListener('message',ev=>{
  const port=ev.ports[0];if(!port||ev.data?.kind!=='media'||ev.source!==navigator.serviceWorker.controller)return;
  const reader=view,token=streamToken;
  if(!state.key||!reader||!token||token!==ev.data.token||document.hidden){port.postMessage({status:403});return}
  const size=reader.meta.size,r=parseRange(ev.data.range,size);
  if(!r){port.postMessage({status:416,headers:{'Content-Range':'bytes */'+size}});return}
  const {start,end,status}=r;let pos=start;
  const stream=new ReadableStream({async pull(ctrl){try{
   if(token!==streamToken||document.hidden||!state.key)throw Error('金庫はロックされています。');
   if(pos>end){ctrl.close();return}const i=Math.floor(pos/Media.step),chunk=new Uint8Array(await reader.chunk(i));
   if(token!==streamToken||document.hidden)throw Error('再生を終了しました。');
   const offset=pos%Media.step,n=Math.min(chunk.length-offset,end-pos+1);ctrl.enqueue(chunk.subarray(offset,offset+n));pos+=n;if(pos>end)ctrl.close();
  }catch(e){ctrl.error(e)}}});
  const headers={'Content-Type':reader.meta.type,'Accept-Ranges':'bytes','Content-Length':String(Math.max(0,end-start+1)),'Cache-Control':'no-store'};
  if(status===206)headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
  port.postMessage({status,headers,stream},[stream]);
 });
 navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{$('offline').textContent='オフライン準備完了'}).catch(()=>{$('offline').textContent='オフライン準備失敗'});
}
initialize().catch(e=>say(err(e)));

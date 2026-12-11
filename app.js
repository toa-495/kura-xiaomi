'use strict';
const $=id=>document.getElementById(id);
const types={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',mp4:'video/mp4',webm:'video/webm'};
const mediaType=name=>types[name.toLowerCase().split('.').pop()]||'';
let key,vault,keyFileHash,source,tab='source',busy=false,paint=false,gesture=null,viewId,viewURL,sessionHidden=false;
let selected=new Set(),items=[],urls=[];
const say=s=>{$('status').textContent=s};
function errorText(e){
  if(e.name==='AbortError')return '操作をキャンセルしました。';
  if(['NotAllowedError','SecurityError','NoModificationAllowedError'].includes(e.name))return 'フォルダへのアクセスが許可されませんでした。Chromeで開き、内部ストレージ内の書き込み可能なフォルダを選んでください。';
  if(e.name==='OperationError')return 'パスフレーズが違うか、暗号ファイルが壊れています。';
  return e.message||e.name;
}
function controls(on){for(const id of ['start','samples','switch','sourceTab','vaultTab','drag','lock','move','restore','close'])$(id).disabled=!on}
function task(action){
  return async()=>{
    if(busy)return;busy=true;controls(false);
    try{await action()}catch(e){say(errorText(e))}finally{busy=false;controls(true);updateCount();if(sessionHidden){sessionHidden=false;lock()}}
  };
}
const exclusive=fn=>navigator.locks.request('kura-xiaomi-v1',{ifAvailable:true},lock=>{
  if(!lock)throw Error('別タブが処理中です。完了後にもう一度操作してください。');return fn();
});
function closeView(){if($('viewer').open)$('viewer').close();$('preview').replaceChildren();$('viewName').textContent='';if(viewURL)URL.revokeObjectURL(viewURL);viewURL=null;viewId=null}
function clearGrid(){urls.forEach(u=>URL.revokeObjectURL(u));urls=[];items=[];selected.clear();$('grid').replaceChildren()}
function lock(){
  closeView();clearGrid();key=vault=keyFileHash=source=null;paint=false;gesture=null;$('pass').value=$('repeat').value='';$('work').hidden=true;$('setup').hidden=false;$('folder').textContent='';say('金庫をロックしました。');
}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&key){if(busy)sessionHidden=true;else lock()}});
function updateCount(){$('count').textContent=selected.size+' 件を選択';$('move').disabled=busy||!selected.size}
function paintMode(){const active=paint&&tab==='source';$('drag').textContent='なぞって選択：'+(active?'オン':'オフ');$('drag').setAttribute('aria-pressed',active);$('grid').classList.toggle('paint',active)}
function pick(i,value){if(value)selected.add(i);else selected.delete(i);$('grid').children[i]?.setAttribute('aria-pressed',value);updateCount()}
function cell(row,i){
  const b=document.createElement('button');b.className='tile';b.dataset.i=i;
  if(tab==='source')b.setAttribute('aria-pressed','false');
  if(row.url){const img=new Image();img.alt='';img.draggable=false;img.loading='lazy';img.src=row.url;b.append(img)}
  else{const icon=document.createElement('span');icon.className='poster';icon.textContent=row.type.startsWith('video/')?'▷':'▧';b.append(icon)}
  const name=document.createElement('b');name.textContent=row.name;b.append(name);
  b.onclick=e=>{if(busy)return;if(tab==='vault')return task(()=>view(row.id))();if(paint&&e.detail!==0)return;pick(i,!selected.has(i))};return b;
}
async function indexVault(){
  const rows=[];let broken=0;
  for await(const entry of vault.values())if(entry.kind==='file'&&/^[a-f0-9-]+\.kura$/.test(entry.name)){
    try{const {meta}=await Kura.read(key,vault,entry.name);rows.push({...meta,id:entry.name})}catch{broken++}
  }return {rows,broken};
}
async function render(next=tab){
  tab=next;clearGrid();$('sourceTab').setAttribute('aria-pressed',tab==='source');$('vaultTab').setAttribute('aria-pressed',tab==='vault');
  $('srcTools').hidden=$('bar').hidden=tab!=='source';$('title').textContent=tab==='source'?'写真・動画を選ぶ':'金庫の中身';
  $('folder').textContent=tab==='source'?source.name:'Kura-Xiaomi / Vault';paintMode();
  if(tab==='source'){
    for await(const h of source.values())if(h.kind==='file'&&mediaType(h.name)){
      const file=await h.getFile(),type=mediaType(h.name);
      const url=type.startsWith('image/')&&file.size<=Kura.max?URL.createObjectURL(file):null;
      if(url)urls.push(url);items.push({name:h.name,handle:h,type,url});
    }
  }else{const idx=await indexVault();items=idx.rows;if(idx.broken)say(idx.broken+' 件の金庫ファイルを読み込めませんでした。')}
  items.sort((a,b)=>a.name.localeCompare(b.name,'ja'));items.forEach((r,i)=>$('grid').append(cell(r,i)));$('total').textContent=items.length+' 件';
  if(!items.length){const p=document.createElement('p');p.textContent=tab==='source'?'表示する項目がありません。':'まだ保管した項目がありません。';$('grid').append(p)}
  updateCount();
}
$('grid').addEventListener('pointerdown',e=>{
  const tile=e.target.closest('.tile');if(!paint||busy||tab!=='source'||!tile||!e.isPrimary||e.button!==0)return;
  const i=Number(tile.dataset.i);gesture={pointer:e.pointerId,last:i,value:!selected.has(i)};
  $('grid').setPointerCapture(e.pointerId);pick(i,gesture.value);e.preventDefault();
});
$('grid').addEventListener('pointermove',e=>{
  if(!gesture||gesture.pointer!==e.pointerId)return;
  const tile=document.elementFromPoint(e.clientX,e.clientY)?.closest('.tile');if(!tile||!$('grid').contains(tile))return;
  const i=Number(tile.dataset.i);for(let j=Math.min(i,gesture.last);j<=Math.max(i,gesture.last);j++)pick(j,gesture.value);gesture.last=i;
});
for(const ev of ['pointercancel','lostpointercapture','pointerup'])$('grid').addEventListener(ev,()=>{gesture=null});
$('drag').onclick=()=>{paint=!paint;paintMode()};
$('start').onclick=task(async()=>{
  if(!window.showDirectoryPicker||!crypto.subtle||!navigator.locks)throw Error('このブラウザでは実験できません。Android版ChromeでHTTPSの公開URLを直接開いてください。');
  const pass=$('pass').value,repeat=$('repeat').value;if(pass.length<12)throw Error('パスフレーズは12文字以上にしてください。');
  const parent=await showDirectoryPicker({id:'kura-parent',mode:'readwrite'});
  await exclusive(async()=>{
    const root=await parent.getDirectoryHandle('Kura-Xiaomi',{create:true});
    const v=await root.getDirectoryHandle('Vault',{create:true});
    const k=await Kura.unlock(v,pass,repeat);
    const s=await root.getDirectoryHandle('Samples',{create:true});const cfg=await (await v.getFileHandle('kura-v1.key')).getFile();
    keyFileHash=await Kura.digest(await cfg.arrayBuffer());vault=v;source=s;key=k;
  });
  $('pass').value=$('repeat').value='';$('setup').hidden=true;$('work').hidden=false;say('金庫を開きました。');await render('source');
});
$('sourceTab').onclick=task(()=>render('source'));$('vaultTab').onclick=task(()=>render('vault'));$('lock').onclick=lock;
$('switch').onclick=task(async()=>{
  const d=await showDirectoryPicker({id:'kura-import',mode:'readwrite'});
  if(await vault.isSameEntry(d))throw Error('取り込み元には写真のあるフォルダを選んでください。');
  sessionHidden=false;source=d;say('取り込み元を変更しました。');await render('source');
});
$('samples').onclick=task(()=>exclusive(async()=>{
  const group=crypto.randomUUID().slice(0,8);
  for(const [i,color] of ['#355d48','#a66c45','#4d7092'].entries()){
    const c=document.createElement('canvas');c.width=640;c.height=400;const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,640,400);ctx.fillStyle='#f7e6b3';ctx.beginPath();ctx.arc(450,120,65,0,2*Math.PI);ctx.fill();ctx.fillStyle='#172d27';ctx.beginPath();ctx.moveTo(0,340);ctx.lineTo(210,135+i*17);ctx.lineTo(365,280);ctx.lineTo(505,160);ctx.lineTo(640,290);ctx.lineTo(640,400);ctx.lineTo(0,400);ctx.fill();ctx.font='bold 34px sans-serif';ctx.fillStyle='white';ctx.fillText('KURA  /  0'+(i+1),32,365);
    const blob=await new Promise(r=>c.toBlob(r,'image/png'));if(!blob)throw Error('サンプル作成に失敗しました。');
    await Kura.create(source,'KURA-test-'+group+'-'+(i+1)+'.png',blob);
  }await render();say('テスト画像を3枚作りました。2枚をなぞって選択してください。');
}));
async function verifiedOriginal(record){
  const h=await source.getFileHandle(record.name);
  if(!await h.isSameEntry(record.handle))throw Error('原本が入れ替わっています。');
  const f=await h.getFile();if(f.size>Kura.max||await Kura.digest(await f.arrayBuffer())!==record.hash)throw Error('原本が変更されています。');
}
$('move').onclick=task(()=>exclusive(async()=>{
  const batch=[...selected].map(i=>items[i]),ready=[],errors=[];const {rows}=await indexVault();
  for(const row of batch){try{
    if(sessionHidden)break;
    const f=await row.handle.getFile();if(f.size>Kura.max)throw Error('32 MiBを超えています。');
    const bytes=await f.arrayBuffer(),hash=await Kura.digest(bytes);
    let record=rows.find(r=>r.name===row.name&&r.hash===hash);
    if(!record){const id=crypto.randomUUID()+'.kura';const meta={name:row.name,type:row.type,hash};const blob=await Kura.pack(key,id,meta,bytes);await Kura.create(vault,id,blob);record={...meta,id};rows.push(record)}
    const check=await Kura.read(key,vault,record.id,true);
    if(check.meta.hash!==hash||check.meta.name!==row.name)throw Error('保存内容が一致しません。');
    ready.push({...record,handle:row.handle});
  }catch(e){errors.push(row.name+'：'+errorText(e))}}
  let deleted=0;
  if(ready.length&&!document.hidden&&!sessionHidden&&confirm('金庫への保存と検証が完了しました。次の元ファイルを端末から削除しますか？\n\n'+ready.map(r=>r.name).join('\n')+'\n\nキャンセルすると元ファイルも残ります。')){
    for(const r of ready){try{
      if(sessionHidden||document.hidden)break;
      const cfg=await (await vault.getFileHandle('kura-v1.key')).getFile();
      if(cfg.size>1024||await Kura.digest(await cfg.arrayBuffer())!==keyFileHash)throw Error('金庫設定が変更されています。');
      const check=await Kura.read(key,vault,r.id,true);if(check.meta.hash!==r.hash)throw Error('金庫の内容が変わっています。');
      await verifiedOriginal(r);await source.removeEntry(r.name);deleted++;
    }catch(e){errors.push(r.name+'：'+errorText(e))}}
  }
  await render();say('金庫で検証済み '+ready.length+' 件 ／ 元を削除 '+deleted+' 件。'+(ready.length>deleted?' 元ファイルあり '+(ready.length-deleted)+' 件。':'')+(errors.length?'\n'+errors.join('\n'):''));
}));
async function view(id){
  const {meta,bytes}=await Kura.read(key,vault,id,true);closeView();viewId=id;
  viewURL=URL.createObjectURL(new Blob([bytes],{type:meta.type}));
  const el=document.createElement(meta.type.startsWith('video/')?'video':'img');el.src=viewURL;
  if(el.tagName==='VIDEO'){el.controls=true;el.playsInline=true}else el.alt=meta.name;
  $('viewName').textContent=meta.name;$('preview').append(el);$('viewer').showModal();
}
$('close').onclick=closeView;$('viewer').addEventListener('cancel',e=>{e.preventDefault();if(!busy)closeView()});
$('restore').onclick=task(()=>exclusive(async()=>{
  const {meta,bytes}=await Kura.read(key,vault,viewId,true);
  const target=await Kura.lookup(source,meta.name);let name=meta.name;
  if(target){const file=await target.getFile();if(file.size<=Kura.max&&await Kura.digest(await file.arrayBuffer())===meta.hash){closeView();say('取り込み元に同じ内容がありました。金庫にも保管されています。');return}
  name='KURA-'+crypto.randomUUID().slice(0,8)+'-'+meta.name}
  const h=await Kura.create(source,name,new Blob([bytes],{type:meta.type}));
  if(await Kura.digest(await (await h.getFile()).arrayBuffer())!==meta.hash)throw Error('復元の検証に失敗しました。金庫は保持しています。');
  closeView();say(source.name+' に '+name+' を復元しました。金庫にも保管されています。');
}));
if('serviceWorker' in navigator&&window.isSecureContext){
  navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{$('offline').textContent='オフライン準備完了'}).catch(()=>{$('offline').textContent='オフライン準備失敗'});
}else $('offline').textContent='HTTPSで開いてください';

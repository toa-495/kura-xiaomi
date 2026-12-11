'use strict';
const Storage = (() => {
  const db = new Promise((resolve,reject)=>{
    const req=indexedDB.open('kura-xiaomi-v2',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('settings');
    req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);
  });
  async function run(name,value,write){
    const store=(await db).transaction('settings',write?'readwrite':'readonly');
    const req=write?store.objectStore('settings').put(value,name):store.objectStore('settings').get(name);
    return new Promise((resolve,reject)=>{store.oncomplete=()=>resolve(req.result);store.onabort=()=>reject(store.error||Error('端末設定を保存できませんでした。'));});
  }
  return {get:k=>run(k,null,false),set:(k,v)=>run(k,v,true)};
})();
const Keys = (() => {
  const text=new TextEncoder(), cfgName='kura-v2.key';
  const hex=b=>Kura.hex(b), unhex=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
  async function aes(bytes){return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt'])}
  const recovery=()=>hex(Kura.rand(24)).toUpperCase().match(/.{6}/g).join('-');
  async function recoveryKey(code){
    const raw=code.replace(/[\s-]/g,'').toLowerCase();
    if(!/^[a-f0-9]{48}$/.test(raw))throw Error('復旧コードの全8組を入力してください。');
    return aes(await crypto.subtle.digest('SHA-256',text.encode('KURA recovery v2 '+raw)));
  }
  async function pinKey(pin,device,salt){
    if(!/^\d{6}$/.test(pin))throw Error('PINは半角数字6桁です。');
    const secret=await crypto.subtle.sign('HMAC',device,text.encode(pin));
    return Kura.derive(hex(secret),unhex(salt));
  }
  async function bind(pin,id,master){
    const device=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign']);
    const salt=hex(Kura.rand(16));
    const wrapped=await Kura.seal(await pinKey(pin,device,salt),master,id+'/pin');
    await Storage.set('pin:'+id,{salt,device,wrapped});
    await Storage.set('attempt:'+id,{count:0,until:0});
  }
  async function config(dir){
    const h=await Kura.lookup(dir,cfgName);if(!h)return null;
    const f=await h.getFile();if(f.size>4096)throw Error('金庫設定を読み込めません。');
    const cfg=JSON.parse(await f.text());
    if(cfg.v!==2||typeof cfg.id!=='string'||!/^[0-9a-f]{120}$/.test(cfg.box))throw Error('金庫設定が壊れています。');
    return cfg;
  }
  async function create(dir,pin,code){
    if(!/^\d{6}$/.test(pin))throw Error('PINは半角数字6桁です。');
    for await(const e of dir.values())if(e.name!=='.nomedia')throw Error('空でない金庫は初期化できません。');
    const id=crypto.randomUUID(),master=Kura.rand(32);
    try{
      const rk=await recoveryKey(code),wrapped=await Kura.seal(rk,master,id+'/recovery');
      const box=hex(await wrapped.arrayBuffer());
      await Kura.create(dir,cfgName,new Blob([JSON.stringify({v:2,id,box})]));
      await recover(dir,pin,code);
      return unlock(dir,pin);
    }finally{master.fill(0)}
  }
  async function recover(dir,pin,code){
    const cfg=await config(dir);if(!cfg)throw Error('金庫設定が見つかりません。');
    const raw=new Uint8Array(await Kura.open(await recoveryKey(code),new Blob([unhex(cfg.box)]),cfg.id+'/recovery'));
    try{await bind(pin,cfg.id,raw)}finally{raw.fill(0)}
  }
  async function unlock(dir,pin){
    const cfg=await config(dir);if(!cfg)throw Error('金庫設定が見つかりません。');
    const slot=await Storage.get('pin:'+cfg.id);
    if(!slot)throw Error('この端末のPIN登録がありません。「復旧コードで再登録」を使ってください。');
    const attemptKey='attempt:'+cfg.id;
    const attempts=await Storage.get(attemptKey)||{count:0,until:0};
    if(attempts.until>Date.now())throw Error('続けてPINが違ったため、あと'+Math.ceil((attempts.until-Date.now())/1000)+'秒後に試してください。');
    let raw;
    try{
      raw=new Uint8Array(await Kura.open(await pinKey(pin,slot.device,slot.salt),slot.wrapped,cfg.id+'/pin'));
    }catch(e){
      if(e.name==='OperationError'){
        const count=attempts.count+1;
        await Storage.set(attemptKey,{count,until:count<5?0:Date.now()+Math.min(900000,30000*2**Math.min(5,count-5))});
      }
      throw e;
    }
    if(attempts.count)await Storage.set(attemptKey,{count:0,until:0});
    try{return await aes(raw)}finally{raw.fill(0)}
  }
  return {cfgName,config,recovery,create,recover,unlock};
})();

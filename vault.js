'use strict';
const Kura = (() => {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const max = 32 * 1024 * 1024;
  const rand = n => crypto.getRandomValues(new Uint8Array(n));
  const hex = bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('');
  const digest = async bytes => hex(await crypto.subtle.digest('SHA-256', bytes));
  async function derive(pass, salt) {
    const base = await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  async function seal(key, data, label) {
    const iv=rand(12), body=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(label)},key,data);
    return new Blob([iv,body]);
  }
  async function open(key, blob, label) {
    if(blob.size<28 || blob.size>max+65536) throw Error('金庫ファイルのサイズが不正です。');
    const bytes=new Uint8Array(await blob.arrayBuffer());
    return crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),additionalData:enc.encode(label)},key,bytes.subarray(12));
  }
  async function write(handle, data) {
    const stream=await handle.createWritable();
    try {await stream.write(data); await stream.close()} catch(e){try{await stream.abort()}catch{} throw e}
  }
  async function lookup(dir,name) {
    try{return await dir.getFileHandle(name)} catch(e){if(e.name==='NotFoundError') return null; throw e}
  }
  async function create(dir,name,data) {
    if(await lookup(dir,name)) throw Error('同名ファイルが存在します。');
    const handle=await dir.getFileHandle(name,{create:true});await write(handle,data);return handle;
  }
  async function unlock(dir,pass,repeat) {
    const cfg='kura-v1.key', existing=await lookup(dir,cfg);
    if(existing){
      const file=await existing.getFile();if(file.size>1024) throw Error('金庫設定が不正です。');
      const key=await derive(pass,new Uint8Array(await file.slice(0,16).arrayBuffer()));
      if(dec.decode(await open(key,file.slice(16),'KURA-KEY-1'))!=='Kura') throw Error('金庫設定を確認してください。');
      return key;
    }
    for await(const entry of dir.values()) throw Error('空でない金庫に鍵設定がありません。バックアップを確認してください。');
    if(pass!==repeat) throw Error('新しい金庫のパスフレーズを2回同じ内容で入力してください。');
    const salt=rand(16), key=await derive(pass,salt);
    await create(dir,cfg,new Blob([salt,await seal(key,enc.encode('Kura'),'KURA-KEY-1')]));
    return unlock(dir,pass,repeat);
  }
  async function pack(key,id,meta,bytes){
    const header=await seal(key,enc.encode(JSON.stringify(meta)),id+'/info');
    const n=new Uint8Array(4);new DataView(n.buffer).setUint32(0,header.size);
    return new Blob([n,header,await seal(key,bytes,id+'/data')]);
  }
  async function read(key,dir,id,full=false){
    const f=await (await dir.getFileHandle(id)).getFile();
    if(f.size<60||f.size>max+65536)throw Error('金庫ファイルのサイズが不正です。');
    const n=new DataView(await f.slice(0,4).arrayBuffer()).getUint32(0);
    if(n<28||n>32768||4+n+28>f.size)throw Error('金庫ファイルの形式が不正です。');
    const meta=JSON.parse(dec.decode(await open(key,f.slice(4,4+n),id+'/info')));
    if(!full)return {meta};
    const bytes=await open(key,f.slice(4+n),id+'/data');
    if(await digest(bytes)!==meta.hash)throw Error('読み戻し検証に失敗しました。');
    return {meta,bytes};
  }
  return {max,digest,unlock,pack,read,create,lookup,seal,open,derive,write,rand,hex};
})();

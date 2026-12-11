'use strict';
const Media = (() => {
  const step=2*1024*1024, enc=new TextEncoder(),dec=new TextDecoder();
  const part=(file,i)=>file.slice(i*step,(i+1)*step);
  async function hash(file,guard=()=>{}){
    const chunks=[];for(let i=0;i*step<file.size;i++){guard();chunks.push(await Kura.digest(await part(file,i).arrayBuffer()))}
    return Kura.digest(enc.encode(file.size+':'+chunks.join('')));
  }
  async function write(dir,key,file,meta,guard){
    const id=crypto.randomUUID()+'.kv2';
    const header=await Kura.seal(key,enc.encode(JSON.stringify(meta)),id+'/meta');
    const size=new Uint8Array(4);new DataView(size.buffer).setUint32(0,header.size);
    const h=await dir.getFileHandle(id,{create:true}),w=await h.createWritable();
    try{
      await w.write(size);await w.write(header);
      for(let i=0;i*step<file.size;i++){guard();await w.write(await Kura.seal(key,await part(file,i).arrayBuffer(),id+'/'+i))}
      await w.close();
    }catch(e){try{await w.abort()}catch{}throw e}
    return id;
  }
  async function open(dir,key,id){
    const file=await (await dir.getFileHandle(id)).getFile();
    if(file.size<4)throw Error('金庫ファイルが不完全です。');
    const n=new DataView(await file.slice(0,4).arrayBuffer()).getUint32(0);
    if(n<28||n>512*1024||file.size<4+n)throw Error('金庫ファイルのヘッダーが不正です。');
    const meta=JSON.parse(dec.decode(await Kura.open(key,file.slice(4,4+n),id+'/meta')));
    if(!Number.isSafeInteger(meta.size)||meta.size<0||file.size!==4+n+meta.size+28*Math.ceil(meta.size/step))throw Error('金庫ファイルの長さが一致しません。');
    async function chunk(i){
      const start=4+n+i*(step+28),size=Math.min(step,meta.size-i*step);
      return Kura.open(key,file.slice(start,start+size+28),id+'/'+i);
    }
    return {id,meta,chunk};
  }
  async function verify(reader,guard=()=>{},sink=null){
    const chunks=[],m=reader.meta;
    for(let i=0;i*step<m.size;i++){guard();const b=await reader.chunk(i);chunks.push(await Kura.digest(b));if(sink)await sink(b)}
    if(await Kura.digest(enc.encode(m.size+':'+chunks.join('')))!==m.hash)throw Error('データの照合に失敗しました。');
  }
  async function thumb(file){
    if(!file.type.startsWith('image/')||file.size>32*1024*1024)return '';
    let pic;try{
      pic=await createImageBitmap(file,{resizeWidth:240,resizeQuality:'low'});
      const c=document.createElement('canvas');c.width=200;c.height=132;
      const z=Math.max(c.width/pic.width,c.height/pic.height),w=pic.width*z,h=pic.height*z;
      c.getContext('2d').drawImage(pic,(200-w)/2,(132-h)/2,w,h);
      return c.toDataURL('image/jpeg',.66);
    }catch{return ''}finally{pic?.close()}
  }
  return {step,hash,write,open,verify,thumb};
})();

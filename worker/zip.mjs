import {decode64,encode64,boundedBytes} from './binary.mjs';
import {HydrogenError} from './hydrogen.mjs';
const fail=(s,m)=>{throw new HydrogenError(s,m)},enc=new TextEncoder(),dec=new TextDecoder();
const safe=n=>typeof n==='string'&&n.length>0&&!n.includes('\\')&&!n.includes('\0')&&!n.startsWith('/')&&!/^[A-Za-z]:/.test(n)&&n.split('/').filter(Boolean).every(x=>x!=='.'&&x!=='..');
const table=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0});
const crc=b=>{let n=0xffffffff;for(const x of b)n=table[(n^x)&255]^(n>>>8);return (n^0xffffffff)>>>0};
const u16=(v,p)=>v.getUint16(p,true),u32=(v,p)=>v.getUint32(p,true);
export function zipIndex(bytes){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=-1;
 for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--)if(u32(v,p)===0x06054b50&&p+22+u16(v,p+20)===bytes.length){end=p;break}
 if(end<0||u16(v,end+4)||u16(v,end+6)||u16(v,end+8)!==u16(v,end+10))fail(422,'ZIP format is unsupported or damaged');
 const count=u16(v,end+10),size=u32(v,end+12),start=u32(v,end+16);if(count===65535||start+size>end||count>10000)fail(422,'ZIP64 or oversized archive index is not supported');
 let p=start,total=0;const entries=[],names=new Set();
 for(let i=0;i<count;i++){
  if(p+46>end||u32(v,p)!==0x02014b50)fail(422,'Invalid ZIP directory');
  const flags=u16(v,p+8),method=u16(v,p+10),checksum=u32(v,p+16),compressed=u32(v,p+20),length=u32(v,p+24),n=u16(v,p+28),extra=u16(v,p+30),comment=u16(v,p+32),offset=u32(v,p+42);
  if(p+46+n+extra+comment>end)fail(422,'Truncated ZIP directory');
  const name=dec.decode(bytes.subarray(p+46,p+46+n));p+=46+n+extra+comment;
  if(!safe(name)||names.has(name)||(flags&1)||!([0,8].includes(method))||(u32(v,p-(46+n+extra+comment)+38)>>>16&0xf000)===0xa000)fail(422,'Unsafe, encrypted or unsupported ZIP entry');
  names.add(name);total+=length;entries.push({name,size:length,compressed,method,crc:checksum,offset,directory:name.endsWith('/')});
 }
 return {entries,total};
}
export async function zipRead(bytes,entry,max=8*1024*1024){
 if(entry.directory||entry.size>max)fail(422,'Choose a smaller readable ZIP entry');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),p=entry.offset;
 if(p+30>bytes.length||u32(v,p)!==0x04034b50)fail(422,'Invalid ZIP entry');
 const begin=p+30+u16(v,p+26)+u16(v,p+28);if(begin+entry.compressed>bytes.length)fail(422,'Truncated ZIP entry');
 const data=bytes.subarray(begin,begin+entry.compressed);
 const out=entry.method===0?data:await boundedBytes(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')),max);
 if(out.length!==entry.size||crc(out)!==entry.crc)fail(422,'ZIP entry integrity check failed');return out;
}
export function createZip(files){
 if(!Array.isArray(files)||!files.length||files.length>10000)fail(400,'Provide named files');
 let offset=0;const parts=[],central=[],seen=new Set();for(const f of files){
  if(!safe(f.name)||f.name.endsWith('/')||seen.has(f.name))fail(400,'Invalid or duplicate ZIP path');seen.add(f.name);
  const name=enc.encode(f.name),data=f.dataBase64?decode64(f.dataBase64):enc.encode(String(f.text??f.content??''));if(name.length>65535||offset+data.length>24*1024*1024)fail(413,'Archive creation exceeds the inline export budget');
  const head=new Uint8Array(30+name.length),h=new DataView(head.buffer),c=new Uint8Array(46+name.length),d=new DataView(c.buffer),sum=crc(data);
  h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x800,true);h.setUint32(14,sum,true);h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,name.length,true);head.set(name,30);
  d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint32(16,sum,true);d.setUint32(20,data.length,true);d.setUint32(24,data.length,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);c.set(name,46);
  parts.push(head,data);central.push(c);offset+=head.length+data.length;
 }
 const tail=new Uint8Array(22),t=new DataView(tail.buffer);t.setUint32(0,0x06054b50,true);t.setUint16(8,files.length,true);t.setUint16(10,files.length,true);t.setUint32(12,central.reduce((s,x)=>s+x.length,0),true);t.setUint32(16,offset,true);return new Blob([...parts,...central,tail],{type:'application/zip'});
}
export async function inspectZip(bytes){const {entries,total}=zipIndex(bytes);let left=60000;const files=[];for(const e of entries){let text;const readable=/\.(?:txt|md|json|csv|tsv|tsx?|jsx?|py|html|css|sql|ya?ml|xml|sh|rs|go|java|cs|c|cpp|h|ini|toml)$/i.test(e.name)||/(?:^|\/)(README|LICENSE)$/i.test(e.name);if(readable&&!e.directory&&e.size<=80000&&left>0){text=dec.decode(await zipRead(bytes,e,80000)).slice(0,Math.min(left,12000));left-=text.length}files.push({name:e.name,size:e.size,directory:e.directory,text,readable})}return {schema:'aethexflow.zip.v1',fileCount:files.filter(x=>!x.directory).length,totalSize:total,tree:files.map(x=>x.name),files};}
export async function zipRoute(path,b,load){
 if(path.endsWith('/create'))return new Response(createZip(b.files),{headers:{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="archive.zip"','Cache-Control':'no-store'}});
 const bytes=b.r2_ref?await load(b.r2_ref):decode64(b.dataBase64||'');
 if(path.endsWith('/inspect'))return await inspectZip(bytes);
 const e=zipIndex(bytes).entries.find(x=>x.name===b.entry);if(!e)fail(404,'ZIP entry not found');const data=await zipRead(bytes,e);return {name:e.name,size:data.length,text:dec.decode(data),dataBase64:encode64(data)};
}

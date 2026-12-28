/** Private chunk storage: D1 works without R2. Each BLOB is below D1's 2MB row limit.
 * Large binary streams are written with fixed memory. Object metadata is committed last.
 */
const BLOCK=256*1024;
const q=(db,sql,...args)=>db.prepare(sql).bind(...args);
const all=async(db,sql,...args)=>(await q(db,sql,...args).all()).results||[];
const run=(db,sql,...args)=>q(db,sql,...args).run();
export async function deleteBlob(db,ns,owner,id){
 await db.batch([q(db,'DELETE FROM af_blob_meta WHERE namespace=? AND owner=? AND object_id=?',ns,owner,id),q(db,'DELETE FROM af_blob_chunks WHERE namespace=? AND owner=? AND object_id=?',ns,owner,id)]);
}
export async function blobInfo(db,ns,owner,id){return (await all(db,'SELECT * FROM af_blob_meta WHERE namespace=? AND owner=? AND object_id=?',ns,owner,id))[0]||null;}
export async function storeBlob(db,ns,owner,id,stream,mime='application/octet-stream'){
 const reader=stream.getReader();let part=0,size=0,offset=0,buffer=new Uint8Array(BLOCK),pending=[];
 const stamp=Date.now();
 const flush=async()=>{if(pending.length){await db.batch(pending);pending=[];}};
 const write=async(bytes)=>{pending.push(q(db,'INSERT INTO af_blob_chunks VALUES(?,?,?,?,?,?)',ns,owner,id,part++,bytes,stamp));if(pending.length>=8)await flush();};
 try{
  while(true){const {done,value}=await reader.read();if(done)break;let i=0;
   while(i<value.length){const n=Math.min(buffer.length-offset,value.length-i);buffer.set(value.subarray(i,i+n),offset);offset+=n;i+=n;size+=n;if(offset===BLOCK){await write(buffer);buffer=new Uint8Array(BLOCK);offset=0;}}
  }
  if(offset)await write(buffer.slice(0,offset));await flush();
  await run(db,'INSERT INTO af_blob_meta VALUES(?,?,?,?,?,?,?)',ns,owner,id,size,part,mime,stamp);
  return {id,size,parts:part,mime};
 }catch(err){await reader.cancel().catch(()=>{});await deleteBlob(db,ns,owner,id);throw err}
 finally{reader.releaseLock()}
}
export async function storeText(db,ns,owner,id,text){return storeBlob(db,ns,owner,id,new Blob([text]).stream(),'application/json');}
export async function readBlob(db,ns,owner,id,rangeHeader=''){
 const m=await blobInfo(db,ns,owner,id);if(!m)return null;
 let start=0,end=m.size-1,status=200;
 if(rangeHeader){const match=/^bytes=(\d*)-(\d*)$/.exec(rangeHeader);if(!match||(!match[1]&&!match[2]))return {invalid:true,size:m.size};
  if(match[1]){start=Number(match[1]);end=match[2]?Math.min(Number(match[2]),end):end;}
  else{start=Math.max(0,m.size-Number(match[2]));}
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>end||start>=m.size)return {invalid:true,size:m.size};status=206;
 }
 let part=Math.floor(start/BLOCK),position=start,closed=false;
 const stream=new ReadableStream({async pull(c){if(closed)return;if(position>end){closed=true;c.close();return;}
  try{const r=(await all(db,'SELECT data FROM af_blob_chunks WHERE namespace=? AND owner=? AND object_id=? AND part=?',ns,owner,id,part))[0];if(!r)throw Error('Missing stored part');
   const data=new Uint8Array(r.data),from=position-part*BLOCK,to=Math.min(data.length,end-part*BLOCK+1);if(to<=from)throw Error('Invalid stored part');
   c.enqueue(data.subarray(from,to));position+=to-from;part++;if(position>end){closed=true;c.close();}
  }catch(err){closed=true;c.error(err)}
 }});
 return {stream,status,start,end,size:m.size,mime:m.mime};
}
export async function readText(db,ns,owner,id){const o=await readBlob(db,ns,owner,id);if(!o||o.invalid)throw Error('Private object missing');return new Response(o.stream).text();}
export function blobResponse(o,filename,download=false){
 if(!o)return new Response('Not found',{status:404});if(o.invalid)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+o.size}});
 const h={'Content-Type':o.mime,'Content-Length':String(o.end-o.start+1),'Accept-Ranges':'bytes','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
 if(o.status===206)h['Content-Range']='bytes '+o.start+'-'+o.end+'/'+o.size;
 if(download)h['Content-Disposition']='attachment; filename="'+String(filename).replace(/[^a-zA-Z0-9._-]/g,'_')+'"';
 return new Response(o.stream,{status:o.status,headers:h});
}
export async function pruneBlobs(db,ns,before){
 // Chunk sets without committed metadata are also removed (interrupted writes).
 await db.batch([q(db,'DELETE FROM af_blob_meta WHERE namespace=? AND created<?',ns,before),q(db,'DELETE FROM af_blob_chunks WHERE namespace=? AND created<?',ns,before)]);
}

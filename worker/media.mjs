import {decode64} from './binary.mjs';
import {HydrogenError} from './hydrogen.mjs';
import {storeText,readText,storeBlob,readBlob,blobResponse,deleteBlob} from './storage.mjs';
const BASE='https://generativelanguage.googleapis.com/v1beta';
const fail=(s,m)=>{throw new HydrogenError(s,m)};
const run=(db,sql,...params)=>db.prepare(sql).bind(...params).run();
const rows=async(db,sql,...params)=>(await db.prepare(sql).bind(...params).all()).results||[];
const get=async(db,uid,id)=>(await rows(db,'SELECT * FROM af_media_jobs WHERE uid=? AND id=?',uid,id))[0];
const model=(e,k)=>k==='image'?(e.GOOGLE_IMAGE_MODEL||'gemini-nano-banana-3'):(e.GOOGLE_VIDEO_MODEL||'gemini-omni-1.2-flash');
const enabled=(e,k)=>Boolean(e.GEMINI_API_KEY&&e['GOOGLE_'+k.toUpperCase()+'_ENABLED']!=='false');
const transport=(e,k)=>e['GOOGLE_'+k.toUpperCase()+'_TRANSPORT']||'interactions';
const fallback=(e,k)=>e['GOOGLE_'+k.toUpperCase()+'_FALLBACK_MODEL']||'';
const fallbackTransport=(e,k)=>e['GOOGLE_'+k.toUpperCase()+'_FALLBACK_TRANSPORT']||transport(e,k);
export function mediaProfiles(e){return ['image','video'].map(kind=>({kind,model:model(e,kind),available:enabled(e,kind),provider:'Google AI Studio',storage:e.ASSETS_BUCKET?'Private R2 or D1':'D1 private chunks',transport:transport(e,kind),fallback:fallback(e,kind)}))}
function safeJob(j){const {uid,interaction,file_id,object_key,...rest}=j;return {...rest,url:j.status==='completed'?'/api/media/download?id='+encodeURIComponent(j.id):null}}
function option(v,allowed,def){if(v===undefined||v==='')return def;if(!allowed.includes(v))fail(400,'Unsupported generation setting: '+v);return v}
const mediaId=m=>typeof m==='string'&&/^[A-Za-z0-9._-]+$/.test(m);
export function buildMediaRequest(e,b,selectedModel=model(e,b.kind),selectedTransport=transport(e,b.kind)){
 const kind=b.kind;if(!['image','video'].includes(kind))fail(400,'Choose image or video');
 if(!mediaId(selectedModel))fail(503,'Invalid configured media model');
 const prompt=String(b.prompt||'').trim();if(!prompt)fail(400,'Prompt required');
 const image=kind==='image';
 const format=image?{type:'image',mime_type:'image/png',aspect_ratio:option(b.aspectRatio,['1:1','2:3','3:2','3:4','4:3','4:5','5:4','9:16','16:9','21:9'],'1:1'),image_size:option(b.resolution,['1K','2K','4K','8K'],'1K')}:{type:'video',aspect_ratio:option(b.aspectRatio,['16:9','9:16'],'16:9'),resolution:option(b.resolution,['360p','720p','1080p','4k'],'720p'),duration:option(b.duration,Array.from({length:13},(_,i)=>(i+3)+'s'),'10s'),delivery:'uri'};
 const refs=(Array.isArray(b.references)?b.references:[]).map(r=>{
  const mime_type=String(r.mimeType||'');const type=mime_type.startsWith('image/')?'image':mime_type==='video/mp4'&&!image?'video':null;
  if(!type||!['image/png','image/jpeg','image/webp','video/mp4'].includes(mime_type))fail(400,'Unsupported reference file');
  if(typeof r.dataBase64!=='string'||!r.dataBase64||!(/^[A-Za-z0-9+/]*={0,2}$/).test(r.dataBase64)||r.dataBase64.length%4!==0)fail(400,'Invalid reference encoding');
  return {type,mime_type,data:r.dataBase64};
 });
 if(selectedTransport==='interactions')return {path:'/interactions',body:{model:selectedModel,input:refs.length?[...refs,{type:'text',text:prompt}]:prompt,response_format:format,store:true,...(e.GOOGLE_MEDIA_BACKGROUND==='true'?{background:true}:{})},transport:selectedTransport};
 if(selectedTransport==='generateContent'&&image){
  return {path:'/models/'+selectedModel+':generateContent',body:{contents:[{parts:[{text:prompt},...refs.map(r=>({inlineData:{mimeType:r.mime_type,data:r.data}}))]}],generationConfig:{responseModalities:['TEXT','IMAGE'],imageConfig:{aspectRatio:format.aspect_ratio,imageSize:format.image_size}}},transport:selectedTransport};
 }
 if(selectedTransport==='predictLongRunning'&&!image){
  if(refs.length>1||refs.some(r=>r.type!=='image'))fail(400,'Selected long-running API supports one image reference in this adapter');
  const duration=Number(format.duration.slice(0,-1));if(![4,6,8].includes(duration))fail(400,'Selected long-running API supports 4, 6 or 8 seconds');
  return {path:'/models/'+selectedModel+':predictLongRunning',body:{instances:[{prompt,...(refs.length?{image:{bytesBase64Encoded:refs[0].data,mimeType:refs[0].mime_type}}:{})}],parameters:{aspectRatio:format.aspect_ratio,durationSeconds:duration,resolution:format.resolution}},transport:selectedTransport};
 }
 fail(400,'Unsupported configured media transport');
}
class ProviderError extends Error{constructor(status){super('Google API HTTP '+status);this.status=status}}
async function google(e,path,body,method=body===undefined?'GET':'POST'){
 let r;try{r=await fetch(BASE+path,{method,headers:{'Content-Type':'application/json','x-goog-api-key':e.GEMINI_API_KEY,...(e.GOOGLE_API_REVISION?{'Api-Revision':e.GOOGLE_API_REVISION}:{})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(45000)});}catch{fail(504,'Provider submission or retrieval interrupted; inspect provider logs before retrying.')}
 if(!r.ok)throw new ProviderError(r.status);
 if(method==='DELETE'||r.status===204)return {};
 // URI delivery keeps video responses small. Inline image response is bounded; reject oversized provider data safely.
 const max=32*1024*1024,reader=r.body?.getReader();if(!reader)return {};
 let size=0,decoder=new TextDecoder(),text='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();fail(502,'Provider returned an oversized JSON response; use URI delivery or a lower output size.')}text+=decoder.decode(value,{stream:true})}text+=decoder.decode();return JSON.parse(text)}
 finally{reader.releaseLock()}
}
function idOfFile(uri){
 if(typeof uri!=='string')return null;
 if(/^files\/[A-Za-z0-9_-]+$/.test(uri))return uri.split('/')[1];
 try{const u=new URL(uri);if(u.origin!==BASE.split('/v1beta')[0])return null;return u.pathname.match(/^\/v1beta\/files\/([A-Za-z0-9_-]+)(?::download)?$/)?.[1]||null}catch{return null}
}
function outputOf(raw,kind){
 const blocks=(raw.steps||[]).filter(s=>s.type==='model_output').flatMap(s=>s.content||[]);
 const direct=blocks.find(x=>x.type===kind)||raw['output_'+kind];if(direct)return direct;
 if(kind==='image'){const p=raw.candidates?.flatMap(c=>c.content?.parts||[]).find(p=>p.inlineData&&!p.thought);if(p)return {data:p.inlineData.data,mime_type:p.inlineData.mimeType};}
 if(kind==='video'){const v=raw.response?.generateVideoResponse?.generatedSamples?.[0]?.video||raw.response?.generatedVideos?.[0]?.video;if(v)return v;}
 return null;
}
async function downloadFile(e,id){
 let url=BASE+'/files/'+encodeURIComponent(id)+':download?alt=media';
 for(let i=0;i<4;i++){const u=new URL(url);if(u.protocol!=='https:'||!['generativelanguage.googleapis.com','storage.googleapis.com','generativelanguage.googleusercontent.com'].includes(u.hostname))fail(502,'Unexpected download origin');
  const r=await fetch(url,{headers:u.hostname==='generativelanguage.googleapis.com'?{'x-goog-api-key':e.GEMINI_API_KEY}:{},redirect:'manual',signal:AbortSignal.timeout(45000)});
  if(r.status>=300&&r.status<400){const next=r.headers.get('location');if(!next)fail(502,'Invalid provider redirect');url=new URL(next,url).href;continue;}
  if(!r.ok||!r.body)throw new ProviderError(r.status);return r;
 }
 fail(502,'Too many provider redirects');
}
function decodeStream(data){
 let offset=0;return new ReadableStream({pull(c){if(offset>=data.length){c.close();return;}try{
  const piece=data.slice(offset,offset+65536);offset+=piece.length;
  const bytes=decode64(piece);
  c.enqueue(bytes);
 }catch(err){c.error(err)}}});
}
async function complete(e,j,stream,mime,length){
 if((await get(e.DB,j.uid,j.id))?.status==='cancelled'){await stream.cancel();return;}
 const allowed=j.kind==='image'?['image/png','image/jpeg','image/webp']:['video/mp4'];
 if(!allowed.includes(mime))fail(502,'Unsupported output format');
 const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','video/mp4':'mp4'}[mime];
 const key='private-media/'+j.uid+'/'+j.id+'.'+ext;
 let objectKey;
 // R2 may require a known-length stream. Otherwise chunk into D1 without buffering or requiring a bucket.
 if(e.ASSETS_BUCKET&&Number.isSafeInteger(length)&&length>0&&typeof FixedLengthStream!=='undefined'){
  const fixed=new FixedLengthStream(length);await Promise.all([stream.pipeTo(fixed.writable),e.ASSETS_BUCKET.put(key,fixed.readable,{httpMetadata:{contentType:mime}})]);objectKey=key;
 }else{await storeBlob(e.DB,'media',j.uid,j.id,stream,mime);objectKey='d1:'+j.id;}
 const committed=await rows(e.DB,"UPDATE af_media_jobs SET status=?,object_key=?,mime=?,error=NULL,updated=? WHERE id=? AND uid=? AND status<>'cancelled' RETURNING id",'completed',objectKey,mime,Date.now(),j.id,j.uid);if(!committed.length){if(objectKey.startsWith('d1:'))await deleteBlob(e.DB,'media',j.uid,j.id);else await e.ASSETS_BUCKET?.delete(objectKey);}
 await cleanupInput(e,j);
 return get(e.DB,j.uid,j.id);
}
async function cleanupInput(e,j){await deleteBlob(e.DB,'media-input',j.uid,j.id);await run(e.DB,'DELETE FROM af_media_requests WHERE job_id=?',j.id)}
async function consume(e,j,raw){
 const operation=typeof raw.name==='string'&&/^models\/[A-Za-z0-9._-]+\/operations\/[A-Za-z0-9._-]+$/.test(raw.name)?raw.name:null;
 const interaction=typeof raw.id==='string'&&/^[A-Za-z0-9_-]+$/.test(raw.id)?raw.id:null;
 if((await get(e.DB,j.uid,j.id))?.status==='cancelled'){if(interaction)await google(e,'/interactions/'+encodeURIComponent(interaction)+'/cancel',{},'POST').catch(()=>{});await cleanupInput(e,j);return;}
 if(interaction||operation)await run(e.DB,'UPDATE af_media_jobs SET interaction=?,updated=? WHERE id=?',interaction||operation,Date.now(),j.id);
 if(['failed','cancelled','requires_action'].includes(raw.status)||raw.error)fail(502,'Provider generation failed; check account entitlement, policy, quota and logs.');
 const out=outputOf(raw,j.kind);
 if(out?.uri){
  const id=idOfFile(out.uri);if(!id)fail(502,'Invalid generated file reference');await run(e.DB,'UPDATE af_media_jobs SET file_id=?,status=?,updated=? WHERE id=? AND status<>\'cancelled\'',id,'processing',Date.now(),j.id);return;
 }
 if(out?.data){
  if(j.kind==='video')fail(502,'Provider did not honor URI delivery; configure a URI-capable video adapter.');
  const length=Math.floor(out.data.length*3/4)-(out.data.endsWith('==')?2:out.data.endsWith('=')?1:0);
  await complete(e,j,decodeStream(out.data),out.mime_type||'image/png',length);return;
 }
 if((raw.status==='in_progress'||raw.done===false||operation)&& (interaction||operation)){await run(e.DB,'UPDATE af_media_jobs SET status=?,updated=? WHERE id=? AND status<>\'cancelled\'','processing',Date.now(),j.id);return;}
 fail(502,'Provider returned no generated media');
}
export async function startMedia(e,uid,b){
 const req=buildMediaRequest(e,b);if(!enabled(e,b.kind))fail(503,'Google media model is not configured');
 const id=crypto.randomUUID(),at=Date.now();
 await storeText(e.DB,'media-input',uid,id,JSON.stringify(b));
 try{await e.DB.batch([e.DB.prepare('INSERT INTO af_media_jobs(id,uid,kind,model,prompt,status,created,updated) VALUES(?,?,?,?,?,?,?,?)').bind(id,uid,b.kind,model(e,b.kind),String(b.prompt),'queued',at,at),e.DB.prepare('INSERT INTO af_media_requests(job_id,uid,object_id,transport,attempt) VALUES(?,?,?,?,0)').bind(id,uid,id,req.transport)])}catch(err){await deleteBlob(e.DB,'media-input',uid,id);throw err;}
 return safeJob(await get(e.DB,uid,id));
}
async function failJob(e,j,error){
 await run(e.DB,'UPDATE af_media_jobs SET status=?,error=?,updated=? WHERE id=? AND status<>\'cancelled\'','failed',error instanceof ProviderError?'The media provider rejected the request. Check model access, credits, and supported settings.':error instanceof HydrogenError?error.message:'Media processing failed; inspect Worker logs.',Date.now(),j.id);
 await cleanupInput(e,j);
}
async function submit(e,j){
 const claim=await rows(e.DB,'UPDATE af_media_jobs SET status=?,updated=? WHERE id=? AND status=? RETURNING id','submitting',Date.now(),j.id,'queued');if(!claim.length)return;
 try{
  const b=JSON.parse(await readText(e.DB,'media-input',j.uid,j.id));
  const saved=(await rows(e.DB,'SELECT * FROM af_media_requests WHERE job_id=?',j.id))[0];
  if(!saved||!enabled(e,j.kind))fail(503,'Media provider disabled or request missing');
  let req=buildMediaRequest(e,b,j.model,saved.transport);
  let result;
  try{result=await google(e,req.path,req.body)}
  catch(err){if((await get(e.DB,j.uid,j.id))?.status==='cancelled')return;const fb=fallback(e,j.kind);if(!(err instanceof ProviderError)||![400,404].includes(err.status)||!fb||fb===j.model)throw err;
   req=buildMediaRequest(e,b,fb,fallbackTransport(e,j.kind));await run(e.DB,'UPDATE af_media_jobs SET model=?,updated=? WHERE id=?',fb,Date.now(),j.id);await run(e.DB,'UPDATE af_media_requests SET transport=?,attempt=1 WHERE job_id=?',req.transport,j.id);result=await google(e,req.path,req.body);
  }
  await consume(e,j,result);
 }catch(err){await failJob(e,j,err);}
}
async function poll(e,j){
 const claim=await rows(e.DB,'UPDATE af_media_jobs SET status=?,updated=? WHERE id=? AND status=? AND updated<? RETURNING id','retrieving',Date.now(),j.id,'processing',Date.now()-5000);if(!claim.length)return;
 try{
  if(j.file_id){
   const f=await google(e,'/files/'+encodeURIComponent(j.file_id));const state=f.state||f.file?.state;if(state==='FAILED')fail(502,'Provider file processing failed');if(state!=='ACTIVE'){await run(e.DB,'UPDATE af_media_jobs SET status=?,updated=? WHERE id=? AND status<>\'cancelled\'','processing',Date.now(),j.id);return;}
   const r=await downloadFile(e,j.file_id);let mime=(r.headers.get('content-type')||'').split(';')[0];if(mime==='application/octet-stream'||!mime)mime=j.kind==='video'?'video/mp4':'image/png';
   await complete(e,j,r.body,mime,Number(r.headers.get('Content-Length')));return;
  }
  if(j.interaction){const path=j.interaction.startsWith('models/')?'/'+j.interaction:'/interactions/'+encodeURIComponent(j.interaction);await consume(e,j,await google(e,path));return;}
  fail(502,'Missing provider operation ID');
 }catch(err){if(err instanceof ProviderError&&[429,500,502,503,504].includes(err.status)||err instanceof HydrogenError&&err.status===504){await run(e.DB,'UPDATE af_media_jobs SET status=?,updated=? WHERE id=? AND status<>\'cancelled\'','processing',Date.now(),j.id);return;}await failJob(e,j,err);}
}
/** Cron owns long-running submissions, no request handler waits for image/video generation. */
export async function processMediaJobs(e){
 await run(e.DB,'UPDATE af_media_jobs SET status=?,updated=? WHERE status=? AND updated<?','processing',Date.now(), 'retrieving',Date.now()-10*60*1000);
 const stale=await rows(e.DB,'SELECT * FROM af_media_jobs WHERE status=? AND updated<?','submitting',Date.now()-10*60*1000);
 for(const j of stale)await failJob(e,j,new HydrogenError(504,'Interrupted submission; inspect provider logs before retrying to avoid duplicate charges.'));
 // Process one submission concurrently with up to four existing provider operations. Atomic claims prevent duplicate submits.
 const queued=await rows(e.DB,'SELECT * FROM af_media_jobs WHERE status=? ORDER BY created LIMIT 1','queued');
 const processing=await rows(e.DB,'SELECT * FROM af_media_jobs WHERE status=? ORDER BY updated LIMIT 4','processing');
 await Promise.all([...queued.map(j=>submit(e,j)),...processing.map(j=>poll(e,j))]);
}
export async function cancelMedia(e,uid,id){
 const j=await get(e.DB,uid,id);if(!j)fail(404,'Media job not found');
 const stopped=await rows(e.DB,"UPDATE af_media_jobs SET status='cancelled',error=?,updated=? WHERE id=? AND uid=? AND status IN ('queued','submitting','processing','retrieving') RETURNING id",'Cancelled in AethexFlow. Provider costs already incurred may remain.',Date.now(),id,uid);
 if(stopped.length){if(j.interaction&&!j.interaction.startsWith('models/'))await google(e,'/interactions/'+encodeURIComponent(j.interaction)+'/cancel',{},'POST').catch(()=>{});if(j.status==='queued'||j.status==='processing')await cleanupInput(e,j);}
 return safeJob(await get(e.DB,uid,id));
}
export async function refreshMedia(e,uid,id){const j=await get(e.DB,uid,id);if(!j)fail(404,'Media job not found');return safeJob(j)}
export async function listMedia(e,uid){return (await rows(e.DB,'SELECT * FROM af_media_jobs WHERE uid=? ORDER BY created DESC',uid)).map(safeJob)}
export async function removeMedia(e,uid,id){
 const j=await get(e.DB,uid,id);if(!j)fail(404,'Media job not found');
 if(['submitting','processing','retrieving'].includes(j.status))fail(409,'Wait for current provider operation to finish before deleting');
 if(j.object_key&&!j.object_key.startsWith('d1:')&&!e.ASSETS_BUCKET)fail(503,'Previously bound R2 bucket is unavailable');
 if(j.interaction&&!j.interaction.startsWith('models/'))try{await google(e,'/interactions/'+encodeURIComponent(j.interaction),undefined,'DELETE')}catch(err){if(!(err instanceof ProviderError&&err.status===404))fail(502,'Provider interaction deletion failed; retry.')}
 if(j.file_id)try{await google(e,'/files/'+encodeURIComponent(j.file_id),undefined,'DELETE')}catch(err){if(!(err instanceof ProviderError&&err.status===404))fail(502,'Provider file deletion failed; retry.')}
 if(j.object_key?.startsWith('d1:'))await deleteBlob(e.DB,'media',uid,id);else if(j.object_key)await e.ASSETS_BUCKET.delete(j.object_key);
 await cleanupInput(e,j);await run(e.DB,'DELETE FROM af_media_jobs WHERE uid=? AND id=?',uid,id);return {ok:true};
}
export async function serveMedia(e,uid,id,req){
 const j=await get(e.DB,uid,id);if(!j||j.status!=='completed'||!j.object_key)fail(404,'Generated media not found');
 const download=new URL(req.url).searchParams.get('download')==='1',ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','video/mp4':'mp4'}[j.mime];
 if(j.object_key.startsWith('d1:'))return blobResponse(await readBlob(e.DB,'media',uid,id,req.headers.get('range')||''),id+'.'+ext,download);
 const obj=await e.ASSETS_BUCKET?.get(j.object_key,{range:req.headers});if(!obj)fail(404,'Generated file missing');
 const h={'Content-Type':j.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Accept-Ranges':'bytes'};
 if(download)h['Content-Disposition']='attachment; filename="'+id+'.'+ext+'"';
 const r=obj.range;let status=200;if(r&&Number.isFinite(r.offset)&&Number.isFinite(r.length)&&req.headers.has('Range')){h['Content-Range']='bytes '+r.offset+'-'+(r.offset+r.length-1)+'/'+obj.size;h['Content-Length']=String(r.length);status=206;}else h['Content-Length']=String(obj.size);
 return new Response(obj.body,{status,headers:h});
}

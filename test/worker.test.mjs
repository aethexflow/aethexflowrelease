import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHmac,createHash} from 'node:crypto';
import worker from '../worker/index.mjs';
function database(){
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../migrations/0001_core.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../migrations/0002_hydrogen.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../migrations/0003_media.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../migrations/0004_reliability.sql',import.meta.url),'utf8'));for(const f of ['0005_site.sql','0006_afx-model-tuning.sql','0007_aethi-planner-policy.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 const wrapper={prepare(sql){return {bind(...args){return {all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>db.prepare(sql).run(...args)}}}},async batch(statements){db.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());db.exec('COMMIT');return results}catch(e){db.exec('ROLLBACK');throw e}}};
 return wrapper;
}
const env={DB:database(),APP_VERSION:'5.3.0',OWNER_BOOTSTRAP_TOKEN:'test-owner-token-with-entropy',CHAT_RETENTION_HOURS:'24'};
const http=async(path,{method='GET',body,cookie,device,token,ip='10.0.0.1'}={})=>{
 const headers={'CF-Connecting-IP':ip};if(body!==undefined)headers['Content-Type']='application/json';if(cookie)headers.Cookie=cookie;if(device)headers['X-Aethi-Device']=device;if(token)headers.Authorization='Bearer '+token;
 const r=await worker.fetch(new Request('https://test.invalid'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),env);
 return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
};
test('authentication, D1 isolation, owner protection and signed Aethi round trip',async()=>{
 assert.equal((await http('/api/devices')).status,401);
 const a=await http('/api/auth/register',{method:'POST',body:{username:'alice',passkey:'Alice-long-pass1',displayName:'Alice'}});assert.equal(a.status,200);assert.equal(a.data.user.role,'member');assert(a.cookie);
 const b=await http('/api/auth/register',{method:'POST',body:{username:'bob',passkey:'Bob-long-pass1'}});assert.equal(b.status,200);
 assert.equal((await http('/api/auth/login',{method:'POST',body:{username:'alice',passkey:'wrong-password'}})).status,401);
 assert.equal((await http('/api/auth/login',{method:'POST',body:{username:'unknown',passkey:'wrong-password'}})).status,401);
 assert.equal((await http('/api/admin/state',{cookie:a.cookie})).status,403);
 const owner=await http('/api/auth/register',{method:'POST',body:{username:'owner',passkey:'Owner-long-pass1',ownerToken:env.OWNER_BOOTSTRAP_TOKEN}});assert.equal(owner.data.user.role,'operator');
 assert.equal((await http('/api/admin/state',{cookie:owner.cookie})).status,200);
 assert.equal((await http('/api/admin/dispatch',{method:'POST',cookie:owner.cookie,body:{instruction:'set feature.test = true'}})).status,200);
 assert.equal((await http('/api/admin/state',{cookie:owner.cookie})).data.siteConfig['feature.test'],true);
 const cr=await http('/api/devices',{method:'POST',cookie:a.cookie,body:{name:'Test Aethi'}});assert.equal(cr.status,200);
 const device=cr.data.device_id,token=cr.data.token;
 assert.equal((await http('/api/devices',{cookie:b.cookie})).data.devices.length,0);
 assert.equal((await http('/aethi/poll',{method:'POST',body:{},device,token:'invalid'})).status,401);
 assert.equal((await http('/api/zero-trust/status?device_id='+device,{cookie:a.cookie})).data.trusted,false);
 const poll=await http('/aethi/poll',{method:'POST',body:{capabilities:['sleep','chat']},device,token});assert.equal(poll.status,200);
 assert.equal((await http('/api/zero-trust/status?device_id='+device,{cookie:a.cookie})).data.trusted,true);
 assert.equal((await http('/api/zero-trust/status?device_id='+device,{cookie:b.cookie})).data.trusted,false);
 const dispatch=await http('/api/command/dispatch',{method:'POST',cookie:a.cookie,body:{kind:'task',device_id:device,data:{steps:[{action:'sleep',seconds:0.01}]}}});assert.equal(dispatch.status,200);
 assert.equal((await http('/api/command/status?command_id='+dispatch.data.command_id,{cookie:b.cookie})).status,404);
 const cmd=(await http('/aethi/poll',{method:'POST',body:{},device,token})).data.envelope;
 assert.equal(createHmac('sha256',createHash('sha256').update(token).digest('hex')).update(cmd.wire).digest('hex'),cmd.sig);
 const parsed=JSON.parse(cmd.wire);assert.equal(parsed.id,dispatch.data.command_id);assert.equal(parsed.kind,'task');
 assert.equal((await http('/aethi/poll',{method:'POST',body:{},device,token})).data.envelope,null);
 assert.equal((await http('/aethi/result',{method:'POST',body:{command_id:parsed.id,result:{ok:true,completed:1}},device,token})).status,200);
 assert.equal((await http('/api/command/status?command_id='+parsed.id,{cookie:a.cookie})).data.status,'completed');
 const chat=await http('/api/command/dispatch',{method:'POST',cookie:a.cookie,body:{kind:'chat',device_id:device,data:{message:'test message',thread_id:'test-thread',messages:[{role:'user',content:'test message'}]}}});
 assert.equal(chat.status,200);assert.equal(chat.data.status,'queued');
 const chatCmd=JSON.parse((await http('/aethi/poll',{method:'POST',body:{},device,token})).data.envelope.wire);assert.equal(chatCmd.kind,'chat');
 await http('/aethi/result',{method:'POST',body:{command_id:chatCmd.id,result:{ok:true,text:'test model result'}},device,token});
 const complete=await http('/api/chat/complete',{method:'POST',cookie:a.cookie,body:{command_id:chatCmd.id}});assert.equal(complete.data.text,'test model result');
 await http('/api/chat/complete',{method:'POST',cookie:a.cookie,body:{command_id:chatCmd.id}});
 assert.equal((await http('/api/chat/thread?thread_id=test-thread',{cookie:a.cookie})).data.messages.length,2);
 assert.equal((await http('/api/chat/thread?thread_id=test-thread',{cookie:b.cookie})).data.messages.length,0);
 await http('/api/workspace?bucket=workflows&id=wf1',{method:'POST',cookie:a.cookie,body:{value:{name:'test'}}});
 assert.equal((await http('/api/workspace?bucket=workflows',{cookie:b.cookie})).data.items.length,0);
 assert.equal((await http('/api/workspace?bucket=workflows',{cookie:a.cookie})).data.items.length,1);
 const sizeable='x'.repeat(1100000);
 const large=await http('/api/command/dispatch',{method:'POST',cookie:a.cookie,body:{kind:'chat_save',device_id:device,data:{thread_id:'test-thread',messages:[{content:sizeable}]}}});assert.equal(large.status,200);
 const largeWire=JSON.parse((await http('/aethi/poll',{method:'POST',body:{},device,token})).data.envelope.wire);assert.equal(largeWire.payload.messages[0].content.length,sizeable.length);
 await http('/aethi/result',{method:'POST',body:{command_id:largeWire.id,result:{ok:true,data:sizeable}},device,token});
 assert.equal((await http('/api/command/status?command_id='+largeWire.id,{cookie:a.cookie})).data.result.data.length,sizeable.length);
 const raw=new Uint8Array(600000).fill(17);
 const up=await worker.fetch(new Request('https://test.invalid/api/catalog/upload?name=product.zip',{method:'POST',headers:{Cookie:owner.cookie,'Content-Type':'application/octet-stream'},body:raw}),env);
 assert.equal(up.status,200);const product=await up.json();
 const range=await worker.fetch(new Request('https://test.invalid/api/catalog/download?key='+encodeURIComponent(product.key),{headers:{Cookie:a.cookie,Range:'bytes=262140-262150'}}),env);assert.equal(range.status,206);assert.deepEqual(new Uint8Array(await range.arrayBuffer()),new Uint8Array(11).fill(17));
 assert.equal((await http('/api/admin/settings',{method:'POST',cookie:owner.cookie,body:{changes:{maintenanceMode:true}}})).status,200);
 assert.equal((await http('/api/workspace?bucket=workflows&id=wf2',{method:'POST',cookie:a.cookie,body:{value:{name:'blocked'}}})).status,503);
 assert.equal((await http('/api/admin/settings',{method:'POST',cookie:owner.cookie,body:{changes:{maintenanceMode:false}}})).status,200);
 assert.equal((await http('/api/owner/auto-fix',{method:'POST',cookie:owner.cookie,body:{}})).status,200);
 assert.equal((await http('/api/devices',{method:'DELETE',cookie:a.cookie,body:{id:device}})).status,200);
 assert.equal((await http('/aethi/poll',{method:'POST',body:{},device,token})).status,401);
 await http('/api/auth/logout',{method:'POST',cookie:a.cookie,body:{}});
 assert.equal((await http('/api/devices',{cookie:a.cookie})).status,401);
});

test('Hydrogen transports, private media and project generation contracts',async()=>{
 const a=await http('/api/auth/register',{method:'POST',ip:'10.1.1.1',body:{username:'studio-user',passkey:'Studio-long-password'}});
 const b=await http('/api/auth/register',{method:'POST',ip:'10.1.1.2',body:{username:'other-studio',passkey:'Other-long-password'}});
 assert.equal(a.status,200);assert.equal(b.status,200);
 const original=globalThis.fetch,objects=new Map(),calls=[];
 const response={candidates:[{content:{parts:[{text:'private thought',thought:true},{text:'grounded answer'}]},groundingMetadata:{groundingChunks:[{web:{uri:'https://example.org/source',title:'Source'}}]}}],usageMetadata:{totalTokenCount:12},modelVersion:'mock-hydrogen'};
 env.WORKERS_AI_MODEL='@cf/test/model';
 env.AI={run:async(name,request)=>{calls.push({name,request});if(request.messages){if(request.response_format)return {response:JSON.stringify({name:'sample',files:[{path:'src/main.py',content:'print(1)'}],setup:'python src/main.py'})};return {response:'grounded answer',usage:{totalTokenCount:12}};}if(request.generationConfig?.responseSchema){return {candidates:[{content:{parts:[{text:JSON.stringify({steps:[{action:'sleep',seconds:1}]})}]}}]}}return response;}};
 env.GEMINI_API_KEY='test-secret-not-real';
 delete env.ASSETS_BUCKET;
 globalThis.fetch=async(url,init={})=>{
  url=String(url);calls.push({url,init});
  assert.equal(init.headers['x-goog-api-key'],env.GEMINI_API_KEY);
  if(url.includes(':generateContent'))return Response.json(response);
  if(url.endsWith('/interactions')&&init.method==='POST'){
   const p=JSON.parse(init.body);
   if(p.response_format.type==='image'){assert.equal(p.model,'gemini-nano-banana-3');return Response.json({id:'img_test',status:'completed',steps:[{type:'model_output',content:[{type:'image',mime_type:'image/png',data:'iVBORw0KGgo='}]}]});}
   assert.equal(p.model,'gemini-omni-1.2-flash');assert.equal(p.response_format.duration,'10s');return Response.json({id:'vid_test',status:'completed',steps:[{type:'model_output',content:[{type:'video',mime_type:'video/mp4',uri:'files/video_test'}]}]});
  }
  if(url.endsWith('/files/video_test'))return Response.json({state:'ACTIVE'});
  if(url.includes('/files/video_test:download'))return new Response(new Uint8Array([0,1,2,3]),{headers:{'Content-Type':'video/mp4','Content-Length':'4'}});
  if(init.method==='DELETE')return new Response(null,{status:204});
  throw new Error('Unexpected mock route: '+url);
 };
 try{
  const pr=await http('/api/providers',{cookie:a.cookie});assert.equal(pr.data.profiles[0].id,'auto');assert.equal(pr.data.profiles[0].available,true);
  const cf=await http('/api/chat',{method:'POST',cookie:a.cookie,body:{message:'test',providerProfile:'auto',threadId:'cf-test'}});
  assert.equal(cf.status,200);assert.equal(cf.data.engine,'workers-ai');assert.equal(cf.data.text,'grounded answer');assert.equal(calls[0].name,'@cf/test/model');
  const history=await http('/api/chat/thread?thread_id=cf-test',{cookie:a.cookie});assert.equal(history.data.messages[1].engine,'workers-ai');assert.equal(history.data.messages[1].usage.totalTokenCount,12);
  const imageInput=await http('/api/chat',{method:'POST',cookie:a.cookie,body:{message:'describe',attachments:[{name:'x.png',mimeType:'image/png',dataBase64:'iVBORw0KGgo='}]}});assert.equal(imageInput.status,503);
  const project=await http('/api/ai-studio/generate',{method:'POST',cookie:a.cookie,body:{mode:'development',project:true,providerProfile:'hydrogen-cf',prompt:'build sample'}});assert.equal(project.status,200);assert.equal(project.data.project.files[0].path,'src/main.py');
  const count=calls.length;const structured=await http('/api/ai-studio/generate',{method:'POST',cookie:a.cookie,body:{mode:'development',project:true,providerProfile:'auto',prompt:'build sample',options:{json:true}}});assert.equal(structured.status,200);assert.equal(calls.length-count,1);assert.equal(structured.data.project.files[0].path,'src/main.py');
 const plan=await http('/api/hydrogen/plan',{method:'POST',cookie:a.cookie,body:{providerProfile:'hydrogen-cf',instruction:'sleep'}});assert.equal(plan.status,200);assert.equal(plan.data.steps[0].action,'sleep');
  assert.equal((await http('/api/admin/hydrogen/models',{cookie:a.cookie})).status,403);
  const image=await http('/api/media/jobs',{method:'POST',cookie:a.cookie,body:{kind:'image',prompt:'original landscape',aspectRatio:'1:1',resolution:'1K'}});assert.equal(image.status,202);assert.equal(image.data.job.status,'queued');await worker.scheduled({cron:'* * * * *'},env);image.data=(await http('/api/media/jobs?id='+image.data.job.id,{cookie:a.cookie})).data;assert.equal(image.data.job.status,'completed');
  assert.equal((await http('/api/media/jobs?id='+image.data.job.id,{cookie:b.cookie})).status,404);
  const download=await worker.fetch(new Request('https://test.invalid'+image.data.job.url,{headers:{Cookie:a.cookie}}),env);assert.equal(download.status,200);assert.equal(download.headers.get('content-type'),'image/png');assert.equal((await download.arrayBuffer()).byteLength,8);
  const denied=await worker.fetch(new Request('https://test.invalid'+image.data.job.url,{headers:{Cookie:b.cookie}}),env);assert.equal(denied.status,404);
  const video=await http('/api/media/jobs',{method:'POST',cookie:a.cookie,body:{kind:'video',prompt:'original landscape',duration:'10s'}});assert.equal(video.data.job.status,'queued');await worker.scheduled({cron:'* * * * *'},env);
  await env.DB.prepare('UPDATE af_media_jobs SET updated=0 WHERE id=?').bind(video.data.job.id).run();
  await worker.scheduled({cron:'* * * * *'},env);const poll=await http('/api/media/jobs?id='+video.data.job.id,{cookie:a.cookie});assert.equal(poll.data.job.status,'completed');assert.equal(poll.data.job.mime,'video/mp4');
  assert.equal((await http('/api/media/jobs?id='+image.data.job.id,{method:'DELETE',cookie:a.cookie})).status,200);
  assert.equal((await http('/api/media/jobs?id='+image.data.job.id,{cookie:a.cookie})).status,404);
  assert.equal((await http('/api/media/jobs',{cookie:b.cookie})).data.jobs.length,0);
  assert.equal((await http('/api/chat',{method:'POST',cookie:b.cookie,body:{message:'website only',providerProfile:'auto'}})).status,200);
 }finally{globalThis.fetch=original;delete env.AI;delete env.WORKERS_AI_MODEL;delete env.GEMINI_API_KEY;delete env.ASSETS_BUCKET}
});

test('website packet, ZIP, private uploads, policies, async AI, budgets, contacts and real connector adapters',async()=>{
 const a=await http('/api/auth/register',{method:'POST',ip:'10.2.1.1',body:{username:'site-user',passkey:'Site-long-password'}});assert.equal(a.status,200);
 const b=await http('/api/auth/register',{method:'POST',ip:'10.2.1.2',body:{username:'isolated-user',passkey:'Isolated-long-password'}});assert.equal(b.status,200);
 const owner=await http('/api/auth/login',{method:'POST',ip:'10.2.1.3',body:{username:'owner',passkey:'Owner-long-pass1'}});assert.equal(owner.status,200);
 const auth={Cookie:a.cookie,'Content-Type':'application/json'};
 const request=async(path,body,headers=auth)=>worker.fetch(new Request('https://test.invalid'+path,{method:'POST',headers,body:JSON.stringify(body)}),env);
 const zip=await request('/api/zip/create',{files:[{name:'src/main.py',text:'def run():\n    return 1\n'},{name:'data.csv',text:'name,value\na,1\n'}]});assert.equal(zip.status,200);
 const bytes=new Uint8Array(await zip.arrayBuffer());
 const upload=await worker.fetch(new Request('https://test.invalid/api/files/upload?name=source.zip&mime=application%2Fzip',{method:'POST',headers:{Cookie:a.cookie,'Content-Type':'application/octet-stream'},body:bytes}),env);assert.equal(upload.status,201);const ref=(await upload.json()).r2_ref;assert.equal(ref.storage,'d1');
 const inspect=await http('/api/zip/inspect',{method:'POST',cookie:a.cookie,body:{r2_ref:ref}});assert.equal(inspect.status,200);assert.equal(inspect.data.fileCount,2);assert(inspect.data.tree.includes('src/main.py'));
 const entry=await http('/api/zip/read-entry',{method:'POST',cookie:a.cookie,body:{r2_ref:ref,entry:'src/main.py'}});assert(entry.data.text.includes('def run'));
 assert.equal((await http('/api/zip/read-entry',{method:'POST',cookie:b.cookie,body:{r2_ref:ref,entry:'src/main.py'}})).status,404);
 assert.equal((await request('/api/zip/create',{files:[{name:'../escape.py',text:'bad'}]})).status,400);
 const large='def main():\n  return 1\n'+'# data\n'.repeat(180000);
 const largeRef=await worker.fetch(new Request('https://test.invalid/api/files/upload?name=main.py&mime=text%2Fplain',{method:'POST',headers:{Cookie:a.cookie,'Content-Type':'application/octet-stream'},body:large}),env);assert.equal(largeRef.status,201);
 const lr=(await largeRef.json()).r2_ref;assert(lr.sizeBytes>1000000);
 const section=await http('/api/files/read?id='+lr.id+'&offset=0&length=40',{cookie:a.cookie});assert.equal(section.status,200);assert(section.data.text.startsWith('def main'));assert.equal(section.data.nextOffset,40);assert.equal((await http('/api/files/read?id='+lr.id,{cookie:b.cookie})).status,404);
 assert.equal((await http('/api/v1/aethi/releases/current')).data.url,'/downloads/aethi.py');
 assert.equal((await http('/api/admin/policies',{cookie:a.cookie})).status,403);const policies=await http('/api/admin/policies',{cookie:owner.cookie});assert.equal(policies.status,200);assert(policies.data.tuning.length>=5);assert.equal(policies.data.planner.policy.design.single_pass,true);
 const challengeDevice=await http('/api/devices',{method:'POST',cookie:a.cookie,body:{name:'Website-only test'}});const challenge=await http('/api/zero-trust/challenge',{method:'POST',cookie:a.cookie,body:{deviceId:challengeDevice.data.device_id}});assert.equal(challenge.status,200);assert.equal(challenge.data.trusted,false);
 const proof=createHmac('sha256',createHash('sha256').update(challengeDevice.data.token).digest('hex')).update(challenge.data.challengeId+':'+challenge.data.nonce).digest('hex');
 const credential={device:challengeDevice.data.device_id,token:challengeDevice.data.token};
 assert.equal((await http('/aethi/challenge/verify',{method:'POST',...credential,body:{challengeId:challenge.data.challengeId,proof}})).data.verified,true);
 assert.equal((await http('/aethi/challenge/verify',{method:'POST',...credential,body:{challengeId:challenge.data.challengeId,proof}})).status,404);
 assert.equal((await http('/api/chat/d1/prune',{method:'POST',cookie:a.cookie,body:{}})).status,200);
 assert.equal((await http('/api/contact',{method:'POST',body:{email:'test@example.invalid',message:'Test support request'}})).status,201);
 assert.equal((await http('/api/admin/contact',{cookie:owner.cookie})).data.messages.length,1);
 const original=globalThis.fetch,calls=[];
 env.WORKERS_AI_MODEL='@cf/test/model';env.AI={run:async(name,request)=>{calls.push(request);return {response:'live reply',usage:{totalTokenCount:42}}}};
 env.YOUTUBE_API_KEY='test-youtube-key';env.CONNECTOR_ENCRYPTION_KEY='test-key-'.repeat(8);env.AUTH_PEPPER='test-pepper-'.repeat(6);
 globalThis.fetch=async(url,init)=>{url=String(url);if(url.startsWith('https://www.googleapis.com/youtube/v3/videos'))return Response.json({items:[{id:'abc123XYZ00',snippet:{title:'Demo',description:'00:00 Opening\n01:30 Relevant chapter\n02:20 Finish',thumbnails:{high:{width:480,height:360}}},contentDetails:{duration:'PT3M'}}]});if(url==='https://api.github.com/user')return Response.json({login:'owner'});if(url.startsWith('https://api.github.com/user/repos'))return Response.json([{full_name:'owner/repo',html_url:'https://github.com/owner/repo',language:'Python'}]);throw Error('Unexpected provider request: '+url);};
 try{
  const v2=await http('/api/auth/register',{method:'POST',ip:'10.2.1.6',body:{username:'pepper-user',passkey:'Pepper-long-password'}});assert.equal(v2.status,200);assert.equal((await http('/api/auth/login',{method:'POST',ip:'10.2.1.6',body:{username:'pepper-user',passkey:'Pepper-long-password'}})).status,200);
  const cfg=await http('/api/admin/dispatch',{method:'POST',cookie:owner.cookie,body:{intentType:'UPDATE_SITE_CONFIG',changes:{'budget.userDaily':10,'budget.globalDaily':1000}}});assert.equal(cfg.status,200);
  const packet={schema:'aethexflow.chat.packet.v1',message:'/youtube https://www.youtube.com/watch?v=abc123XYZ00',parts:[{name:'main.py',kind:'text',mimeType:'text/plain',r2_ref:lr},{name:'data.csv',kind:'text',mimeType:'text/csv',text:'item,value\n"hello, there",2'},{name:'captions.srt',kind:'text',mimeType:'text/plain',text:'1\n00:00:42,250 --> 00:00:44,100\nExact user caption\n'}],meta:{language:'auto'}};
  const queued=await http('/api/ai/jobs',{method:'POST',cookie:a.cookie,body:{kind:'chat',input:{packet,threadId:'packet-thread',providerProfile:'hydrogen-cf'}}});assert.equal(queued.status,202);
  assert.equal((await http('/api/ai/jobs?id='+queued.data.job.id,{cookie:b.cookie})).status,404);
  await worker.scheduled({cron:'* * * * *'},env);
  const finished=await http('/api/ai/jobs?id='+queued.data.job.id,{cookie:a.cookie});assert.equal(finished.data.job.status,'completed');const result=finished.data.job.result;
  assert.equal(result.packet.request.schema,'aethexflow.chat.packet.v1');assert.equal(result.packet.request.parts[0].r2_ref.id,lr.id);assert.equal(result.packet.request.parts[0].blocks[0].name,'main');assert.equal(result.packet.request.parts[1].table.sampleRows[0][0],'hello, there');assert.equal(result.keyMoments[1].start,90);assert(result.keyMoments[1].url.endsWith('t=90s'));assert(result.keyMoments.some(m=>m.start===42.25&&m.source.startsWith('uploaded captions')));assert.equal(result.grounded,false);assert((await http('/api/ai/jobs',{cookie:a.cookie})).data.jobs.some(x=>x.id===queued.data.job.id&&x.status==='completed'));assert(calls.at(-1).messages.some(x=>x.content.includes('Structured attachment data')));
  const next=await http('/api/ai/jobs',{method:'POST',cookie:a.cookie,body:{kind:'chat',input:{message:'cancel me'}}});assert.equal(next.status,202);
  assert.equal((await http('/api/ai/jobs/cancel',{method:'POST',cookie:a.cookie,body:{id:next.data.job.id}})).data.job.status,'cancelled');
  const conn=await http('/api/connectors/connect',{method:'POST',cookie:a.cookie,body:{service:'github',token:'github-test-token-'.repeat(3)}});assert.equal(conn.status,200);
  assert.equal((await http('/api/connectors/run',{method:'POST',cookie:a.cookie,body:{service:'github'}})).data.items[0].title,'owner/repo');
  assert.equal((await http('/api/connectors/run',{method:'POST',cookie:b.cookie,body:{service:'github'}})).status,409);
  assert.equal((await http('/api/connectors/disconnect',{method:'POST',cookie:a.cookie,body:{service:'github'}})).status,200);
  assert.equal((await http('/api/admin/settings',{method:'PATCH',cookie:owner.cookie,body:{changes:{'budget.userDaily':2}}})).status,200);
  assert.equal((await http('/api/ai/jobs',{method:'POST',cookie:a.cookie,body:{kind:'chat',input:{message:'over budget'}}})).status,429);
  assert.equal((await http('/api/budget',{cookie:a.cookie})).data.unitsUsed,2);
 }finally{globalThis.fetch=original;delete env.AI;delete env.WORKERS_AI_MODEL;delete env.YOUTUBE_API_KEY;delete env.CONNECTOR_ENCRYPTION_KEY;delete env.AUTH_PEPPER;}
});

test('website AI, media extraction and bots work without a paired Aethi device',async()=>{
 const a=await http('/api/auth/register',{method:'POST',ip:'10.3.0.1',body:{username:'website-independent',passkey:'Independent-long-password'}});assert.equal(a.status,200);
 await env.DB.prepare("UPDATE af_config SET value=? WHERE key=?").bind('20','budget.userDaily').run();
 env.WORKERS_AI_MODEL='text-model';env.WORKERS_AI_VISION_MODEL='vision-model';env.WORKERS_AI_STT_MODEL='speech-model';env.NETWORK_ALLOWED_ORIGINS='https://example.org';
 const calls=[];env.AI={run:async(model,input)=>{calls.push({model,input});return model==='speech-model'?{text:'spoken words'}:{response:model==='vision-model'?'visible scene':'website answer'}}};
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response('ok',{status:200});
 try{
  const translated=await http('/api/translate',{method:'POST',cookie:a.cookie,body:{text:'hello',targetLang:'Urdu'}});assert.equal(translated.status,200);assert.equal(translated.data.translatedText,'website answer');
  const vision=await http('/api/vision/analyze',{method:'POST',cookie:a.cookie,body:{imageBase64:'aGVsbG8=',mimeType:'image/png'}});assert.equal(vision.data.analysis,'visible scene');
  const speech=await http('/api/stt/transcribe',{method:'POST',cookie:a.cookie,body:{dataBase64:'aGVsbG8=',mimeType:'audio/wav'}});assert.equal(speech.data.text,'spoken words');
  const digest=await http('/api/bots/run',{method:'POST',cookie:a.cookie,body:{botType:'ai-digest',payload:'Content to summarize'}});assert.equal(digest.status,200);assert.equal(digest.data.summary,'website answer');assert.equal(digest.data.pending,undefined);
  const monitor=await http('/api/bots/run',{method:'POST',cookie:a.cookie,body:{botType:'web-monitor',target:'https://example.org/'}});assert.equal(monitor.status,200);assert.equal(monitor.data.data.status,200);assert.equal(monitor.data.pending,undefined);
  const denied=await http('/api/bots/run',{method:'POST',cookie:a.cookie,body:{botType:'web-monitor',target:'https://not-allowed.example/'}});assert.equal(denied.status,403);
  const chat=await http('/api/chat',{method:'POST',cookie:a.cookie,body:{message:'Describe',attachments:[{name:'image.png',mimeType:'image/png',dataBase64:'aGVsbG8='}]}});assert.equal(chat.status,200);assert.equal(chat.data.text,'website answer');assert(calls.some(c=>c.model==='vision-model'));
 }finally{globalThis.fetch=original;for(const k of ['AI','WORKERS_AI_MODEL','WORKERS_AI_VISION_MODEL','WORKERS_AI_STT_MODEL','NETWORK_ALLOWED_ORIGINS'])delete env[k];}
});


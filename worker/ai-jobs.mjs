import {storeText,readText,deleteBlob} from './storage.mjs';
import {HydrogenError} from './hydrogen.mjs';
import {reserve} from './budget.mjs';
import {workersAIReady} from './workers-ai.mjs';
const rows=async(db,s,...a)=>(await db.prepare(s).bind(...a).all()).results||[];
const run=(db,s,...a)=>db.prepare(s).bind(...a).run();
const fail=(s,m)=>{throw new HydrogenError(s,m)};
export async function startAI(e,uid,b){
 if(!['chat','studio'].includes(b.kind)||!b.input||typeof b.input!=='object')fail(400,'Select an AI task and input');
 if(!workersAIReady(e))fail(503,'Configure the AI binding and WORKERS_AI_MODEL in Cloudflare Worker settings.');
 const id=crypto.randomUUID(),t=Date.now();await reserve(e,uid,'ai');await storeText(e.DB,'ai-input',uid,id,JSON.stringify(b.input));
 try{await run(e.DB,'INSERT INTO af_ai_jobs VALUES(?,?,?,?,NULL,NULL,?,?)',id,uid,b.kind,'queued',t,t)}catch(err){await deleteBlob(e.DB,'ai-input',uid,id);throw err}return {id,kind:b.kind,status:'queued',created:t};
}
export async function listAI(e,uid){return rows(e.DB,'SELECT id,kind,status,error,created,updated FROM af_ai_jobs WHERE uid=? ORDER BY created DESC LIMIT 50',uid)}
export async function getAI(e,uid,id){const r=(await rows(e.DB,'SELECT id,kind,status,result,error,created,updated FROM af_ai_jobs WHERE uid=? AND id=?',uid,id))[0];if(!r)fail(404,'AI job not found');return {...r,result:r.status==='completed'&&r.result?JSON.parse(await readText(e.DB,'ai-result',uid,id)):null}}
export async function cancelAI(e,uid,id){const r=await getAI(e,uid,id);if(['queued','running'].includes(r.status)){await run(e.DB,"UPDATE af_ai_jobs SET status='cancelled',updated=? WHERE uid=? AND id=? AND status IN ('queued','running')",Date.now(),uid,id);if(r.status==='queued')await deleteBlob(e.DB,'ai-input',uid,id);}return getAI(e,uid,id)}
export async function processAI(e,execute){
 const old=Date.now()-10*60000;await run(e.DB,"UPDATE af_ai_jobs SET status='failed',error='Processing was interrupted. Please retry if needed.',updated=? WHERE status='running' AND updated<?",Date.now(),old);
 const jobs=await rows(e.DB,"SELECT id,uid,kind FROM af_ai_jobs WHERE status='queued' ORDER BY created LIMIT 3");
 await Promise.all(jobs.map(async j=>{const claim=await rows(e.DB,"UPDATE af_ai_jobs SET status='running',updated=? WHERE id=? AND status='queued' RETURNING id",Date.now(),j.id);if(!claim.length)return;
  const active=async()=>Boolean((await rows(e.DB,"SELECT id FROM af_ai_jobs WHERE id=? AND status='running'",j.id)).length);
  try{const b=JSON.parse(await readText(e.DB,'ai-input',j.uid,j.id));const result=await execute(e,j.uid,j.kind,b,active,j.id);if(!await active())return;
   await storeText(e.DB,'ai-result',j.uid,j.id,JSON.stringify(result));const changed=await rows(e.DB,"UPDATE af_ai_jobs SET status='completed',result=?,updated=? WHERE id=? AND status='running' RETURNING id",j.id,Date.now(),j.id);if(!changed.length)await deleteBlob(e.DB,'ai-result',j.uid,j.id);
  }catch(err){await run(e.DB,"UPDATE af_ai_jobs SET status='failed',error=?,updated=? WHERE id=? AND status='running'",err instanceof HydrogenError?err.message:'The AI job could not complete. Check service status and try again.',Date.now(),j.id)}
  finally{await deleteBlob(e.DB,'ai-input',j.uid,j.id)}
 }))
}


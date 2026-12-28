export function friendlyError(message:unknown,status?:number){const text=String(message||'');if(status===401)return 'Please sign in to continue.';if(status===413)return 'The selected content is too large for this operation. Try a smaller section or use attachment storage.';if(status===429)return 'The request or daily budget limit has been reached. Try again later or contact the owner.';if(status===503||status===502||status===504)return text.replace(/\s*\(HTTP \d{3}\)/gi,'').replace(/HTTP \d{3}/gi,'service error')||'This AI service is currently unavailable. Check provider settings or try again.';return text||'The operation could not complete. Please try again.'}
export async function api(path:string, body?:unknown, method=body===undefined?'GET':'POST'):Promise<any>{
  const res=await fetch(path,{method,headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  let data;try{data=await res.json()}catch{throw new Error(friendlyError('',res.status))}
  if(!res.ok)throw new Error(friendlyError(data.error,res.status));
  return data;
}
export async function waitCommand(id:string, timeoutMs=180000):Promise<any>{
  const until=Date.now()+timeoutMs;
  while(Date.now()<until){
    const d=await api('/api/command/status?command_id='+encodeURIComponent(id));
    if(d.status==='completed')return d.result;
    if(d.status==='failed')throw new Error(d.result?.error||'Desktop task failed');
    await new Promise(r=>setTimeout(r,1500));
  }
  throw new Error('Desktop command has not finished. Check Aethi Hub; it may still be running.');
}
export async function resolveCommand(data:any):Promise<any>{
  return data.pending?waitCommand(data.command_id):data;
}

export async function runAIJob(kind:'chat'|'studio',input:unknown,onJob:(id:string)=>void,onStatus?:(s:string)=>void){
 const created=await api('/api/ai/jobs',{kind,input});const id=created.job.id;onJob(id);
 const until=Date.now()+10*60*1000;while(Date.now()<until){const {job}=await api('/api/ai/jobs?id='+encodeURIComponent(id));onStatus?.(job.status);if(job.status==='completed')return job.result;if(job.status==='cancelled')throw new Error('Job cancelled. Provider charges already incurred may remain.');if(job.status==='failed')throw new Error(friendlyError(job.error));await new Promise(r=>setTimeout(r,2500));}
 throw new Error('Job is still pending. Open AI Studio’s recent AI jobs to check its status or cancel it.');
}

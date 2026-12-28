import {runHydrogen,hydrogenProfiles,HydrogenError} from './hydrogen.mjs';
import {mediaProfiles} from './media.mjs';
import {tuning} from './policy.mjs';
import {validateProviderSetting} from './provider-config.mjs';
const fail=(status,msg)=>{throw new HydrogenError(status,msg)};
const q=(db,s,...p)=>db.prepare(s).bind(...p);
const rows=async(db,s,...p)=>(await q(db,s,...p).all()).results||[];
const run=(db,s,...p)=>q(db,s,...p).run();
const parse=s=>{try{return JSON.parse(s)}catch{return null}};
const options={maintenanceMode:v=>typeof v==='boolean',announcementBanner:v=>typeof v==='string',edgeCacheMode:v=>['normal','bypass','aggressive'].includes(v),fleetPaused:v=>typeof v==='boolean',cloudDisabled:v=>typeof v==='boolean',intentMappings:v=>Array.isArray(v)&&v.every(x=>x&&typeof x.id==='string'&&typeof x.triggerPhrase==='string'&&typeof x.target==='string'&&typeof x.enabled==='boolean'&&['LAUNCH_TOOL','NAVIGATE','PIPELINE'].includes(x.actionType))};
export const getConfig=async(db)=>Object.fromEntries((await rows(db,'SELECT key,value FROM af_config')).map(r=>[r.key,parse(r.value)]));
export function validSetting(key,value){
 if(/^budget\.(?:userDaily|globalDaily|aiUnits|imageUnits|videoUnits)$/.test(key))return Number.isSafeInteger(value)&&value>=(key.endsWith('Daily')?0:1);
 if(key.startsWith('providers.'))return validateProviderSetting(key,value);
 if(Object.hasOwn(options,key))return options[key](value);
 // Owner feature flags only; reject proposed credential-like keys.
 return /^feature\.[a-z][a-z0-9_.-]*$/i.test(key)&&typeof value==='boolean';
}
export async function saveSettings(db,uid,changes){
 if(!changes||typeof changes!=='object'||Array.isArray(changes)||!Object.keys(changes).length||Object.entries(changes).some(([k,v])=>!validSetting(k,v)))fail(400,'Invalid configuration settings. Credentials must be Worker secrets.');
 const t=Date.now();
 await db.batch([...Object.entries(changes).map(([k,v])=>q(db,'INSERT INTO af_config VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated=excluded.updated',k,JSON.stringify(v),t)),q(db,'INSERT INTO af_audit VALUES(?,?,?,?)',crypto.randomUUID(),uid,'Configuration updated: '+Object.keys(changes).join(', '),t)]);
}
function deterministic(s){
 const text=s.trim(),m=text.match(/^set\s+([a-z][a-z0-9_.-]*)\s*=\s*(.+)$/is);
 if(m){const value=parse(m[2]);return {intentType:'UPDATE_SITE_CONFIG',changes:{[m[1]]:value??m[2]}};}
 const changes={};
 if(/maintenance\s+(?:on|enable)|enable\s+maintenance/i.test(text))changes.maintenanceMode=true;
 if(/maintenance\s+(?:off|disable)|disable\s+maintenance/i.test(text))changes.maintenanceMode=false;
 const banner=text.match(/(?:banner|announcement|notice)\s*(?::|=|to)\s*["“']?([^"”'\n]+)["”']?/i);if(banner)changes.announcementBanner=banner[1].trim();
 if(/(?:pause|halt|stop)\s+(?:all\s+)?(?:fleet|bots)/i.test(text))changes.fleetPaused=true;
 if(/resume\s+(?:all\s+)?(?:fleet|bots)/i.test(text))changes.fleetPaused=false;
 if(/(?:status|audit|readiness|show config|show settings|list settings)/i.test(text)&&!Object.keys(changes).length)return {intentType:'AUDIT_QUERY'};
 if(Object.keys(changes).length)return {intentType:'UPDATE_SITE_CONFIG',changes};
 const local=text.match(/^local\s+task\s*:\s*(.+)$/is);if(local){const steps=parse(local[1]);if(Array.isArray(steps))return {intentType:'LOCAL_TASK',steps};}
 return null;
}
export function adminModels(e){return {gemini:hydrogenProfiles(e).some(x=>x.available),claude:!!(e.ANTHROPIC_API_KEY&&e.ANTHROPIC_MODEL),openai:!!(e.OPENAI_API_KEY&&e.OPENAI_MODEL),grok:!!(e.XAI_API_KEY&&e.XAI_MODEL),hydrogen:hydrogenProfiles(e),media:mediaProfiles(e)};}
async function modelParse(e,which,instruction,charge){
 if(e.CLOUD_DISABLED==='true')fail(503,'Owner disabled cloud inference');
 const lab=await tuning(e,'admin_agent');
 const prompt=lab.system+'\nClassify this owner request into JSON only: {"intentType":"UPDATE_SITE_CONFIG"|"AUDIT_QUERY"|"LOCAL_TASK", "changes":{},"steps":[]}. Valid config keys: '+Object.keys(options).join(', ')+', feature.* booleans, providers.* model/enable settings. Local steps limited to sleep(seconds), env_scan(), file_list(path). Never output SQL or shell commands. An audit query must not mutate. User request: '+instruction;
 const prefer=which==='auto'?['hydrogen-cf','hydrogen-google','claude','openai','grok']:which==='gemini'?['hydrogen-cf','hydrogen-google']:[which];let attempted=false;
 for(const route of prefer){
  try{
   if(route.startsWith('hydrogen-')){if(!hydrogenProfiles(e).some(p=>p.id===route&&p.available))continue;await charge();attempted=true;const r=await runHydrogen(e,route,{message:prompt,options:{...lab.options,json:true}});return {parsed:JSON.parse(r.text),modelUsed:r.model};}
   const providers={claude:[e.ANTHROPIC_API_KEY,e.ANTHROPIC_MODEL,'https://api.anthropic.com/v1/messages'],openai:[e.OPENAI_API_KEY,e.OPENAI_MODEL,'https://api.openai.com/v1/chat/completions'],grok:[e.XAI_API_KEY,e.XAI_MODEL,'https://api.x.ai/v1/chat/completions']};
   const p=providers[route];if(!p?.[0]||!p[1])continue;await charge();attempted=true;
   const headers=route==='claude'?{'x-api-key':p[0],'anthropic-version':'2023-06-01'}:{Authorization:'Bearer '+p[0]};
   const body=route==='claude'?{model:p[1],max_tokens:2048,messages:[{role:'user',content:prompt}]}:{model:p[1],response_format:{type:'json_object'},messages:[{role:'user',content:prompt}]};
   const res=await fetch(p[2],{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(45000)});if(!res.ok)continue;
   const result=await res.json(),text=route==='claude'?result.content?.find(x=>x.type==='text')?.text:result.choices?.[0]?.message?.content;
   if(text)return {parsed:JSON.parse(text),modelUsed:p[1]};
  }catch(err){if(err instanceof HydrogenError&&err.status===429)throw err;/* explicit selected route or configured fallbacks, never executes unvalidated output */}
 }
 fail(attempted?502:503,attempted?'Configured model could not parse this instruction':'No selected admin AI model configured; explicit set/status/local JSON commands work without AI.');
}
export async function dispatchAdmin(e,uid,b,queueLocal,charge=async()=>{}){
 const instruction=String(b.instruction||'').trim();if(!instruction&&!b.intentType)fail(400,'Instruction or structured intent required');
 let parsed=b.intentType?{intentType:b.intentType,changes:b.changes,steps:b.steps}:deterministic(instruction),modelUsed='validated-owner-command';
 if(!parsed){({parsed,modelUsed}=await modelParse(e,String(b.preferredModel||'auto'),instruction,charge));}
 if(parsed.intentType==='AUDIT_QUERY')return {ok:true,modelUsed,routeTarget:'cloudflare_d1',intentType:'AUDIT_QUERY',d1Persisted:false,assistantReply:'Read current D1 configuration.',siteConfig:await getConfig(e.DB)};
 if(parsed.intentType==='LOCAL_TASK'){
  const allowed=new Set(['sleep','env_scan','file_list']);
  if(!Array.isArray(parsed.steps)||!parsed.steps.length||parsed.steps.some(x=>!x||!allowed.has(x.action)))fail(400,'Invalid admin local task; provide supported steps.');
  const id=await queueLocal(parsed.steps);return {ok:true,modelUsed,routeTarget:'aethi_device',intentType:'TUNNEL_LOCAL_EXEC',d1Persisted:true,command_id:id,tunnelResult:{attempted:true,delivered:false,endpoint:'authenticated website polling',note:'Queued; not executed until Aethi reports a result.'},assistantReply:'Queued local task '+id+'.'};
 }
 if(parsed.intentType!=='UPDATE_SITE_CONFIG'&&parsed.intentType!=='TOGGLE_FEATURE')fail(400,'Unsupported owner intent');
 await saveSettings(e.DB,uid,parsed.changes);
 return {ok:true,modelUsed,routeTarget:'cloudflare_d1',intentType:'UPDATE_SITE_CONFIG',changes:parsed.changes,d1Persisted:true,assistantReply:'Saved D1 settings: '+Object.keys(parsed.changes).join(', '),timestamp:new Date().toISOString()};
}
export async function autoFix(e,uid,{probe=false,charge=async()=>{}}={}){
 const checks=[],add=(id,label,status,detail)=>checks.push({id,label,status,detail});
 await rows(e.DB,'SELECT COUNT(*) AS count FROM af_users');add('d1','D1 query','passed','Authenticated database query completed');
 // Actual bounded cleanup; no mutation of provider credentials or live domain routing.
 const t=Date.now();
 await e.DB.batch([q(e.DB,'DELETE FROM af_sessions WHERE expires_at<?',t),q(e.DB,'DELETE FROM af_attempts WHERE expires_at<?',t)]);
 add('cleanup','Expired sessions / counters','passed','Expired entries removed');
 const stale=await rows(e.DB,'UPDATE af_commands SET status=?,result=?,updated=? WHERE status=? AND updated<? RETURNING id','failed',JSON.stringify({ok:false,error:'Executor did not report a result; verify device before retrying'}),t,'running',t-2*60*60*1000);add('queue','Stale device tasks','passed',stale.length+' expired running tasks reconciled');
 add('r2','Private storage','passed',e.ASSETS_BUCKET?'R2 bound; D1 fallback available':'D1 private chunks available; R2 is optional');
 for(const p of hydrogenProfiles(e)){if(!p.available)add(p.id,p.label,'warning','Binding or secret not configured');else if(!probe)add(p.id,p.label,'unverified','Configured; select live probe to verify');else try{await charge();const r=await runHydrogen(e,p.id,{message:'Reply only with READY.',options:{thinking:'LOW'}});add(p.id,p.label,'passed','Received actual response from '+r.model)}catch(err){add(p.id,p.label,'failed',err.message)}}
 for(const p of mediaProfiles(e))add('media_'+p.kind,p.kind+' generation',p.available?'unverified':'warning',p.available?'Configured; actual generation test required':'Provider key or model disabled');
 add('release','Public deployment','unverified','Browser build and live end-to-end media validation are external release gates');
 await run(e.DB,'INSERT INTO af_audit VALUES(?,?,?,?)',crypto.randomUUID(),uid,'Owner remediation ran; '+stale.length+' stale tasks reconciled',t);
 return {ok:true,readyForPublic:checks.every(c=>c.status==='passed'),checks,timestamp:new Date().toISOString()};
}

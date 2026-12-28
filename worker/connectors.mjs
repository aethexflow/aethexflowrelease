import {HydrogenError} from './hydrogen.mjs';
import {encode64,decode64,boundedBytes} from './binary.mjs';
const enc=new TextEncoder(),dec=new TextDecoder(),fail=(s,m)=>{throw new HydrogenError(s,m)};
const rows=async(db,s,...a)=>(await db.prepare(s).bind(...a).all()).results||[];
const run=(db,s,...a)=>db.prepare(s).bind(...a).run();
const b64url=b=>encode64(b).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const random=()=>b64url(crypto.getRandomValues(new Uint8Array(32)));
const googleScopes={drive:['https://www.googleapis.com/auth/drive.metadata.readonly'],mail:['https://www.googleapis.com/auth/gmail.readonly','https://www.googleapis.com/auth/calendar.readonly'],youtube:['https://www.googleapis.com/auth/youtube.readonly']};
const services=['github','drive','mail','youtube'];
const configured=(e,s)=>Boolean(e.CONNECTOR_ENCRYPTION_KEY&&(s==='github'||(e.GOOGLE_OAUTH_CLIENT_ID&&e.GOOGLE_OAUTH_CLIENT_SECRET)));
async function key(e){if(!e.CONNECTOR_ENCRYPTION_KEY||e.CONNECTOR_ENCRYPTION_KEY.length<32)fail(503,'The owner must configure encrypted connector storage.');return crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',enc.encode(e.CONNECTOR_ENCRYPTION_KEY)),'AES-GCM',false,['encrypt','decrypt'])}
async function seal(e,uid,s,v){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(uid+':'+s)},await key(e),enc.encode(JSON.stringify(v)));return encode64(iv)+'.'+encode64(new Uint8Array(data))}
async function open(e,uid,s,v){const [iv,data]=v.split('.');return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode64(iv),additionalData:enc.encode(uid+':'+s)},await key(e),decode64(data))))}
async function save(e,uid,s,v){await run(e.DB,'INSERT INTO af_connectors VALUES(?,?,?,?) ON CONFLICT(uid,service) DO UPDATE SET cipher=excluded.cipher,updated=excluded.updated',uid,s,await seal(e,uid,s,v),Date.now())}
async function get(e,uid,s){const row=(await rows(e.DB,'SELECT cipher FROM af_connectors WHERE uid=? AND service=?',uid,s))[0];if(!row)fail(409,'Connect this service first.');return open(e,uid,s,row.cipher)}
async function request(url,init={}){let r;try{r=await fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(20000)})}catch{fail(503,'Service is temporarily unavailable. Try again.')}if(!r.ok)fail(r.status===401||r.status===403?409:r.status===429?429:502,r.status===401||r.status===403?'Service access expired or permission is missing. Reconnect with the requested scope.':'The connected service could not complete the request. Try again.');return JSON.parse(dec.decode(await boundedBytes(r.body,4*1024*1024)))}
const googleToken=(e,params)=>request('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:e.GOOGLE_OAUTH_CLIENT_ID,client_secret:e.GOOGLE_OAUTH_CLIENT_SECRET,...params})});
const callbackUrl=(e,origin)=>{const site=e.PUBLIC_SITE_URL||origin;const u=new URL(site);if(u.protocol!=='https:'&&u.hostname!=='localhost')fail(503,'Configure a public HTTPS site URL for OAuth');return u.origin+'/api/connectors/oauth/callback'};
async function token(e,uid,s){const v=await get(e,uid,s);if(s==='github'||v.expires>Date.now()+60000)return v.access;if(!v.refresh)fail(409,'Connection expired. Reconnect this service.');const next=await googleToken(e,{grant_type:'refresh_token',refresh_token:v.refresh});v.access=next.access_token;v.expires=Date.now()+Number(next.expires_in||3600)*1000;await save(e,uid,s,v);return v.access}
export async function connectorStatus(e,uid){const connected=new Set((await rows(e.DB,'SELECT service FROM af_connectors WHERE uid=?',uid)).map(x=>x.service));return services.map(id=>({id,configured:configured(e,id),connected:connected.has(id),mode:id==='github'?'token':'oauth',readOnly:true}))}
export async function connectStart(e,uid,s,origin,b){
 if(!services.includes(s)||!configured(e,s))fail(503,'Connector configuration is required from the owner.');
 if(s==='github'){const access=String(b.token||'');if(access.length<20||access.length>500)fail(400,'Paste a fine-grained GitHub token with repository metadata read permission.');const user=await request('https://api.github.com/user',{headers:{Authorization:'Bearer '+access,Accept:'application/vnd.github+json','User-Agent':'AethexFlow'}});await save(e,uid,s,{access,login:user.login});return {ok:true,login:user.login}}
 const state=random(),verifier=random(),challenge=b64url(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(verifier))));
 await run(e.DB,'INSERT INTO af_oauth_state VALUES(?,?,?,?,?)',state,uid,s,verifier,Date.now()+10*60000);
 const p=new URLSearchParams({client_id:e.GOOGLE_OAUTH_CLIENT_ID,redirect_uri:callbackUrl(e,origin),response_type:'code',scope:googleScopes[s].join(' '),state,code_challenge:challenge,code_challenge_method:'S256',access_type:'offline',prompt:'consent'});
 return {authorizationUrl:'https://accounts.google.com/o/oauth2/v2/auth?'+p};
}
export async function oauthCallback(e,u){
 const state=u.searchParams.get('state')||'',code=u.searchParams.get('code')||'';
 const r=(await rows(e.DB,'DELETE FROM af_oauth_state WHERE state=? AND expires>? RETURNING uid,service,verifier',state,Date.now()))[0];
 if(!r||!code||!googleScopes[r.service])return Response.redirect(u.origin+'/?connector=cancelled',303);
 try{const v=await googleToken(e,{code,grant_type:'authorization_code',redirect_uri:callbackUrl(e,u.origin),code_verifier:r.verifier});const old=await get(e,r.uid,r.service).catch(()=>({}));if(!v.access_token)throw Error('No token');await save(e,r.uid,r.service,{access:v.access_token,refresh:v.refresh_token||old.refresh||null,expires:Date.now()+Number(v.expires_in||3600)*1000});return Response.redirect(u.origin+'/?connector=connected',303)}catch{return Response.redirect(u.origin+'/?connector=failed',303)}
}
export async function disconnect(e,uid,s){if(!services.includes(s))fail(400,'Unknown connector');const v=await get(e,uid,s).catch(()=>null);let revoked=false;if(v&&s!=='github')try{const r=await fetch('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:v.refresh||v.access}),redirect:'error',signal:AbortSignal.timeout(10000)});revoked=r.ok}catch{}await run(e.DB,'DELETE FROM af_connectors WHERE uid=? AND service=?',uid,s);return {ok:true,revoked}}
function googleUrl(path,params){return 'https://www.googleapis.com/'+path+'?'+new URLSearchParams(params)}
export function youtubeId(value){try{const u=new URL(value);if(!['www.youtube.com','youtube.com','m.youtube.com','youtu.be'].includes(u.hostname)||u.protocol!=='https:')return null;const id=u.hostname==='youtu.be'?u.pathname.split('/')[1]:u.searchParams.get('v')||u.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1];return /^[\w-]{11}$/.test(id||'')?id:null}catch{return null}}
export function chapters(description,id){
 const lines=String(description||'').split(/\r?\n/),out=[];
 for(const line of lines){const m=line.match(/^\s*(?:[-•]\s*)?(?:(\d+):)?(\d{1,2}):(\d{2})\s+[-–—:\s]*(.+)$/);if(!m||Number(m[3])>=60||m[1]&&Number(m[2])>=60)continue;const start=Number(m[1]||0)*3600+Number(m[2])*60+Number(m[3]);if(out.length&&start<=out.at(-1).start)continue;out.push({start,end:null,label:m[4].trim(),source:'publisher chapter',url:'https://www.youtube.com/watch?v='+id+'&t='+start+'s'})}
 return out.map((m,i)=>({...m,end:out[i+1]?.start??null}));
}
export function captionMoments(parts,message,videos){
 const ids=[...new Set((String(message).match(/https:\/\/[^\s<>"']+/g)||[]).map(youtubeId).filter(Boolean))];const id=ids.length===1?ids[0]:videos.length===1?videos[0].id:null;if(!id)return [];
 const out=[],clock=t=>t.replace(',','.').split(':').reduce((a,x)=>a*60+Number(x),0);
 for(const p of parts){if(!/\.(srt|vtt)$/i.test(p.name))continue;const lines=String(p.text||'').split(/\r?\n/);for(let i=0;i<lines.length;i++){const m=lines[i].match(/^\s*((?:\d+:)?\d{2}:\d{2}[.,]\d{3})\s+-->\s+((?:\d+:)?\d{2}:\d{2}[.,]\d{3})/);if(!m)continue;const start=clock(m[1]),end=clock(m[2]);let label='';for(let j=i+1;j<lines.length&&lines[j].trim();j++)label+=' '+lines[j];if(end>start&&label.trim())out.push({start,end,label:label.trim().slice(0,300),source:'uploaded captions: '+p.name,url:'https://www.youtube.com/watch?v='+id+'&t='+Math.floor(start)+'s'});if(out.length>=120)return out;}}
 return out;
}
export async function videoEvidence(e,uid,message){
 let ids=[...new Set((String(message).match(/https:\/\/[^\s<>"']+/g)||[]).map(youtubeId).filter(Boolean))].slice(0,3);
 const query=String(message).match(/^\/youtube\s+(.+)$/i)?.[1];
 if(!ids.length&&!query)return {videos:[],moments:[]};
 let auth;try{auth=await token(e,uid,'youtube')}catch{}
 if(!auth&&!e.YOUTUBE_API_KEY)return {videos:[],moments:[],note:'Connect YouTube or configure the public Data API key to retrieve publisher chapters. Exact timestamps will not be invented.'};
 if(!ids.length&&query){const search=await request(googleUrl('youtube/v3/search',{part:'snippet',type:'video',maxResults:'5',q:query,...(auth?{}:{key:e.YOUTUBE_API_KEY})}),{headers:auth?{Authorization:'Bearer '+auth}:{}});ids=(search.items||[]).map(x=>x.id?.videoId).filter(x=>/^[\w-]{11}$/.test(x||''));if(!ids.length)return {videos:[],moments:[],note:'No matching videos were found.'}}
 const data=await request(googleUrl('youtube/v3/videos',{part:'snippet,contentDetails,statistics',id:ids.join(','),...(auth?{}:{key:e.YOUTUBE_API_KEY})}),{headers:auth?{Authorization:'Bearer '+auth}:{}});
 const videos=(data.items||[]).map(x=>({id:x.id,title:x.snippet.title,description:x.snippet.description,duration:x.contentDetails.duration,thumbnail:x.snippet.thumbnails?.maxres||x.snippet.thumbnails?.high}));
 return {videos,moments:videos.flatMap(v=>chapters(v.description,v.id))};
}
export async function connectorAction(e,uid,s,b){
 if(!services.includes(s))fail(400,'Unknown connector');const access=await token(e,uid,s),headers={Authorization:'Bearer '+access};
 if(s==='github'){const r=await request('https://api.github.com/user/repos?per_page=50&sort=updated',{headers:{...headers,Accept:'application/vnd.github+json','User-Agent':'AethexFlow'}});return {items:r.map(x=>({title:x.full_name,subtitle:x.description||x.language||'Repository',url:x.html_url,updated:x.updated_at}))}}
 if(s==='drive'){const r=await request(googleUrl('drive/v3/files',{pageSize:'50',fields:'files(id,name,mimeType,size,modifiedTime,webViewLink),nextPageToken',q:'trashed = false',orderBy:'modifiedTime desc'}),{headers});return {items:(r.files||[]).map(x=>({title:x.name,subtitle:x.mimeType,updated:x.modifiedTime,url:x.webViewLink}))}}
 if(s==='mail'&&b.action==='calendar'){const r=await request(googleUrl('calendar/v3/calendars/primary/events',{timeMin:new Date().toISOString(),singleEvents:'true',orderBy:'startTime',maxResults:'30'}),{headers});return {items:(r.items||[]).map(x=>({title:x.summary||'Untitled event',subtitle:x.start?.dateTime||x.start?.date,url:x.htmlLink}))}}
 if(s==='mail'){const r=await request(googleUrl('gmail/v1/users/me/messages',{maxResults:'15',q:String(b.query||'in:inbox').slice(0,500)}),{headers});const msgs=await Promise.all((r.messages||[]).slice(0,15).map(m=>request(googleUrl('gmail/v1/users/me/messages/'+encodeURIComponent(m.id),{format:'metadata',metadataHeaders:'Subject'}),{headers})));return {items:msgs.map(x=>({title:x.payload?.headers?.find(h=>h.name==='Subject')?.value||'(No subject)',subtitle:x.snippet,url:'https://mail.google.com/mail/u/0/#inbox/'+x.id}))}}
 if(s==='youtube'){if(b.action==='audit'){const evidence=await videoEvidence(e,uid,String(b.url||''));if(!evidence.videos.length)fail(422,'Enter an accessible YouTube video URL.');return {items:evidence.videos.map(v=>({title:v.title,subtitle:'Thumbnail metadata: '+(v.thumbnail?v.thumbnail.width+' × '+v.thumbnail.height:'unavailable')+'; duration '+v.duration,url:'https://www.youtube.com/watch?v='+v.id,thumbnail:v.thumbnail?.url?.startsWith('https://i.ytimg.com/')?v.thumbnail.url:undefined,quality:v.thumbnail?'Dimensions: '+(Math.abs(v.thumbnail.width/v.thumbnail.height-16/9)<0.04?'16:9':'non-16:9')+' · '+(v.thumbnail.width>=1280?'at least 1280 px wide':'under 1280 px wide'):'No thumbnail dimensions returned'})),moments:evidence.moments}}
 const r=await request(googleUrl('youtube/v3/channels',{part:'snippet,statistics,contentDetails',mine:'true'}),{headers});return {items:(r.items||[]).map(x=>({title:x.snippet.title,subtitle:x.statistics.videoCount+' videos · '+(x.statistics.subscriberCount||'hidden')+' subscribers',url:'https://studio.youtube.com/channel/'+x.id}))}}
}

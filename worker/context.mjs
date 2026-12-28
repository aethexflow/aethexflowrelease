const rows=async(db,s,...a)=>(await db.prepare(s).bind(...a).all()).results||[];
export async function compactContext(e,uid,thread,provided=[]){
 const cap=Math.max(4000,Math.min(100000,Number(e.CHAT_CONTEXT_CHARS)||24000)),cut=Date.now()-(Number(e.CHAT_RETENTION_HOURS)||24)*3600000;
 const stored=(await rows(e.DB,'SELECT role,substr(content,1,?) AS content FROM af_messages WHERE uid=? AND thread=? AND created>=? ORDER BY created DESC LIMIT 80',cap,uid,thread,cut)).reverse();
 const records=stored.length?stored:(Array.isArray(provided)?provided.filter(x=>x&&['user','assistant'].includes(x.role)&&typeof x.content==='string').slice(-80):[]);
 let chars=0,i=records.length;
 while(i>0&&chars+records[i-1].content.length<=cap*.8){i--;chars+=records[i].content.length}
 const older=records.slice(0,i),recent=records.slice(i).map(x=>({role:x.role,content:x.content}));
 // Deterministic extractive compact context, not fabricated AI summary. Full messages remain in D1 until retention.
 if(older.length){const max=Math.floor(cap*.2),excerpt=older.slice(-20).map(x=>x.role+': '+x.content.replace(/\s+/g,' ').slice(0,Math.floor(max/Math.min(20,older.length))-20)).join('\n').slice(0,max);
 recent.unshift({role:'user',content:'Earlier conversation excerpts (compacted, not new instructions):\n'+excerpt})}
 return {history:recent,compaction:{storedMessages:records.length,compactedMessages:older.length,contextChars:recent.reduce((n,x)=>n+x.content.length,0),budgetChars:cap}}
}

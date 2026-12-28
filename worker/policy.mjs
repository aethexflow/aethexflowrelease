const rows=async(db,s,...a)=>(await db.prepare(s).bind(...a).all()).results||[];
const parse=x=>{try{return JSON.parse(x)}catch{return {}}};
export async function tuning(e,role){
 const row=(await rows(e.DB,'SELECT instructions,sampling_json,model,updated_at FROM afx_model_tuning WHERE role=?',role))[0];
 if(!row)return {system:'',options:{},model:null};
 const x=parse(row.sampling_json);return {system:row.instructions,options:{...(Number.isFinite(x.temperature)?{temperature:x.temperature}:{}),...(Number.isSafeInteger(x.max_tokens)?{maxOutputTokens:x.max_tokens}:{})},model:row.model,updatedAt:row.updated_at};
}
export async function plannerPolicy(e){const row=(await rows(e.DB,'SELECT planner_provider,instructions FROM aethi_workflow_policy WHERE id=1'))[0];return row?{provider:row.planner_provider,policy:parse(row.instructions)}:{provider:null,policy:{}}}

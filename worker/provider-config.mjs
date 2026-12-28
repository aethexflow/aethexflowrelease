const fields={
 'providers.hydrogen_cf.model':['CF_HYDROGEN_MODEL',/^google\/[A-Za-z0-9._-]+$/],
 'providers.hydrogen_google.model':['GOOGLE_HYDROGEN_MODEL',/^(?:models\/)?[A-Za-z0-9._-]+$/],
 'providers.image.model':['GOOGLE_IMAGE_MODEL',/^[A-Za-z0-9._-]+$/],
 'providers.video.model':['GOOGLE_VIDEO_MODEL',/^[A-Za-z0-9._-]+$/],
 'providers.hydrogen_cf.enabled':['HYDROGEN_CF_ENABLED',null],
 'providers.hydrogen_google.enabled':['HYDROGEN_GOOGLE_ENABLED',null],
 'providers.media.background':['GOOGLE_MEDIA_BACKGROUND',null],
 'providers.image.enabled':['GOOGLE_IMAGE_ENABLED',null],
 'providers.video.enabled':['GOOGLE_VIDEO_ENABLED',null],
 'providers.image.transport':['GOOGLE_IMAGE_TRANSPORT',/^(?:interactions|generateContent)$/],
 'providers.video.transport':['GOOGLE_VIDEO_TRANSPORT',/^(?:interactions|predictLongRunning)$/],
 'providers.image.fallback_model':['GOOGLE_IMAGE_FALLBACK_MODEL',/^[A-Za-z0-9._-]*$/],
 'providers.video.fallback_model':['GOOGLE_VIDEO_FALLBACK_MODEL',/^[A-Za-z0-9._-]*$/],
 'providers.image.fallback_transport':['GOOGLE_IMAGE_FALLBACK_TRANSPORT',/^(?:interactions|generateContent)$/],
 'providers.video.fallback_transport':['GOOGLE_VIDEO_FALLBACK_TRANSPORT',/^(?:interactions|predictLongRunning)$/],
 'providers.google.revision':['GOOGLE_API_REVISION',/^(?:\d{4}-\d{2}-\d{2})?$/],
 'providers.anthropic.model':['ANTHROPIC_MODEL',/^[A-Za-z0-9._-]+$/],
 'providers.openai.model':['OPENAI_MODEL',/^[A-Za-z0-9._-]+$/],
 'providers.xai.model':['XAI_MODEL',/^[A-Za-z0-9._-]+$/]
};
export function validateProviderSetting(key,value){
 if(!key.startsWith('providers.'))return true;
 const rule=fields[key];if(!rule)return false;
 return rule[1]?typeof value==='string'&&rule[1].test(value):typeof value==='boolean';
}
export async function configuredProviders(env){
 const result=await env.DB.prepare("SELECT key,value FROM af_config WHERE key LIKE 'providers.%'").bind().all();
 const e=Object.create(env);
 for(const row of result.results||[]){
  let value;try{value=JSON.parse(row.value)}catch{continue}
  if(validateProviderSetting(row.key,value)&&fields[row.key])e[fields[row.key][0]]=String(value);
 }
 return e;
}

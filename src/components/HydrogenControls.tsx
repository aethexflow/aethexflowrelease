import React from 'react';
export type HydrogenOptions={thinking?:string;temperature?:number;maxOutputTokens?:number;json?:boolean;search?:boolean;urls?:boolean;maps?:boolean;code?:boolean};
export const isHydrogen=(id:string)=>id==='hydrogen-cf'||id==='hydrogen-google';
const control='w-full border border-neutral-400/40 rounded-lg bg-transparent px-3 py-2 text-sm';
export function HydrogenControls({value,onChange}:{value:HydrogenOptions;onChange:(v:HydrogenOptions)=>void}){
 const update=(p:Partial<HydrogenOptions>)=>onChange({...value,...p});
 return <div className="space-y-3">
  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
   <label className="text-xs font-medium">Thinking<select className={control} value={value.thinking||'AUTO'} onChange={e=>update({thinking:e.target.value})}>{['AUTO','LOW','MEDIUM','HIGH','XHIGH'].map(s=><option className="text-neutral-900" key={s}>{s}</option>)}</select></label>
   <label className="text-xs font-medium">Temperature (optional)<input className={control} type="number" min="0" max="2" step=".1" placeholder="Model default" value={value.temperature??''} onChange={e=>update({temperature:e.target.value===''?undefined:Number(e.target.value)})}/></label>
   <label className="text-xs font-medium">Output tokens (optional)<input className={control} type="number" min="1" step="1" placeholder="Model default" value={value.maxOutputTokens??''} onChange={e=>update({maxOutputTokens:e.target.value===''?undefined:Number(e.target.value)})}/></label>
  </div>
  <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
   {(['json','search','urls','maps','code'] as const).map((k,i)=><label className="flex items-center gap-2" key={k}><input type="checkbox" checked={!!value[k]}  onChange={e=>update({[k]:e.target.checked})}/>{['JSON output','Google Search','URL context','Maps','Cloud code execution'][i]}</label>)}
  </div>
  <p className="text-xs opacity-60">Cloud tools run only when selected. JSON plus tools uses a grounded first pass and a structured second pass. Model access, features, and token limits depend on the configured provider.</p>
 </div>
}

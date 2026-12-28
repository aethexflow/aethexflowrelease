import {HydrogenError} from './hydrogen.mjs';
import {getConfig} from './admin.mjs';
const rows=async(db,s,...a)=>(await db.prepare(s).bind(...a).all()).results||[];
const day=()=>new Date().toISOString().slice(0,10);
const cap=(v,def)=>Number.isSafeInteger(Number(v))&&Number(v)>=0?Number(v):def;
export async function limits(e){const c=await getConfig(e.DB);return {user:cap(c['budget.userDaily'],cap(e.AI_USER_DAILY_UNITS,100)),global:cap(c['budget.globalDaily'],cap(e.AI_GLOBAL_DAILY_UNITS,1000)),image:cap(c['budget.imageUnits'],5),video:cap(c['budget.videoUnits'],20),ai:cap(c['budget.aiUnits'],1)}}
export async function reserve(e,uid,kind,units){const l=await limits(e),n=units??(l[kind]||1),id=crypto.randomUUID(),d=day();const r=await rows(e.DB,`INSERT INTO af_budget(id,uid,day,kind,units,created)
 SELECT ?,?,?,?,?,? WHERE COALESCE((SELECT SUM(units) FROM af_budget WHERE day=? AND uid=?),0)+?<=? AND COALESCE((SELECT SUM(units) FROM af_budget WHERE day=?),0)+?<=? RETURNING id`,id,uid,d,kind,n,Date.now(),d,uid,n,l.user,d,n,l.global);if(!r.length)throw new HydrogenError(429,'Your daily AI budget or the site-wide budget has been reached. Try tomorrow or ask the owner to adjust it.');return id}
export async function usage(e,uid,owner=false){const l=await limits(e),d=day(),r=(await rows(e.DB,'SELECT COALESCE(SUM(units),0) AS used FROM af_budget WHERE day=? AND uid=?',d,uid))[0],g=owner?(await rows(e.DB,'SELECT COALESCE(SUM(units),0) AS used FROM af_budget WHERE day=?',d))[0]:null;return {day:d,unitsUsed:r.used,unitsLimit:l.user,global:owner?{used:g.used,limit:l.global}:undefined,costs:{ai:l.ai,image:l.image,video:l.video},unitType:'request credits, not currency'}}

import {HydrogenError} from './hydrogen.mjs';

export const workersAIReady = e => Boolean(e.CLOUD_DISABLED !== 'true' && typeof e.AI?.run === 'function' && String(e.WORKERS_AI_MODEL || '').trim());

export async function extractWorkersMedia(e, attachment, instruction = '') {
  if (e.CLOUD_DISABLED === 'true') throw new HydrogenError(503, 'Cloud AI is disabled by the owner.');
  const mime = String(attachment?.mimeType || '').toLowerCase();
  const data = String(attachment?.dataBase64 || '').replace(/^data:[^,]+,/, '');
  if (!data || !/^[A-Za-z0-9+/]*={0,2}$/.test(data) || data.length % 4) throw new HydrogenError(400, 'Invalid media data.');
  const image = /^image\/(png|jpeg|webp)$/.test(mime);
  const audio = /^audio\//.test(mime);
  if (!image && !audio) throw new HydrogenError(422, 'This file requires a compatible extraction workflow.');
  const model = String(image ? e.WORKERS_AI_VISION_MODEL || '' : e.WORKERS_AI_STT_MODEL || '').trim();
  if (!model || typeof e.AI?.run !== 'function') throw new HydrogenError(503, `Configure ${image ? 'WORKERS_AI_VISION_MODEL' : 'WORKERS_AI_STT_MODEL'} and the AI binding in Cloudflare.`);
  const input = image
    ? {messages: [{role:'user',content:instruction || 'Describe the image and transcribe visible text faithfully.'}],image:`data:${mime};base64,${data}`}
    : {audio:Array.from(Uint8Array.from(atob(data), c => c.charCodeAt(0))),task:'transcribe'};
  let result;
  try { result = await e.AI.run(model, input); }
  catch { throw new HydrogenError(502, 'Workers AI media processing failed. Check the selected model and its input format.'); }
  const text = result?.response ?? result?.text ?? result?.transcription_info?.text ?? result?.result?.response ?? result?.result?.text;
  if (typeof text !== 'string' || !text.trim()) throw new HydrogenError(502, 'Workers AI returned no media analysis.');
  return {text,engine:'workers-ai',model};
}

export async function runWorkersAI(e, {message, history = [], system = '', attachments = [], json = false}) {
  const model = String(e.WORKERS_AI_MODEL || '').trim();
  if (!workersAIReady(e)) throw new HydrogenError(503, 'Configure the AI binding and WORKERS_AI_MODEL in Cloudflare Worker settings.');
  if (attachments.length) throw new HydrogenError(422, 'The configured chat route cannot process this attachment as text. Select a supported text file or configure a compatible media workflow.');
  const messages = [
    ...(system ? [{role: 'system', content: system}] : []),
    ...history.filter(m => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string'),
    {role: 'user', content: message},
  ];
  const input = {messages, ...(json ? {response_format: {type: 'json_object'}} : {})};
  let result;
  try { result = await e.AI.run(model, input); }
  catch { throw new HydrogenError(502, 'Workers AI request failed. Check the configured model, its capabilities and Cloudflare account access.'); }
  let text = result?.response ?? result?.result?.response ?? result?.choices?.[0]?.message?.content;
  if (text && typeof text === 'object') text = JSON.stringify(text);
  if (typeof text !== 'string' || !text.trim()) throw new HydrogenError(502, 'Workers AI returned no text response.');
  if (json) { try { JSON.parse(text); } catch { throw new HydrogenError(502, 'Workers AI returned invalid JSON.'); } }
  return {text, engine: 'workers-ai', model, usage: result?.usage, citations: [], toolResults: []};
}

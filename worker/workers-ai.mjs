import {HydrogenError} from './hydrogen.mjs';

export const workersAIReady = e => Boolean(typeof e.AI?.run === 'function' && String(e.WORKERS_AI_MODEL || '').trim());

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

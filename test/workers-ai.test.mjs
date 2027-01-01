import test from 'node:test';
import assert from 'node:assert/strict';
import {runWorkersAI, workersAIReady} from '../worker/workers-ai.mjs';

test('Workers AI uses the owner model and preserves conversation context', async () => {
  let request;
  const env = {WORKERS_AI_MODEL: '@cf/example/model', AI: {run: async (model, input) => {
    request = {model, input};
    return {response: 'Hello', usage: {total_tokens: 5}};
  }}};
  const result = await runWorkersAI(env, {system: 'Be helpful', history: [{role: 'user', content: 'Earlier'}], message: 'Hi'});
  assert.equal(request.model, '@cf/example/model');
  assert.deepEqual(request.input.messages.map(m => m.content), ['Be helpful', 'Earlier', 'Hi']);
  assert.equal(result.text, 'Hello');
  assert.equal(result.engine, 'workers-ai');
});

test('Workers AI reports missing configuration and unsupported native media', async () => {
  assert.equal(workersAIReady({}), false);
  await assert.rejects(runWorkersAI({}, {message: 'Hi'}), /WORKERS_AI_MODEL/);
  await assert.rejects(runWorkersAI({WORKERS_AI_MODEL: '@cf/example/model', AI: {run: async () => ({response: 'ok'})}}, {message: 'Read', attachments: [{name: 'photo.png'}]}), /cannot process this attachment/);
});

test('Workers AI validates structured output', async () => {
  const env = {WORKERS_AI_MODEL: '@cf/example/model', AI: {run: async () => ({response: {name: 'project'}})}};
  assert.deepEqual(JSON.parse((await runWorkersAI(env, {message: 'Build', json: true})).text), {name: 'project'});
});

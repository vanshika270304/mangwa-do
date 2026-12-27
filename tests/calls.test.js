import test from 'node:test';
import assert from 'node:assert/strict';
import { callFor, callMom, cleanPhone } from '../lib/calls.js';

test('accepts only Indian mobile numbers', () => {
  assert.equal(cleanPhone('+91 90000 00000'), '9000000000');
  for (const bad of ['', '12345', '1800123456', '+1 415 555 0100 9']) assert.throws(() => cleanPhone(bad));
});
test('no key means no call; one call at a time; only its own pass works', async () => {
  delete process.env.HALLOO_API_KEY;
  let sent = [];
  const send = async (url, o) => { sent.push(JSON.parse(o.body)); return Response.json({ workflow_run_id: 1 }); };
  await assert.rejects(callMom('9000000000', send));
  assert.equal(sent.length, 0);
  process.env.HALLOO_API_KEY = 'test';
  await callMom('9000000000', send);
  await assert.rejects(callMom('9000000000', send), /just went out/);
  assert.equal(sent.length, 1);
  assert.ok(callFor(sent[0].initial_context.call_pass));
  assert.equal(callFor('wrong'), null);
});

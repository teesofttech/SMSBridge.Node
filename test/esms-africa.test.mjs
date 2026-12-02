import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { createEsmsAfricaProvider, createSmsClient } from '../dist/index.js';

const fixtures = JSON.parse(readFileSync(new URL('./fixtures/esms-africa.json', import.meta.url), 'utf8'));
const message = { to: '+447700900001', body: 'SMSBridge sandbox test' };

function client(fetch, options = {}) {
  return createSmsClient({
    defaultProvider: 'esms-africa',
    providers: { 'esms-africa': createEsmsAfricaProvider({ apiKey: 'esms_test_example', ...options }, fetch) },
  });
}

for (const [scenario, { httpStatus, response, result: expected }] of Object.entries(fixtures)) {
  test('matches the .NET fixture for ' + scenario, async () => {
    let requests = 0;
    const sms = client(async (url, request) => {
      requests++;
      assert.equal(url, 'https://sms.esmsafrica.io/api/messages/send');
      assert.equal(request.method, 'POST');
      assert.equal(request.redirect, 'manual');
      assert.equal(request.headers.Authorization, 'Bearer esms_test_example');
      assert.equal(request.headers['Content-Type'], 'application/json');
      assert.deepEqual(JSON.parse(request.body), { to: message.to, text: message.body });
      return Response.json(response, { status: httpStatus });
    });

    const { provider, errorMessage, isTransientFailure, ...result } = await sms.send(message);
    assert.equal(provider, 'esms-africa');
    assert.equal(isTransientFailure, httpStatus === 503);
    assert.deepEqual(result, expected);
    assert.equal(requests, 1);
    if (errorMessage) {
      assert.doesNotMatch(errorMessage, /esms_test_example|447700900001/);
    }
  });
}

test('selects a named provider and uses the per-message sender', async () => {
  const body = [];
  const first = createEsmsAfricaProvider({ apiKey: 'esms_test_first' }, async () => {
    throw new Error('The default provider should not be called.');
  });
  const second = createEsmsAfricaProvider({ apiKey: 'esms_test_second', from: 'Default' }, async (_, request) => {
    body.push(JSON.parse(request.body));
    return Response.json({ id: 'ref-1', status: 'queued' });
  });
  const sms = createSmsClient({ defaultProvider: 'first', providers: { first, second } });
  const result = await sms.send({ ...message, provider: 'SECOND', from: 'Override' });
  assert.equal(result.provider, 'second');
  assert.equal(result.status, 'Queued');
  assert.equal(body[0].sender_id, 'Override');
  await sms.send({ ...message, provider: 'second' });
  assert.equal(body[1].sender_id, 'Default');
});

test('treats a malformed success as uncertain and rate limiting as transient', async () => {
  const malformed = await client(async () => new Response('<html>')).send(message);
  assert.equal(malformed.mayHaveBeenAccepted, true);
  assert.equal(malformed.success, false);
  assert.equal(malformed.isTransientFailure, false);
  const throttled = await client(async () => new Response('', { status: 429 })).send(message);
  assert.equal(throttled.isTransientFailure, true);
  assert.equal(throttled.mayHaveBeenAccepted, false);
});

test('preserves the ID when the gateway reports a failed submission', async () => {
  const result = await client(async () => Response.json({ id: 'msg-failed', status: 'failed' })).send(message);
  assert.equal(result.providerMessageId, 'msg-failed');
  assert.equal(result.errorCode, 'gateway_rejected');
  assert.equal(result.mayHaveBeenAccepted, false);
});

test('does not follow a redirect or retry a duplicate submission', async () => {
  for (const status of [302, 409]) {
    let requests = 0;
    const result = await client(async () => {
      requests++;
      return new Response('', { status, headers: { Location: 'https://example.com/' } });
    }).send(message);
    assert.equal(result.mayHaveBeenAccepted, true);
    assert.equal(result.errorCode, String(status));
    assert.equal(requests, 1);
  }
});

test('treats a transport failure as uncertain unless DNS resolution failed', async () => {
  const networkError = new TypeError('private response');
  const result = await client(async () => { throw networkError; }).send(message);
  assert.equal(result.isTransientFailure, true);
  assert.equal(result.mayHaveBeenAccepted, true);
  assert.doesNotMatch(result.errorMessage, /private response/);

  const cause = Object.assign(new Error('DNS resolution failed'), { code: 'ENOTFOUND' });
  const dnsResult = await client(async () => { throw new TypeError('fetch failed', { cause }); }).send(message);
  assert.equal(dnsResult.isTransientFailure, true);
  assert.equal(dnsResult.mayHaveBeenAccepted, false);
});

test('maps a timeout to an uncertain result and propagates explicit cancellation', async () => {
  const transport = async (_, { signal }) => {
    await setTimeout(1000, undefined, { signal });
    return Response.json({ id: 'late', status: 'submitted' });
  };
  const timedOut = await client(transport, { timeoutMs: 5 }).send(message);
  assert.equal(timedOut.mayHaveBeenAccepted, true);
  assert.match(timedOut.errorMessage, /timed out/);

  const controller = new AbortController();
  const pending = client(transport).send(message, { signal: controller.signal });
  controller.abort(new Error('cancelled'));
  await assert.rejects(pending, /cancelled/);
});

test('validates input before starting a request', async () => {
  let requests = 0;
  const sms = client(async () => { requests++; return new Response(''); });
  await assert.rejects(sms.send({ ...message, to: '07700900001' }), /E.164/);
  await assert.rejects(sms.send({ ...message, body: ' ' }), /non-empty/);
  await assert.rejects(sms.send({ ...message, provider: 'unknown' }), /not registered/);
  assert.equal(requests, 0);
  assert.throws(() => createEsmsAfricaProvider({ apiKey: 'Bearer should-not-be-shown' }), /without the Bearer prefix/);
});

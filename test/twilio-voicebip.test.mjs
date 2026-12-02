import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createSmsClient, createTwilioProvider, createVoicebipProvider } from '../dist/index.js';

const message = { to: '+2348012345678', body: 'Hello + & £' };
const twilio = { accountSid: 'AC' + 'a'.repeat(32), authToken: 'test-token', from: '+15005550006' };
const voicebip = { apiKey: 'pk_test_example', agentId: 'test-agent', from: '+2348000001234' };
const sid = 'SM' + 'c'.repeat(32);
const fixtures = JSON.parse(readFileSync(new URL('./fixtures/voicebip.json', import.meta.url), 'utf8'));

function client(name, provider) {
  return createSmsClient({ defaultProvider: name, providers: { [name]: provider } });
}

test('Twilio posts a form with Basic auth and maps the queued response', async () => {
  const statusCallbackUrl = 'https://example.com/twilio?route=primary';
  const provider = createTwilioProvider({ ...twilio, statusCallbackUrl }, async (url, request) => {
    assert.equal(url, 'https://api.twilio.com/2010-04-01/Accounts/' + twilio.accountSid + '/Messages.json');
    assert.equal(request.method, 'POST');
    assert.equal(request.redirect, 'manual');
    assert.equal(Buffer.from(request.headers.Authorization.slice(6), 'base64').toString(),
      twilio.accountSid + ':' + twilio.authToken);
    assert.equal(request.headers['Content-Type'], 'application/x-www-form-urlencoded');
    assert.deepEqual(Object.fromEntries(request.body), {
      To: message.to, From: 'ApprovedID', Body: message.body, StatusCallback: statusCallbackUrl,
    });
    assert.match(request.body.toString(), /Body=Hello\+%2B\+%26\+%C2%A3/);
    return Response.json({ sid, status: 'queued' }, { status: 201 });
  });

  const result = await client('twilio', provider).send({ ...message, from: 'ApprovedID' });
  assert.equal(result.provider, 'twilio');
  assert.equal(result.providerMessageId, sid);
  assert.equal(result.status, 'Queued');
  assert.equal(result.success, true);
});

test('Twilio preserves numeric rejection codes without returning raw error text', async () => {
  const response = { code: 21614, message: 'Do not return this recipient: +2348012345678' };
  const provider = createTwilioProvider(twilio, async () => Response.json(response, { status: 400 }));
  const result = await client('twilio', provider).send(message);
  assert.equal(result.errorCode, '21614');
  assert.equal(result.success, false);
  assert.equal(result.mayHaveBeenAccepted, false);
  assert.doesNotMatch(result.errorMessage, /2348012345678/);
});

test('Twilio preserves failed delivery state and suppresses automatic resend', async () => {
  const provider = createTwilioProvider(twilio, async () => Response.json({
    sid, status: 'undelivered', error_code: 30003,
  }));
  const result = await client('twilio', provider).send(message);
  assert.equal(result.success, false);
  assert.equal(result.status, 'Undelivered');
  assert.equal(result.providerMessageId, sid);
  assert.equal(result.errorCode, '30003');
  assert.equal(result.isTransientFailure, true);
  assert.equal(result.mayHaveBeenAccepted, true);
});

test('Twilio maps a 429, a server error and a malformed success without retrying', async () => {
  for (const [status, body, acceptance, transient] of [
    [429, { code: 20429 }, false, true],
    [503, { code: {} }, true, true],
    [201, { status: 'queued' }, true, false],
  ]) {
    let requests = 0;
    const provider = createTwilioProvider(twilio, async () => {
      requests++;
      return Response.json(body, { status });
    });
    const result = await client('twilio', provider).send(message);
    assert.equal(result.success, false);
    assert.equal(result.mayHaveBeenAccepted, acceptance);
    assert.equal(result.isTransientFailure, transient);
    assert.equal(requests, 1);
  }
});

for (const [scenario, { httpStatus, response, result: expected }] of Object.entries(fixtures)) {
  test('Voicebip matches the .NET fixture for ' + scenario, async () => {
    let requests = 0;
    const provider = createVoicebipProvider(voicebip, async (url, request) => {
      requests++;
      assert.equal(url, 'https://api.voicebip.com/v1/messages');
      assert.equal(request.method, 'POST');
      assert.equal(request.headers.Authorization, 'Bearer pk_test_example');
      assert.equal(request.headers['Content-Type'], 'application/json');
      assert.deepEqual(JSON.parse(request.body), {
        agent_id: voicebip.agentId, channel: 'sms', from_number: voicebip.from,
        to_number: message.to, body: message.body,
      });
      return Response.json(response, { status: httpStatus });
    });
    const { provider: name, errorMessage, isTransientFailure, ...result } =
      await client('voicebip', provider).send(message);
    assert.equal(name, 'voicebip');
    assert.equal(isTransientFailure, httpStatus === 503);
    assert.deepEqual(result, expected);
    assert.equal(requests, 1);
    if (errorMessage) {
      assert.doesNotMatch(errorMessage, /pk_test_example|2348012345678/);
    }
  });
}

test('Voicebip recognises the documented HTTP 422 opt-out response', async () => {
  const provider = createVoicebipProvider(voicebip, async () => Response.json({
    error_code: 'OPT_OUT_ENFORCED',
  }, { status: 422 }));
  const result = await client('voicebip', provider).send(message);
  assert.equal(result.errorCode, 'OPT_OUT_ENFORCED');
  assert.match(result.errorMessage, /opted out/);
  assert.equal(result.mayHaveBeenAccepted, false);
});

test('Voicebip distinguishes a synchronous send from confirmed delivery', async () => {
  for (const [status, expected] of [['sent', 'Sent'], ['delivered', 'Delivered']]) {
    const provider = createVoicebipProvider(voicebip, async (_, request) => {
      assert.equal(JSON.parse(request.body).from_number, '+2348000002345');
      return Response.json({ message_id: 'vb1', status });
    });
    const result = await client('voicebip', provider).send({ ...message, from: '+2348000002345' });
    assert.equal(result.status, expected);
    assert.equal(result.providerMessageId, 'vb1');
  }
});

test('Voicebip keeps a failed acknowledgement and treats an unknown response as uncertain', async () => {
  const failed = createVoicebipProvider(voicebip, async () => Response.json({ message_id: 'vb2', status: 'failed' }));
  const result = await client('voicebip', failed).send(message);
  assert.equal(result.errorCode, 'MESSAGE_FAILED');
  assert.equal(result.providerMessageId, 'vb2');
  assert.equal(result.mayHaveBeenAccepted, true);

  const malformed = createVoicebipProvider(voicebip, async () => Response.json({ status: { unexpected: true } }));
  const unknown = await client('voicebip', malformed).send(message);
  assert.equal(unknown.success, false);
  assert.equal(unknown.mayHaveBeenAccepted, true);
});

test('rejects missing or malformed provider credentials', () => {
  assert.throws(() => createTwilioProvider({ ...twilio, accountSid: 'invalid/path' }), /Account SID/);
  assert.throws(() => createVoicebipProvider({ ...voicebip, agentId: ' ' }), /agent ID/);
});

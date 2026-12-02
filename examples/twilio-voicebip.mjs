import { createSmsClient, createTwilioProvider, createVoicebipProvider } from '../dist/index.js';

const name = process.argv[2];
const send = process.argv.includes('--send');
const to = send ? process.env.SMSBRIDGE_TEST_RECIPIENT : '+447700900001';
if (!to) {
  throw new Error('Set SMSBRIDGE_TEST_RECIPIENT to an E.164 test number.');
}

const factories = {
  twilio() {
    const accountSid = send ? process.env.TWILIO_TEST_ACCOUNT_SID : 'AC' + 'a'.repeat(32);
    const authToken = send ? process.env.TWILIO_TEST_AUTH_TOKEN : 'test-token';
    const mock = async () => Response.json({ sid: 'SM' + 'c'.repeat(32), status: 'queued' }, { status: 201 });
    return createTwilioProvider({ accountSid, authToken, from: '+15005550006' }, send ? undefined : mock);
  },

  voicebip() {
    const apiKey = send ? process.env.VOICEBIP_TEST_API_KEY : 'pk_test_example';
    const agentId = send ? process.env.VOICEBIP_TEST_AGENT_ID : 'test-agent';
    const from = send ? process.env.VOICEBIP_TEST_FROM : '+2348000001234';
    if (!apiKey?.startsWith('pk_test_') || apiKey === 'pk_test_' || !/^\+234800000[0-9]{4}$/.test(from ?? '')) {
      throw new Error('Use a Voicebip sandbox API key and an SMS-enabled +234800000xxxx test sender.');
    }
    const mock = async () => Response.json({ message_id: 'voicebip-sim-001', status: 'queued' });
    return createVoicebipProvider({ apiKey, agentId, from }, send ? undefined : mock);
  },
};
if (!Object.hasOwn(factories, name)) {
  throw new Error('Choose twilio or voicebip.');
}
const sms = createSmsClient({ defaultProvider: name, providers: { [name]: factories[name]() } });
const result = await sms.send({ to, body: 'SMSBridge sandbox test' });
console.log(send ? 'Provider test response' : 'Simulated response', result);
if (!result.success) {
  process.exitCode = 1;
}

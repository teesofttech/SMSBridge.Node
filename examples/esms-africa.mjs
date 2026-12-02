import { createEsmsAfricaProvider, createSmsClient } from '../dist/index.js';

const mock = process.argv.includes('--mock');
const apiKey = mock ? 'esms_test_example' : process.env.ESMS_AFRICA_TEST_KEY;
if (!apiKey?.startsWith('esms_test_') || apiKey === 'esms_test_') {
  throw new Error('Set ESMS_AFRICA_TEST_KEY to an eSMS Africa test key.');
}

const to = mock ? '+447700900001' : process.env.ESMS_AFRICA_TEST_RECIPIENT;
if (!to) {
  throw new Error('Set ESMS_AFRICA_TEST_RECIPIENT to an E.164 test number.');
}

const transport = mock
  ? async () => Response.json({ id: 'esms-sim-001', status: 'submitted' })
  : undefined;
const sms = createSmsClient({
  defaultProvider: 'esms-africa',
  providers: { 'esms-africa': createEsmsAfricaProvider({ apiKey }, transport) },
});

const result = await sms.send({ to, body: 'SMSBridge sandbox test' });
console.log(mock ? 'Simulated response' : 'eSMS Africa sandbox response', result);
if (!result.success) {
  process.exitCode = 1;
}

# SMSBridge for Node.js

Send SMS from a Node.js backend through a provider-agnostic API. This is the
Node.js companion to the [SMSBridge .NET SDK](https://github.com/teesofttech/SMSBridge).
The first milestone supports outbound SMS via **eSMS Africa**. The SDK uses ECMAScript
modules and provides TypeScript declarations.

## Try the example

Use Node.js 22 or later. Clone this repository and run the example with a simulated
gateway response.

```sh
npm ci
npm run example:mock
```

The simulation runs locally and needs no credentials.

## Send through the eSMS Africa sandbox

Create a test key in the eSMS Africa dashboard. The sandbox simulates delivery without
sending a real message or charging your wallet. Supply the test key and a test recipient
in E.164 format through the server environment. The example rejects live keys.

```sh
export ESMS_AFRICA_TEST_KEY=esms_test_REPLACE_ME
export ESMS_AFRICA_TEST_RECIPIENT=+447700900001
npm run example:sandbox
```

Choose a test number accepted by the provider. Keep keys in your server environment or
secret store. See the [eSMS Africa send API](https://docs.esmsafrica.io/docs/api-reference/sms/send)
for test-key and sender rules.

## Use the SDK

Build from source with `npm run build`, then import the client and adapter in your Node.js app.

```js
import { createEsmsAfricaProvider, createSmsClient } from './dist/index.js';

const sms = createSmsClient({
  defaultProvider: 'esms-africa',
  providers: {
    'esms-africa': createEsmsAfricaProvider({
      apiKey: process.env.ESMS_AFRICA_TEST_KEY,
    }),
  },
});

const result = await sms.send({
  to: '+447700900001',
  body: 'SMSBridge sandbox test',
});

console.log(result);
```

A provider registration can set a default `from` sender. Use `message.from` to override
the sender or `message.provider` to select a different registered account for one send.
Provider names are case-insensitive. Pass { `signal` } as the second argument to cancel a
send. Requests time out after 30 seconds by default.

`Accepted` and `Queued` describe submission. Check delivery separately in the provider's
dashboard. If `mayHaveBeenAccepted` is true, check the provider's records before resending.
The SDK makes one attempt for each send call.

## Development

```sh
npm test
npm pack --dry-run
```

The accepted, rejected and uncertain response fixtures come from the
[SMSBridge v0.10.0 playground](https://github.com/teesofttech/SMSBridge/blob/v0.10.0/docs/assets/playground/scenarios.json).
The first npm release will also cover Twilio and Voicebip.

# SMSBridge for Node.js

Send SMS from a Node.js backend through a provider-agnostic API. This is the
Node.js companion to the [SMSBridge .NET SDK](https://github.com/teesofttech/SMSBridge).
The SDK sends outbound SMS via **eSMS Africa**, **Twilio** and **Voicebip**. It uses
ECMAScript modules and provides TypeScript declarations.

## Try the example

Use Node.js 22 or later. Clone this repository and run the example with a simulated
gateway response.

```sh
npm ci
npm run example:mock       # eSMS Africa
npm run example:twilio
npm run example:voicebip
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

## Try Voicebip with a test key

Create a sandbox agent and assign an SMS-enabled number from the provider's test pool.
Replace the placeholders with your own sandbox values. The example requires a `pk_test_`
key and an SMS-enabled sender from the `+234800000xxxx` test pool.

```sh
export VOICEBIP_TEST_API_KEY=pk_test_REPLACE_ME
export VOICEBIP_TEST_AGENT_ID=YOUR_SANDBOX_AGENT_ID
export VOICEBIP_TEST_FROM=+2348000001234
export SMSBRIDGE_TEST_RECIPIENT=+2348012345678
npm run example:voicebip -- --send
```

[Voicebip sandbox mode](https://docs.voicebip.com/reference/sandbox-mode)

## Try Twilio with existing test credentials

The mock example works without a Twilio account. If you already have Twilio's legacy
test Account SID and Auth Token, use them with the `--send` flag. The example uses
Twilio's documented test sender. Twilio's new console does not issue those legacy
credentials.

```sh
export TWILIO_TEST_ACCOUNT_SID=YOUR_TEST_ACCOUNT_SID
export TWILIO_TEST_AUTH_TOKEN=YOUR_TEST_AUTH_TOKEN
export SMSBRIDGE_TEST_RECIPIENT=+447700900001
npm run example:twilio -- --send
```

[Twilio test credentials](https://www.twilio.com/docs/iam/test-credentials)

## Use the SDK

In a Node.js 22 or later app, install the SDK from npm.

```sh
npm install @teesofttech/smsbridge
```

Import the client and adapter from an ECMAScript module.

```js
import { createEsmsAfricaProvider, createSmsClient } from '@teesofttech/smsbridge';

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
Provider names are case-insensitive. Pass `{ signal }` as the second argument to cancel a
send. Requests time out after 30 seconds by default.

`Accepted`, `Queued` and `Sent` describe submission or dispatch. Check delivery separately
in the provider's dashboard. The Twilio adapter accepts an optional `statusCallbackUrl` for
delivery updates. Handle and verify callbacks in your application. If `mayHaveBeenAccepted` is true, check the provider's records before resending.
The SDK makes one attempt for each send call.

## Development

```sh
npm test
npm pack --dry-run
```

The eSMS Africa and Voicebip fixtures for accepted, rejected and uncertain responses come from the
[SMSBridge v0.10.0 playground](https://github.com/teesofttech/SMSBridge/blob/v0.10.0/docs/assets/playground/scenarios.json).
Twilio request and response tests follow the [Twilio Messages API](https://www.twilio.com/docs/messaging/api/message-resource).

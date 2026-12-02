import type { SmsMessage, SmsProvider, SmsSendOptions, SmsSendResult } from './types.js';

export { createEsmsAfricaProvider } from './providers/esms-africa.js';
export type { EsmsAfricaOptions } from './providers/esms-africa.js';
export { createTwilioProvider } from './providers/twilio.js';
export type { TwilioOptions } from './providers/twilio.js';
export { createVoicebipProvider } from './providers/voicebip.js';
export type { VoicebipOptions } from './providers/voicebip.js';

export type { SmsDeliveryStatus, SmsMessage, SmsProvider, SmsProviderResult, SmsSendOptions, SmsSendResult } from './types.js';

export interface SmsClientOptions {
  defaultProvider: string;
  providers: Readonly<Record<string, SmsProvider>>;
}

export function createSmsClient(options: SmsClientOptions) {
  const providers = new Map<string, { name: string; adapter: SmsProvider }>();
  for (const [name, adapter] of Object.entries(options.providers)) {
    const key = name.toLowerCase();
    if (!name.trim() || providers.has(key)) {
      throw new Error('SMS provider names must be non-empty and unique.');
    }
    providers.set(key, { name, adapter });
  }

  const defaultProvider = providers.get(options.defaultProvider.toLowerCase());
  if (!defaultProvider) {
    throw new Error('The default SMS provider must be registered.');
  }

  return {
    async send(message: SmsMessage, { signal }: SmsSendOptions = {}): Promise<SmsSendResult> {
      signal?.throwIfAborted();
      if (typeof message.to !== 'string' || !/^\+[1-9]\d{1,14}$/.test(message.to) || message.to !== message.to.trim()) {
        throw new TypeError('Enter an E.164 recipient, such as +447700900001.');
      }
      if (typeof message.body !== 'string' || !message.body.trim()) {
        throw new TypeError('Enter a non-empty SMS message.');
      }

      const provider = message.provider === undefined
        ? defaultProvider
        : providers.get(message.provider.toLowerCase());
      if (!provider) {
        throw new Error('The requested SMS provider is not registered.');
      }

      const result = await provider.adapter.send(message, { signal });
      return { ...result, provider: provider.name };
    },
  };
}

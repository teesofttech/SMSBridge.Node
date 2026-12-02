import type { SmsProvider, SmsProviderResult } from '../types.js';
import { createHttpSender, failure, field, httpFailure, identifier, invalidAcknowledgement, success } from './http.js';

const sendUrl = 'https://sms.esmsafrica.io/api/messages/send';
const refusals = new Set(['recipient_opted_out', 'sender_not_approved', 'sender_id_required']);

export interface EsmsAfricaOptions {
  apiKey: string;
  from?: string;
  timeoutMs?: number;
}

export function createEsmsAfricaProvider(
  { apiKey, from, timeoutMs = 30_000 }: EsmsAfricaOptions,
  fetch: typeof globalThis.fetch = globalThis.fetch,
): SmsProvider {
  if (!apiKey || /[^\x21-\x7e]/.test(apiKey)) {
    throw new TypeError('Supply an eSMS Africa API key without the Bearer prefix.');
  }
  const submit = createHttpSender('eSMS Africa', fetch, timeoutMs);
  return {
    send(message, { signal } = {}) {
      const sender = message.from?.trim() ? message.from : from;
      const payload = { to: message.to, text: message.body, ...(sender?.trim() && { sender_id: sender }) };
      return submit(sendUrl, {
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer ' + apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      }, signal, mapResponse);
    },
  };
}

function mapResponse(status: number, body: unknown): SmsProviderResult {
  if (status >= 200 && status < 300) {
    const providerMessageId = identifier(field(body, 'id'));
    const acknowledgement = field(body, 'status');
    if (acknowledgement === 'failed') {
      return failure('eSMS Africa rejected the SMS.', { errorCode: 'gateway_rejected', providerMessageId });
    }
    if (providerMessageId !== null && (acknowledgement === 'submitted' || acknowledgement === 'queued')) {
      return success(acknowledgement === 'submitted' ? 'Accepted' : 'Queued', providerMessageId);
    }
    return invalidAcknowledgement('eSMS Africa');
  }

  const code = field(field(body, 'error'), 'code');
  if (status === 403 && typeof code === 'string' && refusals.has(code)) {
    return failure('eSMS Africa refused the SMS request.', { errorCode: code });
  }

  return httpFailure('eSMS Africa', status);
}

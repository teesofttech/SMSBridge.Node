import type { SmsDeliveryStatus, SmsProvider, SmsProviderResult } from '../types.js';
import { createHttpSender, failure, field, httpFailure, invalidAcknowledgement, success } from './http.js';

export interface VoicebipOptions {
  apiKey: string;
  agentId: string;
  from: string;
  timeoutMs?: number;
}

const statuses = new Map<string, SmsDeliveryStatus>([
  ['queued', 'Queued'],
  ['sent', 'Sent'],
  ['delivered', 'Delivered'],
  ['read', 'Delivered'],
]);
const errorCodes = new Set([
  'UNAUTHENTICATED', 'PERMISSION_DENIED', 'INVALID_ARGUMENT', 'NOT_FOUND', 'RATE_LIMITED',
  'QUOTA_EXCEEDED', 'WORKSPACE_BLOCKED', 'INSUFFICIENT_BALANCE', 'WORKSPACE_NOT_FOUND',
  'CHANNEL_MISMATCH', 'MESSAGE_FAILED', 'OPT_OUT_ENFORCED', 'UNAVAILABLE', 'INTERNAL',
]);

export function createVoicebipProvider(
  { apiKey, agentId, from, timeoutMs }: VoicebipOptions,
  fetch: typeof globalThis.fetch = globalThis.fetch,
): SmsProvider {
  if (!apiKey || /[^\x21-\x7e]/.test(apiKey) || !agentId?.trim() || !from?.trim()) {
    throw new TypeError('Supply a Voicebip API key without the Bearer prefix, agent ID and SMS-enabled sender.');
  }
  const submit = createHttpSender('Voicebip', fetch, timeoutMs);
  return {
    send(message, { signal } = {}) {
      return submit('https://api.voicebip.com/v1/messages', {
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer ' + apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          agent_id: agentId,
          channel: 'sms',
          from_number: message.from?.trim() ? message.from : from,
          to_number: message.to,
          body: message.body,
        }),
      }, signal, mapResponse);
    },
  };
}

function mapResponse(status: number, body: unknown): SmsProviderResult {
  if (status < 200 || status >= 300) {
    const code = field(body, 'error_code');
    if ((status === 403 || status === 422) && code === 'OPT_OUT_ENFORCED') {
      return failure('The recipient has opted out of Voicebip SMS.', { errorCode: code });
    }
    return httpFailure('Voicebip', status, typeof code === 'string' && errorCodes.has(code) ? code : String(status));
  }

  const id = field(body, 'message_id');
  const providerMessageId = typeof id === 'string' && id.trim() ? id : null;
  const reportedStatus = field(body, 'status');
  if (reportedStatus === 'failed') {
    return failure('Voicebip reported an SMS failure.', {
      providerMessageId,
      errorCode: 'MESSAGE_FAILED',
      mayHaveBeenAccepted: true,
    });
  }
  const deliveryStatus = typeof reportedStatus === 'string' ? statuses.get(reportedStatus) : undefined;
  return deliveryStatus ? success(deliveryStatus, providerMessageId) : invalidAcknowledgement('Voicebip');
}

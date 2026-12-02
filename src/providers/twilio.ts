import { Buffer } from 'node:buffer';
import type { SmsDeliveryStatus, SmsProvider, SmsProviderResult } from '../types.js';
import { createHttpSender, failure, field, httpFailure, identifier, invalidAcknowledgement, success } from './http.js';

export interface TwilioOptions {
  accountSid: string;
  authToken: string;
  from: string;
  statusCallbackUrl?: string;
  timeoutMs?: number;
}

const statuses = new Map<string, SmsDeliveryStatus>([
  ['accepted', 'Accepted'],
  ['queued', 'Queued'],
  ['sending', 'Sent'],
  ['sent', 'Sent'],
  ['delivered', 'Delivered'],
  ['undelivered', 'Undelivered'],
  ['failed', 'Failed'],
  ['canceled', 'Failed'],
]);

export function createTwilioProvider(
  { accountSid, authToken, from, statusCallbackUrl, timeoutMs }: TwilioOptions,
  fetch: typeof globalThis.fetch = globalThis.fetch,
): SmsProvider {
  if (!/^AC[0-9a-fA-F]{32}$/.test(accountSid) || accountSid.length !== 34 || !authToken || /[^\x21-\x7e]/.test(authToken) || !from?.trim()) {
    throw new TypeError('Supply a Twilio Account SID, Auth Token and sender.');
  }
  const submit = createHttpSender('Twilio', fetch, timeoutMs);
  const url = 'https://api.twilio.com/2010-04-01/Accounts/' + accountSid + '/Messages.json';
  const authorization = 'Basic ' + Buffer.from(accountSid + ':' + authToken).toString('base64');

  return {
    send(message, { signal } = {}) {
      const body = new URLSearchParams({ To: message.to, From: message.from?.trim() ? message.from : from, Body: message.body });
      if (statusCallbackUrl?.trim()) {
        body.set('StatusCallback', statusCallbackUrl);
      }
      return submit(url, {
        headers: {
          Accept: 'application/json',
          Authorization: authorization,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
      }, signal, mapResponse);
    },
  };
}

function mapResponse(status: number, body: unknown): SmsProviderResult {
  if (status < 200 || status >= 300) {
    return httpFailure('Twilio', status, numericErrorCode(field(body, 'code')) ?? String(status));
  }

  const reportedStatus = field(body, 'status');
  if (typeof reportedStatus !== 'string' || !reportedStatus.trim()) {
    return invalidAcknowledgement('Twilio');
  }

  const sid = field(body, 'sid');
  const providerMessageId = typeof sid === 'string' && sid.trim() ? sid : null;
  const deliveryStatus = statuses.get(reportedStatus.toLowerCase()) ?? 'Unknown';
  if (deliveryStatus === 'Failed' || deliveryStatus === 'Undelivered') {
    const errorCode = numericErrorCode(field(body, 'error_code'));
    return failure('Twilio reported an SMS failure.', {
      status: deliveryStatus,
      providerMessageId,
      errorCode,
      isTransientFailure: errorCode === '30001' || errorCode === '30003',
      mayHaveBeenAccepted: true,
    });
  }
  return providerMessageId === null
    ? invalidAcknowledgement('Twilio')
    : success(deliveryStatus, providerMessageId);
}

function numericErrorCode(value: unknown): string | null {
  const code = identifier(value);
  return code && /^[0-9]+$/.test(code) ? code : null;
}

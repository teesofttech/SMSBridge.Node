import type { SmsProvider, SmsProviderResult } from '../types.js';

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
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    throw new RangeError('timeoutMs must be a positive integer within the Node.js timer range.');
  }

  return {
    async send(message, { signal } = {}) {
      signal?.throwIfAborted();
      const sender = message.from?.trim() ? message.from : from;
      const payload = { to: message.to, text: message.body, ...(sender?.trim() && { sender_id: sender }) };
      const timeout = AbortSignal.timeout(timeoutMs);

      let response: Response;
      let body: string;
      try {
        response = await fetch(sendUrl, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            Authorization: 'Bearer ' + apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          redirect: 'manual',
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        body = await response.text();
      } catch (error) {
        signal?.throwIfAborted();
        return failure(timeout.aborted ? 'eSMS Africa request timed out.' : 'eSMS Africa request failed.', {
          isTransientFailure: true,
          mayHaveBeenAccepted: !confirmedDnsFailure(error),
        });
      }

      return mapResponse(response.status, readJson(body));
    },
  };
}

function mapResponse(status: number, body: unknown): SmsProviderResult {
  if (status >= 200 && status < 300) {
    const id = field(body, 'id');
    const providerMessageId = typeof id === 'string' && id.trim()
      ? id
      : typeof id === 'number' && Number.isSafeInteger(id) ? String(id) : null;
    const acknowledgement = field(body, 'status');
    if (acknowledgement === 'failed') {
      return failure('eSMS Africa rejected the SMS.', { errorCode: 'gateway_rejected', providerMessageId });
    }
    if (providerMessageId !== null && (acknowledgement === 'submitted' || acknowledgement === 'queued')) {
      return {
        success: true,
        status: acknowledgement === 'submitted' ? 'Accepted' : 'Queued',
        providerMessageId,
        errorCode: null,
        errorMessage: null,
        isTransientFailure: false,
        mayHaveBeenAccepted: false,
      };
    }
    return failure('eSMS Africa returned an unexpected acknowledgement.', { mayHaveBeenAccepted: true });
  }

  const code = field(field(body, 'error'), 'code');
  if (status === 403 && typeof code === 'string' && refusals.has(code)) {
    return failure('eSMS Africa refused the SMS request.', { errorCode: code });
  }

  const transient = status === 408 || status === 429 || status >= 500;
  const uncertain = status === 408 || status === 409 || status >= 500 || (status >= 300 && status < 400);
  return failure('eSMS Africa returned HTTP ' + status + '.', {
    errorCode: String(status),
    isTransientFailure: transient,
    mayHaveBeenAccepted: uncertain,
  });
}

function failure(
  errorMessage: string,
  overrides: Partial<Pick<SmsProviderResult, 'errorCode' | 'providerMessageId' | 'isTransientFailure' | 'mayHaveBeenAccepted'>> = {},
): SmsProviderResult {
  return {
    success: false,
    status: 'Failed',
    providerMessageId: null,
    errorCode: null,
    errorMessage,
    isTransientFailure: false,
    mayHaveBeenAccepted: false,
    ...overrides,
  };
}

function readJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

function field(value: unknown, name: string): unknown {
  return value !== null && typeof value === 'object' && Object.hasOwn(value, name)
    ? (value as Record<string, unknown>)[name]
    : undefined;
}

function confirmedDnsFailure(error: unknown): boolean {
  const code = field(field(error, 'cause'), 'code');
  return code === 'ENOTFOUND' || code === 'EAI_AGAIN';
}

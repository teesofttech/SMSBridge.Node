import type { SmsDeliveryStatus, SmsProviderResult } from '../types.js';

export function createHttpSender(provider: string, fetch: typeof globalThis.fetch, timeoutMs = 30_000) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    throw new RangeError('timeoutMs must be a positive integer within the Node.js timer range.');
  }

  return async (
    url: string,
    request: Pick<RequestInit, 'headers' | 'body'>,
    signal: AbortSignal | undefined,
    mapResponse: (status: number, body: unknown) => SmsProviderResult,
  ): Promise<SmsProviderResult> => {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(timeoutMs);
    let response: Response;
    let body: string;
    try {
      response = await fetch(url, {
        ...request,
        method: 'POST',
        redirect: 'manual',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      body = await response.text();
    } catch (error) {
      signal?.throwIfAborted();
      const code = field(field(error, 'cause'), 'code');
      const dnsFailure = code === 'ENOTFOUND' || code === 'EAI_AGAIN';
      return failure(timeout.aborted ? provider + ' request timed out.' : provider + ' request failed.', {
        isTransientFailure: true,
        mayHaveBeenAccepted: !dnsFailure,
      });
    }
    return mapResponse(response.status, readJson(body));
  };
}

export function success(status: SmsDeliveryStatus, providerMessageId: string | null): SmsProviderResult {
  return {
    success: true,
    status,
    providerMessageId,
    errorCode: null,
    errorMessage: null,
    isTransientFailure: false,
    mayHaveBeenAccepted: false,
  };
}

export function failure(
  errorMessage: string,
  overrides: Partial<Omit<SmsProviderResult, 'success' | 'errorMessage'>> = {},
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

export function httpFailure(provider: string, status: number, errorCode = String(status)): SmsProviderResult {
  const transient = status === 408 || status === 429 || status >= 500;
  const uncertain = status === 408 || status === 409 || status >= 500 || (status >= 300 && status < 400);
  return failure(provider + ' returned HTTP ' + status + '.', {
    errorCode,
    isTransientFailure: transient,
    mayHaveBeenAccepted: uncertain,
  });
}

export function invalidAcknowledgement(provider: string): SmsProviderResult {
  return failure(provider + ' returned an unexpected acknowledgement.', { mayHaveBeenAccepted: true });
}

function readJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

export function field(value: unknown, name: string): unknown {
  return value !== null && typeof value === 'object' && Object.hasOwn(value, name)
    ? (value as Record<string, unknown>)[name]
    : undefined;
}

export function identifier(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  return typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : null;
}

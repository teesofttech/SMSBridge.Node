export interface SmsMessage {
  to: string;
  body: string;
  from?: string;
  provider?: string;
}

export interface SmsSendOptions {
  signal?: AbortSignal;
}

export type SmsDeliveryStatus = 'Accepted' | 'Queued' | 'Sent' | 'Delivered' | 'Failed' | 'Undelivered' | 'Unknown';

export interface SmsProviderResult {
  success: boolean;
  status: SmsDeliveryStatus;
  providerMessageId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  isTransientFailure: boolean;
  mayHaveBeenAccepted: boolean;
}

export interface SmsSendResult extends SmsProviderResult {
  provider: string;
}

export interface SmsProvider {
  send(message: SmsMessage, options?: SmsSendOptions): Promise<SmsProviderResult>;
}

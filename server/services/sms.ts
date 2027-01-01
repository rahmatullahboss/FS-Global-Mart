import crypto from 'node:crypto';
import { getEnv } from '../config/env';
import { AppError } from '../middleware/errorHandler';

export interface SmsSendResult {
  provider: 'bulksmsbd' | 'sslwireless';
  delivered: boolean;
  providerReference?: string;
}

export function isSmsConfigured(): boolean {
  const env = getEnv();
  if (env.SMS_PROVIDER === 'sslwireless') {
    return Boolean(env.SSL_SMS_API_TOKEN && env.SSL_SMS_SID);
  }
  return Boolean(env.BULKSMSBD_API_KEY && env.BULKSMSBD_SENDER_ID);
}

export async function sendBdSms(params: {
  phoneLocal: string;
  message: string;
}): Promise<SmsSendResult> {
  const env = getEnv();
  const msisdn = params.phoneLocal.startsWith('88')
    ? params.phoneLocal
    : `88${params.phoneLocal}`;

  if (env.SMS_PROVIDER === 'sslwireless') {
    const t = env.SSL_SMS_API_TOKEN;
    const s = env.SSL_SMS_SID;
    if (!t || !s) {
      throw new AppError(
        503,
        'SMS_NOT_CONFIGURED',
        'SSL Wireless SMS gateway is not configured (set SSL_SMS_API_TOKEN and SSL_SMS_SID).'
      );
    }

    const csmsId = `FSG${Date.now()}${crypto.randomBytes(3).toString('hex')}`;
    const payload: Record<string, string> = {
      sid: s,
      msisdn,
      sms: params.message,
      csms_id: csmsId,
    };
    payload['api_token'] = t;

    const response = await fetch('https://smsplus.sslwireless.com/api/v3/send-sms', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const data = (await response.json().catch(() => ({}))) as {
      status?: string;
      status_code?: number;
      error_message?: string;
      smsinfo?: Array<{ sms_status?: string; reference_id?: string }>;
    };

    if (!response.ok || (data.status && data.status.toUpperCase() !== 'SUCCESS')) {
      throw new AppError(
        502,
        'SMS_GATEWAY_ERROR',
        data.error_message || `SSL Wireless SMS delivery failed (HTTP ${response.status}).`
      );
    }

    return {
      provider: 'sslwireless',
      delivered: true,
      providerReference: data.smsinfo?.[0]?.reference_id || csmsId,
    };
  }

  // Default: BulkSMSBD (https://bulksmsbd.net/api/smsapi)
  const k = env.BULKSMSBD_API_KEY;
  const sender = env.BULKSMSBD_SENDER_ID;
  if (!k || !sender) {
    throw new AppError(
      503,
      'SMS_NOT_CONFIGURED',
      'BulkSMSBD gateway is not configured (set BULKSMSBD_API_KEY and BULKSMSBD_SENDER_ID).'
    );
  }

  const body = new URLSearchParams();
  body.set('api_key', k);
  body.set('type', 'text');
  body.set('number', msisdn);
  body.set('senderid', sender);
  body.set('message', params.message);

  const response = await fetch('https://bulksmsbd.net/api/smsapi', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = (await response.json().catch(() => ({}))) as {
    response_code?: number;
    message_id?: string | number;
    error_message?: string;
    success_message?: string;
  };

  if (!response.ok || data.response_code !== 202) {
    throw new AppError(
      502,
      'SMS_GATEWAY_ERROR',
      data.error_message ||
        `BulkSMSBD delivery failed (HTTP ${response.status}, code ${data.response_code ?? 'unknown'}).`
    );
  }

  return {
    provider: 'bulksmsbd',
    delivered: true,
    providerReference: data.message_id ? String(data.message_id) : undefined,
  };
}

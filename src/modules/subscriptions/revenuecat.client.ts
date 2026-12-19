import { Injectable } from '@nestjs/common';
import { ApiError } from '../../common/http';
import { environment } from '../../config/environment';
import { verifyWebhookAuthorization } from './subscription.policy';

const REVENUECAT_API_BASE = 'https://api.revenuecat.com/v1';
const REQUEST_TIMEOUT_MS = 8_000;

@Injectable()
export class RevenueCatClient {
  isApiConfigured(): boolean {
    return environment().REVENUECAT_SECRET_API_KEY.trim().length > 0;
  }

  isWebhookConfigured(): boolean {
    return environment().REVENUECAT_WEBHOOK_AUTH.trim().length > 0;
  }

  verifyWebhookAuth(authorizationHeader: string | undefined): void {
    const secret = environment().REVENUECAT_WEBHOOK_AUTH.trim();
    if (!secret) {
      throw new ApiError('REVENUECAT_NOT_CONFIGURED', 503);
    }
    if (!verifyWebhookAuthorization(authorizationHeader, secret)) {
      throw new ApiError('INVALID_WEBHOOK_SIGNATURE', 401);
    }
  }

  async fetchSubscriber(appUserId: string): Promise<unknown> {
    const apiKey = environment().REVENUECAT_SECRET_API_KEY.trim();
    if (!apiKey) {
      throw new ApiError('REVENUECAT_NOT_CONFIGURED', 503);
    }

    let response: Response;
    try {
      response = await fetch(
        `${REVENUECAT_API_BASE}/subscribers/${encodeURIComponent(appUserId)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        },
      );
    } catch {
      throw new ApiError('REVENUECAT_SYNC_FAILED', 503);
    }

    if (response.status === 404) {
      return { subscriber: { entitlements: {}, subscriptions: {} } };
    }

    if (!response.ok) {
      throw new ApiError('REVENUECAT_SYNC_FAILED', 503);
    }

    try {
      return await response.json();
    } catch {
      throw new ApiError('REVENUECAT_SYNC_FAILED', 503);
    }
  }
}

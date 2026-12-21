import { describe, expect, it } from 'vitest';
import {
  evaluateSubscriptionAccess,
  managementUrlForStore,
  normalizeStore,
  parseRevenueCatSubscriber,
  parseRevenueCatWebhookEvent,
  UserSubscriptionRow,
  verifyWebhookAuthorization,
} from '../../src/modules/subscriptions/subscription.policy';

const BASE_CONFIG = {
  entitlementId: 'premium',
  monthlyProductId: 'motion_premium_monthly',
  trialDays: 7,
};

function makeRow(
  overrides: Partial<UserSubscriptionRow> = {},
): UserSubscriptionRow {
  return {
    user_id: '00000000-0000-4000-8000-000000000001',
    status: 'TRIALING',
    provider: 'APP_TRIAL',
    entitlement_id: 'premium',
    product_id: null,
    store: null,
    store_original_transaction_id: null,
    trial_started_at: '2026-12-01T12:00:00.000Z',
    trial_ends_at: '2026-12-08T12:00:00.000Z',
    trial_reminder_sent_at: null,
    current_period_starts_at: null,
    current_period_ends_at: null,
    grace_period_ends_at: null,
    will_renew: false,
    canceled_at: null,
    billing_issue_detected_at: null,
    last_synced_at: null,
    ...overrides,
  };
}

describe('Subscription policy & RevenueCat parsing', () => {
  it('returns trial-eligible NONE state when user has no subscription record yet', () => {
    const summary = evaluateSubscriptionAccess(
      null,
      new Date('2026-12-05T12:00:00.000Z'),
      BASE_CONFIG,
    );
    expect(summary).toMatchObject({
      status: 'NONE',
      hasAccess: false,
      isTrial: false,
      isPremium: false,
      trialEligible: true,
      trialUsed: false,
      daysRemaining: 0,
      plan: {
        name: 'Motion Premium Monthly',
        entitlementId: 'premium',
        productId: 'motion_premium_monthly',
        billingPeriod: 'MONTHLY',
        trialDays: 7,
      },
    });
  });

  it('grants access during active 7-day trial and expires automatically once trial_ends_at passes', () => {
    const row = makeRow();

    const active = evaluateSubscriptionAccess(
      row,
      new Date('2026-12-05T12:00:00.000Z'),
      BASE_CONFIG,
    );
    expect(active.status).toBe('TRIALING');
    expect(active.hasAccess).toBe(true);
    expect(active.isTrial).toBe(true);
    expect(active.isPremium).toBe(false);
    expect(active.trialUsed).toBe(true);
    expect(active.trialEligible).toBe(false);
    expect(active.daysRemaining).toBe(3);

    const expired = evaluateSubscriptionAccess(
      row,
      new Date('2026-12-08T12:00:01.000Z'),
      BASE_CONFIG,
    );
    expect(expired.status).toBe('EXPIRED');
    expect(expired.hasAccess).toBe(false);
    expect(expired.isTrial).toBe(false);
    expect(expired.trialUsed).toBe(true);
    expect(expired.trialEligible).toBe(false);
    expect(expired.daysRemaining).toBe(0);
  });

  it('handles ACTIVE monthly Premium, GRACE_PERIOD, canceled-but-active, and REVOKED states accurately', () => {
    const now = new Date('2026-12-20T12:00:00.000Z');

    const activePaid = evaluateSubscriptionAccess(
      makeRow({
        status: 'ACTIVE',
        provider: 'REVENUECAT',
        product_id: 'motion_premium_monthly',
        store: 'APP_STORE',
        current_period_starts_at: '2026-12-10T12:00:00.000Z',
        current_period_ends_at: '2027-01-10T12:00:00.000Z',
        will_renew: true,
      }),
      now,
      BASE_CONFIG,
    );
    expect(activePaid).toMatchObject({
      status: 'ACTIVE',
      hasAccess: true,
      isPremium: true,
      isTrial: false,
      willRenew: true,
      daysRemaining: 21,
      managementUrl: 'https://apps.apple.com/account/subscriptions',
    });

    const grace = evaluateSubscriptionAccess(
      makeRow({
        status: 'GRACE_PERIOD',
        provider: 'REVENUECAT',
        store: 'PLAY_STORE',
        current_period_ends_at: '2026-12-19T12:00:00.000Z',
        grace_period_ends_at: '2026-12-24T12:00:00.000Z',
        billing_issue_detected_at: '2026-12-19T12:05:00.000Z',
        will_renew: true,
      }),
      now,
      BASE_CONFIG,
    );
    expect(grace).toMatchObject({
      status: 'GRACE_PERIOD',
      hasAccess: true,
      isPremium: true,
      billingIssue: true,
      daysRemaining: 4,
      managementUrl: 'https://play.google.com/store/account/subscriptions',
    });

    const revoked = evaluateSubscriptionAccess(
      makeRow({
        status: 'REVOKED',
        provider: 'REVENUECAT',
        current_period_ends_at: '2027-01-10T12:00:00.000Z',
        canceled_at: '2026-12-15T12:00:00.000Z',
      }),
      now,
      BASE_CONFIG,
    );
    expect(revoked.status).toBe('REVOKED');
    expect(revoked.hasAccess).toBe(false);
    expect(revoked.daysRemaining).toBe(0);
  });

  it('parses RevenueCat REST API v1 subscriber payload for active, refunded, and missing entitlements', () => {
    const now = new Date('2026-12-20T12:00:00.000Z');
    const parsedActive = parseRevenueCatSubscriber(
      {
        subscriber: {
          entitlements: {
            premium: {
              expires_date: '2027-01-20T12:00:00Z',
              product_identifier: 'motion_premium_monthly',
              purchase_date: '2026-12-20T12:00:00Z',
            },
          },
          subscriptions: {
            motion_premium_monthly: {
              expires_date: '2027-01-20T12:00:00Z',
              purchase_date: '2026-12-20T12:00:00Z',
              store: 'play_store',
              store_transaction_id: 'GPA.3333-4444-5555-66666',
              unsubscribe_detected_at: null,
              billing_issues_detected_at: null,
              refunded_at: null,
            },
          },
        },
      },
      'premium',
      now,
    );
    expect(parsedActive).toMatchObject({
      found: true,
      status: 'ACTIVE',
      productId: 'motion_premium_monthly',
      store: 'PLAY_STORE',
      storeOriginalTransactionId: 'GPA.3333-4444-5555-66666',
      willRenew: true,
    });

    const parsedRefund = parseRevenueCatSubscriber(
      {
        subscriber: {
          entitlements: {
            premium: {
              expires_date: '2027-01-20T12:00:00Z',
              product_identifier: 'motion_premium_monthly',
              purchase_date: '2026-12-20T12:00:00Z',
            },
          },
          subscriptions: {
            motion_premium_monthly: {
              store: 'app_store',
              refunded_at: '2026-12-21T00:00:00Z',
            },
          },
        },
      },
      'premium',
      now,
    );
    expect(parsedRefund.status).toBe('REVOKED');
    expect(parsedRefund.willRenew).toBe(false);

    const parsedMissing = parseRevenueCatSubscriber(
      { subscriber: { entitlements: {}, subscriptions: {} } },
      'premium',
      now,
    );
    expect(parsedMissing.found).toBe(false);
  });

  it('parses RevenueCat webhooks and validates Authorization headers in constant time', () => {
    expect(verifyWebhookAuthorization('Bearer secret-123', 'secret-123')).toBe(
      true,
    );
    expect(verifyWebhookAuthorization('secret-123', 'secret-123')).toBe(true);
    expect(verifyWebhookAuthorization('Bearer wrong', 'secret-123')).toBe(
      false,
    );
    expect(verifyWebhookAuthorization(undefined, 'secret-123')).toBe(false);
    expect(verifyWebhookAuthorization('Bearer secret-123', '')).toBe(false);

    const ev = parseRevenueCatWebhookEvent(
      {
        api_version: '1.0',
        event: {
          id: 'evt_1',
          type: 'initial_purchase',
          app_user_id: '00000000-0000-4000-8000-000000000001',
          product_id: 'motion_premium_monthly',
          entitlement_ids: ['premium'],
          store: 'APP_STORE',
          purchased_at_ms: 1797681600000,
          expiration_at_ms: 1800360000000,
        },
      },
      'premium',
    );
    expect(ev).not.toBeNull();
    expect(ev?.type).toBe('INITIAL_PURCHASE');
    expect(ev?.store).toBe('APP_STORE');
    expect(ev?.matchesConfiguredEntitlement).toBe(true);

    expect(normalizeStore('google_play')).toBe('PLAY_STORE');
    expect(managementUrlForStore('APP_STORE')).toContain('apple.com');
    expect(managementUrlForStore('PLAY_STORE')).toContain('google.com');
    expect(managementUrlForStore(null)).toBeNull();
  });

  it('hardens entitlement matching, re-subscription after refund, trialEligible, and enforcementEnabled=false', () => {
    const now = new Date('2026-12-20T12:00:00.000Z');

    // Empty entitlement_ids on an unrelated product must NOT grant premium access
    const unmapped = parseRevenueCatWebhookEvent(
      {
        api_version: '1.0',
        event: {
          id: 'evt_unmapped',
          type: 'INITIAL_PURCHASE',
          app_user_id: '00000000-0000-4000-8000-000000000001',
          product_id: 'unrelated_one_time_pack',
          entitlement_ids: [],
          aliases: null,
          transferred_from: null,
          transferred_to: null,
          new_product_id: null,
        },
      },
      'premium',
      'motion_premium_monthly',
    );
    expect(unmapped).not.toBeNull();
    expect(unmapped?.matchesConfiguredEntitlement).toBe(false);

    // Re-subscription with a newer purchase_date than a historical refunded_at stays ACTIVE
    const resubscribed = parseRevenueCatSubscriber(
      {
        subscriber: {
          entitlements: {
            premium: {
              expires_date: '2027-01-20T12:00:00Z',
              product_identifier: 'motion_premium_monthly',
              purchase_date: '2026-12-20T10:00:00Z',
            },
          },
          subscriptions: {
            motion_premium_monthly: {
              expires_date: '2027-01-20T12:00:00Z',
              purchase_date: '2026-12-20T10:00:00Z',
              refunded_at: '2026-11-05T10:00:00Z',
              store: 'app_store',
            },
          },
        },
      },
      'premium',
      now,
    );
    expect(resubscribed.status).toBe('ACTIVE');
    expect(resubscribed.willRenew).toBe(true);

    // Former expired paid subscriber without trial_started_at is NOT trialEligible
    const expiredPaid = evaluateSubscriptionAccess(
      makeRow({
        status: 'EXPIRED',
        provider: 'REVENUECAT',
        trial_started_at: null,
        trial_ends_at: null,
        current_period_ends_at: '2026-12-10T00:00:00.000Z',
      }),
      now,
      BASE_CONFIG,
    );
    expect(expiredPaid.trialEligible).toBe(false);
    expect(expiredPaid.hasAccess).toBe(false);

    // When enforcement is disabled, hasAccess is true and enforcementEnabled is false
    const unenforced = evaluateSubscriptionAccess(
      makeRow({
        status: 'EXPIRED',
        provider: 'APP_TRIAL',
        trial_ends_at: '2026-12-10T00:00:00.000Z',
      }),
      now,
      { ...BASE_CONFIG, enforcementEnabled: false },
    );
    expect(unenforced.enforcementEnabled).toBe(false);
    expect(unenforced.hasAccess).toBe(true);
  });
});

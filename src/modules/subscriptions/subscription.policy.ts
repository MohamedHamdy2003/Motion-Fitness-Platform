import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export const SUBSCRIPTION_STATUSES = [
  'NONE',
  'TRIALING',
  'ACTIVE',
  'GRACE_PERIOD',
  'EXPIRED',
  'REVOKED',
] as const;

export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export type SubscriptionProvider = 'NONE' | 'APP_TRIAL' | 'REVENUECAT';

export const SUBSCRIPTION_STORES = [
  'APP_STORE',
  'PLAY_STORE',
  'STRIPE',
  'PROMOTIONAL',
  'UNKNOWN',
] as const;

export type SubscriptionStore = (typeof SUBSCRIPTION_STORES)[number];

export interface UserSubscriptionRow {
  user_id: string;
  status: SubscriptionStatus;
  provider: SubscriptionProvider;
  entitlement_id: string;
  product_id: string | null;
  store: SubscriptionStore | null;
  store_original_transaction_id: string | null;
  trial_started_at: string | Date | null;
  trial_ends_at: string | Date | null;
  trial_reminder_sent_at: string | Date | null;
  current_period_starts_at: string | Date | null;
  current_period_ends_at: string | Date | null;
  grace_period_ends_at: string | Date | null;
  will_renew: boolean;
  canceled_at: string | Date | null;
  billing_issue_detected_at: string | Date | null;
  last_synced_at: string | Date | null;
  last_event_occurred_at?: string | Date | null;
}

export interface SubscriptionPlanConfig {
  entitlementId: string;
  monthlyProductId: string;
  trialDays: number;
  enforcementEnabled?: boolean;
}

export interface SubscriptionSummary {
  status: SubscriptionStatus;
  enforcementEnabled: boolean;
  hasAccess: boolean;
  isTrial: boolean;
  isPremium: boolean;
  trialEligible: boolean;
  trialUsed: boolean;
  provider: SubscriptionProvider;
  plan: {
    name: string;
    entitlementId: string;
    productId: string;
    billingPeriod: 'MONTHLY';
    trialDays: number;
  };
  store: SubscriptionStore | null;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  currentPeriodStartsAt: string | null;
  currentPeriodEndsAt: string | null;
  gracePeriodEndsAt: string | null;
  expiresAt: string | null;
  daysRemaining: number;
  willRenew: boolean;
  canceledAt: string | null;
  billingIssue: boolean;
  managementUrl: string | null;
  lastSyncedAt: string | null;
}

export interface RevenueCatParsedSubscriber {
  found: boolean;
  status: SubscriptionStatus;
  entitlementId: string;
  productId: string | null;
  store: SubscriptionStore | null;
  storeOriginalTransactionId: string | null;
  currentPeriodStartsAt: Date | null;
  currentPeriodEndsAt: Date | null;
  gracePeriodEndsAt: Date | null;
  willRenew: boolean;
  canceledAt: Date | null;
  billingIssueDetectedAt: Date | null;
}

export interface RevenueCatParsedWebhookEvent {
  id: string;
  type: string;
  appUserId: string | null;
  originalAppUserId: string | null;
  aliases: string[];
  transferredFrom: string[];
  transferredTo: string[];
  productId: string | null;
  newProductId: string | null;
  entitlementIds: string[];
  store: SubscriptionStore | null;
  purchasedAt: Date | null;
  expirationAt: Date | null;
  gracePeriodExpirationAt: Date | null;
  occurredAt: Date;
  originalTransactionId: string | null;
  transactionId: string | null;
  cancelReason: string | null;
  matchesConfiguredEntitlement: boolean;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DAY_MS = 86_400_000;

export function isUuidString(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function toDateOrNull(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function normalizeStore(raw: unknown): SubscriptionStore | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const upper = raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (upper === 'APP_STORE' || upper === 'MAC_APP_STORE' || upper === 'APPLE') {
    return 'APP_STORE';
  }
  if (upper === 'PLAY_STORE' || upper === 'GOOGLE_PLAY' || upper === 'GOOGLE') {
    return 'PLAY_STORE';
  }
  if (upper === 'STRIPE') return 'STRIPE';
  if (upper === 'PROMOTIONAL') return 'PROMOTIONAL';
  return 'UNKNOWN';
}

export function managementUrlForStore(
  store: SubscriptionStore | null,
): string | null {
  if (store === 'APP_STORE') {
    return 'https://apps.apple.com/account/subscriptions';
  }
  if (store === 'PLAY_STORE') {
    return 'https://play.google.com/store/account/subscriptions';
  }
  return null;
}

export function verifyWebhookAuthorization(
  receivedHeader: string | undefined,
  expectedSecret: string,
): boolean {
  const secret = expectedSecret.trim();
  if (!secret || typeof receivedHeader !== 'string') return false;
  const raw = receivedHeader.trim();
  if (!raw) return false;

  const candidate = raw.toLowerCase().startsWith('bearer ')
    ? raw.slice(7).trim()
    : raw;
  if (!candidate) return false;

  const expectedDigest = createHash('sha256').update(secret, 'utf8').digest();
  const actualDigest = createHash('sha256').update(candidate, 'utf8').digest();
  return timingSafeEqual(expectedDigest, actualDigest);
}

export function evaluateSubscriptionAccess(
  row: UserSubscriptionRow | null,
  now: Date,
  config: SubscriptionPlanConfig,
): SubscriptionSummary {
  const basePlan = {
    name: 'Motion Premium Monthly',
    entitlementId: row?.entitlement_id || config.entitlementId,
    productId: row?.product_id || config.monthlyProductId,
    billingPeriod: 'MONTHLY' as const,
    trialDays: config.trialDays,
  };

  const enforcementEnabled = config.enforcementEnabled ?? true;

  if (!row) {
    return {
      status: 'NONE',
      enforcementEnabled,
      hasAccess: !enforcementEnabled,
      isTrial: false,
      isPremium: false,
      trialEligible: config.trialDays > 0,
      trialUsed: false,
      provider: 'NONE',
      plan: basePlan,
      store: null,
      trialStartedAt: null,
      trialEndsAt: null,
      currentPeriodStartsAt: null,
      currentPeriodEndsAt: null,
      gracePeriodEndsAt: null,
      expiresAt: null,
      daysRemaining: 0,
      willRenew: false,
      canceledAt: null,
      billingIssue: false,
      managementUrl: null,
      lastSyncedAt: null,
    };
  }

  const nowMs = now.getTime();
  const trialStartedAt = toDateOrNull(row.trial_started_at);
  const trialEndsAt = toDateOrNull(row.trial_ends_at);
  const periodStartsAt = toDateOrNull(row.current_period_starts_at);
  const periodEndsAt = toDateOrNull(row.current_period_ends_at);
  const graceEndsAt = toDateOrNull(row.grace_period_ends_at);
  const canceledAt = toDateOrNull(row.canceled_at);
  const billingIssueAt = toDateOrNull(row.billing_issue_detected_at);
  const lastSyncedAt = toDateOrNull(row.last_synced_at);

  const trialUsed = Boolean(trialStartedAt);
  let effectiveStatus: SubscriptionStatus = row.status;
  let activeExpiry: Date | null = null;

  if (row.status === 'REVOKED') {
    effectiveStatus = 'REVOKED';
    activeExpiry = null;
  } else if (row.status === 'ACTIVE') {
    if (!periodEndsAt || periodEndsAt.getTime() > nowMs) {
      effectiveStatus = 'ACTIVE';
      activeExpiry = periodEndsAt;
    } else if (graceEndsAt && graceEndsAt.getTime() > nowMs) {
      effectiveStatus = 'GRACE_PERIOD';
      activeExpiry = graceEndsAt;
    } else if (trialEndsAt && trialEndsAt.getTime() > nowMs) {
      effectiveStatus = 'TRIALING';
      activeExpiry = trialEndsAt;
    } else {
      effectiveStatus = 'EXPIRED';
      activeExpiry = periodEndsAt;
    }
  } else if (row.status === 'GRACE_PERIOD') {
    if (graceEndsAt && graceEndsAt.getTime() > nowMs) {
      effectiveStatus = 'GRACE_PERIOD';
      activeExpiry = graceEndsAt;
    } else if (periodEndsAt && periodEndsAt.getTime() > nowMs) {
      effectiveStatus = 'ACTIVE';
      activeExpiry = periodEndsAt;
    } else {
      effectiveStatus = 'EXPIRED';
      activeExpiry = graceEndsAt ?? periodEndsAt;
    }
  } else if (row.status === 'TRIALING') {
    if (trialEndsAt && trialEndsAt.getTime() > nowMs) {
      effectiveStatus = 'TRIALING';
      activeExpiry = trialEndsAt;
    } else {
      effectiveStatus = 'EXPIRED';
      activeExpiry = trialEndsAt;
    }
  } else if (row.status === 'EXPIRED') {
    effectiveStatus = 'EXPIRED';
    activeExpiry = periodEndsAt ?? graceEndsAt ?? trialEndsAt;
  } else {
    effectiveStatus = 'NONE';
    activeExpiry = null;
  }

  const isTrial = effectiveStatus === 'TRIALING';
  const isPremium =
    effectiveStatus === 'ACTIVE' || effectiveStatus === 'GRACE_PERIOD';
  const hasEntitlementAccess = isTrial || isPremium;
  const hasAccess = !enforcementEnabled || hasEntitlementAccess;

  const daysRemaining =
    hasEntitlementAccess && activeExpiry
      ? Math.max(1, Math.ceil((activeExpiry.getTime() - nowMs) / DAY_MS))
      : 0;

  const billingIssue =
    effectiveStatus === 'GRACE_PERIOD' ||
    (effectiveStatus === 'ACTIVE' && Boolean(billingIssueAt));

  return {
    status: effectiveStatus,
    enforcementEnabled,
    hasAccess,
    isTrial,
    isPremium,
    trialEligible:
      !trialUsed &&
      !isPremium &&
      row.provider === 'NONE' &&
      row.status === 'NONE' &&
      config.trialDays > 0,
    trialUsed,
    provider: row.provider,
    plan: basePlan,
    store: row.store,
    trialStartedAt: trialStartedAt?.toISOString() ?? null,
    trialEndsAt: trialEndsAt?.toISOString() ?? null,
    currentPeriodStartsAt: periodStartsAt?.toISOString() ?? null,
    currentPeriodEndsAt: periodEndsAt?.toISOString() ?? null,
    gracePeriodEndsAt: graceEndsAt?.toISOString() ?? null,
    expiresAt: activeExpiry?.toISOString() ?? null,
    daysRemaining,
    willRenew:
      hasEntitlementAccess && isPremium ? Boolean(row.will_renew) : false,
    canceledAt: canceledAt?.toISOString() ?? null,
    billingIssue,
    managementUrl: managementUrlForStore(row.store),
    lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
  };
}

export function parseRevenueCatSubscriber(
  payload: unknown,
  entitlementId: string,
  now = new Date(),
): RevenueCatParsedSubscriber {
  const root =
    payload && typeof payload === 'object'
      ? (payload as Record<string, unknown>)
      : {};
  const subscriber =
    root.subscriber && typeof root.subscriber === 'object'
      ? (root.subscriber as Record<string, unknown>)
      : {};
  const entitlements =
    subscriber.entitlements && typeof subscriber.entitlements === 'object'
      ? (subscriber.entitlements as Record<string, Record<string, unknown>>)
      : {};
  const subscriptions =
    subscriber.subscriptions && typeof subscriber.subscriptions === 'object'
      ? (subscriber.subscriptions as Record<string, Record<string, unknown>>)
      : {};

  const ent = entitlements[entitlementId];
  if (!ent || typeof ent !== 'object') {
    return {
      found: false,
      status: 'NONE',
      entitlementId,
      productId: null,
      store: null,
      storeOriginalTransactionId: null,
      currentPeriodStartsAt: null,
      currentPeriodEndsAt: null,
      gracePeriodEndsAt: null,
      willRenew: false,
      canceledAt: null,
      billingIssueDetectedAt: null,
    };
  }

  const productId =
    typeof ent.product_identifier === 'string' && ent.product_identifier.trim()
      ? ent.product_identifier.trim()
      : null;
  const sub =
    productId &&
    subscriptions[productId] &&
    typeof subscriptions[productId] === 'object'
      ? subscriptions[productId]
      : null;

  const purchaseDate =
    toDateOrNull(sub?.purchase_date) ?? toDateOrNull(ent.purchase_date);
  const expiresDate =
    toDateOrNull(ent.expires_date) ?? toDateOrNull(sub?.expires_date);
  const graceExpiresDate =
    toDateOrNull(ent.grace_period_expires_date) ??
    toDateOrNull(sub?.grace_period_expires_date);
  const unsubscribeDetectedAt = toDateOrNull(sub?.unsubscribe_detected_at);
  const billingIssueDetectedAt = toDateOrNull(sub?.billing_issues_detected_at);
  const refundedAt = toDateOrNull(sub?.refunded_at);
  const store = normalizeStore(sub?.store);
  const storeTx =
    typeof sub?.store_transaction_id === 'string' &&
    sub.store_transaction_id.trim()
      ? sub.store_transaction_id.trim()
      : typeof sub?.original_purchase_date === 'string' && productId
        ? `${productId}:${sub.original_purchase_date}`
        : null;

  const nowMs = now.getTime();
  let status: SubscriptionStatus;
  let willRenew = false;
  const isRefundCurrent =
    Boolean(refundedAt) &&
    (!purchaseDate || refundedAt!.getTime() >= purchaseDate.getTime());

  if (isRefundCurrent) {
    status = 'REVOKED';
    willRenew = false;
  } else if (expiresDate && expiresDate.getTime() > nowMs) {
    status = 'ACTIVE';
    willRenew = !unsubscribeDetectedAt;
  } else if (graceExpiresDate && graceExpiresDate.getTime() > nowMs) {
    status = 'GRACE_PERIOD';
    willRenew = !unsubscribeDetectedAt;
  } else if (expiresDate === null && purchaseDate) {
    status = 'ACTIVE';
    willRenew = false;
  } else {
    status = 'EXPIRED';
    willRenew = false;
  }

  return {
    found: true,
    status,
    entitlementId,
    productId,
    store,
    storeOriginalTransactionId: storeTx,
    currentPeriodStartsAt: purchaseDate,
    currentPeriodEndsAt: isRefundCurrent ? refundedAt : expiresDate,
    gracePeriodEndsAt: graceExpiresDate,
    willRenew,
    canceledAt: isRefundCurrent ? refundedAt : unsubscribeDetectedAt,
    billingIssueDetectedAt,
  };
}

const revenueCatWebhookSchema = z.object({
  api_version: z.string().optional(),
  event: z.object({
    id: z.string().trim().min(1).max(200),
    type: z.string().trim().min(1).max(80),
    app_user_id: z.string().nullable().optional(),
    original_app_user_id: z.string().nullable().optional(),
    aliases: z.array(z.string()).nullable().optional(),
    transferred_from: z.array(z.string()).nullable().optional(),
    transferred_to: z.array(z.string()).nullable().optional(),
    product_id: z.string().nullable().optional(),
    new_product_id: z.string().nullable().optional(),
    entitlement_id: z.string().nullable().optional(),
    entitlement_ids: z.array(z.string()).nullable().optional(),
    store: z.string().nullable().optional(),
    purchased_at_ms: z.number().nullable().optional(),
    expiration_at_ms: z.number().nullable().optional(),
    grace_period_expiration_at_ms: z.number().nullable().optional(),
    event_timestamp_ms: z.number().nullable().optional(),
    original_transaction_id: z.string().nullable().optional(),
    transaction_id: z.string().nullable().optional(),
    cancel_reason: z.string().nullable().optional(),
  }),
});

export function parseRevenueCatWebhookEvent(
  body: unknown,
  configuredEntitlementId: string,
  configuredMonthlyProductId?: string,
): RevenueCatParsedWebhookEvent | null {
  const parsed = revenueCatWebhookSchema.safeParse(body);
  if (!parsed.success) return null;
  const ev = parsed.data.event;

  const entitlementIds = Array.from(
    new Set(
      [
        ...(Array.isArray(ev.entitlement_ids) ? ev.entitlement_ids : []),
        ...(ev.entitlement_id ? [ev.entitlement_id] : []),
      ]
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  );

  const productId = ev.product_id?.trim() || null;
  const newProductId = ev.new_product_id?.trim() || null;
  const matchesConfiguredEntitlement =
    entitlementIds.includes(configuredEntitlementId) ||
    (entitlementIds.length === 0 &&
      Boolean(configuredMonthlyProductId) &&
      (productId === configuredMonthlyProductId ||
        newProductId === configuredMonthlyProductId));

  return {
    id: ev.id,
    type: ev.type.toUpperCase(),
    appUserId: ev.app_user_id?.trim() || null,
    originalAppUserId: ev.original_app_user_id?.trim() || null,
    aliases: (ev.aliases ?? []).map((v) => v.trim()).filter(Boolean),
    transferredFrom: (ev.transferred_from ?? [])
      .map((v) => v.trim())
      .filter(Boolean),
    transferredTo: (ev.transferred_to ?? [])
      .map((v) => v.trim())
      .filter(Boolean),
    productId,
    newProductId,
    entitlementIds,
    store: normalizeStore(ev.store),
    purchasedAt: toDateOrNull(ev.purchased_at_ms),
    expirationAt: toDateOrNull(ev.expiration_at_ms),
    gracePeriodExpirationAt: toDateOrNull(ev.grace_period_expiration_at_ms),
    occurredAt: toDateOrNull(ev.event_timestamp_ms) ?? new Date(),
    originalTransactionId: ev.original_transaction_id?.trim() || null,
    transactionId: ev.transaction_id?.trim() || null,
    cancelReason: ev.cancel_reason?.trim().toUpperCase() || null,
    matchesConfiguredEntitlement,
  };
}

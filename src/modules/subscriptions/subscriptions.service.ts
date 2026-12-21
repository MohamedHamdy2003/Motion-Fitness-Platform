import { Inject, Injectable, Optional } from '@nestjs/common';
import { createHmac, randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { ApiError } from '../../common/http';
import { environment } from '../../config/environment';
import { query } from '../../infrastructure/database/query';
import { AdminEventsService } from '../../infrastructure/realtime/admin-events.service';
import {
  PushNotificationPayload,
  PushNotificationService,
} from '../notifications/push-notification.service';
import { RevenueCatClient } from './revenuecat.client';
import {
  evaluateSubscriptionAccess,
  isUuidString,
  parseRevenueCatSubscriber,
  parseRevenueCatWebhookEvent,
  RevenueCatParsedSubscriber,
  RevenueCatParsedWebhookEvent,
  SubscriptionPlanConfig,
  SubscriptionStore,
  SubscriptionSummary,
  UserSubscriptionRow,
} from './subscription.policy';

@Injectable()
export class SubscriptionsService {
  constructor(
    @Inject(DataSource) private readonly db: DataSource,
    @Inject(RevenueCatClient) private readonly revenueCat: RevenueCatClient,
    @Optional()
    @Inject(PushNotificationService)
    private readonly push?: PushNotificationService,
    @Optional()
    @Inject(AdminEventsService)
    private readonly adminEvents?: AdminEventsService,
  ) {}

  private planConfig(): SubscriptionPlanConfig {
    const env = environment();
    return {
      entitlementId: env.REVENUECAT_ENTITLEMENT_ID.trim() || 'premium',
      monthlyProductId:
        env.REVENUECAT_MONTHLY_PRODUCT_ID.trim() || 'motion_premium_monthly',
      trialDays: env.SUBSCRIPTION_TRIAL_DAYS,
      enforcementEnabled: env.SUBSCRIPTION_ENFORCEMENT_ENABLED === 'true',
    };
  }

  private trialIdentityHash(
    kind: 'EMAIL' | 'GOOGLE' | 'APPLE',
    value: string,
  ): string {
    return createHmac('sha256', environment().JWT_SECRET)
      .update(`motion:trial-grant:v1:${kind}:${value.trim().toLowerCase()}`)
      .digest('hex');
  }

  private async collectUserTrialIdentityHashes(
    runner: DataSource | EntityManager,
    userId: string,
  ): Promise<Array<{ hash: string; kind: 'EMAIL' | 'GOOGLE' | 'APPLE' }>> {
    const [user] = (await query(
      runner,
      `SELECT email_normalized FROM users WHERE id = $1`,
      [userId],
    )) as Array<{ email_normalized: string | null }>;
    const identities = (await query(
      runner,
      `SELECT provider, provider_subject
       FROM auth_identities
       WHERE user_id = $1 AND provider IN ('GOOGLE', 'APPLE')`,
      [userId],
    )) as Array<{ provider: 'GOOGLE' | 'APPLE'; provider_subject: string }>;

    const result: Array<{ hash: string; kind: 'EMAIL' | 'GOOGLE' | 'APPLE' }> =
      [];
    if (user?.email_normalized) {
      result.push({
        kind: 'EMAIL',
        hash: this.trialIdentityHash('EMAIL', user.email_normalized),
      });
    }
    for (const ident of identities) {
      if (ident.provider_subject) {
        result.push({
          kind: ident.provider,
          hash: this.trialIdentityHash(ident.provider, ident.provider_subject),
        });
      }
    }
    return result;
  }

  private async findPriorTrialGrant(
    runner: DataSource | EntityManager,
    userId: string,
  ): Promise<Date | null> {
    const hashes = await this.collectUserTrialIdentityHashes(runner, userId);
    if (hashes.length === 0) return null;
    const [existingGrant] = (await query(
      runner,
      `SELECT granted_at
       FROM trial_grants
       WHERE identity_hash = ANY($1::text[])
       ORDER BY granted_at ASC
       LIMIT 1`,
      [hashes.map((h) => h.hash)],
    )) as Array<{ granted_at: string | Date }>;
    return existingGrant?.granted_at
      ? new Date(existingGrant.granted_at)
      : null;
  }

  async recordTrialGrantsForUser(
    manager: EntityManager,
    userId: string,
  ): Promise<void> {
    const row = await this.readRow(manager, userId);
    if (!row?.trial_started_at) return;
    const hashes = await this.collectUserTrialIdentityHashes(manager, userId);
    if (hashes.length === 0) return;
    await query(
      manager,
      `INSERT INTO trial_grants (identity_hash, kind, granted_at)
       SELECT h, k, $3
       FROM unnest($1::text[], $2::text[]) AS t(h, k)
       ON CONFLICT (identity_hash) DO NOTHING`,
      [
        hashes.map((h) => h.hash),
        hashes.map((h) => h.kind),
        new Date(row.trial_started_at),
      ],
    );
  }

  private async readRow(
    runner: DataSource | EntityManager,
    userId: string,
  ): Promise<UserSubscriptionRow | null> {
    const [row] = (await query(
      runner,
      `SELECT user_id, status, provider, entitlement_id, product_id, store,
              store_original_transaction_id, trial_started_at, trial_ends_at,
              trial_reminder_sent_at, current_period_starts_at,
              current_period_ends_at, grace_period_ends_at, will_renew,
              canceled_at, billing_issue_detected_at, last_synced_at,
              last_event_occurred_at
       FROM user_subscriptions
       WHERE user_id = $1`,
      [userId],
    )) as UserSubscriptionRow[];
    return row ?? null;
  }

  async startAppTrialIfEligible(
    manager: EntityManager,
    userId: string,
  ): Promise<boolean> {
    const config = this.planConfig();
    if (config.trialDays <= 0) return false;

    const [adminRole] = await query(
      manager,
      `SELECT 1 FROM user_roles WHERE user_id = $1 AND role_code = 'ADMIN' LIMIT 1`,
      [userId],
    );
    if (adminRole) return false;

    const priorGrant = await this.findPriorTrialGrant(manager, userId);
    if (priorGrant) {
      await query(
        manager,
        `INSERT INTO user_subscriptions (
           user_id, status, provider, entitlement_id,
           trial_started_at, trial_ends_at, trial_reminder_sent_at,
           created_at, updated_at
         )
         VALUES ($1, 'EXPIRED', 'APP_TRIAL', $2, $3, $3, now(), now(), now())
         ON CONFLICT (user_id) DO NOTHING`,
        [userId, config.entitlementId, priorGrant],
      );
      return false;
    }

    const [inserted] = await query(
      manager,
      `INSERT INTO user_subscriptions (
         user_id, status, provider, entitlement_id,
         trial_started_at, trial_ends_at, created_at, updated_at
       )
       VALUES (
         $1, 'TRIALING', 'APP_TRIAL', $2,
         now(), now() + ($3 * interval '1 day'), now(), now()
       )
       ON CONFLICT (user_id) DO UPDATE SET
         status = 'TRIALING',
         provider = 'APP_TRIAL',
         entitlement_id = EXCLUDED.entitlement_id,
         trial_started_at = EXCLUDED.trial_started_at,
         trial_ends_at = EXCLUDED.trial_ends_at,
         updated_at = now()
       WHERE user_subscriptions.status = 'NONE'
         AND user_subscriptions.provider = 'NONE'
         AND user_subscriptions.trial_started_at IS NULL
       RETURNING user_id, trial_started_at, trial_ends_at`,
      [userId, config.entitlementId, config.trialDays],
    );
    if (!inserted) return false;

    const hashes = await this.collectUserTrialIdentityHashes(manager, userId);
    if (hashes.length > 0) {
      await query(
        manager,
        `INSERT INTO trial_grants (identity_hash, kind, granted_at)
         SELECT h, k, $3
         FROM unnest($1::text[], $2::text[]) AS t(h, k)
         ON CONFLICT (identity_hash) DO NOTHING`,
        [
          hashes.map((h) => h.hash),
          hashes.map((h) => h.kind),
          inserted.trial_started_at,
        ],
      );
    }

    await query(
      manager,
      `INSERT INTO subscription_events (
         id, provider, external_event_id, user_id, event_type, payload
       )
       VALUES ($1, 'APP_TRIAL', $2, $3, 'APP_TRIAL_STARTED', $4::jsonb)
       ON CONFLICT (external_event_id) DO NOTHING`,
      [
        randomUUID(),
        `app_trial:${userId}`,
        userId,
        JSON.stringify({
          trialDays: config.trialDays,
          trialEndsAt: inserted.trial_ends_at,
        }),
      ],
    );
    return true;
  }

  async getSummary(
    userId: string,
    manager?: EntityManager,
  ): Promise<SubscriptionSummary> {
    const runner = manager ?? this.db;
    const config = this.planConfig();
    const row = await this.readRow(runner, userId);
    const summary = evaluateSubscriptionAccess(row, new Date(), config);
    if (!row && summary.trialEligible) {
      const priorGrant = await this.findPriorTrialGrant(runner, userId);
      if (priorGrant) {
        return {
          ...summary,
          trialEligible: false,
          trialUsed: true,
        };
      }
    }
    return summary;
  }

  async isActivePaidSubscription(
    userId: string,
    manager?: EntityManager,
  ): Promise<{
    hasPaidStoreSubscription: boolean;
    store: SubscriptionStore | null;
  }> {
    const summary = await this.getSummary(userId, manager);
    return {
      hasPaidStoreSubscription:
        summary.isPremium && summary.provider === 'REVENUECAT',
      store: summary.store,
    };
  }

  async isAdminUser(
    userId: string,
    runner: DataSource | EntityManager = this.db,
  ): Promise<boolean> {
    const [adminRole] = await query(
      runner,
      `SELECT 1 FROM user_roles WHERE user_id = $1 AND role_code = 'ADMIN' LIMIT 1`,
      [userId],
    );
    return Boolean(adminRole);
  }

  async assertHasAccess(userId: string): Promise<SubscriptionSummary> {
    const summary = await this.getSummary(userId);
    if (environment().SUBSCRIPTION_ENFORCEMENT_ENABLED !== 'true') {
      return summary;
    }
    if (summary.hasAccess) return summary;
    if (await this.isAdminUser(userId)) return summary;

    throw new ApiError('SUBSCRIPTION_REQUIRED', 402, undefined, summary);
  }

  // Allows first-time (NONE) users to complete initial onboarding/matching, while
  // blocking expired or revoked accounts from burning paid AI or changing programs.
  async assertActiveOrInitialAccess(
    userId: string,
    manager?: EntityManager,
  ): Promise<SubscriptionSummary> {
    const summary = await this.getSummary(userId, manager);
    if (environment().SUBSCRIPTION_ENFORCEMENT_ENABLED !== 'true') {
      return summary;
    }
    if (summary.hasAccess || summary.status === 'NONE') return summary;
    if (await this.isAdminUser(userId, manager ?? this.db)) return summary;

    throw new ApiError('SUBSCRIPTION_REQUIRED', 402, undefined, summary);
  }

  async syncFromRevenueCat(userId: string): Promise<SubscriptionSummary> {
    const config = this.planConfig();
    const fetchedAt = new Date();
    const rawSubscriber = await this.revenueCat.fetchSubscriber(userId);
    const parsed = parseRevenueCatSubscriber(
      rawSubscriber,
      config.entitlementId,
      new Date(),
    );

    let pendingPush: PushNotificationPayload | null = null;
    let stateChanged = false;
    const summary = await this.db.transaction(async (manager) => {
      const [user] = await query(
        manager,
        `SELECT u.id, p.locale
         FROM users u
         LEFT JOIN user_profiles p ON p.user_id = u.id
         WHERE u.id = $1 AND u.status = 'ACTIVE'
         FOR UPDATE OF u`,
        [userId],
      );
      if (!user) throw new ApiError('ACCOUNT_UNAVAILABLE', 403);

      const existing = await this.readRow(manager, userId);

      // Avoid overwriting a newer webhook state committed while fetchSubscriber was in flight.
      if (
        existing?.last_event_occurred_at &&
        new Date(existing.last_event_occurred_at).getTime() >
          fetchedAt.getTime()
      ) {
        return this.getSummary(userId, manager);
      }

      const wasPremium = existing
        ? evaluateSubscriptionAccess(existing, new Date(), config).isPremium
        : false;

      if (!parsed.found) {
        if (existing) {
          if (
            existing.provider === 'REVENUECAT' &&
            (existing.status === 'ACTIVE' || existing.status === 'GRACE_PERIOD')
          ) {
            stateChanged = true;
            await query(
              manager,
              `UPDATE user_subscriptions
               SET status = 'EXPIRED',
                   will_renew = false,
                   grace_period_ends_at = NULL,
                   current_period_ends_at = LEAST(COALESCE(current_period_ends_at, now()), now()),
                   last_synced_at = now(),
                   updated_at = now()
               WHERE user_id = $1`,
              [userId],
            );
          } else {
            await query(
              manager,
              `UPDATE user_subscriptions
               SET last_synced_at = now(), updated_at = now()
               WHERE user_id = $1`,
              [userId],
            );
          }
        }
        return this.getSummary(userId, manager);
      }

      // Preserve an active 7-day App Trial cleanly without polluting it with expired store data.
      const keepActiveTrial =
        existing?.status === 'TRIALING' &&
        existing.trial_ends_at &&
        new Date(existing.trial_ends_at).getTime() > Date.now() &&
        (parsed.status === 'EXPIRED' || parsed.status === 'REVOKED');

      if (keepActiveTrial) {
        await query(
          manager,
          `UPDATE user_subscriptions
           SET last_synced_at = now(), updated_at = now()
           WHERE user_id = $1`,
          [userId],
        );
        return this.getSummary(userId, manager);
      }

      stateChanged = this.didParsedStateChange(existing, parsed);
      await this.upsertFromParsedSubscriber(manager, userId, parsed);

      if (stateChanged) {
        await query(
          manager,
          `INSERT INTO subscription_events (
             id, provider, external_event_id, user_id, event_type,
             product_id, store, store_transaction_id, payload
           )
           VALUES ($1, 'REVENUECAT', $2, $3, 'CLIENT_SYNC', $4, $5, $6, $7::jsonb)`,
          [
            randomUUID(),
            `sync:${userId}:${randomUUID()}`,
            userId,
            parsed.productId,
            parsed.store,
            parsed.storeOriginalTransactionId,
            JSON.stringify({
              status: parsed.status,
              willRenew: parsed.willRenew,
              currentPeriodEndsAt:
                parsed.currentPeriodEndsAt?.toISOString() ?? null,
            }),
          ],
        );
      }

      const updatedSummary = await this.getSummary(userId, manager);
      if (!wasPremium && updatedSummary.isPremium) {
        pendingPush = await this.insertSubscriptionNotification(
          manager,
          userId,
          user.locale,
          'SUBSCRIPTION_ACTIVATED',
          {
            productId: updatedSummary.plan.productId,
            expiresAt: updatedSummary.expiresAt,
          },
        );
      }
      return updatedSummary;
    });

    if (pendingPush) {
      this.push?.dispatchAsync(userId, pendingPush);
    }
    if (stateChanged) {
      this.adminEvents?.emit(['users', 'analytics']);
    }
    return summary;
  }

  async handleRevenueCatWebhook(
    authorizationHeader: string | undefined,
    rawBody: unknown,
  ): Promise<{
    ok: true;
    deduplicated?: boolean;
    ignored?: boolean;
    reason?: string;
    eventId: string;
    eventType: string;
  }> {
    this.revenueCat.verifyWebhookAuth(authorizationHeader);
    const config = this.planConfig();
    const event = parseRevenueCatWebhookEvent(
      rawBody,
      config.entitlementId,
      config.monthlyProductId,
    );
    if (!event) {
      throw new ApiError(
        'VALIDATION_ERROR',
        400,
        'Invalid RevenueCat webhook event payload.',
      );
    }

    // For TRANSFER events lacking inline expiration, prefetch recipient subscriber state
    // BEFORE committing deduplication so transient RevenueCat 5xx errors return 503 for retry.
    const prefetchedRecipients = new Map<string, RevenueCatParsedSubscriber>();
    if (
      event.type === 'TRANSFER' &&
      (!event.expirationAt || event.expirationAt.getTime() <= Date.now()) &&
      this.revenueCat.isApiConfigured()
    ) {
      const toIds = Array.from(
        new Set(event.transferredTo.filter(isUuidString)),
      );
      for (const recipientId of toIds) {
        const rawSub = await this.revenueCat.fetchSubscriber(recipientId);
        prefetchedRecipients.set(
          recipientId,
          parseRevenueCatSubscriber(rawSub, config.entitlementId, new Date()),
        );
      }
    }

    const pushesToSend: Array<{
      userId: string;
      notification: PushNotificationPayload;
    }> = [];

    const outcome = await this.db.transaction(async (manager) => {
      const targetUser = await this.resolveWebhookUser(manager, event);

      const [insertedEvent] = await query(
        manager,
        `INSERT INTO subscription_events (
           id, provider, external_event_id, user_id, event_type,
           product_id, store, store_transaction_id, payload, occurred_at
         )
         VALUES ($1, 'REVENUECAT', $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
         ON CONFLICT (external_event_id) DO NOTHING
         RETURNING id`,
        [
          randomUUID(),
          event.id,
          targetUser?.id ?? null,
          event.type,
          event.newProductId ?? event.productId,
          event.store,
          event.originalTransactionId ?? event.transactionId,
          JSON.stringify({
            type: event.type,
            entitlementIds: event.entitlementIds,
            productId: event.productId,
            newProductId: event.newProductId,
            store: event.store,
            cancelReason: event.cancelReason,
            expirationAt: event.expirationAt?.toISOString() ?? null,
            ...(event.type === 'TRANSFER'
              ? {
                  transferredFrom: event.transferredFrom,
                  transferredTo: event.transferredTo,
                }
              : {}),
          }),
          event.occurredAt,
        ],
      );

      if (!insertedEvent) {
        return {
          ok: true as const,
          deduplicated: true,
          eventId: event.id,
          eventType: event.type,
        };
      }

      if (event.type === 'TEST') {
        return {
          ok: true as const,
          eventId: event.id,
          eventType: event.type,
        };
      }

      if (event.type === 'TRANSFER') {
        const fromIds = Array.from(
          new Set(event.transferredFrom.filter(isUuidString)),
        );
        const toIds = Array.from(
          new Set(event.transferredTo.filter(isUuidString)),
        );
        const toIdSet = new Set(toIds);
        const allIds = Array.from(new Set([...fromIds, ...toIds])).sort();
        if (allIds.length > 0) {
          const lockedUsers = (await query(
            manager,
            `SELECT id, status
             FROM users
             WHERE id = ANY($1::uuid[])
             ORDER BY id ASC
             FOR UPDATE`,
            [allIds],
          )) as Array<{ id: string; status: string }>;
          const activeUserIds = new Set(
            lockedUsers.filter((u) => u.status === 'ACTIVE').map((u) => u.id),
          );
          const lockedUserIds = new Set(lockedUsers.map((u) => u.id));

          const revokeFromIds = fromIds.filter(
            (id) => lockedUserIds.has(id) && !toIdSet.has(id),
          );
          if (revokeFromIds.length > 0) {
            await query(
              manager,
              `UPDATE user_subscriptions
               SET status = 'EXPIRED',
                   will_renew = false,
                   grace_period_ends_at = NULL,
                   current_period_ends_at = LEAST(COALESCE(current_period_ends_at, now()), now()),
                   store_original_transaction_id = NULL,
                   last_event_occurred_at = GREATEST(COALESCE(last_event_occurred_at, $2), $2),
                   last_synced_at = now(),
                   updated_at = now()
               WHERE user_id = ANY($1::uuid[])
                 AND provider = 'REVENUECAT'`,
              [revokeFromIds, event.occurredAt],
            );
          }

          for (const recipientId of toIds) {
            if (!activeUserIds.has(recipientId)) continue;
            if (
              event.expirationAt &&
              event.expirationAt.getTime() > Date.now()
            ) {
              await this.upsertActivePaidRow(
                manager,
                recipientId,
                config,
                event,
                true,
              );
            } else {
              const prefetched = prefetchedRecipients.get(recipientId);
              if (prefetched?.found) {
                await this.upsertFromParsedSubscriber(
                  manager,
                  recipientId,
                  prefetched,
                  event.occurredAt,
                );
              }
            }
          }
        }
        return {
          ok: true as const,
          eventId: event.id,
          eventType: event.type,
        };
      }

      if (!event.matchesConfiguredEntitlement) {
        return {
          ok: true as const,
          ignored: true,
          reason: 'ENTITLEMENT_MISMATCH',
          eventId: event.id,
          eventType: event.type,
        };
      }

      if (!targetUser) {
        return {
          ok: true as const,
          ignored: true,
          reason: 'USER_NOT_FOUND',
          eventId: event.id,
          eventType: event.type,
        };
      }

      const [lockedUser] = (await query(
        manager,
        `SELECT u.id, u.status, p.locale
         FROM users u
         LEFT JOIN user_profiles p ON p.user_id = u.id
         WHERE u.id = $1
         FOR UPDATE OF u`,
        [targetUser.id],
      )) as Array<{ id: string; status: string; locale: string | null }>;
      if (!lockedUser) {
        return {
          ok: true as const,
          ignored: true,
          reason: 'USER_NOT_FOUND',
          eventId: event.id,
          eventType: event.type,
        };
      }

      const userId = lockedUser.id;
      const locale = lockedUser.locale;
      const isActiveUser = lockedUser.status === 'ACTIVE';
      const existing = await this.readRow(manager, userId);

      // Ignore out-of-order webhook events older than the last applied event timestamp.
      if (
        existing?.last_event_occurred_at &&
        event.occurredAt.getTime() <
          new Date(existing.last_event_occurred_at).getTime()
      ) {
        return {
          ok: true as const,
          ignored: true,
          reason: 'STALE_EVENT',
          eventId: event.id,
          eventType: event.type,
        };
      }

      const wasPremium = existing
        ? evaluateSubscriptionAccess(existing, new Date(), config).isPremium
        : false;

      switch (event.type) {
        case 'INITIAL_PURCHASE':
        case 'RENEWAL':
        case 'UNCANCELLATION':
        case 'PRODUCT_CHANGE':
        case 'NON_RENEWING_PURCHASE':
        case 'SUBSCRIPTION_EXTENDED':
        case 'TEMPORARY_ENTITLEMENT_GRANT':
        case 'REFUND_REVERSED': {
          const isNonRenewing = event.type === 'NON_RENEWING_PURCHASE';
          const willRenew = !isNonRenewing;
          // Never write ACTIVE with a NULL current_period_ends_at for renewing subscriptions
          // (which would accidentally grant permanent lifetime access).
          if (
            !isNonRenewing &&
            !event.expirationAt &&
            !existing?.current_period_ends_at
          ) {
            return {
              ok: true as const,
              ignored: true,
              reason: 'MISSING_EXPIRATION',
              eventId: event.id,
              eventType: event.type,
            };
          }
          await this.upsertActivePaidRow(
            manager,
            userId,
            config,
            event,
            willRenew,
          );
          if (
            (event.type === 'INITIAL_PURCHASE' ||
              event.type === 'REFUND_REVERSED') &&
            !wasPremium &&
            isActiveUser
          ) {
            const notif = await this.insertSubscriptionNotification(
              manager,
              userId,
              locale,
              'SUBSCRIPTION_ACTIVATED',
              {
                productId:
                  event.newProductId ??
                  event.productId ??
                  config.monthlyProductId,
                expiresAt: event.expirationAt?.toISOString() ?? null,
              },
            );
            if (notif) pushesToSend.push({ userId, notification: notif });
          }
          break;
        }

        case 'CANCELLATION': {
          const isRefund = event.cancelReason === 'CUSTOMER_SUPPORT';
          if (isRefund) {
            await query(
              manager,
              `INSERT INTO user_subscriptions (
                 user_id, status, provider, entitlement_id, product_id, store,
                 store_original_transaction_id, current_period_ends_at,
                 will_renew, canceled_at, last_event_occurred_at, last_synced_at,
                 created_at, updated_at
               )
               VALUES ($1, 'REVOKED', 'REVENUECAT', $2, $3, $4, $5, $6, false, $6, $6, now(), now(), now())
               ON CONFLICT (user_id) DO UPDATE SET
                 status = 'REVOKED',
                 provider = 'REVENUECAT',
                 product_id = COALESCE(EXCLUDED.product_id, user_subscriptions.product_id),
                 store = COALESCE(EXCLUDED.store, user_subscriptions.store),
                 current_period_ends_at = EXCLUDED.current_period_ends_at,
                 grace_period_ends_at = NULL,
                 will_renew = false,
                 canceled_at = EXCLUDED.canceled_at,
                 last_event_occurred_at = GREATEST(
                   COALESCE(user_subscriptions.last_event_occurred_at, EXCLUDED.last_event_occurred_at),
                   EXCLUDED.last_event_occurred_at
                 ),
                 last_synced_at = now(),
                 updated_at = now()`,
              [
                userId,
                config.entitlementId,
                event.productId,
                event.store,
                event.originalTransactionId ?? event.transactionId,
                event.occurredAt,
              ],
            );
          } else {
            // Do not let an already-expired prior cycle's CANCELLATION modify a newer active cycle.
            const currentEndMs = existing?.current_period_ends_at
              ? new Date(existing.current_period_ends_at).getTime()
              : 0;
            const eventEndMs = event.expirationAt?.getTime() ?? 0;
            if (
              existing?.status === 'ACTIVE' &&
              eventEndMs > 0 &&
              eventEndMs <= Date.now() &&
              currentEndMs > Date.now()
            ) {
              return {
                ok: true as const,
                ignored: true,
                reason: 'STALE_CANCELLATION',
                eventId: event.id,
                eventType: event.type,
              };
            }
            const nextStatus =
              event.expirationAt && event.expirationAt.getTime() > Date.now()
                ? 'ACTIVE'
                : 'EXPIRED';
            await query(
              manager,
              `INSERT INTO user_subscriptions (
                 user_id, status, provider, entitlement_id, product_id, store,
                 store_original_transaction_id, current_period_ends_at,
                 will_renew, canceled_at, last_event_occurred_at, last_synced_at,
                 created_at, updated_at
               )
               VALUES ($1, $2, 'REVENUECAT', $3, $4, $5, $6, $7, false, $8, $8, now(), now(), now())
               ON CONFLICT (user_id) DO UPDATE SET
                 will_renew = false,
                 canceled_at = COALESCE(user_subscriptions.canceled_at, EXCLUDED.canceled_at),
                 current_period_ends_at = COALESCE(
                   CASE
                     WHEN EXCLUDED.current_period_ends_at IS NOT NULL
                      AND (user_subscriptions.current_period_ends_at IS NULL
                           OR EXCLUDED.current_period_ends_at >= user_subscriptions.current_period_ends_at)
                     THEN EXCLUDED.current_period_ends_at
                     ELSE user_subscriptions.current_period_ends_at
                   END,
                   EXCLUDED.current_period_ends_at
                 ),
                 last_event_occurred_at = GREATEST(
                   COALESCE(user_subscriptions.last_event_occurred_at, EXCLUDED.last_event_occurred_at),
                   EXCLUDED.last_event_occurred_at
                 ),
                 last_synced_at = now(),
                 updated_at = now()`,
              [
                userId,
                nextStatus,
                config.entitlementId,
                event.productId ?? config.monthlyProductId,
                event.store,
                event.originalTransactionId ?? event.transactionId,
                event.expirationAt,
                event.occurredAt,
              ],
            );
          }
          break;
        }

        case 'SUBSCRIPTION_PAUSED': {
          await query(
            manager,
            `UPDATE user_subscriptions
             SET will_renew = false,
                 last_event_occurred_at = GREATEST(COALESCE(last_event_occurred_at, $2), $2),
                 last_synced_at = now(),
                 updated_at = now()
             WHERE user_id = $1 AND provider = 'REVENUECAT'`,
            [userId, event.occurredAt],
          );
          break;
        }

        case 'BILLING_ISSUE': {
          const isActiveAppTrial =
            existing?.status === 'TRIALING' &&
            existing.provider === 'APP_TRIAL' &&
            existing.trial_ends_at &&
            new Date(existing.trial_ends_at).getTime() > Date.now();
          if (existing?.status === 'REVOKED' || isActiveAppTrial) {
            return {
              ok: true as const,
              ignored: true,
              reason:
                existing.status === 'REVOKED'
                  ? 'ALREADY_REVOKED'
                  : 'ACTIVE_APP_TRIAL',
              eventId: event.id,
              eventType: event.type,
            };
          }
          const hasFutureGrace = Boolean(
            event.gracePeriodExpirationAt &&
            event.gracePeriodExpirationAt.getTime() > Date.now(),
          );
          const insertStatus = hasFutureGrace
            ? 'GRACE_PERIOD'
            : event.expirationAt && event.expirationAt.getTime() > Date.now()
              ? 'ACTIVE'
              : 'EXPIRED';
          await query(
            manager,
            `INSERT INTO user_subscriptions (
               user_id, status, provider, entitlement_id, product_id, store,
               store_original_transaction_id, current_period_ends_at,
               grace_period_ends_at, billing_issue_detected_at,
               last_event_occurred_at, last_synced_at, created_at, updated_at
             )
             VALUES ($1, $2, 'REVENUECAT', $3, $4, $5, $6, $7, $8, $9, $9, now(), now(), now())
             ON CONFLICT (user_id) DO UPDATE SET
               status = CASE WHEN $10::boolean THEN 'GRACE_PERIOD' ELSE user_subscriptions.status END,
               provider = 'REVENUECAT',
               product_id = COALESCE(EXCLUDED.product_id, user_subscriptions.product_id),
               store = COALESCE(EXCLUDED.store, user_subscriptions.store),
               grace_period_ends_at = COALESCE(EXCLUDED.grace_period_ends_at, user_subscriptions.grace_period_ends_at),
               billing_issue_detected_at = EXCLUDED.billing_issue_detected_at,
               last_event_occurred_at = GREATEST(
                 COALESCE(user_subscriptions.last_event_occurred_at, EXCLUDED.last_event_occurred_at),
                 EXCLUDED.last_event_occurred_at
               ),
               last_synced_at = now(),
               updated_at = now()`,
            [
              userId,
              insertStatus,
              config.entitlementId,
              event.productId ?? config.monthlyProductId,
              event.store,
              event.originalTransactionId ?? event.transactionId,
              event.expirationAt,
              event.gracePeriodExpirationAt,
              event.occurredAt,
              hasFutureGrace,
            ],
          );
          if (isActiveUser) {
            const notif = await this.insertSubscriptionNotification(
              manager,
              userId,
              locale,
              'SUBSCRIPTION_BILLING_ISSUE',
              {
                productId: event.productId ?? config.monthlyProductId,
                gracePeriodEndsAt:
                  event.gracePeriodExpirationAt?.toISOString() ?? null,
              },
            );
            if (notif) pushesToSend.push({ userId, notification: notif });
          }
          break;
        }

        case 'EXPIRATION': {
          // Do not overwrite a refund revocation or an active 7-day App Trial.
          if (existing?.status === 'REVOKED') {
            return {
              ok: true as const,
              ignored: true,
              reason: 'ALREADY_REVOKED',
              eventId: event.id,
              eventType: event.type,
            };
          }
          if (
            existing?.status === 'TRIALING' &&
            existing.trial_ends_at &&
            new Date(existing.trial_ends_at).getTime() > Date.now()
          ) {
            return {
              ok: true as const,
              ignored: true,
              reason: 'ACTIVE_APP_TRIAL',
              eventId: event.id,
              eventType: event.type,
            };
          }

          // Ignore stale EXPIRATION if a newer renewal period is already active.
          const currentEndMs = existing?.current_period_ends_at
            ? new Date(existing.current_period_ends_at).getTime()
            : 0;
          const eventEndMs =
            event.expirationAt?.getTime() ?? event.occurredAt.getTime();
          if (
            existing &&
            existing.status === 'ACTIVE' &&
            currentEndMs > Date.now() &&
            currentEndMs > eventEndMs + 60_000
          ) {
            return {
              ok: true as const,
              ignored: true,
              reason: 'STALE_EXPIRATION',
              eventId: event.id,
              eventType: event.type,
            };
          }

          await query(
            manager,
            `INSERT INTO user_subscriptions (
               user_id, status, provider, entitlement_id, product_id, store,
               store_original_transaction_id, current_period_ends_at,
               grace_period_ends_at, will_renew, last_event_occurred_at,
               last_synced_at, created_at, updated_at
             )
             VALUES ($1, 'EXPIRED', 'REVENUECAT', $2, $3, $4, $5, $6, NULL, false, $7, now(), now(), now())
             ON CONFLICT (user_id) DO UPDATE SET
               status = 'EXPIRED',
               provider = 'REVENUECAT',
               product_id = COALESCE(EXCLUDED.product_id, user_subscriptions.product_id),
               store = COALESCE(EXCLUDED.store, user_subscriptions.store),
               current_period_ends_at = COALESCE(EXCLUDED.current_period_ends_at, user_subscriptions.current_period_ends_at),
               grace_period_ends_at = NULL,
               will_renew = false,
               last_event_occurred_at = GREATEST(
                 COALESCE(user_subscriptions.last_event_occurred_at, EXCLUDED.last_event_occurred_at),
                 EXCLUDED.last_event_occurred_at
               ),
               last_synced_at = now(),
               updated_at = now()`,
            [
              userId,
              config.entitlementId,
              event.productId,
              event.store,
              event.originalTransactionId ?? event.transactionId,
              event.expirationAt ?? event.occurredAt,
              event.occurredAt,
            ],
          );
          if (isActiveUser) {
            const notif = await this.insertSubscriptionNotification(
              manager,
              userId,
              locale,
              'SUBSCRIPTION_EXPIRED',
              {
                productId: event.productId ?? config.monthlyProductId,
                expiredAt: (
                  event.expirationAt ?? event.occurredAt
                ).toISOString(),
              },
            );
            if (notif) pushesToSend.push({ userId, notification: notif });
          }
          break;
        }

        default:
          return {
            ok: true as const,
            ignored: true,
            reason: 'UNHANDLED_EVENT_TYPE',
            eventId: event.id,
            eventType: event.type,
          };
      }

      return {
        ok: true as const,
        eventId: event.id,
        eventType: event.type,
      };
    });

    for (const item of pushesToSend) {
      this.push?.dispatchAsync(item.userId, item.notification);
    }

    if (!outcome.deduplicated && !outcome.ignored) {
      this.adminEvents?.emit(['users', 'analytics']);
    }

    return outcome;
  }

  async processTrialReminders(): Promise<{ sent: number }> {
    const config = this.planConfig();
    if (!config.enforcementEnabled) {
      return { sent: 0 };
    }

    const dispatched: Array<{
      userId: string;
      notification: PushNotificationPayload;
    }> = [];

    for (let batch = 0; batch < 20; batch += 1) {
      let batchCount = 0;
      await this.db.transaction(async (manager) => {
        const dueRows = (await query(
          manager,
          `UPDATE user_subscriptions us
           SET trial_reminder_sent_at = now(),
               updated_at = now()
           WHERE us.user_id IN (
             SELECT s.user_id
             FROM user_subscriptions s
             JOIN users u ON u.id = s.user_id
             WHERE s.status = 'TRIALING'
               AND s.trial_reminder_sent_at IS NULL
               AND s.trial_ends_at IS NOT NULL
               AND s.trial_ends_at > now()
               AND s.trial_ends_at <= now() + interval '24 hours'
               AND u.status = 'ACTIVE'
               AND NOT EXISTS (
                 SELECT 1 FROM user_roles ur
                 WHERE ur.user_id = s.user_id AND ur.role_code = 'ADMIN'
               )
             ORDER BY s.trial_ends_at ASC
             LIMIT 50
             FOR UPDATE OF s SKIP LOCKED
           )
           RETURNING us.user_id AS "userId",
                     us.trial_ends_at AS "trialEndsAt",
                     (SELECT p.locale FROM user_profiles p WHERE p.user_id = us.user_id) AS locale`,
        )) as Array<{
          userId: string;
          trialEndsAt: string | Date;
          locale: string | null;
        }>;

        batchCount = dueRows.length;
        if (dueRows.length === 0) return;

        const ids: string[] = [];
        const userIds: string[] = [];
        const titles: string[] = [];
        const bodies: string[] = [];
        const payloads: string[] = [];

        for (const row of dueRows) {
          const isArabic =
            typeof row.locale === 'string' &&
            row.locale.toLowerCase().startsWith('ar');
          const copy = notificationCopy(
            'TRIAL_EXPIRING',
            isArabic,
            config.trialDays,
          );
          ids.push(randomUUID());
          userIds.push(row.userId);
          titles.push(copy.title);
          bodies.push(copy.body);
          payloads.push(
            JSON.stringify({
              trialEndsAt: new Date(row.trialEndsAt).toISOString(),
              entitlementId: config.entitlementId,
              productId: config.monthlyProductId,
            }),
          );
        }

        const inserted = (await query(
          manager,
          `INSERT INTO notifications (id, user_id, type, title, body, payload)
           SELECT id, user_id, 'TRIAL_EXPIRING', title, body, payload::jsonb
           FROM unnest($1::uuid[], $2::uuid[], $3::text[], $4::text[], $5::text[])
             AS t(id, user_id, title, body, payload)
           RETURNING id, user_id AS "userId", type, title, body, payload`,
          [ids, userIds, titles, bodies, payloads],
        )) as Array<PushNotificationPayload & { userId: string }>;

        for (const notif of inserted) {
          dispatched.push({
            userId: notif.userId,
            notification: {
              id: notif.id,
              type: notif.type,
              title: notif.title,
              body: notif.body,
              payload: notif.payload,
            },
          });
        }
      });

      if (batchCount < 50) break;
    }

    for (const item of dispatched) {
      this.push?.dispatchAsync(item.userId, item.notification);
    }

    return { sent: dispatched.length };
  }

  private didParsedStateChange(
    existing: UserSubscriptionRow | null,
    parsed: RevenueCatParsedSubscriber,
  ): boolean {
    if (!existing) return true;
    const sameDate = (a: string | Date | null, b: Date | null) =>
      (a ? new Date(a).getTime() : null) === (b ? b.getTime() : null);
    return (
      existing.status !== parsed.status ||
      existing.provider !== 'REVENUECAT' ||
      existing.product_id !== parsed.productId ||
      existing.store !== parsed.store ||
      Boolean(existing.will_renew) !== parsed.willRenew ||
      !sameDate(existing.current_period_ends_at, parsed.currentPeriodEndsAt) ||
      !sameDate(existing.grace_period_ends_at, parsed.gracePeriodEndsAt) ||
      !sameDate(existing.canceled_at, parsed.canceledAt) ||
      !sameDate(
        existing.billing_issue_detected_at,
        parsed.billingIssueDetectedAt,
      )
    );
  }

  private async upsertFromParsedSubscriber(
    manager: EntityManager,
    userId: string,
    parsed: RevenueCatParsedSubscriber,
    occurredAt?: Date,
  ): Promise<void> {
    await query(
      manager,
      `INSERT INTO user_subscriptions (
         user_id, status, provider, entitlement_id, product_id, store,
         store_original_transaction_id, current_period_starts_at,
         current_period_ends_at, grace_period_ends_at, will_renew,
         canceled_at, billing_issue_detected_at, last_event_occurred_at,
         last_synced_at, created_at, updated_at
       )
       VALUES (
         $1, $2, 'REVENUECAT', $3, $4, $5,
         $6, $7,
         $8, $9, $10,
         $11, $12, $13,
         now(), now(), now()
       )
       ON CONFLICT (user_id) DO UPDATE SET
         status = EXCLUDED.status,
         provider = 'REVENUECAT',
         entitlement_id = EXCLUDED.entitlement_id,
         product_id = COALESCE(EXCLUDED.product_id, user_subscriptions.product_id),
         store = COALESCE(EXCLUDED.store, user_subscriptions.store),
         store_original_transaction_id = COALESCE(
           EXCLUDED.store_original_transaction_id,
           user_subscriptions.store_original_transaction_id
         ),
         current_period_starts_at = COALESCE(
           EXCLUDED.current_period_starts_at,
           user_subscriptions.current_period_starts_at
         ),
         current_period_ends_at = EXCLUDED.current_period_ends_at,
         grace_period_ends_at = EXCLUDED.grace_period_ends_at,
         will_renew = EXCLUDED.will_renew,
         canceled_at = EXCLUDED.canceled_at,
         billing_issue_detected_at = EXCLUDED.billing_issue_detected_at,
         last_event_occurred_at = CASE
           WHEN EXCLUDED.last_event_occurred_at IS NOT NULL THEN GREATEST(
             COALESCE(user_subscriptions.last_event_occurred_at, EXCLUDED.last_event_occurred_at),
             EXCLUDED.last_event_occurred_at
           )
           ELSE user_subscriptions.last_event_occurred_at
         END,
         last_synced_at = now(),
         updated_at = now()`,
      [
        userId,
        parsed.status,
        parsed.entitlementId,
        parsed.productId,
        parsed.store,
        parsed.storeOriginalTransactionId,
        parsed.currentPeriodStartsAt,
        parsed.currentPeriodEndsAt,
        parsed.gracePeriodEndsAt,
        parsed.willRenew,
        parsed.canceledAt,
        parsed.billingIssueDetectedAt,
        occurredAt ?? null,
      ],
    );
  }

  private async upsertActivePaidRow(
    manager: EntityManager,
    userId: string,
    config: SubscriptionPlanConfig,
    event: RevenueCatParsedWebhookEvent,
    willRenew: boolean,
  ): Promise<void> {
    const resolvedProductId =
      event.type === 'PRODUCT_CHANGE'
        ? (event.newProductId ?? event.productId ?? config.monthlyProductId)
        : (event.productId ?? config.monthlyProductId);
    const allowShorterPeriod = event.type === 'PRODUCT_CHANGE';

    await query(
      manager,
      `INSERT INTO user_subscriptions (
         user_id, status, provider, entitlement_id, product_id, store,
         store_original_transaction_id, current_period_starts_at,
         current_period_ends_at, grace_period_ends_at, will_renew,
         canceled_at, billing_issue_detected_at, last_event_occurred_at,
         last_synced_at, created_at, updated_at
       )
       VALUES (
         $1, 'ACTIVE', 'REVENUECAT', $2, $3, $4,
         $5, $6,
         $7, NULL, $8,
         NULL, NULL, $9,
         now(), now(), now()
       )
       ON CONFLICT (user_id) DO UPDATE SET
         status = 'ACTIVE',
         provider = 'REVENUECAT',
         entitlement_id = EXCLUDED.entitlement_id,
         product_id = COALESCE(EXCLUDED.product_id, user_subscriptions.product_id),
         store = COALESCE(EXCLUDED.store, user_subscriptions.store),
         store_original_transaction_id = COALESCE(
           EXCLUDED.store_original_transaction_id,
           user_subscriptions.store_original_transaction_id
         ),
         current_period_starts_at = COALESCE(
           EXCLUDED.current_period_starts_at,
           user_subscriptions.current_period_starts_at
         ),
         current_period_ends_at = CASE
           WHEN EXCLUDED.current_period_ends_at IS NULL THEN user_subscriptions.current_period_ends_at
           WHEN $10::boolean OR user_subscriptions.current_period_ends_at IS NULL
             THEN EXCLUDED.current_period_ends_at
           ELSE GREATEST(user_subscriptions.current_period_ends_at, EXCLUDED.current_period_ends_at)
         END,
         grace_period_ends_at = NULL,
         will_renew = EXCLUDED.will_renew,
         canceled_at = NULL,
         billing_issue_detected_at = NULL,
         last_event_occurred_at = GREATEST(
           COALESCE(user_subscriptions.last_event_occurred_at, EXCLUDED.last_event_occurred_at),
           EXCLUDED.last_event_occurred_at
         ),
         last_synced_at = now(),
         updated_at = now()`,
      [
        userId,
        config.entitlementId,
        resolvedProductId,
        event.store,
        event.originalTransactionId ?? event.transactionId,
        event.purchasedAt ?? event.occurredAt,
        event.expirationAt,
        willRenew,
        event.occurredAt,
        allowShorterPeriod,
      ],
    );
  }

  private async resolveWebhookUser(
    manager: EntityManager,
    event: RevenueCatParsedWebhookEvent,
  ): Promise<{ id: string; locale: string | null } | null> {
    const candidates = Array.from(
      new Set(
        [event.appUserId, event.originalAppUserId, ...event.aliases].filter(
          isUuidString,
        ),
      ),
    );
    if (candidates.length > 0) {
      const rows = (await query(
        manager,
        `SELECT u.id, p.locale
         FROM users u
         LEFT JOIN user_profiles p ON p.user_id = u.id
         WHERE u.id = ANY($1::uuid[])`,
        [candidates],
      )) as Array<{ id: string; locale: string | null }>;

      for (const candidate of candidates) {
        const match = rows.find((r) => r.id === candidate);
        if (match) return match;
      }
    }

    const txId = event.originalTransactionId ?? event.transactionId;
    if (txId) {
      const [byTx] = (await query(
        manager,
        `SELECT u.id, p.locale
         FROM user_subscriptions us
         JOIN users u ON u.id = us.user_id
         LEFT JOIN user_profiles p ON p.user_id = u.id
         WHERE us.store_original_transaction_id = $1
         LIMIT 1`,
        [txId],
      )) as Array<{ id: string; locale: string | null }>;
      if (byTx) return byTx;
    }

    return null;
  }

  private async insertSubscriptionNotification(
    manager: EntityManager,
    userId: string,
    locale: string | null,
    type:
      | 'TRIAL_EXPIRING'
      | 'SUBSCRIPTION_ACTIVATED'
      | 'SUBSCRIPTION_BILLING_ISSUE'
      | 'SUBSCRIPTION_EXPIRED',
    payload: Record<string, unknown>,
  ): Promise<PushNotificationPayload | null> {
    const isArabic =
      typeof locale === 'string' && locale.toLowerCase().startsWith('ar');
    const copy = notificationCopy(type, isArabic, this.planConfig().trialDays);
    const [inserted] = (await query(
      manager,
      `INSERT INTO notifications (id, user_id, type, title, body, payload)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       RETURNING id, type, title, body, payload`,
      [
        randomUUID(),
        userId,
        type,
        copy.title,
        copy.body,
        JSON.stringify(payload),
      ],
    )) as PushNotificationPayload[];
    return inserted ?? null;
  }
}

function notificationCopy(
  type:
    | 'TRIAL_EXPIRING'
    | 'SUBSCRIPTION_ACTIVATED'
    | 'SUBSCRIPTION_BILLING_ISSUE'
    | 'SUBSCRIPTION_EXPIRED',
  isArabic: boolean,
  trialDays = 7,
): { title: string; body: string } {
  switch (type) {
    case 'TRIAL_EXPIRING':
      return isArabic
        ? {
            title: 'تنتهي تجربتك المجانية غداً',
            body: 'يتبقى أقل من 24 ساعة على انتهاء فترة التجربة المجانية في موشن. اشترك في باقة Premium لمواصلة برنامجك التدريبي والغذائي دون انقطاع.',
          }
        : {
            title: 'Your free trial ends tomorrow',
            body: `Less than 24 hours remain in your ${trialDays}-day Motion free trial. Subscribe to Motion Premium to keep your training and nutrition plan uninterrupted.`,
          };
    case 'SUBSCRIPTION_ACTIVATED':
      return isArabic
        ? {
            title: 'تم تفعيل اشتراك Motion Premium',
            body: 'أهلاً بك في باقة Motion Premium! جميع تمارينك وخططك الغذائية وميزات التخصيص الذكي مفتوحة الآن.',
          }
        : {
            title: 'Motion Premium is now active',
            body: 'Welcome to Motion Premium! Your workouts, nutrition plans, and AI personalization are fully unlocked.',
          };
    case 'SUBSCRIPTION_BILLING_ISSUE':
      return isArabic
        ? {
            title: 'مشكلة في تجديد اشتراكك',
            body: 'تعذر إتمام عملية الدفع لتجديد اشتراك Motion Premium. يرجى تحديث وسيلة الدفع في متجر التطبيقات للحفاظ على وصولك.',
          }
        : {
            title: 'Payment issue with your subscription',
            body: 'We could not renew your Motion Premium subscription. Please update your payment method in the app store to keep uninterrupted access.',
          };
    case 'SUBSCRIPTION_EXPIRED':
      return isArabic
        ? {
            title: 'انتهى اشتراك Motion Premium',
            body: 'انتهت صلاحية اشتراكك في Motion Premium. يمكنك إعادة الاشتراك في أي وقت لمتابعة برنامجك التدريبي والغذائي.',
          }
        : {
            title: 'Your Motion Premium subscription ended',
            body: 'Your Motion Premium subscription has expired. Resubscribe anytime to resume your training and nutrition schedule.',
          };
  }
}

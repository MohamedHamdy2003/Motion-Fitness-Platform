import { Inject, Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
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
    };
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
              canceled_at, billing_issue_detected_at, last_synced_at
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
       ON CONFLICT (user_id) DO NOTHING
       RETURNING user_id, trial_started_at, trial_ends_at`,
      [userId, config.entitlementId, config.trialDays],
    );
    if (!inserted) return false;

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
    const row = await this.readRow(manager ?? this.db, userId);
    return evaluateSubscriptionAccess(row, new Date(), this.planConfig());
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

  async assertHasAccess(userId: string): Promise<SubscriptionSummary> {
    const summary = await this.getSummary(userId);
    if (environment().SUBSCRIPTION_ENFORCEMENT_ENABLED !== 'true') {
      return summary;
    }
    if (summary.hasAccess) return summary;

    const [adminRole] = await query(
      this.db,
      `SELECT 1 FROM user_roles WHERE user_id = $1 AND role_code = 'ADMIN' LIMIT 1`,
      [userId],
    );
    if (adminRole) return summary;

    throw new ApiError('SUBSCRIPTION_REQUIRED', 402, undefined, summary);
  }

  async syncFromRevenueCat(userId: string): Promise<SubscriptionSummary> {
    const config = this.planConfig();
    const rawSubscriber = await this.revenueCat.fetchSubscriber(userId);
    const parsed = parseRevenueCatSubscriber(
      rawSubscriber,
      config.entitlementId,
      new Date(),
    );

    let pendingPush: PushNotificationPayload | null = null;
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
      const wasPremium = existing
        ? evaluateSubscriptionAccess(existing, new Date(), config).isPremium
        : false;

      if (!parsed.found) {
        if (existing) {
          if (
            existing.provider === 'REVENUECAT' &&
            (existing.status === 'ACTIVE' || existing.status === 'GRACE_PERIOD')
          ) {
            await query(
              manager,
              `UPDATE user_subscriptions
               SET status = 'EXPIRED',
                   will_renew = false,
                   grace_period_ends_at = NULL,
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

      // Preserve an active 7-day App Trial if RevenueCat only holds an old expired record.
      const keepActiveTrial =
        existing?.status === 'TRIALING' &&
        existing.trial_ends_at &&
        new Date(existing.trial_ends_at).getTime() > Date.now() &&
        parsed.status === 'EXPIRED';

      const targetStatus = keepActiveTrial ? 'TRIALING' : parsed.status;
      const targetProvider = keepActiveTrial ? 'APP_TRIAL' : 'REVENUECAT';

      await query(
        manager,
        `INSERT INTO user_subscriptions (
           user_id, status, provider, entitlement_id, product_id, store,
           store_original_transaction_id, current_period_starts_at,
           current_period_ends_at, grace_period_ends_at, will_renew,
           canceled_at, billing_issue_detected_at, last_synced_at,
           created_at, updated_at
         )
         VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8,
           $9, $10, $11,
           $12, $13, now(),
           now(), now()
         )
         ON CONFLICT (user_id) DO UPDATE SET
           status = EXCLUDED.status,
           provider = EXCLUDED.provider,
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
           last_synced_at = now(),
           updated_at = now()`,
        [
          userId,
          targetStatus,
          targetProvider,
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
        ],
      );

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
            status: targetStatus,
            willRenew: parsed.willRenew,
            currentPeriodEndsAt:
              parsed.currentPeriodEndsAt?.toISOString() ?? null,
          }),
        ],
      );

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
    this.adminEvents?.emit(['users', 'analytics']);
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
    const event = parseRevenueCatWebhookEvent(rawBody, config.entitlementId);
    if (!event) {
      throw new ApiError(
        'VALIDATION_ERROR',
        400,
        'Invalid RevenueCat webhook event payload.',
      );
    }

    const pushesToSend: Array<{
      userId: string;
      notification: PushNotificationPayload;
    }> = [];
    const usersToSyncAfterTransfer: string[] = [];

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
          event.productId,
          event.store,
          event.originalTransactionId ?? event.transactionId,
          JSON.stringify({
            type: event.type,
            entitlementIds: event.entitlementIds,
            productId: event.productId,
            store: event.store,
            cancelReason: event.cancelReason,
            expirationAt: event.expirationAt?.toISOString() ?? null,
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
        const fromIds = event.transferredFrom.filter(isUuidString);
        const toIds = event.transferredTo.filter(isUuidString);
        if (fromIds.length > 0) {
          await query(
            manager,
            `UPDATE user_subscriptions
             SET status = 'EXPIRED',
                 will_renew = false,
                 grace_period_ends_at = NULL,
                 current_period_ends_at = LEAST(COALESCE(current_period_ends_at, now()), now()),
                 store_original_transaction_id = NULL,
                 last_synced_at = now(),
                 updated_at = now()
             WHERE user_id = ANY($1::uuid[])
               AND provider = 'REVENUECAT'`,
            [fromIds],
          );
        }
        if (toIds.length > 0) {
          const validRecipients = (await query(
            manager,
            `SELECT id FROM users WHERE id = ANY($1::uuid[]) AND status = 'ACTIVE'`,
            [toIds],
          )) as Array<{ id: string }>;
          for (const recipient of validRecipients) {
            if (
              event.expirationAt &&
              event.expirationAt.getTime() > Date.now()
            ) {
              await this.upsertActivePaidRow(
                manager,
                recipient.id,
                config,
                event,
                true,
              );
            } else {
              usersToSyncAfterTransfer.push(recipient.id);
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

      const userId = targetUser.id;
      const locale = targetUser.locale;
      await query(manager, `SELECT id FROM users WHERE id = $1 FOR UPDATE`, [
        userId,
      ]);

      switch (event.type) {
        case 'INITIAL_PURCHASE':
        case 'RENEWAL':
        case 'UNCANCELLATION':
        case 'PRODUCT_CHANGE':
        case 'NON_RENEWING_PURCHASE':
        case 'SUBSCRIPTION_EXTENDED':
        case 'TEMPORARY_ENTITLEMENT_GRANT': {
          const willRenew = event.type !== 'NON_RENEWING_PURCHASE';
          await this.upsertActivePaidRow(
            manager,
            userId,
            config,
            event,
            willRenew,
          );
          if (event.type === 'INITIAL_PURCHASE') {
            const notif = await this.insertSubscriptionNotification(
              manager,
              userId,
              locale,
              'SUBSCRIPTION_ACTIVATED',
              {
                productId: event.productId ?? config.monthlyProductId,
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
                 will_renew, canceled_at, last_synced_at, created_at, updated_at
               )
               VALUES ($1, 'REVOKED', 'REVENUECAT', $2, $3, $4, $5, $6, false, $6, now(), now(), now())
               ON CONFLICT (user_id) DO UPDATE SET
                 status = 'REVOKED',
                 provider = 'REVENUECAT',
                 product_id = COALESCE(EXCLUDED.product_id, user_subscriptions.product_id),
                 store = COALESCE(EXCLUDED.store, user_subscriptions.store),
                 current_period_ends_at = EXCLUDED.current_period_ends_at,
                 grace_period_ends_at = NULL,
                 will_renew = false,
                 canceled_at = EXCLUDED.canceled_at,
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
            await query(
              manager,
              `UPDATE user_subscriptions
               SET will_renew = false,
                   canceled_at = COALESCE(canceled_at, $2),
                   current_period_ends_at = COALESCE($3, current_period_ends_at),
                   last_synced_at = now(),
                   updated_at = now()
               WHERE user_id = $1`,
              [userId, event.occurredAt, event.expirationAt],
            );
          }
          break;
        }

        case 'BILLING_ISSUE': {
          const hasFutureGrace =
            event.gracePeriodExpirationAt &&
            event.gracePeriodExpirationAt.getTime() > Date.now();
          await query(
            manager,
            `UPDATE user_subscriptions
             SET status = CASE WHEN $2::boolean THEN 'GRACE_PERIOD' ELSE status END,
                 grace_period_ends_at = COALESCE($3, grace_period_ends_at),
                 billing_issue_detected_at = $4,
                 last_synced_at = now(),
                 updated_at = now()
             WHERE user_id = $1`,
            [
              userId,
              Boolean(hasFutureGrace),
              event.gracePeriodExpirationAt,
              event.occurredAt,
            ],
          );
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
          break;
        }

        case 'EXPIRATION': {
          const existing = await this.readRow(manager, userId);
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
               grace_period_ends_at, will_renew, last_synced_at, created_at, updated_at
             )
             VALUES ($1, 'EXPIRED', 'REVENUECAT', $2, $3, $4, $5, $6, NULL, false, now(), now(), now())
             ON CONFLICT (user_id) DO UPDATE SET
               status = 'EXPIRED',
               provider = 'REVENUECAT',
               product_id = COALESCE(EXCLUDED.product_id, user_subscriptions.product_id),
               store = COALESCE(EXCLUDED.store, user_subscriptions.store),
               current_period_ends_at = COALESCE(EXCLUDED.current_period_ends_at, user_subscriptions.current_period_ends_at),
               grace_period_ends_at = NULL,
               will_renew = false,
               last_synced_at = now(),
               updated_at = now()`,
            [
              userId,
              config.entitlementId,
              event.productId,
              event.store,
              event.originalTransactionId ?? event.transactionId,
              event.expirationAt ?? event.occurredAt,
            ],
          );
          const notif = await this.insertSubscriptionNotification(
            manager,
            userId,
            locale,
            'SUBSCRIPTION_EXPIRED',
            {
              productId: event.productId ?? config.monthlyProductId,
              expiredAt: (event.expirationAt ?? event.occurredAt).toISOString(),
            },
          );
          if (notif) pushesToSend.push({ userId, notification: notif });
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

    if (
      usersToSyncAfterTransfer.length > 0 &&
      this.revenueCat.isApiConfigured()
    ) {
      for (const recipientId of usersToSyncAfterTransfer) {
        await this.syncFromRevenueCat(recipientId).catch(() => undefined);
      }
    }

    if (!outcome.deduplicated && !outcome.ignored) {
      this.adminEvents?.emit(['users', 'analytics']);
    }

    return outcome;
  }

  async processTrialReminders(): Promise<{ sent: number }> {
    const config = this.planConfig();
    const dispatched: Array<{
      userId: string;
      notification: PushNotificationPayload;
    }> = [];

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

      for (const row of dueRows) {
        const trialEndsAtIso = new Date(row.trialEndsAt).toISOString();
        const notif = await this.insertSubscriptionNotification(
          manager,
          row.userId,
          row.locale,
          'TRIAL_EXPIRING',
          {
            trialEndsAt: trialEndsAtIso,
            entitlementId: config.entitlementId,
            productId: config.monthlyProductId,
          },
        );
        if (notif) {
          dispatched.push({ userId: row.userId, notification: notif });
        }
      }
    });

    for (const item of dispatched) {
      this.push?.dispatchAsync(item.userId, item.notification);
    }

    return { sent: dispatched.length };
  }

  private async upsertActivePaidRow(
    manager: EntityManager,
    userId: string,
    config: SubscriptionPlanConfig,
    event: RevenueCatParsedWebhookEvent,
    willRenew: boolean,
  ): Promise<void> {
    await query(
      manager,
      `INSERT INTO user_subscriptions (
         user_id, status, provider, entitlement_id, product_id, store,
         store_original_transaction_id, current_period_starts_at,
         current_period_ends_at, grace_period_ends_at, will_renew,
         canceled_at, billing_issue_detected_at, last_synced_at,
         created_at, updated_at
       )
       VALUES (
         $1, 'ACTIVE', 'REVENUECAT', $2, $3, $4,
         $5, $6,
         $7, NULL, $8,
         NULL, NULL, now(),
         now(), now()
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
         current_period_ends_at = COALESCE(
           EXCLUDED.current_period_ends_at,
           user_subscriptions.current_period_ends_at
         ),
         grace_period_ends_at = NULL,
         will_renew = EXCLUDED.will_renew,
         canceled_at = NULL,
         billing_issue_detected_at = NULL,
         last_synced_at = now(),
         updated_at = now()`,
      [
        userId,
        config.entitlementId,
        event.productId ?? config.monthlyProductId,
        event.store,
        event.originalTransactionId ?? event.transactionId,
        event.purchasedAt ?? event.occurredAt,
        event.expirationAt,
        willRenew,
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
    if (candidates.length === 0) return null;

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
    const copy = notificationCopy(type, isArabic);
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
            body: 'Less than 24 hours remain in your 7-day Motion free trial. Subscribe to Motion Premium to keep your training and nutrition plan uninterrupted.',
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

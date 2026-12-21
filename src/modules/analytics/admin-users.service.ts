import { Inject, Injectable, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ApiError, escapeLike } from '../../common/http';
import { query } from '../../infrastructure/database/query';
import { SocialService } from '../auth/social.service';
import { MediaService } from '../media/media.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';

interface TraineeRow {
  id: string;
  email: string | null;
  status: string;
  verified: boolean;
  createdAt: string;
  name: string | null;
  primaryGoal: string | null;
  fitnessLevel: string | null;
  onboardedAt: string | null;
  activeProgramTitle: string | null;
  completedWorkouts: number;
  completedMeals: number;
  subscriptionStatus: string;
  subscriptionProvider: string;
  subscriptionStore: string | null;
  subscriptionEndsAt: string | null;
  subscriptionWillRenew: boolean;
}

const EFFECTIVE_SUBSCRIPTION_STATUS_SQL = `
  CASE
    WHEN us.user_id IS NULL THEN 'NONE'
    WHEN us.status = 'REVOKED' THEN 'REVOKED'
    WHEN us.status = 'ACTIVE' AND (us.current_period_ends_at IS NULL OR us.current_period_ends_at > now()) THEN 'ACTIVE'
    WHEN us.status = 'ACTIVE' AND us.grace_period_ends_at IS NOT NULL AND us.grace_period_ends_at > now() THEN 'GRACE_PERIOD'
    WHEN us.status = 'ACTIVE' AND us.trial_ends_at IS NOT NULL AND us.trial_ends_at > now() THEN 'TRIALING'
    WHEN us.status = 'GRACE_PERIOD' AND us.grace_period_ends_at IS NOT NULL AND us.grace_period_ends_at > now() THEN 'GRACE_PERIOD'
    WHEN us.status = 'GRACE_PERIOD' AND us.current_period_ends_at IS NOT NULL AND us.current_period_ends_at > now() THEN 'ACTIVE'
    WHEN us.status = 'TRIALING' AND us.trial_ends_at IS NOT NULL AND us.trial_ends_at > now() THEN 'TRIALING'
    WHEN us.status = 'NONE' THEN 'NONE'
    ELSE 'EXPIRED'
  END
`;

const EFFECTIVE_SUBSCRIPTION_ENDS_AT_SQL = `
  CASE
    WHEN us.user_id IS NULL THEN NULL
    WHEN us.status = 'NONE' THEN NULL
    WHEN us.status = 'REVOKED' THEN NULL
    WHEN us.status = 'ACTIVE' AND (us.current_period_ends_at IS NULL OR us.current_period_ends_at > now()) THEN us.current_period_ends_at
    WHEN us.status = 'ACTIVE' AND us.grace_period_ends_at IS NOT NULL AND us.grace_period_ends_at > now() THEN us.grace_period_ends_at
    WHEN us.status = 'ACTIVE' AND us.trial_ends_at IS NOT NULL AND us.trial_ends_at > now() THEN us.trial_ends_at
    WHEN us.status = 'GRACE_PERIOD' AND us.grace_period_ends_at IS NOT NULL AND us.grace_period_ends_at > now() THEN us.grace_period_ends_at
    WHEN us.status = 'GRACE_PERIOD' AND us.current_period_ends_at IS NOT NULL AND us.current_period_ends_at > now() THEN us.current_period_ends_at
    WHEN us.status = 'GRACE_PERIOD' THEN COALESCE(us.grace_period_ends_at, us.current_period_ends_at)
    WHEN us.status = 'TRIALING' THEN us.trial_ends_at
    ELSE COALESCE(us.current_period_ends_at, us.grace_period_ends_at, us.trial_ends_at)
  END
`;

@Injectable()
export class AdminUsersService {
  constructor(
    @Inject(DataSource) private readonly db: DataSource,
    @Optional() @Inject(MediaService) private readonly media?: MediaService,
    @Optional() @Inject(SocialService) private readonly social?: SocialService,
    @Optional()
    @Inject(SubscriptionsService)
    private readonly subscriptions?: SubscriptionsService,
  ) {}

  async listTrainees(options: {
    search?: string;
    status?: string;
    subscriptionStatus?: string;
    limit?: number;
    offset?: number;
    days?: number;
  }) {
    const limit = options.limit ?? 10;
    const offset = options.offset ?? 0;
    const days = options.days ?? 30;
    const params: unknown[] = [];
    const conditions: string[] = [
      `NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_code = 'ADMIN')`,
    ];

    if (options.status) {
      params.push(options.status);
      conditions.push(`u.status = $${params.length}`);
    }

    if (options.subscriptionStatus) {
      params.push(options.subscriptionStatus);
      conditions.push(
        `(${EFFECTIVE_SUBSCRIPTION_STATUS_SQL}) = $${params.length}`,
      );
    }

    if (options.search) {
      params.push(`%${escapeLike(options.search.toLowerCase())}%`);
      conditions.push(
        `(lower(coalesce(u.email_normalized, '')) LIKE $${params.length} ESCAPE '\\' OR lower(coalesce(p.name, '')) LIKE $${params.length} ESCAPE '\\')`,
      );
    }

    const where = conditions.join(' AND ');
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const hasFilter = Boolean(
      options.status || options.subscriptionStatus || options.search,
    );
    const [
      rows,
      filteredCountRows,
      counts,
      activityRows,
      goalRows,
      levelRows,
      topProgramRows,
    ] = await Promise.all([
      query(
        this.db,
        `SELECT
           u.id,
           u.email_normalized AS email,
           u.status,
           (u.verified_at IS NOT NULL) AS verified,
           u.created_at AS "createdAt",
           p.name,
           p.primary_goal AS "primaryGoal",
           p.fitness_level AS "fitnessLevel",
           p.onboarded_at AS "onboardedAt",
           (
             SELECT pv.title
             FROM program_enrollments pe
             JOIN program_versions pv ON pv.id = pe.program_version_id
             WHERE pe.user_id = u.id AND pe.ended_at IS NULL
             ORDER BY pe.starts_on DESC
             LIMIT 1
           ) AS "activeProgramTitle",
           (
             SELECT count(*)::integer
             FROM workout_sessions ws
             WHERE ws.user_id = u.id AND ws.status = 'COMPLETED'
           ) AS "completedWorkouts",
           (
             SELECT count(*)::integer
             FROM scheduled_meals sm
             JOIN nutrition_days nd ON nd.id = sm.nutrition_day_id
             JOIN program_enrollments pe ON pe.id = nd.enrollment_id
             WHERE pe.user_id = u.id AND sm.status = 'COMPLETED'
           ) AS "completedMeals",
           (${EFFECTIVE_SUBSCRIPTION_STATUS_SQL}) AS "subscriptionStatus",
           COALESCE(us.provider, 'NONE') AS "subscriptionProvider",
           us.store AS "subscriptionStore",
           (${EFFECTIVE_SUBSCRIPTION_ENDS_AT_SQL}) AS "subscriptionEndsAt",
           CASE
             WHEN (${EFFECTIVE_SUBSCRIPTION_STATUS_SQL}) IN ('ACTIVE', 'GRACE_PERIOD')
             THEN COALESCE(us.will_renew, false)
             ELSE false
           END AS "subscriptionWillRenew"
         FROM users u
         LEFT JOIN user_profiles p ON p.user_id = u.id
         LEFT JOIN user_subscriptions us ON us.user_id = u.id
         WHERE ${where}
         ORDER BY u.created_at DESC, u.id DESC
         LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
        [...params, limit, offset],
      ),
      hasFilter
        ? query(
            this.db,
            `SELECT count(*)::integer AS total
             FROM users u
             LEFT JOIN user_profiles p ON p.user_id = u.id
             LEFT JOIN user_subscriptions us ON us.user_id = u.id
             WHERE ${where}`,
            params,
          )
        : Promise.resolve(null),
      query(
        this.db,
        `SELECT
           count(*)::integer AS total,
           count(*) FILTER (WHERE u.status = 'ACTIVE')::integer AS active,
           count(*) FILTER (WHERE u.status = 'SUSPENDED')::integer AS suspended,
           count(*) FILTER (WHERE u.verified_at IS NOT NULL)::integer AS verified,
           count(*) FILTER (WHERE p.onboarded_at IS NOT NULL)::integer AS onboarded,
           count(*) FILTER (WHERE u.created_at >= now() - ($1 * interval '1 day'))::integer AS "newSignups",
           count(*) FILTER (WHERE (${EFFECTIVE_SUBSCRIPTION_STATUS_SQL}) IN ('ACTIVE', 'GRACE_PERIOD'))::integer AS "activePaidSubscriptions",
           count(*) FILTER (WHERE (${EFFECTIVE_SUBSCRIPTION_STATUS_SQL}) = 'TRIALING')::integer AS "activeTrials",
           count(*) FILTER (WHERE (${EFFECTIVE_SUBSCRIPTION_STATUS_SQL}) IN ('EXPIRED', 'REVOKED'))::integer AS "expiredSubscriptions"
         FROM users u
         LEFT JOIN user_profiles p ON p.user_id = u.id
         LEFT JOIN user_subscriptions us ON us.user_id = u.id
         WHERE NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_code = 'ADMIN')`,
        [days],
      ),
      query(
        this.db,
        `SELECT
           (SELECT count(DISTINCT pe.user_id)::integer
            FROM program_enrollments pe
            WHERE pe.ended_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = pe.user_id AND ur.role_code = 'ADMIN')) AS "activeEnrollments",
           (SELECT count(DISTINCT pv.program_id)::integer
            FROM program_versions pv
            JOIN programs p ON p.id = pv.program_id
            WHERE pv.status = 'PUBLISHED'
              AND pv.deleted_at IS NULL
              AND p.deleted_at IS NULL
              AND NOT p.archived) AS "publishedPrograms",
           (SELECT count(DISTINCT upt.user_id)::integer
            FROM user_push_tokens upt
            WHERE NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = upt.user_id AND ur.role_code = 'ADMIN')) AS "pushEnabledUsers",
           (SELECT count(*)::integer
            FROM workout_sessions ws
            WHERE ws.status = 'COMPLETED'
              AND ws.completed_at >= now() - ($1 * interval '1 day')
              AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = ws.user_id AND ur.role_code = 'ADMIN')) AS "completedWorkouts",
           (SELECT count(*)::integer
            FROM scheduled_meals sm
            JOIN nutrition_days nd ON nd.id = sm.nutrition_day_id
            JOIN program_enrollments pe ON pe.id = nd.enrollment_id
            WHERE sm.status = 'COMPLETED'
              AND sm.completed_at >= now() - ($1 * interval '1 day')
              AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = pe.user_id AND ur.role_code = 'ADMIN')) AS "completedMeals",
           (SELECT count(*)::integer
            FROM user_check_ins uc
            WHERE uc.created_at >= now() - ($1 * interval '1 day')
              AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = uc.user_id AND ur.role_code = 'ADMIN')) AS "checkIns",
           (SELECT count(DISTINCT engaged.uid)::integer
            FROM (
              SELECT ws.user_id AS uid
              FROM workout_sessions ws
              WHERE ws.status = 'COMPLETED' AND ws.completed_at >= now() - ($1 * interval '1 day')
              UNION
              SELECT pe.user_id AS uid
              FROM scheduled_meals sm
              JOIN nutrition_days nd ON nd.id = sm.nutrition_day_id
              JOIN program_enrollments pe ON pe.id = nd.enrollment_id
              WHERE sm.status = 'COMPLETED' AND sm.completed_at >= now() - ($1 * interval '1 day')
              UNION
              SELECT uc.user_id AS uid
              FROM user_check_ins uc
              WHERE uc.created_at >= now() - ($1 * interval '1 day')
              UNION
              SELECT ds.user_id AS uid
              FROM daily_steps ds
              LEFT JOIN user_profiles up ON up.user_id = ds.user_id
              WHERE ds.local_date >= (current_date - ($1::integer + 1))
                AND ds.local_date >= ((now() AT TIME ZONE COALESCE(up.timezone, 'UTC'))::date - GREATEST($1::integer - 1, 0))
                AND (ds.steps > 0 OR ds.manually_completed)
            ) engaged
            WHERE NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = engaged.uid AND ur.role_code = 'ADMIN')) AS "engagedUsers"`,
        [days],
      ),
      query(
        this.db,
        `SELECT p.primary_goal AS code, count(*)::integer AS count
         FROM user_profiles p
         WHERE p.primary_goal IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = p.user_id AND ur.role_code = 'ADMIN')
         GROUP BY p.primary_goal
         ORDER BY count DESC, p.primary_goal ASC`,
      ),
      query(
        this.db,
        `SELECT p.fitness_level AS code, count(*)::integer AS count
         FROM user_profiles p
         WHERE p.fitness_level IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = p.user_id AND ur.role_code = 'ADMIN')
         GROUP BY p.fitness_level
         ORDER BY count DESC, p.fitness_level ASC`,
      ),
      query(
        this.db,
        `WITH ranked AS (
           SELECT
             pv.program_id,
             count(DISTINCT pe.user_id)::integer AS active_subscribers
           FROM program_enrollments pe
           JOIN program_versions pv ON pv.id = pe.program_version_id
           WHERE pe.ended_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = pe.user_id AND ur.role_code = 'ADMIN')
           GROUP BY pv.program_id
         )
         SELECT
           r.program_id AS "programId",
           cur.title,
           r.active_subscribers AS "activeSubscribers"
         FROM ranked r
         JOIN LATERAL (
           SELECT pv2.title
           FROM program_versions pv2
           WHERE pv2.program_id = r.program_id
           ORDER BY (pv2.deleted_at IS NULL) DESC, (pv2.status = 'PUBLISHED') DESC, pv2.version DESC
           LIMIT 1
         ) cur ON true
         ORDER BY "activeSubscribers" DESC, cur.title ASC
         LIMIT 5`,
      ),
    ]);

    const rawCounts = counts[0] ?? {
      total: 0,
      active: 0,
      suspended: 0,
      verified: 0,
      onboarded: 0,
      newSignups: 0,
      activePaidSubscriptions: 0,
      activeTrials: 0,
      expiredSubscriptions: 0,
    };
    const summary = {
      total: rawCounts.total,
      active: rawCounts.active,
      suspended: rawCounts.suspended,
      onboarded: rawCounts.onboarded,
    };
    const act = activityRows[0] ?? {
      activeEnrollments: 0,
      publishedPrograms: 0,
      pushEnabledUsers: 0,
      completedWorkouts: 0,
      completedMeals: 0,
      checkIns: 0,
      engagedUsers: 0,
    };
    return {
      items: rows as TraineeRow[],
      total: hasFilter ? (filteredCountRows?.[0]?.total ?? 0) : summary.total,
      limit,
      offset,
      summary,
      analytics: {
        periodDays: days,
        verified: rawCounts.verified ?? 0,
        newSignups: rawCounts.newSignups ?? 0,
        activePaidSubscriptions: rawCounts.activePaidSubscriptions ?? 0,
        activeTrials: rawCounts.activeTrials ?? 0,
        expiredSubscriptions: rawCounts.expiredSubscriptions ?? 0,
        activeEnrollments: act.activeEnrollments ?? 0,
        publishedPrograms: act.publishedPrograms ?? 0,
        pushEnabledUsers: act.pushEnabledUsers ?? 0,
        engagedUsers: act.engagedUsers ?? 0,
        completedWorkouts: act.completedWorkouts ?? 0,
        completedMeals: act.completedMeals ?? 0,
        checkIns: act.checkIns ?? 0,
        byGoal: goalRows as Array<{ code: string; count: number }>,
        byLevel: levelRows as Array<{ code: string; count: number }>,
        topPrograms: topProgramRows as Array<{
          programId: string;
          title: string;
          activeSubscribers: number;
        }>,
      },
    };
  }

  async updateStatus(userId: string, nextStatus: 'ACTIVE' | 'SUSPENDED') {
    return this.db.transaction(async (m) => {
      const [user] = await query(
        m,
        `SELECT
           u.id,
           u.status,
           EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_code = 'ADMIN') AS "isAdmin"
         FROM users u
         WHERE u.id = $1
         FOR UPDATE`,
        [userId],
      );

      if (!user) throw new ApiError('USER_NOT_FOUND', 404, 'User not found.');
      if (user.isAdmin) {
        throw new ApiError(
          'CANNOT_MODIFY_ADMIN',
          403,
          'Administrator accounts cannot be modified from trainee management.',
        );
      }
      if (user.status === 'DELETION_PENDING') {
        throw new ApiError(
          'USER_DELETION_PENDING',
          409,
          'This account is already queued for deletion.',
        );
      }

      await query(m, `UPDATE users SET status = $2 WHERE id = $1`, [
        userId,
        nextStatus,
      ]);

      if (nextStatus === 'SUSPENDED') {
        await query(
          m,
          `UPDATE auth_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
          [userId],
        );
        await query(
          m,
          `UPDATE auth_refresh_tokens SET revoked_at = now()
           WHERE session_id IN (SELECT id FROM auth_sessions WHERE user_id = $1)
             AND revoked_at IS NULL`,
          [userId],
        );
        await query(m, `DELETE FROM user_push_tokens WHERE user_id = $1`, [
          userId,
        ]);
      }

      return { id: userId, status: nextStatus };
    });
  }

  async deleteTrainee(userId: string) {
    const cleanup = await this.db.transaction(async (m) => {
      const [user] = await query(
        m,
        `SELECT
           u.id,
           EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_code = 'ADMIN') AS "isAdmin"
         FROM users u
         WHERE u.id = $1
         FOR UPDATE`,
        [userId],
      );

      if (!user) throw new ApiError('USER_NOT_FOUND', 404, 'User not found.');
      if (user.isAdmin) {
        throw new ApiError(
          'CANNOT_DELETE_ADMIN',
          403,
          'Administrator accounts cannot be deleted.',
        );
      }

      const assets = (await query(
        m,
        `SELECT storage_key, upload_key FROM media_assets WHERE owner_user_id = $1`,
        [userId],
      )) as Array<{ storage_key: string; upload_key: string }>;
      const identities = (await query(
        m,
        `SELECT provider_refresh_token_encrypted
         FROM auth_identities
         WHERE user_id = $1 AND provider = 'APPLE' AND provider_refresh_token_encrypted IS NOT NULL`,
        [userId],
      )) as Array<{ provider_refresh_token_encrypted: string }>;

      if (this.subscriptions) {
        await this.subscriptions.recordTrialGrantsForUser(m, userId);
      }
      await query(
        m,
        `UPDATE account_deletions
         SET status = 'COMPLETED', completed_at = now()
         WHERE user_id = $1 AND status = 'PENDING'`,
        [userId],
      );
      await query(m, `DELETE FROM users WHERE id = $1`, [userId]);
      return { assets, identities };
    });

    if (this.media && cleanup.assets.length > 0) {
      for (const asset of cleanup.assets) {
        await this.media.erase(asset.storage_key).catch((err) => {
          if (process.env.NODE_ENV !== 'test') {
            console.warn(
              `[admin-users] Failed to erase storage object for deleted trainee ${userId}:`,
              err instanceof Error ? err.message : String(err),
            );
          }
        });
        if (asset.upload_key && asset.upload_key !== asset.storage_key) {
          await this.media.erase(asset.upload_key).catch((err) => {
            if (process.env.NODE_ENV !== 'test') {
              console.warn(
                `[admin-users] Failed to erase upload object for deleted trainee ${userId}:`,
                err instanceof Error ? err.message : String(err),
              );
            }
          });
        }
      }
    }
    if (this.social && cleanup.identities.length > 0) {
      for (const identity of cleanup.identities) {
        await this.social
          .revokeApple(identity.provider_refresh_token_encrypted)
          .catch((err) => {
            if (process.env.NODE_ENV !== 'test') {
              console.warn(
                `[admin-users] Failed to revoke Apple token for deleted trainee ${userId}:`,
                err instanceof Error ? err.message : String(err),
              );
            }
          });
      }
    }
    return { deleted: true, id: userId };
  }
}

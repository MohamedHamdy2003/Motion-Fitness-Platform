import {
  Inject,
  Injectable,
  OnApplicationBootstrap,
  OnApplicationShutdown,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import * as os from 'node:os';
import { DataSource } from 'typeorm';
import { environment } from '../../config/environment';
import { query } from '../../infrastructure/database/query';
import { AdminEventsService } from '../../infrastructure/realtime/admin-events.service';

const processStartedAt = new Date().toISOString();
const HOSTINGER_BILLING_CACHE_MS = 6 * 60 * 60 * 1000;
const STORAGE_PROBE_CACHE_MS = 30_000;

export interface HostingerRenewalInfo {
  source: 'api' | 'date' | 'billing_day' | 'unconfigured';
  nextRenewalDate: string | null;
  daysRemaining: number | null;
  autoRenew: boolean | null;
  planName: string | null;
}

function utcDaysUntil(targetMs: number, nowMs = Date.now()): number {
  const startOfTodayUtc = Date.UTC(
    new Date(nowMs).getUTCFullYear(),
    new Date(nowMs).getUTCMonth(),
    new Date(nowMs).getUTCDate(),
  );
  const startOfTargetUtc = Date.UTC(
    new Date(targetMs).getUTCFullYear(),
    new Date(targetMs).getUTCMonth(),
    new Date(targetMs).getUTCDate(),
  );
  return Math.round((startOfTargetUtc - startOfTodayUtc) / 86_400_000);
}

function computeNextMonthlyBillingDate(
  billingDay: number,
  now = new Date(),
): { isoDate: string; daysRemaining: number } {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const today = now.getUTCDate();
  const daysInThisMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const clampedThisMonth = Math.min(billingDay, daysInThisMonth);

  let targetYear = year;
  let targetMonth = month;
  let targetDay = clampedThisMonth;
  if (today > clampedThisMonth) {
    targetMonth += 1;
    if (targetMonth > 11) {
      targetMonth = 0;
      targetYear += 1;
    }
    const daysInNextMonth = new Date(
      Date.UTC(targetYear, targetMonth + 1, 0),
    ).getUTCDate();
    targetDay = Math.min(billingDay, daysInNextMonth);
  }
  const targetMs = Date.UTC(targetYear, targetMonth, targetDay);
  return {
    isoDate: new Date(targetMs).toISOString().slice(0, 10),
    daysRemaining: utcDaysUntil(targetMs, now.getTime()),
  };
}

@Injectable()
export class AnalyticsService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private timer?: NodeJS.Timeout;
  private inFlight: Promise<unknown> | null = null;
  private lastAiModel: string | null = null;
  private lastAiUptimeSeconds: number | null = null;
  private hostingerRenewalCache: {
    expiresAt: number;
    value: HostingerRenewalInfo;
  } | null = null;
  private storageProbeCache: {
    expiresAt: number;
    status: 'UP' | 'DOWN' | 'CONFIGURED' | 'NOT_CONFIGURED';
    latencyMs: number | null;
  } | null = null;

  constructor(
    @Inject(DataSource) private readonly db: DataSource,
    @Optional()
    @Inject(AdminEventsService)
    private readonly events?: AdminEventsService,
  ) {}

  onApplicationBootstrap() {
    if (environment().NODE_ENV !== 'test') {
      const runTick = () => {
        if (this.inFlight) return;
        this.inFlight = this.runAndRecordUptimeCheck()
          .catch(() => undefined)
          .finally(() => {
            this.inFlight = null;
          });
      };
      runTick();
      this.timer = setInterval(runTick, 60_000).unref();
    }
  }

  async onApplicationShutdown() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    if (this.inFlight) {
      await Promise.race([
        this.inFlight,
        new Promise((resolve) => setTimeout(resolve, 4000).unref()),
      ]);
    }
  }

  private resolveAiHealthUrl(): string | null {
    const e = environment();
    if (!e.AI_SERVICE_TOKEN || e.AI_RETENTION_APPROVED !== 'true') {
      return null;
    }
    const candidate = e.AI_MATCHING_URL || e.AI_FITTING_URL || e.AI_REWRITE_URL;
    if (!candidate || !URL.canParse(candidate)) return null;
    const url = new URL(candidate);
    return `${url.origin}/health`;
  }

  async probeLiveHealth() {
    const dbStart = Date.now();
    let databaseOk = false;
    let databaseLatencyMs = 0;
    try {
      await query(this.db, 'SELECT 1');
      databaseOk = true;
      databaseLatencyMs = Date.now() - dbStart;
    } catch {
      databaseOk = false;
      databaseLatencyMs = Date.now() - dbStart;
    }

    const aiHealthUrl = this.resolveAiHealthUrl();
    let aiServiceStatus: 'UP' | 'DOWN' | 'NOT_CONFIGURED' = 'NOT_CONFIGURED';
    let aiServiceLatencyMs: number | null = null;
    let aiModel: string | null = null;
    let aiUptimeSeconds: number | null = null;

    if (aiHealthUrl) {
      const aiStart = Date.now();
      try {
        const res = await fetch(aiHealthUrl, {
          method: 'GET',
          signal: AbortSignal.timeout(4000),
        });
        aiServiceLatencyMs = Date.now() - aiStart;
        if (res.ok) {
          aiServiceStatus = 'UP';
          const body = (await res.json().catch(() => null)) as {
            model?: string;
            uptimeSeconds?: number;
          } | null;
          aiModel = body?.model ?? null;
          aiUptimeSeconds =
            typeof body?.uptimeSeconds === 'number' ? body.uptimeSeconds : null;
          if (aiModel) this.lastAiModel = aiModel;
          if (aiUptimeSeconds !== null) {
            this.lastAiUptimeSeconds = aiUptimeSeconds;
          }
        } else {
          aiServiceStatus = 'DOWN';
        }
      } catch {
        aiServiceLatencyMs = Date.now() - aiStart;
        aiServiceStatus = 'DOWN';
      }
    }

    return {
      database: {
        ok: databaseOk,
        latencyMs: databaseLatencyMs,
      },
      aiService: {
        status: aiServiceStatus,
        latencyMs: aiServiceLatencyMs,
        model: aiModel,
        uptimeSeconds: aiUptimeSeconds,
      },
      apiUptimeSeconds: Math.floor(process.uptime()),
      checkedAt: new Date().toISOString(),
    };
  }

  async runAndRecordUptimeCheck() {
    const live = await this.probeLiveHealth();
    const id = randomUUID();
    await query(
      this.db,
      `INSERT INTO uptime_checks(
         id, database_ok, database_latency_ms,
         ai_service_status, ai_service_latency_ms, api_uptime_seconds
       )
       VALUES($1,$2,$3,$4,$5,$6)`,
      [
        id,
        live.database.ok,
        live.database.latencyMs,
        live.aiService.status,
        live.aiService.latencyMs,
        live.apiUptimeSeconds,
      ],
    );
    this.events?.emit('analytics');
    return { id, ...live };
  }

  private async probeStorageHealth(): Promise<{
    status: 'UP' | 'DOWN' | 'CONFIGURED' | 'NOT_CONFIGURED';
    latencyMs: number | null;
  }> {
    const e = environment();
    const configured = Boolean(
      e.S3_BUCKET && e.S3_ACCESS_KEY_ID && e.S3_SECRET_ACCESS_KEY,
    );
    if (!configured) return { status: 'NOT_CONFIGURED', latencyMs: null };
    if (
      e.NODE_ENV === 'test' ||
      !e.S3_ENDPOINT ||
      !URL.canParse(e.S3_ENDPOINT)
    ) {
      return { status: 'CONFIGURED', latencyMs: null };
    }
    if (
      this.storageProbeCache &&
      Date.now() < this.storageProbeCache.expiresAt
    ) {
      return {
        status: this.storageProbeCache.status,
        latencyMs: this.storageProbeCache.latencyMs,
      };
    }
    const origin = new URL(e.S3_ENDPOINT).origin;
    const start = Date.now();
    try {
      const res = await fetch(`${origin}/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(2000),
      });
      const result = {
        status: res.ok ? ('UP' as const) : ('DOWN' as const),
        latencyMs: Date.now() - start,
      };
      this.storageProbeCache = {
        expiresAt: Date.now() + STORAGE_PROBE_CACHE_MS,
        ...result,
      };
      return result;
    } catch {
      const result = { status: 'DOWN' as const, latencyMs: Date.now() - start };
      this.storageProbeCache = {
        expiresAt: Date.now() + STORAGE_PROBE_CACHE_MS,
        ...result,
      };
      return result;
    }
  }

  private async resolveHostingerRenewal(): Promise<HostingerRenewalInfo> {
    const e = environment();
    const fallbackFromEnv = (): HostingerRenewalInfo => {
      if (e.HOSTINGER_RENEWAL_DATE) {
        const ms = Date.parse(`${e.HOSTINGER_RENEWAL_DATE}T00:00:00Z`);
        if (Number.isFinite(ms)) {
          return {
            source: 'date',
            nextRenewalDate: e.HOSTINGER_RENEWAL_DATE,
            daysRemaining: utcDaysUntil(ms),
            autoRenew: null,
            planName: null,
          };
        }
      }
      if (typeof e.HOSTINGER_BILLING_DAY === 'number') {
        const next = computeNextMonthlyBillingDate(e.HOSTINGER_BILLING_DAY);
        return {
          source: 'billing_day',
          nextRenewalDate: next.isoDate,
          daysRemaining: next.daysRemaining,
          autoRenew: null,
          planName: null,
        };
      }
      return {
        source: 'unconfigured',
        nextRenewalDate: null,
        daysRemaining: null,
        autoRenew: null,
        planName: null,
      };
    };

    if (!e.HOSTINGER_API_TOKEN || e.NODE_ENV === 'test') {
      return fallbackFromEnv();
    }

    if (
      this.hostingerRenewalCache &&
      Date.now() < this.hostingerRenewalCache.expiresAt
    ) {
      return this.hostingerRenewalCache.value;
    }

    try {
      const res = await fetch(
        'https://developers.hostinger.com/api/billing/v1/subscriptions',
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${e.HOSTINGER_API_TOKEN}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(4000),
        },
      );
      if (!res.ok) return fallbackFromEnv();
      const body = (await res.json().catch(() => null)) as
        | Array<{
            id?: string;
            name?: string;
            status?: string;
            expires_at?: string;
            is_auto_renewed?: boolean;
          }>
        | {
            data?: Array<{
              id?: string;
              name?: string;
              status?: string;
              expires_at?: string;
              is_auto_renewed?: boolean;
            }>;
          }
        | null;
      const list = Array.isArray(body)
        ? body
        : Array.isArray(body?.data)
          ? body.data
          : [];
      const active = list.filter(
        (sub) =>
          sub &&
          typeof sub.expires_at === 'string' &&
          (!sub.status || sub.status.toLowerCase() === 'active'),
      );
      const chosen =
        (e.HOSTINGER_SUBSCRIPTION_ID
          ? list.find((s) => String(s.id) === e.HOSTINGER_SUBSCRIPTION_ID)
          : undefined) ??
        active.find((s) => /vps|kvm/i.test(String(s.name || ''))) ??
        active[0];

      if (
        chosen?.expires_at &&
        Number.isFinite(Date.parse(chosen.expires_at))
      ) {
        const ms = Date.parse(chosen.expires_at);
        const value: HostingerRenewalInfo = {
          source: 'api',
          nextRenewalDate: new Date(ms).toISOString().slice(0, 10),
          daysRemaining: utcDaysUntil(ms),
          autoRenew:
            typeof chosen.is_auto_renewed === 'boolean'
              ? chosen.is_auto_renewed
              : null,
          planName: typeof chosen.name === 'string' ? chosen.name : null,
        };
        this.hostingerRenewalCache = {
          expiresAt: Date.now() + HOSTINGER_BILLING_CACHE_MS,
          value,
        };
        return value;
      }
    } catch {
      // Fall through cleanly to local env config without breaking System Health.
    }
    return fallbackFromEnv();
  }

  async overview(days: number, live = false) {
    const e = environment();
    const [
      platformRows,
      summaryRows,
      byOperationRows,
      dailySeriesRows,
      recentCallsRows,
      availabilityRows,
      recentChecksRows,
      storageHealth,
      hostingerRenewal,
    ] = await Promise.all([
      query(
        this.db,
        `SELECT
           (SELECT count(*)::integer FROM users u WHERE NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id=u.id AND ur.role_code='ADMIN')) AS "totalUsers",
           (SELECT count(*)::integer FROM users u WHERE u.status='ACTIVE' AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id=u.id AND ur.role_code='ADMIN')) AS "activeUsers",
           (SELECT count(*)::integer FROM user_profiles up WHERE up.onboarded_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id=up.user_id AND ur.role_code='ADMIN')) AS "onboardedUsers",
           (SELECT count(*)::integer FROM program_enrollments pe WHERE pe.ended_at IS NULL AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id=pe.user_id AND ur.role_code='ADMIN')) AS "activeEnrollments",
           (SELECT count(DISTINCT pv.program_id)::integer FROM program_versions pv JOIN programs p ON p.id=pv.program_id WHERE pv.status='PUBLISHED' AND pv.deleted_at IS NULL AND p.deleted_at IS NULL AND NOT p.archived) AS "publishedPrograms",
           (SELECT count(*)::integer FROM workout_sessions ws WHERE ws.status='COMPLETED' AND ws.completed_at >= now() - ($1 * interval '1 day') AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id=ws.user_id AND ur.role_code='ADMIN')) AS "completedWorkouts",
           (SELECT count(*)::integer FROM scheduled_meals sm JOIN nutrition_days nd ON nd.id=sm.nutrition_day_id JOIN program_enrollments pe ON pe.id=nd.enrollment_id WHERE sm.status='COMPLETED' AND sm.completed_at >= now() - ($1 * interval '1 day') AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id=pe.user_id AND ur.role_code='ADMIN')) AS "completedMeals",
           (SELECT count(*)::integer FROM user_check_ins uc WHERE uc.created_at >= now() - ($1 * interval '1 day') AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id=uc.user_id AND ur.role_code='ADMIN')) AS "checkIns"`,
        [days],
      ),
      query(
        this.db,
        `SELECT
           count(*)::integer AS "totalRequests",
           count(*) FILTER (WHERE status='SUCCEEDED')::integer AS "succeededRequests",
           count(*) FILTER (WHERE status='FAILED')::integer AS "failedRequests",
           count(*) FILTER (WHERE status='FAILED' AND created_at >= now() - interval '24 hours')::integer AS "failedLast24h",
           coalesce(sum(input_tokens), 0)::bigint::text AS "totalInputTokens",
           coalesce(sum(output_tokens), 0)::bigint::text AS "totalOutputTokens",
           coalesce(sum(total_tokens), 0)::bigint::text AS "totalTokens",
           coalesce(sum(estimated_cost_usd), 0)::numeric(12,6)::text AS "estimatedCostUsd",
           coalesce(round(avg(latency_ms)), 0)::integer AS "avgLatencyMs",
           coalesce(round(percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)), 0)::integer AS "p95LatencyMs"
         FROM ai_usage_logs
         WHERE created_at >= now() - ($1 * interval '1 day')`,
        [days],
      ),
      query(
        this.db,
        `SELECT
           operation,
           count(*)::integer AS requests,
           count(*) FILTER (WHERE status='SUCCEEDED')::integer AS succeeded,
           count(*) FILTER (WHERE status='FAILED')::integer AS failed,
           coalesce(sum(input_tokens), 0)::bigint::text AS "inputTokens",
           coalesce(sum(output_tokens), 0)::bigint::text AS "outputTokens",
           coalesce(sum(total_tokens), 0)::bigint::text AS "totalTokens",
           coalesce(sum(estimated_cost_usd), 0)::numeric(12,6)::text AS "estimatedCostUsd",
           coalesce(round(avg(latency_ms)), 0)::integer AS "avgLatencyMs"
         FROM ai_usage_logs
         WHERE created_at >= now() - ($1 * interval '1 day')
         GROUP BY operation
         ORDER BY requests DESC, operation ASC`,
        [days],
      ),
      query(
        this.db,
        `SELECT
           to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS date,
           count(*)::integer AS requests,
           count(*) FILTER (WHERE status='FAILED')::integer AS failed,
           coalesce(sum(input_tokens), 0)::bigint::text AS "inputTokens",
           coalesce(sum(output_tokens), 0)::bigint::text AS "outputTokens",
           coalesce(sum(total_tokens), 0)::bigint::text AS "totalTokens",
           coalesce(sum(estimated_cost_usd), 0)::numeric(12,6)::text AS "estimatedCostUsd"
         FROM ai_usage_logs
         WHERE created_at >= now() - ($1 * interval '1 day')
         GROUP BY 1
         ORDER BY 1 ASC`,
        [days],
      ),
      query(
        this.db,
        `SELECT
           id, operation, model, status,
           input_tokens AS "inputTokens",
           output_tokens AS "outputTokens",
           total_tokens AS "totalTokens",
           estimated_cost_usd::text AS "estimatedCostUsd",
           latency_ms AS "latencyMs",
           failure_code AS "failureCode",
           created_at AS "createdAt"
         FROM ai_usage_logs
         ORDER BY created_at DESC, id DESC
         LIMIT 50`,
      ),
      query(
        this.db,
        `SELECT
           count(*)::integer AS "totalChecks",
           count(*) FILTER (WHERE database_ok)::integer AS "databaseUpChecks",
           count(*) FILTER (WHERE ai_service_status='UP')::integer AS "aiUpChecks",
           count(*) FILTER (WHERE ai_service_status IN ('UP','DOWN'))::integer AS "aiConfiguredChecks",
           coalesce(round(avg(database_latency_ms)), 0)::integer AS "avgDatabaseLatencyMs",
           coalesce(round(avg(ai_service_latency_ms) FILTER (WHERE ai_service_latency_ms IS NOT NULL)), 0)::integer AS "avgAiLatencyMs"
         FROM uptime_checks
         WHERE checked_at >= now() - interval '24 hours'`,
      ),
      query(
        this.db,
        `SELECT
           id, database_ok AS "databaseOk",
           database_latency_ms AS "databaseLatencyMs",
           ai_service_status AS "aiServiceStatus",
           ai_service_latency_ms AS "aiServiceLatencyMs",
           api_uptime_seconds AS "apiUptimeSeconds",
           checked_at AS "checkedAt"
         FROM uptime_checks
         ORDER BY checked_at DESC
         LIMIT 24`,
      ),
      this.probeStorageHealth(),
      this.resolveHostingerRenewal(),
    ]);

    const latestCheck = recentChecksRows[0] as
      | {
          databaseOk: boolean;
          databaseLatencyMs: number;
          aiServiceStatus: 'UP' | 'DOWN' | 'NOT_CONFIGURED';
          aiServiceLatencyMs: number | null;
          apiUptimeSeconds: number;
          checkedAt: string;
        }
      | undefined;
    const liveStatus =
      live || !latestCheck
        ? await this.probeLiveHealth()
        : {
            database: {
              ok: Boolean(latestCheck.databaseOk),
              latencyMs: latestCheck.databaseLatencyMs ?? 0,
            },
            aiService: {
              status: latestCheck.aiServiceStatus,
              latencyMs: latestCheck.aiServiceLatencyMs ?? null,
              model:
                this.lastAiModel ??
                (recentCallsRows[0]?.model as string | undefined) ??
                null,
              uptimeSeconds: this.lastAiUptimeSeconds,
            },
            apiUptimeSeconds: Math.floor(process.uptime()),
            checkedAt: latestCheck.checkedAt,
          };

    const rawSummary = summaryRows[0];
    const totalRequests = rawSummary?.totalRequests ?? 0;
    const succeededRequests = rawSummary?.succeededRequests ?? 0;
    const failedRequests = rawSummary?.failedRequests ?? 0;
    const successRate =
      totalRequests > 0
        ? Number(((succeededRequests / totalRequests) * 100).toFixed(2))
        : 100;
    const errorRatePct =
      totalRequests > 0
        ? Number(((failedRequests / totalRequests) * 100).toFixed(2))
        : 0;
    const estimatedCostUsd = Number(rawSummary?.estimatedCostUsd ?? 0);
    const projectedMonthlyCostUsd = Number(
      ((estimatedCostUsd / Math.max(1, days)) * 30).toFixed(6),
    );

    const avail = availabilityRows[0];
    const totalChecks = avail?.totalChecks ?? 0;
    const databaseUptimePct =
      totalChecks > 0
        ? Number(((avail.databaseUpChecks / totalChecks) * 100).toFixed(2))
        : liveStatus.database.ok
          ? 100
          : 0;
    const aiServiceUptimePct =
      avail?.aiConfiguredChecks > 0
        ? Number(
            ((avail.aiUpChecks / avail.aiConfiguredChecks) * 100).toFixed(2),
          )
        : liveStatus.aiService.status === 'UP'
          ? 100
          : null;

    const hostingerStatus = storageHealth.status === 'DOWN' ? 'DEGRADED' : 'UP';
    const fcmConfigured = Boolean(
      e.FCM_SERVICE_ACCOUNT_BASE64 ||
      (e.FCM_PROJECT_ID && e.FCM_CLIENT_EMAIL && e.FCM_PRIVATE_KEY),
    );

    const integrations = {
      hostinger: hostingerStatus,
      database: liveStatus.database.ok ? 'CONNECTED' : 'ERROR',
      geminiAi:
        e.AI_RETENTION_APPROVED === 'true' &&
        Boolean(e.AI_SERVICE_TOKEN) &&
        Boolean(e.AI_MATCHING_URL || e.AI_FITTING_URL || e.AI_REWRITE_URL)
          ? liveStatus.aiService.status
          : 'NOT_CONFIGURED',
      email: ['resend', 'smtp'].includes(e.MAIL_MODE)
        ? `CONFIGURED (${e.MAIL_MODE.toUpperCase()})`
        : e.MAIL_MODE === 'capture'
          ? 'LOCAL_CAPTURE'
          : 'NOT_CONFIGURED',
      s3Storage: storageHealth.status,
      fcmPush: fcmConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
      googleOAuth: e.GOOGLE_CLIENT_IDS ? 'CONFIGURED' : 'NOT_CONFIGURED',
      appleOAuth:
        e.APPLE_CLIENT_IDS &&
        e.APPLE_TEAM_ID &&
        e.APPLE_KEY_ID &&
        e.APPLE_PRIVATE_KEY &&
        e.APPLE_ENCRYPTION_KEY
          ? 'CONFIGURED'
          : 'NOT_CONFIGURED',
      accountDeletionRetention:
        e.DELETION_RETENTION_APPROVED === 'true' ? 'APPROVED' : 'NOT_APPROVED',
    };

    return {
      periodDays: days,
      platform: platformRows[0],
      geminiUsage: {
        summary: {
          totalRequests,
          succeededRequests,
          failedRequests,
          failedLast24h: rawSummary?.failedLast24h ?? 0,
          latestCallFailed: recentCallsRows[0]?.status === 'FAILED',
          successRate,
          errorRatePct,
          totalInputTokens: Number(rawSummary?.totalInputTokens ?? 0),
          totalOutputTokens: Number(rawSummary?.totalOutputTokens ?? 0),
          totalTokens: Number(rawSummary?.totalTokens ?? 0),
          estimatedCostUsd,
          projectedMonthlyCostUsd,
          avgLatencyMs: rawSummary?.avgLatencyMs ?? 0,
          p95LatencyMs: rawSummary?.p95LatencyMs ?? 0,
        },
        byOperation: byOperationRows.map(
          (row: {
            operation: string;
            requests: number;
            succeeded: number;
            failed: number;
            inputTokens: string;
            outputTokens: string;
            totalTokens: string;
            estimatedCostUsd: string;
            avgLatencyMs: number;
          }) => ({
            ...row,
            inputTokens: Number(row.inputTokens),
            outputTokens: Number(row.outputTokens),
            totalTokens: Number(row.totalTokens),
            estimatedCostUsd: Number(row.estimatedCostUsd),
          }),
        ),
        dailySeries: dailySeriesRows.map(
          (row: {
            date: string;
            requests: number;
            failed: number;
            inputTokens: string;
            outputTokens: string;
            totalTokens: string;
            estimatedCostUsd: string;
          }) => ({
            ...row,
            inputTokens: Number(row.inputTokens),
            outputTokens: Number(row.outputTokens),
            totalTokens: Number(row.totalTokens),
            estimatedCostUsd: Number(row.estimatedCostUsd),
          }),
        ),
        recentCalls: recentCallsRows.map(
          (row: { estimatedCostUsd: string }) => ({
            ...row,
            estimatedCostUsd: Number(row.estimatedCostUsd),
          }),
        ),
      },
      uptime: {
        apiUptimeSeconds: Math.floor(process.uptime()),
        startedAt: processStartedAt,
        memoryRssMb: Number(
          (process.memoryUsage().rss / (1024 * 1024)).toFixed(1),
        ),
        nodeVersion: process.version,
        hostinger: {
          status: hostingerStatus,
          storageStatus: storageHealth.status,
          storageLatencyMs: storageHealth.latencyMs,
          vpsUptimeSeconds: Math.floor(os.uptime()),
          cpuCount: os.cpus().length,
          totalMemoryGb: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
          renewal: hostingerRenewal,
        },
        liveStatus,
        availability24h: {
          totalChecks,
          databaseUptimePct,
          aiServiceUptimePct,
          avgDatabaseLatencyMs: avail?.avgDatabaseLatencyMs ?? 0,
          avgAiLatencyMs: avail?.avgAiLatencyMs ?? 0,
        },
        recentChecks: recentChecksRows,
        integrations,
      },
    };
  }
}

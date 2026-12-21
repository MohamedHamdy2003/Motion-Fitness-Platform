import { DataSource, EntityManager } from 'typeorm';
import { ApiError } from '../../common/http';
import { query } from '../../infrastructure/database/query';

export const REONBOARDING_CORRECTION_WINDOW_DAYS = 7;

export type ReonboardingMode = 'INITIAL' | 'CORRECTION' | 'POST_COMPLETION';

export type ReonboardingAllowedReason =
  'INITIAL' | 'CORRECTION_WINDOW' | 'PROGRAM_COMPLETED';

export type ReonboardingLockedReason =
  'CORRECTION_ALREADY_USED' | 'CORRECTION_WINDOW_EXPIRED';

export interface ReonboardingStatus {
  allowed: boolean;
  reason: ReonboardingAllowedReason | null;
  lockedReason: ReonboardingLockedReason | null;
  programCompleted: boolean;
  completedMonthsCount: number;
  totalMonthsCount: number;
  correctionUsed: boolean;
  correctionUsedAt: string | null;
  correctionWindowDays: number;
  correctionWindowEndsOn: string | null;
  correctionDaysRemaining: number | null;
}

export interface ActiveEnrollmentContext {
  enrollmentId: string;
  recommendationRunId: string;
  programVersionId: string;
  startsOn: string;
  localToday: string;
  timezone: string;
  programTrainingDaysPerWeek: number;
  origin: ReonboardingMode;
  totalMonthsCount: number;
  completedMonthsCount: number;
  isCompleted: boolean;
  programChangeCount: number;
  programChangeUsedAt: string | null;
}

function parseIsoDayUtcMs(isoDate: string): number {
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

function addDaysIso(isoDate: string, days: number): string {
  return new Date(parseIsoDayUtcMs(isoDate) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

export function computeReonboardingStatus(
  ctx: ActiveEnrollmentContext | null,
): ReonboardingStatus {
  if (!ctx) {
    return {
      allowed: true,
      reason: 'INITIAL',
      lockedReason: null,
      programCompleted: false,
      completedMonthsCount: 0,
      totalMonthsCount: 0,
      correctionUsed: false,
      correctionUsedAt: null,
      correctionWindowDays: REONBOARDING_CORRECTION_WINDOW_DAYS,
      correctionWindowEndsOn: null,
      correctionDaysRemaining: null,
    };
  }

  const correctionUsed =
    ctx.programChangeCount >= 1 || ctx.origin === 'CORRECTION';

  if (ctx.isCompleted) {
    return {
      allowed: true,
      reason: 'PROGRAM_COMPLETED',
      lockedReason: null,
      programCompleted: true,
      completedMonthsCount: ctx.completedMonthsCount,
      totalMonthsCount: ctx.totalMonthsCount,
      correctionUsed,
      correctionUsedAt: ctx.programChangeUsedAt,
      correctionWindowDays: REONBOARDING_CORRECTION_WINDOW_DAYS,
      correctionWindowEndsOn: null,
      correctionDaysRemaining: null,
    };
  }

  const windowEndsOn = addDaysIso(
    ctx.startsOn,
    REONBOARDING_CORRECTION_WINDOW_DAYS - 1,
  );
  const daysElapsed = Math.max(
    0,
    Math.floor(
      (parseIsoDayUtcMs(ctx.localToday) - parseIsoDayUtcMs(ctx.startsOn)) /
        86_400_000,
    ),
  );
  const daysRemaining = Math.max(
    0,
    REONBOARDING_CORRECTION_WINDOW_DAYS - daysElapsed,
  );

  if (correctionUsed) {
    return {
      allowed: false,
      reason: null,
      lockedReason: 'CORRECTION_ALREADY_USED',
      programCompleted: false,
      completedMonthsCount: ctx.completedMonthsCount,
      totalMonthsCount: ctx.totalMonthsCount,
      correctionUsed: true,
      correctionUsedAt: ctx.programChangeUsedAt,
      correctionWindowDays: REONBOARDING_CORRECTION_WINDOW_DAYS,
      correctionWindowEndsOn: null,
      correctionDaysRemaining: 0,
    };
  }

  if (daysRemaining > 0) {
    return {
      allowed: true,
      reason: 'CORRECTION_WINDOW',
      lockedReason: null,
      programCompleted: false,
      completedMonthsCount: ctx.completedMonthsCount,
      totalMonthsCount: ctx.totalMonthsCount,
      correctionUsed: false,
      correctionUsedAt: null,
      correctionWindowDays: REONBOARDING_CORRECTION_WINDOW_DAYS,
      correctionWindowEndsOn: windowEndsOn,
      correctionDaysRemaining: daysRemaining,
    };
  }

  return {
    allowed: false,
    reason: null,
    lockedReason: 'CORRECTION_WINDOW_EXPIRED',
    programCompleted: false,
    completedMonthsCount: ctx.completedMonthsCount,
    totalMonthsCount: ctx.totalMonthsCount,
    correctionUsed: false,
    correctionUsedAt: null,
    correctionWindowDays: REONBOARDING_CORRECTION_WINDOW_DAYS,
    correctionWindowEndsOn: windowEndsOn,
    correctionDaysRemaining: 0,
  };
}

export function assertReonboardingAllowed(
  status: ReonboardingStatus,
): ReonboardingMode {
  if (status.allowed && status.reason === 'INITIAL') return 'INITIAL';
  if (status.allowed && status.reason === 'CORRECTION_WINDOW')
    return 'CORRECTION';
  if (status.allowed && status.reason === 'PROGRAM_COMPLETED')
    return 'POST_COMPLETION';
  if (status.lockedReason === 'CORRECTION_ALREADY_USED') {
    throw new ApiError(
      'PROGRAM_CHANGE_LIMIT_REACHED',
      409,
      'You have already used your one-time onboarding correction for this program. Complete all months of your current program to start a new onboarding.',
      status,
    );
  }
  throw new ApiError(
    'REONBOARDING_WINDOW_EXPIRED',
    409,
    `Re-onboarding is only allowed within the first ${status.correctionWindowDays} days of starting a program, or after completing all months of your current program.`,
    status,
  );
}

export async function loadActiveEnrollmentContext(
  db: DataSource | EntityManager,
  userId: string,
  referenceTimestamp?: Date,
): Promise<ActiveEnrollmentContext | null> {
  const [row] = await query(
    db,
    `SELECT
       e.id AS "enrollmentId",
       e.recommendation_run_id AS "recommendationRunId",
       e.program_version_id AS "programVersionId",
       e.starts_on::text AS "startsOn",
       COALESCE(e.initial_timezone, e.timezone) AS timezone,
       (COALESCE($2::timestamptz, now()) AT TIME ZONE COALESCE(e.initial_timezone, e.timezone))::date::text AS "localToday",
       pv.training_days_per_week AS "programTrainingDaysPerWeek",
       e.origin,
       COALESCE(up.program_change_count, 0)::integer AS "programChangeCount",
       up.program_change_used_at AS "programChangeUsedAt",
       (SELECT count(*)::integer FROM monthly_plans mp WHERE mp.program_version_id = e.program_version_id) AS "totalMonthsCount",
       (SELECT count(*)::integer FROM completed_training_months cm WHERE cm.enrollment_id = e.id) AS "completedMonthsCount"
     FROM program_enrollments e
     JOIN program_versions pv ON pv.id = e.program_version_id
     LEFT JOIN user_profiles up ON up.user_id = e.user_id
     WHERE e.user_id = $1 AND e.ended_at IS NULL
     ORDER BY e.created_at DESC
     LIMIT 1`,
    [userId, referenceTimestamp ?? null],
  );
  if (!row) return null;
  const totalMonthsCount = Number(row.totalMonthsCount ?? 0);
  const completedMonthsCount = Number(row.completedMonthsCount ?? 0);
  return {
    enrollmentId: row.enrollmentId as string,
    recommendationRunId: row.recommendationRunId as string,
    programVersionId: row.programVersionId as string,
    startsOn: String(row.startsOn).slice(0, 10),
    localToday: String(row.localToday).slice(0, 10),
    timezone: String(row.timezone),
    programTrainingDaysPerWeek: Number(row.programTrainingDaysPerWeek),
    origin: (row.origin as ReonboardingMode) || 'INITIAL',
    totalMonthsCount,
    completedMonthsCount,
    isCompleted:
      totalMonthsCount > 0 && completedMonthsCount >= totalMonthsCount,
    programChangeCount: Number(row.programChangeCount ?? 0),
    programChangeUsedAt: row.programChangeUsedAt
      ? new Date(row.programChangeUsedAt).toISOString()
      : null,
  };
}

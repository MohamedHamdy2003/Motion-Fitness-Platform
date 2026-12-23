import { Inject, Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { ApiError } from '../../common/http';
import { query } from '../../infrastructure/database/query';
import { ExerciseFittingService } from '../fitting/fitting.service';
import { fingerprint, matchingProfile } from '../matching/matching.contract';
import { ProgramEligibilityPolicy } from '../matching/program-eligibility.policy';
import { MediaService } from '../media/media.service';
import {
  PushNotificationPayload,
  PushNotificationService,
} from '../notifications/push-notification.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { assertAgeEligible } from '../profiles/profile.policy';
import {
  assertReonboardingAllowed,
  computeReonboardingStatus,
  loadActiveEnrollmentContext,
  ReonboardingMode,
} from './reonboarding.policy';

export type ScheduledDayDisplayStatus =
  | 'UPCOMING'
  | 'DUE_TODAY'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'EXEMPT'
  | 'MISSED'
  | 'REST_UPCOMING'
  | 'REST_TODAY'
  | 'REST_COMPLETED';

export function computeDaySchedulingMeta(input: {
  kind: 'TRAINING' | 'REST';
  status: 'SCHEDULED' | 'COMPLETED' | 'EXEMPT';
  sessionStatus: 'IN_PROGRESS' | 'COMPLETED' | 'ABANDONED' | null;
  date: string;
  localToday: string;
}) {
  const isToday = input.date === input.localToday;
  const isPast = input.date < input.localToday;
  const isFuture = input.date > input.localToday;
  const isDue = input.date <= input.localToday;
  const canStartWorkout =
    input.kind === 'TRAINING' && isDue && input.status === 'SCHEDULED';

  let displayStatus: ScheduledDayDisplayStatus;
  if (input.kind === 'REST') {
    displayStatus = isFuture
      ? 'REST_UPCOMING'
      : isToday
        ? 'REST_TODAY'
        : 'REST_COMPLETED';
  } else if (input.status === 'COMPLETED') {
    displayStatus = 'COMPLETED';
  } else if (input.status === 'EXEMPT') {
    displayStatus = 'EXEMPT';
  } else if (input.sessionStatus === 'IN_PROGRESS') {
    displayStatus = 'IN_PROGRESS';
  } else if (isFuture) {
    displayStatus = 'UPCOMING';
  } else if (isToday) {
    displayStatus = 'DUE_TODAY';
  } else {
    displayStatus = 'MISSED';
  }

  return {
    isDue,
    isToday,
    isPast,
    isFuture,
    canStartWorkout,
    displayStatus,
  };
}

@Injectable()
export class ProgramEnrollmentService {
  constructor(
    @Inject(DataSource) private readonly db: DataSource,
    @Inject(MediaService) private readonly media: MediaService,
    @Inject(ExerciseFittingService)
    private readonly fitting: ExerciseFittingService,
    @Optional()
    @Inject(PushNotificationService)
    private readonly push?: PushNotificationService,
    @Optional()
    @Inject(SubscriptionsService)
    private readonly subscriptions?: SubscriptionsService,
  ) {}

  // Matching holds the user lock and writes the validated decision in this transaction.
  async assignFirst(
    manager: EntityManager,
    userId: string,
    runId: string,
    programVersionId: string,
    triggerReason: ReonboardingMode = 'INITIAL',
    runCreatedAt?: Date,
  ): Promise<PushNotificationPayload | null> {
    const active = await loadActiveEnrollmentContext(
      manager,
      userId,
      runCreatedAt,
    );
    if (!active) {
      const { notification } = await this.createEnrollment(
        manager,
        userId,
        runId,
        programVersionId,
        triggerReason === 'POST_COMPLETION' ? 'POST_COMPLETION' : 'INITIAL',
      );
      return notification;
    }

    if (triggerReason === 'POST_COMPLETION') {
      if (!active.isCompleted) {
        return null;
      }
      await this.replaceActiveEnrollment(
        manager,
        userId,
        runId,
        programVersionId,
        'POST_COMPLETION',
      );
      const { notification } = await this.createEnrollment(
        manager,
        userId,
        runId,
        programVersionId,
        'POST_COMPLETION',
      );
      return notification;
    }

    if (triggerReason === 'CORRECTION') {
      const status = computeReonboardingStatus(active);
      if (!status.allowed || status.reason !== 'CORRECTION_WINDOW') {
        return null;
      }
      await this.replaceActiveEnrollment(
        manager,
        userId,
        runId,
        programVersionId,
        'CORRECTION',
      );
      const { notification } = await this.createEnrollment(
        manager,
        userId,
        runId,
        programVersionId,
        'CORRECTION',
      );
      return notification;
    }

    return null;
  }

  private async replaceActiveEnrollment(
    manager: EntityManager,
    userId: string,
    _runId: string,
    _programVersionId: string,
    origin: 'CORRECTION' | 'POST_COMPLETION',
  ) {
    await query(
      manager,
      `UPDATE workout_sessions SET status='ABANDONED'
       WHERE user_id=$1 AND status='IN_PROGRESS'`,
      [userId],
    );
    await query(
      manager,
      `UPDATE program_enrollments SET ended_at=now()
       WHERE user_id=$1 AND ended_at IS NULL`,
      [userId],
    );
    if (origin === 'CORRECTION') {
      await query(
        manager,
        `UPDATE user_profiles
         SET program_change_count = program_change_count + 1,
             program_change_used_at = now()
         WHERE user_id=$1`,
        [userId],
      );
    } else {
      await query(
        manager,
        `UPDATE user_profiles
         SET program_change_count = 0,
             program_change_used_at = NULL
         WHERE user_id=$1`,
        [userId],
      );
    }
  }

  private async createEnrollment(
    manager: EntityManager,
    userId: string,
    runId: string,
    programVersionId: string,
    origin: ReonboardingMode = 'INITIAL',
  ): Promise<{
    enrollmentId: string;
    notification: PushNotificationPayload | null;
  }> {
    const [enrollment] = await query(
      manager,
      `INSERT INTO program_enrollments(id,user_id,recommendation_run_id,program_version_id,starts_on,timezone,initial_timezone,training_weekdays,origin)
       SELECT $1,p.user_id,r.id,pv.id,(now() AT TIME ZONE p.timezone)::date,p.timezone,p.timezone,p.training_weekdays,$5
       FROM user_profiles p
       JOIN recommendation_runs r ON r.id=$3 AND r.user_id=p.user_id AND r.kind='USER' AND r.status='MATCH'
       JOIN program_versions pv ON pv.id=$4 AND r.decision->>'selectedProgramVersionId'=pv.id::text AND pv.status='PUBLISHED' AND pv.deleted_at IS NULL
       JOIN programs pg ON pg.id=pv.program_id AND NOT pg.archived AND pg.deleted_at IS NULL
       JOIN nutrition_plan_versions np ON np.id=pv.nutrition_plan_version_id AND np.status='PUBLISHED'
       WHERE p.user_id=$2 AND cardinality(p.training_weekdays)=pv.training_days_per_week
       FOR SHARE OF pg
       RETURNING id,starts_on::text`,
      [randomUUID(), userId, runId, programVersionId, origin],
    );
    if (!enrollment) throw this.scheduleUnavailable();

    await this.scheduleMonth(manager, enrollment.id, 1, enrollment.starts_on);
    await this.subscriptions?.startAppTrialIfEligible(manager, userId);
    const [notification] = (await query(
      manager,
      `INSERT INTO notifications(id,user_id,type,title,body,payload)
       SELECT $1,$2,'PROGRAM_READY','Your program is ready',
              'Your ' || pv.title || ' training and nutrition schedule is ready.',
              jsonb_build_object(
                'enrollmentId', $3::text,
                'recommendationRunId', $4::text,
                'programVersionId', pv.id::text,
                'title', pv.title,
                'origin', $6::text
              )
       FROM program_versions pv WHERE pv.id=$5
       RETURNING id, type, title, body, payload`,
      [randomUUID(), userId, enrollment.id, runId, programVersionId, origin],
    )) as PushNotificationPayload[];
    return {
      enrollmentId: enrollment.id as string,
      notification: notification ?? null,
    };
  }

  async acceptProgramChange(userId: string, recommendationRunId: string) {
    let pendingNotification: PushNotificationPayload | null = null;
    const result = await this.db.transaction(async (manager) => {
      const [user] = await query(
        manager,
        "SELECT id FROM users WHERE id=$1 AND status='ACTIVE' FOR UPDATE",
        [userId],
      );
      if (!user) throw new ApiError('ACCOUNT_UNAVAILABLE', 403);
      await this.subscriptions?.assertActiveOrInitialAccess(userId, manager);

      const active = await loadActiveEnrollmentContext(manager, userId);
      if (active?.recommendationRunId === recommendationRunId) {
        return this.readCurrent(manager, userId);
      }

      const reonboarding = computeReonboardingStatus(active);
      const mode = assertReonboardingAllowed(reonboarding);

      const [latestRun] = await query(
        manager,
        `SELECT id,status,ruleset_id,input_hash,candidates,
                decision->>'selectedProgramVersionId' AS "selectedProgramVersionId"
         FROM recommendation_runs
         WHERE user_id=$1 AND kind='USER'
         ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE`,
        [userId],
      );
      if (
        !latestRun ||
        latestRun.id !== recommendationRunId ||
        latestRun.status !== 'MATCH' ||
        !latestRun.selectedProgramVersionId
      ) {
        throw new ApiError(
          'PROGRAM_CHANGE_UNAVAILABLE',
          409,
          'This program recommendation is no longer current or eligible for activation.',
        );
      }
      if (
        active &&
        !active.isCompleted &&
        active.programVersionId === latestRun.selectedProgramVersionId
      ) {
        return this.readCurrent(manager, userId);
      }
      const isFresh = await this.isRunFresh(manager, userId, latestRun);
      if (!isFresh) {
        throw new ApiError(
          'PROGRAM_CHANGE_UNAVAILABLE',
          409,
          'This program recommendation is no longer current. Retry matching before activating a new program.',
        );
      }

      const origin: ReonboardingMode = active
        ? mode === 'POST_COMPLETION'
          ? 'POST_COMPLETION'
          : 'CORRECTION'
        : 'INITIAL';
      if (active && origin !== 'INITIAL') {
        await this.replaceActiveEnrollment(
          manager,
          userId,
          recommendationRunId,
          latestRun.selectedProgramVersionId,
          origin,
        );
      }
      const { notification } = await this.createEnrollment(
        manager,
        userId,
        recommendationRunId,
        latestRun.selectedProgramVersionId,
        origin,
      );
      pendingNotification = notification;
      return this.readCurrent(manager, userId);
    });
    if (pendingNotification) {
      this.push?.dispatchAsync(userId, pendingNotification);
    }
    return result;
  }

  async activeId(
    manager: EntityManager,
    userId: string,
  ): Promise<string | null> {
    const [enrollment] = await query(
      manager,
      'SELECT id FROM program_enrollments WHERE user_id=$1 AND ended_at IS NULL',
      [userId],
    );
    return enrollment?.id ?? null;
  }

  // The caller holds the user lock around the final workout resolution.
  async scheduleNextMonth(
    manager: EntityManager,
    userId: string,
    overrideTimezone?: string,
  ) {
    const [month] = await query(
      manager,
      `SELECT e.id AS enrollment_id,current_month.id AS monthly_plan_id,next_month.position,
        (greatest(last_day.local_date, resolution.resolved_date)+1)::text AS starts_on
       FROM program_enrollments e
       LEFT JOIN user_profiles up ON up.user_id=e.user_id
       JOIN LATERAL (SELECT * FROM scheduled_days WHERE enrollment_id=e.id ORDER BY local_date DESC LIMIT 1) last_day ON true
       JOIN plan_days d ON d.id=last_day.plan_day_id
       JOIN plan_weeks w ON w.id=d.week_id
       JOIN monthly_plans current_month ON current_month.id=w.monthly_plan_id
       LEFT JOIN monthly_plans next_month ON next_month.program_version_id=e.program_version_id AND next_month.position=current_month.position+1
       JOIN LATERAL (
         SELECT count(*) FILTER (WHERE sd.status='SCHEDULED') AS remaining,
                max((sd.resolved_at AT TIME ZONE COALESCE($2::text, up.timezone, e.timezone))::date) AS resolved_date
         FROM scheduled_days sd JOIN plan_days pd ON pd.id=sd.plan_day_id
         JOIN plan_weeks pw ON pw.id=pd.week_id
         WHERE sd.enrollment_id=e.id AND pw.monthly_plan_id=current_month.id AND pd.kind='TRAINING'
       ) resolution ON resolution.remaining=0
       WHERE e.user_id=$1 AND e.ended_at IS NULL`,
      [userId, overrideTimezone ?? null],
    );
    if (!month) return;

    await query(
      manager,
      `INSERT INTO completed_training_months(enrollment_id, monthly_plan_id) VALUES($1,$2) ON CONFLICT DO NOTHING`,
      [month.enrollment_id, month.monthly_plan_id],
    );
    if (month.position !== null)
      await this.scheduleMonth(
        manager,
        month.enrollment_id,
        month.position,
        month.starts_on,
      );
  }

  private async scheduleMonth(
    manager: EntityManager,
    enrollmentId: string,
    position: number,
    startsOn: string,
  ) {
    // Keep the order of training and rest slots within each template week.
    // Nutrition stays in its original date order, independent of moved workouts.
    const days = await query(
      manager,
      `WITH context AS (
         SELECT e.training_weekdays,pv.nutrition_plan_version_id,mp.id AS month_id
         FROM program_enrollments e JOIN program_versions pv ON pv.id=e.program_version_id
         JOIN monthly_plans mp ON mp.program_version_id=pv.id AND mp.position=$2
         WHERE e.id=$1
       ), dates AS (
         SELECT n, n/7+1 AS week_position, $3::date+n AS local_date,
                CASE WHEN (ARRAY['SUNDAY','MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY'])[1+extract(dow FROM ($3::date+n))::int]
                          = ANY(c.training_weekdays) THEN 'TRAINING' ELSE 'REST' END AS kind
         FROM context c CROSS JOIN generate_series(0,27) n
       ), calendar AS (
         SELECT *, row_number() OVER (PARTITION BY week_position,kind ORDER BY n) AS slot FROM dates
       ), template AS (
         SELECT d.id, w.position AS week_position,d.kind,
                row_number() OVER (PARTITION BY w.position,d.kind ORDER BY d.position) AS slot
         FROM context c JOIN plan_weeks w ON w.monthly_plan_id=c.month_id
         JOIN plan_days d ON d.week_id=w.id
       )
       INSERT INTO scheduled_days(id,enrollment_id,plan_day_id,nutrition_template_day_id,local_date)
       SELECT gen_random_uuid(),$1,t.id,nd.id,cal.local_date
       FROM calendar cal JOIN template t USING (week_position,kind,slot)
       CROSS JOIN context c
       JOIN nutrition_template_days nd ON nd.nutrition_plan_version_id=c.nutrition_plan_version_id
           AND nd.day_position=($2-1)*28+cal.n+1
       RETURNING id`,
      [enrollmentId, position, startsOn],
    );
    if (days.length !== 28) throw this.scheduleUnavailable();
  }

  private scheduleUnavailable() {
    return new ApiError(
      'PROGRAM_SCHEDULE_UNAVAILABLE',
      409,
      'The selected program does not have a complete schedule for these training days.',
    );
  }

  async current(userId: string, overrideTimezone?: string) {
    return this.db.transaction('REPEATABLE READ', (manager) =>
      this.readCurrent(manager, userId, overrideTimezone),
    );
  }

  private async isRunFresh(
    manager: EntityManager,
    userId: string,
    run: {
      ruleset_id: string | null;
      input_hash: string;
      candidates: unknown;
    },
  ): Promise<boolean> {
    const [activeRuleset] = await query(
      manager,
      'SELECT id FROM matching_rulesets WHERE active LIMIT 1',
    );
    if (!activeRuleset || activeRuleset.id !== run.ruleset_id) return false;
    const [r] = await query(
      manager,
      `SELECT primary_goal,fitness_level,training_weekdays,date_of_birth,timezone,height_cm,weight_kg,target_weight_kg,gender
       FROM user_profiles WHERE user_id=$1`,
      [userId],
    );
    if (
      !r ||
      !r.date_of_birth ||
      !r.timezone ||
      !Array.isArray(r.training_weekdays) ||
      !r.primary_goal ||
      !r.fitness_level ||
      !r.gender
    ) {
      return false;
    }
    const birth =
      typeof r.date_of_birth === 'string'
        ? r.date_of_birth.slice(0, 10)
        : r.date_of_birth.toISOString().slice(0, 10);
    try {
      assertAgeEligible(birth, r.timezone);
    } catch {
      return false;
    }
    const dateParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: r.timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const get = (type: string) => dateParts.find((v) => v.type === type)!.value;
    const today = `${get('year')}-${get('month')}-${get('day')}`;
    let age = Number(get('year')) - Number(birth.slice(0, 4));
    if (today.slice(5) < birth.slice(5)) age--;
    const parsed = matchingProfile.safeParse({
      primaryGoal: r.primary_goal,
      fitnessLevel: r.fitness_level,
      trainingDaysPerWeek: r.training_weekdays.length,
      age,
      heightCm: Number(r.height_cm),
      weightKg: Number(r.weight_kg),
      targetWeightKg: Number(r.target_weight_kg),
      gender: r.gender,
    });
    if (!parsed.success || fingerprint(parsed.data) !== run.input_hash) {
      return false;
    }
    const candidates = await new ProgramEligibilityPolicy().candidates(
      manager,
      parsed.data,
    );
    return fingerprint(candidates) === fingerprint(run.candidates);
  }

  private async readCurrent(
    manager: EntityManager,
    userId: string,
    overrideTimezone?: string,
  ) {
    const [assignedRows, activeContext, runRows] = await Promise.all([
      query(
        manager,
        `SELECT e.id AS "enrollmentId", e.recommendation_run_id AS "recommendationRunId",
                e.starts_on::text AS "startsOn",
                e.origin AS "enrollmentOrigin",
                COALESCE($2::text, up.timezone, e.timezone) AS timezone,
                e.training_weekdays AS "trainingWeekdays",
                pv.training_days_per_week AS "trainingDaysPerWeek",
                (now() AT TIME ZONE COALESCE($2::text, up.timezone, e.timezone))::date::text AS "localToday",
                pv.program_id AS "programId", pv.id AS "programVersionId",
                pv.nutrition_plan_version_id AS "nutritionPlanVersionId", pv.title, pv.description
         FROM program_enrollments e
         LEFT JOIN user_profiles up ON up.user_id=e.user_id
         JOIN program_versions pv ON pv.id=e.program_version_id
         WHERE e.user_id=$1 AND e.ended_at IS NULL`,
        [userId, overrideTimezone ?? null],
      ),
      loadActiveEnrollmentContext(manager, userId),
      query(
        manager,
        `WITH latest_run AS (
           SELECT r.id, r.user_id, r.status, r.failure_code,
                  r.decision->>'selectedProgramVersionId' AS selected_pv_text
           FROM recommendation_runs r
           WHERE r.user_id=$1 AND r.kind='USER'
           ORDER BY r.created_at DESC, r.id DESC
           LIMIT 1
         )
         SELECT r.id, r.status, r.failure_code,
                r.selected_pv_text AS "selectedProgramVersionId",
                pv.title AS "selectedProgramTitle",
                (pv.id IS NOT NULL AND pv.status='PUBLISHED' AND pv.deleted_at IS NULL
                  AND pg.id IS NOT NULL AND NOT pg.archived AND pg.deleted_at IS NULL
                  AND (up.training_weekdays IS NULL OR cardinality(up.training_weekdays) = pv.training_days_per_week)) AS "targetEligible"
         FROM latest_run r
         LEFT JOIN user_profiles up ON up.user_id=r.user_id
         LEFT JOIN program_versions pv ON pv.id = CASE
           WHEN r.selected_pv_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           THEN r.selected_pv_text::uuid
           ELSE NULL
         END
         LEFT JOIN programs pg ON pg.id=pv.program_id`,
        [userId],
      ),
    ]);
    const assigned = assignedRows[0];
    const run = runRows[0];
    const reonboarding = computeReonboardingStatus(activeContext);
    if (assigned) {
      const pendingProposal =
        reonboarding.allowed &&
        run &&
        run.status === 'MATCH' &&
        run.id !== assigned.recommendationRunId &&
        run.selectedProgramVersionId &&
        (activeContext?.isCompleted ||
          run.selectedProgramVersionId !== assigned.programVersionId) &&
        run.targetEligible
          ? {
              recommendationRunId: run.id,
              programVersionId: run.selectedProgramVersionId,
              title: run.selectedProgramTitle ?? null,
            }
          : null;
      return {
        status: 'ASSIGNED',
        ...assigned,
        programCompleted: activeContext?.isCompleted ?? false,
        pendingProposal,
        reonboarding,
      };
    }

    const status =
      run?.status === 'PENDING' || run?.status === 'PROCESSING'
        ? 'PREPARING'
        : run?.status === 'NO_MATCH' || run?.status === 'FAILED'
          ? run.status
          : 'NOT_ASSIGNED';
    return {
      status,
      enrollmentId: null,
      recommendationRunId: run?.id ?? null,
      failureCode: run?.failure_code ?? null,
      reonboarding,
    };
  }

  async months(userId: string) {
    const rows = await query(
      this.db,
      `SELECT mp.id,mp.position,mp.title,
              CASE WHEN done.completed_at IS NOT NULL THEN 'COMPLETED'
                   WHEN min(sd.local_date) IS NULL THEN 'LOCKED'
                   ELSE 'SCHEDULED' END AS status,
              min(sd.local_date)::text AS "startsOn",
              max(sd.local_date)::text AS "endsOn",
              count(d.id) FILTER (WHERE d.kind='TRAINING')::integer AS "trainingDayCount",
              count(sd.id) FILTER (WHERE d.kind='TRAINING' AND sd.status='COMPLETED')::integer AS "completedWorkoutCount",
              count(sd.id) FILTER (WHERE d.kind='TRAINING' AND sd.status='EXEMPT')::integer AS "exemptDayCount"
       FROM program_enrollments e JOIN monthly_plans mp ON mp.program_version_id=e.program_version_id
       LEFT JOIN plan_weeks w ON w.monthly_plan_id=mp.id
       LEFT JOIN plan_days d ON d.week_id=w.id
       LEFT JOIN scheduled_days sd ON sd.plan_day_id=d.id AND sd.enrollment_id=e.id
       LEFT JOIN completed_training_months done ON done.enrollment_id=e.id AND done.monthly_plan_id=mp.id
       WHERE e.user_id=$1 AND e.ended_at IS NULL
       GROUP BY mp.id, done.completed_at
       ORDER BY mp.position`,
      [userId],
    );
    const items = rows.map(
      (row: {
        id: string;
        position: number;
        title: string;
        status: string;
        startsOn: string | null;
        endsOn: string | null;
        trainingDayCount: number;
        completedWorkoutCount: number;
        exemptDayCount: number;
      }) => {
        const trainingDayCount = row.trainingDayCount;
        const completedWorkoutCount = row.completedWorkoutCount;
        const exemptDayCount = row.exemptDayCount;
        const pendingTrainingDayCount = Math.max(
          0,
          trainingDayCount - completedWorkoutCount - exemptDayCount,
        );
        const unlockProgress =
          trainingDayCount > 0
            ? Number(
                (
                  (completedWorkoutCount + exemptDayCount) /
                  trainingDayCount
                ).toFixed(4),
              )
            : 0;
        const adherenceDenominator = trainingDayCount - exemptDayCount;
        const exerciseAdherence =
          adherenceDenominator > 0
            ? Number((completedWorkoutCount / adherenceDenominator).toFixed(4))
            : null;
        return {
          ...row,
          pendingTrainingDayCount,
          unlockProgress,
          exerciseAdherence,
        };
      },
    );
    return { items };
  }

  async weeks(userId: string, monthId: string) {
    const items = await query(
      this.db,
      `SELECT w.id,w.position,min(sd.local_date)::text AS "startsOn",max(sd.local_date)::text AS "endsOn"
       FROM program_enrollments e JOIN monthly_plans mp ON mp.program_version_id=e.program_version_id
       JOIN plan_weeks w ON w.monthly_plan_id=mp.id JOIN plan_days d ON d.week_id=w.id
       JOIN scheduled_days sd ON sd.plan_day_id=d.id AND sd.enrollment_id=e.id
       WHERE e.user_id=$1 AND e.ended_at IS NULL AND mp.id=$2 GROUP BY w.id ORDER BY w.position`,
      [userId, monthId],
    );
    if (!items.length) throw new ApiError('NOT_FOUND', 404);
    return { items };
  }

  async weekDays(userId: string, weekId: string, overrideTimezone?: string) {
    const rows = await query(
      this.db,
      `SELECT sd.id,sd.local_date::text AS date,d.kind,sd.status,wr.title AS "workoutTitle",
              COALESCE($3::text, up.timezone, e.timezone) AS timezone,
              (now() AT TIME ZONE COALESCE($3::text, up.timezone, e.timezone))::date::text AS "localToday",
              ws.id AS "sessionId",ws.status AS "sessionStatus"
       FROM program_enrollments e
       LEFT JOIN user_profiles up ON up.user_id=e.user_id
       JOIN scheduled_days sd ON sd.enrollment_id=e.id
       JOIN plan_days d ON d.id=sd.plan_day_id
       LEFT JOIN workout_revisions wr ON wr.id=d.workout_revision_id
       LEFT JOIN workout_sessions ws ON ws.scheduled_day_id=sd.id
       WHERE e.user_id=$1 AND e.ended_at IS NULL AND d.week_id=$2 ORDER BY sd.local_date`,
      [userId, weekId, overrideTimezone ?? null],
    );
    if (!rows.length) throw new ApiError('NOT_FOUND', 404);
    const timezone = String(rows[0].timezone);
    const localToday = String(rows[0].localToday);
    const items = rows.map(
      (row: {
        id: string;
        date: string;
        kind: 'TRAINING' | 'REST';
        status: 'SCHEDULED' | 'COMPLETED' | 'EXEMPT';
        workoutTitle: string | null;
        sessionId: string | null;
        sessionStatus: 'IN_PROGRESS' | 'COMPLETED' | 'ABANDONED' | null;
      }) => {
        const meta = computeDaySchedulingMeta({
          kind: row.kind,
          status: row.status,
          sessionStatus: row.sessionStatus ?? null,
          date: row.date,
          localToday,
        });
        return {
          id: row.id,
          date: row.date,
          kind: row.kind,
          status: row.status,
          displayStatus: meta.displayStatus,
          workoutTitle: row.workoutTitle ?? null,
          isDue: meta.isDue,
          isToday: meta.isToday,
          isPast: meta.isPast,
          isFuture: meta.isFuture,
          canStartWorkout: meta.canStartWorkout,
          sessionId: row.sessionId ?? null,
          sessionStatus: row.sessionStatus ?? null,
        };
      },
    );
    return { timezone, localToday, items };
  }

  async day(userId: string, date: string, overrideTimezone?: string) {
    const snapshot = await this.db.transaction(
      'REPEATABLE READ',
      async (manager) => {
        const [day] = await query(
          manager,
          `SELECT sd.id,sd.enrollment_id AS "enrollmentId",sd.local_date::text AS date,d.kind,sd.status,sd.nutrition_template_day_id AS "nutritionTemplateDayId",
                  wr.id AS "workoutRevisionId",wr.title AS "workoutTitle",wr.description AS "workoutDescription",
                  (now() AT TIME ZONE COALESCE($3::text, up.timezone, e.timezone))::date::text AS "localToday",
                  ws.id AS "sessionId",ws.status AS "sessionStatus",
                  ws.started_at AS "sessionStartedAt",ws.completed_at AS "sessionCompletedAt"
           FROM program_enrollments e
           LEFT JOIN user_profiles up ON up.user_id=e.user_id
           JOIN scheduled_days sd ON sd.enrollment_id=e.id
           JOIN plan_days d ON d.id=sd.plan_day_id
           LEFT JOIN workout_revisions wr ON wr.id=d.workout_revision_id
           LEFT JOIN workout_sessions ws ON ws.scheduled_day_id=sd.id
           WHERE e.user_id=$1 AND e.ended_at IS NULL AND sd.local_date=$2::date`,
          [userId, date, overrideTimezone ?? null],
        );
        if (!day) throw new ApiError('NOT_FOUND', 404);

        const meals = await query(
          manager,
          `SELECT ms.id,ms.position,ms.meal_type AS "mealType",to_char(ms.local_time, 'HH24:MI') AS "localTime",
                  COALESCE(sm.selected_meal_version_id,ms.default_meal_version_id) AS "mealVersionId",
                  mv.title,
                  sm.id AS "scheduledMealId",
                  COALESCE(sm.status,'PENDING') AS status
           FROM meal_slots ms
           LEFT JOIN nutrition_days nd ON nd.enrollment_id=$2 AND nd.local_date=$3::date
           LEFT JOIN scheduled_meals sm ON sm.nutrition_day_id=nd.id AND sm.meal_slot_id=ms.id
           JOIN meal_versions mv ON mv.id=COALESCE(sm.selected_meal_version_id,ms.default_meal_version_id)
           WHERE ms.template_day_id=$1
             AND (ms.deleted_at IS NULL OR sm.id IS NOT NULL)
           ORDER BY ms.position`,
          [day.nutritionTemplateDayId, day.enrollmentId, date],
        );

        const exercises = day.workoutRevisionId
          ? await query(
              manager,
              `SELECT we.id,we.exercise_revision_id AS "exerciseRevisionId",we.position,
                      we.set_count AS "setCount",we.reps_min AS "repsMin",we.reps_max AS "repsMax",
                      we.duration_seconds AS "durationSeconds",we.rest_seconds AS "restSeconds",
                      er.content->>'title' AS title,er.content->>'description' AS description,
                      er.content->'instructions' AS instructions,er.content->'muscleGroups' AS "muscleGroups",
                      er.content->'equipment' AS equipment,
                      ma.id AS "videoMediaId",ma.mime AS "videoMime",ma.size AS "videoSize",
                      ma.status AS "videoStatus",ma.storage_key AS "videoStorageKey",
                      ma.title AS "videoTitle",ma.duration_seconds AS "videoDurationSeconds",
                      ma.width AS "videoWidth",ma.height AS "videoHeight",
                      th.storage_key AS "videoThumbnailStorageKey"
               FROM workout_exercises we JOIN exercise_revisions er ON er.id=we.exercise_revision_id
               LEFT JOIN media_assets ma ON ma.id=er.media_id AND ma.mime='video/mp4' AND ma.status='READY'
                   AND ma.library_asset AND NOT ma.library_archived
               LEFT JOIN media_assets th ON th.id=ma.thumbnail_media_id AND th.status='READY'
                   AND th.library_asset AND NOT th.library_archived
               WHERE we.workout_revision_id=$1
                 AND (
                   we.deleted_at IS NULL
                   OR EXISTS (
                     SELECT 1
                     FROM workout_sessions ws
                     LEFT JOIN workout_set_logs wsl ON wsl.session_id=ws.id AND wsl.workout_exercise_id=we.id
                     LEFT JOIN workout_manual_completions wmc ON wmc.session_id=ws.id AND wmc.workout_exercise_id=we.id
                     WHERE ws.scheduled_day_id=$2
                       AND (wsl.workout_exercise_id IS NOT NULL OR wmc.workout_exercise_id IS NOT NULL)
                   )
                 )
               ORDER BY we.position`,
              [day.workoutRevisionId, day.id],
            )
          : [];
        return { day, meals, exercises };
      },
    );

    const { day, meals, exercises } = snapshot;
    const meta = computeDaySchedulingMeta({
      kind: day.kind,
      status: day.status,
      sessionStatus: day.sessionStatus ?? null,
      date: day.date,
      localToday: String(day.localToday),
    });

    const {
      enrollmentId: _enrollmentId,
      localToday: _localToday,
      workoutRevisionId,
      workoutTitle,
      workoutDescription,
      sessionId,
      sessionStatus,
      sessionStartedAt,
      sessionCompletedAt,
      ...baseSummary
    } = day;
    void _enrollmentId;
    void _localToday;
    const summary = {
      ...baseSummary,
      ...meta,
    };
    const workoutSession = sessionId
      ? {
          id: sessionId,
          status: sessionStatus,
          startedAt: sessionStartedAt,
          completedAt: sessionCompletedAt,
        }
      : null;

    if (!workoutRevisionId) {
      return {
        ...summary,
        meals,
        workout: null,
        workoutSession,
        fitting: null,
      };
    }

    const allowResolvedOrActiveRead =
      day.status === 'COMPLETED' ||
      day.status === 'EXEMPT' ||
      day.sessionStatus === 'IN_PROGRESS';

    if (!meta.isDue && !allowResolvedOrActiveRead) {
      const items = await this.hydrateDayExercises(exercises, {
        allowVideo: false,
      });
      return {
        ...summary,
        meals,
        workout: {
          id: workoutRevisionId,
          title: workoutTitle,
          description: workoutDescription,
          exercises: items,
        },
        workoutSession,
        fitting: null,
      };
    }

    const fitting = await this.fitting.evaluate(
      userId,
      day.id,
      false,
      overrideTimezone,
    );
    const decisions = new Map(
      fitting.decisions.map(
        (decision) => [decision.workoutExerciseId, decision.status] as const,
      ),
    );
    const hasActionableDecisions = [
      'READY',
      'NEEDS_REVIEW',
      'NOT_REQUIRED',
    ].includes(fitting.status);
    const hasPlayableExercises =
      !hasActionableDecisions ||
      decisions.size === 0 ||
      [...decisions.values()].includes('NO_IDENTIFIED_CONFLICT');
    const items = await this.hydrateDayExercises(exercises, {
      allowVideo: hasActionableDecisions,
      decisions,
    });
    return {
      ...summary,
      canStartWorkout: summary.canStartWorkout && hasPlayableExercises,
      meals,
      workout: {
        id: workoutRevisionId,
        title: workoutTitle,
        description: workoutDescription,
        exercises: items,
      },
      workoutSession,
      fitting: {
        status: fitting.status,
        runId: fitting.runId,
        failureCode: fitting.failureCode,
      },
    };
  }

  private async signExerciseThumbnail(
    storageKey: string | null | undefined,
  ): Promise<string | null> {
    if (!storageKey) return null;
    try {
      const signed = await this.media.presignReadyKey(storageKey);
      return signed.downloadUrl;
    } catch {
      return null;
    }
  }

  private async hydrateDayExercises(
    exercises: Array<Record<string, any>>,
    options: {
      allowVideo: boolean;
      decisions?: Map<string, string>;
    },
  ) {
    return Promise.all(
      exercises.map(
        async ({
          videoMediaId,
          videoMime,
          videoSize,
          videoStatus,
          videoStorageKey,
          videoTitle,
          videoDurationSeconds,
          videoWidth,
          videoHeight,
          videoThumbnailStorageKey,
          ...exercise
        }) => {
          const restrictionStatus =
            options.decisions?.get(exercise.id as string) ?? null;
          const canPlayVideo = Boolean(
            videoMediaId &&
            videoStorageKey &&
            options.allowVideo &&
            restrictionStatus === 'NO_IDENTIFIED_CONFLICT',
          );

          const [thumbnailUrl, signedVideo] = await Promise.all([
            this.signExerciseThumbnail(videoThumbnailStorageKey),
            canPlayVideo
              ? this.media
                  .presignReadyKey(videoStorageKey)
                  .catch((error: unknown) => {
                    if (
                      error instanceof ApiError &&
                      error.code === 'STORAGE_NOT_CONFIGURED'
                    ) {
                      return null;
                    }
                    throw error;
                  })
              : Promise.resolve(null),
          ]);

          const video = signedVideo
            ? {
                id: videoMediaId,
                mime: videoMime,
                size: videoSize,
                status: videoStatus,
                ...(videoTitle ? { title: videoTitle } : {}),
                ...(videoDurationSeconds != null
                  ? { durationSeconds: Number(videoDurationSeconds) }
                  : {}),
                ...(videoWidth != null ? { width: Number(videoWidth) } : {}),
                ...(videoHeight != null ? { height: Number(videoHeight) } : {}),
                ...(thumbnailUrl ? { thumbnailUrl } : {}),
                ...signedVideo,
              }
            : null;

          return {
            ...exercise,
            restrictionStatus,
            thumbnailUrl,
            video,
          };
        },
      ),
    );
  }
}

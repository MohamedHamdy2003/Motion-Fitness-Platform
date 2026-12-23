import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { ApiError, escapeLike } from '../../common/http';
import { RewriterService } from '../../infrastructure/ai/rewriter.service';
import { query } from '../../infrastructure/database/query';
import { ProgramAggregate } from './program.dto';
import {
  AUTO_CLEANUP_BUFFER_DAYS,
  classifyProgramUpdate,
  ENROLLMENT_INACTIVITY_GRACE_DAYS,
  StructuralChangeReason,
} from './program-update-policy';
import {
  EMPTY_ENROLLMENT_STATS,
  EnrollmentWindowStats,
  getProgramOutdatedRefs,
  summarizeEnrollmentStats,
} from './version-lifecycle.helper';

export { EnrollmentWindowStats, summarizeEnrollmentStats };

type Actor = { userId: string };

@Injectable()
export class ProgramService {
  constructor(
    @Inject(DataSource) private db: DataSource,
    @Optional() @Inject(RewriterService) private rewriter?: RewriterService,
  ) {}

  private async lockActor(m: EntityManager, actor: Actor) {
    await query(m, `SELECT id FROM users WHERE id=$1 FOR UPDATE`, [
      actor.userId,
    ]);
  }

  async list(
    limit: number,
    offset: number,
    filters: {
      status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
      search?: string;
    } = {},
  ) {
    const params: unknown[] = [];
    const conditions: string[] = ['p.deleted_at IS NULL'];

    if (filters.status === 'ARCHIVED') {
      conditions.push('p.archived');
    } else if (filters.status === 'DRAFT' || filters.status === 'PUBLISHED') {
      params.push(filters.status);
      conditions.push(`NOT p.archived AND pv.status = $${params.length}`);
    } else {
      conditions.push('NOT p.archived');
    }

    if (filters.search) {
      params.push(`%${escapeLike(filters.search)}%`);
      conditions.push(
        `(pv.title ILIKE $${params.length} ESCAPE '\\' OR p.slug ILIKE $${params.length} ESCAPE '\\')`,
      );
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const baseFrom = `FROM programs p JOIN LATERAL(SELECT * FROM program_versions WHERE program_id=p.id AND deleted_at IS NULL ORDER BY version DESC LIMIT 1) pv ON true ${whereClause}`;
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const [rows, countRows] = await Promise.all([
      query(
        this.db,
        `SELECT p.id,p.slug,p.archived,pv.id AS version_id,pv.version,pv.revision,pv.status,pv.title,pv.primary_goal,(SELECT array_agg(primary_goal_code ORDER BY primary_goal_code) FROM program_version_supported_goals WHERE program_version_id=pv.id) AS supported_goals,pv.ideal_level,(SELECT array_agg(fitness_level_code ORDER BY fitness_level_code) FROM program_version_supported_levels WHERE program_version_id=pv.id) AS supported_levels,pv.training_days_per_week,pv.created_at,(SELECT count(*)::integer FROM monthly_plans mp WHERE mp.program_version_id=pv.id) AS month_count,
                (SELECT count(*)::integer FROM program_versions vv WHERE vv.program_id=p.id AND vv.deleted_at IS NULL) AS version_count,
                (SELECT count(*)::integer FROM program_versions vv WHERE vv.program_id=p.id AND vv.deleted_at IS NULL AND vv.version < COALESCE((SELECT max(vp.version) FROM program_versions vp WHERE vp.program_id=p.id AND vp.deleted_at IS NULL AND vp.status='PUBLISHED'), 0)) AS superseded_version_count,
                (
                  (SELECT count(DISTINCT cur.exercise_id)::integer
                   FROM monthly_plans mp
                   JOIN plan_weeks pw ON pw.monthly_plan_id = mp.id
                   JOIN plan_days pd ON pd.week_id = pw.id
                   JOIN workout_exercises we ON we.workout_revision_id = pd.workout_revision_id AND we.deleted_at IS NULL
                   JOIN exercise_revisions cur ON cur.id = we.exercise_revision_id
                   WHERE mp.program_version_id = pv.id
                     AND EXISTS (
                       SELECT 1 FROM exercise_revisions ne
                       JOIN exercises e ON e.id = ne.exercise_id
                       WHERE ne.exercise_id = cur.exercise_id AND NOT e.archived AND e.deleted_at IS NULL AND ne.deleted_at IS NULL AND ne.status = 'PUBLISHED' AND ne.version > cur.version
                     ))
                  +
                  (SELECT count(DISTINCT cur.meal_id)::integer
                   FROM nutrition_template_days ntd
                   JOIN meal_slots ms ON ms.template_day_id = ntd.id AND ms.deleted_at IS NULL
                   JOIN meal_versions cur ON cur.id = ms.default_meal_version_id
                   WHERE ntd.nutrition_plan_version_id = pv.nutrition_plan_version_id
                     AND EXISTS (
                       SELECT 1 FROM meal_versions nm
                       JOIN meals m ON m.id = nm.meal_id
                       JOIN meal_sections sec ON sec.id = nm.section_id AND NOT sec.archived
                       WHERE nm.meal_id = cur.meal_id AND NOT m.archived AND m.deleted_at IS NULL AND nm.deleted_at IS NULL AND nm.status = 'PUBLISHED' AND nm.availability_status = 'AVAILABLE' AND nm.version > cur.version
                     ))
                ) AS outdated_ref_count
         ${baseFrom} ORDER BY p.slug LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
        [...params, limit, offset],
      ),
      query(this.db, `SELECT count(*)::integer AS total ${baseFrom}`, params),
    ]);

    // Enrich list items with active trainee counts & retiring auto-cleanup dates
    // so the Admin Dashboard programs table shows automatic version cleanup status inline.
    if (rows.length) {
      const programIds = rows.map((r) => r.id as string);
      const allProgramVersions = (await query(
        this.db,
        `SELECT pv.id, pv.program_id, pv.version, pv.status
         FROM program_versions pv
         WHERE pv.program_id = ANY($1::uuid[]) AND pv.deleted_at IS NULL
         ORDER BY pv.program_id, pv.version DESC`,
        [programIds],
      )) as {
        id: string;
        program_id: string;
        version: number;
        status: string;
      }[];
      const latestPubByProgram = new Map<string, number>();
      for (const v of allProgramVersions) {
        if (v.status === 'PUBLISHED' && !latestPubByProgram.has(v.program_id)) {
          latestPubByProgram.set(v.program_id, Number(v.version));
        }
      }
      const allVersionIds = allProgramVersions.map((v) => v.id);
      const statsMap = allVersionIds.length
        ? await this.getActiveEnrollmentStats(this.db, allVersionIds)
        : new Map<string, EnrollmentWindowStats>();

      const byProgram = new Map<string, typeof allProgramVersions>();
      for (const v of allProgramVersions) {
        const list = byProgram.get(v.program_id) ?? [];
        list.push(v);
        byProgram.set(v.program_id, list);
      }

      for (const row of rows) {
        const versions = byProgram.get(row.id as string) ?? [];
        const latestPub = latestPubByProgram.get(row.id as string) ?? null;
        const allStats = versions.map(
          (v) => statsMap.get(v.id) ?? EMPTY_ENROLLMENT_STATS,
        );
        const supStats = versions
          .filter((v) => latestPub !== null && Number(v.version) < latestPub)
          .map((v) => statsMap.get(v.id) ?? EMPTY_ENROLLMENT_STATS);
        const totalSummary = summarizeEnrollmentStats(allStats);
        const supSummary = summarizeEnrollmentStats(supStats);
        row.active_enrollment_count = totalSummary.activeEnrollments;
        row.superseded_active_enrollments = supSummary.activeEnrollments;
        row.superseded_auto_cleanup_on = supSummary.earliestDeletableOn;
        row.superseded_latest_ends_on = supSummary.latestEnrollmentEndsOn;
      }
    }

    return {
      items: rows,
      total: countRows[0]?.total ?? 0,
      limit,
      offset,
    };
  }

  async get(id: string) {
    return this.db.transaction('REPEATABLE READ', (manager) =>
      this.readProgram(manager, id),
    );
  }

  private async readProgram(manager: EntityManager, id: string) {
    const [program] = await query(
      manager,
      `SELECT p.*,pv.id AS version_id,pv.version,pv.revision,pv.status,pv.title,pv.primary_goal,(SELECT array_agg(primary_goal_code ORDER BY primary_goal_code) FROM program_version_supported_goals WHERE program_version_id=pv.id) AS supported_goals,pv.ideal_level,(SELECT array_agg(fitness_level_code ORDER BY fitness_level_code) FROM program_version_supported_levels WHERE program_version_id=pv.id) AS supported_levels,pv.training_days_per_week,pv.description,pv.intended_audience,pv.nutrition_plan_version_id,pv.approved_hint_version_id,npv.duration_days,(SELECT count(*)::int FROM program_enrollments pe JOIN program_versions pv_all ON pv_all.id=pe.program_version_id WHERE pv_all.program_id=p.id AND pv_all.deleted_at IS NULL) AS enrollment_count FROM programs p JOIN LATERAL(SELECT * FROM program_versions WHERE program_id=p.id AND deleted_at IS NULL ORDER BY version DESC LIMIT 1) pv ON true JOIN nutrition_plan_versions npv ON npv.id=pv.nutrition_plan_version_id WHERE p.id=$1 AND p.deleted_at IS NULL`,
      [id],
    );
    if (!program) throw new ApiError('NOT_FOUND', 404);
    program.hints = await query(
      manager,
      `SELECT * FROM program_hint_versions WHERE program_version_id=$1 ORDER BY version`,
      [program.version_id],
    );
    const rawVersions = await query(
      manager,
      `SELECT pv.id, pv.version, pv.status, pv.title, pv.created_at
       FROM program_versions pv
       WHERE pv.program_id = $1 AND pv.deleted_at IS NULL
       ORDER BY pv.version DESC`,
      [id],
    );
    const versionIds = rawVersions.map((v) => v.id as string);
    const statsByVersion = await this.getActiveEnrollmentStats(
      manager,
      versionIds,
    );
    const latestPublishedRow = rawVersions.find(
      (v) => v.status === 'PUBLISHED',
    );
    const latestPublishedVersion = latestPublishedRow
      ? Number(latestPublishedRow.version)
      : null;
    const livePublishedId = program.archived
      ? null
      : (latestPublishedRow?.id ?? null);
    program.versions = rawVersions.map((v) => {
      const stats =
        statsByVersion.get(v.id as string) ?? EMPTY_ENROLLMENT_STATS;
      const isLivePublished = Boolean(
        livePublishedId && v.id === livePublishedId,
      );
      const isSuperseded =
        latestPublishedVersion !== null &&
        Number(v.version) < latestPublishedVersion;
      const blockReason = isLivePublished
        ? 'REQUIRES_ARCHIVE'
        : stats.activeEnrollments > 0
          ? 'ACTIVE_ENROLLMENTS'
          : null;
      return {
        ...v,
        enrollment_count: stats.totalEnrollments,
        active_enrollment_count: stats.activeEnrollments,
        latest_enrollment_starts_on: stats.latestEnrollmentStartsOn,
        latest_enrollment_ends_on: stats.latestEnrollmentEndsOn,
        earliest_deletable_on: stats.earliestDeletableOn,
        days_remaining: stats.daysRemaining,
        is_live_published: isLivePublished,
        is_superseded: isSuperseded,
        requires_archive: isLivePublished,
        referenced_by_count: 0,
        referenced_by: [],
        can_delete: blockReason === null,
        block_reason: blockReason,
        deletion_mode: stats.totalEnrollments > 0 ? 'SOFT' : 'HARD',
      };
    });
    program.outdated_references = await getProgramOutdatedRefs(
      manager,
      program.version_id as string,
      program.nutrition_plan_version_id as string,
    );
    const programStats = summarizeEnrollmentStats([...statsByVersion.values()]);
    program.active_enrollment_count = programStats.activeEnrollments;
    program.latest_enrollment_starts_on = programStats.latestEnrollmentStartsOn;
    program.latest_enrollment_ends_on = programStats.latestEnrollmentEndsOn;
    program.earliest_deletable_on = programStats.earliestDeletableOn;
    program.days_remaining = programStats.daysRemaining;
    program.has_live_published_version = Boolean(livePublishedId);
    const schedule = await query(
      manager,
      `SELECT mp.id AS month_id,mp.position AS month_position,mp.title AS month_title,w.id AS week_id,w.position AS week_position,d.id AS day_id,d.position AS day_position,d.kind,d.workout_revision_id,d.nutrition_template_day_id,wr.title AS workout_title,wr.description AS workout_description FROM monthly_plans mp LEFT JOIN plan_weeks w ON w.monthly_plan_id=mp.id LEFT JOIN plan_days d ON d.week_id=w.id LEFT JOIN workout_revisions wr ON wr.id=d.workout_revision_id WHERE mp.program_version_id=$1 ORDER BY mp.position,w.position,d.position`,
      [program.version_id],
    );
    const exercises = await query(
      manager,
      `SELECT d.id AS day_id,we.id,we.exercise_revision_id,we.position,we.set_count,we.reps_min,we.reps_max,we.duration_seconds,we.rest_seconds,er.content FROM plan_days d JOIN plan_weeks w ON w.id=d.week_id JOIN monthly_plans mp ON mp.id=w.monthly_plan_id JOIN workout_exercises we ON we.workout_revision_id=d.workout_revision_id AND we.deleted_at IS NULL JOIN exercise_revisions er ON er.id=we.exercise_revision_id WHERE mp.program_version_id=$1 ORDER BY mp.position,w.position,d.position,we.position`,
      [program.version_id],
    );
    const meals = await query(
      manager,
      `SELECT nt.id AS day_id,ms.id,ms.position,ms.meal_type,ms.local_time,ms.default_meal_version_id,mv.meal_id,mv.version,mv.title,mv.status FROM nutrition_template_days nt JOIN meal_slots ms ON ms.template_day_id=nt.id AND ms.deleted_at IS NULL JOIN meal_versions mv ON mv.id=ms.default_meal_version_id WHERE nt.nutrition_plan_version_id=$1 ORDER BY nt.day_position,ms.position`,
      [program.nutrition_plan_version_id],
    );
    const monthMap = new Map<string, Record<string, any>>();
    const weekMap = new Map<string, Record<string, any>>();
    const dayMap = new Map<string, Record<string, any>>();
    const nutritionDayMap = new Map<string, Record<string, any>>();
    for (const row of schedule) {
      let month = monthMap.get(row.month_id);
      if (!month) {
        month = {
          id: row.month_id,
          position: row.month_position,
          title: row.month_title,
          weeks: [],
        };
        monthMap.set(row.month_id, month);
      }
      if (!row.week_id) continue;
      let week = weekMap.get(row.week_id);
      if (!week) {
        week = { id: row.week_id, position: row.week_position, days: [] };
        weekMap.set(row.week_id, week);
        month.weeks.push(week);
      }
      if (!row.day_id) continue;
      const day = {
        id: row.day_id,
        position: row.day_position,
        kind: row.kind,
        workout_revision_id: row.workout_revision_id,
        nutrition_template_day_id: row.nutrition_template_day_id,
        workout_title: row.workout_title,
        workout_description: row.workout_description,
        exercises: [],
        meals: [],
      };
      dayMap.set(row.day_id, day);
      if (row.nutrition_template_day_id) {
        nutritionDayMap.set(row.nutrition_template_day_id, day);
      }
      week.days.push(day);
    }
    for (const row of exercises) dayMap.get(row.day_id)?.exercises.push(row);
    for (const row of meals) nutritionDayMap.get(row.day_id)?.meals.push(row);
    program.months = [...monthMap.values()];
    return program;
  }

  async create(actor: Actor, input: ProgramAggregate) {
    const id = await this.db.transaction(async (m) => {
      await this.lockActor(m, actor);
      const programId = randomUUID();
      await query(m, `INSERT INTO programs(id,slug) VALUES($1,$2)`, [
        programId,
        input.slug,
      ]);
      await this.createVersion(m, programId, 1, input);
      return programId;
    });
    return this.get(id);
  }

  async update(
    actor: Actor,
    id: string,
    input: Omit<ProgramAggregate, 'slug'>,
  ) {
    let editMode: 'IN_PLACE' | 'NEW_VERSION' = 'IN_PLACE';
    let structuralReasons: StructuralChangeReason[] = [];
    const resourceId = await this.db.transaction(async (m) => {
      await this.lockActor(m, actor);
      const [program] = await query(
        m,
        `SELECT * FROM programs WHERE id=$1 AND NOT archived AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!program) throw new ApiError('NOT_FOUND', 404);
      const [current] = await query(
        m,
        `SELECT * FROM program_versions WHERE program_id=$1 AND deleted_at IS NULL ORDER BY version DESC LIMIT 1 FOR UPDATE`,
        [id],
      );
      if (!current) throw new ApiError('NOT_FOUND', 404);
      const [nutrition] = await query(
        m,
        `SELECT * FROM nutrition_plan_versions WHERE id=$1 FOR UPDATE`,
        [current.nutrition_plan_version_id],
      );
      if (current.status === 'PUBLISHED') {
        const snapshot = await this.loadStructureSnapshot(m, current);
        const classification = classifyProgramUpdate(snapshot, input);
        structuralReasons = classification.reasons;

        if (!classification.isStructural) {
          editMode = 'IN_PLACE';
          await this.updatePublishedInPlace(m, current, nutrition, input);
          return id;
        }

        editMode = 'NEW_VERSION';
        const [maxVer] = await query(
          m,
          `SELECT COALESCE(MAX(version), 0)::int AS max_version FROM program_versions WHERE program_id=$1`,
          [id],
        );
        const newVersionId = await this.createVersion(
          m,
          id,
          Number(maxVer?.max_version ?? current.version) + 1,
          input,
        );
        if (current.approved_hint_version_id) {
          const [prevHint] = await query(
            m,
            `SELECT original_text, structured_hints FROM program_hint_versions WHERE id=$1 AND status='APPROVED'`,
            [current.approved_hint_version_id],
          );
          if (prevHint) {
            const copiedHintId = randomUUID();
            await query(
              m,
              `INSERT INTO program_hint_versions(id,program_version_id,version,original_text,structured_hints,status,approved_by,approved_at)
               VALUES($1,$2,1,$3,$4,'APPROVED',$5,now())`,
              [
                copiedHintId,
                newVersionId,
                prevHint.original_text,
                prevHint.structured_hints,
                actor.userId,
              ],
            );
            await query(
              m,
              `UPDATE program_versions SET approved_hint_version_id=$2 WHERE id=$1`,
              [newVersionId, copiedHintId],
            );
          }
        }
        return id;
      }
      if (current.status !== 'DRAFT' || nutrition.status !== 'DRAFT')
        throw new ApiError('PROGRAM_VERSION_IMMUTABLE', 409);
      await this.validateReferences(m, input, false);
      await this.clearSchedule(m, current.id, nutrition.id);
      await this.updateMetadata(m, current.id, input);
      await query(
        m,
        `UPDATE program_versions SET revision=revision+1 WHERE id=$1`,
        [current.id],
      );
      await query(
        m,
        `UPDATE nutrition_plan_versions SET duration_days=$2,revision=revision+1 WHERE id=$1`,
        [nutrition.id, input.months.length * 28],
      );
      await this.insertSchedule(m, current.id, nutrition.id, input);
      return id;
    });
    const fresh = await this.get(resourceId);
    return {
      ...fresh,
      edit_mode: editMode,
      structural_reasons: structuralReasons,
    };
  }

  private async loadStructureSnapshot(
    m: EntityManager,
    current: Record<string, any>,
  ) {
    const [goalRows, levelRows, dayRows] = await Promise.all([
      query(
        m,
        `SELECT primary_goal_code FROM program_version_supported_goals WHERE program_version_id=$1`,
        [current.id],
      ),
      query(
        m,
        `SELECT fitness_level_code FROM program_version_supported_levels WHERE program_version_id=$1`,
        [current.id],
      ),
      query(
        m,
        `SELECT mp.position AS month_position, w.position AS week_position, d.position AS day_position, d.kind
         FROM monthly_plans mp
         JOIN plan_weeks w ON w.monthly_plan_id = mp.id
         JOIN plan_days d ON d.week_id = w.id
         WHERE mp.program_version_id = $1`,
        [current.id],
      ),
    ]);
    const dayKinds = new Map<string, string>();
    let monthCount = 0;
    for (const row of dayRows) {
      monthCount = Math.max(monthCount, Number(row.month_position));
      dayKinds.set(
        `${row.month_position}:${row.week_position}:${row.day_position}`,
        String(row.kind),
      );
    }
    return {
      primaryGoal: String(current.primary_goal),
      supportedGoals: goalRows.map(
        (r: { primary_goal_code: string }) => r.primary_goal_code,
      ),
      idealLevel: String(current.ideal_level),
      supportedLevels: levelRows.map(
        (r: { fitness_level_code: string }) => r.fitness_level_code,
      ),
      trainingDaysPerWeek: Number(current.training_days_per_week),
      monthCount,
      dayKinds,
    };
  }

  private async updatePublishedInPlace(
    m: EntityManager,
    current: Record<string, any>,
    nutrition: Record<string, any>,
    input: Omit<ProgramAggregate, 'slug'>,
  ) {
    await this.validateReferences(m, input, true);
    await query(m, `SET LOCAL motion.allow_program_in_place_edit = 'on'`);

    await query(
      m,
      `UPDATE program_versions
       SET title=$2, description=$3, intended_audience=$4, revision=revision+1
       WHERE id=$1`,
      [current.id, input.title, input.description, input.intendedAudience],
    );
    await query(
      m,
      `UPDATE nutrition_plan_versions SET revision=revision+1 WHERE id=$1`,
      [nutrition.id],
    );

    const existingDays = (await query(
      m,
      `SELECT mp.id AS month_id, mp.position AS month_position,
              w.position AS week_position,
              d.id AS day_id, d.position AS day_position, d.kind,
              d.workout_revision_id, d.nutrition_template_day_id
       FROM monthly_plans mp
       JOIN plan_weeks w ON w.monthly_plan_id = mp.id
       JOIN plan_days d ON d.week_id = w.id
       WHERE mp.program_version_id = $1
       ORDER BY mp.position, w.position, d.position`,
      [current.id],
    )) as {
      month_id: string;
      month_position: number;
      week_position: number;
      day_id: string;
      day_position: number;
      kind: string;
      workout_revision_id: string | null;
      nutrition_template_day_id: string;
    }[];

    const monthIdByPos = new Map<number, string>();
    const dayByKey = new Map<string, (typeof existingDays)[number]>();
    for (const row of existingDays) {
      monthIdByPos.set(Number(row.month_position), row.month_id);
      dayByKey.set(
        `${row.month_position}:${row.week_position}:${row.day_position}`,
        row,
      );
    }

    const workoutRevIds = existingDays
      .map((d) => d.workout_revision_id)
      .filter((x): x is string => Boolean(x));
    const templateDayIds = existingDays.map((d) => d.nutrition_template_day_id);

    const [existingExercises, existingSlots] = await Promise.all([
      workoutRevIds.length
        ? query(
            m,
            `SELECT we.id, we.workout_revision_id, we.exercise_revision_id, we.position,
                    we.set_count, we.reps_min, we.reps_max, we.duration_seconds, we.rest_seconds,
                    (
                      EXISTS (SELECT 1 FROM workout_set_logs wsl WHERE wsl.workout_exercise_id = we.id)
                      OR EXISTS (SELECT 1 FROM workout_manual_completions wmc WHERE wmc.workout_exercise_id = we.id)
                    ) AS has_logs
             FROM workout_exercises we
             WHERE we.workout_revision_id = ANY($1::uuid[]) AND we.deleted_at IS NULL
             ORDER BY we.workout_revision_id, we.position`,
            [workoutRevIds],
          )
        : Promise.resolve([]),
      templateDayIds.length
        ? query(
            m,
            `SELECT ms.id, ms.template_day_id, ms.position, ms.meal_type,
                    to_char(ms.local_time, 'HH24:MI') AS local_time,
                    ms.default_meal_version_id,
                    EXISTS (SELECT 1 FROM scheduled_meals sm WHERE sm.meal_slot_id = ms.id) AS has_scheduled
             FROM meal_slots ms
             WHERE ms.template_day_id = ANY($1::uuid[]) AND ms.deleted_at IS NULL
             ORDER BY ms.template_day_id, ms.position`,
            [templateDayIds],
          )
        : Promise.resolve([]),
    ]);

    const exByWorkout = new Map<string, Record<string, any>[]>();
    for (const ex of existingExercises) {
      const list = exByWorkout.get(ex.workout_revision_id) ?? [];
      list.push(ex);
      exByWorkout.set(ex.workout_revision_id, list);
    }
    const slotsByDay = new Map<string, Record<string, any>[]>();
    for (const slot of existingSlots) {
      const list = slotsByDay.get(slot.template_day_id) ?? [];
      list.push(slot);
      slotsByDay.set(slot.template_day_id, list);
    }

    const changedTemplateDayIds = new Set<string>();

    for (let mi = 0; mi < input.months.length; mi += 1) {
      const month = input.months[mi];
      const monthId = monthIdByPos.get(mi + 1);
      if (monthId) {
        await query(m, `UPDATE monthly_plans SET title=$2 WHERE id=$1`, [
          monthId,
          month.title,
        ]);
      }

      for (let wi = 0; wi < month.weeks.length; wi += 1) {
        const week = month.weeks[wi];
        for (let di = 0; di < week.days.length; di += 1) {
          const day = week.days[di];
          const existingDay = dayByKey.get(`${mi + 1}:${wi + 1}:${di + 1}`);
          if (!existingDay) continue;

          // 1. Update workout & exercises in place for training days
          if (day.kind === 'TRAINING' && existingDay.workout_revision_id) {
            const wrId = existingDay.workout_revision_id;
            await query(
              m,
              `UPDATE workout_revisions SET title=$2, description=$3, revision=revision+1 WHERE id=$1`,
              [wrId, day.workout.title, day.workout.description],
            );

            const curEx = exByWorkout.get(wrId) ?? [];
            const nextEx = day.workout.exercises;
            const sharedLen = Math.min(curEx.length, nextEx.length);
            const hasPositionGap = curEx.some(
              (row, idx) => Number(row.position) !== idx,
            );
            if (hasPositionGap) {
              await query(
                m,
                `UPDATE workout_exercises SET position = position + 10000 WHERE workout_revision_id = $1 AND deleted_at IS NULL`,
                [wrId],
              );
            }

            for (let i = 0; i < sharedLen; i += 1) {
              const oldRow = curEx[i];
              const inc = nextEx[i];
              const repsMin =
                inc.prescription.mode === 'REPS'
                  ? inc.prescription.repsMin
                  : null;
              const repsMax =
                inc.prescription.mode === 'REPS'
                  ? inc.prescription.repsMax
                  : null;
              const durationSeconds =
                inc.prescription.mode === 'DURATION'
                  ? inc.prescription.durationSeconds
                  : null;
              const unchanged =
                !hasPositionGap &&
                Number(oldRow.position) === i &&
                oldRow.exercise_revision_id === inc.exerciseRevisionId &&
                Number(oldRow.set_count) === inc.prescription.setCount &&
                (oldRow.reps_min ?? null) === repsMin &&
                (oldRow.reps_max ?? null) === repsMax &&
                (oldRow.duration_seconds ?? null) === durationSeconds &&
                Number(oldRow.rest_seconds) === inc.prescription.restSeconds;
              if (unchanged) continue;

              if (
                oldRow.has_logs &&
                oldRow.exercise_revision_id !== inc.exerciseRevisionId
              ) {
                // Soft-remove logged exercise so trainee history stays exact, then insert new row at same position.
                await query(
                  m,
                  `UPDATE workout_exercises SET deleted_at = now() WHERE id = $1`,
                  [oldRow.id],
                );
                await query(
                  m,
                  `INSERT INTO workout_exercises(id,workout_revision_id,exercise_revision_id,position,set_count,reps_min,reps_max,duration_seconds,rest_seconds)
                   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
                  [
                    randomUUID(),
                    wrId,
                    inc.exerciseRevisionId,
                    i,
                    inc.prescription.setCount,
                    repsMin,
                    repsMax,
                    durationSeconds,
                    inc.prescription.restSeconds,
                  ],
                );
              } else {
                await query(
                  m,
                  `UPDATE workout_exercises
                   SET position=$2, exercise_revision_id=$3, set_count=$4, reps_min=$5, reps_max=$6, duration_seconds=$7, rest_seconds=$8
                   WHERE id=$1`,
                  [
                    oldRow.id,
                    i,
                    inc.exerciseRevisionId,
                    inc.prescription.setCount,
                    repsMin,
                    repsMax,
                    durationSeconds,
                    inc.prescription.restSeconds,
                  ],
                );
              }
            }

            // Extra trailing exercises to add
            for (let i = sharedLen; i < nextEx.length; i += 1) {
              const inc = nextEx[i];
              await query(
                m,
                `INSERT INTO workout_exercises(id,workout_revision_id,exercise_revision_id,position,set_count,reps_min,reps_max,duration_seconds,rest_seconds)
                 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
                [
                  randomUUID(),
                  wrId,
                  inc.exerciseRevisionId,
                  i,
                  inc.prescription.setCount,
                  inc.prescription.mode === 'REPS'
                    ? inc.prescription.repsMin
                    : null,
                  inc.prescription.mode === 'REPS'
                    ? inc.prescription.repsMax
                    : null,
                  inc.prescription.mode === 'DURATION'
                    ? inc.prescription.durationSeconds
                    : null,
                  inc.prescription.restSeconds,
                ],
              );
            }

            // Removed trailing exercises
            for (let i = nextEx.length; i < curEx.length; i += 1) {
              const oldRow = curEx[i];
              if (oldRow.has_logs) {
                await query(
                  m,
                  `UPDATE workout_exercises SET deleted_at = now() WHERE id = $1`,
                  [oldRow.id],
                );
              } else {
                await query(m, `DELETE FROM workout_exercises WHERE id = $1`, [
                  oldRow.id,
                ]);
              }
            }
          }

          // 2. Update meal slots in place for this nutrition template day
          const ntDayId = existingDay.nutrition_template_day_id;
          const curSlots = slotsByDay.get(ntDayId) ?? [];
          const nextSlots = day.meals;
          const slotsEqual =
            curSlots.length === nextSlots.length &&
            curSlots.every(
              (s, idx) =>
                s.meal_type === nextSlots[idx].mealType &&
                (s.local_time ?? null) === (nextSlots[idx].localTime ?? null) &&
                s.default_meal_version_id === nextSlots[idx].mealVersionId,
            );
          if (!slotsEqual) {
            const hasSlotGap = curSlots.some(
              (s, idx) => Number(s.position) !== idx,
            );
            if (hasSlotGap) {
              await query(
                m,
                `UPDATE meal_slots SET position = position + 10000 WHERE template_day_id = $1 AND deleted_at IS NULL`,
                [ntDayId],
              );
            }
            const sharedSlots = Math.min(curSlots.length, nextSlots.length);
            for (let i = 0; i < sharedSlots; i += 1) {
              const oldSlot = curSlots[i];
              const inc = nextSlots[i];
              if (
                !hasSlotGap &&
                Number(oldSlot.position) === i &&
                oldSlot.meal_type === inc.mealType &&
                (oldSlot.local_time ?? null) === (inc.localTime ?? null) &&
                oldSlot.default_meal_version_id === inc.mealVersionId
              ) {
                continue;
              }
              await query(
                m,
                `UPDATE meal_slots SET position=$2, meal_type=$3, local_time=$4::time, default_meal_version_id=$5 WHERE id=$1`,
                [
                  oldSlot.id,
                  i,
                  inc.mealType,
                  inc.localTime ?? null,
                  inc.mealVersionId,
                ],
              );
            }
            for (let i = sharedSlots; i < nextSlots.length; i += 1) {
              const inc = nextSlots[i];
              await query(
                m,
                `INSERT INTO meal_slots(id,template_day_id,position,meal_type,local_time,default_meal_version_id)
                 VALUES($1,$2,$3,$4,$5::time,$6)`,
                [
                  randomUUID(),
                  ntDayId,
                  i,
                  inc.mealType,
                  inc.localTime ?? null,
                  inc.mealVersionId,
                ],
              );
            }
            for (let i = nextSlots.length; i < curSlots.length; i += 1) {
              const oldSlot = curSlots[i];
              if (oldSlot.has_scheduled) {
                await query(
                  m,
                  `UPDATE meal_slots SET deleted_at = now() WHERE id = $1`,
                  [oldSlot.id],
                );
              } else {
                await query(m, `DELETE FROM meal_slots WHERE id = $1`, [
                  oldSlot.id,
                ]);
              }
            }
            changedTemplateDayIds.add(ntDayId);
          }
        }
      }
    }

    if (changedTemplateDayIds.size > 0) {
      await this.syncPendingNutritionDays(m, [...changedTemplateDayIds]);
    }
  }

  private async syncPendingNutritionDays(
    m: EntityManager,
    templateDayIds: string[],
  ) {
    // Only refresh today/future materialized nutrition_days where NO meal or item has been logged or user-swapped.
    const untouchedDays = (await query(
      m,
      `SELECT nd.id, nd.template_day_id
       FROM nutrition_days nd
       JOIN program_enrollments pe ON pe.id = nd.enrollment_id
       LEFT JOIN user_profiles up ON up.user_id = pe.user_id
       WHERE nd.template_day_id = ANY($1::uuid[])
         AND nd.local_date >= (now() AT TIME ZONE COALESCE(up.timezone, pe.timezone))::date
         AND NOT EXISTS (
           SELECT 1 FROM scheduled_meals sm
           WHERE sm.nutrition_day_id = nd.id
             AND (
               sm.status <> 'PENDING'
               OR sm.selection_version > 1
               OR EXISTS (
                 SELECT 1 FROM scheduled_meal_items smi
                 WHERE smi.scheduled_meal_id = sm.id
                   AND (smi.status <> 'PENDING' OR smi.selected_exchange_member_id <> smi.original_exchange_member_id)
               )
               OR EXISTS (
                 SELECT 1
                 FROM meal_item_substitutions mis
                 JOIN scheduled_meal_items smi ON smi.id = mis.scheduled_meal_item_id
                 WHERE smi.scheduled_meal_id = sm.id
               )
             )
         )
       FOR UPDATE OF nd`,
      [templateDayIds],
    )) as { id: string; template_day_id: string }[];
    if (!untouchedDays.length) return;

    const dayIds = untouchedDays.map((d) => d.id);
    await query(
      m,
      `DELETE FROM scheduled_meals WHERE nutrition_day_id = ANY($1::uuid[])`,
      [dayIds],
    );

    const activeSlots = (await query(
      m,
      `SELECT id, template_day_id, position, meal_type, local_time::text AS local_time, default_meal_version_id
       FROM meal_slots
       WHERE template_day_id = ANY($1::uuid[]) AND deleted_at IS NULL
       ORDER BY template_day_id, position`,
      [templateDayIds],
    )) as {
      id: string;
      template_day_id: string;
      position: number;
      meal_type: string;
      local_time: string | null;
      default_meal_version_id: string;
    }[];
    if (!activeSlots.length) return;

    const slotsByTemplate = new Map<string, typeof activeSlots>();
    const mealVersionIds = new Set<string>();
    for (const slot of activeSlots) {
      const list = slotsByTemplate.get(slot.template_day_id) ?? [];
      list.push(slot);
      slotsByTemplate.set(slot.template_day_id, list);
      mealVersionIds.add(slot.default_meal_version_id);
    }

    const templateItems = (await query(
      m,
      `SELECT mi.meal_version_id, mi.position, mi.default_exchange_member_id, mi.exchange_units,
              (mi.exchange_units * fem.portion_g_per_unit) AS portion_g
       FROM meal_items mi
       JOIN food_exchange_members fem ON fem.id = mi.default_exchange_member_id
       WHERE mi.meal_version_id = ANY($1::uuid[])
       ORDER BY mi.meal_version_id, mi.position`,
      [[...mealVersionIds]],
    )) as {
      meal_version_id: string;
      position: number;
      default_exchange_member_id: string;
      exchange_units: string | number;
      portion_g: string | number;
    }[];
    const itemsByMeal = new Map<string, typeof templateItems>();
    for (const item of templateItems) {
      const list = itemsByMeal.get(item.meal_version_id) ?? [];
      list.push(item);
      itemsByMeal.set(item.meal_version_id, list);
    }

    const smIds: string[] = [];
    const smDayIds: string[] = [];
    const smSlotIds: string[] = [];
    const smPos: number[] = [];
    const smTypes: string[] = [];
    const smTimes: (string | null)[] = [];
    const smVersions: string[] = [];

    const smiIds: string[] = [];
    const smiMealIds: string[] = [];
    const smiPos: number[] = [];
    const smiMemberIds: string[] = [];
    const smiUnits: (string | number)[] = [];
    const smiPortions: (string | number)[] = [];

    for (const nd of untouchedDays) {
      const slots = slotsByTemplate.get(nd.template_day_id) ?? [];
      for (const slot of slots) {
        const smId = randomUUID();
        smIds.push(smId);
        smDayIds.push(nd.id);
        smSlotIds.push(slot.id);
        smPos.push(slot.position);
        smTypes.push(slot.meal_type);
        smTimes.push(slot.local_time);
        smVersions.push(slot.default_meal_version_id);
        for (const item of itemsByMeal.get(slot.default_meal_version_id) ??
          []) {
          smiIds.push(randomUUID());
          smiMealIds.push(smId);
          smiPos.push(item.position);
          smiMemberIds.push(item.default_exchange_member_id);
          smiUnits.push(item.exchange_units);
          smiPortions.push(item.portion_g);
        }
      }
    }

    if (smIds.length) {
      await query(
        m,
        `INSERT INTO scheduled_meals(
           id, nutrition_day_id, meal_slot_id, position, meal_type, local_time,
           original_meal_version_id, selected_meal_version_id, selection_version, version, status
         )
         SELECT id, day_id, slot_id, pos, mt, lt::time, mv_id, mv_id, 1, 1, 'PENDING'
         FROM unnest($1::uuid[], $2::uuid[], $3::uuid[], $4::integer[], $5::text[], $6::text[], $7::uuid[])
           AS t(id, day_id, slot_id, pos, mt, lt, mv_id)`,
        [smIds, smDayIds, smSlotIds, smPos, smTypes, smTimes, smVersions],
      );
    }
    if (smiIds.length) {
      await query(
        m,
        `INSERT INTO scheduled_meal_items(
           id, scheduled_meal_id, selection_version, position,
           original_exchange_member_id, selected_exchange_member_id,
           exchange_units, portion_g, version, status
         )
         SELECT id, sm_id, 1, pos, member_id, member_id, units, portion_g, 1, 'PENDING'
         FROM unnest($1::uuid[], $2::uuid[], $3::integer[], $4::uuid[], $5::numeric[], $6::numeric[])
           AS t(id, sm_id, pos, member_id, units, portion_g)`,
        [smiIds, smiMealIds, smiPos, smiMemberIds, smiUnits, smiPortions],
      );
    }
  }

  async publish(actor: Actor, id: string) {
    const resourceId = await this.db.transaction(async (m) => {
      await this.lockActor(m, actor);
      const [program] = await query(
        m,
        `SELECT * FROM programs WHERE id=$1 AND NOT archived AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!program) throw new ApiError('NOT_FOUND', 404);
      const [version] = await query(
        m,
        `SELECT * FROM program_versions WHERE program_id=$1 AND deleted_at IS NULL ORDER BY version DESC LIMIT 1 FOR UPDATE`,
        [id],
      );
      if (!version) throw new ApiError('NOT_FOUND', 404);
      if (version.status !== 'DRAFT')
        throw new ApiError('ALREADY_PUBLISHED', 409);
      const [nutrition] = await query(
        m,
        `SELECT * FROM nutrition_plan_versions WHERE id=$1 FOR UPDATE`,
        [version.nutrition_plan_version_id],
      );
      if (!nutrition || nutrition.status !== 'DRAFT')
        throw new ApiError('PROGRAM_PAIR_INVALID', 409);
      await this.validatePublication(m, version, nutrition);
      await query(
        m,
        `UPDATE nutrition_plan_versions SET status='PUBLISHED',revision=revision+1 WHERE id=$1`,
        [nutrition.id],
      );
      await query(
        m,
        `UPDATE workout_revisions SET status='PUBLISHED',revision=revision+1 WHERE id IN (SELECT workout_revision_id FROM plan_days WHERE workout_revision_id IS NOT NULL AND week_id IN (SELECT w.id FROM plan_weeks w JOIN monthly_plans mp ON mp.id=w.monthly_plan_id WHERE mp.program_version_id=$1))`,
        [version.id],
      );
      await query(
        m,
        `UPDATE program_versions SET status='PUBLISHED',revision=revision+1 WHERE id=$1`,
        [version.id],
      );
      await this.cleanupExpiredSupersededVersionsInTx(m, id);
      return id;
    });
    return this.get(resourceId);
  }

  /**
   * Automatically removes superseded program versions whose last active trainee
   * enrollment has completed (+ 48h safety buffer). Versions with zero total
   * enrollments are hard-deleted; versions with historical enrollments are
   * soft-deleted (`deleted_at = now()`) so past trainee logs stay 100% intact.
   */
  async cleanupExpiredSupersededVersions(
    targetProgramId?: string,
  ): Promise<{ cleaned: number; hardDeleted: number; softDeleted: number }> {
    return this.db.transaction((m) =>
      this.cleanupExpiredSupersededVersionsInTx(m, targetProgramId),
    );
  }

  private async cleanupExpiredSupersededVersionsInTx(
    m: EntityManager,
    targetProgramId?: string,
  ): Promise<{ cleaned: number; hardDeleted: number; softDeleted: number }> {
    const candidates = (await query(
      m,
      `SELECT pv.id, pv.program_id, pv.nutrition_plan_version_id, pv.version
       FROM program_versions pv
       WHERE pv.deleted_at IS NULL
         AND ($1::uuid IS NULL OR pv.program_id = $1::uuid)
         AND pv.version < COALESCE((
           SELECT MAX(vp.version)
           FROM program_versions vp
           WHERE vp.program_id = pv.program_id
             AND vp.deleted_at IS NULL
             AND vp.status = 'PUBLISHED'
         ), 0)
       ORDER BY pv.program_id, pv.version ASC
       FOR UPDATE OF pv SKIP LOCKED`,
      [targetProgramId ?? null],
    )) as {
      id: string;
      program_id: string;
      nutrition_plan_version_id: string;
      version: number;
    }[];

    if (!candidates.length) {
      return { cleaned: 0, hardDeleted: 0, softDeleted: 0 };
    }

    const candidateIds = candidates.map((c) => c.id);
    const statsMap = await this.getActiveEnrollmentStats(m, candidateIds);

    // Check historical last-activity dates so we still respect the 48h buffer
    // after the final enrollment's end date before soft-deleting.
    const bufferCheckRows = (await query(
      m,
      `SELECT pe.program_version_id,
              to_char(
                MAX(
                  CASE
                    WHEN pe.ended_at IS NOT NULL THEN pe.ended_at::date
                    ELSE LEAST(
                      GREATEST(
                        pe.starts_on + GREATEST(npv.duration_days - 1, 0),
                        COALESCE(
                          (SELECT MAX(sd.local_date) FROM scheduled_days sd WHERE sd.enrollment_id = pe.id),
                          pe.starts_on
                        )
                      ),
                      pe.starts_on + GREATEST(npv.duration_days - 1, 0) + ${ENROLLMENT_INACTIVITY_GRACE_DAYS}
                    )
                  END
                ),
                'YYYY-MM-DD'
              ) AS last_finished_date
       FROM program_enrollments pe
       JOIN program_versions pv ON pv.id = pe.program_version_id
       JOIN nutrition_plan_versions npv ON npv.id = pv.nutrition_plan_version_id
       WHERE pe.program_version_id = ANY($1::uuid[])
       GROUP BY pe.program_version_id`,
      [candidateIds],
    )) as { program_version_id: string; last_finished_date: string | null }[];
    const lastFinishedByVersion = new Map<string, string | null>(
      bufferCheckRows.map((r) => [r.program_version_id, r.last_finished_date]),
    );
    const [nowRow] = await query(
      m,
      `SELECT to_char((now() AT TIME ZONE 'UTC')::date - ${AUTO_CLEANUP_BUFFER_DAYS}, 'YYYY-MM-DD') AS cutoff_date`,
    );
    const cutoffDate = String(nowRow.cutoff_date);

    let hardDeleted = 0;
    let softDeleted = 0;

    for (const candidate of candidates) {
      const stats = statsMap.get(candidate.id) ?? EMPTY_ENROLLMENT_STATS;
      if (stats.activeEnrollments > 0) continue;

      const inUse = await this.versionsInUse(
        m,
        [candidate.id],
        [candidate.nutrition_plan_version_id],
      );
      if (stats.totalEnrollments === 0 && !inUse) {
        await query(m, `SET LOCAL motion.allow_program_delete = 'on'`);
        await this.deleteVersionRows(
          m,
          [candidate.id],
          [candidate.nutrition_plan_version_id],
        );
        hardDeleted += 1;
        continue;
      }

      const lastFinishedStr = lastFinishedByVersion.get(candidate.id);
      if (lastFinishedStr && lastFinishedStr > cutoffDate) {
        continue;
      }

      await query(m, `SET LOCAL motion.allow_program_delete = 'on'`);
      await query(
        m,
        `UPDATE program_versions SET deleted_at = now() WHERE id = $1`,
        [candidate.id],
      );
      softDeleted += 1;
    }

    return {
      cleaned: hardDeleted + softDeleted,
      hardDeleted,
      softDeleted,
    };
  }

  async archive(actor: Actor, id: string) {
    await this.db.transaction(async (m) => {
      await this.lockActor(m, actor);
      const [program] = await query(
        m,
        `SELECT * FROM programs WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!program) throw new ApiError('NOT_FOUND', 404);
      const [version] = await query(
        m,
        `SELECT * FROM program_versions WHERE program_id=$1 AND deleted_at IS NULL ORDER BY version DESC LIMIT 1 FOR UPDATE`,
        [id],
      );
      if (!version) throw new ApiError('NOT_FOUND', 404);
      if (program.archived) throw new ApiError('CONTENT_ARCHIVED', 409);
      await query(m, `UPDATE programs SET archived=true WHERE id=$1`, [id]);
    });
    return this.get(id);
  }

  private async getActiveEnrollmentStats(
    m: DataSource | EntityManager,
    versionIds: string[],
  ): Promise<Map<string, EnrollmentWindowStats>> {
    const result = new Map<string, EnrollmentWindowStats>();
    if (!versionIds.length) return result;
    const rows = await query(
      m,
      `WITH version_months AS (
         SELECT mp.program_version_id, count(*)::int AS month_count
         FROM monthly_plans mp
         WHERE mp.program_version_id = ANY($1::uuid[])
         GROUP BY mp.program_version_id
       ),
       enrollment_bounds AS (
         SELECT
           pe.id,
           pe.program_version_id,
           pe.starts_on,
           pe.ended_at,
           COALESCE(up.timezone, pe.timezone) AS tz,
           (now() AT TIME ZONE COALESCE(up.timezone, pe.timezone))::date AS local_today,
           COALESCE(vm.month_count, 0) AS month_count,
           (SELECT count(*)::int FROM completed_training_months cm WHERE cm.enrollment_id = pe.id) AS completed_months,
           EXISTS (
             SELECT 1 FROM scheduled_days sd
             WHERE sd.enrollment_id = pe.id AND sd.status = 'SCHEDULED'
           ) AS has_remaining_scheduled,
           GREATEST(
             COALESCE(vm.month_count, 0) -
             (SELECT count(DISTINCT mp.id)::int
              FROM scheduled_days sd
              JOIN plan_days pd ON pd.id = sd.plan_day_id
              JOIN plan_weeks pw ON pw.id = pd.week_id
              JOIN monthly_plans mp ON mp.id = pw.monthly_plan_id
              WHERE sd.enrollment_id = pe.id),
             0
           ) AS unscheduled_months,
           GREATEST(
             (pe.starts_on + GREATEST(npv.duration_days - 1, 0)),
             (
               COALESCE(
                 (SELECT MAX(sd.local_date) FROM scheduled_days sd WHERE sd.enrollment_id = pe.id),
                 (pe.starts_on - 1)
               ) + GREATEST(
                 COALESCE(vm.month_count, 0) -
                 (SELECT count(DISTINCT mp.id)::int
                  FROM scheduled_days sd
                  JOIN plan_days pd ON pd.id = sd.plan_day_id
                  JOIN plan_weeks pw ON pw.id = pd.week_id
                  JOIN monthly_plans mp ON mp.id = pw.monthly_plan_id
                  WHERE sd.enrollment_id = pe.id),
                 0
               ) * 28
             )
           ) AS expected_end_date,
           (pe.starts_on + GREATEST(npv.duration_days - 1, 0) + ${ENROLLMENT_INACTIVITY_GRACE_DAYS}) AS max_lifecycle_end_date
         FROM program_enrollments pe
         LEFT JOIN user_profiles up ON up.user_id = pe.user_id
         JOIN program_versions pv ON pv.id = pe.program_version_id
         JOIN nutrition_plan_versions npv ON npv.id = pv.nutrition_plan_version_id
         LEFT JOIN version_months vm ON vm.program_version_id = pv.id
         WHERE pe.program_version_id = ANY($1::uuid[])
       ),
       active_bounds AS (
         SELECT
           *,
           LEAST(
             GREATEST(expected_end_date, local_today + unscheduled_months * 28),
             max_lifecycle_end_date
           ) AS effective_end_date
         FROM enrollment_bounds
         WHERE ended_at IS NULL
           AND local_today <= max_lifecycle_end_date
           AND (
             expected_end_date >= local_today
             OR (month_count > 0 AND completed_months < month_count)
             OR has_remaining_scheduled
           )
       )
       SELECT
         eb.program_version_id,
         count(eb.id)::int AS total_enrollments,
         count(ab.id)::int AS active_enrollments,
         to_char(MAX(ab.starts_on), 'YYYY-MM-DD') AS latest_enrollment_starts_on,
         to_char(MAX(ab.effective_end_date), 'YYYY-MM-DD') AS latest_enrollment_ends_on,
         to_char(
           (
             (MAX(((ab.effective_end_date + 1)::timestamp AT TIME ZONE ab.tz)) AT TIME ZONE 'UTC')::date +
             CASE
               WHEN (MAX(((ab.effective_end_date + 1)::timestamp AT TIME ZONE ab.tz)) AT TIME ZONE 'UTC')::time > time '00:00:00'
               THEN 1
               ELSE 0
             END + ${AUTO_CLEANUP_BUFFER_DAYS}
           ),
           'YYYY-MM-DD'
         ) AS earliest_deletable_on,
         MAX(GREATEST(1, (ab.effective_end_date - ab.local_today + 1)::int)) AS days_remaining
       FROM enrollment_bounds eb
       LEFT JOIN active_bounds ab ON ab.id = eb.id
       GROUP BY eb.program_version_id`,
      [versionIds],
    );
    for (const row of rows) {
      result.set(row.program_version_id as string, {
        totalEnrollments: Number(row.total_enrollments ?? 0),
        activeEnrollments: Number(row.active_enrollments ?? 0),
        latestEnrollmentStartsOn:
          (row.latest_enrollment_starts_on as string | null) ?? null,
        latestEnrollmentEndsOn:
          (row.latest_enrollment_ends_on as string | null) ?? null,
        earliestDeletableOn:
          (row.earliest_deletable_on as string | null) ?? null,
        daysRemaining:
          row.days_remaining === null || row.days_remaining === undefined
            ? null
            : Number(row.days_remaining),
      });
    }
    return result;
  }

  private async versionsInUse(
    m: EntityManager,
    versionIds: string[],
    nutritionVersionIds: string[],
  ): Promise<boolean> {
    if (!versionIds.length) return false;
    const [usage] = await query(
      m,
      `SELECT (
         EXISTS(SELECT 1 FROM program_enrollments WHERE program_version_id = ANY($1::uuid[]))
         OR EXISTS(
           SELECT 1 FROM completed_training_months ctm
           JOIN monthly_plans mp ON mp.id = ctm.monthly_plan_id
           WHERE mp.program_version_id = ANY($1::uuid[])
         )
         OR EXISTS(
           SELECT 1 FROM scheduled_days sd
           JOIN plan_days pd ON pd.id = sd.plan_day_id
           JOIN plan_weeks pw ON pw.id = pd.week_id
           JOIN monthly_plans mp ON mp.id = pw.monthly_plan_id
           WHERE mp.program_version_id = ANY($1::uuid[])
         )
         OR EXISTS(
           SELECT 1 FROM nutrition_days nd
           JOIN nutrition_template_days ntd ON ntd.id = nd.template_day_id
           WHERE ntd.nutrition_plan_version_id = ANY($2::uuid[])
         )
         OR EXISTS(
           SELECT 1 FROM scheduled_days sd
           JOIN nutrition_template_days ntd ON ntd.id = sd.nutrition_template_day_id
           WHERE ntd.nutrition_plan_version_id = ANY($2::uuid[])
         )
         OR EXISTS(
           SELECT 1 FROM scheduled_meals sm
           JOIN meal_slots ms ON ms.id = sm.meal_slot_id
           JOIN nutrition_template_days ntd ON ntd.id = ms.template_day_id
           WHERE ntd.nutrition_plan_version_id = ANY($2::uuid[])
         )
       ) AS in_use`,
      [versionIds, nutritionVersionIds],
    );
    return Boolean(usage?.in_use);
  }

  private async deleteVersionRows(
    m: EntityManager,
    versionIds: string[],
    nutritionVersionIds: string[],
  ) {
    const workoutRows = versionIds.length
      ? await query(
          m,
          `SELECT DISTINCT wr.id AS revision_id, wr.workout_id
           FROM plan_days pd
           JOIN plan_weeks pw ON pw.id = pd.week_id
           JOIN monthly_plans mp ON mp.id = pw.monthly_plan_id
           JOIN workout_revisions wr ON wr.id = pd.workout_revision_id
           WHERE mp.program_version_id = ANY($1::uuid[])`,
          [versionIds],
        )
      : [];
    const workoutRevisionIds = workoutRows.map((r) => r.revision_id as string);
    const workoutIds = [
      ...new Set(workoutRows.map((r) => r.workout_id as string)),
    ];

    const nutritionPlanRows = nutritionVersionIds.length
      ? await query(
          m,
          `SELECT DISTINCT nutrition_plan_id
           FROM nutrition_plan_versions
           WHERE id = ANY($1::uuid[])`,
          [nutritionVersionIds],
        )
      : [];
    const nutritionPlanIds = nutritionPlanRows.map(
      (r) => r.nutrition_plan_id as string,
    );

    await query(m, `SET LOCAL motion.allow_program_delete = 'on'`);

    if (versionIds.length > 0) {
      await query(
        m,
        `UPDATE program_versions SET approved_hint_version_id=NULL WHERE id = ANY($1::uuid[])`,
        [versionIds],
      );
      await query(
        m,
        `DELETE FROM program_hint_versions WHERE program_version_id = ANY($1::uuid[])`,
        [versionIds],
      );
      await query(
        m,
        `DELETE FROM plan_days
         WHERE week_id IN (
           SELECT pw.id FROM plan_weeks pw
           JOIN monthly_plans mp ON mp.id = pw.monthly_plan_id
           WHERE mp.program_version_id = ANY($1::uuid[])
         )`,
        [versionIds],
      );
      await query(
        m,
        `DELETE FROM plan_weeks
         WHERE monthly_plan_id IN (
           SELECT id FROM monthly_plans WHERE program_version_id = ANY($1::uuid[])
         )`,
        [versionIds],
      );
      await query(
        m,
        `DELETE FROM monthly_plans WHERE program_version_id = ANY($1::uuid[])`,
        [versionIds],
      );
      await query(
        m,
        `DELETE FROM program_version_supported_goals WHERE program_version_id = ANY($1::uuid[])`,
        [versionIds],
      );
      await query(
        m,
        `DELETE FROM program_version_supported_levels WHERE program_version_id = ANY($1::uuid[])`,
        [versionIds],
      );
      await query(
        m,
        `DELETE FROM program_versions WHERE id = ANY($1::uuid[])`,
        [versionIds],
      );
    }

    if (nutritionVersionIds.length > 0) {
      await query(
        m,
        `DELETE FROM meal_slots
         WHERE template_day_id IN (
           SELECT id FROM nutrition_template_days
           WHERE nutrition_plan_version_id = ANY($1::uuid[])
         )`,
        [nutritionVersionIds],
      );
      await query(
        m,
        `DELETE FROM nutrition_template_days WHERE nutrition_plan_version_id = ANY($1::uuid[])`,
        [nutritionVersionIds],
      );
      await query(
        m,
        `DELETE FROM nutrition_plan_versions WHERE id = ANY($1::uuid[])`,
        [nutritionVersionIds],
      );
    }
    if (nutritionPlanIds.length > 0) {
      await query(
        m,
        `DELETE FROM nutrition_plans np
         WHERE np.id = ANY($1::uuid[])
           AND NOT EXISTS (
             SELECT 1 FROM nutrition_plan_versions npv
             WHERE npv.nutrition_plan_id = np.id
           )`,
        [nutritionPlanIds],
      );
    }
    if (workoutRevisionIds.length > 0) {
      const orphanRevs = await query(
        m,
        `SELECT wr.id
         FROM workout_revisions wr
         WHERE wr.id = ANY($1::uuid[])
           AND NOT EXISTS (SELECT 1 FROM plan_days pd WHERE pd.workout_revision_id = wr.id)
           AND NOT EXISTS (
             SELECT 1 FROM workout_set_logs wsl
             JOIN workout_exercises we ON we.id = wsl.workout_exercise_id
             WHERE we.workout_revision_id = wr.id
           )
           AND NOT EXISTS (
             SELECT 1 FROM workout_manual_completions wmc
             JOIN workout_exercises we ON we.id = wmc.workout_exercise_id
             WHERE we.workout_revision_id = wr.id
           )`,
        [workoutRevisionIds],
      );
      const orphanRevIds = orphanRevs.map((r) => r.id as string);
      if (orphanRevIds.length > 0) {
        await query(
          m,
          `DELETE FROM workout_exercises WHERE workout_revision_id = ANY($1::uuid[])`,
          [orphanRevIds],
        );
        await query(
          m,
          `DELETE FROM workout_revisions WHERE id = ANY($1::uuid[])`,
          [orphanRevIds],
        );
      }
    }
    if (workoutIds.length > 0) {
      await query(
        m,
        `DELETE FROM workouts w
         WHERE w.id = ANY($1::uuid[])
           AND NOT EXISTS (SELECT 1 FROM workout_revisions wr WHERE wr.workout_id = w.id)`,
        [workoutIds],
      );
    }
  }

  async deleteVersionPermanently(actor: Actor, id: string, versionId: string) {
    return this.db.transaction(async (m) => {
      await this.lockActor(m, actor);
      const [program] = await query(
        m,
        `SELECT id, archived FROM programs WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!program) throw new ApiError('NOT_FOUND', 404);

      const [target] = await query(
        m,
        `SELECT id, version, status, nutrition_plan_version_id
         FROM program_versions
         WHERE id=$1 AND program_id=$2 AND deleted_at IS NULL
         FOR UPDATE`,
        [versionId, id],
      );
      if (!target) throw new ApiError('NOT_FOUND', 404);

      if (!program.archived && target.status === 'PUBLISHED') {
        const [live] = await query(
          m,
          `SELECT id
           FROM program_versions
           WHERE program_id=$1 AND deleted_at IS NULL AND status='PUBLISHED'
           ORDER BY version DESC
           LIMIT 1`,
          [id],
        );
        if (live?.id === target.id) {
          throw new ApiError(
            'PROGRAM_MUST_BE_ARCHIVED',
            409,
            'Archive this published program before deleting its active published version.',
          );
        }
      }

      const statsMap = await this.getActiveEnrollmentStats(m, [versionId]);
      const stats = statsMap.get(versionId) ?? EMPTY_ENROLLMENT_STATS;
      if (stats.activeEnrollments > 0) {
        throw new ApiError(
          'PROGRAM_VERSION_IN_USE',
          409,
          `This program version has ${stats.activeEnrollments} active trainee enrollment(s). Latest enrollment ends on ${stats.latestEnrollmentEndsOn ?? 'unknown'} (${stats.daysRemaining ?? 0} day(s) remaining).`,
          stats,
        );
      }

      const nutritionIds = target.nutrition_plan_version_id
        ? [target.nutrition_plan_version_id as string]
        : [];
      const hasHistory = await this.versionsInUse(m, [versionId], nutritionIds);
      const deletionMode: 'HARD' | 'SOFT' = hasHistory ? 'SOFT' : 'HARD';

      if (deletionMode === 'SOFT') {
        await query(m, `SET LOCAL motion.allow_program_delete = 'on'`);
        await query(
          m,
          `UPDATE program_versions SET deleted_at=now() WHERE id=$1`,
          [versionId],
        );
      } else {
        await this.deleteVersionRows(m, [versionId], nutritionIds);
      }

      const [remainingVisible] = await query(
        m,
        `SELECT count(*)::int AS count
         FROM program_versions
         WHERE program_id=$1 AND deleted_at IS NULL`,
        [id],
      );
      const remainingVersions = Number(remainingVisible?.count ?? 0);
      let deletedProgram = false;
      let effectiveDeletionMode: 'HARD' | 'SOFT' = deletionMode;
      if (remainingVersions === 0) {
        const [remainingTotal] = await query(
          m,
          `SELECT count(*)::int AS count
           FROM program_versions
           WHERE program_id=$1`,
          [id],
        );
        if (Number(remainingTotal?.count ?? 0) === 0) {
          await query(m, `DELETE FROM programs WHERE id=$1`, [id]);
        } else {
          await query(
            m,
            `UPDATE programs SET deleted_at=now(), archived=true WHERE id=$1`,
            [id],
          );
          effectiveDeletionMode = 'SOFT';
        }
        deletedProgram = true;
      }

      return {
        id,
        versionId,
        version: Number(target.version),
        deleted: true,
        deletionMode: effectiveDeletionMode,
        deletedProgram,
        remainingVersions,
      };
    });
  }

  async deletePermanently(actor: Actor, id: string) {
    return this.db.transaction(async (m) => {
      await this.lockActor(m, actor);
      const [program] = await query(
        m,
        `SELECT id, slug, archived FROM programs WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!program) throw new ApiError('NOT_FOUND', 404);

      const versions = await query(
        m,
        `SELECT id, status, nutrition_plan_version_id
         FROM program_versions
         WHERE program_id=$1 AND deleted_at IS NULL
         FOR UPDATE`,
        [id],
      );
      const hasPublished = versions.some((v) => v.status === 'PUBLISHED');
      if (!program.archived && hasPublished) {
        throw new ApiError(
          'PROGRAM_MUST_BE_ARCHIVED',
          409,
          'Archive this published program before deleting it.',
        );
      }

      const versionIds = versions.map((v) => v.id as string);
      const statsMap = await this.getActiveEnrollmentStats(m, versionIds);
      const summary = summarizeEnrollmentStats([...statsMap.values()]);
      if (summary.activeEnrollments > 0) {
        throw new ApiError(
          'PROGRAM_IN_USE',
          409,
          `This program has ${summary.activeEnrollments} active trainee enrollment(s). Latest enrollment ends on ${summary.latestEnrollmentEndsOn ?? 'unknown'} (${summary.daysRemaining ?? 0} day(s) remaining).`,
          summary,
        );
      }

      const nutritionVersionIds = versions
        .map((v) => v.nutrition_plan_version_id as string)
        .filter(Boolean);
      const hasHistory = await this.versionsInUse(
        m,
        versionIds,
        nutritionVersionIds,
      );
      let deletionMode: 'HARD' | 'SOFT' = hasHistory ? 'SOFT' : 'HARD';

      if (deletionMode === 'SOFT') {
        await query(m, `SET LOCAL motion.allow_program_delete = 'on'`);
        if (versionIds.length > 0) {
          await query(
            m,
            `UPDATE program_versions SET deleted_at=now() WHERE id = ANY($1::uuid[])`,
            [versionIds],
          );
        }
        await query(
          m,
          `UPDATE programs SET deleted_at=now(), archived=true WHERE id=$1`,
          [id],
        );
      } else {
        await this.deleteVersionRows(m, versionIds, nutritionVersionIds);
        const [remainingSoft] = await query(
          m,
          `SELECT count(*)::int AS count FROM program_versions WHERE program_id=$1`,
          [id],
        );
        if (Number(remainingSoft?.count ?? 0) === 0) {
          await query(m, `DELETE FROM programs WHERE id=$1`, [id]);
        } else {
          await query(
            m,
            `UPDATE programs SET deleted_at=now(), archived=true WHERE id=$1`,
            [id],
          );
          deletionMode = 'SOFT';
        }
      }

      return { id, deleted: true, deletionMode };
    });
  }

  async saveActiveHint(
    actor: Actor,
    id: string,
    input: {
      originalText: string;
      structuredHints: Record<string, unknown>;
    },
  ) {
    const hintId = await this.db.transaction(async (m) => {
      await this.lockActor(m, actor);
      const [version] = await query(
        m,
        `SELECT pv.* FROM program_versions pv JOIN programs p ON p.id=pv.program_id WHERE p.id=$1 AND NOT p.archived AND p.deleted_at IS NULL AND pv.deleted_at IS NULL ORDER BY pv.version DESC LIMIT 1 FOR UPDATE OF pv`,
        [id],
      );
      if (!version) throw new ApiError('NOT_FOUND', 404);
      const targetVersionIds: string[] = [version.id as string];
      if (version.status === 'DRAFT') {
        const [livePublished] = await query(
          m,
          `SELECT id FROM program_versions WHERE program_id=$1 AND status='PUBLISHED' AND deleted_at IS NULL ORDER BY version DESC LIMIT 1 FOR UPDATE`,
          [id],
        );
        if (livePublished && livePublished.id !== version.id) {
          targetVersionIds.push(livePublished.id as string);
        }
      }
      await query(m, `SET LOCAL motion.allow_hint_replace = 'on'`);
      let primaryHintId = '';
      for (const targetVersionId of targetVersionIds) {
        const createdId = randomUUID();
        if (!primaryHintId) primaryHintId = createdId;
        await query(
          m,
          `UPDATE program_versions SET approved_hint_version_id=NULL WHERE id=$1`,
          [targetVersionId],
        );
        await query(
          m,
          `DELETE FROM program_hint_versions WHERE program_version_id=$1`,
          [targetVersionId],
        );
        await query(
          m,
          `INSERT INTO program_hint_versions(id,program_version_id,version,original_text,structured_hints,status,approved_by,approved_at) VALUES($1,$2,1,$3,$4,'APPROVED',$5,now())`,
          [
            createdId,
            targetVersionId,
            input.originalText,
            input.structuredHints,
            actor.userId,
          ],
        );
        await query(
          m,
          `UPDATE program_versions SET approved_hint_version_id=$2 WHERE id=$1`,
          [targetVersionId, createdId],
        );
      }
      return primaryHintId;
    });
    const [hint] = await query(
      this.db,
      `SELECT * FROM program_hint_versions WHERE id=$1`,
      [hintId],
    );
    return hint;
  }

  async clearActiveHint(actor: Actor, id: string) {
    return this.db.transaction(async (m) => {
      await this.lockActor(m, actor);
      const [version] = await query(
        m,
        `SELECT pv.* FROM program_versions pv JOIN programs p ON p.id=pv.program_id WHERE p.id=$1 AND NOT p.archived AND p.deleted_at IS NULL AND pv.deleted_at IS NULL ORDER BY pv.version DESC LIMIT 1 FOR UPDATE OF pv`,
        [id],
      );
      if (!version) throw new ApiError('NOT_FOUND', 404);
      const targetVersionIds: string[] = [version.id as string];
      if (version.status === 'DRAFT') {
        const [livePublished] = await query(
          m,
          `SELECT id FROM program_versions WHERE program_id=$1 AND status='PUBLISHED' AND deleted_at IS NULL ORDER BY version DESC LIMIT 1 FOR UPDATE`,
          [id],
        );
        if (livePublished && livePublished.id !== version.id) {
          targetVersionIds.push(livePublished.id as string);
        }
      }
      await query(m, `SET LOCAL motion.allow_hint_replace = 'on'`);
      await query(
        m,
        `UPDATE program_versions SET approved_hint_version_id=NULL WHERE id = ANY($1::uuid[])`,
        [targetVersionIds],
      );
      await query(
        m,
        `DELETE FROM program_hint_versions WHERE program_version_id = ANY($1::uuid[])`,
        [targetVersionIds],
      );
      return { programId: id, programVersionId: version.id, cleared: true };
    });
  }

  async addHint(
    actor: Actor,
    id: string,
    input: {
      originalText: string;
      structuredHints: Record<string, unknown>;
    },
  ) {
    const hintId = await this.db.transaction(async (m) => {
      await this.lockActor(m, actor);
      const [version] = await query(
        m,
        `SELECT pv.* FROM program_versions pv JOIN programs p ON p.id=pv.program_id WHERE p.id=$1 AND NOT p.archived AND p.deleted_at IS NULL AND pv.deleted_at IS NULL ORDER BY pv.version DESC LIMIT 1 FOR UPDATE OF pv`,
        [id],
      );
      if (!version) throw new ApiError('NOT_FOUND', 404);
      if (version.status !== 'DRAFT')
        throw new ApiError('PROGRAM_VERSION_IMMUTABLE', 409);
      const [last] = await query(
        m,
        `SELECT COALESCE(max(version),0)::integer AS version FROM program_hint_versions WHERE program_version_id=$1`,
        [version.id],
      );
      const createdId = randomUUID();
      const hint = (
        await query(
          m,
          `INSERT INTO program_hint_versions(id,program_version_id,version,original_text,structured_hints) VALUES($1,$2,$3,$4,$5) RETURNING *`,
          [
            createdId,
            version.id,
            last.version + 1,
            input.originalText,
            input.structuredHints,
          ],
        )
      )[0];
      await query(
        m,
        `UPDATE program_versions SET approved_hint_version_id=NULL,revision=revision+1 WHERE id=$1`,
        [version.id],
      );
      return hint.id;
    });
    const [hint] = await query(
      this.db,
      `SELECT * FROM program_hint_versions WHERE id=$1`,
      [hintId],
    );
    return hint;
  }

  async rewriteHint(actor: Actor, id: string, originalText: string) {
    const [version] = await query(
      this.db,
      `SELECT pv.title,pv.description,pv.primary_goal AS "primaryGoal",
              ARRAY(SELECT primary_goal_code FROM program_version_supported_goals WHERE program_version_id=pv.id ORDER BY primary_goal_code) AS "supportedGoals",
              pv.ideal_level AS "idealLevel",
              pv.training_days_per_week AS "trainingDaysPerWeek",
              pv.intended_audience AS "intendedAudience",
              ARRAY(SELECT fitness_level_code FROM program_version_supported_levels WHERE program_version_id=pv.id ORDER BY fitness_level_code) AS "supportedLevels"
       FROM program_versions pv JOIN programs p ON p.id=pv.program_id
       WHERE p.id=$1 AND NOT p.archived AND p.deleted_at IS NULL AND pv.deleted_at IS NULL ORDER BY pv.version DESC LIMIT 1`,
      [id],
    );
    if (!version) throw new ApiError('NOT_FOUND', 404);
    const rewriter = this.rewriter ?? new RewriterService(this.db);
    return rewriter.previewProgramHints(actor.userId, {
      ...version,
      originalText,
    });
  }

  async approveHint(actor: Actor, id: string, hintId: string) {
    const approvedId = await this.db.transaction(async (m) => {
      await this.lockActor(m, actor);
      const [version] = await query(
        m,
        `SELECT pv.* FROM program_versions pv JOIN programs p ON p.id=pv.program_id WHERE p.id=$1 AND NOT p.archived AND p.deleted_at IS NULL AND pv.deleted_at IS NULL ORDER BY pv.version DESC LIMIT 1 FOR UPDATE OF pv`,
        [id],
      );
      if (!version) throw new ApiError('NOT_FOUND', 404);
      if (version.status !== 'DRAFT')
        throw new ApiError('PROGRAM_VERSION_IMMUTABLE', 409);
      const [hint] = await query(
        m,
        `UPDATE program_hint_versions SET status='APPROVED',approved_by=$3,approved_at=now() WHERE id=$1 AND program_version_id=$2 AND status='DRAFT' RETURNING *`,
        [hintId, version.id, actor.userId],
      );
      if (!hint) throw new ApiError('PROGRAM_HINT_NOT_FOUND', 404);
      await query(
        m,
        `UPDATE program_versions SET approved_hint_version_id=$2,revision=revision+1 WHERE id=$1`,
        [version.id, hintId],
      );
      return hint.id;
    });
    const [hint] = await query(
      this.db,
      `SELECT * FROM program_hint_versions WHERE id=$1`,
      [approvedId],
    );
    return hint;
  }

  private async createVersion(
    m: EntityManager,
    programId: string,
    version: number,
    input: Omit<ProgramAggregate, 'slug'>,
  ) {
    await this.validateReferences(m, input, false);
    const [program] = await query(m, `SELECT slug FROM programs WHERE id=$1`, [
      programId,
    ]);
    const nutritionPlanId = randomUUID();
    const nutritionVersionId = randomUUID();
    const versionId = randomUUID();
    await query(m, `INSERT INTO nutrition_plans(id,slug) VALUES($1,$2)`, [
      nutritionPlanId,
      `${program.slug}-nutrition-v${version}-${nutritionPlanId.slice(0, 8)}`,
    ]);
    await query(
      m,
      `INSERT INTO nutrition_plan_versions(id,nutrition_plan_id,version,duration_days) VALUES($1,$2,1,$3)`,
      [nutritionVersionId, nutritionPlanId, input.months.length * 28],
    );
    await query(
      m,
      `INSERT INTO program_versions(id,program_id,version,title,primary_goal,ideal_level,training_days_per_week,description,intended_audience,nutrition_plan_version_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        versionId,
        programId,
        version,
        input.title,
        input.primaryGoal,
        input.idealLevel,
        input.trainingDaysPerWeek,
        input.description,
        input.intendedAudience,
        nutritionVersionId,
      ],
    );
    if (input.supportedGoals.length) {
      await query(
        m,
        `INSERT INTO program_version_supported_goals(program_version_id,primary_goal_code)
         SELECT $1, code FROM unnest($2::text[]) AS code`,
        [versionId, input.supportedGoals],
      );
    }
    if (input.supportedLevels.length) {
      await query(
        m,
        `INSERT INTO program_version_supported_levels(program_version_id,fitness_level_code)
         SELECT $1, code FROM unnest($2::text[]) AS code`,
        [versionId, input.supportedLevels],
      );
    }
    await this.insertSchedule(m, versionId, nutritionVersionId, input);
    return versionId;
  }

  private async updateMetadata(
    m: EntityManager,
    id: string,
    input: Omit<ProgramAggregate, 'slug'>,
  ) {
    await query(
      m,
      `UPDATE program_versions SET title=$2,primary_goal=$3,ideal_level=$4,training_days_per_week=$5,description=$6,intended_audience=$7 WHERE id=$1`,
      [
        id,
        input.title,
        input.primaryGoal,
        input.idealLevel,
        input.trainingDaysPerWeek,
        input.description,
        input.intendedAudience,
      ],
    );
    await query(
      m,
      `DELETE FROM program_version_supported_goals WHERE program_version_id=$1`,
      [id],
    );
    if (input.supportedGoals.length) {
      await query(
        m,
        `INSERT INTO program_version_supported_goals(program_version_id,primary_goal_code)
         SELECT $1, code FROM unnest($2::text[]) AS code`,
        [id, input.supportedGoals],
      );
    }
    await query(
      m,
      `DELETE FROM program_version_supported_levels WHERE program_version_id=$1`,
      [id],
    );
    if (input.supportedLevels.length) {
      await query(
        m,
        `INSERT INTO program_version_supported_levels(program_version_id,fitness_level_code)
         SELECT $1, code FROM unnest($2::text[]) AS code`,
        [id, input.supportedLevels],
      );
    }
  }

  private async clearSchedule(
    m: EntityManager,
    programVersionId: string,
    nutritionVersionId: string,
  ) {
    const linkedWorkouts = await query(
      m,
      `SELECT DISTINCT wr.id AS revision_id, wr.workout_id
       FROM plan_days pd
       JOIN plan_weeks w ON w.id = pd.week_id
       JOIN monthly_plans mp ON mp.id = w.monthly_plan_id
       JOIN workout_revisions wr ON wr.id = pd.workout_revision_id
       WHERE mp.program_version_id = $1`,
      [programVersionId],
    );
    const revisionIds = linkedWorkouts.map(
      (r: { revision_id: string }) => r.revision_id,
    );
    const workoutIds = [
      ...new Set(
        linkedWorkouts.map((r: { workout_id: string }) => r.workout_id),
      ),
    ];
    await query(
      m,
      `DELETE FROM plan_days WHERE week_id IN (SELECT w.id FROM plan_weeks w JOIN monthly_plans mp ON mp.id=w.monthly_plan_id WHERE mp.program_version_id=$1)`,
      [programVersionId],
    );
    await query(
      m,
      `DELETE FROM plan_weeks WHERE monthly_plan_id IN (SELECT id FROM monthly_plans WHERE program_version_id=$1)`,
      [programVersionId],
    );
    await query(m, `DELETE FROM monthly_plans WHERE program_version_id=$1`, [
      programVersionId,
    ]);
    await query(
      m,
      `DELETE FROM meal_slots WHERE template_day_id IN (SELECT id FROM nutrition_template_days WHERE nutrition_plan_version_id=$1)`,
      [nutritionVersionId],
    );
    await query(
      m,
      `DELETE FROM nutrition_template_days WHERE nutrition_plan_version_id=$1`,
      [nutritionVersionId],
    );
    if (revisionIds.length) {
      await query(
        m,
        `DELETE FROM workout_exercises WHERE workout_revision_id = ANY($1::uuid[])`,
        [revisionIds],
      );
      await query(
        m,
        `DELETE FROM workout_revisions
         WHERE id = ANY($1::uuid[])
           AND NOT EXISTS (SELECT 1 FROM plan_days pd WHERE pd.workout_revision_id = workout_revisions.id)`,
        [revisionIds],
      );
    }
    if (workoutIds.length) {
      await query(
        m,
        `DELETE FROM workouts
         WHERE id = ANY($1::uuid[])
           AND NOT EXISTS (SELECT 1 FROM workout_revisions wr WHERE wr.workout_id = workouts.id)`,
        [workoutIds],
      );
    }
  }

  private async validateReferences(
    m: EntityManager,
    input: Omit<ProgramAggregate, 'slug'>,
    publication: boolean,
  ) {
    const goalCodes = new Set([input.primaryGoal, ...input.supportedGoals]);
    const goals = await query(
      m,
      `SELECT code FROM primary_goals WHERE active AND code=ANY($1::text[])`,
      [[...goalCodes]],
    );
    const availableGoals = new Set(
      goals.map((row: { code: string }) => row.code),
    );
    const unavailableGoals = [...goalCodes].filter(
      (code) => !availableGoals.has(code),
    );
    if (unavailableGoals.length)
      throw new ApiError(
        'PRIMARY_GOAL_NOT_FOUND',
        422,
        `Primary goal value(s) ${unavailableGoals.join(', ')} are unavailable or inactive. Fetch GET /references/primary-goals for currently available values.`,
        { primary_goal_codes: unavailableGoals },
      );
    const levels = await query(
      m,
      `SELECT code FROM fitness_levels WHERE active AND code=ANY($1::text[])`,
      [[...new Set([input.idealLevel, ...input.supportedLevels])]],
    );
    const requestedLevels = new Set([
      input.idealLevel,
      ...input.supportedLevels,
    ]);
    const availableLevels = new Set(
      levels.map((row: { code: string }) => row.code),
    );
    const unavailableLevels = [...requestedLevels].filter(
      (code) => !availableLevels.has(code),
    );
    if (unavailableLevels.length)
      throw new ApiError(
        'FITNESS_LEVEL_NOT_FOUND',
        422,
        `Fitness level value(s) ${unavailableLevels.join(', ')} are unavailable or inactive. Fetch GET /references/fitness-levels for currently available values.`,
        { fitness_level_codes: unavailableLevels },
      );
    const exerciseIds = new Set<string>();
    const mealIds = new Set<string>();
    for (const month of input.months) {
      for (const week of month.weeks) {
        const trainingDays = week.days.filter((d) => d.kind === 'TRAINING');
        if (trainingDays.length !== input.trainingDaysPerWeek)
          throw new ApiError('PROGRAM_WEEK_TRAINING_DAYS_INVALID', 422);
        for (const day of week.days) {
          if (day.kind === 'TRAINING') {
            for (const exercise of day.workout.exercises) {
              exerciseIds.add(exercise.exerciseRevisionId);
            }
          }
          for (const slot of day.meals) {
            mealIds.add(slot.mealVersionId);
          }
        }
      }
    }

    const uniqueExerciseIds = [...exerciseIds];
    if (uniqueExerciseIds.length) {
      const validExercises = await query(
        m,
        `SELECT er.id FROM exercise_revisions er
         JOIN exercises e ON e.id=er.exercise_id
         WHERE er.id = ANY($1::uuid[])
           AND er.deleted_at IS NULL
           AND NOT e.archived
           AND e.deleted_at IS NULL
           AND ($2::boolean=false OR er.status='PUBLISHED')
         FOR SHARE OF er, e`,
        [uniqueExerciseIds, publication],
      );
      const validSet = new Set(
        validExercises.map((row: { id: string }) => row.id),
      );
      const missingExercise = uniqueExerciseIds.find((id) => !validSet.has(id));
      if (missingExercise) {
        throw new ApiError(
          'PROGRAM_EXERCISE_UNAVAILABLE',
          422,
          `Exercise revision "${missingExercise}" is unavailable.`,
          { exercise_revision_id: missingExercise },
        );
      }
    }

    const uniqueMealIds = [...mealIds];
    if (uniqueMealIds.length) {
      const validMeals = await query(
        m,
        `SELECT mv.id FROM meal_versions mv
         JOIN meals m ON m.id=mv.meal_id
         JOIN meal_sections ms ON ms.id=mv.section_id
         WHERE mv.id = ANY($1::uuid[])
           AND mv.deleted_at IS NULL
           AND NOT m.archived
           AND m.deleted_at IS NULL
           AND NOT ms.archived
           AND ($2::boolean=false OR (mv.status='PUBLISHED' AND mv.availability_status='AVAILABLE'))
         FOR SHARE OF mv, m, ms`,
        [uniqueMealIds, publication],
      );
      const validSet = new Set(validMeals.map((row: { id: string }) => row.id));
      const missingMeal = uniqueMealIds.find((id) => !validSet.has(id));
      if (missingMeal) {
        throw new ApiError(
          'PROGRAM_MEAL_UNAVAILABLE',
          422,
          `Meal version "${missingMeal}" is unavailable.`,
          { meal_version_id: missingMeal },
        );
      }
    }
  }

  private async insertSchedule(
    m: EntityManager,
    programVersionId: string,
    nutritionVersionId: string,
    input: Omit<ProgramAggregate, 'slug'>,
  ) {
    const monthIds: string[] = [];
    const monthPositions: number[] = [];
    const monthTitles: string[] = [];

    const weekIds: string[] = [];
    const weekMonthIds: string[] = [];
    const weekPositions: number[] = [];

    const nutritionDayIds: string[] = [];
    const nutritionDayPositions: number[] = [];

    const workoutIds: string[] = [];
    const workoutSlugs: string[] = [];

    const workoutRevIds: string[] = [];
    const workoutRevWorkoutIds: string[] = [];
    const workoutRevTitles: string[] = [];
    const workoutRevDescs: string[] = [];

    const weIds: string[] = [];
    const weWorkoutRevIds: string[] = [];
    const weExerciseRevIds: string[] = [];
    const wePositions: number[] = [];
    const weSetCounts: number[] = [];
    const weRepsMins: (number | null)[] = [];
    const weRepsMaxs: (number | null)[] = [];
    const weDurations: (number | null)[] = [];
    const weRests: number[] = [];

    const planDayIds: string[] = [];
    const planDayWeekIds: string[] = [];
    const planDayPositions: number[] = [];
    const planDayKinds: string[] = [];
    const planDayWorkoutRevIds: (string | null)[] = [];
    const planDayNutritionDayIds: string[] = [];

    const slotIds: string[] = [];
    const slotTemplateDayIds: string[] = [];
    const slotPositions: number[] = [];
    const slotMealTypes: string[] = [];
    const slotLocalTimes: (string | null)[] = [];
    const slotMealVersionIds: string[] = [];

    let ordinal = 0;
    for (let monthIndex = 0; monthIndex < input.months.length; monthIndex++) {
      const month = input.months[monthIndex];
      const monthId = randomUUID();
      monthIds.push(monthId);
      monthPositions.push(monthIndex + 1);
      monthTitles.push(month.title);

      for (let weekIndex = 0; weekIndex < 4; weekIndex++) {
        const weekId = randomUUID();
        weekIds.push(weekId);
        weekMonthIds.push(monthId);
        weekPositions.push(weekIndex + 1);

        for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
          const day = month.weeks[weekIndex].days[dayIndex];
          ordinal++;
          const nutritionDayId = randomUUID();
          nutritionDayIds.push(nutritionDayId);
          nutritionDayPositions.push(ordinal);

          let workoutRevisionId: string | null = null;
          if (day.kind === 'TRAINING') {
            const workoutId = randomUUID();
            workoutRevisionId = randomUUID();
            workoutIds.push(workoutId);
            workoutSlugs.push(`program-${programVersionId}-${ordinal}`);

            workoutRevIds.push(workoutRevisionId);
            workoutRevWorkoutIds.push(workoutId);
            workoutRevTitles.push(day.workout.title);
            workoutRevDescs.push(day.workout.description);

            for (
              let position = 0;
              position < day.workout.exercises.length;
              position++
            ) {
              const exercise = day.workout.exercises[position];
              const prescription = exercise.prescription;
              weIds.push(randomUUID());
              weWorkoutRevIds.push(workoutRevisionId);
              weExerciseRevIds.push(exercise.exerciseRevisionId);
              wePositions.push(position);
              weSetCounts.push(prescription.setCount);
              weRepsMins.push(
                prescription.mode === 'REPS' ? prescription.repsMin : null,
              );
              weRepsMaxs.push(
                prescription.mode === 'REPS' ? prescription.repsMax : null,
              );
              weDurations.push(
                prescription.mode === 'DURATION'
                  ? prescription.durationSeconds
                  : null,
              );
              weRests.push(prescription.restSeconds);
            }
          }

          planDayIds.push(randomUUID());
          planDayWeekIds.push(weekId);
          planDayPositions.push(dayIndex + 1);
          planDayKinds.push(day.kind);
          planDayWorkoutRevIds.push(workoutRevisionId);
          planDayNutritionDayIds.push(nutritionDayId);

          for (let position = 0; position < day.meals.length; position++) {
            const slot = day.meals[position];
            slotIds.push(randomUUID());
            slotTemplateDayIds.push(nutritionDayId);
            slotPositions.push(position);
            slotMealTypes.push(slot.mealType);
            slotLocalTimes.push(slot.localTime);
            slotMealVersionIds.push(slot.mealVersionId);
          }
        }
      }
    }

    if (monthIds.length) {
      await query(
        m,
        `INSERT INTO monthly_plans(id,program_version_id,position,title)
         SELECT id, $1, pos, title
         FROM unnest($2::uuid[], $3::integer[], $4::text[]) AS t(id, pos, title)`,
        [programVersionId, monthIds, monthPositions, monthTitles],
      );
    }
    if (weekIds.length) {
      await query(
        m,
        `INSERT INTO plan_weeks(id,monthly_plan_id,position)
         SELECT id, mp_id, pos
         FROM unnest($1::uuid[], $2::uuid[], $3::integer[]) AS t(id, mp_id, pos)`,
        [weekIds, weekMonthIds, weekPositions],
      );
    }
    if (nutritionDayIds.length) {
      await query(
        m,
        `INSERT INTO nutrition_template_days(id,nutrition_plan_version_id,day_position)
         SELECT id, $1, pos
         FROM unnest($2::uuid[], $3::integer[]) AS t(id, pos)`,
        [nutritionVersionId, nutritionDayIds, nutritionDayPositions],
      );
    }
    if (workoutIds.length) {
      await query(
        m,
        `INSERT INTO workouts(id,slug)
         SELECT id, slug
         FROM unnest($1::uuid[], $2::text[]) AS t(id, slug)`,
        [workoutIds, workoutSlugs],
      );
      await query(
        m,
        `INSERT INTO workout_revisions(id,workout_id,version,title,description)
         SELECT id, w_id, 1, title, descr
         FROM unnest($1::uuid[], $2::uuid[], $3::text[], $4::text[])
           AS t(id, w_id, title, descr)`,
        [
          workoutRevIds,
          workoutRevWorkoutIds,
          workoutRevTitles,
          workoutRevDescs,
        ],
      );
    }
    if (weIds.length) {
      await query(
        m,
        `INSERT INTO workout_exercises(id,workout_revision_id,exercise_revision_id,position,set_count,reps_min,reps_max,duration_seconds,rest_seconds)
         SELECT * FROM unnest(
           $1::uuid[], $2::uuid[], $3::uuid[], $4::integer[], $5::integer[],
           $6::integer[], $7::integer[], $8::integer[], $9::integer[]
         )`,
        [
          weIds,
          weWorkoutRevIds,
          weExerciseRevIds,
          wePositions,
          weSetCounts,
          weRepsMins,
          weRepsMaxs,
          weDurations,
          weRests,
        ],
      );
    }
    if (planDayIds.length) {
      await query(
        m,
        `INSERT INTO plan_days(id,week_id,position,kind,workout_revision_id,nutrition_template_day_id)
         SELECT * FROM unnest(
           $1::uuid[], $2::uuid[], $3::integer[], $4::text[], $5::uuid[], $6::uuid[]
         )`,
        [
          planDayIds,
          planDayWeekIds,
          planDayPositions,
          planDayKinds,
          planDayWorkoutRevIds,
          planDayNutritionDayIds,
        ],
      );
    }
    if (slotIds.length) {
      await query(
        m,
        `INSERT INTO meal_slots(id,template_day_id,position,meal_type,local_time,default_meal_version_id)
         SELECT id, td_id, pos, mt, lt::time, mv_id
         FROM unnest(
           $1::uuid[], $2::uuid[], $3::integer[], $4::text[], $5::text[], $6::uuid[]
         ) AS t(id, td_id, pos, mt, lt, mv_id)`,
        [
          slotIds,
          slotTemplateDayIds,
          slotPositions,
          slotMealTypes,
          slotLocalTimes,
          slotMealVersionIds,
        ],
      );
    }
  }

  private async validatePublication(
    m: EntityManager,
    version: Record<string, any>,
    nutrition: Record<string, any>,
  ) {
    const [shape] = await query(
      m,
      `SELECT count(DISTINCT mp.id)::integer AS months,count(DISTINCT w.id)::integer AS weeks,count(DISTINCT d.id)::integer AS days,count(DISTINCT nt.id)::integer AS nutrition_days,count(DISTINCT ms.id) FILTER(WHERE ms.deleted_at IS NULL)::integer AS slots,count(DISTINCT d.id) FILTER(WHERE d.kind='TRAINING')::integer AS training_days FROM monthly_plans mp LEFT JOIN plan_weeks w ON w.monthly_plan_id=mp.id LEFT JOIN plan_days d ON d.week_id=w.id LEFT JOIN nutrition_template_days nt ON nt.id=d.nutrition_template_day_id LEFT JOIN meal_slots ms ON ms.template_day_id=nt.id AND ms.deleted_at IS NULL WHERE mp.program_version_id=$1`,
      [version.id],
    );
    const expectedDays = shape.months * 28;
    const [nutritionDayCount] = await query(
      m,
      `SELECT count(*)::integer AS count FROM nutrition_template_days WHERE nutrition_plan_version_id=$1`,
      [nutrition.id],
    );
    if (
      shape.months < 1 ||
      shape.weeks !== shape.months * 4 ||
      shape.days !== expectedDays ||
      shape.nutrition_days !== expectedDays ||
      nutritionDayCount.count !== expectedDays ||
      nutrition.duration_days !== expectedDays ||
      shape.slots < expectedDays
    )
      throw new ApiError('PROGRAM_SCHEDULE_INCOMPLETE', 422);
    const [emptyDay] = await query(
      m,
      `SELECT nt.id FROM nutrition_template_days nt LEFT JOIN meal_slots ms ON ms.template_day_id=nt.id AND ms.deleted_at IS NULL WHERE nt.nutrition_plan_version_id=$1 GROUP BY nt.id HAVING count(ms.id)=0 LIMIT 1`,
      [nutrition.id],
    );
    if (emptyDay) throw new ApiError('PROGRAM_SCHEDULE_INCOMPLETE', 422);
    const invalidWeek = await query(
      m,
      `SELECT w.id FROM plan_weeks w JOIN monthly_plans mp ON mp.id=w.monthly_plan_id JOIN plan_days d ON d.week_id=w.id WHERE mp.program_version_id=$1 GROUP BY w.id HAVING count(d.id)<>7 OR count(*) FILTER(WHERE d.kind='TRAINING')<>$2 LIMIT 1`,
      [version.id, version.training_days_per_week],
    );
    if (invalidWeek.length) throw new ApiError('PROGRAM_WEEK_INVALID', 422);
    const [workouts] = await query(
      m,
      `SELECT count(*)::integer AS total,count(*) FILTER(WHERE wr.status<>'DRAFT')::integer AS non_draft,count(*) FILTER(WHERE x.exercise_count=0)::integer AS empty FROM plan_days d JOIN plan_weeks w ON w.id=d.week_id JOIN monthly_plans mp ON mp.id=w.monthly_plan_id JOIN workout_revisions wr ON wr.id=d.workout_revision_id LEFT JOIN LATERAL(SELECT count(*)::integer AS exercise_count FROM workout_exercises we WHERE we.workout_revision_id=wr.id AND we.deleted_at IS NULL) x ON true WHERE mp.program_version_id=$1 AND d.kind='TRAINING'`,
      [version.id],
    );
    if (workouts.total === 0 || workouts.empty > 0 || workouts.non_draft > 0)
      throw new ApiError('PROGRAM_WORKOUTS_INCOMPLETE', 422);
    const [exerciseCheck] = await query(
      m,
      `SELECT count(*)::integer AS total,count(*) FILTER(WHERE er.status<>'PUBLISHED' OR er.deleted_at IS NOT NULL OR e.archived OR e.deleted_at IS NOT NULL OR length(trim(er.content->>'description'))=0)::integer AS invalid FROM plan_days d JOIN plan_weeks w ON w.id=d.week_id JOIN monthly_plans mp ON mp.id=w.monthly_plan_id JOIN workout_exercises we ON we.workout_revision_id=d.workout_revision_id AND we.deleted_at IS NULL JOIN exercise_revisions er ON er.id=we.exercise_revision_id JOIN exercises e ON e.id=er.exercise_id WHERE mp.program_version_id=$1`,
      [version.id],
    );
    if (exerciseCheck.total === 0 || exerciseCheck.invalid > 0)
      throw new ApiError('PROGRAM_EXERCISE_UNAVAILABLE', 422);
    const [badMeals] = await query(
      m,
      `SELECT count(*)::integer AS total FROM meal_slots ms JOIN nutrition_template_days nt ON nt.id=ms.template_day_id JOIN meal_versions mv ON mv.id=ms.default_meal_version_id JOIN meals m ON m.id=mv.meal_id JOIN meal_sections sec ON sec.id=mv.section_id WHERE nt.nutrition_plan_version_id=$1 AND ms.deleted_at IS NULL AND (mv.status<>'PUBLISHED' OR mv.deleted_at IS NOT NULL OR mv.availability_status<>'AVAILABLE' OR m.archived OR m.deleted_at IS NOT NULL OR sec.archived OR NOT EXISTS(SELECT 1 FROM meal_items mi WHERE mi.meal_version_id=mv.id) OR EXISTS(SELECT 1 FROM meal_items mi JOIN food_exchange_members fem ON fem.id=mi.default_exchange_member_id JOIN food_exchange_group_versions fgv ON fgv.id=fem.group_version_id JOIN food_exchange_groups fg ON fg.id=fgv.group_id JOIN food_versions fv ON fv.id=fem.food_version_id JOIN foods f ON f.id=fv.food_id WHERE mi.meal_version_id=mv.id AND (fem.deleted_at IS NOT NULL OR fg.archived OR fg.deleted_at IS NOT NULL OR fgv.status<>'PUBLISHED' OR fgv.deleted_at IS NOT NULL OR fv.status<>'PUBLISHED' OR fv.deleted_at IS NOT NULL OR f.archived OR f.deleted_at IS NOT NULL)))`,
      [nutrition.id],
    );
    if (badMeals.total > 0)
      throw new ApiError('PROGRAM_MEALS_UNPUBLISHED', 422);
    const [hints] = await query(
      m,
      `SELECT count(*)::integer AS total FROM program_hint_versions WHERE program_version_id=$1`,
      [version.id],
    );
    if (hints.total > 0) {
      const [approved] = await query(
        m,
        `SELECT h.id FROM program_hint_versions h WHERE h.id=$1 AND h.program_version_id=$2 AND h.status='APPROVED' AND h.version=(SELECT max(h2.version) FROM program_hint_versions h2 WHERE h2.program_version_id=$2)`,
        [version.approved_hint_version_id, version.id],
      );
      if (!approved) throw new ApiError('PROGRAM_HINT_APPROVAL_REQUIRED', 422);
    }
    const [mispaired] = await query(
      m,
      `SELECT count(*)::integer AS total FROM plan_days d JOIN plan_weeks w ON w.id=d.week_id JOIN monthly_plans mp ON mp.id=w.monthly_plan_id JOIN nutrition_template_days nt ON nt.id=d.nutrition_template_day_id WHERE mp.program_version_id=$1 AND (nt.nutrition_plan_version_id<>$2 OR nt.day_position<>((mp.position-1)*28+(w.position-1)*7+d.position))`,
      [version.id, nutrition.id],
    );
    if (mispaired.total > 0)
      throw new ApiError('PROGRAM_NUTRITION_PAIR_INVALID', 422);
  }
}

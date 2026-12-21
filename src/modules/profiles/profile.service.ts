import { ProgramMatchingService } from '../matching/program-matching.service';
import { ProgramEligibilityPolicy } from '../matching/program-eligibility.policy';
import { matchingProfile } from '../matching/matching.contract';
import { MediaService } from '../media/media.service';
import { query } from '../../infrastructure/database/query';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ApiError } from '../../common/http';
import * as dto from './profile.dto';
import { assertAgeEligible } from './profile.policy';
import {
  assertReonboardingAllowed,
  computeReonboardingStatus,
  loadActiveEnrollmentContext,
} from '../enrollments/reonboarding.policy';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';

// Program-defining fields that cannot be changed via PATCH /me while an active enrollment exists.
const enrolledLockedFields = [
  'gender',
  'date_of_birth',
  'height_cm',
  'primary_goal',
  'fitness_level',
] as const satisfies ReadonlyArray<keyof typeof dto.profileFields>;

// The matching profile includes age calculated in the user's timezone (used only prior to initial enrollment).
const matchingProfileFields = [
  'gender',
  'date_of_birth',
  'timezone',
  'height_cm',
  'weight_kg',
  'target_weight_kg',
  'primary_goal',
  'fitness_level',
  'training_days_per_week',
] as const satisfies ReadonlyArray<keyof typeof dto.profileFields>;

@Injectable()
export class ProfileService {
  constructor(
    @Inject(DataSource) public db: DataSource,
    @Inject(ProgramMatchingService) private matching: ProgramMatchingService,
    @Optional() @Inject(MediaService) private readonly media?: MediaService,
    @Optional()
    @Inject(SubscriptionsService)
    private readonly subscriptions?: SubscriptionsService,
  ) {}
  private profileResponse(row: Record<string, any>): Record<string, any> {
    const { training_weekdays, ...profile } = row;
    delete profile.profile_revision;
    delete profile.program_change_count;
    delete profile.program_change_used_at;
    return {
      ...profile,
      // The integer column is retained internally for compatibility with existing records;
      // clients receive the user's actual chosen weekdays, never an inferred schedule.
      training_days_per_week: training_weekdays ?? null,
    };
  }
  async lock(m: EntityManager, id: string) {
    const [u] = await query(
      m,
      `SELECT id FROM users WHERE id=$1 AND status='ACTIVE' FOR UPDATE`,
      [id],
    );
    if (!u) throw new ApiError('ACCOUNT_UNAVAILABLE', 403);
  }
  async event(m: EntityManager, id: string, type: string, revision: number) {
    await query(
      m,
      `INSERT INTO domain_events(id,user_id,type,revision) VALUES($1,$2,$3,$4)`,
      [randomUUID(), id, type, revision],
    );
  }
  async me(id: string) {
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const [u] = await query(
        m,
        `SELECT id,email_normalized AS email,verified_at FROM users WHERE id=$1`,
        [id],
      );
      const [profileRow] = await query(
        m,
        `SELECT * FROM user_profiles WHERE user_id=$1`,
        [id],
      );
      const profile = this.profileResponse(profileRow);
      const [state] = await query(
        m,
        `SELECT injury_revision FROM user_restriction_states WHERE user_id=$1`,
        [id],
      );
      const injuries = await query(
        m,
        `SELECT * FROM user_injuries WHERE user_id=$1 AND status='ACTIVE' ORDER BY confirmed_at,id`,
        [id],
      );
      const activeContext = await loadActiveEnrollmentContext(m, id);
      return {
        user: u,
        profile,
        injuries,
        injury_revision: state.injury_revision,
        food_preferences: await this.getPreferences(id, m),
        matching: await this.matching.status(id, m),
        reonboarding: computeReonboardingStatus(activeContext),
        subscription: this.subscriptions
          ? await this.subscriptions.getSummary(id, m)
          : null,
      };
    });
  }
  async updateProfile(
    m: EntityManager,
    id: string,
    input: Record<string, unknown>,
    weightSource: 'ONBOARDING' | 'PROFILE' = 'PROFILE',
    obsoleteMediaKeys?: string[],
  ) {
    if (input.gender) {
      const [gender] = await query(
        m,
        `SELECT code FROM genders WHERE code=$1 AND active`,
        [input.gender],
      );
      if (!gender)
        throw new ApiError(
          'GENDER_NOT_FOUND',
          422,
          `Gender value "${input.gender}" is unavailable or inactive. Fetch GET /references/genders for currently available values.`,
          { gender: input.gender },
        );
    }
    if (input.fitness_level) {
      const [level] = await query(
        m,
        `SELECT code FROM fitness_levels WHERE code=$1 AND active`,
        [input.fitness_level],
      );
      if (!level)
        throw new ApiError(
          'FITNESS_LEVEL_NOT_FOUND',
          422,
          `Fitness level value "${input.fitness_level}" is unavailable or inactive. Fetch GET /references/fitness-levels for currently available values.`,
          { fitness_level: input.fitness_level },
        );
    }
    if (input.primary_goal) {
      const [goal] = await query(
        m,
        `SELECT code FROM primary_goals WHERE code=$1 AND active`,
        [input.primary_goal],
      );
      if (!goal)
        throw new ApiError(
          'PRIMARY_GOAL_NOT_FOUND',
          422,
          `Primary goal value "${input.primary_goal}" is unavailable or inactive. Fetch GET /references/primary-goals for currently available values.`,
          { primary_goal: input.primary_goal },
        );
    }
    if (input.date_of_birth || input.timezone) {
      const [current] = await query(
        m,
        `SELECT date_of_birth::text,timezone FROM user_profiles WHERE user_id=$1`,
        [id],
      );
      const birth = input.date_of_birth || current.date_of_birth;
      if (birth)
        assertAgeEligible(
          String(birth),
          String(input.timezone || current.timezone),
        );
    }
    let previousAvatar: {
      id: string;
      storage_key: string;
      upload_key: string;
    } | null = null;
    if (input.avatar_media_id !== undefined) {
      if (input.avatar_media_id) {
        const [asset] = await query(
          m,
          `SELECT id FROM media_assets WHERE id=$1 AND owner_user_id=$2 AND status='READY' AND NOT library_asset`,
          [input.avatar_media_id, id],
        );
        if (!asset) throw new ApiError('INVALID_AVATAR');
      }
      const [existingAvatar] = await query(
        m,
        `SELECT ma.id, ma.storage_key, ma.upload_key
         FROM user_profiles up
         JOIN media_assets ma ON ma.id = up.avatar_media_id
         WHERE up.user_id = $1 AND ma.owner_user_id = $1 AND NOT ma.library_asset`,
        [id],
      );
      if (existingAvatar && existingAvatar.id !== input.avatar_media_id) {
        previousAvatar = existingAvatar;
      }
    }
    const allowed = Object.keys(dto.profileFields);
    const pairs: [string, unknown][] = [];
    for (const [key, value] of Object.entries(input)) {
      if (!allowed.includes(key)) continue;
      if (key === 'training_days_per_week') {
        pairs.push(['training_weekdays', value]);
        pairs.push(['training_days_per_week', (value as string[]).length]);
      } else {
        pairs.push([key, value]);
      }
    }
    const values = pairs.map(([, v]) => v);
    const [p] = await query(
      m,
      `UPDATE user_profiles SET ${pairs.map(([k], i) => `${k}=$${i + 2}`).join(',')},profile_revision=profile_revision+1 WHERE user_id=$1 RETURNING *`,
      [id, ...values],
    );
    if (!p) throw new ApiError('NOT_FOUND', 404);
    if (previousAvatar) {
      await query(
        m,
        `DELETE FROM media_assets WHERE id=$1 AND owner_user_id=$2 AND NOT library_asset`,
        [previousAvatar.id, id],
      );
      if (obsoleteMediaKeys) {
        if (previousAvatar.storage_key)
          obsoleteMediaKeys.push(previousAvatar.storage_key);
        if (
          previousAvatar.upload_key &&
          previousAvatar.upload_key !== previousAvatar.storage_key
        ) {
          obsoleteMediaKeys.push(previousAvatar.upload_key);
        }
      }
    }
    if (input.timezone) {
      await query(
        m,
        `UPDATE program_enrollments SET timezone=$2 WHERE user_id=$1 AND ended_at IS NULL`,
        [id, p.timezone],
      );
    }
    if (
      Array.isArray(input.training_days_per_week) &&
      input.training_days_per_week.length > 0
    ) {
      const updatedEnrollments = (await query(
        m,
        `UPDATE program_enrollments e
         SET training_weekdays = $2
         FROM program_versions pv
         WHERE e.program_version_id = pv.id
           AND e.user_id = $1
           AND e.ended_at IS NULL
           AND pv.training_days_per_week = cardinality($2::text[])
         RETURNING e.id, (now() AT TIME ZONE COALESCE($3::text, e.timezone))::date::text AS "localToday"`,
        [id, input.training_days_per_week, p.timezone],
      )) as Array<{ id: string; localToday: string }>;
      if (updatedEnrollments[0]) {
        await this.rescheduleFutureScheduledDays(
          m,
          updatedEnrollments[0].id,
          updatedEnrollments[0].localToday,
          input.training_days_per_week as string[],
        );
      }
    }
    if (input.weight_kg !== undefined && p.weight_kg !== null) {
      await query(
        m,
        `INSERT INTO weight_logs(id,user_id,local_date,weight_kg,source)
         VALUES($1,$2,(now() AT TIME ZONE COALESCE($3,'UTC'))::date,$4,$5)
         ON CONFLICT (user_id,local_date) DO UPDATE
           SET weight_kg=EXCLUDED.weight_kg,source=EXCLUDED.source,created_at=now()`,
        [randomUUID(), id, p.timezone, p.weight_kg, weightSource],
      );
    }
    await this.event(m, id, 'PROFILE_UPDATED', p.profile_revision);
    return this.profileResponse(p);
  }
  private async rescheduleFutureScheduledDays(
    m: EntityManager,
    enrollmentId: string,
    localToday: string,
    trainingWeekdays: string[],
  ) {
    // Remap remaining future unstarted weeks (and eligible partial current weeks)
    // while keeping local_date and nutrition_template_day_id anchored to calendar order.
    const rows = (await query(
      m,
      `SELECT sd.id, sd.local_date::text AS date, sd.plan_day_id AS "planDayId",
              sd.status, d.week_id AS "weekId", d.kind, d.position AS "dayPosition",
              (ARRAY['SUNDAY','MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY'])
                [1 + extract(dow FROM sd.local_date)::int] AS weekday,
              EXISTS (
                SELECT 1 FROM workout_sessions ws
                WHERE ws.scheduled_day_id = sd.id AND ws.status IN ('IN_PROGRESS', 'COMPLETED')
              ) AS "hasSession"
       FROM scheduled_days sd
       JOIN plan_days d ON d.id = sd.plan_day_id
       WHERE sd.enrollment_id = $1
       ORDER BY sd.local_date ASC`,
      [enrollmentId],
    )) as Array<{
      id: string;
      date: string;
      planDayId: string;
      status: string;
      weekId: string;
      kind: 'TRAINING' | 'REST';
      dayPosition: number;
      weekday: string;
      hasSession: boolean;
    }>;

    const weekdaySet = new Set(trainingWeekdays);
    const byWeek = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = byWeek.get(row.weekId) ?? [];
      list.push(row);
      byWeek.set(row.weekId, list);
    }

    const updates: Array<{ id: string; planDayId: string }> = [];
    for (const weekRows of byWeek.values()) {
      const editable = weekRows.filter(
        (r) => r.date > localToday && r.status === 'SCHEDULED' && !r.hasSession,
      );
      if (editable.length < 2) continue;

      const desiredTrainingDays = editable.filter((r) =>
        weekdaySet.has(r.weekday),
      );
      const desiredRestDays = editable.filter(
        (r) => !weekdaySet.has(r.weekday),
      );
      const templateTraining = editable
        .filter((r) => r.kind === 'TRAINING')
        .sort((a, b) => a.dayPosition - b.dayPosition);
      const templateRest = editable
        .filter((r) => r.kind === 'REST')
        .sort((a, b) => a.dayPosition - b.dayPosition);

      // Only swap when counts match exactly (always true for full future weeks,
      // and true for partial current weeks whenever remaining slots align).
      if (
        desiredTrainingDays.length !== templateTraining.length ||
        desiredRestDays.length !== templateRest.length
      ) {
        continue;
      }

      for (let i = 0; i < desiredTrainingDays.length; i += 1) {
        const target = desiredTrainingDays[i];
        const nextPlanDayId = templateTraining[i].planDayId;
        if (target.planDayId !== nextPlanDayId) {
          updates.push({ id: target.id, planDayId: nextPlanDayId });
        }
      }
      for (let i = 0; i < desiredRestDays.length; i += 1) {
        const target = desiredRestDays[i];
        const nextPlanDayId = templateRest[i].planDayId;
        if (target.planDayId !== nextPlanDayId) {
          updates.push({ id: target.id, planDayId: nextPlanDayId });
        }
      }
    }

    if (updates.length > 0) {
      await query(
        m,
        `UPDATE scheduled_days sd
         SET plan_day_id = u.plan_day_id
         FROM unnest($1::uuid[], $2::uuid[]) AS u(id, plan_day_id)
         WHERE sd.id = u.id`,
        [updates.map((u) => u.id), updates.map((u) => u.planDayId)],
      );
    }
  }

  private async eraseObsoleteMedia(keys: string[]) {
    if (!this.media || !keys.length) return;
    for (const key of keys) {
      await this.media.erase(key).catch(() => undefined);
    }
  }
  async patch(id: string, input: z.infer<typeof dto.profilePatch>) {
    const obsoleteMediaKeys: string[] = [];
    const profile = await this.db.transaction(async (m) => {
      await this.lock(m, id);
      const activeContext = await loadActiveEnrollmentContext(m, id);
      if (activeContext) {
        const [current] = await query(
          m,
          `SELECT gender, date_of_birth::text AS date_of_birth, height_cm, primary_goal, fitness_level
           FROM user_profiles WHERE user_id=$1`,
          [id],
        );
        const changedLockedFields: string[] = [];
        if (current) {
          for (const field of enrolledLockedFields) {
            const nextVal = input[field];
            if (nextVal === undefined) continue;
            const prevVal = current[field];
            const changed =
              field === 'height_cm'
                ? prevVal === null ||
                  prevVal === undefined ||
                  Number(prevVal) !== Number(nextVal)
                : field === 'date_of_birth'
                  ? String(prevVal ?? '').slice(0, 10) !== String(nextVal)
                  : prevVal !== nextVal;
            if (changed) changedLockedFields.push(field);
          }
        }
        if (changedLockedFields.length > 0) {
          const reonboarding = computeReonboardingStatus(activeContext);
          throw new ApiError(
            'ONBOARDING_FIELDS_LOCKED',
            409,
            reonboarding.allowed
              ? 'Program-defining profile fields cannot be changed via PATCH /me while enrolled. Use PUT /me/onboarding to re-onboard and update your program.'
              : 'Program-defining profile fields are locked while your current program is active.',
            { lockedFields: changedLockedFields, reonboarding },
          );
        }
        if (
          Array.isArray(input.training_days_per_week) &&
          input.training_days_per_week.length !==
            activeContext.programTrainingDaysPerWeek
        ) {
          const reonboarding = computeReonboardingStatus(activeContext);
          throw new ApiError(
            'TRAINING_DAYS_COUNT_LOCKED',
            409,
            `You can swap training weekdays while keeping the same count (${activeContext.programTrainingDaysPerWeek} days/week) for your active program.`,
            {
              requiredDaysPerWeek: activeContext.programTrainingDaysPerWeek,
              providedDaysPerWeek: input.training_days_per_week.length,
              reonboarding,
            },
          );
        }
      }
      const updated = await this.updateProfile(
        m,
        id,
        input,
        'PROFILE',
        obsoleteMediaKeys,
      );
      if (
        !activeContext &&
        matchingProfileFields.some((field) => input[field] !== undefined)
      ) {
        await this.matching.triggerUser(id, false, m);
      }
      return updated;
    });
    await this.eraseObsoleteMedia(obsoleteMediaKeys);
    return profile;
  }
  async onboard(id: string, input: z.infer<typeof dto.onboarding>) {
    assertAgeEligible(input.date_of_birth, input.timezone);
    const obsoleteMediaKeys: string[] = [];
    const result = await this.db.transaction(async (m) => {
      await this.lock(m, id);
      const activeContext = await loadActiveEnrollmentContext(m, id);
      const reonboarding = computeReonboardingStatus(activeContext);
      const mode = assertReonboardingAllowed(reonboarding);
      if (mode !== 'INITIAL') {
        await this.subscriptions?.assertActiveOrInitialAccess(id, m);
      }

      // When re-onboarding while enrolled, ensure at least one published eligible
      // program exists BEFORE mutating locked profile fields so profile & enrollment
      // can never desync on an unmatchable combination.
      if (activeContext) {
        const dateParts = new Intl.DateTimeFormat('en-CA', {
          timeZone: input.timezone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).formatToParts(new Date());
        const part = (type: string) =>
          dateParts.find((v) => v.type === type)!.value;
        const today = `${part('year')}-${part('month')}-${part('day')}`;
        let age =
          Number(part('year')) - Number(input.date_of_birth.slice(0, 4));
        if (today.slice(5) < input.date_of_birth.slice(5)) age -= 1;
        const candidateProfile = matchingProfile.safeParse({
          primaryGoal: input.primary_goal,
          fitnessLevel: input.fitness_level,
          trainingDaysPerWeek: input.training_days_per_week.length,
          age,
          heightCm: Number(input.height_cm),
          weightKg: Number(input.weight_kg),
          targetWeightKg: Number(input.target_weight_kg),
          gender: input.gender,
        });
        if (candidateProfile.success) {
          const candidates = await new ProgramEligibilityPolicy().candidates(
            m,
            candidateProfile.data,
          );
          if (candidates.length === 0) {
            throw new ApiError('NO_ELIGIBLE_PROGRAM', 422);
          }
        }
      }

      const { food_preferences, ...profile } = input;
      await this.updateProfile(m, id, profile, 'ONBOARDING', obsoleteMediaKeys);
      await this.savePreferences(m, id, food_preferences);
      await query(
        m,
        `UPDATE user_profiles SET onboarded_at=coalesce(onboarded_at,now()) WHERE user_id=$1`,
        [id],
      );
      await this.subscriptions?.startAppTrialIfEligible(m, id);
      return {
        status: 'COMPLETED',
        mode,
        matching: await this.matching.triggerUser(id, true, m, {
          triggerReason: mode,
        }),
      };
    });
    await this.eraseObsoleteMedia(obsoleteMediaKeys);
    return result;
  }
  async getSettings(id: string) {
    const [s] = await query(
      this.db,
      `SELECT reminders,theme,quiet_hours,version FROM user_settings WHERE user_id=$1`,
      [id],
    );
    return s;
  }
  async setSettings(id: string, input: z.infer<typeof dto.settings>) {
    return this.db.transaction(async (m) => {
      await this.lock(m, id);
      const pairs = Object.entries(input);
      const [s] = await query(
        m,
        `UPDATE user_settings SET ${pairs.map(([k], i) => `${k}=$${i + 2}`).join(',')},version=version+1 WHERE user_id=$1 RETURNING reminders,theme,quiet_hours,version`,
        [
          id,
          ...pairs.map(([, v]) =>
            typeof v === 'object' && v !== null ? JSON.stringify(v) : v,
          ),
        ],
      );
      if (!s) throw new ApiError('NOT_FOUND', 404);
      return s;
    });
  }
  async getPreferences(id: string, m?: EntityManager): Promise<any> {
    if (!m)
      return this.db.transaction('REPEATABLE READ', (manager) =>
        this.getPreferences(id, manager),
      );
    const [p] = await query(
      m,
      `SELECT revision FROM user_food_preferences WHERE user_id=$1`,
      [id],
    );
    return {
      revision: p.revision,
      allergen_codes: (
        await query(
          m,
          `SELECT allergen_code FROM user_allergies WHERE user_id=$1 ORDER BY allergen_code`,
          [id],
        )
      ).map((r: any) => r.allergen_code),
      disliked_food_ids: (
        await query(
          m,
          `SELECT food_id FROM user_disliked_foods WHERE user_id=$1 ORDER BY food_id`,
          [id],
        )
      ).map((r: any) => r.food_id),
    };
  }
  async putPreferences(id: string, input: z.infer<typeof dto.preferences>) {
    return this.db.transaction(async (m) => {
      await this.lock(m, id);
      return this.savePreferences(m, id, input);
    });
  }
  private async savePreferences(
    m: EntityManager,
    id: string,
    input: z.infer<typeof dto.preferences>,
  ) {
    const [p] = await query(
      m,
      `UPDATE user_food_preferences SET revision=revision+1 WHERE user_id=$1 RETURNING revision`,
      [id],
    );
    if (!p) throw new ApiError('NOT_FOUND', 404);
    const allergenCodes = [...new Set(input.allergen_codes)];
    if (allergenCodes.length) {
      const lockedAllergens = (await query(
        m,
        `SELECT code, active FROM allergens WHERE code = ANY($1::text[]) FOR SHARE`,
        [allergenCodes],
      )) as Array<{ code: string; active: boolean }>;
      const validAllergens = lockedAllergens.filter((row) => row.active);
      const existingAllergens = await query(
        m,
        `SELECT allergen_code AS code FROM user_allergies WHERE user_id = $1`,
        [id],
      );
      const knownAllergens = new Set([
        ...validAllergens.map((row) => row.code),
        ...existingAllergens.map((row: { code: string }) => row.code),
      ]);
      const invalidCode = allergenCodes.find(
        (code) => !knownAllergens.has(code),
      );
      if (invalidCode) {
        throw new ApiError(
          'ALLERGEN_CODE_NOT_FOUND',
          422,
          `Allergen value "${invalidCode}" is unavailable or inactive. Fetch GET /references/allergens for currently available values.`,
          { allergen_code: invalidCode },
        );
      }
    }
    const all = [...new Set(input.disliked_food_ids)];
    if (all.length) {
      await query(
        m,
        `SELECT id FROM food_reference_items WHERE id = ANY($1::uuid[]) FOR SHARE`,
        [all],
      );
      const rows = await query(
        m,
        `SELECT id FROM available_food_references WHERE id=ANY($1::uuid[])`,
        [all],
      );
      const existingDisliked = await query(
        m,
        `SELECT food_id AS id FROM user_disliked_foods WHERE user_id = $1`,
        [id],
      );
      const knownIds = new Set([
        ...rows.map((row: { id: string }) => row.id),
        ...existingDisliked.map((row: { id: string }) => row.id),
      ]);
      const unavailableIds = all.filter((foodId) => !knownIds.has(foodId));
      if (unavailableIds.length)
        throw new ApiError(
          'INVALID_FOOD_REFERENCE',
          422,
          `Food reference ID(s) ${unavailableIds.join(', ')} are unavailable. Fetch GET /references/foods for currently available values.`,
          { food_ids: unavailableIds },
        );
    }
    await query(m, `DELETE FROM user_allergies WHERE user_id=$1`, [id]);
    await query(m, `DELETE FROM user_disliked_foods WHERE user_id=$1`, [id]);
    if (allergenCodes.length) {
      await query(
        m,
        `INSERT INTO user_allergies(user_id,allergen_code)
         SELECT $1, code FROM unnest($2::text[]) AS code`,
        [id, allergenCodes],
      );
    }
    if (all.length) {
      await query(
        m,
        `INSERT INTO user_disliked_foods(user_id,food_id)
         SELECT $1, food_id FROM unnest($2::uuid[]) AS food_id`,
        [id, all],
      );
    }
    await this.event(m, id, 'FOOD_PREFERENCES_UPDATED', p.revision);
    return this.getPreferences(id, m);
  }
  async injuries(id: string, limit: number, offset: number) {
    return {
      items: await query(
        this.db,
        `SELECT * FROM user_injuries WHERE user_id=$1 AND status='ACTIVE' ORDER BY confirmed_at,id LIMIT $2 OFFSET $3`,
        [id, limit, offset],
      ),
      limit,
      offset,
    };
  }
  async bodyArea(m: EntityManager, code: string) {
    const [area] = await query(
      m,
      `SELECT code FROM body_areas_injuries WHERE code=$1 AND active`,
      [code],
    );
    if (!area)
      throw new ApiError(
        'INVALID_BODY_AREA',
        422,
        `Body area value "${code}" is unavailable or inactive. Fetch GET /references/body-areas for currently available values.`,
        { body_area_code: code },
      );
  }
  async injuryRevision(m: EntityManager, id: string) {
    const [s] = await query(
      m,
      `UPDATE user_restriction_states SET injury_revision=injury_revision+1 WHERE user_id=$1 RETURNING injury_revision`,
      [id],
    );
    await query(
      m,
      `UPDATE scheduled_days sd
       SET status='SCHEDULED',resolved_at=NULL,exemption_fitting_run_id=NULL
       FROM program_enrollments e,plan_days d,plan_weeks w
       WHERE e.id=sd.enrollment_id AND e.user_id=$1 AND e.ended_at IS NULL
         AND d.id=sd.plan_day_id AND w.id=d.week_id AND sd.status='EXEMPT'
         AND NOT EXISTS(SELECT 1 FROM completed_training_months cm
           WHERE cm.enrollment_id=e.id AND cm.monthly_plan_id=w.monthly_plan_id)`,
      [id],
    );
    await this.event(m, id, 'INJURIES_UPDATED', s.injury_revision);
    return s.injury_revision;
  }
  async addInjury(id: string, input: z.infer<typeof dto.injury>) {
    return this.db.transaction(async (m) => {
      await this.lock(m, id);
      await this.bodyArea(m, input.body_area_code);
      const [r] = await query(
        m,
        `INSERT INTO user_injuries(id,user_id,body_area_code,side,description) VALUES($1,$2,$3,$4,$5) RETURNING *`,
        [
          randomUUID(),
          id,
          input.body_area_code,
          input.side || null,
          input.description,
        ],
      );
      return { injury: r, injury_revision: await this.injuryRevision(m, id) };
    });
  }
  async editInjury(
    id: string,
    injuryId: string,
    input: z.infer<typeof dto.injuryEdit>,
  ) {
    return this.db.transaction(async (m) => {
      await this.lock(m, id);
      await this.bodyArea(m, input.body_area_code);
      const [existing] = await query(
        m,
        `SELECT version,status FROM user_injuries WHERE id=$1 AND user_id=$2`,
        [injuryId, id],
      );
      if (!existing) throw new ApiError('NOT_FOUND', 404);
      if (existing.status !== 'ACTIVE')
        throw new ApiError('INJURY_NOT_ACTIVE', 409);
      const [r] = await query(
        m,
        `UPDATE user_injuries SET body_area_code=$3,side=$4,description=$5,version=version+1,confirmed_at=now() WHERE id=$1 AND user_id=$2 RETURNING *`,
        [
          injuryId,
          id,
          input.body_area_code,
          input.side || null,
          input.description,
        ],
      );
      return { injury: r, injury_revision: await this.injuryRevision(m, id) };
    });
  }
  async removeInjury(id: string, injuryId: string) {
    return this.db.transaction(async (m) => {
      await this.lock(m, id);
      const [r] = await query(
        m,
        `SELECT * FROM user_injuries WHERE id=$1 AND user_id=$2`,
        [injuryId, id],
      );
      if (!r) throw new ApiError('NOT_FOUND', 404);
      if (r.status !== 'ACTIVE') throw new ApiError('INJURY_NOT_ACTIVE', 409);
      await query(
        m,
        `UPDATE user_injuries SET status='REMOVED',removed_at=now(),version=version+1 WHERE id=$1`,
        [injuryId],
      );
      return {
        status: 'REMOVED',
        version: r.version + 1,
        injury_revision: await this.injuryRevision(m, id),
      };
    });
  }
}

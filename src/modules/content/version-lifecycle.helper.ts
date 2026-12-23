import { DataSource, EntityManager } from 'typeorm';
import { query } from '../../infrastructure/database/query';
import {
  AUTO_CLEANUP_BUFFER_DAYS,
  ENROLLMENT_INACTIVITY_GRACE_DAYS,
} from './program-update-policy';

export type LibraryEntityKind = 'exercise' | 'food' | 'food-section' | 'meal';

export type EnrollmentWindowStats = {
  totalEnrollments: number;
  activeEnrollments: number;
  latestEnrollmentStartsOn: string | null;
  latestEnrollmentEndsOn: string | null;
  earliestDeletableOn: string | null;
  daysRemaining: number | null;
};

export type VersionRefItem = {
  kind: 'food-section' | 'meal' | 'program';
  id: string;
  versionId: string;
  version: number;
  title: string;
  status: string;
  archived: boolean;
};

export type OutdatedReference = {
  kind: 'exercise' | 'food' | 'food-section' | 'meal';
  id: string;
  title: string;
  currentVersion: number;
  latestVersion: number;
  requiresSectionUpdate?: boolean;
};

export type VersionBlockReason =
  'REQUIRES_ARCHIVE' | 'ACTIVE_ENROLLMENTS' | 'REFERENCED_BY_CONTENT' | null;

export type VersionDeletionMetadata = {
  is_live_published: boolean;
  is_superseded: boolean;
  requires_archive: boolean;
  enrollment_count: number;
  active_enrollment_count: number;
  latest_enrollment_starts_on: string | null;
  latest_enrollment_ends_on: string | null;
  earliest_deletable_on: string | null;
  days_remaining: number | null;
  referenced_by_count: number;
  referenced_by: VersionRefItem[];
  has_history: boolean;
  can_delete: boolean;
  deletion_mode: 'HARD' | 'SOFT';
  block_reason: VersionBlockReason;
};

export const EMPTY_ENROLLMENT_STATS: EnrollmentWindowStats = {
  totalEnrollments: 0,
  activeEnrollments: 0,
  latestEnrollmentStartsOn: null,
  latestEnrollmentEndsOn: null,
  earliestDeletableOn: null,
  daysRemaining: null,
};

export function summarizeEnrollmentStats(
  items: EnrollmentWindowStats[],
): EnrollmentWindowStats {
  let totalEnrollments = 0;
  let activeEnrollments = 0;
  let latestEnrollmentStartsOn: string | null = null;
  let latestEnrollmentEndsOn: string | null = null;
  let earliestDeletableOn: string | null = null;
  let daysRemaining: number | null = null;

  for (const item of items) {
    totalEnrollments += item.totalEnrollments;
    activeEnrollments += item.activeEnrollments;
    if (
      item.latestEnrollmentStartsOn &&
      (!latestEnrollmentStartsOn ||
        item.latestEnrollmentStartsOn > latestEnrollmentStartsOn)
    ) {
      latestEnrollmentStartsOn = item.latestEnrollmentStartsOn;
    }
    if (
      item.latestEnrollmentEndsOn &&
      (!latestEnrollmentEndsOn ||
        item.latestEnrollmentEndsOn > latestEnrollmentEndsOn)
    ) {
      latestEnrollmentEndsOn = item.latestEnrollmentEndsOn;
      earliestDeletableOn = item.earliestDeletableOn;
    }
    if (
      item.daysRemaining !== null &&
      (daysRemaining === null || item.daysRemaining > daysRemaining)
    ) {
      daysRemaining = item.daysRemaining;
    }
  }

  return {
    totalEnrollments,
    activeEnrollments,
    latestEnrollmentStartsOn,
    latestEnrollmentEndsOn,
    earliestDeletableOn,
    daysRemaining,
  };
}

export function buildVersionDeletionMetadata(input: {
  version: number;
  isLivePublished: boolean;
  latestPublishedVersion: number | null;
  stats: EnrollmentWindowStats;
  referencedBy: VersionRefItem[];
  referencedByCount: number;
  hasPhysicalRefs: boolean;
  requireArchiveBeforeDelete?: boolean;
}): VersionDeletionMetadata {
  const requiresArchive =
    (input.requireArchiveBeforeDelete ?? true) && input.isLivePublished;
  const isSuperseded =
    input.latestPublishedVersion !== null &&
    input.version < input.latestPublishedVersion;
  let blockReason: VersionBlockReason = null;
  if (requiresArchive) {
    blockReason = 'REQUIRES_ARCHIVE';
  } else if (input.stats.activeEnrollments > 0) {
    blockReason = 'ACTIVE_ENROLLMENTS';
  } else if (input.referencedByCount > 0) {
    blockReason = 'REFERENCED_BY_CONTENT';
  }
  const hasHistory = input.hasPhysicalRefs || input.stats.totalEnrollments > 0;
  return {
    is_live_published: input.isLivePublished,
    is_superseded: isSuperseded,
    requires_archive: requiresArchive,
    enrollment_count: input.stats.totalEnrollments,
    active_enrollment_count: input.stats.activeEnrollments,
    latest_enrollment_starts_on: input.stats.latestEnrollmentStartsOn,
    latest_enrollment_ends_on: input.stats.latestEnrollmentEndsOn,
    earliest_deletable_on: input.stats.earliestDeletableOn,
    days_remaining: input.stats.daysRemaining,
    referenced_by_count: input.referencedByCount,
    referenced_by: input.referencedBy.slice(0, 8),
    has_history: hasHistory,
    can_delete: blockReason === null,
    deletion_mode: hasHistory ? 'SOFT' : 'HARD',
    block_reason: blockReason,
  };
}

function enrollmentLinksCte(kind: LibraryEntityKind): string {
  switch (kind) {
    case 'exercise':
      return `
        SELECT DISTINCT we.exercise_revision_id AS target_id, pe.id AS enrollment_id
        FROM workout_exercises we
        JOIN plan_days pd ON pd.workout_revision_id = we.workout_revision_id
        JOIN plan_weeks pw ON pw.id = pd.week_id
        JOIN monthly_plans mp ON mp.id = pw.monthly_plan_id
        JOIN program_enrollments pe ON pe.program_version_id = mp.program_version_id
        WHERE we.exercise_revision_id = ANY($1::uuid[])
          AND we.deleted_at IS NULL
      `;
    case 'meal':
      return `
        SELECT DISTINCT target_id, enrollment_id FROM (
          SELECT ms.default_meal_version_id AS target_id, pe.id AS enrollment_id
          FROM meal_slots ms
          JOIN nutrition_template_days ntd ON ntd.id = ms.template_day_id
          JOIN program_versions pv ON pv.nutrition_plan_version_id = ntd.nutrition_plan_version_id
          JOIN program_enrollments pe ON pe.program_version_id = pv.id
          WHERE ms.default_meal_version_id = ANY($1::uuid[])
            AND ms.deleted_at IS NULL
          UNION
          SELECT sm.original_meal_version_id AS target_id, nd.enrollment_id
          FROM scheduled_meals sm
          JOIN nutrition_days nd ON nd.id = sm.nutrition_day_id
          WHERE sm.original_meal_version_id = ANY($1::uuid[])
          UNION
          SELECT sm.selected_meal_version_id AS target_id, nd.enrollment_id
          FROM scheduled_meals sm
          JOIN nutrition_days nd ON nd.id = sm.nutrition_day_id
          WHERE sm.selected_meal_version_id = ANY($1::uuid[])
          UNION
          SELECT sub.from_meal_version_id AS target_id, nd.enrollment_id
          FROM meal_substitutions sub
          JOIN scheduled_meals sm ON sm.id = sub.scheduled_meal_id
          JOIN nutrition_days nd ON nd.id = sm.nutrition_day_id
          WHERE sub.from_meal_version_id = ANY($1::uuid[])
          UNION
          SELECT sub.to_meal_version_id AS target_id, nd.enrollment_id
          FROM meal_substitutions sub
          JOIN scheduled_meals sm ON sm.id = sub.scheduled_meal_id
          JOIN nutrition_days nd ON nd.id = sm.nutrition_day_id
          WHERE sub.to_meal_version_id = ANY($1::uuid[])
        ) links
      `;
    case 'food-section':
    case 'food': {
      const targetMembersSql =
        kind === 'food-section'
          ? `SELECT fem.id AS member_id, fem.group_version_id AS target_id
             FROM food_exchange_members fem
             WHERE fem.group_version_id = ANY($1::uuid[])`
          : `SELECT fem.id AS member_id, alt.food_version_id AS target_id
             FROM food_exchange_members alt
             JOIN food_exchange_members fem ON fem.group_version_id = alt.group_version_id
             WHERE alt.food_version_id = ANY($1::uuid[])`;
      return `
        SELECT DISTINCT links.target_id, links.enrollment_id
        FROM (
          WITH target_members AS (
            ${targetMembersSql}
          )
          SELECT tm.target_id, pe.id AS enrollment_id
          FROM target_members tm
          JOIN meal_items mi ON mi.default_exchange_member_id = tm.member_id
          JOIN meal_slots ms ON ms.default_meal_version_id = mi.meal_version_id
          JOIN nutrition_template_days ntd ON ntd.id = ms.template_day_id
          JOIN program_versions pv ON pv.nutrition_plan_version_id = ntd.nutrition_plan_version_id
          JOIN program_enrollments pe ON pe.program_version_id = pv.id
          UNION
          SELECT tm.target_id, nd.enrollment_id
          FROM target_members tm
          JOIN meal_items mi ON mi.default_exchange_member_id = tm.member_id
          JOIN scheduled_meals sm ON sm.selected_meal_version_id = mi.meal_version_id
          JOIN nutrition_days nd ON nd.id = sm.nutrition_day_id
          UNION
          SELECT tm.target_id, nd.enrollment_id
          FROM target_members tm
          JOIN meal_items mi ON mi.default_exchange_member_id = tm.member_id
          JOIN scheduled_meals sm ON sm.original_meal_version_id = mi.meal_version_id
          JOIN nutrition_days nd ON nd.id = sm.nutrition_day_id
          UNION
          SELECT tm.target_id, nd.enrollment_id
          FROM target_members tm
          JOIN scheduled_meal_items smi ON smi.original_exchange_member_id = tm.member_id
          JOIN scheduled_meals sm ON sm.id = smi.scheduled_meal_id
          JOIN nutrition_days nd ON nd.id = sm.nutrition_day_id
          UNION
          SELECT tm.target_id, nd.enrollment_id
          FROM target_members tm
          JOIN scheduled_meal_items smi ON smi.selected_exchange_member_id = tm.member_id
          JOIN scheduled_meals sm ON sm.id = smi.scheduled_meal_id
          JOIN nutrition_days nd ON nd.id = sm.nutrition_day_id
          UNION
          SELECT tm.target_id, nd.enrollment_id
          FROM target_members tm
          JOIN meal_item_substitutions sub ON sub.from_member_id = tm.member_id
          JOIN scheduled_meal_items smi ON smi.id = sub.scheduled_meal_item_id
          JOIN scheduled_meals sm ON sm.id = smi.scheduled_meal_id
          JOIN nutrition_days nd ON nd.id = sm.nutrition_day_id
          UNION
          SELECT tm.target_id, nd.enrollment_id
          FROM target_members tm
          JOIN meal_item_substitutions sub ON sub.to_member_id = tm.member_id
          JOIN scheduled_meal_items smi ON smi.id = sub.scheduled_meal_item_id
          JOIN scheduled_meals sm ON sm.id = smi.scheduled_meal_id
          JOIN nutrition_days nd ON nd.id = sm.nutrition_day_id
        ) links
      `;
    }
  }
}

export async function getLibraryEnrollmentStats(
  db: DataSource | EntityManager,
  kind: LibraryEntityKind,
  versionIds: string[],
): Promise<Map<string, EnrollmentWindowStats>> {
  const map = new Map<string, EnrollmentWindowStats>();
  if (!versionIds.length) return map;
  const rows = await query(
    db,
    `WITH linked AS (
       ${enrollmentLinksCte(kind)}
     ),
     distinct_enrollments AS (
       SELECT DISTINCT enrollment_id FROM linked
     ),
     per_enrollment_bounds AS (
       SELECT
         pe.id AS enrollment_id,
         pe.starts_on,
         pe.ended_at,
         COALESCE(up.timezone, pe.timezone) AS tz,
         (now() AT TIME ZONE COALESCE(up.timezone, pe.timezone))::date AS local_today,
         (SELECT count(*)::int FROM monthly_plans mp WHERE mp.program_version_id = pv.id) AS month_count,
         (SELECT count(*)::int FROM completed_training_months cm WHERE cm.enrollment_id = pe.id) AS completed_months,
         EXISTS (
           SELECT 1 FROM scheduled_days sd
           WHERE sd.enrollment_id = pe.id AND sd.status = 'SCHEDULED'
         ) AS has_remaining_scheduled,
         GREATEST(
           (SELECT count(*)::int FROM monthly_plans mp WHERE mp.program_version_id = pv.id) -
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
               (SELECT count(*)::int FROM monthly_plans mp WHERE mp.program_version_id = pv.id) -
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
       FROM distinct_enrollments de
       JOIN program_enrollments pe ON pe.id = de.enrollment_id
       LEFT JOIN user_profiles up ON up.user_id = pe.user_id
       JOIN program_versions pv ON pv.id = pe.program_version_id
       JOIN nutrition_plan_versions npv ON npv.id = pv.nutrition_plan_version_id
     ),
     enrollment_bounds AS (
       SELECT l.target_id, peb.*
       FROM linked l
       JOIN per_enrollment_bounds peb ON peb.enrollment_id = l.enrollment_id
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
       eb.target_id,
       count(DISTINCT eb.enrollment_id)::int AS total_enrollments,
       count(DISTINCT ab.enrollment_id)::int AS active_enrollments,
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
     LEFT JOIN active_bounds ab
       ON ab.target_id = eb.target_id AND ab.enrollment_id = eb.enrollment_id
     GROUP BY eb.target_id`,
    [versionIds],
  );
  for (const row of rows) {
    map.set(row.target_id as string, {
      totalEnrollments: Number(row.total_enrollments ?? 0),
      activeEnrollments: Number(row.active_enrollments ?? 0),
      latestEnrollmentStartsOn:
        (row.latest_enrollment_starts_on as string | null) ?? null,
      latestEnrollmentEndsOn:
        (row.latest_enrollment_ends_on as string | null) ?? null,
      earliestDeletableOn: (row.earliest_deletable_on as string | null) ?? null,
      daysRemaining:
        row.days_remaining === null || row.days_remaining === undefined
          ? null
          : Number(row.days_remaining),
    });
  }
  return map;
}

export async function getVisibleParentReferences(
  db: DataSource | EntityManager,
  kind: LibraryEntityKind,
  versionIds: string[],
): Promise<Map<string, VersionRefItem[]>> {
  const map = new Map<string, VersionRefItem[]>();
  if (!versionIds.length) return map;

  let sql = '';
  let refKind: VersionRefItem['kind'] = 'program';
  if (kind === 'exercise') {
    refKind = 'program';
    sql = `
      SELECT DISTINCT we.exercise_revision_id AS target_id,
             p.id, pv.id AS version_id, pv.version, pv.title, pv.status, p.archived
      FROM workout_exercises we
      JOIN plan_days pd ON pd.workout_revision_id = we.workout_revision_id
      JOIN plan_weeks pw ON pw.id = pd.week_id
      JOIN monthly_plans mp ON mp.id = pw.monthly_plan_id
      JOIN program_versions pv ON pv.id = mp.program_version_id AND pv.deleted_at IS NULL
      JOIN programs p ON p.id = pv.program_id AND p.deleted_at IS NULL
      WHERE we.exercise_revision_id = ANY($1::uuid[])
        AND we.deleted_at IS NULL
      ORDER BY pv.title ASC, pv.version DESC
    `;
  } else if (kind === 'meal') {
    refKind = 'program';
    sql = `
      SELECT DISTINCT ms.default_meal_version_id AS target_id,
             p.id, pv.id AS version_id, pv.version, pv.title, pv.status, p.archived
      FROM meal_slots ms
      JOIN nutrition_template_days ntd ON ntd.id = ms.template_day_id
      JOIN program_versions pv ON pv.nutrition_plan_version_id = ntd.nutrition_plan_version_id AND pv.deleted_at IS NULL
      JOIN programs p ON p.id = pv.program_id AND p.deleted_at IS NULL
      WHERE ms.default_meal_version_id = ANY($1::uuid[])
        AND ms.deleted_at IS NULL
      ORDER BY pv.title ASC, pv.version DESC
    `;
  } else if (kind === 'food-section') {
    refKind = 'meal';
    sql = `
      SELECT DISTINCT fem.group_version_id AS target_id,
             m.id, mv.id AS version_id, mv.version, mv.title, mv.status, m.archived
      FROM food_exchange_members fem
      JOIN meal_items mi ON mi.default_exchange_member_id = fem.id
      JOIN meal_versions mv ON mv.id = mi.meal_version_id AND mv.deleted_at IS NULL
      JOIN meals m ON m.id = mv.meal_id AND m.deleted_at IS NULL
      WHERE fem.group_version_id = ANY($1::uuid[])
        AND fem.deleted_at IS NULL
      ORDER BY mv.title ASC, mv.version DESC
    `;
  } else {
    refKind = 'food-section';
    sql = `
      SELECT DISTINCT fem.food_version_id AS target_id,
             fg.id, fgv.id AS version_id, fgv.version, fgv.title, fgv.status, fg.archived
      FROM food_exchange_members fem
      JOIN food_exchange_group_versions fgv ON fgv.id = fem.group_version_id AND fgv.deleted_at IS NULL
      JOIN food_exchange_groups fg ON fg.id = fgv.group_id AND fg.deleted_at IS NULL
      WHERE fem.food_version_id = ANY($1::uuid[])
        AND fem.deleted_at IS NULL
      ORDER BY fgv.title ASC, fgv.version DESC
    `;
  }

  const rows = await query(db, sql, [versionIds]);
  for (const row of rows) {
    const targetId = row.target_id as string;
    const list = map.get(targetId) ?? [];
    list.push({
      kind: refKind,
      id: row.id as string,
      versionId: row.version_id as string,
      version: Number(row.version),
      title: String(row.title || ''),
      status: String(row.status),
      archived: Boolean(row.archived),
    });
    map.set(targetId, list);
  }
  return map;
}

export async function getPhysicalReferenceSet(
  db: DataSource | EntityManager,
  kind: LibraryEntityKind,
  versionIds: string[],
): Promise<Set<string>> {
  const result = new Set<string>();
  if (!versionIds.length) return result;
  let sql = '';
  if (kind === 'exercise') {
    sql = `
      SELECT DISTINCT exercise_revision_id AS target_id
      FROM workout_exercises
      WHERE exercise_revision_id = ANY($1::uuid[])
    `;
  } else if (kind === 'food') {
    sql = `
      SELECT DISTINCT food_version_id AS target_id
      FROM food_exchange_members
      WHERE food_version_id = ANY($1::uuid[])
    `;
  } else if (kind === 'food-section') {
    sql = `
      SELECT DISTINCT fem.group_version_id AS target_id
      FROM food_exchange_members fem
      WHERE fem.group_version_id = ANY($1::uuid[])
        AND (
          EXISTS (SELECT 1 FROM meal_items mi WHERE mi.default_exchange_member_id = fem.id)
          OR EXISTS (
            SELECT 1 FROM scheduled_meal_items smi
            WHERE smi.original_exchange_member_id = fem.id OR smi.selected_exchange_member_id = fem.id
          )
          OR EXISTS (
            SELECT 1 FROM meal_item_substitutions sub
            WHERE sub.from_member_id = fem.id OR sub.to_member_id = fem.id
          )
        )
    `;
  } else {
    sql = `
      SELECT t.id AS target_id
      FROM unnest($1::uuid[]) AS t(id)
      WHERE EXISTS (SELECT 1 FROM meal_slots ms WHERE ms.default_meal_version_id = t.id)
         OR EXISTS (
           SELECT 1 FROM scheduled_meals sm
           WHERE sm.original_meal_version_id = t.id OR sm.selected_meal_version_id = t.id
         )
         OR EXISTS (
           SELECT 1 FROM meal_substitutions sub
           WHERE sub.from_meal_version_id = t.id OR sub.to_meal_version_id = t.id
         )
    `;
  }
  const rows = await query(db, sql, [versionIds]);
  for (const row of rows) result.add(row.target_id as string);
  return result;
}

export async function enrichLibraryVersions<
  T extends { id: string; version: number; status: string },
>(
  db: DataSource | EntityManager,
  kind: LibraryEntityKind,
  parentArchived: boolean,
  versions: T[],
): Promise<Array<T & VersionDeletionMetadata>> {
  if (!versions.length) return [];
  const versionIds = versions.map((v) => v.id);
  const statsMap = await getLibraryEnrollmentStats(db, kind, versionIds);
  const refsMap = await getVisibleParentReferences(db, kind, versionIds);
  const physicalSet = await getPhysicalReferenceSet(db, kind, versionIds);
  const latestPublished = versions
    .filter((v) => v.status === 'PUBLISHED')
    .sort((a, b) => Number(b.version) - Number(a.version))[0];
  const latestPublishedVersion = latestPublished
    ? Number(latestPublished.version)
    : null;
  const livePublishedId = parentArchived ? null : (latestPublished?.id ?? null);

  return versions.map((v) => {
    const stats = statsMap.get(v.id) ?? EMPTY_ENROLLMENT_STATS;
    const refs = refsMap.get(v.id) ?? [];
    const meta = buildVersionDeletionMetadata({
      version: Number(v.version),
      isLivePublished: Boolean(livePublishedId && v.id === livePublishedId),
      latestPublishedVersion,
      stats,
      referencedBy: refs,
      referencedByCount: refs.length,
      hasPhysicalRefs: physicalSet.has(v.id),
      requireArchiveBeforeDelete: false,
    });
    return { ...v, ...meta };
  });
}

export async function getFoodSectionOutdatedRefs(
  db: DataSource | EntityManager,
  groupVersionId: string,
): Promise<OutdatedReference[]> {
  const rows = await query(
    db,
    `SELECT DISTINCT ON (f.id)
            f.id,
            COALESCE(latest.content->>'title', cur.content->>'title', f.slug) AS title,
            cur.version AS current_version,
            latest.version AS latest_version
     FROM food_exchange_members fem
     JOIN food_versions cur ON cur.id = fem.food_version_id
     JOIN foods f ON f.id = cur.food_id AND f.deleted_at IS NULL AND NOT f.archived
     JOIN LATERAL (
       SELECT fv.version, fv.content
       FROM food_versions fv
       WHERE fv.food_id = f.id AND fv.deleted_at IS NULL AND fv.status = 'PUBLISHED'
       ORDER BY fv.version DESC
       LIMIT 1
     ) latest ON latest.version > cur.version
     WHERE fem.group_version_id = $1
       AND fem.deleted_at IS NULL
     ORDER BY f.id, cur.version ASC`,
    [groupVersionId],
  );
  return rows.map((r) => ({
    kind: 'food',
    id: r.id as string,
    title: String(r.title || ''),
    currentVersion: Number(r.current_version),
    latestVersion: Number(r.latest_version),
  }));
}

export async function getMealOutdatedRefs(
  db: DataSource | EntityManager,
  mealVersionId: string,
): Promise<OutdatedReference[]> {
  const groupRows = await query(
    db,
    `SELECT DISTINCT ON (fg.id)
            fg.id,
            COALESCE(latest.title, cur.title, fg.slug) AS title,
            cur.version AS current_version,
            latest.version AS latest_version
     FROM meal_items mi
     JOIN food_exchange_members fem ON fem.id = mi.default_exchange_member_id
     JOIN food_exchange_group_versions cur ON cur.id = fem.group_version_id
     JOIN food_exchange_groups fg ON fg.id = cur.group_id AND fg.deleted_at IS NULL AND NOT fg.archived
     JOIN LATERAL (
       SELECT gv.version, gv.title
       FROM food_exchange_group_versions gv
       WHERE gv.group_id = fg.id AND gv.deleted_at IS NULL AND gv.status = 'PUBLISHED'
       ORDER BY gv.version DESC
       LIMIT 1
     ) latest ON latest.version > cur.version
     WHERE mi.meal_version_id = $1
     ORDER BY fg.id, cur.version ASC`,
    [mealVersionId],
  );
  const foodRows = await query(
    db,
    `SELECT DISTINCT ON (f.id)
            f.id,
            cur_g.group_id,
            COALESCE(latest.content->>'title', cur.content->>'title', f.slug) AS title,
            cur.version AS current_version,
            latest.version AS latest_version
     FROM meal_items mi
     JOIN food_exchange_members fem ON fem.id = mi.default_exchange_member_id
     JOIN food_exchange_group_versions cur_g ON cur_g.id = fem.group_version_id
     JOIN food_versions cur ON cur.id = fem.food_version_id
     JOIN foods f ON f.id = cur.food_id AND f.deleted_at IS NULL AND NOT f.archived
     JOIN LATERAL (
       SELECT fv.version, fv.content
       FROM food_versions fv
       WHERE fv.food_id = f.id AND fv.deleted_at IS NULL AND fv.status = 'PUBLISHED'
       ORDER BY fv.version DESC
       LIMIT 1
     ) latest ON latest.version > cur.version
     WHERE mi.meal_version_id = $1
       AND NOT EXISTS (
         SELECT 1
         FROM food_exchange_group_versions ng
         JOIN food_exchange_groups nfg ON nfg.id = ng.group_id
         WHERE ng.group_id = cur_g.group_id
           AND nfg.deleted_at IS NULL
           AND NOT nfg.archived
           AND ng.deleted_at IS NULL
           AND ng.status = 'PUBLISHED'
           AND ng.version > cur_g.version
       )
     ORDER BY f.id, cur.version ASC`,
    [mealVersionId],
  );
  return [
    ...groupRows.map((r) => ({
      kind: 'food-section' as const,
      id: r.id as string,
      title: String(r.title || ''),
      currentVersion: Number(r.current_version),
      latestVersion: Number(r.latest_version),
    })),
    ...foodRows.map((r) => ({
      kind: 'food' as const,
      id: r.id as string,
      title: String(r.title || ''),
      currentVersion: Number(r.current_version),
      latestVersion: Number(r.latest_version),
      requiresSectionUpdate: true,
    })),
  ];
}

export async function getProgramOutdatedRefs(
  db: DataSource | EntityManager,
  programVersionId: string,
  nutritionPlanVersionId: string,
): Promise<OutdatedReference[]> {
  const exRows = await query(
    db,
    `SELECT DISTINCT ON (e.id)
            e.id,
            COALESCE(latest.content->>'title', cur.content->>'title', e.slug) AS title,
            cur.version AS current_version,
            latest.version AS latest_version
     FROM monthly_plans mp
     JOIN plan_weeks pw ON pw.monthly_plan_id = mp.id
     JOIN plan_days pd ON pd.week_id = pw.id
     JOIN workout_exercises we ON we.workout_revision_id = pd.workout_revision_id AND we.deleted_at IS NULL
     JOIN exercise_revisions cur ON cur.id = we.exercise_revision_id
     JOIN exercises e ON e.id = cur.exercise_id AND e.deleted_at IS NULL AND NOT e.archived
     JOIN LATERAL (
       SELECT er.version, er.content
       FROM exercise_revisions er
       WHERE er.exercise_id = e.id AND er.deleted_at IS NULL AND er.status = 'PUBLISHED'
       ORDER BY er.version DESC
       LIMIT 1
     ) latest ON latest.version > cur.version
     WHERE mp.program_version_id = $1
     ORDER BY e.id, cur.version ASC`,
    [programVersionId],
  );
  const mealRows = await query(
    db,
    `SELECT DISTINCT ON (m.id)
            m.id,
            COALESCE(latest.title, cur.title, m.slug) AS title,
            cur.version AS current_version,
            latest.version AS latest_version
     FROM nutrition_template_days ntd
     JOIN meal_slots ms ON ms.template_day_id = ntd.id AND ms.deleted_at IS NULL
     JOIN meal_versions cur ON cur.id = ms.default_meal_version_id
     JOIN meals m ON m.id = cur.meal_id AND m.deleted_at IS NULL AND NOT m.archived
     JOIN LATERAL (
       SELECT mv.version, mv.title
       FROM meal_versions mv
       JOIN meal_sections sec ON sec.id = mv.section_id AND NOT sec.archived
       WHERE mv.meal_id = m.id
         AND mv.deleted_at IS NULL
         AND mv.status = 'PUBLISHED'
         AND mv.availability_status = 'AVAILABLE'
       ORDER BY mv.version DESC
       LIMIT 1
     ) latest ON latest.version > cur.version
     WHERE ntd.nutrition_plan_version_id = $1
     ORDER BY m.id, cur.version ASC`,
    [nutritionPlanVersionId],
  );
  return [
    ...exRows.map((r) => ({
      kind: 'exercise' as const,
      id: r.id as string,
      title: String(r.title || ''),
      currentVersion: Number(r.current_version),
      latestVersion: Number(r.latest_version),
    })),
    ...mealRows.map((r) => ({
      kind: 'meal' as const,
      id: r.id as string,
      title: String(r.title || ''),
      currentVersion: Number(r.current_version),
      latestVersion: Number(r.latest_version),
    })),
  ];
}

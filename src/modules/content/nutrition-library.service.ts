import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { ApiError, escapeLike } from '../../common/http';
import { query } from '../../infrastructure/database/query';
import { MediaService } from '../media/media.service';
import {
  enrichLibraryVersions,
  getFoodSectionOutdatedRefs,
  getMealOutdatedRefs,
} from './version-lifecycle.helper';

type MemberInput = {
  foodVersionId: string;
  portionGPerUnit: number;
  displayPortion: string;
};
type MealItemInput = {
  memberId: string;
  exchangeUnits: number;
  position: number;
};

@Injectable()
export class NutritionLibraryService {
  constructor(
    @Inject(DataSource) private db: DataSource,
    @Inject(MediaService) private media: MediaService,
  ) {}

  private async assertMealImageReady(
    m: EntityManager,
    mediaId: string | null | undefined,
  ) {
    if (!mediaId) return;
    const [asset] = await query(
      m,
      `SELECT id FROM media_assets
       WHERE id=$1 AND status='READY' AND owner_user_id IS NULL
         AND library_asset AND NOT library_archived AND mime LIKE 'image/%'
       FOR SHARE`,
      [mediaId],
    );
    if (!asset) throw new ApiError('CONTENT_MEDIA_NOT_READY', 422);
  }

  private async resolveImageUrls(
    storageKeys: readonly (string | null | undefined)[],
  ): Promise<Map<string, string | null>> {
    const unique = [
      ...new Set(storageKeys.filter((k): k is string => Boolean(k))),
    ];
    const entries = await Promise.all(
      unique.map(
        async (key) => [key, await this.media.tryPresignReadyKey(key)] as const,
      ),
    );
    return new Map(entries);
  }

  async listFoodSections(
    limit: number,
    offset: number,
    filters: {
      search?: string;
      status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
      includeArchived?: boolean;
      ids?: string[];
    } = {},
  ) {
    const params: unknown[] = [];
    const conditions: string[] = ['g.deleted_at IS NULL'];

    if (filters.ids?.length) {
      params.push(filters.ids);
      conditions.push(`g.id = ANY($${params.length}::uuid[])`);
    }
    if (filters.status === 'ARCHIVED') {
      conditions.push('g.archived');
    } else if (filters.status === 'DRAFT' || filters.status === 'PUBLISHED') {
      params.push(filters.status);
      conditions.push(`NOT g.archived AND v.status = $${params.length}`);
    } else if (filters.includeArchived !== true) {
      conditions.push('NOT g.archived');
    }
    if (filters.search) {
      params.push(`%${escapeLike(filters.search)}%`);
      conditions.push(
        `(v.title ILIKE $${params.length} ESCAPE '\\' OR g.slug ILIKE $${params.length} ESCAPE '\\')`,
      );
    }

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(' AND ')}`
      : '';
    const baseFrom = `FROM food_exchange_groups g JOIN LATERAL(SELECT * FROM food_exchange_group_versions WHERE group_id=g.id AND deleted_at IS NULL ORDER BY version DESC LIMIT 1) v ON true ${whereClause}`;
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const [rows, countRows] = await Promise.all([
      query(
        this.db,
        `SELECT g.*,v.id AS version_id,v.version,v.revision,v.title,v.status,
                (SELECT count(*)::integer FROM food_exchange_members m WHERE m.group_version_id=v.id AND m.deleted_at IS NULL) AS member_count,
                (SELECT count(*)::integer FROM food_exchange_group_versions vv WHERE vv.group_id=g.id AND vv.deleted_at IS NULL) AS version_count,
                (SELECT count(*)::integer FROM food_exchange_group_versions vv WHERE vv.group_id=g.id AND vv.deleted_at IS NULL AND vv.version < COALESCE((SELECT max(vp.version) FROM food_exchange_group_versions vp WHERE vp.group_id=g.id AND vp.deleted_at IS NULL AND vp.status='PUBLISHED'), 0)) AS superseded_version_count,
                (SELECT count(DISTINCT cur.food_id)::integer
                 FROM food_exchange_members fm
                 JOIN food_versions cur ON cur.id = fm.food_version_id
                 WHERE fm.group_version_id = v.id
                   AND fm.deleted_at IS NULL
                   AND EXISTS (
                     SELECT 1 FROM food_versions newer
                     JOIN foods nf ON nf.id = newer.food_id
                     WHERE newer.food_id = cur.food_id
                       AND nf.deleted_at IS NULL
                       AND NOT nf.archived
                       AND newer.deleted_at IS NULL
                       AND newer.status = 'PUBLISHED'
                       AND newer.version > cur.version
                   )) AS outdated_ref_count
         ${baseFrom} ORDER BY g.slug LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
        [...params, limit, offset],
      ),
      query(this.db, `SELECT count(*)::integer AS total ${baseFrom}`, params),
    ]);

    return {
      items: rows,
      total: countRows[0]?.total ?? 0,
      limit,
      offset,
    };
  }

  async listFoodExchangeMembers(
    limit: number,
    offset: number,
    filters: {
      search?: string;
      ids?: string[];
    } = {},
  ) {
    const params: unknown[] = [];
    const hasIds = Boolean(filters.ids?.length);
    const conditions: string[] = hasIds
      ? []
      : ['NOT g.archived', 'g.deleted_at IS NULL', 'NOT food.archived'];

    if (hasIds) {
      params.push(filters.ids);
      conditions.push(`m.id = ANY($${params.length}::uuid[])`);
    }
    if (filters.search) {
      params.push(`%${escapeLike(filters.search)}%`);
      conditions.push(
        `(coalesce(f.content->>'title', '') ILIKE $${params.length} ESCAPE '\\' OR v.title ILIKE $${params.length} ESCAPE '\\' OR g.slug ILIKE $${params.length} ESCAPE '\\')`,
      );
    }

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(' AND ')}`
      : '';
    const baseFrom = hasIds
      ? `FROM food_exchange_members m
         JOIN food_exchange_group_versions v ON v.id = m.group_version_id
         JOIN food_exchange_groups g ON g.id = v.group_id
         JOIN food_versions f ON f.id = m.food_version_id
         JOIN foods food ON food.id = f.food_id
         ${whereClause}`
      : `FROM food_exchange_groups g
         JOIN LATERAL (
           SELECT * FROM food_exchange_group_versions
           WHERE group_id = g.id AND deleted_at IS NULL
           ORDER BY (status = 'PUBLISHED') DESC, version DESC
           LIMIT 1
         ) v ON true
         JOIN food_exchange_members m ON m.group_version_id = v.id AND m.deleted_at IS NULL
         JOIN food_versions f ON f.id = m.food_version_id AND f.deleted_at IS NULL
         JOIN foods food ON food.id = f.food_id AND food.deleted_at IS NULL
         ${whereClause}`;
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const [rows, countRows] = await Promise.all([
      query(
        this.db,
        `SELECT
           m.id,
           g.id AS group_id,
           g.archived AS group_archived,
           v.id AS group_version_id,
           v.version AS group_version,
           v.title AS group_title,
           v.status AS group_status,
           m.food_version_id,
           f.version AS food_version,
           food.archived AS food_archived,
           m.portion_g_per_unit,
           m.display_portion,
           f.content->>'title' AS food_title,
           f.status AS food_status,
           CASE WHEN f.status = 'PUBLISHED' THEN v.status ELSE f.status END AS status
         ${baseFrom}
         ORDER BY f.content->>'title' ASC, v.title ASC
         LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
        [...params, limit, offset],
      ),
      query(this.db, `SELECT count(*)::integer AS total ${baseFrom}`, params),
    ]);

    return {
      items: rows,
      total: countRows[0]?.total ?? 0,
      limit,
      offset,
    };
  }

  async getFoodSection(id: string) {
    const [group] = await query(
      this.db,
      `SELECT * FROM food_exchange_groups WHERE id=$1 AND deleted_at IS NULL`,
      [id],
    );
    if (!group) throw new ApiError('NOT_FOUND', 404);
    const rawVersions = await query(
      this.db,
      `SELECT * FROM food_exchange_group_versions WHERE group_id=$1 AND deleted_at IS NULL ORDER BY version DESC`,
      [id],
    );
    if (!rawVersions.length) throw new ApiError('NOT_FOUND', 404);
    const versionIds = rawVersions.map((v: { id: string }) => v.id);
    const [allMembers, versions, outdatedReferences] = await Promise.all([
      query(
        this.db,
        `SELECT m.*,f.food_id,f.version AS food_version,f.status AS food_status,f.content->>'title' AS food_title
         FROM food_exchange_members m
         JOIN food_versions f ON f.id=m.food_version_id
         WHERE m.group_version_id = ANY($1::uuid[])
           AND m.deleted_at IS NULL
         ORDER BY f.content->>'title'`,
        [versionIds],
      ),
      enrichLibraryVersions(
        this.db,
        'food-section',
        Boolean(group.archived),
        rawVersions,
      ),
      getFoodSectionOutdatedRefs(this.db, rawVersions[0].id as string),
    ]);
    const byVersion = new Map<string, Record<string, unknown>[]>();
    for (const member of allMembers) {
      const list = byVersion.get(member.group_version_id) ?? [];
      list.push(member);
      byVersion.set(member.group_version_id, list);
    }
    const hydratedVersions = versions.map((version) => ({
      ...version,
      members: byVersion.get(version.id) ?? [],
    }));
    return {
      ...group,
      versions: hydratedVersions,
      outdated_references: outdatedReferences,
    };
  }

  createFoodSection(slug: string, title: string, members: MemberInput[]) {
    return this.db.transaction(async (m) => {
      if (members.length < 2) {
        throw new ApiError('FOOD_SECTION_NEEDS_ALTERNATIVES', 422);
      }
      const id = randomUUID();
      const versionId = randomUUID();
      await query(
        m,
        `INSERT INTO food_exchange_groups(id,slug) VALUES($1,$2)`,
        [id, slug],
      );
      await query(
        m,
        `INSERT INTO food_exchange_group_versions(id,group_id,version,title,status) VALUES($1,$2,1,$3,'PUBLISHED')`,
        [versionId, id, title],
      );
      await this.insertFoodMembers(m, versionId, members, true);
      return (
        await query(
          m,
          `SELECT g.*,v.id AS version_id,v.version,v.revision,v.title,v.status FROM food_exchange_groups g JOIN food_exchange_group_versions v ON v.group_id=g.id WHERE g.id=$1`,
          [id],
        )
      )[0];
    });
  }

  reviseFoodSection(id: string, title: string, members: MemberInput[]) {
    return this.db.transaction(async (m) => {
      if (members.length < 2) {
        throw new ApiError('FOOD_SECTION_NEEDS_ALTERNATIVES', 422);
      }
      const [group] = await query(
        m,
        `SELECT * FROM food_exchange_groups WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!group) throw new ApiError('NOT_FOUND', 404);
      if (group.archived) throw new ApiError('CONTENT_ARCHIVED', 409);
      const [current] = await query(
        m,
        `SELECT * FROM food_exchange_group_versions WHERE group_id=$1 AND deleted_at IS NULL ORDER BY version DESC LIMIT 1 FOR UPDATE`,
        [id],
      );
      if (!current) throw new ApiError('NOT_FOUND', 404);
      await this.syncFoodMembersInPlace(m, current.id, members);
      return (
        await query(
          m,
          `UPDATE food_exchange_group_versions SET title=$2,status='PUBLISHED',revision=revision+1 WHERE id=$1 RETURNING *`,
          [current.id, title],
        )
      )[0];
    });
  }

  async archiveFoodSection(id: string) {
    return this.db.transaction(async (m) => {
      const [group] = await query(
        m,
        `SELECT * FROM food_exchange_groups WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!group) throw new ApiError('NOT_FOUND', 404);
      if (group.archived) throw new ApiError('CONTENT_ARCHIVED', 409);
      const visibleVersions = await query(
        m,
        `SELECT id, version, status FROM food_exchange_group_versions WHERE group_id=$1 AND deleted_at IS NULL ORDER BY version DESC FOR UPDATE`,
        [id],
      );
      const enriched = await enrichLibraryVersions(
        m,
        'food-section',
        false,
        visibleVersions,
      );
      const blocking = enriched.find(
        (row) => row.active_enrollment_count > 0 || row.referenced_by_count > 0,
      );
      if (blocking) {
        const msg =
          blocking.active_enrollment_count > 0
            ? `This food exchange group has ${blocking.active_enrollment_count} active trainee enrollment(s) and cannot be archived.`
            : `This food exchange group is still referenced by ${blocking.referenced_by_count} active meal(s) and cannot be archived.`;
        throw new ApiError('CONTENT_VERSION_IN_USE', 409, msg, {
          blockReason: blocking.block_reason,
          activeEnrollments: blocking.active_enrollment_count,
          referencedByCount: blocking.referenced_by_count,
          referencedBy: blocking.referenced_by,
          earliestDeletableOn: blocking.earliest_deletable_on,
          daysRemaining: blocking.days_remaining,
        });
      }
      await query(
        m,
        `UPDATE food_exchange_groups SET archived=true WHERE id=$1`,
        [id],
      );
      return { id, archived: true };
    });
  }

  deleteFoodSectionVersion(id: string, versionId: string) {
    return this.db.transaction(async (m) => {
      const [group] = await query(
        m,
        `SELECT * FROM food_exchange_groups WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!group) throw new ApiError('NOT_FOUND', 404);
      const visibleVersions = await query(
        m,
        `SELECT id, version, status FROM food_exchange_group_versions WHERE group_id=$1 AND deleted_at IS NULL ORDER BY version DESC FOR UPDATE`,
        [id],
      );
      const target = visibleVersions.find((row) => row.id === versionId);
      if (!target) throw new ApiError('NOT_FOUND', 404);

      const enriched = await enrichLibraryVersions(
        m,
        'food-section',
        Boolean(group.archived),
        visibleVersions,
      );
      const meta = enriched.find((row) => row.id === versionId)!;

      if (meta.block_reason === 'REQUIRES_ARCHIVE') {
        throw new ApiError(
          'CONTENT_MUST_BE_ARCHIVED',
          409,
          'Archive this published food section before deleting its active published version.',
        );
      }
      if (!meta.can_delete) {
        const details = {
          blockReason: meta.block_reason,
          activeEnrollments: meta.active_enrollment_count,
          totalEnrollments: meta.enrollment_count,
          latestEnrollmentStartsOn: meta.latest_enrollment_starts_on,
          latestEnrollmentEndsOn: meta.latest_enrollment_ends_on,
          earliestDeletableOn: meta.earliest_deletable_on,
          daysRemaining: meta.days_remaining,
          referencedByCount: meta.referenced_by_count,
          referencedBy: meta.referenced_by,
        };
        const msg =
          meta.active_enrollment_count > 0
            ? `This food section version has ${meta.active_enrollment_count} active trainee enrollment(s). Latest ends on ${meta.latest_enrollment_ends_on ?? 'unknown'} (${meta.days_remaining ?? 0} day(s) remaining).`
            : `This food section version is still referenced by ${meta.referenced_by_count} active meal(s).`;
        throw new ApiError('CONTENT_VERSION_IN_USE', 409, msg, details);
      }

      await query(m, `SET LOCAL motion.allow_content_delete = 'on'`);
      if (meta.deletion_mode === 'SOFT') {
        await query(
          m,
          `UPDATE food_exchange_group_versions SET deleted_at = now() WHERE id = $1`,
          [versionId],
        );
      } else {
        await query(
          m,
          `DELETE FROM food_exchange_members WHERE group_version_id = $1`,
          [versionId],
        );
        await query(
          m,
          `DELETE FROM food_exchange_group_versions WHERE id = $1`,
          [versionId],
        );
      }

      const [remainingVisible] = await query(
        m,
        `SELECT count(*)::int AS count FROM food_exchange_group_versions WHERE group_id=$1 AND deleted_at IS NULL`,
        [id],
      );
      const remainingVersions = Number(remainingVisible?.count ?? 0);
      let deletedItem = false;
      let effectiveDeletionMode: 'HARD' | 'SOFT' = meta.deletion_mode;
      if (remainingVersions === 0) {
        const [remainingTotal] = await query(
          m,
          `SELECT count(*)::int AS count FROM food_exchange_group_versions WHERE group_id=$1`,
          [id],
        );
        if (Number(remainingTotal?.count ?? 0) === 0) {
          await query(m, `DELETE FROM food_exchange_groups WHERE id=$1`, [id]);
        } else {
          await query(
            m,
            `UPDATE food_exchange_groups SET deleted_at = now(), archived = true WHERE id=$1`,
            [id],
          );
          effectiveDeletionMode = 'SOFT';
        }
        deletedItem = true;
      }

      return {
        id,
        versionId,
        version: Number(target.version),
        deleted: true,
        deletionMode: effectiveDeletionMode,
        deletedItem,
        remainingVersions,
      };
    });
  }

  publishFoodSection(id: string) {
    return this.db.transaction(async (m) => {
      const [group] = await query(
        m,
        `SELECT * FROM food_exchange_groups WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!group) throw new ApiError('NOT_FOUND', 404);
      if (group.archived) throw new ApiError('CONTENT_ARCHIVED', 409);
      const [version] = await query(
        m,
        `SELECT v.* FROM food_exchange_group_versions v WHERE v.group_id=$1 AND v.deleted_at IS NULL ORDER BY version DESC LIMIT 1 FOR UPDATE`,
        [id],
      );
      if (!version) throw new ApiError('NOT_FOUND', 404);
      if (version.status !== 'DRAFT') {
        if (version.status === 'PUBLISHED') return version;
        throw new ApiError('ALREADY_PUBLISHED', 409);
      }
      const members = await query(
        m,
        `SELECT m.food_version_id,f.status,f.food_id,f.deleted_at AS food_version_deleted,food.archived,food.deleted_at AS food_deleted FROM food_exchange_members m JOIN food_versions f ON f.id=m.food_version_id JOIN foods food ON food.id=f.food_id WHERE m.group_version_id=$1 AND m.deleted_at IS NULL FOR SHARE OF f,food`,
        [version.id],
      );
      if (members.length < 2)
        throw new ApiError('FOOD_SECTION_NEEDS_ALTERNATIVES', 422);
      if (
        members.some(
          (member) =>
            member.status !== 'PUBLISHED' ||
            member.archived ||
            member.food_version_deleted ||
            member.food_deleted,
        )
      )
        throw new ApiError('FOOD_SECTION_FOOD_NOT_PUBLISHED', 422);
      return (
        await query(
          m,
          `UPDATE food_exchange_group_versions SET status='PUBLISHED',revision=revision+1 WHERE id=$1 RETURNING *`,
          [version.id],
        )
      )[0];
    });
  }

  async listMealSections(
    limit: number,
    offset: number,
    filters: {
      search?: string;
      status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
      includeArchived?: boolean;
      ids?: string[];
    } = {},
  ) {
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (filters.ids?.length) {
      params.push(filters.ids);
      conditions.push(`s.id = ANY($${params.length}::uuid[])`);
    }
    if (filters.status === 'ARCHIVED') {
      conditions.push('s.archived');
    } else if (filters.includeArchived !== true) {
      conditions.push('NOT s.archived');
    }
    if (filters.search) {
      params.push(`%${escapeLike(filters.search)}%`);
      conditions.push(
        `(s.title ILIKE $${params.length} ESCAPE '\\' OR s.slug ILIKE $${params.length} ESCAPE '\\')`,
      );
    }

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(' AND ')}`
      : '';
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const [rows, countRows] = await Promise.all([
      query(
        this.db,
        `SELECT s.*,(SELECT count(DISTINCT v.meal_id)::integer FROM meal_versions v JOIN meals mm ON mm.id=v.meal_id WHERE v.section_id=s.id AND v.status='PUBLISHED' AND v.deleted_at IS NULL AND mm.deleted_at IS NULL AND NOT mm.archived) AS published_meal_count FROM meal_sections s ${whereClause} ORDER BY CASE s.slug WHEN 'breakfast' THEN 1 WHEN 'lunch' THEN 2 WHEN 'dinner' THEN 3 WHEN 'snack' THEN 4 WHEN 'pre-workout' THEN 5 WHEN 'post-workout' THEN 6 ELSE 99 END, s.slug LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
        [...params, limit, offset],
      ),
      query(
        this.db,
        `SELECT count(*)::integer AS total FROM meal_sections s ${whereClause}`,
        params,
      ),
    ]);

    return {
      items: rows,
      total: countRows[0]?.total ?? 0,
      limit,
      offset,
    };
  }

  async getMealSection(id: string) {
    const [section] = await query(
      this.db,
      `SELECT s.*,(SELECT count(*)::integer FROM meal_versions v JOIN meals mm ON mm.id=v.meal_id WHERE v.section_id=s.id AND v.deleted_at IS NULL AND mm.deleted_at IS NULL) AS meal_version_count FROM meal_sections s WHERE s.id=$1 AND NOT s.archived`,
      [id],
    );
    if (!section) throw new ApiError('NOT_FOUND', 404);
    return section;
  }

  async reviseMealSection(id: string, slug: string, title: string) {
    const [section] = await query(
      this.db,
      `UPDATE meal_sections SET slug=$2,title=$3 WHERE id=$1 AND NOT archived RETURNING *`,
      [id, slug, title],
    );
    if (!section) {
      throw new ApiError('NOT_FOUND', 404);
    }
    return section;
  }

  async deleteMealSection(id: string) {
    return this.db.transaction(async (m) => {
      const [current] = await query(
        m,
        `SELECT * FROM meal_sections WHERE id=$1 AND NOT archived FOR UPDATE`,
        [id],
      );
      if (!current) throw new ApiError('NOT_FOUND', 404);
      const [activeMealRef] = await query(
        m,
        `SELECT count(DISTINCT mv.meal_id)::integer AS count
         FROM meal_versions mv
         JOIN meals mm ON mm.id = mv.meal_id
         WHERE mv.section_id = $1 AND mv.deleted_at IS NULL AND mm.deleted_at IS NULL`,
        [id],
      );
      if (Number(activeMealRef?.count || 0) > 0) {
        throw new ApiError(
          'MEAL_SECTION_IN_USE',
          409,
          'This meal section is currently used by one or more meals and cannot be deleted.',
          { mealsCount: Number(activeMealRef.count) },
        );
      }
      const [anyMealRef] = await query(
        m,
        `SELECT count(*)::integer AS count FROM meal_versions WHERE section_id=$1`,
        [id],
      );
      if (Number(anyMealRef?.count || 0) > 0) {
        await query(m, `UPDATE meal_sections SET archived=true WHERE id=$1`, [
          id,
        ]);
        return { id, deleted: true, deletionMode: 'SOFT' as const };
      }
      await query(m, `DELETE FROM meal_sections WHERE id=$1`, [id]);
      return { id, deleted: true, deletionMode: 'HARD' as const };
    });
  }

  createMealSection(slug: string, title: string) {
    const id = randomUUID();
    return query(
      this.db,
      `INSERT INTO meal_sections(id,slug,title) VALUES($1,$2,$3) RETURNING *`,
      [id, slug, title],
    ).then((rows) => rows[0]);
  }

  async listMeals(
    limit: number,
    offset: number,
    filters: {
      search?: string;
      status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
      includeArchived?: boolean;
      preferPublished?: boolean;
      ids?: string[];
    } = {},
  ) {
    const params: unknown[] = [];
    const hasIds = Boolean(filters.ids?.length);
    const conditions: string[] = hasIds ? [] : ['m.deleted_at IS NULL'];
    const versionOrder = filters.preferPublished
      ? `(status = 'PUBLISHED') DESC, version DESC`
      : `version DESC`;

    if (hasIds) {
      params.push(filters.ids);
      conditions.push(
        `(v.id = ANY($${params.length}::uuid[]) OR (m.id = ANY($${params.length}::uuid[]) AND m.deleted_at IS NULL AND v.id = (SELECT lv.id FROM meal_versions lv WHERE lv.meal_id=m.id AND lv.deleted_at IS NULL ORDER BY ${versionOrder} LIMIT 1)))`,
      );
    }
    if (filters.status === 'ARCHIVED') {
      conditions.push('m.archived');
    } else if (filters.status === 'DRAFT' || filters.status === 'PUBLISHED') {
      params.push(filters.status);
      conditions.push(`NOT m.archived AND v.status = $${params.length}`);
    } else if (!hasIds && filters.includeArchived !== true) {
      conditions.push('NOT m.archived');
    }
    if (filters.search) {
      params.push(`%${escapeLike(filters.search)}%`);
      conditions.push(
        `(v.title ILIKE $${params.length} ESCAPE '\\' OR m.slug ILIKE $${params.length} ESCAPE '\\')`,
      );
    }

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(' AND ')}`
      : '';
    const baseFrom = hasIds
      ? `FROM meals m JOIN meal_versions v ON v.meal_id=m.id ${whereClause}`
      : `FROM meals m JOIN LATERAL(SELECT * FROM meal_versions WHERE meal_id=m.id AND deleted_at IS NULL ORDER BY ${versionOrder} LIMIT 1) v ON true ${whereClause}`;
    const listFrom = hasIds
      ? `FROM meals m JOIN meal_versions v ON v.meal_id=m.id LEFT JOIN media_assets ma ON ma.id = v.media_id AND ma.status = 'READY' AND NOT ma.library_archived ${whereClause}`
      : `FROM meals m JOIN LATERAL(SELECT * FROM meal_versions WHERE meal_id=m.id AND deleted_at IS NULL ORDER BY ${versionOrder} LIMIT 1) v ON true LEFT JOIN media_assets ma ON ma.id = v.media_id AND ma.status = 'READY' AND NOT ma.library_archived ${whereClause}`;
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const [rows, countRows] = await Promise.all([
      query(
        this.db,
        `SELECT m.*,v.id AS version_id,v.version,v.revision,v.section_id,v.title,v.status,v.availability_status,
                v.preparation_steps,v.media_id,
                ma.storage_key AS media_storage_key,
                (SELECT sec.title FROM meal_sections sec WHERE sec.id=v.section_id) AS section_title,
                (SELECT count(*)::integer FROM meal_items mi WHERE mi.meal_version_id=v.id) AS item_count,
                (SELECT count(*)::integer FROM meal_versions vv WHERE vv.meal_id=m.id AND vv.deleted_at IS NULL) AS version_count,
                (SELECT count(*)::integer FROM meal_versions vv WHERE vv.meal_id=m.id AND vv.deleted_at IS NULL AND vv.version < COALESCE((SELECT max(vp.version) FROM meal_versions vp WHERE vp.meal_id=m.id AND vp.deleted_at IS NULL AND vp.status='PUBLISHED'), 0)) AS superseded_version_count,
                (
                  (SELECT count(DISTINCT cg.group_id)::integer
                   FROM meal_items mi
                   JOIN food_exchange_members fm ON fm.id = mi.default_exchange_member_id
                   JOIN food_exchange_group_versions cg ON cg.id = fm.group_version_id
                   WHERE mi.meal_version_id = v.id
                     AND EXISTS (
                       SELECT 1 FROM food_exchange_group_versions ng
                       JOIN food_exchange_groups fg ON fg.id = ng.group_id
                       WHERE ng.group_id = cg.group_id AND NOT fg.archived AND fg.deleted_at IS NULL AND ng.deleted_at IS NULL AND ng.status = 'PUBLISHED' AND ng.version > cg.version
                     ))
                  +
                  (SELECT count(DISTINCT cf.food_id)::integer
                   FROM meal_items mi
                   JOIN food_exchange_members fm ON fm.id = mi.default_exchange_member_id
                   JOIN food_exchange_group_versions cg ON cg.id = fm.group_version_id
                   JOIN food_versions cf ON cf.id = fm.food_version_id
                   WHERE mi.meal_version_id = v.id
                     AND NOT EXISTS (
                       SELECT 1 FROM food_exchange_group_versions ng
                       JOIN food_exchange_groups fg ON fg.id = ng.group_id
                       WHERE ng.group_id = cg.group_id AND NOT fg.archived AND fg.deleted_at IS NULL AND ng.deleted_at IS NULL AND ng.status = 'PUBLISHED' AND ng.version > cg.version
                     )
                     AND EXISTS (
                       SELECT 1 FROM food_versions nf
                       JOIN foods f ON f.id = nf.food_id
                       WHERE nf.food_id = cf.food_id AND NOT f.archived AND f.deleted_at IS NULL AND nf.deleted_at IS NULL AND nf.status = 'PUBLISHED' AND nf.version > cf.version
                     ))
                ) AS outdated_ref_count
         ${listFrom}
         ORDER BY m.slug LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
        [...params, limit, offset],
      ),
      query(this.db, `SELECT count(*)::integer AS total ${baseFrom}`, params),
    ]);

    const urlByKey = await this.resolveImageUrls(
      rows.map(
        (r: { media_storage_key?: string | null }) => r.media_storage_key,
      ),
    );
    const items = rows.map(
      ({ media_storage_key, ...rest }: Record<string, unknown>) => ({
        ...rest,
        preparation_steps: Array.isArray(rest.preparation_steps)
          ? rest.preparation_steps
          : [],
        image_url: media_storage_key
          ? (urlByKey.get(String(media_storage_key)) ?? null)
          : null,
      }),
    );

    return {
      items,
      total: countRows[0]?.total ?? 0,
      limit,
      offset,
    };
  }

  async getMeal(id: string) {
    const [meal] = await query(
      this.db,
      `SELECT * FROM meals WHERE id=$1 AND deleted_at IS NULL`,
      [id],
    );
    if (!meal) throw new ApiError('NOT_FOUND', 404);
    const rawVersions = await query(
      this.db,
      `SELECT mv.*, ma.storage_key AS media_storage_key
       FROM meal_versions mv
       LEFT JOIN media_assets ma ON ma.id = mv.media_id AND ma.status = 'READY' AND NOT ma.library_archived
       WHERE mv.meal_id=$1 AND mv.deleted_at IS NULL
       ORDER BY mv.version DESC`,
      [id],
    );
    if (!rawVersions.length) throw new ApiError('NOT_FOUND', 404);
    const versionIds = rawVersions.map((v: { id: string }) => v.id);
    const [allItems, versions, outdatedReferences, urlByKey] =
      await Promise.all([
        query(
          this.db,
          `SELECT i.*,m.group_version_id,m.food_version_id,m.portion_g_per_unit,m.display_portion,f.content->>'title' AS food_title,f.status AS food_status
           FROM meal_items i
           JOIN food_exchange_members m ON m.id=i.default_exchange_member_id
           JOIN food_versions f ON f.id=m.food_version_id
           WHERE i.meal_version_id = ANY($1::uuid[])
           ORDER BY i.position`,
          [versionIds],
        ),
        enrichLibraryVersions(
          this.db,
          'meal',
          Boolean(meal.archived),
          rawVersions,
        ),
        getMealOutdatedRefs(this.db, rawVersions[0].id as string),
        this.resolveImageUrls(
          rawVersions.map(
            (v: { media_storage_key?: string | null }) => v.media_storage_key,
          ),
        ),
      ]);
    const byVersion = new Map<string, Record<string, unknown>[]>();
    for (const item of allItems) {
      const list = byVersion.get(item.meal_version_id) ?? [];
      list.push(item);
      byVersion.set(item.meal_version_id, list);
    }
    const hydratedVersions = versions.map((version) => {
      const { media_storage_key, ...rest } = version as Record<string, unknown>;
      return {
        ...rest,
        preparation_steps: Array.isArray(rest.preparation_steps)
          ? rest.preparation_steps
          : [],
        image_url: media_storage_key
          ? (urlByKey.get(String(media_storage_key)) ?? null)
          : null,
        items: byVersion.get(String(rest.id)) ?? [],
      };
    });
    return {
      ...meal,
      versions: hydratedVersions,
      outdated_references: outdatedReferences,
    };
  }

  async listCurrentMealItems(mealId: string) {
    const [version] = await query(
      this.db,
      `SELECT v.* FROM meals m JOIN LATERAL(SELECT * FROM meal_versions WHERE meal_id=m.id AND deleted_at IS NULL ORDER BY version DESC LIMIT 1) v ON true WHERE m.id=$1 AND m.deleted_at IS NULL`,
      [mealId],
    );
    if (!version) throw new ApiError('NOT_FOUND', 404);
    return this.mealItemsForVersion(this.db, mealId, version);
  }

  async getCurrentMealItem(mealId: string, position: number) {
    const result = await this.listCurrentMealItems(mealId);
    const item = result.items.find(
      (row: { position: number }) => row.position === position,
    );
    if (!item) throw new ApiError('NOT_FOUND', 404);
    return {
      mealId: result.mealId,
      mealVersionId: result.mealVersionId,
      version: result.version,
      revision: result.revision,
      status: result.status,
      item,
    };
  }

  addMealItem(mealId: string, item: MealItemInput) {
    return this.db.transaction(async (m) => {
      const version = await this.prepareMealItemEdit(m, mealId);
      await this.assertMealMemberExists(m, item.memberId);
      try {
        await query(
          m,
          `INSERT INTO meal_items(meal_version_id,default_exchange_member_id,exchange_units,position) VALUES($1,$2,$3,$4)`,
          [version.id, item.memberId, item.exchangeUnits, item.position],
        );
      } catch (error) {
        if (this.pgCode(error) === '23505')
          throw new ApiError('MEAL_ITEM_POSITION_EXISTS', 409);
        throw error;
      }
      await query(
        m,
        `UPDATE meal_versions SET status='PUBLISHED',revision=revision+1 WHERE id=$1`,
        [version.id],
      );
      await this.syncPendingScheduledMealsForMealVersion(m, version.id);
      const [updated] = await query(
        m,
        `SELECT * FROM meal_versions WHERE id=$1`,
        [version.id],
      );
      return this.mealItemsForVersion(m, mealId, updated);
    });
  }

  updateMealItem(
    mealId: string,
    position: number,
    input: {
      memberId?: string;
      exchangeUnits?: number;
      position?: number;
    },
  ) {
    return this.db.transaction(async (m) => {
      const version = await this.prepareMealItemEdit(m, mealId);
      const fields: [string, unknown][] = [];
      if (input.memberId !== undefined) {
        await this.assertMealMemberExists(m, input.memberId);
        fields.push(['default_exchange_member_id', input.memberId]);
      }
      if (input.exchangeUnits !== undefined)
        fields.push(['exchange_units', input.exchangeUnits]);
      if (input.position !== undefined)
        fields.push(['position', input.position]);
      try {
        const result = await query(
          m,
          `UPDATE meal_items SET ${fields.map(([name], index) => `${name}=$${index + 3}`).join(',')} WHERE meal_version_id=$1 AND position=$2 RETURNING position`,
          [version.id, position, ...fields.map(([, value]) => value)],
        );
        if (!result.length) throw new ApiError('NOT_FOUND', 404);
      } catch (error) {
        if (this.pgCode(error) === '23505')
          throw new ApiError('MEAL_ITEM_POSITION_EXISTS', 409);
        throw error;
      }
      await query(
        m,
        `UPDATE meal_versions SET status='PUBLISHED',revision=revision+1 WHERE id=$1`,
        [version.id],
      );
      await this.syncPendingScheduledMealsForMealVersion(m, version.id);
      const [updated] = await query(
        m,
        `SELECT * FROM meal_versions WHERE id=$1`,
        [version.id],
      );
      return this.mealItemsForVersion(m, mealId, updated);
    });
  }

  deleteMealItem(mealId: string, position: number) {
    return this.db.transaction(async (m) => {
      const version = await this.prepareMealItemEdit(m, mealId);
      const [countRow] = await query(
        m,
        `SELECT count(*)::int AS count FROM meal_items WHERE meal_version_id=$1`,
        [version.id],
      );
      if (Number(countRow?.count ?? 0) <= 1) {
        throw new ApiError(
          'MEAL_NEEDS_ITEMS',
          422,
          'A meal must contain at least one item.',
        );
      }
      const result = await query(
        m,
        `DELETE FROM meal_items WHERE meal_version_id=$1 AND position=$2 RETURNING position`,
        [version.id, position],
      );
      if (!result.length) throw new ApiError('NOT_FOUND', 404);
      await query(
        m,
        `UPDATE meal_versions SET status='PUBLISHED',revision=revision+1 WHERE id=$1`,
        [version.id],
      );
      await this.syncPendingScheduledMealsForMealVersion(m, version.id);
      const [updated] = await query(
        m,
        `SELECT * FROM meal_versions WHERE id=$1`,
        [version.id],
      );
      return this.mealItemsForVersion(m, mealId, updated);
    });
  }

  private async prepareMealItemEdit(m: EntityManager, mealId: string) {
    const [meal] = await query(
      m,
      `SELECT * FROM meals WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
      [mealId],
    );
    if (!meal) throw new ApiError('NOT_FOUND', 404);
    if (meal.archived) throw new ApiError('CONTENT_ARCHIVED', 409);
    const [current] = await query(
      m,
      `SELECT * FROM meal_versions WHERE meal_id=$1 AND deleted_at IS NULL ORDER BY version DESC LIMIT 1 FOR UPDATE`,
      [mealId],
    );
    if (!current) throw new ApiError('NOT_FOUND', 404);
    return { ...current, createdFromPublished: false };
  }

  private async assertMealMemberExists(m: EntityManager, memberId: string) {
    const [member] = await query(
      m,
      `SELECT fm.id
       FROM food_exchange_members fm
       JOIN food_exchange_group_versions gv ON gv.id = fm.group_version_id AND gv.deleted_at IS NULL
       JOIN food_exchange_groups g ON g.id = gv.group_id AND NOT g.archived AND g.deleted_at IS NULL
       JOIN food_versions fv ON fv.id = fm.food_version_id AND fv.deleted_at IS NULL
       JOIN foods f ON f.id = fv.food_id AND NOT f.archived AND f.deleted_at IS NULL
       WHERE fm.id = $1 AND fm.deleted_at IS NULL
       FOR SHARE OF gv, g, fv, f`,
      [memberId],
    );
    if (!member)
      throw new ApiError(
        'FOOD_SECTION_MEMBER_NOT_FOUND',
        422,
        `Food exchange member "${memberId}" is unavailable. Fetch GET /admin/food-sections to see available food members.`,
        { member_id: memberId },
      );
  }

  private async mealItemsForVersion(
    m: EntityManager | DataSource,
    mealId: string,
    version: {
      id: string;
      version: number;
      revision: number;
      status: string;
    },
  ) {
    const items = await query(
      m,
      `SELECT i.position,i.exchange_units,m.id AS member_id,m.group_version_id,m.food_version_id,m.portion_g_per_unit,m.display_portion,f.content->>'title' AS food_title,f.status AS food_status FROM meal_items i JOIN food_exchange_members m ON m.id=i.default_exchange_member_id JOIN food_versions f ON f.id=m.food_version_id WHERE i.meal_version_id=$1 ORDER BY i.position`,
      [version.id],
    );
    return {
      mealId,
      mealVersionId: version.id,
      version: version.version,
      revision: version.revision,
      status: version.status,
      items,
    };
  }

  private pgCode(error: unknown) {
    return typeof error === 'object' && error && 'code' in error
      ? (error as { code?: string }).code
      : undefined;
  }

  createMeal(
    slug: string,
    sectionId: string,
    title: string,
    items: MealItemInput[],
    preparationSteps: string[] = [],
    mediaId: string | null = null,
  ) {
    return this.db.transaction(async (m) => {
      const [section] = await query(
        m,
        `SELECT id FROM meal_sections WHERE id=$1 AND NOT archived FOR SHARE`,
        [sectionId],
      );
      if (!section)
        throw new ApiError(
          'MEAL_SECTION_UNAVAILABLE',
          422,
          `Meal section "${sectionId}" is unavailable or archived. Fetch GET /admin/meal-sections to see available sections.`,
          { section_id: sectionId },
        );
      await this.assertMealImageReady(m, mediaId);
      const id = randomUUID();
      const versionId = randomUUID();
      await query(m, `INSERT INTO meals(id,slug) VALUES($1,$2)`, [id, slug]);
      await query(
        m,
        `INSERT INTO meal_versions(id,meal_id,version,section_id,title,preparation_steps,media_id,status) VALUES($1,$2,1,$3,$4,$5,$6,'PUBLISHED')`,
        [versionId, id, sectionId, title, preparationSteps, mediaId],
      );
      await this.insertMealItems(m, versionId, items, true);
      const [created] = await query(
        m,
        `SELECT m.*,v.id AS version_id,v.version,v.revision,v.section_id,v.title,v.preparation_steps,v.media_id,v.status,ma.storage_key AS media_storage_key
         FROM meals m
         JOIN meal_versions v ON v.meal_id=m.id
         LEFT JOIN media_assets ma ON ma.id=v.media_id AND ma.status='READY' AND NOT ma.library_archived
         WHERE m.id=$1`,
        [id],
      );
      const { media_storage_key, ...rest } = created;
      const imageUrl = media_storage_key
        ? await this.media.tryPresignReadyKey(String(media_storage_key))
        : null;
      return {
        ...rest,
        preparation_steps: Array.isArray(rest.preparation_steps)
          ? rest.preparation_steps
          : [],
        image_url: imageUrl,
      };
    });
  }

  reviseMeal(
    id: string,
    sectionId: string,
    title: string,
    items: MealItemInput[],
    preparationSteps?: string[],
    mediaId?: string | null,
  ) {
    return this.db.transaction(async (m) => {
      const [meal] = await query(
        m,
        `SELECT * FROM meals WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!meal) throw new ApiError('NOT_FOUND', 404);
      if (meal.archived) throw new ApiError('CONTENT_ARCHIVED', 409);
      const [section] = await query(
        m,
        `SELECT id FROM meal_sections WHERE id=$1 AND NOT archived FOR SHARE`,
        [sectionId],
      );
      if (!section)
        throw new ApiError(
          'MEAL_SECTION_UNAVAILABLE',
          422,
          `Meal section "${sectionId}" is unavailable or archived. Fetch GET /admin/meal-sections to see available sections.`,
          { section_id: sectionId },
        );
      const [current] = await query(
        m,
        `SELECT * FROM meal_versions WHERE meal_id=$1 AND deleted_at IS NULL ORDER BY version DESC LIMIT 1 FOR UPDATE`,
        [id],
      );
      if (!current) throw new ApiError('NOT_FOUND', 404);
      const nextMediaId =
        mediaId === undefined ? (current.media_id ?? null) : mediaId;
      await this.assertMealImageReady(m, nextMediaId);
      const nextSteps =
        preparationSteps === undefined
          ? (current.preparation_steps ?? [])
          : preparationSteps;
      await query(m, `DELETE FROM meal_items WHERE meal_version_id=$1`, [
        current.id,
      ]);
      await this.insertMealItems(m, current.id, items, true);
      const [updated] = await query(
        m,
        `UPDATE meal_versions SET section_id=$2,title=$3,preparation_steps=$4,media_id=$5,status='PUBLISHED',revision=revision+1 WHERE id=$1 RETURNING *`,
        [current.id, sectionId, title, nextSteps, nextMediaId],
      );
      await this.syncPendingScheduledMealsForMealVersion(m, current.id);
      const [mediaRow] = nextMediaId
        ? await query(
            m,
            `SELECT storage_key FROM media_assets WHERE id=$1 AND status='READY' AND NOT library_archived`,
            [nextMediaId],
          )
        : [null];
      const imageUrl = mediaRow?.storage_key
        ? await this.media.tryPresignReadyKey(String(mediaRow.storage_key))
        : null;
      return {
        ...updated,
        preparation_steps: Array.isArray(updated.preparation_steps)
          ? updated.preparation_steps
          : [],
        image_url: imageUrl,
      };
    });
  }

  async archiveMeal(id: string) {
    return this.db.transaction(async (m) => {
      const [meal] = await query(
        m,
        `SELECT * FROM meals WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!meal) throw new ApiError('NOT_FOUND', 404);
      if (meal.archived) throw new ApiError('CONTENT_ARCHIVED', 409);
      const visibleVersions = await query(
        m,
        `SELECT id, version, status FROM meal_versions WHERE meal_id=$1 AND deleted_at IS NULL ORDER BY version DESC FOR UPDATE`,
        [id],
      );
      const enriched = await enrichLibraryVersions(
        m,
        'meal',
        false,
        visibleVersions,
      );
      const blocking = enriched.find(
        (row) => row.active_enrollment_count > 0 || row.referenced_by_count > 0,
      );
      if (blocking) {
        const msg =
          blocking.active_enrollment_count > 0
            ? `This meal has ${blocking.active_enrollment_count} active trainee enrollment(s) and cannot be archived.`
            : `This meal is still referenced by ${blocking.referenced_by_count} active program(s) and cannot be archived.`;
        throw new ApiError('CONTENT_VERSION_IN_USE', 409, msg, {
          blockReason: blocking.block_reason,
          activeEnrollments: blocking.active_enrollment_count,
          referencedByCount: blocking.referenced_by_count,
          referencedBy: blocking.referenced_by,
          earliestDeletableOn: blocking.earliest_deletable_on,
          daysRemaining: blocking.days_remaining,
        });
      }
      await query(m, `UPDATE meals SET archived=true WHERE id=$1`, [id]);
      return { id, archived: true };
    });
  }

  deleteMealVersion(id: string, versionId: string) {
    return this.db.transaction(async (m) => {
      const [meal] = await query(
        m,
        `SELECT * FROM meals WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!meal) throw new ApiError('NOT_FOUND', 404);
      const visibleVersions = await query(
        m,
        `SELECT id, version, status FROM meal_versions WHERE meal_id=$1 AND deleted_at IS NULL ORDER BY version DESC FOR UPDATE`,
        [id],
      );
      const target = visibleVersions.find((row) => row.id === versionId);
      if (!target) throw new ApiError('NOT_FOUND', 404);

      const enriched = await enrichLibraryVersions(
        m,
        'meal',
        Boolean(meal.archived),
        visibleVersions,
      );
      const meta = enriched.find((row) => row.id === versionId)!;

      if (meta.block_reason === 'REQUIRES_ARCHIVE') {
        throw new ApiError(
          'CONTENT_MUST_BE_ARCHIVED',
          409,
          'Archive this published meal before deleting its active published version.',
        );
      }
      if (!meta.can_delete) {
        const details = {
          blockReason: meta.block_reason,
          activeEnrollments: meta.active_enrollment_count,
          totalEnrollments: meta.enrollment_count,
          latestEnrollmentStartsOn: meta.latest_enrollment_starts_on,
          latestEnrollmentEndsOn: meta.latest_enrollment_ends_on,
          earliestDeletableOn: meta.earliest_deletable_on,
          daysRemaining: meta.days_remaining,
          referencedByCount: meta.referenced_by_count,
          referencedBy: meta.referenced_by,
        };
        const msg =
          meta.active_enrollment_count > 0
            ? `This meal version has ${meta.active_enrollment_count} active trainee enrollment(s). Latest ends on ${meta.latest_enrollment_ends_on ?? 'unknown'} (${meta.days_remaining ?? 0} day(s) remaining).`
            : `This meal version is still referenced by ${meta.referenced_by_count} active program(s).`;
        throw new ApiError('CONTENT_VERSION_IN_USE', 409, msg, details);
      }

      await query(m, `SET LOCAL motion.allow_content_delete = 'on'`);
      if (meta.deletion_mode === 'SOFT') {
        await query(
          m,
          `UPDATE meal_versions SET deleted_at = now() WHERE id = $1`,
          [versionId],
        );
      } else {
        await query(m, `DELETE FROM meal_items WHERE meal_version_id = $1`, [
          versionId,
        ]);
        await query(m, `DELETE FROM meal_versions WHERE id = $1`, [versionId]);
      }

      const [remainingVisible] = await query(
        m,
        `SELECT count(*)::int AS count FROM meal_versions WHERE meal_id=$1 AND deleted_at IS NULL`,
        [id],
      );
      const remainingVersions = Number(remainingVisible?.count ?? 0);
      let deletedItem = false;
      let effectiveDeletionMode: 'HARD' | 'SOFT' = meta.deletion_mode;
      if (remainingVersions === 0) {
        const [remainingTotal] = await query(
          m,
          `SELECT count(*)::int AS count FROM meal_versions WHERE meal_id=$1`,
          [id],
        );
        if (Number(remainingTotal?.count ?? 0) === 0) {
          await query(m, `DELETE FROM meals WHERE id=$1`, [id]);
        } else {
          await query(
            m,
            `UPDATE meals SET deleted_at = now(), archived = true WHERE id=$1`,
            [id],
          );
          effectiveDeletionMode = 'SOFT';
        }
        deletedItem = true;
      }

      return {
        id,
        versionId,
        version: Number(target.version),
        deleted: true,
        deletionMode: effectiveDeletionMode,
        deletedItem,
        remainingVersions,
      };
    });
  }

  publishMeal(id: string) {
    return this.db.transaction(async (m) => {
      const [meal] = await query(
        m,
        `SELECT * FROM meals WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!meal) throw new ApiError('NOT_FOUND', 404);
      if (meal.archived) throw new ApiError('CONTENT_ARCHIVED', 409);
      const [version] = await query(
        m,
        `SELECT v.* FROM meal_versions v WHERE v.meal_id=$1 AND v.deleted_at IS NULL ORDER BY version DESC LIMIT 1 FOR UPDATE`,
        [id],
      );
      if (!version) throw new ApiError('NOT_FOUND', 404);
      if (version.status !== 'DRAFT') {
        if (version.status === 'PUBLISHED') return version;
        throw new ApiError('ALREADY_PUBLISHED', 409);
      }
      const items = await query(
        m,
        `SELECT i.default_exchange_member_id,m.group_version_id,g.status AS section_status,g.deleted_at AS section_version_deleted,f.status AS food_status,f.deleted_at AS food_version_deleted,fg.archived AS food_section_archived,fg.deleted_at AS food_section_deleted,food.archived AS food_archived,food.deleted_at AS food_deleted FROM meal_items i JOIN food_exchange_members m ON m.id=i.default_exchange_member_id JOIN food_exchange_group_versions g ON g.id=m.group_version_id JOIN food_exchange_groups fg ON fg.id=g.group_id JOIN food_versions f ON f.id=m.food_version_id JOIN foods food ON food.id=f.food_id WHERE i.meal_version_id=$1 FOR SHARE OF g,f,fg,food`,
        [version.id],
      );
      if (!items.length) throw new ApiError('MEAL_NEEDS_ITEMS', 422);
      if (
        items.some(
          (item) =>
            item.section_status !== 'PUBLISHED' ||
            item.food_status !== 'PUBLISHED' ||
            item.food_section_archived ||
            item.food_archived ||
            item.section_version_deleted ||
            item.food_section_deleted ||
            item.food_version_deleted ||
            item.food_deleted,
        )
      )
        throw new ApiError('MEAL_ITEM_NOT_PUBLISHED', 422);
      if (
        !(
          await query(
            m,
            `SELECT id FROM meal_sections WHERE id=$1 AND NOT archived FOR SHARE`,
            [version.section_id],
          )
        ).length
      )
        throw new ApiError('MEAL_SECTION_UNAVAILABLE', 422);
      return (
        await query(
          m,
          `UPDATE meal_versions SET status='PUBLISHED',revision=revision+1 WHERE id=$1 RETURNING *`,
          [version.id],
        )
      )[0];
    });
  }

  private async syncFoodMembersInPlace(
    m: EntityManager,
    versionId: string,
    members: MemberInput[],
  ) {
    const foodIds = [...new Set(members.map((member) => member.foodVersionId))];
    const existingFoods = await query(
      m,
      `SELECT fv.id, fv.status FROM food_versions fv JOIN foods f ON f.id=fv.food_id WHERE fv.id = ANY($1::uuid[]) AND fv.deleted_at IS NULL AND NOT f.archived AND f.deleted_at IS NULL FOR SHARE OF fv, f`,
      [foodIds],
    );
    const foodById = new Map<string, { id: string; status: string }>(
      existingFoods.map((row: { id: string; status: string }) => [row.id, row]),
    );
    const missing = foodIds.find((foodId) => !foodById.has(foodId));
    if (missing) {
      throw new ApiError(
        'FOOD_VERSION_NOT_FOUND',
        422,
        `Food version "${missing}" is unavailable. Fetch GET /admin/foods to see available foods.`,
        { food_version_id: missing },
      );
    }
    const unpublished = foodIds.find(
      (foodId) => foodById.get(foodId)?.status !== 'PUBLISHED',
    );
    if (unpublished) {
      throw new ApiError('FOOD_SECTION_FOOD_NOT_PUBLISHED', 422);
    }

    const currentRows = (await query(
      m,
      `SELECT id, food_version_id, deleted_at
       FROM food_exchange_members
       WHERE group_version_id = $1
       ORDER BY (deleted_at IS NULL) DESC, id`,
      [versionId],
    )) as { id: string; food_version_id: string; deleted_at: string | null }[];

    const activeByFood = new Map<string, string>();
    const deletedByFood = new Map<string, string>();
    for (const row of currentRows) {
      if (row.deleted_at === null) {
        activeByFood.set(row.food_version_id, row.id);
      } else if (!deletedByFood.has(row.food_version_id)) {
        deletedByFood.set(row.food_version_id, row.id);
      }
    }

    const desiredFoodSet = new Set(foodIds);
    const removedActiveIds: string[] = [];
    for (const [foodVersionId, memberId] of activeByFood.entries()) {
      if (!desiredFoodSet.has(foodVersionId)) {
        removedActiveIds.push(memberId);
      }
    }

    if (removedActiveIds.length) {
      const activeMealRefs = (await query(
        m,
        `SELECT DISTINCT mv.title AS meal_title, mi.default_exchange_member_id AS member_id
         FROM meal_items mi
         JOIN meal_versions mv ON mv.id = mi.meal_version_id AND mv.deleted_at IS NULL
         JOIN meals ml ON ml.id = mv.meal_id AND ml.deleted_at IS NULL AND NOT ml.archived
         WHERE mi.default_exchange_member_id = ANY($1::uuid[])`,
        [removedActiveIds],
      )) as { meal_title: string; member_id: string }[];
      if (activeMealRefs.length) {
        const mealNames = [
          ...new Set(activeMealRefs.map((r) => r.meal_title)),
        ].slice(0, 5);
        throw new ApiError(
          'CONTENT_VERSION_IN_USE',
          409,
          `Cannot remove food(s) currently used in meal(s): ${mealNames.join(', ')}.`,
          { meals: mealNames },
        );
      }

      const historyRefRows = (await query(
        m,
        `SELECT id FROM food_exchange_members fem
         WHERE fem.id = ANY($1::uuid[])
           AND (
             EXISTS (SELECT 1 FROM meal_items mi WHERE mi.default_exchange_member_id = fem.id)
             OR EXISTS (SELECT 1 FROM scheduled_meal_items smi WHERE smi.original_exchange_member_id = fem.id OR smi.selected_exchange_member_id = fem.id)
             OR EXISTS (SELECT 1 FROM meal_item_substitutions mis WHERE mis.from_member_id = fem.id OR mis.to_member_id = fem.id)
           )`,
        [removedActiveIds],
      )) as { id: string }[];
      const historySet = new Set(historyRefRows.map((r) => r.id));
      const softDeleteIds = removedActiveIds.filter((mid) =>
        historySet.has(mid),
      );
      const hardDeleteIds = removedActiveIds.filter(
        (mid) => !historySet.has(mid),
      );

      if (softDeleteIds.length) {
        await query(
          m,
          `UPDATE food_exchange_members SET deleted_at = now() WHERE id = ANY($1::uuid[])`,
          [softDeleteIds],
        );
      }
      if (hardDeleteIds.length) {
        await query(
          m,
          `DELETE FROM food_exchange_members WHERE id = ANY($1::uuid[])`,
          [hardDeleteIds],
        );
      }
    }

    for (const member of members) {
      const existingId =
        activeByFood.get(member.foodVersionId) ??
        deletedByFood.get(member.foodVersionId);
      if (existingId) {
        await query(
          m,
          `UPDATE food_exchange_members
           SET portion_g_per_unit = $2, display_portion = $3, deleted_at = NULL
           WHERE id = $1`,
          [existingId, member.portionGPerUnit, member.displayPortion],
        );
        // Keep untouched today/future pending scheduled_meal_items grams in sync with updated portion_g_per_unit.
        await query(
          m,
          `UPDATE scheduled_meal_items smi
           SET portion_g = smi.exchange_units * $2, version = smi.version + 1
           FROM scheduled_meals sm
           JOIN nutrition_days nd ON nd.id = sm.nutrition_day_id
           JOIN program_enrollments pe ON pe.id = nd.enrollment_id
           LEFT JOIN user_profiles up ON up.user_id = pe.user_id
           WHERE smi.scheduled_meal_id = sm.id
             AND smi.selected_exchange_member_id = $1
             AND smi.status = 'PENDING'
             AND sm.status = 'PENDING'
             AND nd.local_date >= (now() AT TIME ZONE COALESCE(up.timezone, pe.timezone))::date
             AND smi.portion_g IS DISTINCT FROM (smi.exchange_units * $2)`,
          [existingId, member.portionGPerUnit],
        );
      } else {
        await query(
          m,
          `INSERT INTO food_exchange_members(id,group_version_id,food_version_id,portion_g_per_unit,display_portion)
           VALUES($1,$2,$3,$4,$5)`,
          [
            randomUUID(),
            versionId,
            member.foodVersionId,
            member.portionGPerUnit,
            member.displayPortion,
          ],
        );
      }
    }
  }

  private async syncPendingScheduledMealsForMealVersion(
    m: EntityManager,
    mealVersionId: string,
  ) {
    const untouchedMeals = (await query(
      m,
      `SELECT sm.id
       FROM scheduled_meals sm
       JOIN nutrition_days nd ON nd.id = sm.nutrition_day_id
       JOIN program_enrollments pe ON pe.id = nd.enrollment_id
       LEFT JOIN user_profiles up ON up.user_id = pe.user_id
       WHERE sm.selected_meal_version_id = $1
         AND sm.status = 'PENDING'
         AND sm.selection_version = 1
         AND nd.local_date >= (now() AT TIME ZONE COALESCE(up.timezone, pe.timezone))::date
         AND NOT EXISTS (
           SELECT 1 FROM scheduled_meal_items smi
           WHERE smi.scheduled_meal_id = sm.id
             AND (smi.status <> 'PENDING' OR smi.selected_exchange_member_id <> smi.original_exchange_member_id)
         )
         AND NOT EXISTS (
           SELECT 1
           FROM meal_item_substitutions mis
           JOIN scheduled_meal_items smi ON smi.id = mis.scheduled_meal_item_id
           WHERE smi.scheduled_meal_id = sm.id
         )
       FOR UPDATE OF sm`,
      [mealVersionId],
    )) as { id: string }[];
    if (!untouchedMeals.length) return;

    const mealIds = untouchedMeals.map((row) => row.id);
    const templateItems = (await query(
      m,
      `SELECT mi.position, mi.default_exchange_member_id, mi.exchange_units,
              (mi.exchange_units * fem.portion_g_per_unit) AS portion_g
       FROM meal_items mi
       JOIN food_exchange_members fem ON fem.id = mi.default_exchange_member_id
       WHERE mi.meal_version_id = $1
       ORDER BY mi.position`,
      [mealVersionId],
    )) as {
      position: number;
      default_exchange_member_id: string;
      exchange_units: string | number;
      portion_g: string | number;
    }[];

    await query(
      m,
      `DELETE FROM scheduled_meal_items WHERE scheduled_meal_id = ANY($1::uuid[])`,
      [mealIds],
    );
    if (templateItems.length) {
      const itemIds: string[] = [];
      const smIds: string[] = [];
      const positions: number[] = [];
      const memberIds: string[] = [];
      const units: (string | number)[] = [];
      const portions: (string | number)[] = [];
      for (const smId of mealIds) {
        for (const item of templateItems) {
          itemIds.push(randomUUID());
          smIds.push(smId);
          positions.push(item.position);
          memberIds.push(item.default_exchange_member_id);
          units.push(item.exchange_units);
          portions.push(item.portion_g);
        }
      }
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
        [itemIds, smIds, positions, memberIds, units, portions],
      );
    }
    await query(
      m,
      `UPDATE scheduled_meals SET version = version + 1 WHERE id = ANY($1::uuid[])`,
      [mealIds],
    );
  }

  private async insertFoodMembers(
    m: EntityManager,
    versionId: string,
    members: MemberInput[],
    requirePublished = false,
  ) {
    if (!members.length) return;
    const foodIds = [...new Set(members.map((member) => member.foodVersionId))];
    const existing = await query(
      m,
      `SELECT fv.id, fv.status FROM food_versions fv JOIN foods f ON f.id=fv.food_id WHERE fv.id = ANY($1::uuid[]) AND fv.deleted_at IS NULL AND NOT f.archived AND f.deleted_at IS NULL FOR SHARE OF fv, f`,
      [foodIds],
    );
    const known = new Map<string, string>(
      existing.map((row: { id: string; status: string }) => [
        row.id,
        row.status,
      ]),
    );
    const missing = foodIds.find((foodId) => !known.has(foodId));
    if (missing) {
      throw new ApiError(
        'FOOD_VERSION_NOT_FOUND',
        422,
        `Food version "${missing}" is unavailable. Fetch GET /admin/foods to see available foods.`,
        { food_version_id: missing },
      );
    }
    if (
      requirePublished &&
      foodIds.some((foodId) => known.get(foodId) !== 'PUBLISHED')
    ) {
      throw new ApiError('FOOD_SECTION_FOOD_NOT_PUBLISHED', 422);
    }
    await query(
      m,
      `INSERT INTO food_exchange_members(id,group_version_id,food_version_id,portion_g_per_unit,display_portion)
       SELECT id, $1, food_version_id, portion_g, display_portion
       FROM unnest($2::uuid[], $3::uuid[], $4::numeric[], $5::text[])
         AS t(id, food_version_id, portion_g, display_portion)`,
      [
        versionId,
        members.map(() => randomUUID()),
        members.map((member) => member.foodVersionId),
        members.map((member) => member.portionGPerUnit),
        members.map((member) => member.displayPortion),
      ],
    );
  }

  private async insertMealItems(
    m: EntityManager,
    versionId: string,
    items: MealItemInput[],
    requirePublished = false,
  ) {
    if (!items.length) return;
    const memberIds = [...new Set(items.map((item) => item.memberId))];
    const existing = await query(
      m,
      `SELECT fm.id, gv.status AS section_status, fv.status AS food_status
       FROM food_exchange_members fm
       JOIN food_exchange_group_versions gv ON gv.id = fm.group_version_id AND gv.deleted_at IS NULL
       JOIN food_exchange_groups g ON g.id = gv.group_id AND NOT g.archived AND g.deleted_at IS NULL
       JOIN food_versions fv ON fv.id = fm.food_version_id AND fv.deleted_at IS NULL
       JOIN foods f ON f.id = fv.food_id AND NOT f.archived AND f.deleted_at IS NULL
       WHERE fm.id = ANY($1::uuid[]) AND fm.deleted_at IS NULL
       FOR SHARE OF gv, g, fv, f`,
      [memberIds],
    );
    const known = new Map<
      string,
      { section_status: string; food_status: string }
    >(
      existing.map(
        (row: { id: string; section_status: string; food_status: string }) => [
          row.id,
          row,
        ],
      ),
    );
    const missing = memberIds.find((memberId) => !known.has(memberId));
    if (missing) {
      throw new ApiError(
        'FOOD_SECTION_MEMBER_NOT_FOUND',
        422,
        `Food exchange member "${missing}" is unavailable. Fetch GET /admin/food-sections to see available food members.`,
        { member_id: missing },
      );
    }
    if (
      requirePublished &&
      memberIds.some((mid) => {
        const meta = known.get(mid);
        return (
          meta?.section_status !== 'PUBLISHED' ||
          meta?.food_status !== 'PUBLISHED'
        );
      })
    ) {
      throw new ApiError('MEAL_ITEM_NOT_PUBLISHED', 422);
    }
    await query(
      m,
      `INSERT INTO meal_items(meal_version_id,default_exchange_member_id,exchange_units,position)
       SELECT $1, member_id, exchange_units, pos
       FROM unnest($2::uuid[], $3::numeric[], $4::integer[])
         AS t(member_id, exchange_units, pos)`,
      [
        versionId,
        items.map((item) => item.memberId),
        items.map((item) => item.exchangeUnits),
        items.map((item) => item.position),
      ],
    );
  }
}

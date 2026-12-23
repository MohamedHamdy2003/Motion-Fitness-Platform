import { foodDisplay } from './food-display';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { ApiError, escapeLike } from '../../common/http';
import { query } from '../../infrastructure/database/query';
import { z } from 'zod';
import * as dto from './content.dto';
import { enrichLibraryVersions } from './version-lifecycle.helper';
export type Kind = 'exercises' | 'foods';
type FoodExchangeAssignment = {
  groupId: string;
  portionGPerUnit: number;
  displayPortion: string;
};
const CANONICAL_GROUP_SLUG_TO_CATEGORY: Readonly<Record<string, string>> = {
  'protein-options': 'PROTEIN',
  'dairy-protein-options': 'DAIRY',
  'carbohydrate-options': 'CARBOHYDRATES',
  'fruit-options': 'FRUITS',
  'vegetable-options': 'VEGETABLES',
  'healthy-fat-options': 'HEALTHY_FATS',
};
const FOOD_EXCHANGE_GROUPS_JSON_SQL = `COALESCE((
  SELECT jsonb_agg(
    jsonb_build_object(
      'group_id', g.id,
      'group_version_id', gv.id,
      'slug', g.slug,
      'title', gv.title,
      'member_id', fem.id,
      'portion_g_per_unit', fem.portion_g_per_unit,
      'display_portion', fem.display_portion
    )
    ORDER BY gv.title ASC, g.slug ASC
  )
  FROM food_exchange_members fem
  JOIN food_exchange_group_versions gv
    ON gv.id = fem.group_version_id AND gv.deleted_at IS NULL
  JOIN food_exchange_groups g
    ON g.id = gv.group_id AND g.deleted_at IS NULL AND NOT g.archived
  WHERE fem.food_version_id = v.id
    AND fem.deleted_at IS NULL
    AND gv.id = (
      SELECT lv.id
      FROM food_exchange_group_versions lv
      WHERE lv.group_id = g.id AND lv.deleted_at IS NULL
      ORDER BY lv.version DESC
      LIMIT 1
    )
), '[]'::jsonb)`;
const tables = {
  exercises: ['exercises', 'exercise_revisions', 'exercise_id'],
  foods: ['foods', 'food_versions', 'food_id'],
} as const;
@Injectable()
export class ContentService {
  constructor(@Inject(DataSource) private db: DataSource) {}
  async list(
    kind: Kind,
    limit: number,
    offset: number,
    filters: {
      search?: string;
      status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
      includeArchived?: boolean;
      preferPublished?: boolean;
      hasVideo?: boolean;
      category?: string;
      foodSectionId?: string;
      ids?: string[];
    } = {},
  ) {
    const [itemsTable, versions, fk] = tables[kind];
    const params: unknown[] = [];
    const hasIds = Boolean(filters.ids?.length);
    const conditions: string[] = hasIds ? [] : ['i.deleted_at IS NULL'];
    const versionOrder = filters.preferPublished
      ? `(status = 'PUBLISHED') DESC, version DESC`
      : `version DESC`;

    if (hasIds) {
      params.push(filters.ids);
      conditions.push(
        `(v.id = ANY($${params.length}::uuid[]) OR (i.id = ANY($${params.length}::uuid[]) AND i.deleted_at IS NULL AND v.id = (SELECT lv.id FROM ${versions} lv WHERE lv.${fk}=i.id AND lv.deleted_at IS NULL ORDER BY ${versionOrder} LIMIT 1)))`,
      );
    }
    if (filters.status === 'ARCHIVED') {
      conditions.push('i.archived');
    } else if (filters.status === 'DRAFT' || filters.status === 'PUBLISHED') {
      params.push(filters.status);
      conditions.push(`NOT i.archived AND v.status = $${params.length}`);
    } else if (
      !hasIds &&
      (filters.includeArchived === false || filters.includeArchived !== true)
    ) {
      conditions.push('NOT i.archived');
    }
    if (kind === 'exercises' && filters.hasVideo !== undefined) {
      conditions.push(
        filters.hasVideo ? 'v.media_id IS NOT NULL' : 'v.media_id IS NULL',
      );
    }
    if (kind === 'foods' && filters.category) {
      params.push(filters.category);
      conditions.push(`i.category = $${params.length}`);
    }
    if (kind === 'foods' && filters.foodSectionId) {
      params.push(filters.foodSectionId);
      conditions.push(
        `EXISTS (
          SELECT 1
          FROM food_exchange_members fem
          JOIN food_exchange_group_versions gv ON gv.id = fem.group_version_id AND gv.deleted_at IS NULL
          JOIN food_exchange_groups g ON g.id = gv.group_id AND g.deleted_at IS NULL AND NOT g.archived
          WHERE fem.food_version_id = v.id
            AND fem.deleted_at IS NULL
            AND g.id = $${params.length}::uuid
            AND gv.id = (
              SELECT lv.id FROM food_exchange_group_versions lv
              WHERE lv.group_id = g.id AND lv.deleted_at IS NULL
              ORDER BY lv.version DESC LIMIT 1
            )
        )`,
      );
    }
    if (filters.search) {
      params.push(`%${escapeLike(filters.search)}%`);
      conditions.push(
        `(coalesce(v.content->>'title', '') ILIKE $${params.length} ESCAPE '\\' OR i.slug ILIKE $${params.length} ESCAPE '\\')`,
      );
    }

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(' AND ')}`
      : '';
    const baseFrom = hasIds
      ? `FROM ${itemsTable} i JOIN ${versions} v ON v.${fk}=i.id ${whereClause}`
      : `FROM ${itemsTable} i JOIN LATERAL (SELECT * FROM ${versions} WHERE ${fk}=i.id AND deleted_at IS NULL ORDER BY ${versionOrder} LIMIT 1) v ON true ${whereClause}`;
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const foodExtraSelect =
      kind === 'foods'
        ? `,
                ARRAY(SELECT allergen_code FROM food_allergens WHERE food_id=i.id ORDER BY allergen_code) AS allergen_codes,
                ARRAY(
                  SELECT a.label
                  FROM food_allergens fa
                  JOIN allergens a ON a.code = fa.allergen_code
                  WHERE fa.food_id = i.id
                  ORDER BY a.display_order ASC, a.code ASC
                ) AS allergen_labels,
                ${FOOD_EXCHANGE_GROUPS_JSON_SQL} AS exchange_groups`
        : '';

    const [rows, countRows, summaryRows, foodSectionsSummaryRows] =
      await Promise.all([
        query(
          this.db,
          `SELECT i.*,v.id AS version_id,v.version,v.revision,v.status,v.content${foodExtraSelect},
                (SELECT count(*)::integer FROM ${versions} vv WHERE vv.${fk}=i.id AND vv.deleted_at IS NULL) AS version_count,
                (SELECT count(*)::integer FROM ${versions} vv WHERE vv.${fk}=i.id AND vv.deleted_at IS NULL AND vv.version < COALESCE((SELECT max(vp.version) FROM ${versions} vp WHERE vp.${fk}=i.id AND vp.deleted_at IS NULL AND vp.status='PUBLISHED'), 0)) AS superseded_version_count
         ${baseFrom} ORDER BY i.slug LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
          [...params, limit, offset],
        ),
        query(this.db, `SELECT count(*)::integer AS total ${baseFrom}`, params),
        kind === 'exercises'
          ? query(
              this.db,
              `SELECT
               count(*)::integer AS total_active,
               count(*) FILTER (WHERE v.media_id IS NOT NULL)::integer AS with_video,
               count(*) FILTER (WHERE v.media_id IS NULL)::integer AS without_video
             FROM exercises i
             JOIN LATERAL (SELECT media_id FROM exercise_revisions WHERE exercise_id=i.id AND deleted_at IS NULL ORDER BY version DESC LIMIT 1) v ON true
             WHERE NOT i.archived AND i.deleted_at IS NULL`,
            )
          : query(
              this.db,
              `SELECT i.category, count(*)::integer AS count
             FROM foods i
             WHERE NOT i.archived AND i.deleted_at IS NULL
             GROUP BY i.category`,
            ),
        kind === 'foods'
          ? query(
              this.db,
              `SELECT g.id,
                      g.slug,
                      gv.title,
                      (
                        SELECT count(DISTINCT f.id)::integer
                        FROM food_exchange_members fem
                        JOIN food_versions fv ON fv.id = fem.food_version_id AND fv.deleted_at IS NULL
                        JOIN foods f ON f.id = fv.food_id AND f.deleted_at IS NULL AND NOT f.archived
                        WHERE fem.group_version_id = gv.id
                          AND fem.deleted_at IS NULL
                      ) AS food_count
               FROM food_exchange_groups g
               JOIN LATERAL (
                 SELECT id, title
                 FROM food_exchange_group_versions
                 WHERE group_id = g.id AND deleted_at IS NULL
                 ORDER BY version DESC
                 LIMIT 1
               ) gv ON true
               WHERE g.deleted_at IS NULL AND NOT g.archived
               ORDER BY gv.title ASC, g.slug ASC`,
            )
          : Promise.resolve(null),
      ]);

    const summary =
      kind === 'exercises'
        ? {
            totalActive: Number(summaryRows?.[0]?.total_active ?? 0),
            withVideo: Number(summaryRows?.[0]?.with_video ?? 0),
            withoutVideo: Number(summaryRows?.[0]?.without_video ?? 0),
          }
        : (() => {
            const byCategory: Record<string, number> = {};
            let totalActive = 0;
            for (const row of summaryRows ?? []) {
              const c = Number(row.count ?? 0);
              if (row.category) {
                byCategory[String(row.category)] = c;
              }
              totalActive += c;
            }
            const sections = (foodSectionsSummaryRows ?? []).map(
              (s: Record<string, unknown>) => ({
                id: String(s.id),
                slug: String(s.slug),
                title: String(s.title),
                food_count: Number(s.food_count ?? 0),
              }),
            );
            return { totalActive, byCategory, sections };
          })();

    return {
      items: rows,
      total: countRows[0]?.total ?? 0,
      limit,
      offset,
      summary,
    };
  }
  async get(kind: Kind, id: string) {
    const [items, versions, fk] = tables[kind];
    const extraFoodCols =
      kind === 'foods'
        ? `,
          ARRAY(SELECT allergen_code FROM food_allergens WHERE food_id=i.id ORDER BY allergen_code) AS allergen_codes,
          ARRAY(
            SELECT a.label
            FROM food_allergens fa
            JOIN allergens a ON a.code = fa.allergen_code
            WHERE fa.food_id = i.id
            ORDER BY a.display_order ASC, a.code ASC
          ) AS allergen_labels`
        : '';
    const [item] = await query(
      this.db,
      `SELECT i.*${extraFoodCols} FROM ${items} i WHERE i.id=$1 AND i.deleted_at IS NULL`,
      [id],
    );
    if (!item) throw new ApiError('NOT_FOUND', 404);
    const rawVersions = await query(
      this.db,
      `SELECT * FROM ${versions} WHERE ${fk}=$1 AND deleted_at IS NULL ORDER BY version DESC`,
      [id],
    );
    if (!rawVersions.length) throw new ApiError('NOT_FOUND', 404);
    const enriched = await enrichLibraryVersions(
      this.db,
      kind === 'exercises' ? 'exercise' : 'food',
      Boolean(item.archived),
      rawVersions,
    );
    const exchangeGroups =
      kind === 'foods'
        ? await this.loadFoodExchangeGroups(
            this.db,
            rawVersions[0].id as string,
          )
        : undefined;
    return {
      ...item,
      ...(exchangeGroups !== undefined
        ? { exchange_groups: exchangeGroups }
        : {}),
      versions: enriched,
    };
  }
  async create(kind: Kind, slug: string, content: Record<string, unknown>) {
    return this.db.transaction(async (m) => {
      const id = randomUUID();
      if (kind === 'foods') {
        const foodData = content as z.infer<typeof dto.food>;
        await this.assertValidAllergenCodes(m, foodData.allergenCodes ?? []);
        const resolvedGroups = foodData.exchangeMembers?.length
          ? await this.resolveExchangeGroupVersions(
              m,
              foodData.exchangeMembers.map((entry) => entry.groupId),
            )
          : null;
        const orderedSlugs = (foodData.exchangeMembers ?? [])
          .map((entry) => resolvedGroups?.get(entry.groupId)?.slug)
          .filter((s): s is string => Boolean(s));
        const derivedCategory = this.deriveFoodCategory(
          foodData.category,
          orderedSlugs,
        );
        const displayName = foodDisplay(foodData.title).name;
        await query(
          m,
          `INSERT INTO food_reference_items(id,name,kind,description) VALUES($1,$2,'FOOD',NULL)`,
          [id, displayName],
        );
        await query(
          m,
          `INSERT INTO foods(id,slug,category,dietary_tags) VALUES($1,$2,$3,$4)`,
          [id, slug, derivedCategory, foodData.dietaryTags ?? []],
        );
        await this.syncFoodAllergens(m, id, foodData.allergenCodes ?? []);
        const normalizedContent = {
          ...content,
          category: derivedCategory,
        };
        const created = await this.insertVersion(
          m,
          kind,
          id,
          1,
          normalizedContent,
          {
            publish: true,
          },
        );
        if (foodData.exchangeMembers !== undefined) {
          await this.syncFoodExchangeMemberships(
            m,
            created.id as string,
            foodData.exchangeMembers,
            resolvedGroups ?? undefined,
          );
          return this.enrichFoodVersionReturn(m, id, created);
        }
        return created;
      }
      await query(m, `INSERT INTO ${tables[kind][0]}(id,slug) VALUES($1,$2)`, [
        id,
        slug,
      ]);
      return this.insertVersion(m, kind, id, 1, content, {
        publish: true,
      });
    });
  }
  async insertVersion(
    m: EntityManager,
    kind: Kind,
    itemId: string,
    version: number,
    content: Record<string, unknown>,
    options: { publish?: boolean; revision?: number } = {},
  ) {
    await this.validateReferences(m, content, kind);
    const [, versions, fk] = tables[kind];
    const id = randomUUID();
    const storedContent =
      kind === 'foods' ? this.extractStoredFoodContent(content) : content;
    const mediaId =
      kind === 'exercises'
        ? ((content.mediaId as string | null | undefined) ?? null)
        : null;
    const [row] = await query(
      m,
      options.revision !== undefined
        ? `INSERT INTO ${versions}(id,${fk},version,revision,content,media_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`
        : `INSERT INTO ${versions}(id,${fk},version,content,media_id) VALUES($1,$2,$3,$4,$5) RETURNING *`,
      options.revision !== undefined
        ? [id, itemId, version, options.revision, storedContent, mediaId]
        : [id, itemId, version, storedContent, mediaId],
    );
    if (options.publish) {
      if (kind === 'foods') {
        await query(
          m,
          `UPDATE food_reference_items SET name=$2,description=NULL WHERE id=$1`,
          [itemId, foodDisplay(storedContent.title as string).name],
        );
      }
      const [published] = await query(
        m,
        `UPDATE ${versions} SET status='PUBLISHED' WHERE id=$1 RETURNING *`,
        [id],
      );
      if (kind === 'foods') {
        return this.enrichFoodVersionReturn(m, itemId, published);
      }
      return published;
    }
    return kind === 'foods'
      ? this.enrichFoodVersionReturn(m, itemId, row)
      : row;
  }
  async validateReferences(
    m: EntityManager,
    content: Record<string, unknown>,
    kind: Kind,
  ) {
    if (kind === 'exercises' && content.mediaId) {
      const [media] = await query(
        m,
        `SELECT id FROM media_assets WHERE id=$1 AND status='READY' AND owner_user_id IS NULL AND library_asset AND NOT library_archived FOR SHARE`,
        [content.mediaId],
      );
      if (!media) throw new ApiError('CONTENT_MEDIA_NOT_READY', 422);
    }
    if (kind === 'foods') {
      const allergenCodes = Array.isArray(content.allergenCodes)
        ? (content.allergenCodes as string[])
        : [];
      await this.assertValidAllergenCodes(m, allergenCodes);
    }
  }
  private extractStoredFoodContent(content: Record<string, unknown>) {
    const foodData = content as z.infer<typeof dto.food>;
    return {
      title: foodData.title,
      category: foodData.category ?? null,
      energyKcal100g: foodData.energyKcal100g ?? null,
      proteinG100g: foodData.proteinG100g ?? null,
      carbohydrateG100g: foodData.carbohydrateG100g ?? null,
      fatG100g: foodData.fatG100g ?? null,
      fiberG100g: foodData.fiberG100g ?? null,
      nutrientSource: foodData.nutrientSource,
    };
  }
  private deriveFoodCategory(
    explicitCategory: string | null | undefined,
    exchangeGroupSlugs: readonly string[],
    fallbackCategory?: string | null,
  ): string | null {
    if (explicitCategory && explicitCategory.trim()) {
      return explicitCategory.trim();
    }
    const primarySlug = exchangeGroupSlugs[0];
    if (primarySlug) {
      return (
        CANONICAL_GROUP_SLUG_TO_CATEGORY[primarySlug] ??
        primarySlug
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, '_')
          .slice(0, 60)
      );
    }
    return fallbackCategory ?? null;
  }
  private async resolveExchangeGroupVersions(
    m: EntityManager,
    rawGroupIds: readonly string[],
  ): Promise<
    Map<string, { groupId: string; versionId: string; slug: string }>
  > {
    const groupIds = [...new Set(rawGroupIds)];
    if (!groupIds.length) return new Map();
    const rows = (await query(
      m,
      `SELECT g.id AS group_id, g.slug, gv.id AS version_id
       FROM food_exchange_groups g
       JOIN LATERAL (
         SELECT id
         FROM food_exchange_group_versions
         WHERE group_id = g.id AND deleted_at IS NULL
         ORDER BY version DESC
         LIMIT 1
       ) gv ON true
       WHERE g.id = ANY($1::uuid[])
         AND g.deleted_at IS NULL
         AND NOT g.archived
       FOR SHARE OF g`,
      [groupIds],
    )) as Array<{ group_id: string; slug: string; version_id: string }>;
    const map = new Map(
      rows.map((r) => [
        r.group_id,
        { groupId: r.group_id, versionId: r.version_id, slug: r.slug },
      ]),
    );
    const missing = groupIds.find((gid) => !map.has(gid));
    if (missing) {
      throw new ApiError(
        'FOOD_SECTION_NOT_FOUND',
        422,
        `Food exchange group "${missing}" is unavailable or archived. Fetch GET /admin/food-sections to see available exchange groups.`,
        { group_id: missing },
      );
    }
    return map;
  }
  private async syncFoodExchangeMemberships(
    m: EntityManager,
    foodVersionId: string,
    assignments: readonly FoodExchangeAssignment[],
    preResolved?: Map<
      string,
      { groupId: string; versionId: string; slug: string }
    >,
  ) {
    const resolved =
      preResolved ??
      (await this.resolveExchangeGroupVersions(
        m,
        assignments.map((a) => a.groupId),
      ));

    const currentRows = (await query(
      m,
      `SELECT fem.id, fem.group_version_id, gv.group_id, fem.deleted_at
       FROM food_exchange_members fem
       JOIN food_exchange_group_versions gv ON gv.id = fem.group_version_id AND gv.deleted_at IS NULL
       JOIN food_exchange_groups g ON g.id = gv.group_id AND g.deleted_at IS NULL AND NOT g.archived
       WHERE fem.food_version_id = $1
         AND gv.id = (
           SELECT lv.id FROM food_exchange_group_versions lv
           WHERE lv.group_id = g.id AND lv.deleted_at IS NULL
           ORDER BY lv.version DESC LIMIT 1
         )
       ORDER BY (fem.deleted_at IS NULL) DESC, fem.id`,
      [foodVersionId],
    )) as Array<{
      id: string;
      group_version_id: string;
      group_id: string;
      deleted_at: string | null;
    }>;

    const activeByGroup = new Map<string, string>();
    const deletedByGroup = new Map<string, string>();
    for (const row of currentRows) {
      if (row.deleted_at === null) {
        activeByGroup.set(row.group_id, row.id);
      } else if (!deletedByGroup.has(row.group_id)) {
        deletedByGroup.set(row.group_id, row.id);
      }
    }

    const desiredGroupSet = new Set(assignments.map((a) => a.groupId));
    const removedActiveIds: string[] = [];
    for (const [groupId, memberId] of activeByGroup.entries()) {
      if (!desiredGroupSet.has(groupId)) {
        removedActiveIds.push(memberId);
      }
    }

    if (removedActiveIds.length) {
      const activeMealRefs = (await query(
        m,
        `SELECT DISTINCT mv.title AS meal_title
         FROM meal_items mi
         JOIN meal_versions mv ON mv.id = mi.meal_version_id AND mv.deleted_at IS NULL
         JOIN meals ml ON ml.id = mv.meal_id AND ml.deleted_at IS NULL AND NOT ml.archived
         WHERE mi.default_exchange_member_id = ANY($1::uuid[])`,
        [removedActiveIds],
      )) as Array<{ meal_title: string }>;
      if (activeMealRefs.length) {
        const mealNames = [
          ...new Set(activeMealRefs.map((r) => r.meal_title)),
        ].slice(0, 5);
        throw new ApiError(
          'CONTENT_VERSION_IN_USE',
          409,
          `Cannot unlink this food from an exchange group while used in meal(s): ${mealNames.join(', ')}.`,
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
      )) as Array<{ id: string }>;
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

    for (const assignment of assignments) {
      const targetGroup = resolved.get(assignment.groupId)!;
      const existingId =
        activeByGroup.get(assignment.groupId) ??
        deletedByGroup.get(assignment.groupId);
      if (existingId) {
        await query(
          m,
          `UPDATE food_exchange_members
           SET portion_g_per_unit = $2, display_portion = $3, deleted_at = NULL
           WHERE id = $1`,
          [existingId, assignment.portionGPerUnit, assignment.displayPortion],
        );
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
          [existingId, assignment.portionGPerUnit],
        );
      } else {
        await query(
          m,
          `INSERT INTO food_exchange_members(id, group_version_id, food_version_id, portion_g_per_unit, display_portion)
           VALUES($1, $2, $3, $4, $5)`,
          [
            randomUUID(),
            targetGroup.versionId,
            foodVersionId,
            assignment.portionGPerUnit,
            assignment.displayPortion,
          ],
        );
      }
    }
  }
  private async loadFoodExchangeGroups(
    db: DataSource | EntityManager,
    foodVersionId: string,
  ) {
    const [row] = await query(
      db,
      `SELECT ${FOOD_EXCHANGE_GROUPS_JSON_SQL} AS exchange_groups
       FROM food_versions v
       WHERE v.id = $1`,
      [foodVersionId],
    );
    return Array.isArray(row?.exchange_groups) ? row.exchange_groups : [];
  }
  private async assertValidAllergenCodes(
    m: EntityManager,
    rawCodes: readonly string[],
  ) {
    const codes = [...new Set(rawCodes.map((c) => c.trim().toUpperCase()))];
    if (!codes.length) return;
    const known = await query(
      m,
      `SELECT code FROM allergens WHERE active AND code=ANY($1::text[]) FOR SHARE`,
      [codes],
    );
    const knownCodes = new Set(known.map((row: { code: string }) => row.code));
    const unknown = codes.find((code) => !knownCodes.has(code));
    if (unknown) {
      throw new ApiError(
        'ALLERGEN_CODE_NOT_FOUND',
        422,
        `Allergen value "${unknown}" is unavailable or inactive. Fetch GET /references/allergens for currently available values.`,
        { allergen_code: unknown },
      );
    }
  }
  private async syncFoodAllergens(
    m: EntityManager,
    foodId: string,
    rawCodes: readonly string[],
  ) {
    const codes = [...new Set(rawCodes.map((c) => c.trim().toUpperCase()))];
    await query(m, `DELETE FROM food_allergens WHERE food_id=$1`, [foodId]);
    if (codes.length) {
      await query(
        m,
        `INSERT INTO food_allergens(food_id, allergen_code)
         SELECT $1, code FROM unnest($2::text[]) AS code
         ON CONFLICT DO NOTHING`,
        [foodId, codes],
      );
    }
  }
  private async enrichFoodVersionReturn(
    m: EntityManager,
    foodId: string,
    versionRow: Record<string, unknown>,
  ) {
    const [meta, exchangeGroups] = await Promise.all([
      query(
        m,
        `SELECT f.category,
                f.dietary_tags,
                ARRAY(SELECT allergen_code FROM food_allergens WHERE food_id=f.id ORDER BY allergen_code) AS allergen_codes,
                ARRAY(
                  SELECT a.label
                  FROM food_allergens fa
                  JOIN allergens a ON a.code = fa.allergen_code
                  WHERE fa.food_id = f.id
                  ORDER BY a.display_order ASC, a.code ASC
                ) AS allergen_labels
         FROM foods f
         WHERE f.id=$1`,
        [foodId],
      ),
      this.loadFoodExchangeGroups(m, versionRow.id as string),
    ]);
    return {
      ...versionRow,
      category: meta[0]?.category ?? null,
      dietary_tags: meta[0]?.dietary_tags ?? [],
      allergen_codes: meta[0]?.allergen_codes ?? [],
      allergen_labels: meta[0]?.allergen_labels ?? [],
      exchange_groups: exchangeGroups,
    };
  }
  async revise(
    kind: Kind,
    id: string,
    content?: Record<string, unknown>,
    publish = false,
  ) {
    return this.db.transaction(async (m) => {
      const [items, versions, fk] = tables[kind];
      const [item] = await query(
        m,
        `SELECT * FROM ${items} WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!item) throw new ApiError('NOT_FOUND', 404);
      if (item.archived) throw new ApiError('CONTENT_ARCHIVED', 409);
      const [v] = await query(
        m,
        `SELECT * FROM ${versions} WHERE ${fk}=$1 AND deleted_at IS NULL ORDER BY version DESC LIMIT 1 FOR UPDATE`,
        [id],
      );
      if (!v) throw new ApiError('NOT_FOUND', 404);
      if (publish) {
        if (v.status !== 'DRAFT') {
          if (v.status === 'PUBLISHED') {
            return kind === 'foods'
              ? this.enrichFoodVersionReturn(m, id, v)
              : v;
          }
          throw new ApiError('ALREADY_PUBLISHED', 409);
        }
        await this.validateReferences(m, v.content, kind);
        if (kind === 'foods')
          await query(
            m,
            `UPDATE food_reference_items SET name=$2,description=NULL WHERE id=$1`,
            [id, foodDisplay(v.content.title).name],
          );
        const [published] = await query(
          m,
          `UPDATE ${versions} SET status='PUBLISHED',revision=revision+1 WHERE id=$1 RETURNING *`,
          [v.id],
        );
        return kind === 'foods'
          ? this.enrichFoodVersionReturn(m, id, published)
          : published;
      }
      if (kind === 'exercises') {
        // Exercises are unversioned in practice: edit in place so linked programs & trainees get updated videos/cues immediately.
        await this.validateReferences(m, content!, kind);
        return (
          await query(
            m,
            `UPDATE ${versions} SET content=$2,media_id=$3,status='PUBLISHED',revision=revision+1 WHERE id=$1 RETURNING *`,
            [v.id, content, content!.mediaId],
          )
        )[0];
      }
      // Foods are also edited in place (no draft or v2 sprawl) so exchange groups, meals, and trainees immediately reflect updates.
      const foodData = content as z.infer<typeof dto.food>;
      await this.validateReferences(m, content!, kind);
      const resolvedGroups =
        foodData.exchangeMembers !== undefined
          ? await this.resolveExchangeGroupVersions(
              m,
              foodData.exchangeMembers.map((entry) => entry.groupId),
            )
          : null;
      const orderedSlugs = (foodData.exchangeMembers ?? [])
        .map((entry) => resolvedGroups?.get(entry.groupId)?.slug)
        .filter((s): s is string => Boolean(s));
      const derivedCategory = this.deriveFoodCategory(
        foodData.category,
        orderedSlugs,
        foodData.exchangeMembers !== undefined
          ? null
          : ((item.category as string | null | undefined) ?? null),
      );
      await query(
        m,
        `UPDATE foods SET category=$2,dietary_tags=$3 WHERE id=$1`,
        [id, derivedCategory, foodData.dietaryTags ?? []],
      );
      await this.syncFoodAllergens(m, id, foodData.allergenCodes ?? []);
      await query(
        m,
        `UPDATE food_reference_items SET name=$2,description=NULL WHERE id=$1`,
        [id, foodDisplay(foodData.title).name],
      );
      const storedContent = this.extractStoredFoodContent({
        ...content!,
        category: derivedCategory,
      });
      const [updated] = await query(
        m,
        `UPDATE ${versions} SET content=$2,media_id=NULL,status='PUBLISHED',revision=revision+1 WHERE id=$1 RETURNING *`,
        [v.id, storedContent],
      );
      if (foodData.exchangeMembers !== undefined) {
        await this.syncFoodExchangeMemberships(
          m,
          v.id as string,
          foodData.exchangeMembers,
          resolvedGroups ?? undefined,
        );
      }
      return this.enrichFoodVersionReturn(m, id, updated);
    });
  }
  async archive(kind: Kind, id: string) {
    return this.db.transaction(async (m) => {
      const [items, versions, fk] = tables[kind];
      const [item] = await query(
        m,
        `SELECT * FROM ${items} WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!item) throw new ApiError('NOT_FOUND', 404);
      const visibleVersions = await query(
        m,
        `SELECT id, version, status FROM ${versions} WHERE ${fk}=$1 AND deleted_at IS NULL ORDER BY version DESC FOR UPDATE`,
        [id],
      );
      const enriched = await enrichLibraryVersions(
        m,
        kind === 'exercises' ? 'exercise' : 'food',
        Boolean(item.archived),
        visibleVersions,
      );
      const blocking = enriched.find(
        (row) => row.active_enrollment_count > 0 || row.referenced_by_count > 0,
      );
      if (blocking) {
        const label = kind === 'exercises' ? 'exercise' : 'food';
        const msg =
          blocking.active_enrollment_count > 0
            ? `This ${label} has ${blocking.active_enrollment_count} active trainee enrollment(s) and cannot be archived.`
            : `This ${label} is still referenced by ${blocking.referenced_by_count} active item(s) and cannot be archived.`;
        throw new ApiError('CONTENT_VERSION_IN_USE', 409, msg, {
          blockReason: blocking.block_reason,
          activeEnrollments: blocking.active_enrollment_count,
          referencedByCount: blocking.referenced_by_count,
          referencedBy: blocking.referenced_by,
          earliestDeletableOn: blocking.earliest_deletable_on,
          daysRemaining: blocking.days_remaining,
        });
      }
      await query(m, `UPDATE ${items} SET archived=true WHERE id=$1`, [id]);
      return { id, archived: true };
    });
  }

  async deleteVersion(kind: Kind, id: string, versionId: string) {
    return this.db.transaction(async (m) => {
      const [items, versions, fk] = tables[kind];
      const [item] = await query(
        m,
        `SELECT * FROM ${items} WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!item) throw new ApiError('NOT_FOUND', 404);
      const visibleVersions = await query(
        m,
        `SELECT id, version, status FROM ${versions} WHERE ${fk}=$1 AND deleted_at IS NULL ORDER BY version DESC FOR UPDATE`,
        [id],
      );
      const target = visibleVersions.find((row) => row.id === versionId);
      if (!target) throw new ApiError('NOT_FOUND', 404);

      const enriched = await enrichLibraryVersions(
        m,
        kind === 'exercises' ? 'exercise' : 'food',
        Boolean(item.archived),
        visibleVersions,
      );
      const meta = enriched.find((row) => row.id === versionId)!;

      if (meta.block_reason === 'REQUIRES_ARCHIVE') {
        throw new ApiError(
          'CONTENT_MUST_BE_ARCHIVED',
          409,
          'Archive this published item before deleting its active published version.',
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
            ? `This version has ${meta.active_enrollment_count} active trainee enrollment(s). Latest ends on ${meta.latest_enrollment_ends_on ?? 'unknown'} (${meta.days_remaining ?? 0} day(s) remaining).`
            : `This version is still referenced by ${meta.referenced_by_count} active item(s).`;
        throw new ApiError('CONTENT_VERSION_IN_USE', 409, msg, details);
      }

      await query(m, `SET LOCAL motion.allow_content_delete = 'on'`);
      if (meta.deletion_mode === 'SOFT') {
        await query(
          m,
          `UPDATE ${versions} SET deleted_at = now() WHERE id = $1`,
          [versionId],
        );
      } else {
        if (kind === 'foods') {
          await query(
            m,
            `DELETE FROM food_ingredients WHERE food_version_id = $1`,
            [versionId],
          );
        }
        await query(m, `DELETE FROM ${versions} WHERE id = $1`, [versionId]);
      }

      const [remainingVisible] = await query(
        m,
        `SELECT count(*)::int AS count FROM ${versions} WHERE ${fk}=$1 AND deleted_at IS NULL`,
        [id],
      );
      const remainingVersions = Number(remainingVisible?.count ?? 0);
      let deletedItem = false;
      let effectiveDeletionMode: 'HARD' | 'SOFT' = meta.deletion_mode;
      if (remainingVersions === 0) {
        const [remainingTotal] = await query(
          m,
          `SELECT count(*)::int AS count FROM ${versions} WHERE ${fk}=$1`,
          [id],
        );
        const hasTotal = Number(remainingTotal?.count ?? 0) > 0;
        let blockedByUserPref = false;
        if (!hasTotal && kind === 'foods') {
          await query(
            m,
            `SELECT id FROM food_reference_items WHERE id=$1 FOR UPDATE`,
            [id],
          );
          const [pref] = await query(
            m,
            `SELECT EXISTS(SELECT 1 FROM user_disliked_foods WHERE food_id=$1) AS used`,
            [id],
          );
          blockedByUserPref = Boolean(pref?.used);
        }
        if (!hasTotal && !blockedByUserPref) {
          await query(m, `DELETE FROM ${items} WHERE id=$1`, [id]);
          if (kind === 'foods') {
            await query(m, `DELETE FROM food_reference_items WHERE id=$1`, [
              id,
            ]);
          }
        } else {
          await query(
            m,
            `UPDATE ${items} SET deleted_at = now(), archived = true WHERE id=$1`,
            [id],
          );
          effectiveDeletionMode = 'SOFT';
        }
        deletedItem = true;
      } else if (kind === 'foods' && target.status === 'PUBLISHED') {
        const [latestPub] = await query(
          m,
          `SELECT content FROM food_versions WHERE food_id=$1 AND deleted_at IS NULL AND status='PUBLISHED' ORDER BY version DESC LIMIT 1`,
          [id],
        );
        if (latestPub?.content) {
          await query(
            m,
            `UPDATE food_reference_items SET name=$2,description=NULL WHERE id=$1`,
            [id, foodDisplay(latestPub.content.title).name],
          );
        }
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
  async ingredientList(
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
      conditions.push(`i.id = ANY($${params.length}::uuid[])`);
    }
    if (filters.status === 'ARCHIVED') {
      conditions.push('i.archived');
    } else if (filters.includeArchived !== true) {
      conditions.push('NOT i.archived');
    }
    if (filters.search) {
      params.push(`%${escapeLike(filters.search)}%`);
      conditions.push(
        `(i.title ILIKE $${params.length} ESCAPE '\\' OR i.slug ILIKE $${params.length} ESCAPE '\\')`,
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
        `SELECT i.*,
                (SELECT description FROM food_reference_items WHERE id=i.id) AS description,
                ARRAY(SELECT allergen_code FROM ingredient_allergens WHERE ingredient_id=i.id ORDER BY allergen_code) AS allergen_codes,
                ARRAY(
                  SELECT a.label
                  FROM ingredient_allergens ia
                  JOIN allergens a ON a.code = ia.allergen_code
                  WHERE ia.ingredient_id = i.id
                  ORDER BY a.display_order ASC, a.code ASC
                ) AS allergen_labels
         FROM ingredients i ${whereClause} ORDER BY i.slug LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
        [...params, limit, offset],
      ),
      query(
        this.db,
        `SELECT count(*)::integer AS total FROM ingredients i ${whereClause}`,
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
  async saveIngredient(
    data: z.infer<typeof dto.ingredient>,
    slug?: string,
    id?: string,
  ) {
    return this.db.transaction(async (m) => {
      const codes = [...new Set(data.allergenCodes)];
      const known = codes.length
        ? await query(
            m,
            `SELECT code FROM allergens WHERE active AND code=ANY($1::text[]) FOR SHARE`,
            [codes],
          )
        : [];
      const knownCodes = new Set(
        known.map((row: { code: string }) => row.code),
      );
      const unknown = codes.find((code) => !knownCodes.has(code));
      if (unknown)
        throw new ApiError(
          'ALLERGEN_CODE_NOT_FOUND',
          422,
          `Allergen value "${unknown}" is unavailable or inactive. Fetch GET /references/allergens for currently available values.`,
          { allergen_code: unknown },
        );
      const verificationStatus = 'VERIFIED';
      if (id) {
        const [row] = await query(
          m,
          `SELECT * FROM ingredients WHERE id=$1 FOR UPDATE`,
          [id],
        );
        if (!row) throw new ApiError('NOT_FOUND', 404);
        if (row.archived) throw new ApiError('CONTENT_ARCHIVED', 409);
        await query(
          m,
          `UPDATE ingredients SET title=$2,dietary_tags=$3,verification_status=$4,metadata_version=metadata_version+1 WHERE id=$1`,
          [id, data.title, data.dietaryTags, verificationStatus],
        );
        await query(
          m,
          `UPDATE food_reference_items SET name=$2,description=CASE WHEN $4::boolean THEN $3::text ELSE description END WHERE id=$1`,
          [
            id,
            foodDisplay(data.title).name,
            data.description ?? null,
            data.description !== undefined,
          ],
        );
      } else {
        id = randomUUID();
        const display = foodDisplay(data.title, data.description);
        await query(
          m,
          `INSERT INTO food_reference_items(id,name,kind,description) VALUES($1,$2,'INGREDIENT',$3)`,
          [id, display.name, display.description],
        );
        await query(
          m,
          `INSERT INTO ingredients(id,slug,title,dietary_tags,verification_status) VALUES($1,$2,$3,$4,$5)`,
          [id, slug, data.title, data.dietaryTags, verificationStatus],
        );
      }
      await query(
        m,
        `DELETE FROM ingredient_allergens WHERE ingredient_id=$1`,
        [id],
      );
      if (codes.length) {
        await query(
          m,
          `INSERT INTO ingredient_allergens(ingredient_id, allergen_code)
           SELECT $1, code FROM unnest($2::text[]) AS code`,
          [id, codes],
        );
      }
      return (
        await query(
          m,
          `SELECT i.*,(SELECT description FROM food_reference_items WHERE id=i.id) AS description FROM ingredients i WHERE id=$1`,
          [id],
        )
      )[0];
    });
  }
  async getIngredient(id: string) {
    const [row] = await query(
      this.db,
      `SELECT i.*,
              (SELECT description FROM food_reference_items WHERE id=i.id) AS description,
              ARRAY(SELECT allergen_code FROM ingredient_allergens WHERE ingredient_id=i.id ORDER BY allergen_code) AS allergen_codes,
              ARRAY(
                SELECT a.label
                FROM ingredient_allergens ia
                JOIN allergens a ON a.code = ia.allergen_code
                WHERE ia.ingredient_id = i.id
                ORDER BY a.display_order ASC, a.code ASC
              ) AS allergen_labels
       FROM ingredients i WHERE id=$1 AND NOT i.archived`,
      [id],
    );
    if (!row) throw new ApiError('NOT_FOUND', 404);
    return row;
  }
  async deleteIngredient(id: string) {
    return this.db.transaction(async (m) => {
      const [current] = await query(
        m,
        `SELECT * FROM ingredients WHERE id=$1 AND NOT archived FOR UPDATE`,
        [id],
      );
      if (!current) throw new ApiError('NOT_FOUND', 404);
      const [activeFoodRef] = await query(
        m,
        `SELECT count(DISTINCT fv.food_id)::integer AS count
         FROM food_ingredients fi
         JOIN food_versions fv ON fv.id = fi.food_version_id
         JOIN foods f ON f.id = fv.food_id
         WHERE fi.ingredient_id = $1 AND fv.deleted_at IS NULL AND f.deleted_at IS NULL`,
        [id],
      );
      if (Number(activeFoodRef?.count || 0) > 0) {
        throw new ApiError(
          'INGREDIENT_IN_USE',
          409,
          'This ingredient is currently used by one or more foods and cannot be deleted.',
          { foodsCount: Number(activeFoodRef.count) },
        );
      }
      const [anyFoodRef] = await query(
        m,
        `SELECT count(*)::integer AS count FROM food_ingredients WHERE ingredient_id=$1`,
        [id],
      );
      if (Number(anyFoodRef?.count || 0) > 0) {
        await query(
          m,
          `DELETE FROM ingredient_allergens WHERE ingredient_id=$1`,
          [id],
        );
        await query(m, `UPDATE ingredients SET archived=true WHERE id=$1`, [
          id,
        ]);
        return { id, deleted: true, deletionMode: 'SOFT' as const };
      }
      await query(
        m,
        `SELECT id FROM food_reference_items WHERE id=$1 FOR UPDATE`,
        [id],
      );
      await query(
        m,
        `DELETE FROM ingredient_allergens WHERE ingredient_id=$1`,
        [id],
      );
      await query(m, `DELETE FROM user_disliked_foods WHERE food_id=$1`, [id]);
      await query(m, `DELETE FROM ingredients WHERE id=$1`, [id]);
      await query(m, `DELETE FROM food_reference_items WHERE id=$1`, [id]);
      return { id, deleted: true, deletionMode: 'HARD' as const };
    });
  }
}

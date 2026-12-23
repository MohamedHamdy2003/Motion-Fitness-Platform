import { query } from '../../infrastructure/database/query';
import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { ApiError, escapeLike, parse, uuid } from '../../common/http';
import { FOOD_CATEGORIES } from '../content/food-categories';
import { MediaService } from '../media/media.service';
import { listQuery, TrainingWeekday } from './profile.dto';
import { minimumAge } from './profile.policy';
@Controller('references')
export class ReferenceController {
  constructor(
    @Inject(DataSource) private db: DataSource,
    @Inject(MediaService) private media: MediaService,
  ) {}
  @Get('body-areas') async bodyAreas() {
    return {
      items: await query(
        this.db,
        `SELECT code,label,parent_code,display_order FROM body_areas_injuries WHERE active ORDER BY display_order,code`,
      ),
    };
  }
  @Get('allergens') async allergens() {
    return {
      items: await query(
        this.db,
        `SELECT code,label,display_order FROM allergens WHERE active ORDER BY display_order,code`,
      ),
    };
  }
  @Get('roles') async roles() {
    return {
      items: await query(
        this.db,
        `SELECT code,label,display_order FROM roles WHERE active ORDER BY display_order,code`,
      ),
    };
  }
  @Get('genders') async genders() {
    return {
      items: await query(
        this.db,
        `SELECT code,label,display_order FROM genders WHERE active ORDER BY display_order,code`,
      ),
    };
  }
  @Get('primary-goals') async primaryGoals() {
    return {
      items: await query(
        this.db,
        `SELECT code,label,display_order FROM primary_goals WHERE active ORDER BY display_order,code`,
      ),
    };
  }
  @Get('fitness-levels') async fitnessLevels() {
    return {
      items: await query(
        this.db,
        `SELECT code,label,display_order FROM fitness_levels WHERE active ORDER BY display_order,code`,
      ),
    };
  }
  @Get('food-categories') async foodCategories() {
    const groups = await query(
      this.db,
      `SELECT g.id,
              g.slug,
              gv.title AS label,
              (
                SELECT count(DISTINCT f.id)::integer
                FROM food_exchange_members fem
                JOIN food_versions fv ON fv.id = fem.food_version_id AND fv.deleted_at IS NULL AND fv.status = 'PUBLISHED'
                JOIN foods f ON f.id = fv.food_id AND f.deleted_at IS NULL AND NOT f.archived
                WHERE fem.group_version_id = gv.id
                  AND fem.deleted_at IS NULL
              ) AS food_count
       FROM food_exchange_groups g
       JOIN LATERAL (
         SELECT id, title
         FROM food_exchange_group_versions
         WHERE group_id = g.id AND deleted_at IS NULL AND status = 'PUBLISHED'
         ORDER BY version DESC
         LIMIT 1
       ) gv ON true
       WHERE g.deleted_at IS NULL AND NOT g.archived
       ORDER BY gv.title ASC, g.slug ASC`,
    );
    if (groups.length > 0) {
      return {
        items: groups.map(
          (
            g: { id: string; slug: string; label: string; food_count: number },
            idx: number,
          ) => ({
            id: g.id,
            slug: g.slug,
            code: g.slug.toUpperCase().replace(/[^A-Z0-9]+/g, '_'),
            label: g.label,
            food_count: Number(g.food_count ?? 0),
            display_order: idx + 1,
          }),
        ),
      };
    }
    return {
      items: FOOD_CATEGORIES.map((c) => ({
        code: c.code,
        label: c.labelEn,
        label_ar: c.labelAr,
        display_order: c.displayOrder,
      })),
    };
  }
  @Get('foods') async foods(@Query() input: unknown) {
    const q = parse(
      listQuery.extend({
        search: z.string().max(100).default(''),
        category: z.string().trim().min(1).max(100).optional(),
        foodSectionId: uuid.optional(),
      }),
      input,
    );
    const term = q.search.trim();
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (term) {
      params.push(`%${escapeLike(term)}%`);
      conditions.push(
        `(r.name ILIKE $${params.length} ESCAPE '\\' OR COALESCE(r.description, '') ILIKE $${params.length} ESCAPE '\\')`,
      );
    }
    if (q.category) {
      params.push(q.category);
      conditions.push(`f.category = $${params.length}`);
    }
    if (q.foodSectionId) {
      params.push(q.foodSectionId);
      conditions.push(
        `EXISTS (
          SELECT 1
          FROM food_versions fv
          JOIN food_exchange_members fem ON fem.food_version_id = fv.id AND fem.deleted_at IS NULL
          JOIN food_exchange_group_versions gv ON gv.id = fem.group_version_id AND gv.deleted_at IS NULL AND gv.status = 'PUBLISHED'
          JOIN food_exchange_groups g ON g.id = gv.group_id AND g.deleted_at IS NULL AND NOT g.archived
          WHERE fv.food_id = f.id
            AND fv.deleted_at IS NULL
            AND fv.status = 'PUBLISHED'
            AND g.id = $${params.length}::uuid
            AND gv.id = (
              SELECT lv.id FROM food_exchange_group_versions lv
              WHERE lv.group_id = g.id AND lv.deleted_at IS NULL AND lv.status = 'PUBLISHED'
              ORDER BY lv.version DESC LIMIT 1
            )
        )`,
      );
    }
    const whereClause = conditions.length
      ? `WHERE ${conditions.join(' AND ')}`
      : '';
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;
    const [items, status] = await Promise.all([
      query(
        this.db,
        `SELECT r.id,r.name,r.kind,r.description,f.category
         FROM available_food_references r
         JOIN foods f ON f.id = r.id
         ${whereClause}
         ORDER BY r.name,r.id LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
        [...params, q.limit, q.offset],
      ),
      query(
        this.db,
        `SELECT EXISTS(SELECT 1 FROM foods f JOIN food_versions v ON v.food_id=f.id WHERE NOT f.archived AND f.deleted_at IS NULL AND v.deleted_at IS NULL AND v.status='PUBLISHED') AS seeded`,
      ),
    ]);
    return {
      items,
      limit: q.limit,
      offset: q.offset,
      contentStatus: status[0].seeded ? 'READY' : 'CATALOG_NOT_SEEDED',
    };
  }
  @Get('ingredients') async ingredients(@Query() input: unknown) {
    const q = parse(
      listQuery.extend({ search: z.string().max(100).default('') }),
      input,
    );
    const term = q.search.trim();
    const { items, total } = await this.db.transaction(
      'REPEATABLE READ',
      async (m) => {
        const baseWhere = `WHERE NOT f.archived AND f.deleted_at IS NULL AND v.status='PUBLISHED' AND v.deleted_at IS NULL${
          term
            ? ` AND (COALESCE(v.content->>'title', f.slug) ILIKE $1 ESCAPE '\\' OR f.slug ILIKE $1 ESCAPE '\\')`
            : ''
        }`;
        const rows = await query(
          m,
          `SELECT f.id,
                  f.slug,
                  COALESCE(v.content->>'title', f.slug) AS title,
                  NULL::text AS description,
                  f.category,
                  f.dietary_tags,
                  'VERIFIED'::text AS verification_status,
                  v.revision AS metadata_version,
                  ARRAY(SELECT allergen_code FROM food_allergens WHERE food_id=f.id ORDER BY allergen_code) AS allergen_codes
           FROM foods f
           JOIN LATERAL (
             SELECT content, status, deleted_at, revision
             FROM food_versions
             WHERE food_id=f.id AND deleted_at IS NULL
             ORDER BY version DESC LIMIT 1
           ) v ON true
           ${baseWhere}
           ORDER BY COALESCE(v.content->>'title', f.slug), f.id
           LIMIT $${term ? 2 : 1} OFFSET $${term ? 3 : 2}`,
          term
            ? [`%${escapeLike(term)}%`, q.limit, q.offset]
            : [q.limit, q.offset],
        );
        const count = await query(
          m,
          `SELECT count(*)::integer AS total
           FROM foods f
           JOIN LATERAL (
             SELECT content, status, deleted_at
             FROM food_versions
             WHERE food_id=f.id AND deleted_at IS NULL
             ORDER BY version DESC LIMIT 1
           ) v ON true
           ${baseWhere}`,
          term ? [`%${escapeLike(term)}%`] : [],
        );
        return { items: rows, total: count[0].total };
      },
    );
    return { items, total, limit: q.limit, offset: q.offset };
  }
  @Get('ingredients/:id') async ingredient(@Param('id') input: string) {
    const id = parse(uuid, input);
    const [foodItem] = await query(
      this.db,
      `SELECT f.id,
              f.slug,
              COALESCE(v.content->>'title', f.slug) AS title,
              NULL::text AS description,
              f.category,
              f.dietary_tags,
              'VERIFIED'::text AS verification_status,
              v.revision AS metadata_version,
              ARRAY(SELECT allergen_code FROM food_allergens WHERE food_id=f.id ORDER BY allergen_code) AS allergen_codes
       FROM foods f
       JOIN LATERAL (
         SELECT content, status, deleted_at, revision
         FROM food_versions
         WHERE food_id=f.id AND deleted_at IS NULL
         ORDER BY version DESC LIMIT 1
       ) v ON true
       WHERE f.id=$1 AND NOT f.archived AND f.deleted_at IS NULL AND v.status='PUBLISHED'`,
      [id],
    );
    if (foodItem) return { item: foodItem };
    const [legacyItem] = await query(
      this.db,
      `SELECT i.id,i.slug,i.title,(SELECT description FROM food_reference_items WHERE id=i.id) AS description,i.dietary_tags,i.verification_status,i.metadata_version,ARRAY(SELECT allergen_code FROM ingredient_allergens WHERE ingredient_id=i.id ORDER BY allergen_code) AS allergen_codes FROM ingredients i WHERE i.id=$1 AND NOT i.archived`,
      [id],
    );
    if (!legacyItem) throw new ApiError('NOT_FOUND', 404);
    return { item: legacyItem };
  }
  @Get('meal-sections') async mealSections() {
    return {
      items: await query(
        this.db,
        `SELECT s.id,s.slug,s.title
         FROM meal_sections s
         WHERE NOT s.archived
           AND EXISTS (
             SELECT 1
             FROM meals m
             JOIN LATERAL (
               SELECT * FROM meal_versions
               WHERE meal_id=m.id AND deleted_at IS NULL AND status='PUBLISHED'
               ORDER BY version DESC LIMIT 1
             ) v ON true
             WHERE NOT m.archived
               AND m.deleted_at IS NULL
               AND v.section_id=s.id
               AND v.availability_status='AVAILABLE'
               AND EXISTS (SELECT 1 FROM meal_items mi WHERE mi.meal_version_id=v.id)
               AND NOT EXISTS (
                 SELECT 1 FROM meal_items mi
                 JOIN food_exchange_members mem ON mem.id=mi.default_exchange_member_id
                 JOIN food_exchange_group_versions gv ON gv.id=mem.group_version_id
                 JOIN food_exchange_groups g ON g.id=gv.group_id
                 JOIN food_versions fv ON fv.id=mem.food_version_id
                 JOIN foods f ON f.id=fv.food_id
                 WHERE mi.meal_version_id=v.id
                   AND (gv.deleted_at IS NOT NULL OR gv.status<>'PUBLISHED' OR g.archived OR g.deleted_at IS NOT NULL OR fv.deleted_at IS NOT NULL OR fv.status<>'PUBLISHED' OR f.archived OR f.deleted_at IS NOT NULL)
               )
           )
         ORDER BY CASE s.slug WHEN 'breakfast' THEN 1 WHEN 'lunch' THEN 2 WHEN 'dinner' THEN 3 WHEN 'snack' THEN 4 WHEN 'pre-workout' THEN 5 WHEN 'post-workout' THEN 6 ELSE 99 END, s.slug`,
      ),
    };
  }
  @Get('meals') async meals(@Query() input: unknown) {
    const q = parse(listQuery, input);
    const rows = await query(
      this.db,
      `SELECT m.id,m.slug,v.id AS version_id,v.version,v.section_id,s.slug AS section_slug,v.title,
              v.preparation_steps,v.media_id,ma.storage_key AS media_storage_key
       FROM meals m
       JOIN LATERAL (
         SELECT * FROM meal_versions
         WHERE meal_id=m.id AND deleted_at IS NULL AND status='PUBLISHED'
         ORDER BY version DESC LIMIT 1
       ) v ON true
       LEFT JOIN media_assets ma ON ma.id=v.media_id AND ma.status='READY' AND NOT ma.library_archived
       JOIN meal_sections s ON s.id=v.section_id
       WHERE NOT m.archived
         AND m.deleted_at IS NULL
         AND NOT s.archived
         AND v.availability_status='AVAILABLE'
         AND EXISTS (SELECT 1 FROM meal_items mi WHERE mi.meal_version_id=v.id)
         AND NOT EXISTS (
           SELECT 1 FROM meal_items mi
           JOIN food_exchange_members mem ON mem.id=mi.default_exchange_member_id
           JOIN food_exchange_group_versions gv ON gv.id=mem.group_version_id
           JOIN food_exchange_groups g ON g.id=gv.group_id
           JOIN food_versions fv ON fv.id=mem.food_version_id
           JOIN foods f ON f.id=fv.food_id
           WHERE mi.meal_version_id=v.id
             AND (gv.deleted_at IS NOT NULL OR gv.status<>'PUBLISHED' OR g.archived OR g.deleted_at IS NOT NULL OR fv.deleted_at IS NOT NULL OR fv.status<>'PUBLISHED' OR f.archived OR f.deleted_at IS NOT NULL)
         )
       ORDER BY v.title,m.slug LIMIT $1 OFFSET $2`,
      [q.limit, q.offset],
    );
    const items = await Promise.all(
      rows.map(
        async ({ media_storage_key, ...rest }: Record<string, unknown>) => ({
          ...rest,
          preparation_steps: Array.isArray(rest.preparation_steps)
            ? rest.preparation_steps
            : [],
          image_url: media_storage_key
            ? await this.media.tryPresignReadyKey(String(media_storage_key))
            : null,
        }),
      ),
    );
    return { items, limit: q.limit, offset: q.offset };
  }
  @Get('meals/:id') async meal(@Param('id') input: string) {
    const id = parse(uuid, input);
    const result = await this.db.transaction('REPEATABLE READ', async (m) => {
      const [meal] = await query(
        m,
        `SELECT m.id,m.slug,v.id AS version_id,v.version,v.section_id,s.slug AS section_slug,v.title,
                v.preparation_steps,v.media_id,ma.storage_key AS media_storage_key
         FROM meals m
         JOIN LATERAL (
           SELECT * FROM meal_versions
           WHERE meal_id=m.id AND deleted_at IS NULL AND status='PUBLISHED'
           ORDER BY version DESC LIMIT 1
         ) v ON true
         LEFT JOIN media_assets ma ON ma.id=v.media_id AND ma.status='READY' AND NOT ma.library_archived
         JOIN meal_sections s ON s.id=v.section_id
         WHERE m.id=$1
           AND NOT m.archived
           AND m.deleted_at IS NULL
           AND NOT s.archived
           AND v.availability_status='AVAILABLE'
           AND EXISTS (SELECT 1 FROM meal_items mi WHERE mi.meal_version_id=v.id)
           AND NOT EXISTS (
             SELECT 1 FROM meal_items mi
             JOIN food_exchange_members mem ON mem.id=mi.default_exchange_member_id
             JOIN food_exchange_group_versions gv ON gv.id=mem.group_version_id
             JOIN food_exchange_groups g ON g.id=gv.group_id
             JOIN food_versions fv ON fv.id=mem.food_version_id
             JOIN foods f ON f.id=fv.food_id
             WHERE mi.meal_version_id=v.id
               AND (gv.deleted_at IS NOT NULL OR gv.status<>'PUBLISHED' OR g.archived OR g.deleted_at IS NOT NULL OR fv.deleted_at IS NOT NULL OR fv.status<>'PUBLISHED' OR f.archived OR f.deleted_at IS NOT NULL)
           )`,
        [id],
      );
      if (!meal) throw new ApiError('NOT_FOUND', 404);
      const items = await query(
        m,
        `SELECT i.position,i.exchange_units,member.id AS member_id,member.group_version_id,member.food_version_id,member.portion_g_per_unit,member.display_portion,f.content->>'title' AS food_title,food.category AS food_category,NULL::text AS food_description FROM meal_items i JOIN food_exchange_members member ON member.id=i.default_exchange_member_id JOIN food_exchange_group_versions group_version ON group_version.id=member.group_version_id AND group_version.deleted_at IS NULL AND group_version.status='PUBLISHED' JOIN food_exchange_groups group_identity ON group_identity.id=group_version.group_id AND NOT group_identity.archived AND group_identity.deleted_at IS NULL JOIN food_versions f ON f.id=member.food_version_id AND f.deleted_at IS NULL AND f.status='PUBLISHED' JOIN foods food ON food.id=f.food_id AND NOT food.archived AND food.deleted_at IS NULL WHERE i.meal_version_id=$1 ORDER BY i.position`,
        [meal.version_id],
      );
      return { meal, items };
    });
    const { media_storage_key, ...mealRest } = result.meal;
    const imageUrl = media_storage_key
      ? await this.media.tryPresignReadyKey(String(media_storage_key))
      : null;
    return {
      item: {
        ...mealRest,
        preparation_steps: Array.isArray(mealRest.preparation_steps)
          ? mealRest.preparation_steps
          : [],
        image_url: imageUrl,
        items: result.items,
      },
    };
  }
  @Get('onboarding') async options() {
    const [primary_goals, genderRows, fitness_levels] = await Promise.all([
      query(
        this.db,
        `SELECT code,label FROM primary_goals WHERE active ORDER BY display_order,code`,
      ),
      query(
        this.db,
        `SELECT code FROM genders WHERE active ORDER BY display_order,code`,
      ),
      query(
        this.db,
        `SELECT code,label FROM fitness_levels WHERE active ORDER BY display_order,code`,
      ),
    ]);
    return {
      primary_goals,
      genders: genderRows.map((row: { code: string }) => row.code),
      fitness_levels,
      training_days_per_week: Object.values(TrainingWeekday),
      training_days_per_week_count: [2, 3, 4, 5, 6],
      minimum_age: minimumAge,
      minimum_age_inclusive: false,
      policyStatus: 'CONFIGURED',
    };
  }
}

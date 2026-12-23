import { query } from '../../infrastructure/database/query';
import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { ApiError, escapeLike, parse, uuid } from '../../common/http';
import { listQuery, TrainingWeekday } from './profile.dto';
import { minimumAge } from './profile.policy';
@Controller('references')
export class ReferenceController {
  constructor(@Inject(DataSource) private db: DataSource) {}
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
  @Get('foods') async foods(@Query() input: unknown) {
    const q = parse(
      listQuery.extend({ search: z.string().max(100).default('') }),
      input,
    );
    const term = q.search.trim();
    const [items, status] = await Promise.all([
      term
        ? query(
            this.db,
            `SELECT id,name,kind,description FROM available_food_references WHERE (name ILIKE $1 ESCAPE '\\' OR description ILIKE $1 ESCAPE '\\') ORDER BY name,id LIMIT $2 OFFSET $3`,
            [`%${escapeLike(term)}%`, q.limit, q.offset],
          )
        : query(
            this.db,
            `SELECT id,name,kind,description FROM available_food_references ORDER BY name,id LIMIT $1 OFFSET $2`,
            [q.limit, q.offset],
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
        const rows = term
          ? await query(
              m,
              `SELECT i.id,i.slug,i.title,f.description,i.dietary_tags,i.verification_status,i.metadata_version,ARRAY(SELECT allergen_code FROM ingredient_allergens WHERE ingredient_id=i.id ORDER BY allergen_code) AS allergen_codes
                 FROM ingredients i
                 LEFT JOIN food_reference_items f ON f.id=i.id
                 WHERE NOT i.archived
                   AND (i.title ILIKE $1 ESCAPE '\\' OR i.slug ILIKE $1 ESCAPE '\\' OR COALESCE(f.description,'') ILIKE $1 ESCAPE '\\')
                 ORDER BY i.title,i.id LIMIT $2 OFFSET $3`,
              [`%${escapeLike(term)}%`, q.limit, q.offset],
            )
          : await query(
              m,
              `SELECT i.id,i.slug,i.title,f.description,i.dietary_tags,i.verification_status,i.metadata_version,ARRAY(SELECT allergen_code FROM ingredient_allergens WHERE ingredient_id=i.id ORDER BY allergen_code) AS allergen_codes
                 FROM ingredients i
                 LEFT JOIN food_reference_items f ON f.id=i.id
                 WHERE NOT i.archived
                 ORDER BY i.title,i.id LIMIT $1 OFFSET $2`,
              [q.limit, q.offset],
            );
        const count = term
          ? await query(
              m,
              `SELECT count(*)::integer AS total
                 FROM ingredients i
                 LEFT JOIN food_reference_items f ON f.id=i.id
                 WHERE NOT i.archived
                   AND (i.title ILIKE $1 ESCAPE '\\' OR i.slug ILIKE $1 ESCAPE '\\' OR COALESCE(f.description,'') ILIKE $1 ESCAPE '\\')`,
              [`%${escapeLike(term)}%`],
            )
          : await query(
              m,
              `SELECT count(*)::integer AS total FROM ingredients i WHERE NOT i.archived`,
            );
        return { items: rows, total: count[0].total };
      },
    );
    return { items, total, limit: q.limit, offset: q.offset };
  }
  @Get('ingredients/:id') async ingredient(@Param('id') input: string) {
    const id = parse(uuid, input);
    const [item] = await query(
      this.db,
      `SELECT i.id,i.slug,i.title,(SELECT description FROM food_reference_items WHERE id=i.id) AS description,i.dietary_tags,i.verification_status,i.metadata_version,ARRAY(SELECT allergen_code FROM ingredient_allergens WHERE ingredient_id=i.id ORDER BY allergen_code) AS allergen_codes FROM ingredients i WHERE i.id=$1 AND NOT i.archived`,
      [id],
    );
    if (!item) throw new ApiError('NOT_FOUND', 404);
    return { item };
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
    const items = await query(
      this.db,
      `SELECT m.id,m.slug,v.id AS version_id,v.version,v.section_id,s.slug AS section_slug,v.title
       FROM meals m
       JOIN LATERAL (
         SELECT * FROM meal_versions
         WHERE meal_id=m.id AND deleted_at IS NULL AND status='PUBLISHED'
         ORDER BY version DESC LIMIT 1
       ) v ON true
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
    return { items, limit: q.limit, offset: q.offset };
  }
  @Get('meals/:id') async meal(@Param('id') input: string) {
    const id = parse(uuid, input);
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const [meal] = await query(
        m,
        `SELECT m.id,m.slug,v.id AS version_id,v.version,v.section_id,s.slug AS section_slug,v.title
         FROM meals m
         JOIN LATERAL (
           SELECT * FROM meal_versions
           WHERE meal_id=m.id AND deleted_at IS NULL AND status='PUBLISHED'
           ORDER BY version DESC LIMIT 1
         ) v ON true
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
        `SELECT i.position,i.exchange_units,member.id AS member_id,member.group_version_id,member.food_version_id,member.portion_g_per_unit,member.display_portion,f.content->>'title' AS food_title,NULLIF(btrim(COALESCE(f.content->>'description', '')), '') AS food_description FROM meal_items i JOIN food_exchange_members member ON member.id=i.default_exchange_member_id JOIN food_exchange_group_versions group_version ON group_version.id=member.group_version_id AND group_version.deleted_at IS NULL AND group_version.status='PUBLISHED' JOIN food_exchange_groups group_identity ON group_identity.id=group_version.group_id AND NOT group_identity.archived AND group_identity.deleted_at IS NULL JOIN food_versions f ON f.id=member.food_version_id AND f.deleted_at IS NULL AND f.status='PUBLISHED' JOIN foods food ON food.id=f.food_id AND NOT food.archived AND food.deleted_at IS NULL WHERE i.meal_version_id=$1 ORDER BY i.position`,
        [meal.version_id],
      );
      return { item: { ...meal, items } };
    });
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

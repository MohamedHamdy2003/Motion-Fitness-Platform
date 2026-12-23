import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AuthGuard } from '../../common/auth.guard';
import { ApiError, parse, uuid } from '../../common/http';
import { query } from '../../infrastructure/database/query';
import { ContentGuard } from './content.guard';
import { z } from 'zod';

const tableSchema = z.enum([
  'roles',
  'genders',
  'primary-goals',
  'fitness-levels',
  'allergens',
  'body-areas-injuries',
]);
type LookupTable = z.infer<typeof tableSchema>;
const tables: Record<LookupTable, string> = {
  roles: 'roles',
  genders: 'genders',
  'primary-goals': 'primary_goals',
  'fitness-levels': 'fitness_levels',
  allergens: 'allergens',
  'body-areas-injuries': 'body_areas_injuries',
};
const code = z
  .string()
  .trim()
  .regex(/^[A-Z][A-Z0-9_]{1,49}$/);
const label = z.string().trim().min(1).max(100);
const displayOrder = z.number().int().min(0).max(100000);
const parentCode = code.nullable().optional();
const foodIdsSchema = z.array(uuid).max(500).optional();
const createValue = z
  .object({
    code,
    label,
    display_order: displayOrder,
    parent_code: parentCode,
    food_ids: foodIdsSchema,
  })
  .strict();
const updateValue = z
  .object({
    label: label.optional(),
    display_order: displayOrder.optional(),
    parent_code: parentCode,
    active: z.boolean().optional(),
    food_ids: foodIdsSchema,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

const ALLERGEN_WITH_FOODS_SELECT = `
  SELECT a.code,
         a.label,
         a.display_order,
         a.active,
         COALESCE(COUNT(f.id) FILTER (WHERE f.id IS NOT NULL AND NOT f.archived AND f.deleted_at IS NULL), 0)::integer AS food_count,
         COALESCE(
           ARRAY_AGG(f.id ORDER BY COALESCE(fv.content->>'title', f.slug), f.slug)
             FILTER (WHERE f.id IS NOT NULL AND NOT f.archived AND f.deleted_at IS NULL),
           '{}'::uuid[]
         ) AS food_ids,
         COALESCE(
           JSONB_AGG(
             JSONB_BUILD_OBJECT(
               'id', f.id,
               'slug', f.slug,
               'title', COALESCE(fv.content->>'title', f.slug),
               'category', f.category
             )
             ORDER BY COALESCE(fv.content->>'title', f.slug), f.slug
           ) FILTER (WHERE f.id IS NOT NULL AND NOT f.archived AND f.deleted_at IS NULL),
           '[]'::jsonb
         ) AS foods
  FROM allergens a
  LEFT JOIN food_allergens fa ON fa.allergen_code = a.code
  LEFT JOIN foods f ON f.id = fa.food_id AND NOT f.archived AND f.deleted_at IS NULL
  LEFT JOIN LATERAL (
    SELECT content
    FROM food_versions
    WHERE food_id = f.id AND deleted_at IS NULL
    ORDER BY version DESC
    LIMIT 1
  ) fv ON true
`;

@Controller('admin/lookups')
@UseGuards(AuthGuard, ContentGuard)
export class LookupAdminController {
  constructor(@Inject(DataSource) private db: DataSource) {}

  @Get(':table') async list(@Param('table') inputTable: string) {
    const table = parse(tableSchema, inputTable);
    if (table === 'allergens') {
      const items = await query(
        this.db,
        `${ALLERGEN_WITH_FOODS_SELECT}
         WHERE a.active
         GROUP BY a.code, a.label, a.display_order, a.active
         ORDER BY a.display_order, a.code`,
      );
      return { items };
    }
    const items = await query(
      this.db,
      `SELECT code, label, display_order${table === 'body-areas-injuries' ? ', parent_code' : ''}, active
       FROM ${tables[table]}
       ORDER BY display_order, code`,
    );
    return { items };
  }

  @Post(':table') async create(
    @Param('table') inputTable: string,
    @Body() body: unknown,
  ) {
    const table = parse(tableSchema, inputTable);
    if (table === 'roles')
      throw new ApiError(
        'LOOKUP_VALUE_PROTECTED',
        409,
        'Roles cannot be modified through admin lookup endpoints.',
      );
    const value = parse(createValue, body);
    this.assertParentField(table, value.parent_code);
    this.assertFoodIdsField(table, value.food_ids);
    return this.db.transaction(async (m) => {
      await query(m, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        `lookup:${table}`,
      ]);
      if (table === 'body-areas-injuries')
        await this.validateParent(m, value.parent_code, value.code);
      try {
        let result;
        if (table === 'allergens') {
          const [inactiveExisting] = await query(
            m,
            `SELECT code FROM allergens WHERE code=$1 AND NOT active FOR UPDATE`,
            [value.code],
          );
          if (inactiveExisting) {
            result = await query(
              m,
              `UPDATE allergens SET label=$2, display_order=$3, active=true WHERE code=$1 RETURNING code,label,display_order,active`,
              [value.code, value.label, value.display_order],
            );
          } else {
            result = await query(
              m,
              `INSERT INTO allergens(code,label,display_order) VALUES($1,$2,$3) RETURNING code,label,display_order,active`,
              [value.code, value.label, value.display_order],
            );
          }
          if (value.food_ids !== undefined) {
            await this.syncAllergenFoods(m, value.code, value.food_ids);
          }
          return this.loadAllergen(m, value.code);
        }
        result = await query(
          m,
          table === 'body-areas-injuries'
            ? `INSERT INTO ${tables[table]}(code,label,display_order,parent_code) VALUES($1,$2,$3,$4) RETURNING code,label,display_order,parent_code,active`
            : `INSERT INTO ${tables[table]}(code,label,display_order) VALUES($1,$2,$3) RETURNING code,label,display_order,active`,
          table === 'body-areas-injuries'
            ? [
                value.code,
                value.label,
                value.display_order,
                value.parent_code ?? null,
              ]
            : [value.code, value.label, value.display_order],
        );
        return result[0];
      } catch (error) {
        if (this.pgCode(error) === '23505') {
          const constraint =
            typeof error === 'object' && error && 'constraint' in error
              ? String((error as { constraint?: string }).constraint ?? '')
              : '';
          if (constraint.includes('display_order')) {
            throw new ApiError('LOOKUP_DISPLAY_ORDER_EXISTS', 409);
          }
          throw new ApiError('LOOKUP_VALUE_EXISTS', 409);
        }
        throw error;
      }
    });
  }

  @Patch(':table/:code') async update(
    @Param('table') inputTable: string,
    @Param('code') inputCode: string,
    @Body() body: unknown,
  ) {
    const table = parse(tableSchema, inputTable);
    if (table === 'roles')
      throw new ApiError(
        'LOOKUP_VALUE_PROTECTED',
        409,
        'Roles cannot be modified through admin lookup endpoints.',
      );
    const key = parse(code, inputCode);
    const value = parse(updateValue, body);
    if (table === 'allergens' && value.active !== undefined) {
      throw new ApiError(
        'INVALID_LOOKUP_FIELD',
        400,
        'Allergens are always active while present; use DELETE to remove an allergen.',
      );
    }
    if (value.active === false)
      throw new ApiError(
        'INVALID_LOOKUP_FIELD',
        400,
        'Use DELETE to deactivate a lookup value.',
      );
    this.assertParentField(table, value.parent_code);
    this.assertFoodIdsField(table, value.food_ids);
    return this.db.transaction(async (m) => {
      await query(m, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        `lookup:${table}`,
      ]);
      if (table === 'body-areas-injuries' && value.parent_code !== undefined) {
        await this.validateParent(m, value.parent_code, key);
      } else if (table === 'body-areas-injuries' && value.active === true) {
        const [existingRow] = await query(
          m,
          `SELECT parent_code FROM body_areas_injuries WHERE code=$1`,
          [key],
        );
        if (existingRow?.parent_code) {
          await this.validateParent(m, existingRow.parent_code, key);
        }
      }
      const fields: [string, unknown][] = [];
      if (value.label !== undefined) fields.push(['label', value.label]);
      if (value.display_order !== undefined)
        fields.push(['display_order', value.display_order]);
      if (table === 'body-areas-injuries' && value.parent_code !== undefined)
        fields.push(['parent_code', value.parent_code]);
      if (value.active === true) fields.push(['active', true]);

      let updatedRow: Record<string, unknown> | undefined;
      const activeWhere = table === 'allergens' ? ' AND active' : '';
      if (fields.length > 0) {
        try {
          const result = await query(
            m,
            `UPDATE ${tables[table]} SET ${fields.map(([name], index) => `${name}=$${index + 2}`).join(',')} WHERE code=$1${activeWhere} RETURNING code,label,display_order${table === 'body-areas-injuries' ? ',parent_code' : ''},active`,
            [key, ...fields.map(([, fieldValue]) => fieldValue)],
          );
          updatedRow = result[0];
        } catch (error) {
          if (this.pgCode(error) === '23505') {
            const constraint =
              typeof error === 'object' && error && 'constraint' in error
                ? String((error as { constraint?: string }).constraint ?? '')
                : '';
            if (constraint.includes('display_order')) {
              throw new ApiError('LOOKUP_DISPLAY_ORDER_EXISTS', 409);
            }
            throw new ApiError('LOOKUP_VALUE_EXISTS', 409);
          }
          throw error;
        }
      } else {
        const [existing] = await query(
          m,
          `SELECT code,label,display_order${table === 'body-areas-injuries' ? ',parent_code' : ''},active FROM ${tables[table]} WHERE code=$1${activeWhere} FOR UPDATE`,
          [key],
        );
        updatedRow = existing;
      }

      if (!updatedRow) throw new ApiError('NOT_FOUND', 404);

      if (table === 'allergens') {
        if (value.food_ids !== undefined) {
          await this.syncAllergenFoods(m, key, value.food_ids);
        }
        return this.loadAllergen(m, key);
      }
      return updatedRow;
    });
  }

  @Delete(':table/:code')
  @HttpCode(200)
  async remove(
    @Param('table') inputTable: string,
    @Param('code') inputCode: string,
  ) {
    const table = parse(tableSchema, inputTable);
    if (table === 'roles')
      throw new ApiError(
        'LOOKUP_VALUE_PROTECTED',
        409,
        'Roles cannot be modified through admin lookup endpoints.',
      );
    const key = parse(code, inputCode);
    return this.db.transaction(async (m) => {
      await query(m, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        `lookup:${table}`,
      ]);
      if (
        [
          'genders',
          'primary-goals',
          'fitness-levels',
          'allergens',
          'body-areas-injuries',
        ].includes(table)
      ) {
        const [count] = await query(
          m,
          `SELECT count(*)::integer AS active_count FROM ${tables[table]} WHERE active AND code<>$1`,
          [key],
        );
        if (count.active_count === 0)
          throw new ApiError('LOOKUP_LAST_ACTIVE_VALUE', 409);
      }
      if (table === 'body-areas-injuries') {
        const [child] = await query(
          m,
          `SELECT code FROM body_areas_injuries WHERE parent_code=$1 AND active LIMIT 1`,
          [key],
        );
        if (child)
          throw new ApiError(
            'LOOKUP_VALUE_IN_USE',
            409,
            'Move or deactivate this body area’s child areas first.',
          );
      }
      if (table === 'allergens') {
        const [existing] = await query(
          m,
          `SELECT code FROM allergens WHERE code=$1 FOR UPDATE`,
          [key],
        );
        if (!existing) throw new ApiError('NOT_FOUND', 404);
        const [userRef] = await query(
          m,
          `SELECT count(*)::integer AS count FROM user_allergies WHERE allergen_code=$1`,
          [key],
        );
        if (Number(userRef?.count || 0) > 0) {
          throw new ApiError(
            'LOOKUP_VALUE_IN_USE',
            409,
            'This allergen is currently used in trainee profiles and cannot be deleted.',
            { usersCount: Number(userRef.count), foodsCount: 0 },
          );
        }
        const [foodRef] = await query(
          m,
          `SELECT count(*)::integer AS count
           FROM food_allergens fa
           JOIN foods f ON f.id = fa.food_id
           WHERE fa.allergen_code=$1 AND NOT f.archived AND f.deleted_at IS NULL`,
          [key],
        );
        if (Number(foodRef?.count || 0) > 0) {
          throw new ApiError(
            'LOOKUP_VALUE_IN_USE',
            409,
            'This allergen is currently linked to foods. Unlink all foods first before deleting it.',
            { usersCount: 0, foodsCount: Number(foodRef.count) },
          );
        }
        await query(
          m,
          `DELETE FROM food_allergens fa
           USING foods f
           WHERE fa.food_id = f.id
             AND fa.allergen_code = $1
             AND (f.archived OR f.deleted_at IS NOT NULL)`,
          [key],
        );
        await query(
          m,
          `DELETE FROM ingredient_allergens WHERE allergen_code = $1`,
          [key],
        );
        const [removed] = await query(
          m,
          `DELETE FROM allergens WHERE code=$1 RETURNING code`,
          [key],
        );
        return { code: removed.code, deleted: true };
      }
      const result = await query(
        m,
        `UPDATE ${tables[table]} SET active=false WHERE code=$1 AND active RETURNING code,active`,
        [key],
      );
      if (!result.length) throw new ApiError('NOT_FOUND', 404);
      return { ...result[0], deleted: true };
    });
  }

  private assertParentField(
    table: LookupTable,
    value: string | null | undefined,
  ) {
    if (table !== 'body-areas-injuries' && value !== undefined)
      throw new ApiError(
        'INVALID_LOOKUP_FIELD',
        400,
        'parent_code is only supported for body-areas-injuries.',
      );
  }

  private assertFoodIdsField(table: LookupTable, value: string[] | undefined) {
    if (table !== 'allergens' && value !== undefined)
      throw new ApiError(
        'INVALID_LOOKUP_FIELD',
        400,
        'food_ids is only supported for allergens.',
      );
  }

  private async loadAllergen(m: EntityManager, allergenCode: string) {
    const [row] = await query(
      m,
      `${ALLERGEN_WITH_FOODS_SELECT}
       WHERE a.code = $1
       GROUP BY a.code, a.label, a.display_order, a.active`,
      [allergenCode],
    );
    return row;
  }

  private async syncAllergenFoods(
    m: EntityManager,
    allergenCode: string,
    rawIds: string[],
  ) {
    const desiredIds = [...new Set(rawIds)];
    if (desiredIds.length > 0) {
      const existingFoods = await query(
        m,
        `SELECT id FROM foods WHERE id = ANY($1::uuid[]) AND NOT archived AND deleted_at IS NULL FOR SHARE`,
        [desiredIds],
      );
      if (existingFoods.length !== desiredIds.length) {
        throw new ApiError(
          'FOOD_UNAVAILABLE',
          422,
          'One or more selected foods do not exist or are archived.',
        );
      }
    }

    const currentRows = await query(
      m,
      `SELECT fa.food_id
       FROM food_allergens fa
       JOIN foods f ON f.id = fa.food_id
       WHERE fa.allergen_code = $1 AND NOT f.archived AND f.deleted_at IS NULL`,
      [allergenCode],
    );
    const currentSet = new Set<string>(
      currentRows.map((row: { food_id: string }) => row.food_id),
    );
    const desiredSet = new Set<string>(desiredIds);

    const toRemove = [...currentSet].filter((id) => !desiredSet.has(id));
    const toAdd = desiredIds.filter((id) => !currentSet.has(id));

    if (toRemove.length > 0) {
      await query(
        m,
        `DELETE FROM food_allergens
         WHERE allergen_code = $1 AND food_id = ANY($2::uuid[])`,
        [allergenCode, toRemove],
      );
    }

    if (toAdd.length > 0) {
      await query(
        m,
        `INSERT INTO food_allergens(food_id, allergen_code)
         SELECT food_id, $2
         FROM unnest($1::uuid[]) AS food_id
         ON CONFLICT DO NOTHING`,
        [toAdd, allergenCode],
      );
    }
  }

  private async validateParent(
    db: DataSource | EntityManager,
    parent: string | null | undefined,
    child: string,
  ) {
    if (parent === child) throw new ApiError('INVALID_LOOKUP_PARENT', 422);
    if (parent) {
      const [row] = await query(
        db,
        `SELECT code FROM body_areas_injuries WHERE code=$1 AND active`,
        [parent],
      );
      if (!row) throw new ApiError('INVALID_LOOKUP_PARENT', 422);
      const [cycle] = await query(
        db,
        `WITH RECURSIVE descendants(code) AS (SELECT code FROM body_areas_injuries WHERE code=$1 UNION ALL SELECT child.code FROM body_areas_injuries child JOIN descendants parent_row ON child.parent_code=parent_row.code) SELECT EXISTS(SELECT 1 FROM descendants WHERE code=$2) AS invalid`,
        [child, parent],
      );
      if (cycle.invalid) throw new ApiError('INVALID_LOOKUP_PARENT', 422);
    }
  }

  private pgCode(error: unknown) {
    return typeof error === 'object' && error && 'code' in error
      ? (error as { code?: string }).code
      : undefined;
  }
}

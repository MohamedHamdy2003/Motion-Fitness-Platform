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
const ingredientIdsSchema = z.array(uuid).max(500).optional();
const createValue = z
  .object({
    code,
    label,
    display_order: displayOrder,
    parent_code: parentCode,
    ingredient_ids: ingredientIdsSchema,
  })
  .strict();
const updateValue = z
  .object({
    label: label.optional(),
    display_order: displayOrder.optional(),
    parent_code: parentCode,
    active: z.boolean().optional(),
    ingredient_ids: ingredientIdsSchema,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

const ALLERGEN_WITH_INGREDIENTS_SELECT = `
  SELECT a.code,
         a.label,
         a.display_order,
         a.active,
         COALESCE(COUNT(i.id) FILTER (WHERE NOT i.archived), 0)::integer AS ingredient_count,
         COALESCE(
           ARRAY_AGG(i.id ORDER BY i.title, i.slug) FILTER (WHERE i.id IS NOT NULL AND NOT i.archived),
           '{}'::uuid[]
         ) AS ingredient_ids,
         COALESCE(
           JSONB_AGG(
             JSONB_BUILD_OBJECT(
               'id', i.id,
               'slug', i.slug,
               'title', i.title,
               'verification_status', i.verification_status
             )
             ORDER BY i.title, i.slug
           ) FILTER (WHERE i.id IS NOT NULL AND NOT i.archived),
           '[]'::jsonb
         ) AS ingredients
  FROM allergens a
  LEFT JOIN ingredient_allergens ia ON ia.allergen_code = a.code
  LEFT JOIN ingredients i ON i.id = ia.ingredient_id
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
        `${ALLERGEN_WITH_INGREDIENTS_SELECT}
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
    this.assertIngredientIdsField(table, value.ingredient_ids);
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
          if (value.ingredient_ids !== undefined) {
            await this.syncAllergenIngredients(
              m,
              value.code,
              value.ingredient_ids,
            );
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
    this.assertIngredientIdsField(table, value.ingredient_ids);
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
        if (value.ingredient_ids !== undefined) {
          await this.syncAllergenIngredients(m, key, value.ingredient_ids);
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
            { usersCount: Number(userRef.count), ingredientsCount: 0 },
          );
        }
        const [ingRef] = await query(
          m,
          `SELECT count(*)::integer AS count
           FROM ingredient_allergens ia
           JOIN ingredients i ON i.id = ia.ingredient_id
           WHERE ia.allergen_code=$1 AND NOT i.archived`,
          [key],
        );
        if (Number(ingRef?.count || 0) > 0) {
          throw new ApiError(
            'LOOKUP_VALUE_IN_USE',
            409,
            'This allergen is currently linked to ingredients. Unlink all ingredients first before deleting it.',
            { usersCount: 0, ingredientsCount: Number(ingRef.count) },
          );
        }
        await query(
          m,
          `DELETE FROM ingredient_allergens ia
           USING ingredients i
           WHERE ia.ingredient_id = i.id
             AND ia.allergen_code = $1
             AND i.archived`,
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

  private assertIngredientIdsField(
    table: LookupTable,
    value: string[] | undefined,
  ) {
    if (table !== 'allergens' && value !== undefined)
      throw new ApiError(
        'INVALID_LOOKUP_FIELD',
        400,
        'ingredient_ids is only supported for allergens.',
      );
  }

  private async loadAllergen(m: EntityManager, allergenCode: string) {
    const [row] = await query(
      m,
      `${ALLERGEN_WITH_INGREDIENTS_SELECT}
       WHERE a.code = $1
       GROUP BY a.code, a.label, a.display_order, a.active`,
      [allergenCode],
    );
    return row;
  }

  private async syncAllergenIngredients(
    m: EntityManager,
    allergenCode: string,
    rawIds: string[],
  ) {
    const desiredIds = [...new Set(rawIds)];
    if (desiredIds.length > 0) {
      const existingIngredients = await query(
        m,
        `SELECT id FROM ingredients WHERE id = ANY($1::uuid[]) AND NOT archived FOR SHARE`,
        [desiredIds],
      );
      if (existingIngredients.length !== desiredIds.length) {
        throw new ApiError(
          'INGREDIENT_UNAVAILABLE',
          422,
          'One or more selected ingredients do not exist or are archived.',
        );
      }
    }

    const currentRows = await query(
      m,
      `SELECT ia.ingredient_id
       FROM ingredient_allergens ia
       JOIN ingredients i ON i.id = ia.ingredient_id
       WHERE ia.allergen_code = $1 AND NOT i.archived`,
      [allergenCode],
    );
    const currentSet = new Set<string>(
      currentRows.map((row: { ingredient_id: string }) => row.ingredient_id),
    );
    const desiredSet = new Set<string>(desiredIds);

    const toRemove = [...currentSet].filter((id) => !desiredSet.has(id));
    const toAdd = desiredIds.filter((id) => !currentSet.has(id));

    if (toRemove.length > 0) {
      await query(
        m,
        `DELETE FROM ingredient_allergens
         WHERE allergen_code = $1 AND ingredient_id = ANY($2::uuid[])`,
        [allergenCode, toRemove],
      );
    }

    if (toAdd.length > 0) {
      await query(
        m,
        `INSERT INTO ingredient_allergens(ingredient_id, allergen_code)
         SELECT ing_id, $2
         FROM unnest($1::uuid[]) AS ing_id
         ON CONFLICT DO NOTHING`,
        [toAdd, allergenCode],
      );
    }

    const affectedIds = [...toRemove, ...toAdd];
    if (affectedIds.length > 0) {
      await query(
        m,
        `UPDATE ingredients
         SET metadata_version = metadata_version + 1
         WHERE id = ANY($1::uuid[])`,
        [affectedIds],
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

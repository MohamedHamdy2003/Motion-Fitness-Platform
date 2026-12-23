import { foodDisplay } from '../../../modules/content/food-display';
import {
  CURATED_FOOD_CATALOG,
  CURATED_MEAL_PREPARATION_STEPS,
  inferFoodCategoryFromLegacy,
} from '../../../modules/content/food-categories';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import { parse, uuid } from '../../../common/http';
import * as dto from '../../../modules/content/content.dto';
import { ContentService } from '../../../modules/content/content.service';
import { query } from '../query';
const seedText = z.string().trim().min(1).max(4000);
const seedNutrient = z.number().min(0).max(10000).nullable();
const seedFoodContent = z
  .object({
    title: seedText,
    category: dto.foodCategory.optional(),
    description: seedText.optional(),
    preparation: seedText.optional(),
    preparationState: z.enum(['RAW', 'COOKED', 'READY_TO_EAT']).optional(),
    prepMinutes: z.number().int().min(0).max(10080).optional(),
    energyKcal100g: seedNutrient,
    proteinG100g: seedNutrient,
    carbohydrateG100g: seedNutrient,
    fatG100g: seedNutrient,
    fiberG100g: seedNutrient,
    nutrientSource: z
      .object({ title: seedText, reference: seedText, licenseNotes: seedText })
      .strict(),
    mediaId: uuid.nullable().optional(),
    allergenCodes: z.array(z.string().trim().toUpperCase()).max(100).optional(),
    dietaryTags: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
    ingredients: z
      .array(
        z
          .object({
            ingredientId: uuid,
            quantityG: z.number().positive().max(100000),
          })
          .strict(),
      )
      .max(100)
      .optional(),
  })
  .strict();
const dataset = z
  .object({
    datasetId: dto.slug,
    version: z.number().int().positive(),
    ingredients: z.array(
      z.object({ id: uuid, slug: dto.slug, content: dto.ingredient }).strict(),
    ),
    exercises: z.array(
      z.object({ id: uuid, slug: dto.slug, content: dto.exercise }).strict(),
    ),
    foods: z.array(
      z.object({ id: uuid, slug: dto.slug, content: seedFoodContent }).strict(),
    ),
    foodSections: z
      .array(
        z
          .object({
            id: uuid,
            slug: dto.slug,
            title: z.string().trim().min(1),
            members: z
              .array(
                z
                  .object({
                    foodId: uuid,
                    portionGPerUnit: z.number().positive(),
                    displayPortion: z.string().trim().min(1),
                  })
                  .strict(),
              )
              .min(1),
          })
          .strict(),
      )
      .default([]),
    mealSections: z
      .array(
        z
          .object({ id: uuid, slug: dto.slug, title: z.string().trim().min(1) })
          .strict(),
      )
      .default([]),
    meals: z
      .array(
        z
          .object({
            id: uuid,
            slug: dto.slug,
            sectionId: uuid,
            title: z.string().trim().min(1),
            items: z
              .array(
                z
                  .object({
                    foodSlug: dto.slug,
                    foodSectionSlug: dto.slug,
                    exchangeUnits: z.number().positive(),
                    position: z.number().int().nonnegative(),
                  })
                  .strict(),
              )
              .min(1),
          })
          .strict(),
      )
      .default([]),
  })
  .strict();
function stableUuid(value: string) {
  const hex = createHash('sha256').update(value).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
export async function importLibrary(db: DataSource, path: string) {
  const raw = readFileSync(path, 'utf8');
  const data = parse(dataset, JSON.parse(raw));
  const digest = createHash('sha256').update(raw).digest('hex');
  const service = new ContentService(db);
  return db.transaction(async (m) => {
    await query(m, `SELECT pg_advisory_xact_lock(1793448000)`);
    const [existing] = await query(
      m,
      `SELECT digest FROM content_seed_imports WHERE dataset_id=$1 AND version=$2`,
      [data.datasetId, data.version],
    );
    if (existing) {
      if (existing.digest !== digest)
        throw Error('Seed version already exists with different content');
      return;
    }
    for (const item of data.ingredients) {
      const c = item.content;
      const codes = [...new Set(c.allergenCodes)];
      if (
        (
          await query(
            m,
            `SELECT code FROM allergens WHERE active AND code=ANY($1::text[])`,
            [codes],
          )
        ).length !== codes.length
      )
        throw Error('Unknown allergen');
      await query(
        m,
        `INSERT INTO food_reference_items(id,name,kind,description) VALUES($1,$2,'INGREDIENT',NULL)`,
        [item.id, foodDisplay(c.title).name],
      );
      await query(
        m,
        `INSERT INTO ingredients(id,slug,title,dietary_tags,verification_status) VALUES($1,$2,$3,$4,'VERIFIED')`,
        [item.id, item.slug, c.title, c.dietaryTags],
      );
      for (const code of codes)
        await query(m, `INSERT INTO ingredient_allergens VALUES($1,$2)`, [
          item.id,
          code,
        ]);
    }
    const ingredientById = new Map(
      data.ingredients.map((item) => [item.id, item.content]),
    );
    for (const item of data.exercises) {
      await query(m, `INSERT INTO exercises(id,slug) VALUES($1,$2)`, [
        item.id,
        item.slug,
      ]);
      await service.insertVersion(m, 'exercises', item.id, 1, item.content, {
        publish: true,
      });
    }
    for (const item of data.foods) {
      const curated = CURATED_FOOD_CATALOG[item.slug];
      const linkedIngredients = (item.content.ingredients ?? [])
        .map((ref) => ingredientById.get(ref.ingredientId))
        .filter((ing): ing is z.infer<typeof dto.ingredient> => Boolean(ing));
      const allergenCodes = [
        ...new Set([
          ...(item.content.allergenCodes ?? []),
          ...linkedIngredients.flatMap((ing) => ing.allergenCodes),
        ]),
      ];
      const dietaryTags = [
        ...new Set([
          ...(item.content.dietaryTags ?? []),
          ...linkedIngredients.flatMap((ing) => ing.dietaryTags),
        ]),
      ];
      const category =
        item.content.category ??
        curated?.category ??
        inferFoodCategoryFromLegacy({
          slug: item.slug,
          title: item.content.title,
          dietaryTags,
          proteinG100g: item.content.proteinG100g,
          carbohydrateG100g: item.content.carbohydrateG100g,
          fatG100g: item.content.fatG100g,
        });
      const cleanTitle = curated?.title ?? foodDisplay(item.content.title).name;
      const normalizedContent: z.infer<typeof dto.food> = {
        title: cleanTitle,
        category,
        energyKcal100g: item.content.energyKcal100g,
        proteinG100g: item.content.proteinG100g,
        carbohydrateG100g: item.content.carbohydrateG100g,
        fatG100g: item.content.fatG100g,
        fiberG100g: item.content.fiberG100g,
        nutrientSource: item.content.nutrientSource,
        allergenCodes,
        dietaryTags,
      };
      await query(
        m,
        `INSERT INTO food_reference_items(id,name,kind,description) VALUES($1,$2,'FOOD',NULL)`,
        [item.id, cleanTitle],
      );
      await query(
        m,
        `INSERT INTO foods(id,slug,category,dietary_tags) VALUES($1,$2,$3,$4)`,
        [item.id, item.slug, category, dietaryTags],
      );
      if (allergenCodes.length) {
        await query(
          m,
          `INSERT INTO food_allergens(food_id, allergen_code)
           SELECT $1, code FROM unnest($2::text[]) AS code
           ON CONFLICT DO NOTHING`,
          [item.id, allergenCodes],
        );
      }
      await service.insertVersion(m, 'foods', item.id, 1, normalizedContent, {
        publish: true,
      });
    }
    const memberIds = new Map<string, string>();
    for (const section of data.foodSections) {
      const groupVersionId = stableUuid(
        `${data.datasetId}:${data.version}:food-section:${section.slug}`,
      );
      await query(
        m,
        `INSERT INTO food_exchange_groups(id,slug) VALUES($1,$2)`,
        [section.id, section.slug],
      );
      await query(
        m,
        `INSERT INTO food_exchange_group_versions(id,group_id,version,title) VALUES($1,$2,1,$3)`,
        [groupVersionId, section.id, section.title],
      );
      for (const member of section.members) {
        const [foodVersion] = await query(
          m,
          `SELECT id FROM food_versions WHERE food_id=$1 AND version=1 AND deleted_at IS NULL`,
          [member.foodId],
        );
        if (!foodVersion) throw Error(`Unknown seeded food ${member.foodId}`);
        const memberId = stableUuid(
          `${data.datasetId}:${data.version}:member:${section.slug}:${member.foodId}`,
        );
        await query(
          m,
          `INSERT INTO food_exchange_members(id,group_version_id,food_version_id,portion_g_per_unit,display_portion) VALUES($1,$2,$3,$4,$5)`,
          [
            memberId,
            groupVersionId,
            foodVersion.id,
            member.portionGPerUnit,
            member.displayPortion,
          ],
        );
        memberIds.set(`${member.foodId}:${section.slug}`, memberId);
      }
      await query(
        m,
        `UPDATE food_exchange_group_versions SET status='PUBLISHED' WHERE id=$1`,
        [groupVersionId],
      );
    }
    for (const section of data.mealSections)
      await query(
        m,
        `INSERT INTO meal_sections(id,slug,title) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,
        [section.id, section.slug, section.title],
      );
    for (const meal of data.meals) {
      const [foodSection] = await query(
        m,
        `INSERT INTO meals(id,slug) VALUES($1,$2) RETURNING id`,
        [meal.id, meal.slug],
      );
      const versionId = stableUuid(
        `${data.datasetId}:${data.version}:meal:${meal.slug}`,
      );
      const prepSteps = [...(CURATED_MEAL_PREPARATION_STEPS[meal.slug] ?? [])];
      await query(
        m,
        `INSERT INTO meal_versions(id,meal_id,version,section_id,title,preparation_steps) VALUES($1,$2,1,$3,$4,$5)`,
        [versionId, foodSection.id, meal.sectionId, meal.title, prepSteps],
      );
      for (const item of meal.items) {
        const [food] = await query(
          m,
          `SELECT id FROM foods WHERE slug=$1 AND deleted_at IS NULL`,
          [item.foodSlug],
        );
        const memberId = food
          ? memberIds.get(`${food.id}:${item.foodSectionSlug}`)
          : undefined;
        if (!memberId)
          throw Error(`No seeded section membership for food ${item.foodSlug}`);
        await query(
          m,
          `INSERT INTO meal_items(meal_version_id,default_exchange_member_id,exchange_units,position) VALUES($1,$2,$3,$4)`,
          [versionId, memberId, item.exchangeUnits, item.position],
        );
      }
      await query(
        m,
        `UPDATE meal_versions SET status='PUBLISHED' WHERE id=$1`,
        [versionId],
      );
    }
    await query(m, `INSERT INTO content_seed_imports VALUES($1,$2,$3)`, [
      data.datasetId,
      data.version,
      digest,
    ]);
  });
}

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CURATED_ADDITIONAL_FOODS,
  CURATED_ADDITIONAL_MEALS,
} from '../../src/infrastructure/database/seeds/curated-catalog-expansion';
import {
  CURATED_FOOD_CATALOG,
  CURATED_MEAL_PREPARATION_STEPS,
  FOOD_CATEGORIES,
  FOOD_CATEGORY_CODES,
  FOOD_CATEGORY_SET,
  inferFoodCategoryFromLegacy,
} from '../../src/modules/content/food-categories';
import {
  DAIRY_EXCHANGE_FOOD_SLUGS,
  FRUIT_EXCHANGE_FOOD_SLUGS,
  resolveCanonicalExchangeGroupSlug,
  SIX_CANONICAL_FOOD_EXCHANGE_GROUPS,
} from '../../src/modules/content/food-exchange-groups';
import { EXTRA_SEEDED_MEALS } from '../../src/modules/content/meal-sections';

describe('canonical food categories and curated nutrition catalog', () => {
  it('defines 8 unique evidence-based food categories with Arabic and English labels', () => {
    expect(FOOD_CATEGORIES).toHaveLength(8);
    expect(new Set(FOOD_CATEGORIES.map((c) => c.code)).size).toBe(8);
    expect(FOOD_CATEGORIES.map((c) => c.code)).toEqual([
      ...FOOD_CATEGORY_CODES,
    ]);
    for (let i = 0; i < FOOD_CATEGORIES.length; i++) {
      expect(FOOD_CATEGORIES[i].displayOrder).toBe(i + 1);
      expect(FOOD_CATEGORIES[i].labelEn.trim().length).toBeGreaterThan(0);
      expect(FOOD_CATEGORIES[i].labelAr.trim().length).toBeGreaterThan(0);
    }
  });

  it('maps every single one of the 33 seeded foods to a clean pure name and valid category', () => {
    const baseDataset = JSON.parse(
      readFileSync(
        resolve(
          __dirname,
          '../../src/infrastructure/database/seeds/data/nutrition-library.v1.json',
        ),
        'utf8',
      ),
    ) as { foods: Array<{ slug: string }> };

    const allFoodSlugs = [
      ...baseDataset.foods.map((f) => f.slug),
      ...CURATED_ADDITIONAL_FOODS.map((f) => f.slug),
    ];

    expect(allFoodSlugs).toHaveLength(33);
    expect(new Set(allFoodSlugs).size).toBe(33);

    for (const slug of allFoodSlugs) {
      const entry = CURATED_FOOD_CATALOG[slug];
      expect(entry, `Missing curated food mapping for ${slug}`).toBeDefined();
      expect(FOOD_CATEGORY_SET.has(entry.category)).toBe(true);
      expect(entry.title.trim().length).toBeGreaterThan(1);
    }
  });

  it('provides realistic multi-step preparation instructions for all 28 seeded meals', () => {
    const baseDataset = JSON.parse(
      readFileSync(
        resolve(
          __dirname,
          '../../src/infrastructure/database/seeds/data/nutrition-library.v1.json',
        ),
        'utf8',
      ),
    ) as { meals: Array<{ slug: string }> };

    const allMealSlugs = [
      ...baseDataset.meals.map((m) => m.slug),
      ...EXTRA_SEEDED_MEALS.map((m) => m.slug),
      ...CURATED_ADDITIONAL_MEALS.map((m) => m.slug),
    ];

    expect(allMealSlugs).toHaveLength(28);
    expect(new Set(allMealSlugs).size).toBe(28);

    for (const slug of allMealSlugs) {
      const steps = CURATED_MEAL_PREPARATION_STEPS[slug];
      expect(steps, `Missing preparation steps for meal ${slug}`).toBeDefined();
      expect(steps.length).toBeGreaterThanOrEqual(2);
      for (const step of steps) {
        expect(step.trim().length).toBeGreaterThanOrEqual(20);
      }
    }
  });

  it('infers sensible fallback food categories for custom legacy foods', () => {
    expect(
      inferFoodCategoryFromLegacy({
        slug: 'custom-grilled-shrimp',
        title: 'Grilled Shrimp',
      }),
    ).toBe('PROTEIN');
    expect(
      inferFoodCategoryFromLegacy({
        slug: 'custom-chickpeas',
        title: 'Cooked Chickpeas',
      }),
    ).toBe('LEGUMES');
    expect(
      inferFoodCategoryFromLegacy({
        slug: 'custom-labneh',
        title: 'Low-Fat Labneh',
      }),
    ).toBe('DAIRY');
    expect(
      inferFoodCategoryFromLegacy({
        slug: 'custom-walnuts',
        title: 'Walnuts',
      }),
    ).toBe('HEALTHY_FATS');
    expect(
      inferFoodCategoryFromLegacy({
        slug: 'custom-mango',
        title: 'Mango Slices',
      }),
    ).toBe('FRUITS');
    expect(
      inferFoodCategoryFromLegacy({
        slug: 'custom-zucchini',
        title: 'Zucchini',
      }),
    ).toBe('VEGETABLES');
    expect(
      inferFoodCategoryFromLegacy({
        slug: 'custom-maple-syrup',
        title: 'Pure Maple Syrup',
      }),
    ).toBe('CONDIMENTS_SWEETENERS');
    expect(
      inferFoodCategoryFromLegacy({
        slug: 'custom-couscous',
        title: 'Whole Wheat Couscous',
      }),
    ).toBe('CARBOHYDRATES');
  });

  it('organizes all 33 seeded foods cleanly into 6 canonical exchange groups with legumes in carbs and safe milk-free dairy swaps', () => {
    expect(SIX_CANONICAL_FOOD_EXCHANGE_GROUPS).toHaveLength(6);
    const bySlug = new Map(
      SIX_CANONICAL_FOOD_EXCHANGE_GROUPS.map((g) => [g.slug, g]),
    );

    const allCoveredFoodSlugs = new Set<string>();
    for (const group of SIX_CANONICAL_FOOD_EXCHANGE_GROUPS) {
      expect(group.members.length).toBeGreaterThanOrEqual(2);
      for (const m of group.members) {
        expect(CURATED_FOOD_CATALOG[m.foodSlug]).toBeDefined();
        allCoveredFoodSlugs.add(m.foodSlug);
      }
    }
    expect(allCoveredFoodSlugs.size).toBe(33);

    // Legumes remain in carbohydrate-options; fruits/honey are separated into fruit-options
    const carbSlugs = new Set(
      bySlug.get('carbohydrate-options')!.members.map((m) => m.foodSlug),
    );
    expect(carbSlugs.has('lentils-cooked')).toBe(true);
    expect(carbSlugs.has('black-beans-cooked')).toBe(true);
    for (const fruitSlug of FRUIT_EXCHANGE_FOOD_SLUGS) {
      expect(carbSlugs.has(fruitSlug)).toBe(false);
    }

    const fruitSlugs = new Set(
      bySlug.get('fruit-options')!.members.map((m) => m.foodSlug),
    );
    expect([...fruitSlugs].sort()).toEqual(
      [...FRUIT_EXCHANGE_FOOD_SLUGS].sort(),
    );

    // Dairy & Breakfast Protein group separates dairy from main proteins and keeps milk-free swaps
    const mainProteinSlugs = new Set(
      bySlug.get('protein-options')!.members.map((m) => m.foodSlug),
    );
    for (const dairySlug of DAIRY_EXCHANGE_FOOD_SLUGS) {
      expect(mainProteinSlugs.has(dairySlug)).toBe(false);
    }
    const dairySlugs = new Set(
      bySlug.get('dairy-protein-options')!.members.map((m) => m.foodSlug),
    );
    for (const dairySlug of DAIRY_EXCHANGE_FOOD_SLUGS) {
      expect(dairySlugs.has(dairySlug)).toBe(true);
    }
    expect(dairySlugs.has('egg-whites-cooked')).toBe(true);
    expect(dairySlugs.has('firm-tofu')).toBe(true);

    expect(
      resolveCanonicalExchangeGroupSlug('banana-raw', 'carbohydrate-options'),
    ).toBe('fruit-options');
    expect(
      resolveCanonicalExchangeGroupSlug(
        'plain-nonfat-greek-yogurt',
        'protein-options',
      ),
    ).toBe('dairy-protein-options');
    expect(
      resolveCanonicalExchangeGroupSlug(
        'lentils-cooked',
        'carbohydrate-options',
      ),
    ).toBe('carbohydrate-options');
  });
});

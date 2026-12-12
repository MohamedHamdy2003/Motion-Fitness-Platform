import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MigrationInterface, QueryRunner } from 'typeorm';

type SeededNutritionCleanup = {
  oldTitle: string;
  oldDisplayName: string;
  ingredientId: string;
  ingredientTitle: string;
  ingredientDescription: string;
  foodId: string;
  foodTitle: string;
  foodDescription: string;
  foodPreparation: string;
};

const SEEDED_ITEMS: SeededNutritionCleanup[] = [
  {
    oldTitle: 'Chicken, broilers or fryers, breast, meat only, cooked, roasted',
    oldDisplayName: 'Roasted chicken breast',
    ingredientId: '1e38aee8-a1ba-5e71-8ff4-ece25de7a5ef',
    ingredientTitle: 'Chicken Breast',
    ingredientDescription:
      'Skinless chicken breast meat, a lean high-protein staple.',
    foodId: '89fb3cbe-1ee0-586d-a1b3-efd277f870f5',
    foodTitle: 'Roasted Chicken Breast',
    foodDescription:
      'Skinless roasted chicken breast meat, lean and rich in high-quality protein.',
    foodPreparation:
      'Trim fat and skin, then roast in the oven until cooked through.',
  },
  {
    oldTitle:
      'Fish, tuna, light, canned in water, without salt, drained solids',
    oldDisplayName: 'Canned light tuna',
    ingredientId: 'e817a90f-150d-58cf-a6f3-91f92a491a74',
    ingredientTitle: 'Light Tuna',
    ingredientDescription:
      'Lean light tuna fish rich in protein and low in fat.',
    foodId: '324b6bf4-4781-5a40-9631-dc7a7922dfd7',
    foodTitle: 'Canned Light Tuna',
    foodDescription:
      'Light tuna packed in water without added salt, drained and ready to eat.',
    foodPreparation:
      'Open the can and drain the water thoroughly before serving.',
  },
  {
    oldTitle: 'Egg, whole, cooked, hard-boiled',
    oldDisplayName: 'Hard-boiled egg',
    ingredientId: 'c61c6a51-9984-55c1-b59d-d271c5b39dee',
    ingredientTitle: 'Whole Egg',
    ingredientDescription:
      'Whole chicken egg providing complete protein and healthy fats.',
    foodId: 'a1ba2e9f-d4ac-5494-8840-d3224185bf04',
    foodTitle: 'Hard-Boiled Egg',
    foodDescription:
      'Whole hard-boiled egg offering complete protein and essential micronutrients.',
    foodPreparation:
      'Boil whole eggs in water for 9 to 10 minutes, then cool and peel.',
  },
  {
    oldTitle:
      "Yogurt, Greek, plain, nonfat (Includes foods for USDA's Food Distribution Program)",
    oldDisplayName: 'Plain nonfat Greek yogurt',
    ingredientId: '4b70ee7c-1fbb-53d2-963f-2c6afb28b87c',
    ingredientTitle: 'Nonfat Greek Yogurt',
    ingredientDescription:
      'Plain, fat-free strained Greek yogurt high in protein.',
    foodId: '666c6a69-f8c6-5084-99d0-17979f3dc24f',
    foodTitle: 'Plain Nonfat Greek Yogurt',
    foodDescription:
      'Unsweetened fat-free Greek yogurt with a thick texture and high protein content.',
    foodPreparation:
      'Serve chilled straight from the container as a ready-to-eat dairy option.',
  },
  {
    oldTitle:
      'Tofu, firm, prepared with calcium sulfate and magnesium chloride (nigari)',
    oldDisplayName: 'Firm tofu',
    ingredientId: 'ce67c119-4b38-54bc-91ba-9766f9517d3e',
    ingredientTitle: 'Firm Tofu',
    ingredientDescription:
      'Plant-based firm soy curd set with calcium sulfate and nigari.',
    foodId: 'b8d2f2dc-bcfa-542f-8b6d-0195eaf2176b',
    foodTitle: 'Firm Tofu',
    foodDescription:
      'Firm soy tofu set with calcium sulfate and nigari, rich in plant protein.',
    foodPreparation:
      'Drain excess liquid, press lightly, and slice or cube as ready-to-eat.',
  },
  {
    oldTitle: 'Fish, salmon, Atlantic, wild, cooked, dry heat',
    oldDisplayName: 'Cooked wild Atlantic salmon',
    ingredientId: '8ac7d5d9-2004-5dc8-9f0f-bdcc50c73ffc',
    ingredientTitle: 'Wild Atlantic Salmon',
    ingredientDescription:
      'Wild-caught Atlantic salmon naturally rich in protein and omega-3 fats.',
    foodId: '1546593a-04a8-5ad7-b451-94305ccaef57',
    foodTitle: 'Cooked Wild Atlantic Salmon',
    foodDescription:
      'Wild Atlantic salmon cooked with dry heat, rich in protein and omega-3 fatty acids.',
    foodPreparation:
      'Bake or broil with dry heat until the fish flakes easily with a fork.',
  },
  {
    oldTitle:
      "Rice, brown, long-grain, cooked (Includes foods for USDA's Food Distribution Program)",
    oldDisplayName: 'Cooked brown rice',
    ingredientId: 'ea8d080c-4f5b-5c7b-9ffd-07ca3abfcc17',
    ingredientTitle: 'Brown Rice',
    ingredientDescription:
      'Whole long-grain brown rice providing complex carbohydrates.',
    foodId: '9a946491-5451-5d4b-b48e-e9008df2a9bc',
    foodTitle: 'Cooked Brown Rice',
    foodDescription:
      'Cooked long-grain brown rice providing steady complex carbohydrates and fiber.',
    foodPreparation:
      'Rinse well and simmer in water until tender and all liquid is absorbed.',
  },
  {
    oldTitle: 'Quinoa, cooked',
    oldDisplayName: 'Cooked quinoa',
    ingredientId: '4e6e5ef7-6609-550f-a8fa-da5ec9501e6f',
    ingredientTitle: 'Quinoa',
    ingredientDescription:
      'Whole-grain quinoa seed containing complex carbs and plant protein.',
    foodId: '46980197-6e9b-5d10-8b18-1e5dd86365cf',
    foodTitle: 'Cooked Quinoa',
    foodDescription:
      'Fluffy cooked quinoa offering complex carbohydrates, fiber, and complete plant protein.',
    foodPreparation:
      'Rinse thoroughly and simmer in water for 15 minutes until fluffy.',
  },
  {
    oldTitle: 'Cereals, oats, regular and quick, not fortified, dry',
    oldDisplayName: 'Dry rolled oats',
    ingredientId: 'b78dca8b-70dd-5850-921a-fa9952bbcc84',
    ingredientTitle: 'Rolled Oats',
    ingredientDescription: 'Unfortified regular or quick whole rolled oats.',
    foodId: 'ee6a8748-5bb6-5f27-b6b4-084237e1a8ce',
    foodTitle: 'Dry Rolled Oats',
    foodDescription:
      'Unfortified dry regular or quick rolled oats rich in soluble fiber and complex carbs.',
    foodPreparation:
      'Measure dry oats before soaking overnight or cooking with water or milk.',
  },
  {
    oldTitle: 'Sweet potato, cooked, baked in skin, flesh, with salt',
    oldDisplayName: 'Baked sweet potato',
    ingredientId: 'edaaad93-74c6-55c2-bb97-f609a79efb05',
    ingredientTitle: 'Sweet Potato',
    ingredientDescription:
      'Nutrient-dense sweet potato rich in complex carbohydrates and fiber.',
    foodId: 'ef7d0bc0-2140-51c9-9cda-176758c93ded',
    foodTitle: 'Baked Sweet Potato',
    foodDescription:
      'Tender sweet potato flesh baked in its skin with a light pinch of salt.',
    foodPreparation:
      'Wash, pierce the skin, bake until soft, and serve the cooked flesh with a pinch of salt.',
  },
  {
    oldTitle: 'Potatoes, baked, flesh and skin, without salt',
    oldDisplayName: 'Baked potato',
    ingredientId: '8db85e70-d886-5b5f-9cc9-ebc1c168570a',
    ingredientTitle: 'Potato',
    ingredientDescription:
      'Whole white potato providing clean complex carbohydrates and potassium.',
    foodId: '26075c9f-740d-59c3-8f63-bc287c9c57d9',
    foodTitle: 'Baked Potato',
    foodDescription:
      'Whole potato baked with flesh and skin intact, prepared without added salt.',
    foodPreparation:
      'Scrub clean, pierce the skin, and bake whole without salt until fork-tender.',
  },
  {
    oldTitle: 'Bananas, raw',
    oldDisplayName: 'Banana',
    ingredientId: 'cc77d959-aa0b-5e03-835d-a24f8758e42d',
    ingredientTitle: 'Banana',
    ingredientDescription:
      'Fresh raw banana providing quick natural carbohydrates and potassium.',
    foodId: '475441e5-e0d2-5a36-b1a8-53e604ff46d2',
    foodTitle: 'Banana',
    foodDescription:
      'Fresh raw banana offering quick-digesting natural carbohydrates and potassium.',
    foodPreparation: 'Peel and eat fresh as a raw, ready-to-eat fruit.',
  },
  {
    oldTitle: 'Lentils, mature seeds, cooked, boiled, without salt',
    oldDisplayName: 'Cooked lentils',
    ingredientId: 'f2f4ad10-4f45-57a6-b049-1dc93908ab4e',
    ingredientTitle: 'Lentils',
    ingredientDescription:
      'Mature lentil seeds high in plant protein and dietary fiber.',
    foodId: 'd1c9dd5f-3b8b-528e-92d4-22d11c85a02f',
    foodTitle: 'Cooked Lentils',
    foodDescription:
      'Mature lentils boiled without added salt, high in plant protein and dietary fiber.',
    foodPreparation:
      'Rinse well and boil in unsalted water for 20 to 25 minutes until tender.',
  },
  {
    oldTitle: 'Beans, black, mature seeds, cooked, boiled, without salt',
    oldDisplayName: 'Cooked black beans',
    ingredientId: '7c3fb5c4-aa81-5439-a077-691e8c577855',
    ingredientTitle: 'Black Beans',
    ingredientDescription:
      'Mature black bean seeds rich in fiber and plant-based protein.',
    foodId: '54d158a7-b3c9-5557-9130-a184dbb8b094',
    foodTitle: 'Cooked Black Beans',
    foodDescription:
      'Mature black beans boiled without added salt, packed with fiber and plant protein.',
    foodPreparation:
      'Soak if dry, then boil in unsalted water until soft and drain before serving.',
  },
  {
    oldTitle: 'Broccoli, cooked, boiled, drained, without salt',
    oldDisplayName: 'Cooked broccoli',
    ingredientId: '51504294-d82f-5bef-8036-2c6350f16103',
    ingredientTitle: 'Broccoli',
    ingredientDescription:
      'Green cruciferous vegetable low in calories and rich in micronutrients.',
    foodId: '84fad51a-8666-5330-9250-c629010b521b',
    foodTitle: 'Cooked Broccoli',
    foodDescription:
      'Boiled and drained broccoli florets prepared without added salt, low in calories.',
    foodPreparation:
      'Boil florets in unsalted water for 4 to 5 minutes until tender-crisp, then drain.',
  },
  {
    oldTitle: 'Spinach, cooked, boiled, drained, without salt',
    oldDisplayName: 'Cooked spinach',
    ingredientId: 'f0202520-98bb-58c9-a48c-0eae9f2a326b',
    ingredientTitle: 'Spinach',
    ingredientDescription:
      'Leafy green spinach rich in iron, fiber, and micronutrients.',
    foodId: '98dccdb9-f0aa-5503-ba30-d9ebb6db25bb',
    foodTitle: 'Cooked Spinach',
    foodDescription:
      'Boiled and drained leafy spinach prepared without added salt, low in calories and nutrient-dense.',
    foodPreparation:
      'Boil washed spinach briefly in unsalted water until wilted, then drain well.',
  },
  {
    oldTitle: 'Carrots, cooked, boiled, drained, without salt',
    oldDisplayName: 'Cooked carrots',
    ingredientId: 'b1c07307-10e2-5da9-985d-8c0c7bfd0213',
    ingredientTitle: 'Carrots',
    ingredientDescription:
      'Root vegetable naturally sweet and rich in beta-carotene and fiber.',
    foodId: '0a43f62d-df6b-5770-b1d2-925c59ccd518',
    foodTitle: 'Cooked Carrots',
    foodDescription:
      'Boiled and drained carrots prepared without added salt, light and rich in fiber.',
    foodPreparation:
      'Slice and boil in unsalted water for 6 to 8 minutes until tender, then drain.',
  },
];

function currentSeedDigest(): string | null {
  const seedPath = resolve(
    __dirname,
    '../seeds/data/nutrition-library.v1.json',
  );
  if (!existsSync(seedPath)) return null;
  const raw = readFileSync(seedPath, 'utf8');
  return createHash('sha256').update(raw).digest('hex');
}

export class CleanSeededFoodAndIngredientMetadata1793448042000 implements MigrationInterface {
  name = 'CleanSeededFoodAndIngredientMetadata1793448042000';

  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE food_versions DISABLE TRIGGER immutable_food');
    try {
      for (const item of SEEDED_ITEMS) {
        await q.query(
          `UPDATE food_versions
           SET content = jsonb_set(
             jsonb_set(
               jsonb_set(content, '{title}', to_jsonb($3::text), true),
               '{description}',
               CASE
                 WHEN NULLIF(btrim(COALESCE(content->>'description', '')), '') IS NULL
                   OR content->>'description' = $2
                 THEN to_jsonb($4::text)
                 ELSE content->'description'
               END,
               true
             ),
             '{preparation}',
             CASE
               WHEN content->>'preparation' = $2 THEN to_jsonb($5::text)
               ELSE content->'preparation'
             END,
             true
           )
           WHERE food_id = $1
             AND content->>'title' = $2`,
          [
            item.foodId,
            item.oldTitle,
            item.foodTitle,
            item.foodDescription,
            item.foodPreparation,
          ],
        );

        await q.query(
          `UPDATE food_reference_items
           SET name = $3,
               description = $4
           WHERE id = $1
             AND kind = 'FOOD'
             AND (name = $2 OR name = $5)
             AND (description IS NULL OR description = $2)`,
          [
            item.foodId,
            item.oldTitle,
            item.foodTitle,
            item.foodDescription,
            item.oldDisplayName,
          ],
        );

        await q.query(
          `UPDATE ingredients
           SET title = $3
           WHERE id = $1
             AND title = $2`,
          [item.ingredientId, item.oldTitle, item.ingredientTitle],
        );

        await q.query(
          `UPDATE food_reference_items
           SET name = $3,
               description = $4
           WHERE id = $1
             AND kind = 'INGREDIENT'
             AND (name = $2 OR name = $5)
             AND (description IS NULL OR description = $2)`,
          [
            item.ingredientId,
            item.oldTitle,
            item.ingredientTitle,
            item.ingredientDescription,
            item.oldDisplayName,
          ],
        );
      }
    } finally {
      await q.query('ALTER TABLE food_versions ENABLE TRIGGER immutable_food');
    }

    const digest = currentSeedDigest();
    if (digest) {
      await q.query(
        `UPDATE content_seed_imports
         SET digest = $1
         WHERE dataset_id = 'motion-usda-nutrition-library'
           AND version = 1`,
        [digest],
      );
    }
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE food_versions DISABLE TRIGGER immutable_food');
    try {
      for (const item of SEEDED_ITEMS) {
        await q.query(
          `UPDATE food_versions
           SET content = (
             jsonb_set(
               jsonb_set(content, '{title}', to_jsonb($2::text), true),
               '{preparation}',
               CASE
                 WHEN content->>'preparation' = $5 THEN to_jsonb($2::text)
                 ELSE content->'preparation'
               END,
               true
             ) - CASE
                   WHEN content->>'description' = $4 THEN 'description'
                   ELSE ''
                 END
           )
           WHERE food_id = $1
             AND content->>'title' = $3`,
          [
            item.foodId,
            item.oldTitle,
            item.foodTitle,
            item.foodDescription,
            item.foodPreparation,
          ],
        );

        await q.query(
          `UPDATE food_reference_items
           SET name = $5,
               description = $2
           WHERE id = $1
             AND kind = 'FOOD'
             AND name = $3
             AND description = $4`,
          [
            item.foodId,
            item.oldTitle,
            item.foodTitle,
            item.foodDescription,
            item.oldDisplayName,
          ],
        );

        await q.query(
          `UPDATE ingredients
           SET title = $2
           WHERE id = $1
             AND title = $3`,
          [item.ingredientId, item.oldTitle, item.ingredientTitle],
        );

        await q.query(
          `UPDATE food_reference_items
           SET name = $5,
               description = $2
           WHERE id = $1
             AND kind = 'INGREDIENT'
             AND name = $3
             AND description = $4`,
          [
            item.ingredientId,
            item.oldTitle,
            item.ingredientTitle,
            item.ingredientDescription,
            item.oldDisplayName,
          ],
        );
      }
    } finally {
      await q.query('ALTER TABLE food_versions ENABLE TRIGGER immutable_food');
    }
  }
}

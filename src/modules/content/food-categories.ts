export const FOOD_CATEGORY_CODES = [
  'PROTEIN',
  'CARBOHYDRATES',
  'HEALTHY_FATS',
  'VEGETABLES',
  'FRUITS',
  'DAIRY',
  'LEGUMES',
  'CONDIMENTS_SWEETENERS',
] as const;

export type FoodCategoryCode = (typeof FOOD_CATEGORY_CODES)[number];

export interface FoodCategoryMeta {
  readonly code: FoodCategoryCode;
  readonly labelEn: string;
  readonly labelAr: string;
  readonly displayOrder: number;
}

/**
 * Canonical evidence-based food categories aligned with USDA MyPlate,
 * the ADA/Academy of Nutrition and Dietetics Exchange Lists, and sports nutrition standards.
 */
export const FOOD_CATEGORIES: readonly FoodCategoryMeta[] = [
  {
    code: 'PROTEIN',
    labelEn: 'Proteins',
    labelAr: 'البروتينات',
    displayOrder: 1,
  },
  {
    code: 'CARBOHYDRATES',
    labelEn: 'Carbohydrates & Grains',
    labelAr: 'الكربوهيدرات والحبوب',
    displayOrder: 2,
  },
  {
    code: 'HEALTHY_FATS',
    labelEn: 'Healthy Fats',
    labelAr: 'الدهون الصحية',
    displayOrder: 3,
  },
  {
    code: 'VEGETABLES',
    labelEn: 'Vegetables',
    labelAr: 'الخضروات',
    displayOrder: 4,
  },
  {
    code: 'FRUITS',
    labelEn: 'Fruits',
    labelAr: 'الفواكه',
    displayOrder: 5,
  },
  {
    code: 'DAIRY',
    labelEn: 'Dairy',
    labelAr: 'الألبان ومنتجاتها',
    displayOrder: 6,
  },
  {
    code: 'LEGUMES',
    labelEn: 'Legumes',
    labelAr: 'البقوليات',
    displayOrder: 7,
  },
  {
    code: 'CONDIMENTS_SWEETENERS',
    labelEn: 'Condiments & Sweeteners',
    labelAr: 'الإضافات والمحليات',
    displayOrder: 8,
  },
] as const;

export const FOOD_CATEGORY_SET = new Set<string>(FOOD_CATEGORY_CODES);

export interface CuratedFoodCatalogEntry {
  readonly title: string;
  readonly category: FoodCategoryCode;
}

/**
 * Pure, clean names and canonical categories for all 33 seeded foods.
 * Dry/cooked state is retained only on grains & legumes where calorie density differs ~3x.
 */
export const CURATED_FOOD_CATALOG: Readonly<
  Record<string, CuratedFoodCatalogEntry>
> = {
  // Base 17 foods (nutrition-library.v1.json)
  'chicken-breast-roasted': {
    title: 'Chicken Breast',
    category: 'PROTEIN',
  },
  'canned-light-tuna': {
    title: 'Light Tuna',
    category: 'PROTEIN',
  },
  'hard-boiled-egg': {
    title: 'Whole Egg',
    category: 'PROTEIN',
  },
  'plain-nonfat-greek-yogurt': {
    title: 'Nonfat Greek Yogurt',
    category: 'DAIRY',
  },
  'firm-tofu': {
    title: 'Firm Tofu',
    category: 'PROTEIN',
  },
  'wild-atlantic-salmon-cooked': {
    title: 'Wild Atlantic Salmon',
    category: 'PROTEIN',
  },
  'brown-rice-cooked': {
    title: 'Brown Rice (Cooked)',
    category: 'CARBOHYDRATES',
  },
  'quinoa-cooked': {
    title: 'Quinoa (Cooked)',
    category: 'CARBOHYDRATES',
  },
  'rolled-oats-dry': {
    title: 'Rolled Oats (Dry)',
    category: 'CARBOHYDRATES',
  },
  'sweet-potato-baked': {
    title: 'Sweet Potato',
    category: 'CARBOHYDRATES',
  },
  'potato-baked': {
    title: 'Potato',
    category: 'CARBOHYDRATES',
  },
  'banana-raw': {
    title: 'Banana',
    category: 'FRUITS',
  },
  'lentils-cooked': {
    title: 'Lentils (Cooked)',
    category: 'LEGUMES',
  },
  'black-beans-cooked': {
    title: 'Black Beans (Cooked)',
    category: 'LEGUMES',
  },
  'broccoli-cooked': {
    title: 'Broccoli',
    category: 'VEGETABLES',
  },
  'spinach-cooked': {
    title: 'Spinach',
    category: 'VEGETABLES',
  },
  'carrots-cooked': {
    title: 'Carrots',
    category: 'VEGETABLES',
  },

  // Expanded 16 foods (curated-catalog-expansion.ts)
  'turkey-breast-roasted': {
    title: 'Turkey Breast',
    category: 'PROTEIN',
  },
  'lean-ground-beef-cooked': {
    title: 'Lean Ground Beef (93%)',
    category: 'PROTEIN',
  },
  'cottage-cheese-lowfat': {
    title: 'Low-Fat Cottage Cheese',
    category: 'DAIRY',
  },
  'egg-whites-cooked': {
    title: 'Egg Whites',
    category: 'PROTEIN',
  },
  'whey-protein-isolate': {
    title: 'Whey Protein Isolate',
    category: 'PROTEIN',
  },
  'basmati-rice-cooked': {
    title: 'White Basmati Rice (Cooked)',
    category: 'CARBOHYDRATES',
  },
  'whole-wheat-bread': {
    title: 'Whole Wheat Bread',
    category: 'CARBOHYDRATES',
  },
  'blueberries-raw': {
    title: 'Blueberries',
    category: 'FRUITS',
  },
  'apple-raw': {
    title: 'Apple',
    category: 'FRUITS',
  },
  'medjool-dates': {
    title: 'Medjool Dates',
    category: 'FRUITS',
  },
  'honey-raw': {
    title: 'Natural Honey',
    category: 'CONDIMENTS_SWEETENERS',
  },
  'mixed-greens-raw': {
    title: 'Mixed Salad Greens',
    category: 'VEGETABLES',
  },
  'almonds-raw': {
    title: 'Almonds',
    category: 'HEALTHY_FATS',
  },
  'peanut-butter-smooth': {
    title: 'Natural Peanut Butter',
    category: 'HEALTHY_FATS',
  },
  'avocado-raw': {
    title: 'Avocado',
    category: 'HEALTHY_FATS',
  },
  'olive-oil-extra-virgin': {
    title: 'Extra Virgin Olive Oil',
    category: 'HEALTHY_FATS',
  },
};

/**
 * Realistic, practical step-by-step preparation instructions for all 28 seeded meals.
 */
export const CURATED_MEAL_PREPARATION_STEPS: Readonly<
  Record<string, readonly string[]>
> = {
  // Breakfasts (5)
  'oats-yogurt-banana': [
    'Weigh the dry rolled oats into a bowl or saucepan and simmer with water for 4–5 minutes (or soak overnight chilled) until soft and creamy.',
    'Let the oats cool slightly for 1–2 minutes, then spoon the cold nonfat Greek yogurt on top so it stays smooth and thick.',
    'Peel and slice the fresh banana over the bowl, optionally finishing with a light pinch of cinnamon before serving.',
  ],
  'egg-sweet-potato-spinach': [
    'Scrub and pierce the sweet potato, then bake at 200°C for 35–40 minutes (or microwave 6–8 minutes) until fork-tender, and weigh the cooked flesh.',
    'Boil whole eggs in simmering water for 9 minutes, cool briefly under cold water, peel, and halve.',
    'Steam or lightly sauté the spinach for 2 minutes until just wilted, drain excess moisture, and plate alongside the sweet potato and eggs with a pinch of salt and pepper.',
  ],
  'egg-white-avocado-toast': [
    'Toast the whole wheat bread slices until golden and crisp, then halve, pit, and mash or slice the avocado over the warm toast.',
    'Scramble the egg whites gently in a lightly misted non-stick skillet over medium-low heat until soft and set, while serving the boiled or poached whole egg alongside.',
    'Wilt the spinach in the warm skillet for 1–2 minutes, season lightly with black pepper or lemon juice, and plate everything warm.',
  ],
  'protein-berry-oats-bowl': [
    'Simmer the dry rolled oats with water over medium heat for 4–5 minutes until thick, then remove from heat and let cool for 1 minute.',
    'Stir the whey protein isolate thoroughly into the warm oats (adding a splash of water if needed) so it dissolves smoothly without clumping.',
    'Rinse the fresh blueberries and top the bowl with the berries and weighed raw almonds for crunch.',
  ],
  'cottage-cheese-berry-toast': [
    'Toast the whole wheat bread slices until lightly crisp and warm.',
    'Spoon the chilled low-fat cottage cheese into a bowl or spread generously over the warm toast.',
    'Top with rinsed fresh blueberries and chopped or whole raw almonds and serve immediately.',
  ],

  // Lunches (5)
  'chicken-rice-broccoli': [
    'Season skinless chicken breast with salt, pepper, garlic powder, and paprika, then roast at 200°C for 18–22 minutes (or grill 6–7 minutes per side) until internal temperature reaches 74°C; rest 5 minutes and slice.',
    'Weigh the cooked brown rice into your serving bowl and warm if prepped ahead.',
    'Steam or boil broccoli florets for 4–5 minutes until bright green and tender-crisp, drain well, and assemble with the sliced chicken and rice.',
  ],
  'tuna-lentil-spinach-bowl': [
    'Drain the canned light tuna thoroughly and flake it gently with a fork.',
    'Warm the cooked lentils briefly with a squeeze of lemon, cumin, and black pepper.',
    'Steam or wilt the spinach for 1–2 minutes, drain excess water, and combine the lentils, spinach, and flaked tuna in a bowl.',
  ],
  'turkey-basmati-avocado-bowl': [
    'Season skinless turkey breast with herbs, garlic, salt, and pepper, then roast or pan-sear until cooked through (74°C internal temperature); rest briefly and slice.',
    'Place the warm cooked white basmati rice in a bowl alongside the washed fresh mixed salad greens.',
    'Arrange the sliced turkey on top, add freshly sliced avocado, and finish with lemon juice and cracked black pepper.',
  ],
  'lean-beef-potato-broccoli-plate': [
    'Scrub and pierce the potato, then bake at 200°C for 40–45 minutes until tender inside with a crisp skin.',
    'Brown the 93% lean ground beef in a hot non-stick skillet for 7–9 minutes with garlic, onion powder, and black pepper, draining any excess liquid.',
    'Steam the broccoli florets for 4–5 minutes until tender-crisp, plate with the beef and split baked potato, and drizzle extra virgin olive oil over the vegetables and potato.',
  ],
  'chicken-quinoa-greens-salad': [
    'Season and grill or oven-roast the chicken breast until fully cooked (74°C), let rest for 5 minutes, then slice into strips.',
    'Fluff the cooked quinoa with a fork and toss together with the washed fresh mixed salad greens in a wide bowl.',
    'Top with the sliced chicken and drizzle measured extra virgin olive oil (plus optional lemon juice or vinegar) just before eating.',
  ],

  // Dinners (5)
  'salmon-quinoa-carrots': [
    'Season the wild Atlantic salmon fillet with lemon, dill, salt, and pepper, then bake at 200°C for 12–15 minutes until it flakes easily with a fork.',
    'Warm and fluff the cooked quinoa in a serving plate or bowl.',
    'Steam or boil sliced carrots for 6–8 minutes until tender, drain well, and serve alongside the salmon and quinoa.',
  ],
  'tofu-black-bean-rice-bowl': [
    'Press the firm tofu gently between paper towels to remove excess moisture, cut into cubes, and pan-sear in a non-stick skillet with cumin, garlic, and smoked paprika for 6–8 minutes until golden.',
    'Warm the cooked black beans and cooked brown rice together with a light pinch of salt and lime juice.',
    'Assemble the rice and black beans in a bowl and top with the warm seared tofu cubes.',
  ],
  'turkey-sweet-potato-broccoli-dinner': [
    'Bake the washed sweet potato at 200°C until soft inside, then scoop and weigh the cooked portion.',
    'Roast or grill seasoned skinless turkey breast until cooked through (74°C), rest briefly, and slice.',
    'Steam the broccoli florets for 4–5 minutes until crisp-tender, plate with the turkey and sweet potato, and finish with a measured drizzle of extra virgin olive oil.',
  ],
  'beef-basmati-spinach-skillet': [
    'Brown the 93% lean ground beef in a large non-stick skillet over medium-high heat with garlic, black pepper, and a pinch of salt until fully cooked.',
    'Fold the spinach into the hot skillet for 1–2 minutes until just wilted and bright green.',
    'Serve the beef and spinach mixture over warm cooked white basmati rice and top with freshly sliced avocado.',
  ],
  'salmon-potato-greens-plate': [
    'Bake the scrubbed potato at 200°C until fork-tender, then split open and season lightly.',
    'Bake or air-fry the seasoned wild Atlantic salmon fillet at 200°C for 12–15 minutes until flaky and juicy.',
    'Toss the washed fresh mixed salad greens with measured extra virgin olive oil and lemon juice, and plate beside the salmon and potato.',
  ],

  // Snacks (5)
  'greek-yogurt-banana-snack': [
    'Weigh the chilled nonfat Greek yogurt into a small bowl.',
    'Peel and slice the fresh banana on top and serve immediately (optionally dusted with cinnamon).',
  ],
  'egg-carrot-snack': [
    'Boil whole eggs for 9–10 minutes, cool in cold water, peel, and season lightly with a pinch of salt and pepper.',
    'Slice and steam or lightly boil the carrots until tender-crisp, drain, and enjoy alongside the eggs.',
  ],
  'cottage-cheese-berries-almonds-snack': [
    'Spoon the measured chilled low-fat cottage cheese into a bowl.',
    'Rinse the fresh blueberries and scatter them over the cottage cheese.',
    'Top with the weighed raw almonds right before eating to keep them crunchy.',
  ],
  'apple-peanut-butter-yogurt-snack': [
    'Wash and core the fresh apple, then slice into crisp wedges with the skin on.',
    'Portion the chilled nonfat Greek yogurt into a bowl and swirl or serve alongside the measured natural peanut butter.',
    'Dip the apple slices into the yogurt and peanut butter as a balanced afternoon snack.',
  ],
  'whey-oats-peanut-butter-snack': [
    'Add 300–350 ml cold water (and ice if desired) to a blender, followed by the dry rolled oats, whey protein isolate, and measured natural peanut butter.',
    'Blend on high for 30–45 seconds until completely smooth and creamy.',
    'Pour into a shaker or glass and drink chilled immediately.',
  ],

  // Pre-Workout (4)
  'oats-banana-pre-workout': [
    'Cook the weighed dry rolled oats in water for 4–5 minutes until soft and easy to digest.',
    'Peel and slice the banana over the warm oats and eat 60–90 minutes before your training session.',
  ],
  'sweet-potato-egg-pre-workout': [
    'Bake or steam the sweet potato until tender, then weigh the cooked portion into a plate.',
    'Serve alongside peeled hard-boiled eggs seasoned with a light pinch of salt 60–90 minutes before training.',
  ],
  'dates-banana-whey-pre-workout': [
    'Shake the whey protein isolate vigorously with 250–300 ml cold water until completely dissolved.',
    'Pit the Medjool dates and peel the fresh banana, eating the fruit alongside the protein shake 30–60 minutes before training for fast, light energy.',
  ],
  'wheat-toast-honey-egg-whites-pre-workout': [
    'Scramble the egg whites gently in a non-stick skillet over medium-low heat until softly set.',
    'Toast the whole wheat bread slices until crisp and drizzle the measured natural honey evenly over the warm toast.',
    'Serve the egg whites alongside the honey toast 45–75 minutes before training.',
  ],

  // Post-Workout (4)
  'chicken-potato-post-workout': [
    'Season and grill or oven-roast the chicken breast until fully cooked (74°C), rest briefly, and slice.',
    'Serve alongside the hot baked potato split open with a light pinch of salt to replenish muscle glycogen and protein after training.',
  ],
  'tuna-rice-post-workout': [
    'Drain the canned light tuna thoroughly and season with lemon juice and black pepper.',
    'Warm the cooked brown rice in a bowl, top with the flaked tuna, and mix well for a fast post-workout recovery meal.',
  ],
  'whey-banana-honey-recovery-shake': [
    'Combine 300 ml cold water, whey protein isolate, peeled banana, and measured natural honey in a blender (or shake the whey and honey with water and eat the banana alongside).',
    'Blend for 20–30 seconds until smooth and drink within 1–2 hours after training for rapid recovery.',
  ],
  'turkey-basmati-post-workout-bowl': [
    'Slice the roasted or grilled skinless turkey breast and warm gently if prepped ahead.',
    'Wilt the spinach for 1–2 minutes and drain well.',
    'Serve the sliced turkey and spinach over warm cooked white basmati rice seasoned lightly with salt and lemon.',
  ],
};

/**
 * Fallback classifier for any non-curated custom foods during migration backfill.
 */
export function inferFoodCategoryFromLegacy(input: {
  slug?: string | null;
  title?: string | null;
  dietaryTags?: readonly string[] | null;
  proteinG100g?: number | null;
  carbohydrateG100g?: number | null;
  fatG100g?: number | null;
}): FoodCategoryCode {
  const slug = String(input.slug || '').toLowerCase();
  const curated = CURATED_FOOD_CATALOG[slug];
  if (curated) return curated.category;

  const tags = new Set(
    (input.dietaryTags || []).map((t) => String(t).toLowerCase()),
  );
  const text = `${slug} ${String(input.title || '').toLowerCase()}`;

  if (
    tags.has('dairy') ||
    /\b(milk|yogurt|cheese|kefir|labneh|buttermilk|skyr)\b/.test(text)
  ) {
    return 'DAIRY';
  }
  if (
    /\b(lentils?|beans?|chickpeas?|hummus|peas?|edamame|lupins?|fava)\b/.test(
      text,
    )
  ) {
    return 'LEGUMES';
  }
  if (
    tags.has('fruit') ||
    /\b(apples?|bananas?|berr(?:y|ies)|blueberr(?:y|ies)|strawberr(?:y|ies)|oranges?|mangos?|mangoes|dates?|grapes?|pears?|peach(?:es)?|melons?|kiwis?|pineapples?|figs?)\b/.test(
      text,
    )
  ) {
    return 'FRUITS';
  }
  if (
    tags.has('vegetable') ||
    /\b(broccoli|spinach|carrots?|lettuce|kale|salad|greens|cucumbers?|tomatos?|tomatoes|peppers?|zucchini|cauliflower|asparagus|onions?|celery|cabbage)\b/.test(
      text,
    )
  ) {
    return 'VEGETABLES';
  }
  if (
    tags.has('healthy_fat') ||
    /\b(oils?|avocados?|almonds?|walnuts?|cashews?|peanuts?|pistachios?|chia|flax|seeds?|tahini|nut\s*butters?)\b/.test(
      text,
    )
  ) {
    return 'HEALTHY_FATS';
  }
  if (
    /\b(honey|syrups?|sauces?|mustard|ketchup|vinegar|jams?|dressings?|sugar)\b/.test(
      text,
    )
  ) {
    return 'CONDIMENTS_SWEETENERS';
  }
  if (
    tags.has('high_protein') ||
    tags.has('lean_protein') ||
    tags.has('protein') ||
    tags.has('plant_protein') ||
    /\b(chicken|turkey|beef|steaks?|salmon|tuna|fish|shrimp|eggs?|tofu|tempeh|whey|casein|lamb|pork)\b/.test(
      text,
    )
  ) {
    return 'PROTEIN';
  }
  if (
    tags.has('carbohydrate') ||
    tags.has('complex_carb') ||
    tags.has('whole_grain') ||
    /\b(rice|oats?|quinoa|bread|pasta|potatos?|potatoes|yams?|corn|tortillas?|couscous|bulgur|barley|cereals?)\b/.test(
      text,
    )
  ) {
    return 'CARBOHYDRATES';
  }

  // Fallback by dominant macronutrient when names/tags are generic
  const p = Number(input.proteinG100g ?? 0);
  const c = Number(input.carbohydrateG100g ?? 0);
  const f = Number(input.fatG100g ?? 0);
  if (f >= 15 && f * 9 >= p * 4 && f * 9 >= c * 4) return 'HEALTHY_FATS';
  if (p >= 12 && p >= c) return 'PROTEIN';
  return 'CARBOHYDRATES';
}

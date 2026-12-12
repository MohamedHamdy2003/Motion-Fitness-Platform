const seedDisplay = new Map<string, { name: string; description: string }>([
  [
    'Chicken, broilers or fryers, breast, meat only, cooked, roasted',
    {
      name: 'Roasted Chicken Breast',
      description:
        'Skinless roasted chicken breast meat, lean and rich in high-quality protein.',
    },
  ],
  [
    'Fish, tuna, light, canned in water, without salt, drained solids',
    {
      name: 'Canned Light Tuna',
      description:
        'Light tuna packed in water without added salt, drained and ready to eat.',
    },
  ],
  [
    'Egg, whole, cooked, hard-boiled',
    {
      name: 'Hard-Boiled Egg',
      description:
        'Whole hard-boiled egg offering complete protein and essential micronutrients.',
    },
  ],
  [
    "Yogurt, Greek, plain, nonfat (Includes foods for USDA's Food Distribution Program)",
    {
      name: 'Plain Nonfat Greek Yogurt',
      description:
        'Unsweetened fat-free Greek yogurt with a thick texture and high protein content.',
    },
  ],
  [
    'Tofu, firm, prepared with calcium sulfate and magnesium chloride (nigari)',
    {
      name: 'Firm Tofu',
      description:
        'Firm soy tofu set with calcium sulfate and nigari, rich in plant protein.',
    },
  ],
  [
    'Fish, salmon, Atlantic, wild, cooked, dry heat',
    {
      name: 'Cooked Wild Atlantic Salmon',
      description:
        'Wild Atlantic salmon cooked with dry heat, rich in protein and omega-3 fatty acids.',
    },
  ],
  [
    "Rice, brown, long-grain, cooked (Includes foods for USDA's Food Distribution Program)",
    {
      name: 'Cooked Brown Rice',
      description:
        'Cooked long-grain brown rice providing steady complex carbohydrates and fiber.',
    },
  ],
  [
    'Quinoa, cooked',
    {
      name: 'Cooked Quinoa',
      description:
        'Fluffy cooked quinoa offering complex carbohydrates, fiber, and complete plant protein.',
    },
  ],
  [
    'Cereals, oats, regular and quick, not fortified, dry',
    {
      name: 'Dry Rolled Oats',
      description:
        'Unfortified dry regular or quick rolled oats rich in soluble fiber and complex carbs.',
    },
  ],
  [
    'Sweet potato, cooked, baked in skin, flesh, with salt',
    {
      name: 'Baked Sweet Potato',
      description:
        'Tender sweet potato flesh baked in its skin with a light pinch of salt.',
    },
  ],
  [
    'Potatoes, baked, flesh and skin, without salt',
    {
      name: 'Baked Potato',
      description:
        'Whole potato baked with flesh and skin intact, prepared without added salt.',
    },
  ],
  [
    'Bananas, raw',
    {
      name: 'Banana',
      description:
        'Fresh raw banana offering quick-digesting natural carbohydrates and potassium.',
    },
  ],
  [
    'Lentils, mature seeds, cooked, boiled, without salt',
    {
      name: 'Cooked Lentils',
      description:
        'Mature lentils boiled without added salt, high in plant protein and dietary fiber.',
    },
  ],
  [
    'Beans, black, mature seeds, cooked, boiled, without salt',
    {
      name: 'Cooked Black Beans',
      description:
        'Mature black beans boiled without added salt, packed with fiber and plant protein.',
    },
  ],
  [
    'Broccoli, cooked, boiled, drained, without salt',
    {
      name: 'Cooked Broccoli',
      description:
        'Boiled and drained broccoli florets prepared without added salt, low in calories.',
    },
  ],
  [
    'Spinach, cooked, boiled, drained, without salt',
    {
      name: 'Cooked Spinach',
      description:
        'Boiled and drained leafy spinach prepared without added salt, low in calories and nutrient-dense.',
    },
  ],
  [
    'Carrots, cooked, boiled, drained, without salt',
    {
      name: 'Cooked Carrots',
      description:
        'Boiled and drained carrots prepared without added salt, light and rich in fiber.',
    },
  ],
]);

export function foodDisplay(title: string, description?: string | null) {
  const mapped = seedDisplay.get(title);
  const name = mapped?.name ?? title;
  return {
    name,
    description:
      description === undefined ? (mapped?.description ?? null) : description,
  };
}

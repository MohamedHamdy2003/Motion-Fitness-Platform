import { createHash } from 'node:crypto';
import { EntityManager } from 'typeorm';
import {
  CURATED_FOOD_CATALOG,
  CURATED_MEAL_PREPARATION_STEPS,
  inferFoodCategoryFromLegacy,
} from '../../../modules/content/food-categories';
import {
  resolveCanonicalExchangeGroupSlug,
  syncSixCanonicalFoodExchangeGroups,
} from '../../../modules/content/food-exchange-groups';
import { foodDisplay } from '../../../modules/content/food-display';
import { syncCanonicalMealSectionsAndMeals } from '../../../modules/content/meal-sections';
import { query } from '../query';

function stableUuid(value: string): string {
  const hex = createHash('sha256').update(value).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const EXERCISE_SOURCE = {
  title: 'Motion Evidence-Based Gym Library',
  reference: 'https://motionkw.tech/library/exercises',
  licenseNotes: 'Motion-authored biomechanical exercise coaching instructions.',
} as const;

const USDA_SOURCE = (fdcId: number) => ({
  title: 'USDA FoodData Central — SR Legacy (April 2018)',
  reference: `https://fdc.nal.usda.gov/fdc-app.html#/food-details/${fdcId}/nutrients`,
  licenseNotes:
    'Public domain, CC0 1.0. Nutrients per 100 g following USDA FoodData Central SR Legacy reference.',
});

export interface CuratedExerciseSpec {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly instructions: readonly string[];
  readonly muscleGroups: readonly string[];
  readonly equipment: readonly string[];
}

export const CURATED_ADDITIONAL_EXERCISES: readonly CuratedExerciseSpec[] = [
  {
    slug: 'bulgarian-split-squat',
    title: 'Bulgarian Split Squat',
    description:
      'A high-stimulus unilateral lower-body exercise elevating the rear foot on a bench to build quadriceps, glutes, and single-leg stability.',
    instructions: [
      'Stand two to three feet in front of a flat bench holding dumbbells at your sides and rest the top of your back foot on the pad.',
      'Brace the core with a slight forward torso lean and lower the back knee straight toward the floor while keeping the front foot planted.',
      'Drive powerfully through the mid-foot of the lead leg to stand tall without locking out aggressively, then complete all reps before switching sides.',
    ],
    muscleGroups: ['QUADRICEPS', 'GLUTES', 'HAMSTRINGS'],
    equipment: ['DUMBBELL', 'BENCH'],
  },
  {
    slug: 'barbell-romanian-deadlift',
    title: 'Barbell Romanian Deadlift',
    description:
      'A heavy barbell hip-hinge staple targeting hamstring hypertrophy, glute strength, and posterior chain durability.',
    instructions: [
      'Hold a loaded barbell at hip height with a shoulder-width overhand grip, lats engaged, and knees softly unlocked.',
      'Push the hips straight backward while keeping the bar gliding down the thighs and shins with a neutral spine.',
      'Stop as soon as hip travel ends and hamstring tension peaks (typically mid-shin), then squeeze the glutes to drive the hips back to lockout.',
    ],
    muscleGroups: ['HAMSTRINGS', 'GLUTES', 'BACK'],
    equipment: ['BARBELL'],
  },
  {
    slug: 'lying-leg-curl',
    title: 'Lying Leg Curl',
    description:
      'A hip-extended machine hamstring isolation exercise that complements seated curls for complete hamstring development.',
    instructions: [
      'Lie prone on the lying leg curl machine with knees aligned to the machine pivot and the ankle pad resting just above the heels.',
      'Press your hips gently into the bench pad to prevent lower-back arching, then curl the ankles smoothly toward the glutes.',
      'Pause briefly at full contraction and lower the pad over two to three seconds into a controlled stretch.',
    ],
    muscleGroups: ['HAMSTRINGS'],
    equipment: ['MACHINE'],
  },
  {
    slug: 'hack-squat',
    title: 'Machine Hack Squat',
    description:
      'A high-stability, back-supported machine squat enabling deep knee flexion and maximum quadriceps overload with minimal spinal fatigue.',
    instructions: [
      'Position your upper back and shoulders flush against the hack squat pads with feet placed shoulder-width apart near the middle-lower platform.',
      'Unlatch the safeties, brace the abdomen, and descend slowly until the thighs break parallel while keeping heels grounded.',
      'Press evenly through the whole foot to extend the knees and hips smoothly without bouncing at the bottom.',
    ],
    muscleGroups: ['QUADRICEPS', 'GLUTES'],
    equipment: ['MACHINE'],
  },
  {
    slug: 'seated-calf-raise',
    title: 'Seated Calf Raise',
    description:
      'A knee-flexed plantar-flexion machine exercise specifically emphasizing the soleus muscle for fuller lower-leg development.',
    instructions: [
      'Sit upright with the balls of the feet on the platform and the thigh pad secured snugly just above the knees.',
      'Release the lever and lower the heels slowly into a deep ankle stretch for one full second.',
      'Drive through the balls of the feet to full peak contraction, pause briefly, and repeat with strict control.',
    ],
    muscleGroups: ['CALVES'],
    equipment: ['MACHINE'],
  },
  {
    slug: 'incline-barbell-bench-press',
    title: 'Incline Barbell Bench Press',
    description:
      'A compound upper-chest barbell press performed on a 30-degree incline bench to overload the clavicular pectorals and anterior deltoids.',
    instructions: [
      'Set a bench to roughly 30 degrees, retract the shoulder blades into the pad, and grip the barbell slightly wider than shoulder width.',
      'Unrack over the upper chest, inhale and brace, then lower the bar under control to the upper sternum with elbows tucked around 45 degrees.',
      'Press the bar back upward and slightly back over the shoulders until the elbows reach controlled extension.',
    ],
    muscleGroups: ['CHEST', 'SHOULDERS', 'TRICEPS'],
    equipment: ['BARBELL', 'BENCH'],
  },
  {
    slug: 'chest-supported-machine-row',
    title: 'Chest-Supported Machine Row',
    description:
      'A stabilized horizontal pulling movement eliminating lower-back fatigue to build dense mid-back, rhomboid, and lat musculature.',
    instructions: [
      'Adjust the seat and chest pad so your chest stays braced throughout the pull and you can reach the handles with straight arms.',
      'Drive the elbows backward while keeping shoulders down away from the ears and squeezing the shoulder blades together.',
      'Hold the peak contraction for a beat, then extend the arms slowly into a full scapular stretch.',
    ],
    muscleGroups: ['BACK', 'REAR_SHOULDERS', 'BICEPS'],
    equipment: ['MACHINE'],
  },
  {
    slug: 'straight-arm-cable-pulldown',
    title: 'Straight-Arm Cable Pulldown',
    description:
      'A single-joint shoulder-extension cable movement isolating the latissimus dorsi without biceps fatigue limiting the set.',
    instructions: [
      'Attach a straight bar or rope to a high pulley, step back slightly, and hinge forward 15 to 20 degrees with a soft bend locked in the elbows.',
      'Depress the shoulder blades and sweep the bar in an arc down toward the upper thighs using the lats.',
      'Pause at the bottom with lats fully shortened, then let the cable guide the arms smoothly back to overhead stretch.',
    ],
    muscleGroups: ['BACK', 'CORE'],
    equipment: ['CABLE_MACHINE'],
  },
  {
    slug: 'cable-lateral-raise',
    title: 'Cable Lateral Raise',
    description:
      'A constant-tension single-arm cable raise targeting the medial deltoid through its lengthened and mid-range positions.',
    instructions: [
      'Set a single-handle cable pulley near wrist or mid-thigh height and stand side-on holding the handle with your outside hand.',
      'Keep a slight elbow bend and raise the arm out to the side in the scapular plane until parallel with the floor.',
      'Lower the cable slowly across the front of the body under full tension without shrugging the trap.',
    ],
    muscleGroups: ['SHOULDERS'],
    equipment: ['CABLE_MACHINE'],
  },
  {
    slug: 'reverse-pec-deck-fly',
    title: 'Reverse Pec Deck Fly',
    description:
      'A machine horizontal-abduction exercise isolating the posterior deltoids and upper back for balanced shoulder health and posture.',
    instructions: [
      'Sit facing the chest pad with handles set at shoulder height and grip them with neutral or pronated palms and softly bent elbows.',
      'Sweep the arms outward and backward in a wide arc focusing on moving from the rear shoulders rather than pinching the mid-back early.',
      'Control the return back to the front without letting the weight stack slam between repetitions.',
    ],
    muscleGroups: ['REAR_SHOULDERS', 'BACK'],
    equipment: ['MACHINE'],
  },
  {
    slug: 'incline-dumbbell-curl',
    title: 'Incline Dumbbell Curl',
    description:
      'A seated incline curl placing the shoulder in extension to overload the long head of the biceps in a fully stretched position.',
    instructions: [
      'Set an adjustable bench to 45 to 60 degrees, lean back with shoulders pinned to the pad, and let dumbbells hang straight down.',
      'Keep upper arms anchored perpendicular to the floor as you supinate the palms and curl the dumbbells smoothly toward the shoulders.',
      'Lower under a two-to-three-second eccentric into full elbow extension without swinging the torso.',
    ],
    muscleGroups: ['BICEPS', 'FOREARMS'],
    equipment: ['DUMBBELL', 'BENCH'],
  },
  {
    slug: 'hammer-curl',
    title: 'Dumbbell Hammer Curl',
    description:
      'A neutral-grip elbow-flexion exercise targeting the brachialis, brachioradialis, and biceps for balanced upper-arm and forearm thickness.',
    instructions: [
      'Stand tall holding dumbbells at your sides with palms facing inward toward the thighs.',
      'Keep elbows tucked beside the ribs and curl the weights upward while maintaining neutral wrists throughout.',
      'Squeeze briefly at the top, then lower smoothly to full arm extension without leaning back.',
    ],
    muscleGroups: ['BICEPS', 'FOREARMS'],
    equipment: ['DUMBBELL'],
  },
  {
    slug: 'overhead-cable-triceps-extension',
    title: 'Overhead Cable Triceps Extension',
    description:
      'A stretch-mediated cable triceps exercise emphasizing the long head of the triceps through smooth, constant resistance.',
    instructions: [
      'Attach a rope to a low or mid-height cable pulley, face away, and bring the handles overhead with elbows pointing forward and up.',
      'Lean forward slightly to stabilize the torso and extend the elbows fully without flaring them wide.',
      'Bend the elbows slowly behind the head into a deep triceps stretch before initiating the next rep.',
    ],
    muscleGroups: ['TRICEPS'],
    equipment: ['CABLE_MACHINE'],
  },
  {
    slug: 'hanging-knee-raise',
    title: 'Hanging Knee Raise',
    description:
      'A suspended anterior-core exercise emphasizing posterior pelvic tilt to build strong lower abdominals and grip endurance.',
    instructions: [
      'Hang from a pull-up bar with a shoulder-width overhand grip, lats lightly engaged to stop body swing.',
      'Exhale and curl the pelvis upward as you draw the knees toward the chest rather than simply lifting the legs with hip flexors.',
      'Lower the legs slowly to a dead hang with zero momentum before the next repetition.',
    ],
    muscleGroups: ['CORE', 'FOREARMS'],
    equipment: ['PULL_BAR', 'BODYWEIGHT'],
  },
  {
    slug: 'pallof-press',
    title: 'Cable Pallof Press',
    description:
      'An anti-rotation core stability drill training trunk bracing and rotational force resistance for athletic durability.',
    instructions: [
      'Stand side-on to a chest-height cable handle, step out to create tension, and hold the handle centered at the sternum with both hands.',
      'Brace the abs and glutes tightly, then press the hands straight forward until the arms are fully extended without letting the cable twist your torso.',
      'Hold for two seconds at full extension, return smoothly to the chest, and repeat equally on both sides.',
    ],
    muscleGroups: ['CORE', 'SHOULDERS'],
    equipment: ['CABLE_MACHINE'],
  },
  {
    slug: 'dumbbell-walking-lunge',
    title: 'Dumbbell Walking Lunge',
    description:
      'A dynamic unilateral lower-body movement combining quad and glute hypertrophy with hip stability and cardiovascular work capacity.',
    instructions: [
      'Hold dumbbells at your sides, stand tall, and take a controlled forward stride keeping the torso upright and braced.',
      'Lower the trailing knee toward the floor until both knees approach 90 degrees while keeping the front knee aligned over the toes.',
      'Drive through the front foot to bring the back leg smoothly into the next forward step across the gym floor.',
    ],
    muscleGroups: ['QUADRICEPS', 'GLUTES', 'HAMSTRINGS', 'CALVES'],
    equipment: ['DUMBBELL'],
  },
];

interface CuratedIngredientSpec {
  readonly slug: string;
  readonly title: string;
  readonly allergenCodes: readonly string[];
  readonly dietaryTags: readonly string[];
}

export const CURATED_ADDITIONAL_INGREDIENTS: readonly CuratedIngredientSpec[] =
  [
    {
      slug: 'turkey-breast',
      title: 'Turkey Breast',
      allergenCodes: [],
      dietaryTags: ['high_protein', 'lean_poultry'],
    },
    {
      slug: 'lean-ground-beef',
      title: 'Lean Ground Beef',
      allergenCodes: [],
      dietaryTags: ['high_protein', 'red_meat'],
    },
    {
      slug: 'cottage-cheese',
      title: 'Low-Fat Cottage Cheese',
      allergenCodes: ['MILK'],
      dietaryTags: ['high_protein', 'dairy', 'slow_digesting'],
    },
    {
      slug: 'egg-whites',
      title: 'Egg Whites',
      allergenCodes: ['EGG'],
      dietaryTags: ['high_protein', 'low_fat'],
    },
    {
      slug: 'whey-protein',
      title: 'Whey Protein Isolate',
      allergenCodes: ['MILK'],
      dietaryTags: ['high_protein', 'fast_digesting', 'sports_nutrition'],
    },
    {
      slug: 'basmati-rice',
      title: 'Basmati Rice',
      allergenCodes: [],
      dietaryTags: ['complex_carb', 'gluten_free'],
    },
    {
      slug: 'whole-wheat-bread',
      title: 'Whole Wheat Bread',
      allergenCodes: ['WHEAT'],
      dietaryTags: ['whole_grain', 'fiber'],
    },
    {
      slug: 'blueberries',
      title: 'Blueberries',
      allergenCodes: [],
      dietaryTags: ['fruit', 'antioxidant'],
    },
    {
      slug: 'apple',
      title: 'Apple',
      allergenCodes: [],
      dietaryTags: ['fruit', 'fiber'],
    },
    {
      slug: 'dates',
      title: 'Medjool Dates',
      allergenCodes: [],
      dietaryTags: ['fast_carb', 'natural_energy'],
    },
    {
      slug: 'honey',
      title: 'Pure Honey',
      allergenCodes: [],
      dietaryTags: ['fast_carb', 'pre_workout'],
    },
    {
      slug: 'mixed-greens',
      title: 'Mixed Salad Greens',
      allergenCodes: [],
      dietaryTags: ['vegetable', 'low_calorie'],
    },
    {
      slug: 'almonds',
      title: 'Raw Almonds',
      allergenCodes: ['TREE_NUT'],
      dietaryTags: ['healthy_fat', 'vitamin_e'],
    },
    {
      slug: 'peanut-butter',
      title: 'Natural Peanut Butter',
      allergenCodes: ['PEANUT'],
      dietaryTags: ['healthy_fat', 'calorie_dense'],
    },
    {
      slug: 'avocado',
      title: 'Hass Avocado',
      allergenCodes: [],
      dietaryTags: ['healthy_fat', 'fiber'],
    },
    {
      slug: 'olive-oil',
      title: 'Extra Virgin Olive Oil',
      allergenCodes: [],
      dietaryTags: ['healthy_fat', 'mediterranean'],
    },
  ];

interface CuratedFoodSpec {
  readonly slug: string;
  readonly ingredientSlug: string;
  readonly title: string;
  readonly description: string;
  readonly preparation: string;
  readonly preparationState: 'RAW' | 'COOKED' | 'READY_TO_EAT';
  readonly prepMinutes: number;
  readonly energyKcal100g: number;
  readonly proteinG100g: number;
  readonly carbohydrateG100g: number;
  readonly fatG100g: number;
  readonly fiberG100g: number;
  readonly usdaFdcId: number;
  readonly exchangeGroupSlug:
    | 'protein-options'
    | 'carbohydrate-options'
    | 'vegetable-options'
    | 'healthy-fat-options';
  readonly portionGPerUnit: number;
  readonly displayPortion: string;
}

export const CURATED_ADDITIONAL_FOODS: readonly CuratedFoodSpec[] = [
  {
    slug: 'turkey-breast-roasted',
    ingredientSlug: 'turkey-breast',
    title: 'Roasted Turkey Breast',
    description:
      'Skinless oven-roasted turkey breast delivering ultra-lean complete protein for muscle retention and recovery.',
    preparation:
      'Season lightly and roast skinless turkey breast until internal temperature reaches 74°C, then slice.',
    preparationState: 'COOKED',
    prepMinutes: 25,
    energyKcal100g: 147,
    proteinG100g: 30.1,
    carbohydrateG100g: 0,
    fatG100g: 2.08,
    fiberG100g: 0,
    usdaFdcId: 171098,
    exchangeGroupSlug: 'protein-options',
    portionGPerUnit: 100,
    displayPortion: '100 g cooked',
  },
  {
    slug: 'lean-ground-beef-cooked',
    ingredientSlug: 'lean-ground-beef',
    title: 'Cooked 93% Lean Ground Beef',
    description:
      'Pan-browned 93% lean ground beef providing highly bioavailable protein, iron, zinc, and dietary creatine.',
    preparation:
      'Cook 93% lean ground beef in a non-stick skillet until browned through and drain any excess liquid.',
    preparationState: 'COOKED',
    prepMinutes: 12,
    energyKcal100g: 209,
    proteinG100g: 25.6,
    carbohydrateG100g: 0,
    fatG100g: 11.2,
    fiberG100g: 0,
    usdaFdcId: 174030,
    exchangeGroupSlug: 'protein-options',
    portionGPerUnit: 100,
    displayPortion: '100 g cooked',
  },
  {
    slug: 'cottage-cheese-lowfat',
    ingredientSlug: 'cottage-cheese',
    title: 'Low-Fat Cottage Cheese (2%)',
    description:
      'Slow-digesting casein-rich dairy protein ideal for sustained satiety and overnight muscle protein synthesis.',
    preparation: 'Serve chilled straight from the container.',
    preparationState: 'READY_TO_EAT',
    prepMinutes: 0,
    energyKcal100g: 81,
    proteinG100g: 10.45,
    carbohydrateG100g: 4.76,
    fatG100g: 2.27,
    fiberG100g: 0,
    usdaFdcId: 173417,
    exchangeGroupSlug: 'protein-options',
    portionGPerUnit: 150,
    displayPortion: '150 g bowl',
  },
  {
    slug: 'egg-whites-cooked',
    ingredientSlug: 'egg-whites',
    title: 'Cooked Egg Whites',
    description:
      'Virtually pure, fat-free egg albumin protein ideal for boosting meal protein without excess calories.',
    preparation:
      'Scramble liquid or separated egg whites gently over medium-low heat until set.',
    preparationState: 'COOKED',
    prepMinutes: 5,
    energyKcal100g: 52,
    proteinG100g: 10.9,
    carbohydrateG100g: 0.73,
    fatG100g: 0.17,
    fiberG100g: 0,
    usdaFdcId: 172183,
    exchangeGroupSlug: 'protein-options',
    portionGPerUnit: 150,
    displayPortion: '150 g (~4 egg whites)',
  },
  {
    slug: 'whey-protein-isolate',
    ingredientSlug: 'whey-protein',
    title: 'Whey Protein Isolate',
    description:
      'Fast-digesting, leucine-rich whey protein isolate formulated for convenient peri-workout recovery.',
    preparation:
      'Mix one 30 g scoop thoroughly with cold water or stir into warm oats.',
    preparationState: 'READY_TO_EAT',
    prepMinutes: 1,
    energyKcal100g: 370,
    proteinG100g: 85.0,
    carbohydrateG100g: 3.5,
    fatG100g: 1.5,
    fiberG100g: 0,
    usdaFdcId: 173177,
    exchangeGroupSlug: 'protein-options',
    portionGPerUnit: 30,
    displayPortion: '30 g (1 scoop)',
  },
  {
    slug: 'basmati-rice-cooked',
    ingredientSlug: 'basmati-rice',
    title: 'Cooked White Basmati Rice',
    description:
      'Light, easily digested long-grain carbohydrate ideal for replenishing muscle glycogen around hard training.',
    preparation:
      'Rinse basmati rice, simmer in water until tender and fluffy, then weigh cooked portion.',
    preparationState: 'COOKED',
    prepMinutes: 18,
    energyKcal100g: 130,
    proteinG100g: 2.69,
    carbohydrateG100g: 28.17,
    fatG100g: 0.28,
    fiberG100g: 0.4,
    usdaFdcId: 169757,
    exchangeGroupSlug: 'carbohydrate-options',
    portionGPerUnit: 150,
    displayPortion: '150 g cooked',
  },
  {
    slug: 'whole-wheat-bread',
    ingredientSlug: 'whole-wheat-bread',
    title: 'Whole Wheat Bread',
    description:
      'High-fiber whole-grain bread providing steady energy release and micronutrients for breakfast or pre-workout fuel.',
    preparation: 'Serve fresh or lightly toasted.',
    preparationState: 'READY_TO_EAT',
    prepMinutes: 2,
    energyKcal100g: 252,
    proteinG100g: 12.45,
    carbohydrateG100g: 42.71,
    fatG100g: 3.5,
    fiberG100g: 6.0,
    usdaFdcId: 172688,
    exchangeGroupSlug: 'carbohydrate-options',
    portionGPerUnit: 60,
    displayPortion: '60 g (2 slices)',
  },
  {
    slug: 'blueberries-raw',
    ingredientSlug: 'blueberries',
    title: 'Fresh Blueberries',
    description:
      'Antioxidant-rich low-calorie berries supporting cellular recovery and micronutrient density.',
    preparation: 'Rinse thoroughly under cold water and pat dry.',
    preparationState: 'READY_TO_EAT',
    prepMinutes: 0,
    energyKcal100g: 57,
    proteinG100g: 0.74,
    carbohydrateG100g: 14.49,
    fatG100g: 0.33,
    fiberG100g: 2.4,
    usdaFdcId: 171711,
    exchangeGroupSlug: 'carbohydrate-options',
    portionGPerUnit: 100,
    displayPortion: '100 g fresh',
  },
  {
    slug: 'apple-raw',
    ingredientSlug: 'apple',
    title: 'Fresh Apple',
    description:
      'Crisp whole fruit rich in pectin fiber for appetite control and steady blood-sugar support.',
    preparation: 'Wash thoroughly and slice with skin on.',
    preparationState: 'READY_TO_EAT',
    prepMinutes: 0,
    energyKcal100g: 52,
    proteinG100g: 0.26,
    carbohydrateG100g: 13.81,
    fatG100g: 0.17,
    fiberG100g: 2.4,
    usdaFdcId: 171688,
    exchangeGroupSlug: 'carbohydrate-options',
    portionGPerUnit: 150,
    displayPortion: '150 g (1 medium)',
  },
  {
    slug: 'medjool-dates',
    ingredientSlug: 'dates',
    title: 'Medjool Dates',
    description:
      'Natural potassium-rich fast-digesting fruit carbohydrates prized for pre-training energy without GI heaviness.',
    preparation: 'Pit and eat whole prior to training.',
    preparationState: 'READY_TO_EAT',
    prepMinutes: 0,
    energyKcal100g: 277,
    proteinG100g: 1.81,
    carbohydrateG100g: 74.97,
    fatG100g: 0.15,
    fiberG100g: 6.7,
    usdaFdcId: 168191,
    exchangeGroupSlug: 'carbohydrate-options',
    portionGPerUnit: 48,
    displayPortion: '48 g (2 Medjool dates)',
  },
  {
    slug: 'honey-raw',
    ingredientSlug: 'honey',
    title: 'Pure Natural Honey',
    description:
      'Rapidly absorbed glucose-fructose carbohydrate ideal for quick peri-workout energy and glycogen restoration.',
    preparation: 'Drizzle over toast, oats, or blend into recovery shake.',
    preparationState: 'READY_TO_EAT',
    prepMinutes: 0,
    energyKcal100g: 304,
    proteinG100g: 0.3,
    carbohydrateG100g: 82.4,
    fatG100g: 0,
    fiberG100g: 0.2,
    usdaFdcId: 169640,
    exchangeGroupSlug: 'carbohydrate-options',
    portionGPerUnit: 21,
    displayPortion: '21 g (1 tbsp)',
  },
  {
    slug: 'mixed-greens-raw',
    ingredientSlug: 'mixed-greens',
    title: 'Fresh Mixed Salad Greens',
    description:
      'High-volume, low-calorie leafy greens supplying folate, vitamin K, potassium, and meal satiety.',
    preparation: 'Wash and toss fresh salad greens before serving.',
    preparationState: 'READY_TO_EAT',
    prepMinutes: 2,
    energyKcal100g: 20,
    proteinG100g: 1.8,
    carbohydrateG100g: 3.3,
    fatG100g: 0.2,
    fiberG100g: 1.8,
    usdaFdcId: 169249,
    exchangeGroupSlug: 'vegetable-options',
    portionGPerUnit: 100,
    displayPortion: '100 g fresh',
  },
  {
    slug: 'almonds-raw',
    ingredientSlug: 'almonds',
    title: 'Raw Whole Almonds',
    description:
      'Nutrient-dense tree nuts rich in monounsaturated fats, vitamin E, magnesium, and plant fiber.',
    preparation: 'Portion raw unsalted almonds by weight.',
    preparationState: 'READY_TO_EAT',
    prepMinutes: 0,
    energyKcal100g: 579,
    proteinG100g: 21.15,
    carbohydrateG100g: 21.55,
    fatG100g: 49.93,
    fiberG100g: 12.5,
    usdaFdcId: 170567,
    exchangeGroupSlug: 'healthy-fat-options',
    portionGPerUnit: 20,
    displayPortion: '20 g (~16 almonds)',
  },
  {
    slug: 'peanut-butter-smooth',
    ingredientSlug: 'peanut-butter',
    title: 'Natural Smooth Peanut Butter',
    description:
      'Calorie-dense roasted peanut spread supplying healthy fats and extra energy for athletic recovery.',
    preparation: 'Stir well and measure by weight.',
    preparationState: 'READY_TO_EAT',
    prepMinutes: 0,
    energyKcal100g: 588,
    proteinG100g: 21.93,
    carbohydrateG100g: 23.98,
    fatG100g: 49.54,
    fiberG100g: 5.0,
    usdaFdcId: 172470,
    exchangeGroupSlug: 'healthy-fat-options',
    portionGPerUnit: 20,
    displayPortion: '20 g (~1 tbsp)',
  },
  {
    slug: 'avocado-raw',
    ingredientSlug: 'avocado',
    title: 'Fresh Hass Avocado',
    description:
      'Heart-healthy monounsaturated fat and potassium source supporting hormonal balance and nutrient absorption.',
    preparation: 'Halve, pit, and slice fresh avocado.',
    preparationState: 'READY_TO_EAT',
    prepMinutes: 2,
    energyKcal100g: 160,
    proteinG100g: 2.0,
    carbohydrateG100g: 8.53,
    fatG100g: 14.66,
    fiberG100g: 6.7,
    usdaFdcId: 171705,
    exchangeGroupSlug: 'healthy-fat-options',
    portionGPerUnit: 70,
    displayPortion: '70 g (half medium)',
  },
  {
    slug: 'olive-oil-extra-virgin',
    ingredientSlug: 'olive-oil',
    title: 'Extra Virgin Olive Oil',
    description:
      'Polyphenol-rich cold-pressed olive oil for clean anti-inflammatory monounsaturated fat intake.',
    preparation: 'Drizzle over cooked meals or fresh salads.',
    preparationState: 'READY_TO_EAT',
    prepMinutes: 0,
    energyKcal100g: 884,
    proteinG100g: 0,
    carbohydrateG100g: 0,
    fatG100g: 100.0,
    fiberG100g: 0,
    usdaFdcId: 171413,
    exchangeGroupSlug: 'healthy-fat-options',
    portionGPerUnit: 10,
    displayPortion: '10 g (~1 tbsp)',
  },
];

interface CuratedMealSpec {
  readonly slug: string;
  readonly sectionSlug:
    'breakfast' | 'lunch' | 'dinner' | 'snack' | 'pre-workout' | 'post-workout';
  readonly title: string;
  readonly items: readonly {
    readonly foodSlug: string;
    readonly foodSectionSlug:
      | 'protein-options'
      | 'carbohydrate-options'
      | 'vegetable-options'
      | 'healthy-fat-options';
    readonly exchangeUnits: number;
  }[];
}

export const CURATED_ADDITIONAL_MEALS: readonly CuratedMealSpec[] = [
  // Breakfasts (+3 -> 5 total with existing 2)
  {
    slug: 'egg-white-avocado-toast',
    sectionSlug: 'breakfast',
    title: 'Egg White, Whole Egg & Avocado Toast',
    items: [
      {
        foodSlug: 'egg-whites-cooked',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1.5,
      },
      {
        foodSlug: 'hard-boiled-egg',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1,
      },
      {
        foodSlug: 'whole-wheat-bread',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
      },
      {
        foodSlug: 'avocado-raw',
        foodSectionSlug: 'healthy-fat-options',
        exchangeUnits: 0.75,
      },
      {
        foodSlug: 'spinach-cooked',
        foodSectionSlug: 'vegetable-options',
        exchangeUnits: 1,
      },
    ],
  },
  {
    slug: 'protein-berry-oats-bowl',
    sectionSlug: 'breakfast',
    title: 'Whey Protein & Blueberry Power Oats',
    items: [
      {
        foodSlug: 'rolled-oats-dry',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1.25,
      },
      {
        foodSlug: 'whey-protein-isolate',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1,
      },
      {
        foodSlug: 'blueberries-raw',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
      },
      {
        foodSlug: 'almonds-raw',
        foodSectionSlug: 'healthy-fat-options',
        exchangeUnits: 0.75,
      },
    ],
  },
  {
    slug: 'cottage-cheese-berry-toast',
    sectionSlug: 'breakfast',
    title: 'Cottage Cheese, Blueberries & Almond Toast',
    items: [
      {
        foodSlug: 'cottage-cheese-lowfat',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1.5,
      },
      {
        foodSlug: 'whole-wheat-bread',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
      },
      {
        foodSlug: 'blueberries-raw',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
      },
      {
        foodSlug: 'almonds-raw',
        foodSectionSlug: 'healthy-fat-options',
        exchangeUnits: 0.75,
      },
    ],
  },

  // Lunches (+3 -> 5 total with existing 2)
  {
    slug: 'turkey-basmati-avocado-bowl',
    sectionSlug: 'lunch',
    title: 'Roasted Turkey, Basmati Rice & Avocado Bowl',
    items: [
      {
        foodSlug: 'turkey-breast-roasted',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1.5,
      },
      {
        foodSlug: 'basmati-rice-cooked',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1.25,
      },
      {
        foodSlug: 'avocado-raw',
        foodSectionSlug: 'healthy-fat-options',
        exchangeUnits: 0.75,
      },
      {
        foodSlug: 'mixed-greens-raw',
        foodSectionSlug: 'vegetable-options',
        exchangeUnits: 1,
      },
    ],
  },
  {
    slug: 'lean-beef-potato-broccoli-plate',
    sectionSlug: 'lunch',
    title: 'Lean Ground Beef, Baked Potato & Broccoli Plate',
    items: [
      {
        foodSlug: 'lean-ground-beef-cooked',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1.5,
      },
      {
        foodSlug: 'potato-baked',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1.5,
      },
      {
        foodSlug: 'broccoli-cooked',
        foodSectionSlug: 'vegetable-options',
        exchangeUnits: 1.25,
      },
      {
        foodSlug: 'olive-oil-extra-virgin',
        foodSectionSlug: 'healthy-fat-options',
        exchangeUnits: 0.5,
      },
    ],
  },
  {
    slug: 'chicken-quinoa-greens-salad',
    sectionSlug: 'lunch',
    title: 'Roasted Chicken, Quinoa & Mixed Greens Power Bowl',
    items: [
      {
        foodSlug: 'chicken-breast-roasted',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1.5,
      },
      {
        foodSlug: 'quinoa-cooked',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
      },
      {
        foodSlug: 'mixed-greens-raw',
        foodSectionSlug: 'vegetable-options',
        exchangeUnits: 1.5,
      },
      {
        foodSlug: 'olive-oil-extra-virgin',
        foodSectionSlug: 'healthy-fat-options',
        exchangeUnits: 1,
      },
    ],
  },

  // Dinners (+3 -> 5 total with existing 2)
  {
    slug: 'turkey-sweet-potato-broccoli-dinner',
    sectionSlug: 'dinner',
    title: 'Roasted Turkey, Sweet Potato & Broccoli Dinner',
    items: [
      {
        foodSlug: 'turkey-breast-roasted',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1.5,
      },
      {
        foodSlug: 'sweet-potato-baked',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1.25,
      },
      {
        foodSlug: 'broccoli-cooked',
        foodSectionSlug: 'vegetable-options',
        exchangeUnits: 1.25,
      },
      {
        foodSlug: 'olive-oil-extra-virgin',
        foodSectionSlug: 'healthy-fat-options',
        exchangeUnits: 0.75,
      },
    ],
  },
  {
    slug: 'beef-basmati-spinach-skillet',
    sectionSlug: 'dinner',
    title: 'Lean Beef, Basmati Rice & Spinach Skillet',
    items: [
      {
        foodSlug: 'lean-ground-beef-cooked',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1.5,
      },
      {
        foodSlug: 'basmati-rice-cooked',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1.25,
      },
      {
        foodSlug: 'spinach-cooked',
        foodSectionSlug: 'vegetable-options',
        exchangeUnits: 1.25,
      },
      {
        foodSlug: 'avocado-raw',
        foodSectionSlug: 'healthy-fat-options',
        exchangeUnits: 0.5,
      },
    ],
  },
  {
    slug: 'salmon-potato-greens-plate',
    sectionSlug: 'dinner',
    title: 'Wild Salmon, Baked Potato & Mixed Greens Plate',
    items: [
      {
        foodSlug: 'wild-atlantic-salmon-cooked',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1.5,
      },
      {
        foodSlug: 'potato-baked',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1.25,
      },
      {
        foodSlug: 'mixed-greens-raw',
        foodSectionSlug: 'vegetable-options',
        exchangeUnits: 1.5,
      },
      {
        foodSlug: 'olive-oil-extra-virgin',
        foodSectionSlug: 'healthy-fat-options',
        exchangeUnits: 0.5,
      },
    ],
  },

  // Snacks (+3 -> 5 total with existing 2)
  {
    slug: 'cottage-cheese-berries-almonds-snack',
    sectionSlug: 'snack',
    title: 'Cottage Cheese, Blueberries & Almonds Bowl',
    items: [
      {
        foodSlug: 'cottage-cheese-lowfat',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1.25,
      },
      {
        foodSlug: 'blueberries-raw',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
      },
      {
        foodSlug: 'almonds-raw',
        foodSectionSlug: 'healthy-fat-options',
        exchangeUnits: 0.75,
      },
    ],
  },
  {
    slug: 'apple-peanut-butter-yogurt-snack',
    sectionSlug: 'snack',
    title: 'Fresh Apple, Peanut Butter & Greek Yogurt',
    items: [
      {
        foodSlug: 'plain-nonfat-greek-yogurt',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1.25,
      },
      {
        foodSlug: 'apple-raw',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
      },
      {
        foodSlug: 'peanut-butter-smooth',
        foodSectionSlug: 'healthy-fat-options',
        exchangeUnits: 0.75,
      },
    ],
  },
  {
    slug: 'whey-oats-peanut-butter-snack',
    sectionSlug: 'snack',
    title: 'Whey Isolate, Oats & Peanut Butter Shake',
    items: [
      {
        foodSlug: 'whey-protein-isolate',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1,
      },
      {
        foodSlug: 'rolled-oats-dry',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 0.75,
      },
      {
        foodSlug: 'peanut-butter-smooth',
        foodSectionSlug: 'healthy-fat-options',
        exchangeUnits: 1,
      },
    ],
  },

  // Pre-Workout (+2 -> 4 total with existing 2)
  {
    slug: 'dates-banana-whey-pre-workout',
    sectionSlug: 'pre-workout',
    title: 'Medjool Dates, Banana & Whey Fuel',
    items: [
      {
        foodSlug: 'whey-protein-isolate',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 0.75,
      },
      {
        foodSlug: 'banana-raw',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
      },
      {
        foodSlug: 'medjool-dates',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
      },
    ],
  },
  {
    slug: 'wheat-toast-honey-egg-whites-pre-workout',
    sectionSlug: 'pre-workout',
    title: 'Whole Wheat Toast, Honey & Egg Whites',
    items: [
      {
        foodSlug: 'egg-whites-cooked',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1.25,
      },
      {
        foodSlug: 'whole-wheat-bread',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
      },
      {
        foodSlug: 'honey-raw',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
      },
    ],
  },

  // Post-Workout (+2 -> 4 total with existing 2)
  {
    slug: 'whey-banana-honey-recovery-shake',
    sectionSlug: 'post-workout',
    title: 'Whey Isolate, Banana & Honey Recovery Shake',
    items: [
      {
        foodSlug: 'whey-protein-isolate',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1.25,
      },
      {
        foodSlug: 'banana-raw',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
      },
      {
        foodSlug: 'honey-raw',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 0.75,
      },
    ],
  },
  {
    slug: 'turkey-basmati-post-workout-bowl',
    sectionSlug: 'post-workout',
    title: 'Lean Turkey & White Basmati Recovery Bowl',
    items: [
      {
        foodSlug: 'turkey-breast-roasted',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1.25,
      },
      {
        foodSlug: 'basmati-rice-cooked',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1.5,
      },
      {
        foodSlug: 'spinach-cooked',
        foodSectionSlug: 'vegetable-options',
        exchangeUnits: 1,
      },
    ],
  },
];

/**
 * Idempotently adds curated gym exercises, USDA foods/ingredients,
 * healthy-fat exchange group, expanded exchange group versions, and real
 * athletic meals across all 6 meal sections. Never mutates existing exercises
 * or uploaded media.
 */
export async function syncCuratedCatalogExpansion(
  runner:
    | EntityManager
    | { query: (sql: string, params?: unknown[]) => Promise<unknown> },
): Promise<void> {
  const exec = (sql: string, params?: unknown[]) =>
    query(runner as EntityManager, sql, params);

  // 1. Add additional gym exercises (never touch existing exercises or their media)
  for (const ex of CURATED_ADDITIONAL_EXERCISES) {
    const [existing] = await exec(
      `SELECT id FROM exercises WHERE slug = $1 AND deleted_at IS NULL LIMIT 1`,
      [ex.slug],
    );
    if (existing) continue;

    const exId = stableUuid(`motion-curated-exercise:${ex.slug}`);
    const revId = stableUuid(`motion-curated-exercise-rev:${ex.slug}:v1`);
    const content = {
      title: ex.title,
      description: ex.description,
      instructions: [...ex.instructions],
      muscleGroups: [...ex.muscleGroups],
      equipment: [...ex.equipment],
      source: EXERCISE_SOURCE,
      mediaId: null,
    };
    await exec(
      `INSERT INTO exercises(id, slug) VALUES($1, $2) ON CONFLICT (id) DO NOTHING`,
      [exId, ex.slug],
    );
    await exec(
      `INSERT INTO exercise_revisions(id, exercise_id, version, content, media_id, status)
       VALUES($1, $2, 1, $3, NULL, 'PUBLISHED')
       ON CONFLICT (id) DO NOTHING`,
      [revId, exId, JSON.stringify(content)],
    );
  }

  // 2. Ensure base allergens exist before inserting ingredients
  const allergenRows = await exec(`SELECT code FROM allergens WHERE active`);
  const activeAllergens = new Set<string>(
    allergenRows.map((r: { code: string }) => r.code),
  );
  if (activeAllergens.size === 0) {
    // Lookups have not been seeded yet (fresh DB during initial migration run); skip nutrition expansion until seed runs.
    return;
  }

  // Detect whether Migration #53 (unified food library + meal prep steps) has already run
  const [unifiedSchema] = await exec(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'foods' AND column_name = 'category'
     ) AS has_unified`,
  );
  const isUnifiedFoods = Boolean(unifiedSchema?.has_unified);

  const ingredientSpecBySlug = new Map(
    CURATED_ADDITIONAL_INGREDIENTS.map((ing) => [ing.slug, ing]),
  );

  // 3. Add additional ingredients (only needed before Migration #53 runs)
  const ingredientIdBySlug = new Map<string, string>();
  if (!isUnifiedFoods) {
    const existingIngredients = await exec(
      `SELECT id, slug FROM ingredients WHERE NOT archived`,
    );
    for (const row of existingIngredients) {
      ingredientIdBySlug.set(row.slug, row.id);
    }

    for (const ing of CURATED_ADDITIONAL_INGREDIENTS) {
      if (ingredientIdBySlug.has(ing.slug)) continue;
      const ingId = stableUuid(`motion-curated-ingredient:${ing.slug}`);
      await exec(
        `INSERT INTO food_reference_items(id, name, kind, description)
         VALUES($1, $2, 'INGREDIENT', NULL)
         ON CONFLICT (id) DO NOTHING`,
        [ingId, foodDisplay(ing.title).name],
      );
      await exec(
        `INSERT INTO ingredients(id, slug, title, dietary_tags, verification_status)
         VALUES($1, $2, $3, $4, 'VERIFIED')
         ON CONFLICT (id) DO NOTHING`,
        [ingId, ing.slug, ing.title, [...ing.dietaryTags]],
      );
      for (const code of ing.allergenCodes) {
        if (!activeAllergens.has(code)) continue;
        await exec(
          `INSERT INTO ingredient_allergens(ingredient_id, allergen_code)
           VALUES($1, $2)
           ON CONFLICT DO NOTHING`,
          [ingId, code],
        );
      }
      ingredientIdBySlug.set(ing.slug, ingId);
    }
  }

  // 4. Add additional USDA foods
  const foodVersionIdBySlug = new Map<string, string>();
  const existingFoods = await exec(
    `SELECT f.slug, fv.id AS version_id
     FROM foods f
     JOIN LATERAL (
       SELECT id FROM food_versions
       WHERE food_id = f.id AND deleted_at IS NULL AND status = 'PUBLISHED'
       ORDER BY version DESC LIMIT 1
     ) fv ON true
     WHERE f.deleted_at IS NULL AND NOT f.archived`,
  );
  for (const row of existingFoods) {
    foodVersionIdBySlug.set(row.slug, row.version_id);
  }

  for (const food of CURATED_ADDITIONAL_FOODS) {
    if (foodVersionIdBySlug.has(food.slug)) continue;

    const foodId = stableUuid(`motion-curated-food:${food.slug}`);
    const foodVerId = stableUuid(`motion-curated-food-ver:${food.slug}:v1`);

    if (isUnifiedFoods) {
      const ingSpec = ingredientSpecBySlug.get(food.ingredientSlug);
      const curated = CURATED_FOOD_CATALOG[food.slug];
      const cleanTitle = curated?.title ?? food.title;
      const category =
        curated?.category ??
        inferFoodCategoryFromLegacy({
          slug: food.slug,
          title: cleanTitle,
          dietaryTags: ingSpec?.dietaryTags ?? [],
          proteinG100g: food.proteinG100g,
          carbohydrateG100g: food.carbohydrateG100g,
          fatG100g: food.fatG100g,
        });
      const content = {
        title: cleanTitle,
        category,
        energyKcal100g: food.energyKcal100g,
        proteinG100g: food.proteinG100g,
        carbohydrateG100g: food.carbohydrateG100g,
        fatG100g: food.fatG100g,
        fiberG100g: food.fiberG100g,
        nutrientSource: USDA_SOURCE(food.usdaFdcId),
      };
      await exec(
        `INSERT INTO food_reference_items(id, name, kind, description)
         VALUES($1, $2, 'FOOD', NULL)
         ON CONFLICT (id) DO NOTHING`,
        [foodId, cleanTitle],
      );
      await exec(
        `INSERT INTO foods(id, slug, category, dietary_tags)
         VALUES($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [foodId, food.slug, category, [...(ingSpec?.dietaryTags ?? [])]],
      );
      for (const code of ingSpec?.allergenCodes ?? []) {
        if (!activeAllergens.has(code)) continue;
        await exec(
          `INSERT INTO food_allergens(food_id, allergen_code)
           VALUES($1, $2)
           ON CONFLICT DO NOTHING`,
          [foodId, code],
        );
      }
      await exec(
        `INSERT INTO food_versions(id, food_id, version, content, media_id, status)
         VALUES($1, $2, 1, $3, NULL, 'PUBLISHED')
         ON CONFLICT (id) DO NOTHING`,
        [foodVerId, foodId, JSON.stringify(content)],
      );
      foodVersionIdBySlug.set(food.slug, foodVerId);
      continue;
    }

    const ingId = ingredientIdBySlug.get(food.ingredientSlug);
    if (!ingId) continue;
    const display = foodDisplay(food.title, food.description);
    const content = {
      title: food.title,
      description: food.description,
      preparation: food.preparation,
      preparationState: food.preparationState,
      prepMinutes: food.prepMinutes,
      energyKcal100g: food.energyKcal100g,
      proteinG100g: food.proteinG100g,
      carbohydrateG100g: food.carbohydrateG100g,
      fatG100g: food.fatG100g,
      fiberG100g: food.fiberG100g,
      nutrientSource: USDA_SOURCE(food.usdaFdcId),
      mediaId: null,
      ingredients: [{ ingredientId: ingId, quantityG: 100 }],
    };

    await exec(
      `INSERT INTO food_reference_items(id, name, kind, description)
       VALUES($1, $2, 'FOOD', $3)
       ON CONFLICT (id) DO NOTHING`,
      [foodId, display.name, display.description],
    );
    await exec(
      `INSERT INTO foods(id, slug) VALUES($1, $2) ON CONFLICT (id) DO NOTHING`,
      [foodId, food.slug],
    );
    await exec(
      `INSERT INTO food_versions(id, food_id, version, content, media_id, status)
       VALUES($1, $2, 1, $3, NULL, 'DRAFT')
       ON CONFLICT (id) DO NOTHING`,
      [foodVerId, foodId, JSON.stringify(content)],
    );
    await exec(
      `INSERT INTO food_ingredients(food_version_id, ingredient_id, quantity_g)
       VALUES($1, $2, 100)
       ON CONFLICT DO NOTHING`,
      [foodVerId, ingId],
    );
    await exec(
      `UPDATE food_versions SET status = 'PUBLISHED' WHERE id = $1 AND status = 'DRAFT'`,
      [foodVerId],
    );
    foodVersionIdBySlug.set(food.slug, foodVerId);
  }

  // 5 & 6. Ensure exchange groups & canonical meal sections
  if (isUnifiedFoods) {
    await syncCanonicalMealSectionsAndMeals(runner);
    await syncSixCanonicalFoodExchangeGroups(runner);
  } else {
    const groupConfigs: readonly {
      slug:
        | 'protein-options'
        | 'carbohydrate-options'
        | 'vegetable-options'
        | 'healthy-fat-options';
      title: string;
    }[] = [
      { slug: 'protein-options', title: 'Protein Exchange Options' },
      { slug: 'carbohydrate-options', title: 'Carbohydrate & Fruit Options' },
      { slug: 'vegetable-options', title: 'Vegetable & Greens Options' },
      { slug: 'healthy-fat-options', title: 'Healthy Fat Options' },
    ];

    for (const cfg of groupConfigs) {
      const newFoodsForGroup = CURATED_ADDITIONAL_FOODS.filter(
        (f) => f.exchangeGroupSlug === cfg.slug,
      );
      if (!newFoodsForGroup.length) continue;

      let [group] = await exec(
        `SELECT id FROM food_exchange_groups WHERE slug = $1 AND deleted_at IS NULL LIMIT 1`,
        [cfg.slug],
      );

      if (!group) {
        if (cfg.slug !== 'healthy-fat-options') {
          // Base food exchange group has not been seeded yet; skip until seed runs.
          continue;
        }
        const groupId = stableUuid(`motion-curated-food-group:${cfg.slug}`);
        await exec(
          `INSERT INTO food_exchange_groups(id, slug) VALUES($1, $2) ON CONFLICT (id) DO NOTHING`,
          [groupId, cfg.slug],
        );
        group = { id: groupId };
      }

      const [latestVer] = await exec(
        `SELECT id, version, title, status
         FROM food_exchange_group_versions
         WHERE group_id = $1 AND deleted_at IS NULL
         ORDER BY version DESC LIMIT 1`,
        [group.id],
      );

      const existingMembers: Array<{
        food_version_id: string;
        portion_g_per_unit: string | number;
        display_portion: string;
      }> = latestVer
        ? await exec(
            `SELECT food_version_id, portion_g_per_unit, display_portion
             FROM food_exchange_members
             WHERE group_version_id = $1`,
            [latestVer.id],
          )
        : [];

      const existingFoodVersionIds = new Set(
        existingMembers.map((m) => m.food_version_id),
      );
      const missingFoods = newFoodsForGroup.filter((f) => {
        const fvId = foodVersionIdBySlug.get(f.slug);
        return fvId && !existingFoodVersionIds.has(fvId);
      });
      if (!missingFoods.length) continue;

      if (latestVer && latestVer.status === 'DRAFT') {
        for (const f of missingFoods) {
          const fvId = foodVersionIdBySlug.get(f.slug)!;
          const memberId = stableUuid(
            `motion-curated-member:${cfg.slug}:v${latestVer.version}:${f.slug}`,
          );
          await exec(
            `INSERT INTO food_exchange_members(id, group_version_id, food_version_id, portion_g_per_unit, display_portion)
             VALUES($1, $2, $3, $4, $5)
             ON CONFLICT DO NOTHING`,
            [memberId, latestVer.id, fvId, f.portionGPerUnit, f.displayPortion],
          );
        }
        await exec(
          `UPDATE food_exchange_group_versions SET status = 'PUBLISHED' WHERE id = $1 AND status = 'DRAFT'`,
          [latestVer.id],
        );
        continue;
      }

      const nextVersion = latestVer ? Number(latestVer.version) + 1 : 1;
      const nextVersionId = stableUuid(
        `motion-curated-food-group-ver:${cfg.slug}:v${nextVersion}`,
      );
      await exec(
        `INSERT INTO food_exchange_group_versions(id, group_id, version, title, status)
         VALUES($1, $2, $3, $4, 'DRAFT')
         ON CONFLICT (id) DO NOTHING`,
        [nextVersionId, group.id, nextVersion, cfg.title],
      );

      // Carry over all existing members from previous version
      for (const prev of existingMembers) {
        const memberId = stableUuid(
          `motion-curated-member:${cfg.slug}:v${nextVersion}:prev:${prev.food_version_id}`,
        );
        await exec(
          `INSERT INTO food_exchange_members(id, group_version_id, food_version_id, portion_g_per_unit, display_portion)
           VALUES($1, $2, $3, $4, $5)
           ON CONFLICT DO NOTHING`,
          [
            memberId,
            nextVersionId,
            prev.food_version_id,
            prev.portion_g_per_unit,
            prev.display_portion,
          ],
        );
      }

      // Add the newly curated foods
      for (const f of missingFoods) {
        const fvId = foodVersionIdBySlug.get(f.slug)!;
        const memberId = stableUuid(
          `motion-curated-member:${cfg.slug}:v${nextVersion}:${f.slug}`,
        );
        await exec(
          `INSERT INTO food_exchange_members(id, group_version_id, food_version_id, portion_g_per_unit, display_portion)
           VALUES($1, $2, $3, $4, $5)
           ON CONFLICT DO NOTHING`,
          [memberId, nextVersionId, fvId, f.portionGPerUnit, f.displayPortion],
        );
      }

      await exec(
        `UPDATE food_exchange_group_versions SET status = 'PUBLISHED' WHERE id = $1 AND status = 'DRAFT'`,
        [nextVersionId],
      );
    }

    await syncCanonicalMealSectionsAndMeals(runner);
  }

  const sectionRows = await exec(
    `SELECT id, slug FROM meal_sections WHERE NOT archived`,
  );
  const sectionIdBySlug = new Map<string, string>(
    sectionRows.map((r: { id: string; slug: string }) => [r.slug, r.id]),
  );

  // 7. Insert curated athletic meals (DRAFT -> meal_items -> PUBLISHED)
  for (const meal of CURATED_ADDITIONAL_MEALS) {
    const [existingMeal] = await exec(
      `SELECT id FROM meals WHERE slug = $1 AND deleted_at IS NULL LIMIT 1`,
      [meal.slug],
    );
    if (existingMeal) continue;

    const sectionId = sectionIdBySlug.get(meal.sectionSlug);
    if (!sectionId) continue;

    const resolvedItems: Array<{
      memberId: string;
      exchangeUnits: number;
      position: number;
    }> = [];
    let ready = true;

    for (let position = 0; position < meal.items.length; position++) {
      const item = meal.items[position];
      const effectiveGroupSlug = isUnifiedFoods
        ? resolveCanonicalExchangeGroupSlug(item.foodSlug, item.foodSectionSlug)
        : item.foodSectionSlug;
      const [member] = await exec(
        `SELECT fem.id
         FROM food_exchange_members fem
         JOIN food_exchange_group_versions gv ON gv.id = fem.group_version_id
         JOIN food_exchange_groups g ON g.id = gv.group_id
         JOIN food_versions fv ON fv.id = fem.food_version_id
         JOIN foods f ON f.id = fv.food_id
         WHERE f.slug = $1
           AND g.slug = $2
           AND (to_jsonb(fem)->>'deleted_at') IS NULL
           AND f.deleted_at IS NULL
           AND NOT f.archived
           AND g.deleted_at IS NULL
           AND NOT g.archived
           AND fv.deleted_at IS NULL
           AND fv.status = 'PUBLISHED'
           AND gv.deleted_at IS NULL
           AND gv.status = 'PUBLISHED'
         ORDER BY gv.version DESC, fv.version DESC
         LIMIT 1`,
        [item.foodSlug, effectiveGroupSlug],
      );
      if (!member?.id) {
        ready = false;
        break;
      }
      resolvedItems.push({
        memberId: member.id,
        exchangeUnits: item.exchangeUnits,
        position,
      });
    }
    if (!ready) continue;

    const mealId = stableUuid(`motion-curated-meal:${meal.slug}`);
    const mealVerId = stableUuid(`motion-curated-meal-ver:${meal.slug}:v1`);

    await exec(
      `INSERT INTO meals(id, slug) VALUES($1, $2) ON CONFLICT (id) DO NOTHING`,
      [mealId, meal.slug],
    );
    if (isUnifiedFoods) {
      const steps = [...(CURATED_MEAL_PREPARATION_STEPS[meal.slug] ?? [])];
      await exec(
        `INSERT INTO meal_versions(id, meal_id, version, section_id, title, preparation_steps, status, availability_status)
         VALUES($1, $2, 1, $3, $4, $5, 'DRAFT', 'AVAILABLE')
         ON CONFLICT (id) DO NOTHING`,
        [mealVerId, mealId, sectionId, meal.title, steps],
      );
    } else {
      await exec(
        `INSERT INTO meal_versions(id, meal_id, version, section_id, title, status, availability_status)
         VALUES($1, $2, 1, $3, $4, 'DRAFT', 'AVAILABLE')
         ON CONFLICT (id) DO NOTHING`,
        [mealVerId, mealId, sectionId, meal.title],
      );
    }
    for (const item of resolvedItems) {
      await exec(
        `INSERT INTO meal_items(meal_version_id, default_exchange_member_id, exchange_units, position)
         VALUES($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [mealVerId, item.memberId, item.exchangeUnits, item.position],
      );
    }
    await exec(
      `UPDATE meal_versions SET status = 'PUBLISHED' WHERE id = $1 AND status = 'DRAFT'`,
      [mealVerId],
    );
  }
}

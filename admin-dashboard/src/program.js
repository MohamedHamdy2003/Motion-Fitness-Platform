export const GYM_EQUIPMENT_OPTIONS = [
  { code: 'BARBELL', label: 'بار (Barbell)' },
  { code: 'DUMBBELL', label: 'دمبل (Dumbbell)' },
  { code: 'CABLE_MACHINE', label: 'جهاز كيبل (Cable)' },
  { code: 'MACHINE', label: 'جهاز جيم (Machine)' },
  { code: 'BENCH', label: 'بنش (Bench)' },
  { code: 'PULL_BAR', label: 'عقلة / بار سحب (Pull Bar)' },
  { code: 'BODYWEIGHT', label: 'وزن الجسم داخل الجيم' },
];

export const MUSCLE_GROUP_OPTIONS = [
  { code: 'CHEST', label: 'الصدر' },
  { code: 'BACK', label: 'الظهر' },
  { code: 'SHOULDERS', label: 'الأكتاف' },
  { code: 'REAR_SHOULDERS', label: 'الأكتاف الخلفية' },
  { code: 'BICEPS', label: 'البايسبس' },
  { code: 'TRICEPS', label: 'الترايسبس' },
  { code: 'FOREARMS', label: 'السواعد' },
  { code: 'QUADRICEPS', label: 'الفخذ الأمامي' },
  { code: 'HAMSTRINGS', label: 'الفخذ الخلفي' },
  { code: 'GLUTES', label: 'الأرداف (Glutes)' },
  { code: 'CALVES', label: 'السمانة (Calves)' },
  { code: 'CORE', label: 'البطن والجذع (Core)' },
];

export const FOOD_CATEGORY_OPTIONS = [
  { code: 'PROTEIN', value: 'PROTEIN', label: 'البروتينات (Proteins)' },
  {
    code: 'CARBOHYDRATES',
    value: 'CARBOHYDRATES',
    label: 'الكربوهيدرات والحبوب (Carbohydrates)',
  },
  {
    code: 'HEALTHY_FATS',
    value: 'HEALTHY_FATS',
    label: 'الدهون الصحية (Healthy Fats)',
  },
  { code: 'VEGETABLES', value: 'VEGETABLES', label: 'الخضروات (Vegetables)' },
  { code: 'FRUITS', value: 'FRUITS', label: 'الفواكه (Fruits)' },
  { code: 'DAIRY', value: 'DAIRY', label: 'الألبان ومنتجاتها (Dairy)' },
  { code: 'LEGUMES', value: 'LEGUMES', label: 'البقوليات (Legumes)' },
  {
    code: 'CONDIMENTS_SWEETENERS',
    value: 'CONDIMENTS_SWEETENERS',
    label: 'الإضافات والمحليات (Condiments & Sweeteners)',
  },
];

const FOOD_CATEGORY_SHORT_MAP = {
  PROTEIN: 'البروتينات',
  CARBOHYDRATES: 'الكربوهيدرات والحبوب',
  HEALTHY_FATS: 'الدهون الصحية',
  VEGETABLES: 'الخضروات',
  FRUITS: 'الفواكه',
  DAIRY: 'الألبان ومنتجاتها',
  LEGUMES: 'البقوليات',
  CONDIMENTS_SWEETENERS: 'الإضافات والمحليات',
};

export const foodCategoryLabel = (code) =>
  FOOD_CATEGORY_SHORT_MAP[String(code || '').toUpperCase()] ||
  readableCode(code);

export const MAIN_MEAL_TYPES = ['BREAKFAST', 'LUNCH', 'DINNER'];
export const FLEXIBLE_MEAL_TYPES = ['SNACK', 'PRE_WORKOUT', 'POST_WORKOUT'];
export const TIMELESS_MEAL_TYPES = ['PRE_WORKOUT', 'POST_WORKOUT'];

export const isTimelessMealType = (mealType) =>
  TIMELESS_MEAL_TYPES.includes(mealType);

export function defaultMealTime(mealType) {
  switch (mealType) {
    case 'BREAKFAST':
      return '08:00';
    case 'LUNCH':
      return '13:00';
    case 'DINNER':
      return '20:30';
    case 'SNACK':
      return '16:30';
    case 'PRE_WORKOUT':
    case 'POST_WORKOUT':
      return null;
    default:
      return '12:00';
  }
}

export const MEAL_TYPE_OPTIONS = [
  { value: 'BREAKFAST', label: 'الإفطار (BREAKFAST)' },
  { value: 'LUNCH', label: 'الغداء (LUNCH)' },
  { value: 'DINNER', label: 'العشاء (DINNER)' },
  { value: 'SNACK', label: 'وجبة خفيفة (SNACK)' },
  { value: 'PRE_WORKOUT', label: 'قبل التمرين (PRE_WORKOUT)' },
  { value: 'POST_WORKOUT', label: 'بعد التمرين (POST_WORKOUT)' },
];

export function nextDefaultMealType(existingMeals = []) {
  const used = new Set(existingMeals.map((m) => m.mealType));
  for (const main of MAIN_MEAL_TYPES) {
    if (!used.has(main)) return main;
  }
  return 'SNACK';
}

const GYM_EQUIPMENT_MAP = Object.fromEntries(
  GYM_EQUIPMENT_OPTIONS.map((item) => [item.code, item.label]),
);

const MUSCLE_GROUP_MAP = Object.fromEntries(
  MUSCLE_GROUP_OPTIONS.map((item) => [item.code, item.label]),
);

export const gymEquipmentLabel = (code) =>
  GYM_EQUIPMENT_MAP[String(code || '').toUpperCase()] || readableCode(code);

export const muscleGroupLabel = (code) =>
  MUSCLE_GROUP_MAP[String(code || '').toUpperCase()] || readableCode(code);

export function formatDuration(seconds) {
  const num = Number(seconds);
  if (!Number.isFinite(num) || num <= 0) return '—';
  const total = Math.round(num);
  if (total < 60) return `${total} ث`;
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const readableCode = (code) => {
  const map = {
    FAT_LOSS: 'خسارة الدهون',
    STRENGTH_HYPERTROPHY: 'القوة وبناء العضلات',
    GET_FIT_TONED: 'اللياقة وشد الجسم',
    IMPROVE_ENDURANCE: 'تحسين التحمل',
    BEGINNER: 'مبتدئ',
    INTERMEDIATE: 'متوسط',
    ADVANCED: 'متقدم',
    MALE: 'ذكر',
    FEMALE: 'أنثى',
  };
  return (
    map[code] ||
    (code || '')
      .toLowerCase()
      .replaceAll('_', ' ')
      .replace(/^./, (character) => character.toUpperCase())
  );
};

export const slugify = (title) =>
  String(title || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 100);

export function makeAutoSlug(prefix, title) {
  const cleanPrefix = slugify(prefix) || 'item';
  const base = slugify(title);
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const candidate = base ? `${base}-${stamp}` : `${cleanPrefix}-${stamp}`;
  return candidate.slice(0, 120).replace(/-+$/g, '');
}

export const splitList = (text) =>
  text
    .split(/[\n,،]/)
    .map((part) => part.trim())
    .filter(Boolean);

export function emptyExercise() {
  return {
    exerciseRevisionId: '',
    prescription: {
      mode: 'REPS',
      setCount: 3,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 60,
    },
  };
}

export function emptyWorkout() {
  return { title: '', description: '', exercises: [emptyExercise()] };
}

export function emptyMealSlot(mealType = 'LUNCH') {
  return {
    mealType,
    localTime: defaultMealTime(mealType),
    mealVersionId: '',
  };
}

export const ARABIC_MONTH_ORDINALS = [
  'الأول',
  'الثاني',
  'الثالث',
  'الرابع',
  'الخامس',
  'السادس',
  'السابع',
  'الثامن',
  'التاسع',
  'العاشر',
  'الحادي عشر',
  'الثاني عشر',
];

const MONTH_ORDINAL_PATTERN = [...ARABIC_MONTH_ORDINALS]
  .sort((a, b) => b.length - a.length)
  .join('|');

const MONTH_PREFIX_WITH_SEP = new RegExp(
  `^(?:(?:الشهر\\s+(?:${MONTH_ORDINAL_PATTERN}|\\d+))|(?:Month\\s+\\d+))\\s*[:：—–-]\\s*`,
  'i',
);

const MONTH_PREFIX_BARE = new RegExp(
  `^(?:(?:الشهر\\s+(?:${MONTH_ORDINAL_PATTERN}|\\d+))|(?:Month\\s+\\d+))$`,
  'i',
);

function unwrapOuterParens(value) {
  let result = value.trim();
  while (result.startsWith('(') && result.endsWith(')')) {
    let depth = 0;
    let wrapsWhole = true;
    for (let i = 0; i < result.length; i += 1) {
      if (result[i] === '(') depth += 1;
      else if (result[i] === ')') depth -= 1;
      if (depth === 0 && i < result.length - 1) {
        wrapsWhole = false;
        break;
      }
    }
    if (!wrapsWhole) break;
    result = result.slice(1, -1).trim();
  }
  return result;
}

export function monthOrdinalLabel(index) {
  const ord = ARABIC_MONTH_ORDINALS[index];
  return ord ? `الشهر ${ord}` : `الشهر ${index + 1}`;
}

export function extractMonthCustomName(title, { trim = true } = {}) {
  const raw = String(title || '');
  const trimmedStart = raw.replace(/^\s+/, '');
  if (!trimmedStart) return '';
  if (MONTH_PREFIX_WITH_SEP.test(trimmedStart)) {
    const rest = trimmedStart.replace(MONTH_PREFIX_WITH_SEP, '');
    return trim ? unwrapOuterParens(rest) : rest;
  }
  if (MONTH_PREFIX_BARE.test(trimmedStart.trim())) {
    return '';
  }
  return trim ? unwrapOuterParens(trimmedStart) : trimmedStart;
}

export function formatMonthTitle(index, customName, { trim = true } = {}) {
  const prefix = monthOrdinalLabel(index);
  const raw = String(customName || '');
  const cleaned = unwrapOuterParens(raw);
  if (!cleaned) return prefix;
  return `${prefix} - (${trim ? cleaned : raw.replace(/^\s+/, '')})`;
}

export function emptyMonth(index, customName = '') {
  return {
    title: formatMonthTitle(index, customName),
    weeks: Array.from({ length: 4 }, () => ({
      days: Array.from({ length: 7 }, () => ({ kind: 'REST', meals: [] })),
    })),
  };
}

export const ARABIC_DAY_ORDINALS = [
  'الأول',
  'الثاني',
  'الثالث',
  'الرابع',
  'الخامس',
  'السادس',
  'السابع',
];

export function dayOrdinal(index) {
  return ARABIC_DAY_ORDINALS[index] || String(index + 1);
}

export function emptyProgram() {
  return {
    slug: '',
    title: '',
    description: '',
    primaryGoal: '',
    supportedGoals: [],
    idealLevel: '',
    supportedLevels: [],
    trainingDaysPerWeek: 3,
    intendedAudience: null,
    months: [emptyMonth(0)],
  };
}

export function fromProgram(data) {
  return {
    slug: data.slug,
    title: data.title,
    description: data.description,
    primaryGoal: data.primary_goal,
    supportedGoals: data.supported_goals || [],
    idealLevel: data.ideal_level,
    supportedLevels: data.supported_levels || [],
    trainingDaysPerWeek: data.training_days_per_week,
    intendedAudience: data.intended_audience || null,
    months: data.months.map((month) => ({
      title: month.title,
      weeks: month.weeks.map((week) => ({
        days: week.days.map((day) => {
          const meals = day.meals.map((meal) => ({
            mealType: meal.meal_type,
            localTime:
              isTimelessMealType(meal.meal_type) || !meal.local_time
                ? null
                : meal.local_time.slice(0, 5),
            mealVersionId: meal.default_meal_version_id,
          }));
          if (day.kind === 'REST') return { kind: 'REST', meals };
          return {
            kind: 'TRAINING',
            meals,
            workout: {
              title: day.workout_title,
              description: day.workout_description,
              exercises: day.exercises.map((entry) => ({
                exerciseRevisionId: entry.exercise_revision_id,
                prescription: {
                  mode: entry.duration_seconds === null ? 'REPS' : 'DURATION',
                  setCount: entry.set_count,
                  restSeconds: entry.rest_seconds,
                  ...(entry.duration_seconds === null
                    ? { repsMin: entry.reps_min, repsMax: entry.reps_max }
                    : { durationSeconds: entry.duration_seconds }),
                },
              })),
            },
          };
        }),
      })),
    })),
  };
}

export function validateProgram(form) {
  if (
    !form.title.trim() ||
    !form.description.trim() ||
    !form.primaryGoal ||
    !form.idealLevel
  ) {
    return {
      message:
        'يرجى إدخال اسم البرنامج، الوصف، الهدف الأساسي، والمستوى المثالي.',
      tab: 'details',
    };
  }
  for (const [monthIndex, month] of form.months.entries()) {
    if (!month.title.trim())
      return {
        message: 'يرجى إدخال عنوان لكل شهر في البرنامج.',
        tab: 'schedule',
        month: monthIndex,
      };
    for (const [weekIndex, week] of month.weeks.entries()) {
      const where = { tab: 'schedule', month: monthIndex, week: weekIndex };
      if (
        week.days.filter((day) => day.kind === 'TRAINING').length !==
        form.trainingDaysPerWeek
      ) {
        return {
          ...where,
          message: `الشهر ${monthIndex + 1}، الأسبوع ${weekIndex + 1} يجب أن يحتوي على ${form.trainingDaysPerWeek} أيام تدريب بالضبط.`,
        };
      }
      for (const [dayIndex, day] of week.days.entries()) {
        if (day.kind === 'TRAINING') {
          if (
            !day.workout.title.trim() ||
            !day.workout.description.trim() ||
            !day.workout.exercises.length ||
            day.workout.exercises.some((entry) => !entry.exerciseRevisionId)
          ) {
            return {
              ...where,
              day: dayIndex,
              section: 'workout',
              message: `أضف عنوان التمرين والتعليمات وتمريناً واحداً على الأقل في اليوم ${dayIndex + 1}.`,
            };
          }
          const badPrescription = day.workout.exercises.find((entry) => {
            const p = entry.prescription || entry;
            const sets = Number(p.setCount);
            const rest = Number(p.restSeconds);
            const isDuration = p.mode === 'DURATION';
            const repsMin =
              p.repsMin === '' || p.repsMin == null ? null : Number(p.repsMin);
            const repsMax =
              p.repsMax === '' || p.repsMax == null ? null : Number(p.repsMax);
            const dur =
              p.durationSeconds === '' || p.durationSeconds == null
                ? null
                : Number(p.durationSeconds);
            if (!Number.isInteger(sets) || sets < 1 || sets > 100) return true;
            if (!Number.isInteger(rest) || rest < 0 || rest > 3600) return true;
            if (isDuration || dur !== null) {
              return (
                dur === null || !Number.isInteger(dur) || dur < 1 || dur > 86400
              );
            }
            if (
              repsMin === null ||
              repsMax === null ||
              !Number.isInteger(repsMin) ||
              !Number.isInteger(repsMax) ||
              repsMin < 1 ||
              repsMax < repsMin ||
              repsMax > 1000
            ) {
              return true;
            }
            return false;
          });
          if (badPrescription) {
            return {
              ...where,
              day: dayIndex,
              section: 'workout',
              message: `راجع قيم المجموعات (1–100) والتكرارات (1–1000) أو المدة (1–86400 ثانية) والراحة (0–3600 ثانية) في اليوم ${dayIndex + 1}.`,
            };
          }
        }
        if (
          day.meals.some(
            (meal) =>
              !meal.mealVersionId ||
              !meal.mealType.trim() ||
              (!isTimelessMealType(meal.mealType) && !meal.localTime),
          )
        ) {
          return {
            ...where,
            day: dayIndex,
            section: 'meals',
            message: `أكمل بيانات الوجبات في اليوم ${dayIndex + 1}.`,
          };
        }
        const seenMainMeals = new Set();
        const duplicateMain = day.meals.find((meal) => {
          if (!MAIN_MEAL_TYPES.includes(meal.mealType)) return false;
          if (seenMainMeals.has(meal.mealType)) return true;
          seenMainMeals.add(meal.mealType);
          return false;
        });
        if (duplicateMain) {
          const dupLabel =
            MEAL_TYPE_OPTIONS.find((o) => o.value === duplicateMain.mealType)
              ?.label || duplicateMain.mealType;
          return {
            ...where,
            day: dayIndex,
            section: 'meals',
            message: `لا يمكن تكرار ${dupLabel} أكثر من مرة في اليوم ${dayIndex + 1}. يمكنك إضافة عدد مفتوح من الوجبات الخفيفة أو قبل/بعد التمرين (حتى 10 وجبات يومياً).`,
          };
        }
      }
    }
  }
  return null;
}

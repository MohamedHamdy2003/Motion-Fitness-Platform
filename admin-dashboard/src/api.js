function formatArabicDays(days, genitive = false) {
  const n = Number(days);
  if (!Number.isFinite(n) || n <= 0) return 'اليوم';
  if (n === 1) return 'يوم واحد';
  if (n === 2) return genitive ? 'يومين' : 'يومان';
  if (n <= 10) return `${n} أيام`;
  return `${n} يوماً`;
}

function formatArabicActiveItems(count) {
  const n = Number(count);
  if (n === 1) return 'عنصر واحد نشط';
  if (n === 2) return 'عنصرين نشطين';
  if (n <= 10) return `${n} عناصر نشطة`;
  return `${n} عنصراً نشطاً`;
}

function formatArabicTrainees(count) {
  const n = Number(count);
  if (n === 1) return 'متدرب واحد نشط';
  if (n === 2) return 'متدربين نشطين';
  if (n <= 10) return `${n} متدربين نشطين`;
  return `${n} متدرباً نشطاً`;
}

function formatIsoDateAr(isoDate) {
  if (!isoDate) return '';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${isoDate}T12:00:00Z`));
  } catch {
    return isoDate;
  }
}

function formatActiveEnrollmentError(code, rawDetails) {
  if (
    (code !== 'PROGRAM_IN_USE' &&
      code !== 'PROGRAM_VERSION_IN_USE' &&
      code !== 'CONTENT_VERSION_IN_USE') ||
    !rawDetails ||
    typeof rawDetails !== 'object'
  ) {
    return null;
  }
  if (
    code === 'CONTENT_VERSION_IN_USE' &&
    Array.isArray(rawDetails.meals) &&
    rawDetails.meals.length > 0
  ) {
    return `لا يمكن إزالة الطعام من هذا القسم لأنه مستخدم حالياً في الوجبات: ${rawDetails.meals.join('، ')}.`;
  }
  const target = code === 'PROGRAM_IN_USE' ? 'هذا البرنامج' : 'هذا الإصدار';
  const refCount = Number(rawDetails.referencedByCount || 0);
  const refSuffix =
    refCount > 0
      ? ` كما أنه ما زال مستخدماً في ${formatArabicActiveItems(refCount)} يجب تحديثها أو حذف إصداراتها القديمة قبل الحذف.`
      : '';
  if (Number(rawDetails.activeEnrollments || 0) > 0) {
    const countLabel = formatArabicTrainees(rawDetails.activeEnrollments);
    const endDate = formatIsoDateAr(rawDetails.latestEnrollmentEndsOn);
    const unlockDate = formatIsoDateAr(rawDetails.earliestDeletableOn);
    const hasDays =
      rawDetails.daysRemaining !== null &&
      rawDetails.daysRemaining !== undefined &&
      Number.isFinite(Number(rawDetails.daysRemaining));
    const days = hasDays ? Number(rawDetails.daysRemaining) : null;
    if (endDate && days !== null) {
      const timing =
        days <= 0
          ? `وينتهي أحدث تسجيل اليوم (${endDate})`
          : days === 1
            ? `وينتهي أحدث تسجيل اليوم (${endDate})`
            : `وينتهي أحدث تسجيل بعد ${formatArabicDays(days, true)} (${endDate})`;
      const unlockPart = unlockDate ? ` — يُتاح الحذف في ${unlockDate}` : '';
      return `لا يمكن حذف ${target} حالياً لوجود ${countLabel}، ${timing}${unlockPart}.${refSuffix}`;
    }
    return `لا يمكن حذف ${target} حالياً لوجود ${countLabel}.${refSuffix}`;
  }
  if (refCount > 0) {
    return `لا يمكن حذف ${target} لأنه ما زال مستخدماً في ${formatArabicActiveItems(refCount)}. حدّثها للإصدار الأحدث أو احذف إصداراتها القديمة أولاً.`;
  }
  return null;
}

function formatInUseReferenceError(code, rawDetails) {
  if (!rawDetails || typeof rawDetails !== 'object') return null;
  if (code === 'INGREDIENT_IN_USE' && Number(rawDetails.foodsCount || 0) > 0) {
    const n = Number(rawDetails.foodsCount);
    const label =
      n === 1
        ? 'طعام واحد'
        : n === 2
          ? 'طعامين'
          : n <= 10
            ? `${n} أطعمة`
            : `${n} طعاماً`;
    return `لا يمكن حذف هذا المكوّن حالياً لأنه مستخدم في ${label}. أزِله من الأطعمة المرتبطة به أولاً ثم احذفه.`;
  }
  if (
    code === 'MEAL_SECTION_IN_USE' &&
    Number(rawDetails.mealsCount || 0) > 0
  ) {
    const n = Number(rawDetails.mealsCount);
    const label =
      n === 1
        ? 'وجبة واحدة'
        : n === 2
          ? 'وجبتين'
          : n <= 10
            ? `${n} وجبات`
            : `${n} وجبة`;
    return `لا يمكن حذف قسم الوجبات هذا حالياً لأنه مستخدم في ${label}. غيّر قسم تلك الوجبات أو احذفها أولاً ثم أعد المحاولة.`;
  }
  if (code === 'LOOKUP_VALUE_IN_USE') {
    const users = Number(rawDetails.usersCount || 0);
    const foods = Number(rawDetails.foodsCount || 0);
    const ings = Number(rawDetails.ingredientsCount || 0);
    if (users > 0) {
      const label =
        users === 1
          ? 'ملف متدرب واحد'
          : users === 2
            ? 'ملفي متدربين'
            : users <= 10
              ? `ملفات ${users} متدربين`
              : `ملفات ${users} متدرباً`;
      return `لا يمكن حذف مسبب الحساسية هذا حالياً لأنه مسجّل في ${label}.`;
    }
    if (foods > 0) {
      const label =
        foods === 1
          ? 'طعام واحد'
          : foods === 2
            ? 'طعامَين'
            : foods <= 10
              ? `${foods} أطعمة`
              : `${foods} طعاماً`;
      return `لا يمكن حذف مسبب الحساسية هذا حالياً لأنه مرتبط بـ ${label}. افتح التعديل واضغط «مسح التحديد» لإزالة الارتباط أولاً.`;
    }
    if (ings > 0) {
      const label =
        ings === 1
          ? 'مكوّن واحد'
          : ings === 2
            ? 'مكوّنين'
            : ings <= 10
              ? `${ings} مكونات`
              : `${ings} مكوّناً`;
      return `لا يمكن حذف مسبب الحساسية هذا حالياً لأنه مرتبط بـ ${label}. افتح التعديل واضغط «مسح التحديد» لإزالة الارتباط أولاً.`;
    }
  }
  return null;
}

export class ApiError extends Error {
  constructor(status, body) {
    const details = Array.isArray(body?.details)
      ? body.details.map((issue) =>
          [issue.path, issue.message].filter(Boolean).join(': '),
        )
      : [];
    const text = {
      CONTENT_ACCESS_DENIED: 'هذه البوابة مخصصة لحساب مدير النظام فقط.',
      EMAIL_NOT_VERIFIED:
        'يرجى تأكيد البريد الإلكتروني أولاً قبل تسجيل الدخول.',
      CONTENT_MEDIA_NOT_READY:
        'يرجى اختيار ملف جاهز من مكتبة الوسائط المشتركة.',
      STORAGE_NOT_CONFIGURED:
        'خدمة تخزين الملفات (S3) غير مُعدّة حالياً على الخادم.',
      UPLOAD_TOO_LARGE:
        'حجم الملف يتجاوز الحد الأقصى المسموح به (15 ميجابايت للصور و50 ميجابايت للفيديو).',
      UPLOAD_CONTENT_TYPE_MISMATCH:
        'محتوى الملف لا يطابق الصيغة المطلوبة (JPEG/PNG/WebP للصور أو MP4 للفيديو) أو أن الملف تالف.',
      UPLOAD_METADATA_MISMATCH:
        'تعذر التحقق من بيانات الملف المرفوع. حاول الرفع مجدداً.',
      MEDIA_IN_USE:
        'لا يمكن حذف هذا الملف لأنه مرتبط حالياً بتمرين أو وجبة أو كصورة مصغّرة لفيديو.',
      PROGRAM_MUST_BE_ARCHIVED:
        'لا يمكن حذف برنامج منشور مباشرةً. يرجى أرشفته أولاً لإيقاف ترشيحه للمتدربين الجدد.',
      CONTENT_MUST_BE_ARCHIVED:
        'لا يمكن حذف الإصدار المنشور النشط مباشرةً. يرجى أرشفة العنصر أولاً.',
      CONTENT_VERSION_IN_USE:
        'لا يمكن حذف هذا الإصدار حالياً لأنه مستخدم في عناصر أخرى أو مرتبط بمتدربين نشطين.',
      PROGRAM_IN_USE:
        'لا يمكن حذف هذا البرنامج حالياً لوجود متدربين مسجّلين فيه. يمكنك حذفه بعد انتهاء أحدث تسجيل.',
      PROGRAM_VERSION_IN_USE:
        'لا يمكن حذف هذا الإصدار حالياً لوجود متدربين مسجّلين فيه. يمكنك حذفه بعد انتهاء أحدث تسجيل.',
      INVALID_THUMBNAIL:
        'الصورة المصغّرة المحددة غير صالحة. يرجى اختيار صورة جاهزة من المكتبة.',
      CONFLICT:
        'يوجد تعارض مع سجل حالي. تأكد من عدم تكرار المعرّف النصي (Slug).',
      NOT_FOUND: 'العنصر المطلوب غير موجود.',
      INVALID_CREDENTIALS: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
      CURRENT_PASSWORD_INCORRECT: 'كلمة المرور الحالية غير صحيحة.',
      PASSWORDS_DO_NOT_MATCH: 'كلمتا المرور الجديدتان غير متطابقتين.',
      PASSWORD_LOGIN_NOT_ENABLED:
        'تسجيل الدخول بكلمة المرور غير مفعّل لهذا الحساب.',
      INVALID_OR_EXPIRED_OTP: 'رمز التحقق غير صحيح أو منتهي الصلاحية.',
      INVALID_RESET_TOKEN: 'رمز إعادة التعيين غير صالح أو منتهي الصلاحية.',
      USER_NOT_FOUND: 'لم يتم العثور على المستخدم المطلوب.',
      PRIMARY_GOAL_NOT_FOUND: 'الهدف الأساسي المحدد غير متاح أو معطّل.',
      FITNESS_LEVEL_NOT_FOUND: 'مستوى اللياقة المحدد غير متاح أو معطّل.',
      MATCHING_LOOKUP_UNAVAILABLE:
        'تعذر تحميل بيانات المطابقة المرجعية حالياً.',
      MATCHING_RULESET_IMMUTABLE:
        'لا يمكن تعديل قواعد مطابقة منشورة مباشرةً. أنشئ إصدار مسودة جديداً.',
      MATCHING_INVALID_OUTPUT:
        'أرجع محرك المطابقة الذكي استجابة غير صالحة. يرجى إعادة المحاولة.',
      MATCHING_CONTEXT_TOO_LARGE:
        'سياق المطابقة تجاوز الحد المسموح به. اختصر نصوص التلميحات أو القواعد.',
      UNAUTHENTICATED: 'بيانات الدخول غير صحيحة أو انتهت الجلسة.',
      SESSION_REVOKED: 'انتهت صلاحية هذه الجلسة. يرجى تسجيل الدخول مجدداً.',
      INVALID_REFRESH_TOKEN: 'رمز تحديث الجلسة غير صالح أو منتهي الصلاحية.',
      ACCOUNT_UNAVAILABLE: 'هذا الحساب غير متاح حالياً.',
      RATE_LIMITED: 'تم تجاوز الحد المسموح من المحاولات. حاول مجدداً بعد قليل.',
      VALIDATION_ERROR:
        'بعض البيانات المدخلة غير صالحة. راجع الحقول وأعد المحاولة.',
      INTERNAL_ERROR: 'حدث خطأ غير متوقع على الخادم. حاول مجدداً بعد قليل.',
      ALREADY_PUBLISHED: 'هذا الإصدار منشور بالفعل.',
      CONTENT_ARCHIVED: 'هذا العنصر مؤرشف ولا يمكن تعديله.',
      FOOD_UNAVAILABLE:
        'أحد الأطعمة المختارة غير موجود أو مؤرشف. اختر أطعمة متاحة.',
      INGREDIENT_UNAVAILABLE:
        'أحد المكوّنات المختارة غير موجود. اختر مكوّناً متاحاً.',
      INGREDIENT_IN_USE:
        'لا يمكن حذف هذا المكوّن حالياً لأنه مستخدم داخل أطعمة حالية. أزِله من الأطعمة أولاً ثم احذفه.',
      ALLERGEN_CODE_NOT_FOUND: 'أحد رموز الحساسية المختارة غير متاح.',
      LOOKUP_VALUE_EXISTS: 'يوجد مسبب حساسية بهذا الاسم بالفعل.',
      LOOKUP_DISPLAY_ORDER_EXISTS:
        'رقم ترتيب العرض مستخدم بالفعل، اختر رقماً آخر.',
      LOOKUP_LAST_ACTIVE_VALUE: 'لا يمكن حذف آخر مسبب حساسية في النظام.',
      LOOKUP_VALUE_IN_USE:
        'لا يمكن حذف مسبب الحساسية حالياً لأنه مرتبط بأطعمة أو مسجّل لدى متدربين.',
      LOOKUP_VALUE_PROTECTED: 'لا يمكن تعديل هذه القائمة المحمية.',
      INVALID_LOOKUP_FIELD: 'الحقل المرسل غير مدعوم لهذه القائمة.',
      FOOD_VERSION_NOT_FOUND: 'إصدار الطعام المحدد غير موجود أو تم حذفه.',
      FOOD_SECTION_NOT_FOUND: 'قسم التبادل الغذائي المحدد غير موجود أو مؤرشف.',
      FOOD_SECTION_NEEDS_ALTERNATIVES:
        'لا يمكن نشر قسم التبادل قبل إضافة بديلين غذائيين على الأقل.',
      FOOD_SECTION_FOOD_NOT_PUBLISHED:
        'يجب نشر جميع الأطعمة داخل القسم قبل نشره.',
      FOOD_SECTION_MEMBER_NOT_FOUND: 'العنصر الغذائي المحدد غير متاح.',
      MEAL_SECTION_UNAVAILABLE: 'قسم الوجبة المحدد غير موجود.',
      MEAL_SECTION_IN_USE:
        'لا يمكن حذف قسم الوجبات هذا حالياً لأنه مستخدم داخل وجبات حالية. انقل الوجبات أو احذفها أولاً ثم أعد المحاولة.',
      MEAL_NEEDS_ITEMS: 'أضف عنصراً غذائياً واحداً على الأقل قبل نشر الوجبة.',
      MEAL_ITEM_NOT_PUBLISHED:
        'يجب أن تكون جميع أقسام التبادل والأطعمة المستخدمة في الوجبة منشورة وغير مؤرشفة.',
      PROGRAM_VERSION_IMMUTABLE:
        'لا يمكن تعديل إصدار برنامج منشور مباشرةً. احفظ لإنتاج إصدار مسودة جديد.',
      PROGRAM_HINT_APPROVAL_REQUIRED:
        'يرجى حفظ وتفعيل تلميح البرنامج قبل نشره.',
      PROGRAM_SCHEDULE_INCOMPLETE:
        'يجب أن يحتوي كل يوم في البرنامج على وجبة واحدة على الأقل وجدول غذائي مطابق.',
      PROGRAM_MEALS_UNPUBLISHED:
        'يجب نشر جميع الوجبات المستخدمة في الجدول قبل نشر البرنامج.',
      PROGRAM_EXERCISE_UNAVAILABLE:
        'أحد التمارين المستخدمة في الجدول غير موجود أو مؤرشف أو غير منشور.',
      PROGRAM_MEAL_UNAVAILABLE:
        'إحدى الوجبات المستخدمة في الجدول غير موجودة أو مؤرشفة.',
      PROGRAM_WORKOUTS_INCOMPLETE:
        'يجب أن يحتوي كل يوم تدريبي على عنوان وتمرين واحد على الأقل.',
      PROGRAM_WEEK_INVALID:
        'يجب أن يحتوي كل أسبوع على 7 أيام وبعدد أيام التدريب المحدد.',
      PROGRAM_WEEK_TRAINING_DAYS_INVALID:
        'عدد أيام التدريب في أحد الأسابيع لا يطابق العدد المحدد للبرنامج.',
      PROGRAM_PAIR_INVALID:
        'يجب أن يكون إصدار البرنامج والجدول الغذائي في حالة مسودة قبل النشر.',
      PROGRAM_NUTRITION_PAIR_INVALID:
        'تعارض في ربط أيام البرنامج بالجدول الغذائي.',
      AI_MATCHING_NOT_CONFIGURED:
        'خدمة المطابقة بالذكاء الاصطناعي غير مُعدّة حالياً على الخادم.',
      AI_MATCHING_UNAVAILABLE:
        'خدمة المطابقة بالذكاء الاصطناعي غير متاحة مؤقتاً. حاول لاحقاً.',
      AI_REWRITE_NOT_CONFIGURED:
        'خدمة إعادة الصياغة بالذكاء الاصطناعي غير مُعدّة حالياً على الخادم.',
      AI_REWRITE_UNAVAILABLE:
        'خدمة إعادة الصياغة بالذكاء الاصطناعي غير متاحة مؤقتاً. حاول لاحقاً.',
      AI_REWRITE_INVALID_OUTPUT:
        'أرجعت خدمة الذكاء الاصطناعي استجابة غير صالحة. يرجى إعادة المحاولة.',
      UPLOAD_NOT_FOUND: 'لم يتم العثور على الملف المرفوع في وحدة التخزين.',
      STORAGE_INVALID_RESPONSE:
        'تعذر التحقق من الملف لدى وحدة التخزين. حاول مجدداً.',
      USER_DELETION_PENDING: 'هذا الحساب قيد الحذف بالفعل.',
      CANNOT_MODIFY_ADMIN: 'لا يمكن تعديل حالة حساب مدير النظام.',
      CANNOT_DELETE_ADMIN: 'لا يمكن حذف حساب مدير النظام.',
      CHECK_IN_ALREADY_SUBMITTED:
        'تم تسجيل المتابعة الدورية لهذا اليوم بالفعل.',
      CHECK_IN_NOT_DUE:
        'تم تسجيل متابعة دورية مؤخراً، يرجى الانتظار حتى موعد المتابعة القادم.',
      NO_ELIGIBLE_PROGRAM:
        'لا يوجد برنامج منشور مطابق حالياً لهذا الهدف والمستوى وعدد أيام التدريب.',
    };
    super(
      formatActiveEnrollmentError(body?.code, body?.details) ||
        formatInUseReferenceError(body?.code, body?.details) ||
        text[body?.code] ||
        body?.message ||
        `تعذر تنفيذ الطلب (رمز الاستجابة ${status}).`,
    );
    this.code = body?.code;
    this.status = status;
    this.details = details;
    this.rawDetails = body?.details ?? null;
    this.requestId = body?.requestId;
  }
}

const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;
const REFRESH_REQUEST_TIMEOUT_MS = 12_000;
const REFRESH_LOCK_TIMEOUT_MS = 15_000;
const TRANSIENT_RETRY_DELAY_MS = 450;
const TRANSIENT_RETRY_STATUSES = new Set([502, 503, 504]);

function waitMs(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      reject(err);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('Aborted');
      err.name = 'AbortError';
      reject(err);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function requestOnce(
  path,
  {
    body,
    method = 'GET',
    token,
    signal,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  } = {},
) {
  const controller = new AbortController();
  let didTimeout = false;
  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          didTimeout = true;
          controller.abort();
        }, timeoutMs)
      : null;

  let res;
  let data;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: 'no-store',
      signal: controller.signal,
    });
    data = await res.json().catch((jsonErr) => {
      if (didTimeout || controller.signal.aborted) throw jsonErr;
      return null;
    });
  } catch (err) {
    if (didTimeout) {
      const timeoutErr = new Error(
        'استغرق الاتصال بخادم Motion API وقتاً أطول من المعتاد. يرجى إعادة المحاولة.',
      );
      timeoutErr.isTransient = true;
      throw timeoutErr;
    }
    if (err?.name === 'AbortError' || signal?.aborted) throw err;
    const netErr = new Error(
      'تعذر الاتصال بخادم Motion API. تحقق من الاتصال وحاول مرة أخرى.',
    );
    netErr.isTransient = true;
    throw netErr;
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
  if (!res.ok) throw new ApiError(res.status, data);
  if (data === null && res.status !== 204)
    throw new Error('استجاب الخادم ببيانات غير متوقعة.');
  return data;
}

async function request(path, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const maxRetries =
    typeof options.retries === 'number'
      ? options.retries
      : method === 'GET'
        ? 1
        : 0;

  let attempt = 0;
  for (;;) {
    try {
      return await requestOnce(path, options);
    } catch (error) {
      if (error?.name === 'AbortError' || options.signal?.aborted) throw error;
      const retryable =
        Boolean(error?.isTransient) ||
        TRANSIENT_RETRY_STATUSES.has(Number(error?.status));
      if (!retryable || attempt >= maxRetries) throw error;
      attempt += 1;
      await waitMs(TRANSIENT_RETRY_DELAY_MS * attempt, options.signal);
    }
  }
}

const STORAGE_KEY = 'motion.admin.session.v1';

function readStoredSession() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed.email !== 'string' ||
      !parsed.email ||
      typeof parsed.accessToken !== 'string' ||
      !parsed.accessToken ||
      typeof parsed.refreshToken !== 'string' ||
      !parsed.refreshToken ||
      typeof parsed.expiresAt !== 'number' ||
      !Number.isFinite(parsed.expiresAt)
    ) {
      return null;
    }
    return {
      email: parsed.email,
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return null;
  }
}

function writeStoredSession(data) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or privacy-mode failures; in-memory session still works.
  }
}

function clearStoredSession() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors on cleanup.
  }
}

export function hasStoredSession() {
  return Boolean(readStoredSession());
}

function createSession({
  email,
  tokens: initialTokens,
  expiresAt: initialExpiresAt,
  onExpired,
}) {
  let tokens = {
    accessToken: initialTokens.accessToken,
    refreshToken: initialTokens.refreshToken,
  };
  let expiresAt = initialExpiresAt;
  let refresh;
  let closed = false;

  writeStoredSession({
    email,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt,
  });

  function handleStorage(event) {
    if (event.key !== STORAGE_KEY || closed) return;
    if (!event.newValue) {
      cleanup();
      onExpired?.();
      return;
    }
    const next = readStoredSession();
    if (!next || next.email !== email) {
      cleanup();
      onExpired?.();
      return;
    }
    tokens = {
      accessToken: next.accessToken,
      refreshToken: next.refreshToken,
    };
    expiresAt = next.expiresAt;
  }

  function cleanup() {
    if (closed) return;
    closed = true;
    tokens = {};
    clearReferenceCache();
    window.removeEventListener('storage', handleStorage);
  }

  window.addEventListener('storage', handleStorage);

  async function performRefreshLocked(oldAccessToken) {
    if (closed) throw new Error('انتهت هذه الجلسة.');
    if (tokens.accessToken !== oldAccessToken) return;
    const stored = readStoredSession();
    if (
      stored &&
      stored.email === email &&
      stored.accessToken !== oldAccessToken
    ) {
      tokens = {
        accessToken: stored.accessToken,
        refreshToken: stored.refreshToken,
      };
      expiresAt = stored.expiresAt;
      return;
    }
    const activeRefreshToken =
      stored && stored.email === email
        ? stored.refreshToken
        : tokens.refreshToken;
    try {
      const next = await request('/auth/refresh', {
        method: 'POST',
        body: { refreshToken: activeRefreshToken },
        timeoutMs: REFRESH_REQUEST_TIMEOUT_MS,
        retries: 0,
      });
      if (closed) return;
      tokens = {
        accessToken: next.accessToken,
        refreshToken: next.refreshToken,
      };
      expiresAt = Date.now() + next.expiresIn * 1000;
      writeStoredSession({
        email,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt,
      });
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        cleanup();
        clearStoredSession();
        onExpired?.();
      }
      throw error;
    }
  }

  async function refreshTokens(oldAccessToken) {
    if (closed) throw new Error('انتهت هذه الجلسة.');
    if (tokens.accessToken !== oldAccessToken) return;
    const stored = readStoredSession();
    if (
      stored &&
      stored.email === email &&
      stored.accessToken !== oldAccessToken
    ) {
      tokens = {
        accessToken: stored.accessToken,
        refreshToken: stored.refreshToken,
      };
      expiresAt = stored.expiresAt;
      return;
    }
    if (!refresh) {
      const run = async () => {
        if (typeof navigator !== 'undefined' && navigator.locks?.request) {
          const lockController = new AbortController();
          let lockAcquired = false;
          const lockTimer = setTimeout(
            () => lockController.abort(),
            REFRESH_LOCK_TIMEOUT_MS,
          );
          try {
            return await navigator.locks.request(
              'motion-admin-refresh',
              { signal: lockController.signal },
              () => {
                lockAcquired = true;
                clearTimeout(lockTimer);
                return performRefreshLocked(oldAccessToken);
              },
            );
          } catch (lockError) {
            if (!lockAcquired && lockController.signal.aborted) {
              // Fall back cleanly only when waiting to acquire the Web Lock timed out.
              return await performRefreshLocked(oldAccessToken);
            }
            throw lockError;
          } finally {
            clearTimeout(lockTimer);
          }
        }
        return await performRefreshLocked(oldAccessToken);
      };
      refresh = run().finally(() => {
        refresh = undefined;
      });
    }
    return refresh;
  }

  async function api(path, options) {
    if (Date.now() >= expiresAt - 5000) await refreshTokens(tokens.accessToken);
    if (closed) throw new Error('انتهت هذه الجلسة.');
    const token = tokens.accessToken;
    try {
      return await request(path, { ...options, token });
    } catch (error) {
      if (error.status !== 401) throw error;
      await refreshTokens(token);
      if (closed || !tokens.accessToken) {
        throw new Error('انتهت هذه الجلسة.');
      }
      return request(path, { ...options, token: tokens.accessToken });
    }
  }

  async function getAccessToken({ forceRefresh = false } = {}) {
    if (closed) return null;
    if (forceRefresh || Date.now() >= expiresAt - 15000) {
      await refreshTokens(tokens.accessToken);
    }
    return closed ? null : tokens.accessToken || null;
  }

  async function signOut() {
    try {
      await api('/auth/logout', { method: 'POST', body: {} });
      cleanup();
      clearStoredSession();
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        cleanup();
        clearStoredSession();
        return;
      }
      throw error;
    }
  }

  function destroy() {
    cleanup();
    clearStoredSession();
  }

  return { api, email, signOut, destroy, detach: cleanup, getAccessToken };
}

export async function login(email, password, onExpired) {
  const tokens = await request('/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  const expiresAt = Date.now() + tokens.expiresIn * 1000;
  const session = createSession({ email, tokens, expiresAt, onExpired });

  try {
    await session.api('/admin/programs?limit=1');
  } catch (error) {
    await session.signOut().catch(() => {});
    session.destroy();
    throw error;
  }
  return {
    api: session.api,
    email: session.email,
    signOut: session.signOut,
    destroy: session.destroy,
    getAccessToken: session.getAccessToken,
  };
}

export async function requestPasswordReset(email) {
  return request('/auth/forgot-password', {
    method: 'POST',
    body: { email },
  });
}

export async function verifyResetCode(email, code) {
  return request('/auth/verify-reset-code', {
    method: 'POST',
    body: { email, code },
  });
}

export async function resetPassword({ token, newPassword, confirmPassword }) {
  return request('/auth/reset-password', {
    method: 'POST',
    body: { token, newPassword, confirmPassword },
  });
}

export async function restoreSession(onExpired) {
  const stored = readStoredSession();
  if (!stored) return null;

  let ready = false;
  const session = createSession({
    email: stored.email,
    tokens: {
      accessToken: stored.accessToken,
      refreshToken: stored.refreshToken,
    },
    expiresAt: stored.expiresAt,
    onExpired: () => {
      if (ready) onExpired?.();
    },
  });

  try {
    await session.api('/admin/programs?limit=1');
    ready = true;
    return {
      api: session.api,
      email: session.email,
      signOut: session.signOut,
      destroy: session.destroy,
      detach: session.detach,
      getAccessToken: session.getAccessToken,
    };
  } catch (error) {
    if (error.status === 401 || error.status === 403) {
      session.destroy();
      return null;
    }
    session.detach();
    throw error;
  }
}

const referenceCache = new Map();

export function clearReferenceCache() {
  referenceCache.clear();
}

export function getCachedReference(api, path) {
  if (!referenceCache.has(path)) {
    const pending = api(path).catch((error) => {
      referenceCache.delete(path);
      throw error;
    });
    referenceCache.set(path, pending);
  }
  return referenceCache.get(path);
}

export async function fetchPage(
  api,
  path,
  { limit = 10, offset = 0, search, status, extra, signal } = {},
) {
  const qs = new URLSearchParams();
  qs.set('limit', String(limit));
  qs.set('offset', String(offset));
  if (search && search.trim()) qs.set('search', search.trim());
  if (status) qs.set('status', status);
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    }
  }
  const separator = path.includes('?') ? '&' : '?';
  const data = await api(`${path}${separator}${qs.toString()}`, { signal });
  if (Array.isArray(data)) {
    return { items: data, total: data.length, limit, offset };
  }
  return {
    items: data.items || [],
    total:
      typeof data.total === 'number' ? data.total : (data.items || []).length,
    limit: data.limit ?? limit,
    offset: data.offset ?? offset,
    summary: data.summary,
    analytics: data.analytics,
  };
}

export async function listAll(api, path) {
  const items = [];
  const limit = 100;
  const separator = path.includes('?') ? '&' : '?';
  for (let offset = 0; ; offset += limit) {
    const page = await api(
      `${path}${separator}limit=${limit}&offset=${offset}`,
    );
    const entries = Array.isArray(page) ? page : page.items;
    items.push(...entries);
    if (entries.length < limit) return items;
  }
}

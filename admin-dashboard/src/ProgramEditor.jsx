import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Dumbbell,
  Moon,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Utensils,
  Wand2,
  X,
} from 'lucide-react';
import { fetchPage, getCachedReference } from './api';
import {
  MEAL_TYPE_OPTIONS,
  dayOrdinal,
  emptyExercise,
  emptyMealSlot,
  emptyMonth,
  emptyProgram,
  emptyWorkout,
  extractMonthCustomName,
  formatMonthTitle,
  fromProgram,
  makeAutoSlug,
  monthOrdinalLabel,
  readableCode,
  validateProgram,
} from './program';
import {
  ButtonContent,
  ConfirmDialog,
  CustomSelect,
  ErrorNotice,
  Field,
  Notice,
  Status,
  VersionSelect,
} from './ui';

function mapVersionOption(item, getTitle) {
  return {
    value: item.version_id,
    label: getTitle(item),
    status: item.status,
  };
}

function mergeOptions(primary, extra) {
  const map = new Map();
  for (const item of [...primary, ...extra]) {
    if (item?.value && !map.has(item.value)) map.set(item.value, item);
  }
  return [...map.values()];
}

async function initialChoices(api, path, getTitle, selectedIds = []) {
  const uniqueIds = [...new Set(selectedIds.filter(Boolean))].slice(0, 100);
  const [recent, selected] = await Promise.all([
    fetchPage(api, path, {
      limit: 20,
      offset: 0,
      extra: { includeArchived: 'false' },
    }),
    uniqueIds.length
      ? fetchPage(api, path, {
          limit: 100,
          offset: 0,
          extra: { ids: uniqueIds.join(',') },
        })
      : Promise.resolve({ items: [] }),
  ]);
  return mergeOptions(
    selected.items.map((item) => mapVersionOption(item, getTitle)),
    recent.items
      .filter((item) => !item.archived)
      .map((item) => mapVersionOption(item, getTitle)),
  );
}

export function ProgramEditor({ id, api, onBack, onDirty }) {
  const [loaded, setLoaded] = useState(null);
  const [form, setForm] = useState(emptyProgram);
  const [dirtyState, setDirtyState] = useState(false);
  const [hintDirty, setHintDirty] = useState(false);
  const [options, setOptions] = useState(null);
  const [tab, setTab] = useState('details');
  const [location, setLocation] = useState({ month: 0, week: 0, day: 0 });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState('');
  const [verify, setVerify] = useState(null);
  const [reload, setReload] = useState(0);
  const dirty = Boolean(options && dirtyState);

  const searchExercises = useCallback(
    async (search) => {
      const res = await fetchPage(api, '/admin/exercises', {
        limit: 20,
        offset: 0,
        search,
        extra: { includeArchived: 'false' },
      });
      const mapped = res.items.map((item) =>
        mapVersionOption(item, (entry) => entry.content?.title || entry.slug),
      );
      setOptions((prev) =>
        prev
          ? { ...prev, exercises: mergeOptions(prev.exercises, mapped) }
          : prev,
      );
      return mapped;
    },
    [api],
  );

  const searchMeals = useCallback(
    async (search) => {
      const res = await fetchPage(api, '/admin/meals', {
        limit: 20,
        offset: 0,
        search,
        extra: { includeArchived: 'false' },
      });
      const mapped = res.items.map((item) =>
        mapVersionOption(item, (entry) => entry.title || entry.slug),
      );
      setOptions((prev) =>
        prev ? { ...prev, meals: mergeOptions(prev.meals, mapped) } : prev,
      );
      return mapped;
    },
    [api],
  );

  useEffect(() => onDirty(dirty || hintDirty), [dirty, hintDirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  useEffect(() => {
    let alive = true;
    Promise.all([
      id ? api(`/admin/programs/${id}`) : null,
      getCachedReference(api, '/references/primary-goals'),
      getCachedReference(api, '/references/fitness-levels'),
    ])
      .then(async ([data, goals, levels]) => {
        const draft = data ? fromProgram(data) : emptyProgram();
        const usedExerciseIds = [];
        const usedMealIds = [];
        for (const m of draft.months) {
          for (const w of m.weeks) {
            for (const d of w.days) {
              if (d.workout) {
                for (const ex of d.workout.exercises) {
                  if (ex.exerciseRevisionId)
                    usedExerciseIds.push(ex.exerciseRevisionId);
                }
              }
              for (const meal of d.meals) {
                if (meal.mealVersionId) usedMealIds.push(meal.mealVersionId);
              }
            }
          }
        }
        const [exercises, meals] = await Promise.all([
          initialChoices(
            api,
            '/admin/exercises',
            (item) => item.content?.title || item.slug,
            usedExerciseIds,
          ),
          initialChoices(
            api,
            '/admin/meals',
            (item) => item.title || item.slug,
            usedMealIds,
          ),
        ]);
        if (!alive) return;
        setLoaded(data);
        setForm(draft);
        setDirtyState(false);
        setOptions({
          goals: goals.items,
          levels: levels.items,
          exercises,
          meals,
        });
      })
      .catch((reason) => {
        if (alive) setLoadError(reason);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [api, id, reload]);

  function update(change) {
    setForm((current) => {
      const copy = structuredClone(current);
      change(copy);
      return copy;
    });
    setDirtyState(true);
    setError(null);
    setSuccess('');
  }

  async function perform(action) {
    setVerify(null);
    setError(null);
    setSuccess('');
    if (action === 'save') {
      const invalid = validateProgram(form);
      if (invalid) {
        setError(new Error(invalid.message));
        setTab(invalid.tab);
        if (invalid.tab === 'schedule') {
          setLocation((prev) => ({
            month: invalid.month ?? 0,
            week: invalid.week ?? 0,
            day: invalid.day ?? 0,
            section: invalid.section ?? prev.section ?? 'workout',
          }));
        }
        return;
      }
    }
    setSaving(true);
    try {
      if (action === 'archive') {
        await api(`/admin/programs/${loaded.id}`, { method: 'DELETE' });
        onDirty(false);
        onBack('تمت أرشفة البرنامج.');
        return;
      }
      const { slug, ...rawBody } = form;
      const body = {
        ...rawBody,
        months: rawBody.months.map((m, idx) => ({
          ...m,
          title: formatMonthTitle(idx, extractMonthCustomName(m.title)),
        })),
      };
      const resolvedSlug = slug?.trim() || makeAutoSlug('program', form.title);
      const data =
        action === 'publish'
          ? await api(`/admin/programs/${loaded.id}/publish`, {
              method: 'POST',
              body: {},
            })
          : loaded
            ? await api(`/admin/programs/${loaded.id}`, {
                method: 'PATCH',
                body,
              })
            : await api('/admin/programs', {
                method: 'POST',
                body: { ...body, slug: resolvedSlug },
              });
      const next = fromProgram(data);
      setLoaded(data);
      setForm(next);
      setDirtyState(false);
      setSuccess(
        action === 'publish' ? 'تم نشر البرنامج بنجاح.' : 'تم حفظ المسودة.',
      );
    } catch (reason) {
      setError(reason);
    } finally {
      setSaving(false);
    }
  }

  async function archiveBeforeDelete() {
    if (!loaded?.id) return;
    setError(null);
    setSuccess('');
    setSaving(true);
    try {
      const archived = await api(`/admin/programs/${loaded.id}`, {
        method: 'DELETE',
        body: {},
      });
      setLoaded(archived);
      setSuccess(
        'تمت أرشفة البرنامج وإيقاف ترشيحه للمتدربين الجدد. يمكنك الآن حذف الإصدارات التي لا يوجد عليها متدربون نشطون.',
      );
    } catch (reason) {
      setVerify(null);
      setError(reason);
    } finally {
      setSaving(false);
    }
  }

  async function deleteSelectedVersion(versionId) {
    if (!loaded?.id || !versionId) return;
    setVerify(null);
    setError(null);
    setSuccess('');
    setSaving(true);
    try {
      const result = await api(
        `/admin/programs/${loaded.id}/versions/${versionId}`,
        { method: 'DELETE', body: {} },
      );
      if (result.deletedProgram) {
        onDirty(false);
        onBack(
          result.deletionMode === 'SOFT'
            ? 'تمت إزالة البرنامج وإخفاؤه من اللوحة مع الاحتفاظ بالسجل التاريخي للمتدربين السابقين.'
            : 'تم حذف الإصدار الأخير والبرنامج نهائياً.',
        );
        return;
      }
      const fresh = await api(`/admin/programs/${loaded.id}`);
      const next = fromProgram(fresh);
      setLoaded(fresh);
      setForm(next);
      setDirtyState(false);
      setLocation({ month: 0, week: 0, day: 0 });
      setSuccess(
        result.deletionMode === 'SOFT'
          ? `تمت إزالة الإصدار ${result.version} وإخفاؤه مع الاحتفاظ بالسجل التاريخي للمتدربين السابقين.`
          : `تم حذف الإصدار ${result.version} نهائياً مع الإبقاء على باقي الإصدارات.`,
      );
    } catch (reason) {
      setError(reason);
    } finally {
      setSaving(false);
    }
  }

  async function refreshProgram(noticeText) {
    if (!loaded?.id) return;
    const data = await api(`/admin/programs/${loaded.id}`);
    setLoaded(data);
    setSuccess(noticeText);
  }

  if (loading)
    return (
      <div className="loading-list" role="status">
        <span className="spinner" /> جارٍ تحميل محرر البرنامج…
      </div>
    );
  if (loadError)
    return (
      <ErrorNotice
        error={loadError}
        onRetry={() => {
          setLoadError(null);
          setLoading(true);
          setReload(reload + 1);
        }}
      />
    );

  return (
    <>
      <button type="button" className="back-link" onClick={() => onBack()}>
        <ArrowRight size={17} /> العودة إلى البرامج التدريبية
      </button>
      <header className="page-heading editor-heading">
        <div>
          <div className="editor-title-row">
            <h1>{loaded ? form.title || loaded.title : 'إنشاء برنامج جديد'}</h1>
            {loaded && (
              <div className="editor-meta-line">
                <Status value={loaded.archived ? 'ARCHIVED' : loaded.status} />
                <span className="version">الإصدار {loaded.version}</span>
              </div>
            )}
          </div>
          {!loaded && (
            <p>أدخل تفاصيل البرنامج والجدول الأسبوعي للتدريب والتغذية.</p>
          )}
        </div>
        <div className="actions">
          {loaded && (
            <button
              className="button ghost-danger"
              type="button"
              disabled={saving}
              onClick={() => setVerify('delete')}
            >
              <Trash2 size={16} aria-hidden="true" />
              <span>حذف</span>
            </button>
          )}
          {loaded && !loaded.archived && (
            <button
              className="button secondary"
              type="button"
              disabled={saving}
              onClick={() => setVerify('archive')}
            >
              أرشفة
            </button>
          )}
          {!loaded?.archived && (
            <button
              className={`button ${loaded?.status === 'DRAFT' && !dirty ? 'secondary' : 'primary'}`}
              type="button"
              disabled={saving || Boolean(loaded && !dirty)}
              onClick={() => perform('save')}
            >
              {saving ? 'جارٍ الحفظ…' : 'حفظ المسودة'}
            </button>
          )}
          {loaded?.status === 'DRAFT' && !loaded.archived && (
            <button
              className="button primary"
              type="button"
              disabled={saving || dirty}
              onClick={() => setVerify('publish')}
            >
              نشر البرنامج
            </button>
          )}
        </div>
      </header>
      <ErrorNotice error={error} />
      <Notice text={success} />
      {loaded?.status === 'PUBLISHED' &&
        !loaded.archived &&
        tab !== 'hints' && (
          <p className="inline-help">
            حفظ التعديلات ينشئ مسودة إصدار جديد مع الإبقاء على الإصدار المنشور
            الحالي للمتدربين.
          </p>
        )}
      {dirty && loaded?.status === 'DRAFT' && (
        <p className="inline-help">احفظ التعديلات أولاً قبل النشر.</p>
      )}
      <section className="editor-panel">
        <div className="editor-tabs-bar">
          <div
            className="filter-tabs editor-tabs"
            role="tablist"
            aria-label="أقسام محرر البرنامج"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'details'}
              aria-pressed={tab === 'details'}
              onClick={() => setTab('details')}
            >
              التفاصيل الأساسية
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'schedule'}
              aria-pressed={tab === 'schedule'}
              onClick={() => setTab('schedule')}
            >
              الجدول والتدريبات والوجبات
            </button>
            {loaded && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'hints'}
                aria-pressed={tab === 'hints'}
                onClick={() => setTab('hints')}
              >
                تلميحات المطابقة الذكية
              </button>
            )}
          </div>
        </div>
        <fieldset
          className="unframed"
          disabled={saving || loaded?.archived}
          key={tab}
        >
          {tab === 'details' ? (
            <ProgramDetails form={form} update={update} options={options} />
          ) : tab === 'schedule' ? (
            <Schedule
              form={form}
              update={update}
              options={options}
              searchExercises={searchExercises}
              searchMeals={searchMeals}
              location={location}
              setLocation={setLocation}
            />
          ) : (
            <ProgramHints
              loaded={loaded}
              api={api}
              onUpdated={refreshProgram}
              onNotice={setSuccess}
              onError={setError}
              onDirtyChange={setHintDirty}
            />
          )}
        </fieldset>
      </section>
      {verify === 'delete' && loaded ? (
        <ProgramVersionDeleteDialog
          loaded={loaded}
          busy={saving}
          onCancel={() => setVerify(null)}
          onArchive={() => void archiveBeforeDelete()}
          onConfirmVersion={deleteSelectedVersion}
        />
      ) : (
        verify && (
          <ConfirmDialog
            title={
              verify === 'archive' ? 'أرشفة هذا البرنامج؟' : 'نشر هذا البرنامج؟'
            }
            destructive={verify === 'archive'}
            action={verify === 'archive' ? 'تأكيد الأرشفة' : 'تأكيد النشر'}
            onCancel={() => setVerify(null)}
            onConfirm={() => perform(verify)}
          >
            {verify === 'archive'
              ? 'سيُزال البرنامج من البرامج المتاحة للمطابقة المستقبلية مع الاحتفاظ بنسخه في قاعدة البيانات.'
              : 'سيصبح هذا الإصدار متاحاً للمطابقة التلقائية عبر Gemini بمجرد التحقق من اكتمال التمارين والوجبات.'}
          </ConfirmDialog>
        )
      )}
    </>
  );
}

function formatVersionDate(value) {
  if (!value) return '';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(value));
  } catch {
    return '';
  }
}

function formatIsoDayAr(isoDate) {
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

function formatRemainingDaysAr(days) {
  const n = Number(days);
  if (!Number.isFinite(n) || n <= 0) return 'اليوم';
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان';
  if (n <= 10) return `${n} أيام`;
  return `${n} يوماً`;
}

function formatActiveTraineesAr(count) {
  const n = Number(count);
  if (n === 1) return 'متدرب واحد نشط';
  if (n === 2) return 'متدربان نشطان';
  if (n <= 10) return `${n} متدربين نشطين`;
  return `${n} متدرباً نشطاً`;
}

function formatTotalTraineesAr(count) {
  const n = Number(count);
  if (n === 1) return 'متدرب واحد سابق';
  if (n === 2) return 'متدربان سابقان';
  if (n <= 10) return `${n} متدربين سابقين`;
  return `${n} متدرباً سابقاً`;
}

function ProgramVersionDeleteDialog({
  loaded,
  busy,
  onCancel,
  onArchive,
  onConfirmVersion,
}) {
  const dialogRef = useRef(null);
  const versions =
    Array.isArray(loaded.versions) && loaded.versions.length > 0
      ? loaded.versions
      : [
          {
            id: loaded.version_id,
            version: loaded.version,
            status: loaded.status,
            title: loaded.title,
            created_at: loaded.created_at,
            enrollment_count: Number(loaded.enrollment_count || 0),
            active_enrollment_count: Number(
              loaded.active_enrollment_count || 0,
            ),
            latest_enrollment_ends_on: loaded.latest_enrollment_ends_on || null,
            earliest_deletable_on: loaded.earliest_deletable_on || null,
            days_remaining: loaded.days_remaining ?? null,
            requires_archive: !loaded.archived && loaded.status === 'PUBLISHED',
            deletion_mode:
              Number(loaded.enrollment_count || 0) > 0 ? 'SOFT' : 'HARD',
          },
        ];

  const isLockedEntry = (entry) =>
    Boolean(entry.requires_archive) ||
    Number(entry.active_enrollment_count || 0) > 0;

  const deletable = versions.filter((entry) => !isLockedEntry(entry));
  const needsArchiveCount = versions.filter((entry) =>
    Boolean(entry.requires_archive),
  ).length;
  const activeBlockedCount = versions.filter(
    (entry) => Number(entry.active_enrollment_count || 0) > 0,
  ).length;

  const defaultTarget =
    deletable.length > 0 ? deletable[deletable.length - 1].id : '';
  const [selectedId, setSelectedId] = useState(defaultTarget);

  useEffect(() => {
    setSelectedId((current) =>
      deletable.some((entry) => entry.id === current) ? current : defaultTarget,
    );
  }, [loaded.archived, defaultTarget, deletable.length]);

  useEffect(() => {
    const node = dialogRef.current;
    if (!node) return;
    if (!node.open) node.showModal();
    return () => {
      if (node.open) node.close();
    };
  }, []);

  const selectedVersion = deletable.find((entry) => entry.id === selectedId);
  const selectedIsSoft = selectedVersion?.deletion_mode === 'SOFT';
  const isOnlyVersion = versions.length === 1;

  return createPortal(
    <dialog
      ref={dialogRef}
      className="confirm modal-wide"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current && !busy) onCancel();
      }}
    >
      <div className="modal-head">
        <div>
          <h2>
            {isOnlyVersion
              ? loaded.archived
                ? 'حذف هذا البرنامج؟'
                : 'حذف هذا الإصدار؟'
              : 'اختر الإصدار المراد حذفه'}
          </h2>
          <p>
            {!loaded.archived && needsArchiveCount > 0
              ? 'يجب أرشفة البرنامج المنشور أولاً قبل حذف إصداره النشط لإيقاف ترشيحه للمتدربين الجدد.'
              : isOnlyVersion
                ? 'يحتوي هذا البرنامج على إصدار واحد فقط.'
                : 'سيُحذف الإصدار الذي تختاره فقط دون المساس بباقي إصدارات البرنامج.'}
          </p>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="إغلاق النافذة"
          disabled={busy}
          onClick={onCancel}
        >
          <X size={18} />
        </button>
      </div>

      <div
        className="version-delete-list"
        role="radiogroup"
        aria-label="إصدارات البرنامج"
      >
        {versions.map((entry) => {
          const totalEnrollments = Number(entry.enrollment_count || 0);
          const activeEnrollments = Number(entry.active_enrollment_count || 0);
          const requiresArchive = Boolean(entry.requires_archive);
          const locked = requiresArchive || activeEnrollments > 0;
          const checked = !locked && selectedId === entry.id;
          const dateLabel = formatVersionDate(entry.created_at);
          const endDateLabel = formatIsoDayAr(entry.latest_enrollment_ends_on);
          const unlockDateLabel = formatIsoDayAr(entry.earliest_deletable_on);
          const daysRemaining =
            entry.days_remaining === null || entry.days_remaining === undefined
              ? null
              : Number(entry.days_remaining);
          return (
            <label
              key={entry.id}
              className={
                'version-delete-item' +
                (checked ? ' is-selected' : '') +
                (locked ? ' is-locked' : '')
              }
            >
              <input
                type="radio"
                name="delete-program-version"
                value={entry.id}
                disabled={locked || busy}
                checked={checked}
                onChange={() => setSelectedId(entry.id)}
              />
              <div className="version-delete-body">
                <div className="version-delete-head">
                  <strong>الإصدار {entry.version}</strong>
                  <Status value={entry.status} />
                  {entry.id === loaded.version_id && (
                    <span className="version">المعروض حالياً</span>
                  )}
                  {requiresArchive && (
                    <span className="version-lock-pill is-archive">
                      يتطلب الأرشفة أولاً
                    </span>
                  )}
                </div>
                <div className="version-delete-meta">
                  {entry.title && <span>{entry.title}</span>}
                  {dateLabel && <span>{dateLabel}</span>}
                  {activeEnrollments > 0 ? (
                    <span>{formatActiveTraineesAr(activeEnrollments)}</span>
                  ) : totalEnrollments > 0 ? (
                    <span>
                      انتهت جميع التسجيلات (
                      {formatTotalTraineesAr(totalEnrollments)}) — إزالة آمنة مع
                      حفظ السجل
                    </span>
                  ) : (
                    <span>غير مرتبط بمتدربين — حذف نهائي</span>
                  )}
                </div>
                {activeEnrollments > 0 && (
                  <div className="version-delete-countdown" role="note">
                    <AlertTriangle size={14} aria-hidden="true" />
                    <span>
                      {endDateLabel && daysRemaining !== null
                        ? daysRemaining <= 0
                          ? `ينتهي تسجيل أحدث متدرب اليوم (${endDateLabel})${unlockDateLabel ? ` — يُتاح الحذف بدءاً من ${unlockDateLabel}` : ''}.`
                          : `متبقٍّ ${formatRemainingDaysAr(daysRemaining)} حتى ينتهي تسجيل أحدث متدرب (${endDateLabel})${unlockDateLabel ? ` — يُتاح الحذف في ${unlockDateLabel}` : ''}.`
                        : 'لا يمكن الحذف قبل انتهاء تسجيل جميع المتدربين النشطين.'}
                    </span>
                  </div>
                )}
              </div>
            </label>
          );
        })}
      </div>

      <p className="version-delete-note">
        {deletable.length === 0
          ? !loaded.archived && needsArchiveCount > 0
            ? 'أرشف البرنامج أولاً لإيقاف ترشيحه للمتدربين الجدد، ثم يمكنك حذفه مباشرةً إذا لم يكن عليه متدربون نشطون (أو الانتظار حتى انتهاء أحدث تسجيل).'
            : activeBlockedCount > 0
              ? 'لا يمكن الحذف حالياً لوجود متدربين نشطين على هذا البرنامج. سيتاح الحذف تلقائياً فور انتهاء تسجيل أحدث متدرب.'
              : 'لا توجد إصدارات قابلة للحذف حالياً.'
          : selectedIsSoft
            ? isOnlyVersion
              ? 'جميع المتدربين السابقين أنهوا هذا البرنامج. عند التأكيد سيُزال البرنامج ويختفي من لوحة التحكم تماماً مع الاحتفاظ بسجلات إنجازاتهم وإحصائيات المنصة.'
              : 'جميع المتدربين السابقين أنهوا هذا الإصدار. عند التأكيد سيُزال ويختفي من اللوحة مع الاحتفاظ بسجلاتهم التاريخية وبقاء باقي الإصدارات.'
            : isOnlyVersion
              ? 'تنبيه: هذا هو الإصدار الوحيد في البرنامج وغير مرتبط بمتدربين، وحذفه سيزيل البرنامج نهائياً من قاعدة البيانات ولا يمكن التراجع عنه.'
              : 'تنبيه: سيُحذف الإصدار المحدد مع أشهره وتدريباته وتلميحاته نهائياً ولا يمكن التراجع عنه، بينما تبقى باقي الإصدارات محفوظة.'}
      </p>

      <div className="actions">
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={onCancel}
        >
          إغلاق
        </button>
        {!loaded.archived && needsArchiveCount > 0 && (
          <button
            type="button"
            className={
              deletable.length === 0 ? 'button primary' : 'button secondary'
            }
            disabled={busy}
            onClick={onArchive}
          >
            {busy ? 'جارٍ الأرشفة…' : 'أرشفة البرنامج أولاً'}
          </button>
        )}
        {deletable.length > 0 && (
          <button
            type="button"
            className="button danger"
            disabled={busy || !selectedVersion}
            onClick={() => onConfirmVersion(selectedVersion.id)}
          >
            {busy
              ? 'جارٍ الحذف…'
              : selectedVersion
                ? selectedIsSoft
                  ? `تأكيد إزالة الإصدار ${selectedVersion.version}`
                  : `تأكيد حذف الإصدار ${selectedVersion.version}`
                : 'تأكيد الحذف'}
          </button>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

function extractHintFields(hint) {
  if (!hint) {
    return {
      originalText: '',
      summaryText: '',
      audienceText: '',
      notesText: '',
    };
  }
  const structured =
    hint.structured_hints && typeof hint.structured_hints === 'object'
      ? hint.structured_hints
      : {};
  const notes = Array.isArray(structured.suitabilityNotes)
    ? structured.suitabilityNotes
        .map((item) => String(item ?? '').trim())
        .filter(Boolean)
    : [];
  return {
    originalText: String(hint.original_text ?? ''),
    summaryText: String(structured.summary ?? ''),
    audienceText: String(structured.intendedAudience ?? ''),
    notesText: notes.join('\n'),
  };
}

function formatFallbackHintText(structured) {
  const parts = [];
  if (structured?.summary)
    parts.push(`[Summary]\n${structured.summary.trim()}`);
  if (structured?.intendedAudience) {
    parts.push(`[Intended Audience]\n${structured.intendedAudience.trim()}`);
  }
  const notes = Array.isArray(structured?.suitabilityNotes)
    ? structured.suitabilityNotes
        .map((item) => String(item ?? '').trim())
        .filter(Boolean)
    : [];
  if (notes.length > 0) {
    parts.push(
      `[Suitability Notes]\n${notes.map((n, i) => `${i + 1}. ${n}`).join('\n')}`,
    );
  }
  return parts.join('\n\n');
}

function normalizePreviewConflicts(preview) {
  if (Array.isArray(preview?.conflicts) && preview.conflicts.length > 0) {
    return preview.conflicts;
  }
  const structured = preview?.structuredHints || {};
  const derived = [];
  for (const claim of structured.unsupportedClaims || []) {
    derived.push({
      originalExcerpt: claim,
      reason: 'عبارة طبية أو وعد بنتيجة مضمونة غير مسموح به في قواعد المنصة.',
      resolution: 'تمت إزالتها أو إعادة صياغتها بشكل واقعي وآمن.',
    });
  }
  for (const note of structured.ambiguities || []) {
    derived.push({
      originalExcerpt: note,
      reason: 'صياغة عامة أو غير محددة قد تربك المطابق الذكي.',
      resolution: 'تم توضيحها ضمن الملخص ونقاط الملاءمة المقترحة.',
    });
  }
  return derived;
}

function ProgramHints({
  loaded,
  api,
  onUpdated,
  onNotice,
  onError,
  onDirtyChange,
}) {
  const hints = loaded.hints || [];
  const activeHint =
    (loaded.approved_hint_version_id
      ? hints.find((h) => h.id === loaded.approved_hint_version_id)
      : null) ||
    hints[hints.length - 1] ||
    null;
  const isApprovedActive = Boolean(
    activeHint &&
    activeHint.id === loaded.approved_hint_version_id &&
    activeHint.status === 'APPROVED',
  );
  const savedFields = extractHintFields(activeHint);
  const syncKey = `${loaded.version_id || ''}:${activeHint?.id || 'none'}`;

  const [originalText, setOriginalText] = useState(savedFields.originalText);
  const [summaryText, setSummaryText] = useState(savedFields.summaryText);
  const [audienceText, setAudienceText] = useState(savedFields.audienceText);
  const [notesText, setNotesText] = useState(savedFields.notesText);
  const [savingHint, setSavingHint] = useState(false);
  const [clearingHint, setClearingHint] = useState(false);
  const [rewriting, setRewriting] = useState(false);
  const [rewritePreview, setRewritePreview] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const syncedKeyRef = useRef(syncKey);
  const rewriteAbortRef = useRef(null);

  useEffect(() => {
    if (syncedKeyRef.current === syncKey) return;
    syncedKeyRef.current = syncKey;
    const next = extractHintFields(activeHint);
    setOriginalText(next.originalText);
    setSummaryText(next.summaryText);
    setAudienceText(next.audienceText);
    setNotesText(next.notesText);
    setRewritePreview(null);
  }, [syncKey, activeHint]);

  const isDirty =
    originalText.trim() !== savedFields.originalText.trim() ||
    summaryText.trim() !== savedFields.summaryText.trim() ||
    audienceText.trim() !== savedFields.audienceText.trim() ||
    notesText.trim() !== savedFields.notesText.trim();

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      rewriteAbortRef.current?.abort();
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  const busy = savingHint || clearingHint || rewriting;

  async function handleRewriteHint() {
    const trimmed = originalText.trim();
    if (trimmed.length < 5) {
      onError(new Error('يرجى كتابة مسودة للتلميح أولاً (5 أحرف على الأقل).'));
      return;
    }
    onError(null);
    onNotice('');
    rewriteAbortRef.current?.abort();
    const controller = new AbortController();
    rewriteAbortRef.current = controller;
    setRewriting(true);
    try {
      const preview = await api(`/admin/programs/${loaded.id}/hints/rewrite`, {
        method: 'POST',
        signal: controller.signal,
        body: { originalText: trimmed },
      });
      if (!controller.signal.aborted) {
        setRewritePreview(preview);
      }
    } catch (reason) {
      if (reason?.name === 'AbortError' || controller.signal.aborted) return;
      onError(reason);
    } finally {
      if (!controller.signal.aborted) setRewriting(false);
    }
  }

  function applyRewrittenHint() {
    if (!rewritePreview?.structuredHints) return;
    const structured = rewritePreview.structuredHints;
    const formatted =
      rewritePreview.rewrittenText || formatFallbackHintText(structured);
    if (formatted) setOriginalText(formatted);
    setSummaryText(structured.summary || '');
    setAudienceText(structured.intendedAudience || '');
    setNotesText((structured.suitabilityNotes || []).join('\n'));
    setRewritePreview(null);
    onError(null);
    onNotice(
      'تم نقل الصياغة المقترحة إلى المحرر. راجعها ثم اضغط «حفظ وتفعيل التلميح».',
    );
  }

  async function handleSaveAndActivate(event) {
    event.preventDefault();
    const trimmedOriginal = originalText.trim();
    if (!trimmedOriginal) {
      onError(new Error('يرجى كتابة النص الإرشادي للتلميح قبل الحفظ.'));
      return;
    }
    setSavingHint(true);
    onError(null);
    onNotice('');
    try {
      const suitabilityNotes = notesText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const structuredHints = {
        ...(summaryText.trim() ? { summary: summaryText.trim() } : {}),
        ...(audienceText.trim()
          ? { intendedAudience: audienceText.trim() }
          : {}),
        suitabilityNotes: suitabilityNotes.length
          ? suitabilityNotes
          : [trimmedOriginal],
      };
      await api(`/admin/programs/${loaded.id}/hint`, {
        method: 'PUT',
        body: {
          originalText: trimmedOriginal,
          structuredHints,
        },
      });
      setRewritePreview(null);
      await onUpdated('تم حفظ وتفعيل تلميح البرنامج للمطابقة الذكية بنجاح.');
    } catch (reason) {
      onError(reason);
    } finally {
      setSavingHint(false);
    }
  }

  async function handleClearHint() {
    setConfirmClear(false);
    setClearingHint(true);
    onError(null);
    onNotice('');
    try {
      await api(`/admin/programs/${loaded.id}/hint`, {
        method: 'DELETE',
        body: {},
      });
      setRewritePreview(null);
      await onUpdated('تم مسح تلميح البرنامج بنجاح.');
    } catch (reason) {
      onError(reason);
    } finally {
      setClearingHint(false);
    }
  }

  const previewConflicts = rewritePreview
    ? normalizePreviewConflicts(rewritePreview)
    : [];
  const previewStructured = rewritePreview?.structuredHints || null;

  return (
    <div className="editor-body">
      <div className="section-heading">
        <div>
          <h2>تلميحات المطابقة الذكية</h2>
          <p>
            توجيهات اختيارية تساعد وكيل Gemini في المفاضلة بين البرامج المؤهلة
            للمتدربين الجدد. يمكنك تعديلها وحفظها في أي وقت دون إنشاء إصدار جديد
            أو التأثير على المتدربين الحاليين.
          </p>
        </div>
        {isApprovedActive ? (
          <Status value="PUBLISHED" customLabel="مفعّل للمطابقة" />
        ) : activeHint ? (
          <Status value="DRAFT" customLabel="غير مفعّل بعد" />
        ) : (
          <Status value="DRAFT" customLabel="غير مضاف بعد" />
        )}
      </div>

      <form onSubmit={handleSaveAndActivate}>
        <div className="field-grid">
          <Field
            label="النص الإرشادي للبرنامج"
            hint="اكتب التوجيهات بالعربية أو الإنجليزية ثم اضغط «مراجعة وصياغة بالذكاء الاصطناعي» لتنظيمها وكشف أي تعارضات مع قيود النظام أو بيانات البرنامج قبل الحفظ."
            full
          >
            <textarea
              dir="auto"
              rows="6"
              maxLength="4000"
              value={originalText}
              onChange={(e) => setOriginalText(e.target.value)}
              placeholder="مثال: مناسب للمبتدئين في الجيم الراغبين في خسارة الدهون 3 أيام أسبوعياً بتمارين لطيفة على المفاصل وتدرّج هادئ في الشدة…"
            />
          </Field>
          <Field
            label="الملخص الهيكلي (اختياري)"
            hint="يُعبّأ تلقائياً عند اعتماد الصياغة بالذكاء الاصطناعي."
          >
            <input
              dir="auto"
              maxLength="1000"
              value={summaryText}
              onChange={(e) => setSummaryText(e.target.value)}
              placeholder="ملخص مختصر لمتى يُفضّل اختيار هذا البرنامج"
            />
          </Field>
          <Field
            label="نقاط الملاءمة — نقطة في كل سطر (اختياري)"
            hint="إذا تُرك فارغاً يُرسل النص الإرشادي مباشرة إلى المطابق الذكي."
          >
            <textarea
              dir="auto"
              rows="3"
              value={notesText}
              onChange={(e) => setNotesText(e.target.value)}
              placeholder="Prefer for trainees seeking joint-friendly gym progressions&#10;Balanced 3-day schedule with steady recovery"
            />
          </Field>
        </div>

        <div className="actions panel-spaced-sm">
          <button
            type="submit"
            className="button primary"
            disabled={
              busy || !originalText.trim() || (!isDirty && isApprovedActive)
            }
          >
            <ButtonContent busy={savingHint}>
              <CheckCircle2 size={17} aria-hidden="true" />
              <span>حفظ وتفعيل التلميح</span>
            </ButtonContent>
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={busy || originalText.trim().length < 5}
            onClick={() => void handleRewriteHint()}
          >
            <ButtonContent busy={rewriting}>
              <Wand2 size={16} aria-hidden="true" />
              <span>مراجعة وصياغة بالذكاء الاصطناعي</span>
            </ButtonContent>
          </button>
          {isDirty && activeHint && (
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => {
                setOriginalText(savedFields.originalText);
                setSummaryText(savedFields.summaryText);
                setAudienceText(savedFields.audienceText);
                setNotesText(savedFields.notesText);
                setRewritePreview(null);
                onError(null);
                onNotice('تم التراجع واستعادة التلميح المحفوظ.');
              }}
            >
              <RotateCcw size={15} aria-hidden="true" />
              <span>
                {isApprovedActive
                  ? 'التراجع للتلميح المفعّل'
                  : 'التراجع للتلميح المحفوظ'}
              </span>
            </button>
          )}
          {activeHint && !loaded.archived && (
            <button
              type="button"
              className="button ghost-danger"
              disabled={busy}
              onClick={() => setConfirmClear(true)}
            >
              <ButtonContent busy={clearingHint}>
                <Trash2 size={15} aria-hidden="true" />
                <span>مسح التلميح</span>
              </ButtonContent>
            </button>
          )}
        </div>
      </form>

      {rewritePreview && previewStructured && (
        <div
          className="rules-rewrite-preview schedule-section"
          role="region"
          aria-label="معاينة مراجعة وإعادة صياغة تلميح البرنامج"
        >
          <div className="candidate-header">
            <h3>
              <Wand2 size={16} className="heading-icon" />
              معاينة الصياغة المقترحة (AiRewriter)
            </h3>
            <Status
              value={previewConflicts.length > 0 ? 'DRAFT' : 'PUBLISHED'}
              customLabel={
                previewConflicts.length > 0
                  ? `تم كشف ${previewConflicts.length} ${previewConflicts.length === 1 ? 'تعارض' : 'تعارضات'}`
                  : 'متوافقة مع قيود البرنامج والنظام'
              }
            />
          </div>

          {previewConflicts.length > 0 && (
            <div className="rewrite-conflicts" role="alert">
              <div className="rewrite-subhead is-warning">
                <AlertTriangle size={15} aria-hidden="true" />
                <span>تعارضات وملاحظات تم اكتشافها وتصحيحها تلقائياً</span>
              </div>
              <ul className="rewrite-conflict-list">
                {previewConflicts.map((conflict, idx) => (
                  <li key={idx} className="rewrite-conflict-item">
                    <div className="rewrite-conflict-excerpt">
                      «{conflict.originalExcerpt}»
                    </div>
                    <div className="rewrite-conflict-detail">
                      <strong>السبب:</strong> {conflict.reason}
                    </div>
                    <div className="rewrite-conflict-detail">
                      <strong>التصحيح:</strong> {conflict.resolution}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="rewrite-sections">
            <div className="rewrite-subhead">
              التلميح المنسّق والجاهز للمطابق الذكي
            </div>
            <div className="rewrite-section-cards">
              {previewStructured.summary && (
                <div className="rewrite-section-card" dir="ltr">
                  <div className="rewrite-section-title">[Summary]</div>
                  <p className="rewrite-section-copy">
                    {previewStructured.summary}
                  </p>
                </div>
              )}
              {previewStructured.intendedAudience && (
                <div className="rewrite-section-card" dir="ltr">
                  <div className="rewrite-section-title">
                    [Intended Audience]
                  </div>
                  <p className="rewrite-section-copy">
                    {previewStructured.intendedAudience}
                  </p>
                </div>
              )}
              {previewStructured.suitabilityNotes?.length > 0 && (
                <div className="rewrite-section-card" dir="ltr">
                  <div className="rewrite-section-title">
                    [Suitability Notes]
                  </div>
                  <ol className="rewrite-rule-list">
                    {previewStructured.suitabilityNotes.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          </div>

          {rewritePreview.improvements?.length > 0 && (
            <div className="rewrite-improvements">
              <div className="rewrite-subhead">التحسينات المطبّقة</div>
              <ul>
                {rewritePreview.improvements.map((item, idx) => (
                  <li key={idx}>
                    <Check size={14} aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="actions panel-spaced-sm">
            <button
              type="button"
              className="button primary"
              onClick={applyRewrittenHint}
            >
              <Check size={16} aria-hidden="true" />
              <span>اعتماد الصياغة في المحرر</span>
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => setRewritePreview(null)}
            >
              <X size={16} aria-hidden="true" />
              <span>تجاهل المعاينة</span>
            </button>
          </div>
        </div>
      )}

      {confirmClear && (
        <ConfirmDialog
          title="مسح تلميح البرنامج؟"
          destructive
          action="تأكيد المسح"
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => void handleClearHint()}
        >
          سيُزال التلميح النشط من هذا الإصدار ولن يُرسل لوكيل المطابقة عند ترشيح
          البرنامج للمتدربين الجدد. يمكنك إضافة تلميح جديد في أي وقت.
        </ConfirmDialog>
      )}
    </div>
  );
}

function ProgramDetails({ form, update, options }) {
  function setField(name, value) {
    update((copy) => {
      copy[name] =
        name === 'intendedAudience'
          ? value || null
          : name === 'trainingDaysPerWeek'
            ? Number(value)
            : value;
      if (
        name === 'primaryGoal' &&
        value &&
        !copy.supportedGoals.includes(value)
      )
        copy.supportedGoals.push(value);
      if (
        name === 'idealLevel' &&
        value &&
        !copy.supportedLevels.includes(value)
      )
        copy.supportedLevels.push(value);
    });
  }

  function change(event) {
    setField(event.target.name, event.target.value);
  }

  function toggle(key, code, checked) {
    update((copy) => {
      copy[key] = checked
        ? [...new Set([...copy[key], code])]
        : copy[key].filter((item) => item !== code);
    });
  }

  return (
    <div className="editor-body field-grid">
      <Field label="اسم البرنامج" full>
        <input
          name="title"
          maxLength="160"
          value={form.title}
          onChange={change}
        />
      </Field>
      <Field label="وصف البرنامج" full>
        <textarea
          name="description"
          maxLength="4000"
          rows="4"
          value={form.description}
          onChange={change}
        />
      </Field>
      <div className="detail-group">
        <Field label="الهدف الأساسي">
          <LookupSelect
            value={form.primaryGoal}
            onChange={(value) => setField('primaryGoal', value)}
            items={options.goals}
          />
        </Field>
        <ChoiceGroup
          label="الأهداف المدعومة"
          items={options.goals}
          checked={form.supportedGoals}
          required={form.primaryGoal}
          onChange={(code, checked) => toggle('supportedGoals', code, checked)}
        />
      </div>
      <div className="detail-group">
        <Field label="المستوى المثالي">
          <LookupSelect
            value={form.idealLevel}
            onChange={(value) => setField('idealLevel', value)}
            items={options.levels}
          />
        </Field>
        <ChoiceGroup
          label="المستويات المدعومة"
          items={options.levels}
          checked={form.supportedLevels}
          required={form.idealLevel}
          onChange={(code, checked) => toggle('supportedLevels', code, checked)}
        />
      </div>
      <Field label="أيام التدريب أسبوعياً">
        <CustomSelect
          value={String(form.trainingDaysPerWeek)}
          onChange={(value) => setField('trainingDaysPerWeek', value)}
          options={[2, 3, 4, 5, 6].map((number) => ({
            value: String(number),
            label: `${number} أيام / أسبوع`,
          }))}
        />
      </Field>
      <Field
        label="الفئة المستهدفة"
        hint="وصف مختصر لمتدربي الجيم الأنسب لهذا البرنامج."
      >
        <input
          name="intendedAudience"
          maxLength="500"
          placeholder="مثال: متدربو الجيم المبتدئون والمتوسطون الراغبون في خسارة الدهون 3 أيام أسبوعياً"
          value={form.intendedAudience || ''}
          onChange={change}
        />
      </Field>
    </div>
  );
}

function LookupSelect({ value, items, onChange }) {
  const selectOptions = [
    ...(value && !items.some((item) => item.code === value)
      ? [{ value, label: `${value} (غير متاح)` }]
      : []),
    ...items.map((item) => ({
      value: item.code,
      label: `${readableCode(item.code)} (${item.label})`,
    })),
  ];
  return (
    <CustomSelect
      value={value}
      onChange={onChange}
      placeholder="اختر قيمة…"
      options={selectOptions}
    />
  );
}

function ChoiceGroup({ label, items, checked, required, onChange }) {
  const inactive = checked.filter(
    (value) => !items.some((item) => item.code === value),
  );
  return (
    <fieldset className="choice-group">
      <legend>{label}</legend>
      {[
        ...items,
        ...inactive.map((code) => ({ code, label: `${code} (غير متاح)` })),
      ].map(({ code }) => (
        <label key={code}>
          <input
            type="checkbox"
            checked={checked.includes(code)}
            disabled={required === code}
            onChange={(event) => onChange(code, event.target.checked)}
          />{' '}
          {readableCode(code)}
        </label>
      ))}
    </fieldset>
  );
}

function MonthTitleModal({ mode, monthIndex, initialName, onCancel, onSave }) {
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const [name, setName] = useState(initialName || '');
  const ordinal = monthOrdinalLabel(monthIndex);
  const previewTitle = formatMonthTitle(monthIndex, name);

  useEffect(() => {
    const node = dialogRef.current;
    if (!node) return;
    if (!node.open) node.showModal();
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => {
      if (node.open) node.close();
    };
  }, []);

  function handleSubmit(event) {
    event.preventDefault();
    onSave(name.trim());
  }

  return createPortal(
    <dialog
      ref={dialogRef}
      className="confirm month-title-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onCancel();
      }}
    >
      <div className="modal-head">
        <div>
          <h2>{mode === 'add' ? 'إضافة شهر جديد' : 'تعديل عنوان الشهر'}</h2>
          <p>
            {mode === 'add'
              ? `أدخل عنوان ${ordinal} في البرنامج (يمكن تعديله لاحقاً في أي وقت).`
              : `تحديث الاسم المعروض لـ ${ordinal}.`}
          </p>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="إغلاق النافذة"
          onClick={onCancel}
        >
          <X size={18} />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="month-modal-form">
        <Field label="عنوان الشهر">
          <input
            ref={inputRef}
            type="text"
            dir="auto"
            maxLength="125"
            placeholder="مثال: التأسيس والحركة"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <div className="month-modal-preview">
          <span className="month-modal-preview-label">
            سيظهر العنوان كالتالي
          </span>
          <strong className="month-modal-preview-value">{previewTitle}</strong>
        </div>
        <div className="actions">
          <button type="button" className="button secondary" onClick={onCancel}>
            إلغاء
          </button>
          <button type="submit" className="button primary">
            {mode === 'add' ? 'إضافة الشهر' : 'حفظ العنوان'}
          </button>
        </div>
      </form>
    </dialog>,
    document.body,
  );
}

function mealTypeShortLabel(value) {
  const found = MEAL_TYPE_OPTIONS.find((opt) => opt.value === value);
  if (!found) return value || '';
  return found.label.replace(/\s*\([^)]*\)\s*$/, '').trim();
}

function Schedule({
  form,
  update,
  options,
  searchExercises,
  searchMeals,
  location,
  setLocation,
}) {
  const [copyDialog, setCopyDialog] = useState(false);
  const [monthDeleteDialog, setMonthDeleteDialog] = useState(false);
  const [monthModal, setMonthModal] = useState(null);
  const safeMonth = Math.min(
    Math.max(0, location.month),
    Math.max(0, form.months.length - 1),
  );
  const monthData = form.months[safeMonth];
  const safeWeek = Math.min(
    Math.max(0, location.week),
    Math.max(0, (monthData?.weeks?.length || 1) - 1),
  );
  const weekData = monthData?.weeks?.[safeWeek];
  const safeDay = Math.min(
    Math.max(0, location.day),
    Math.max(0, (weekData?.days?.length || 1) - 1),
  );
  const dayData = weekData?.days?.[safeDay];
  const month = safeMonth;
  const week = safeWeek;
  const day = safeDay;
  const dayTab = location.section === 'meals' ? 'meals' : 'workout';
  if (!monthData || !weekData || !dayData) return null;

  const setDayTab = (nextSection) =>
    setLocation((prev) => ({ ...prev, section: nextSection }));
  const changeDay = (change) =>
    update((copy) => change(copy.months[month].weeks[week].days[day]));
  const exerciseOptions = options.exercises;
  const mealOptions = options.meals;

  const displayMonthTitle = formatMonthTitle(
    month,
    extractMonthCustomName(monthData.title),
  );
  const scheduledTrainingDays = weekData.days.filter(
    (item) => item.kind === 'TRAINING',
  ).length;
  const quotaState =
    scheduledTrainingDays === form.trainingDaysPerWeek
      ? 'is-complete'
      : scheduledTrainingDays > form.trainingDaysPerWeek
        ? 'is-over'
        : 'is-short';

  function setDayKind(nextKind) {
    if (dayData.kind === nextKind) return;
    changeDay((copy) => {
      copy.kind = nextKind;
      if (nextKind === 'TRAINING') {
        if (!copy.workout) copy.workout = emptyWorkout();
      } else {
        delete copy.workout;
      }
    });
  }

  function handleSaveMonthModal(customName) {
    if (!monthModal) return;
    if (monthModal.mode === 'add') {
      const nextIndex = form.months.length;
      update((copy) => {
        copy.months.push(emptyMonth(copy.months.length, customName));
      });
      setLocation({ month: nextIndex, week: 0, day: 0, section: 'workout' });
    } else {
      const targetIndex = monthModal.index;
      update((copy) => {
        if (copy.months[targetIndex]) {
          copy.months[targetIndex].title = formatMonthTitle(
            targetIndex,
            customName,
          );
        }
      });
    }
    setMonthModal(null);
  }

  function removeMonth() {
    update((copy) => {
      copy.months.splice(month, 1);
      copy.months = copy.months.map((item, idx) => ({
        ...item,
        title: formatMonthTitle(idx, extractMonthCustomName(item.title)),
      }));
    });
    setLocation({
      month: Math.max(0, month - 1),
      week: 0,
      day: 0,
      section: dayTab,
    });
    setMonthDeleteDialog(false);
  }

  function moveExercise(from, to) {
    if (to < 0 || to >= (dayData.workout?.exercises?.length || 0)) return;
    changeDay((copy) => {
      const list = copy.workout.exercises;
      const [moved] = list.splice(from, 1);
      list.splice(to, 0, moved);
    });
  }

  function moveMeal(from, to) {
    if (to < 0 || to >= dayData.meals.length) return;
    changeDay((copy) => {
      const [moved] = copy.meals.splice(from, 1);
      copy.meals.splice(to, 0, moved);
    });
  }

  function copyWeek() {
    update((copy) => {
      copy.months[month].weeks = copy.months[month].weeks.map(() =>
        structuredClone(weekData),
      );
    });
    setCopyDialog(false);
  }

  return (
    <div className="editor-body schedule">
      <div className="schedule-month-bar">
        <div className="schedule-month-picker">
          <CustomSelect
            ariaLabel="الشهور"
            value={String(month)}
            onChange={(value) =>
              setLocation({
                month: Number(value),
                week: 0,
                day: 0,
                section: dayTab,
              })
            }
            options={form.months.map((entry, i) => ({
              value: String(i),
              label: formatMonthTitle(i, extractMonthCustomName(entry.title)),
            }))}
          />
        </div>

        <div className="schedule-month-heading">
          <h2 className="schedule-month-title">{displayMonthTitle}</h2>
          <button
            type="button"
            className="month-edit-btn"
            title="تعديل عنوان الشهر"
            aria-label="تعديل عنوان الشهر"
            onClick={() => setMonthModal({ mode: 'edit', index: month })}
          >
            <Pencil size={14} aria-hidden="true" />
          </button>
        </div>

        <div className="schedule-month-actions">
          <button
            className="button secondary compact"
            type="button"
            disabled={form.months.length >= 12}
            onClick={() =>
              setMonthModal({ mode: 'add', index: form.months.length })
            }
          >
            <Plus size={16} aria-hidden="true" />
            <span>إضافة شهر</span>
          </button>
          {form.months.length > 1 && (
            <button
              className="month-delete-btn"
              title="حذف الشهر الحالي"
              aria-label="حذف الشهر الحالي"
              type="button"
              onClick={() => setMonthDeleteDialog(true)}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <hr className="schedule-divider" />

      <div className="schedule-nav-card">
        <div className="schedule-weeks">
          <div className="filter-tabs" role="group" aria-label="الأسبوع">
            {monthData.weeks.map((_, i) => (
              <button
                type="button"
                key={i}
                aria-pressed={i === week}
                onClick={() =>
                  setLocation({ month, week: i, day: 0, section: dayTab })
                }
              >
                الأسبوع {i + 1}
              </button>
            ))}
          </div>
          <div className="schedule-weeks-meta">
            <span
              className={`training-quota-badge ${quotaState}`}
              title="عدد أيام التدريب المجدولة في هذا الأسبوع مقارنة بالمطلوب"
            >
              {scheduledTrainingDays} / {form.trainingDaysPerWeek} أيام تدريب
            </span>
            <button
              className="button secondary compact"
              type="button"
              onClick={() => setCopyDialog(true)}
            >
              <Copy size={15} aria-hidden="true" />
              <span>نسخ لباقي أسابيع الشهر</span>
            </button>
          </div>
        </div>

        <div className="days" role="group" aria-label="اليوم">
          {weekData.days.map((item, i) => (
            <button
              type="button"
              key={i}
              className={item.kind === 'TRAINING' ? 'is-training' : 'is-rest'}
              aria-pressed={day === i}
              onClick={() =>
                setLocation({ month, week, day: i, section: dayTab })
              }
            >
              <span className="day-btn-name">اليوم {dayOrdinal(i)}</span>
              <span className="day-kind-tag">
                <span className="day-kind-dot" aria-hidden="true" />
                {item.kind === 'TRAINING' ? 'تدريب' : 'راحة'}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="day-editor" key={`${month}-${week}-${day}`}>
        <div className="day-workspace-head">
          <div>
            <h2>اليوم {dayOrdinal(day)}</h2>
            <p>
              الأسبوع {week + 1} ·{' '}
              {dayData.kind === 'TRAINING' ? 'يوم تدريب' : 'يوم راحة'}
            </p>
          </div>
          <div className="day-kind-segment" role="group" aria-label="نوع اليوم">
            <button
              type="button"
              aria-pressed={dayData.kind === 'TRAINING'}
              onClick={() => setDayKind('TRAINING')}
            >
              <Dumbbell size={15} aria-hidden="true" />
              <span>تدريب</span>
            </button>
            <button
              type="button"
              aria-pressed={dayData.kind === 'REST'}
              onClick={() => setDayKind('REST')}
            >
              <Moon size={15} aria-hidden="true" />
              <span>راحة</span>
            </button>
          </div>
        </div>

        <div className="day-subtabs-bar">
          <div
            className="filter-tabs day-subtabs"
            role="tablist"
            aria-label="محتوى اليوم"
          >
            <button
              type="button"
              role="tab"
              aria-selected={dayTab === 'workout'}
              aria-pressed={dayTab === 'workout'}
              onClick={() => setDayTab('workout')}
            >
              <Dumbbell size={15} aria-hidden="true" />
              <span>التدريب</span>
              <span className="day-subtab-count">
                {dayData.workout ? dayData.workout.exercises.length : 'راحة'}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dayTab === 'meals'}
              aria-pressed={dayTab === 'meals'}
              onClick={() => setDayTab('meals')}
            >
              <Utensils size={15} aria-hidden="true" />
              <span>الوجبات</span>
              <span className="day-subtab-count">{dayData.meals.length}</span>
            </button>
          </div>

          {dayTab === 'workout' && dayData.workout && (
            <button
              className="button secondary compact"
              type="button"
              disabled={dayData.workout.exercises.length >= 50}
              onClick={() =>
                changeDay((copy) =>
                  copy.workout.exercises.push(emptyExercise()),
                )
              }
            >
              <Plus size={16} aria-hidden="true" />
              <span>إضافة تمرين</span>
            </button>
          )}
          {dayTab === 'meals' && dayData.meals.length > 0 && (
            <button
              className="button secondary compact"
              type="button"
              disabled={dayData.meals.length >= 10}
              onClick={() =>
                changeDay((copy) => copy.meals.push(emptyMealSlot()))
              }
            >
              <Plus size={16} aria-hidden="true" />
              <span>إضافة وجبة</span>
            </button>
          )}
        </div>

        {dayTab === 'workout' ? (
          dayData.workout ? (
            <div className="day-tab-panel" role="tabpanel">
              <div className="field-grid">
                <Field label="عنوان الحصة التدريبية">
                  <input
                    value={dayData.workout.title}
                    maxLength="160"
                    placeholder="مثال: الجزء العلوي — قوة وتوازن"
                    onChange={(event) =>
                      changeDay((copy) => {
                        copy.workout.title = event.target.value;
                      })
                    }
                  />
                </Field>
                <Field label="تعليمات التمرين">
                  <input
                    type="text"
                    maxLength="4000"
                    placeholder="مثال: إحماء 10 دقائق والتركيز على التحكم في الحركة"
                    value={dayData.workout.description}
                    onChange={(event) =>
                      changeDay((copy) => {
                        copy.workout.description = event.target.value;
                      })
                    }
                  />
                </Field>
              </div>
              {dayData.workout.exercises.length > 0 ? (
                <div className="repeatable-list">
                  {dayData.workout.exercises.map((item, i) => (
                    <ExercisePrescription
                      key={i}
                      index={i}
                      total={dayData.workout.exercises.length}
                      item={item}
                      options={exerciseOptions}
                      searchExercises={searchExercises}
                      onChange={(change) =>
                        changeDay((copy) => change(copy.workout.exercises[i]))
                      }
                      onMoveUp={() => moveExercise(i, i - 1)}
                      onMoveDown={() => moveExercise(i, i + 1)}
                      onRemove={() =>
                        changeDay((copy) => copy.workout.exercises.splice(i, 1))
                      }
                    />
                  ))}
                </div>
              ) : (
                <div className="day-empty-state">
                  <span className="day-empty-icon" aria-hidden="true">
                    <Dumbbell size={20} />
                  </span>
                  <strong>لا توجد تمارين في هذه الحصة بعد</strong>
                  <p>أضف تمريناً واحداً على الأقل لإكمال هذا اليوم التدريبي.</p>
                  <button
                    className="button secondary compact"
                    type="button"
                    onClick={() =>
                      changeDay((copy) =>
                        copy.workout.exercises.push(emptyExercise()),
                      )
                    }
                  >
                    <Plus size={16} aria-hidden="true" />
                    <span>إضافة أول تمرين</span>
                  </button>
                </div>
              )}
              {dayData.workout.exercises.length >= 3 && (
                <div className="section-actions">
                  <button
                    className="button secondary compact"
                    type="button"
                    disabled={dayData.workout.exercises.length >= 50}
                    onClick={() =>
                      changeDay((copy) =>
                        copy.workout.exercises.push(emptyExercise()),
                      )
                    }
                  >
                    <Plus size={16} aria-hidden="true" />
                    <span>إضافة تمرين</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="day-tab-panel" role="tabpanel">
              <div className="day-empty-state">
                <span className="day-empty-icon" aria-hidden="true">
                  <Moon size={20} />
                </span>
                <strong>هذا اليوم مخصص للراحة والاستشفاء</strong>
                <p>
                  لا توجد تمارين مجدولة في أيام الراحة. يمكنك تحويله إلى يوم
                  تدريب أو الانتقال لتبويب الوجبات.
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className="button secondary compact"
                    onClick={() => setDayKind('TRAINING')}
                  >
                    <Dumbbell size={15} aria-hidden="true" />
                    <span>تحويل إلى يوم تدريب</span>
                  </button>
                  <button
                    type="button"
                    className="button secondary compact"
                    onClick={() => setDayTab('meals')}
                  >
                    <Utensils size={15} aria-hidden="true" />
                    <span>الانتقال للوجبات</span>
                  </button>
                </div>
              </div>
            </div>
          )
        ) : (
          <div className="day-tab-panel" role="tabpanel">
            {dayData.meals.length > 0 ? (
              <>
                <div className="repeatable-list">
                  {dayData.meals.map((item, i) => {
                    const mealTypeOptions =
                      item.mealType &&
                      !MEAL_TYPE_OPTIONS.some(
                        (opt) => opt.value === item.mealType,
                      )
                        ? [
                            { value: item.mealType, label: item.mealType },
                            ...MEAL_TYPE_OPTIONS,
                          ]
                        : MEAL_TYPE_OPTIONS;
                    const shortType = mealTypeShortLabel(item.mealType);
                    return (
                      <div key={i} className="repeatable-card">
                        <div className="repeatable-card-head">
                          <span className="repeatable-card-title">
                            وجبة {i + 1}
                            {shortType && (
                              <span className="repeatable-card-subtitle">
                                · {shortType}
                              </span>
                            )}
                          </span>
                          <div className="card-head-actions">
                            <button
                              type="button"
                              className="reorder-btn"
                              title="نقل الوجبة لأعلى"
                              aria-label={`نقل الوجبة ${i + 1} لأعلى`}
                              disabled={i === 0}
                              onClick={() => moveMeal(i, i - 1)}
                            >
                              <ArrowUp size={14} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="reorder-btn"
                              title="نقل الوجبة لأسفل"
                              aria-label={`نقل الوجبة ${i + 1} لأسفل`}
                              disabled={i === dayData.meals.length - 1}
                              onClick={() => moveMeal(i, i + 1)}
                            >
                              <ArrowDown size={14} aria-hidden="true" />
                            </button>
                            <button
                              className="remove-icon-btn"
                              title={`إزالة الوجبة ${i + 1}`}
                              aria-label={`إزالة الوجبة ${i + 1}`}
                              type="button"
                              onClick={() =>
                                changeDay((copy) => copy.meals.splice(i, 1))
                              }
                            >
                              <Trash2 size={14} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                        <div className="repeatable-fields meal-slot-fields">
                          <Field label="الوجبة">
                            <VersionSelect
                              value={item.mealVersionId}
                              items={mealOptions}
                              loadOptions={searchMeals}
                              onChange={(value) =>
                                changeDay((copy) => {
                                  copy.meals[i].mealVersionId = value;
                                })
                              }
                            />
                          </Field>
                          <Field label="نوع الوجبة">
                            <CustomSelect
                              ariaLabel="نوع الوجبة"
                              value={item.mealType}
                              onChange={(value) =>
                                changeDay((copy) => {
                                  copy.meals[i].mealType = value;
                                })
                              }
                              options={mealTypeOptions}
                            />
                          </Field>
                          <Field label="الموعد">
                            <input
                              type="time"
                              value={item.localTime}
                              onChange={(event) =>
                                changeDay((copy) => {
                                  copy.meals[i].localTime = event.target.value;
                                })
                              }
                            />
                          </Field>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {dayData.meals.length >= 3 && (
                  <div className="section-actions">
                    <button
                      className="button secondary compact"
                      type="button"
                      disabled={dayData.meals.length >= 10}
                      onClick={() =>
                        changeDay((copy) => copy.meals.push(emptyMealSlot()))
                      }
                    >
                      <Plus size={16} aria-hidden="true" />
                      <span>إضافة وجبة</span>
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="day-empty-state">
                <span className="day-empty-icon" aria-hidden="true">
                  <Utensils size={20} />
                </span>
                <strong>لا توجد وجبات لهذا اليوم بعد</strong>
                <p>يشترط لنشر البرنامج وجود وجبة واحدة على الأقل لكل يوم.</p>
                <button
                  className="button secondary compact"
                  type="button"
                  onClick={() =>
                    changeDay((copy) => copy.meals.push(emptyMealSlot()))
                  }
                >
                  <Plus size={16} aria-hidden="true" />
                  <span>إضافة أول وجبة</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {monthModal && (
        <MonthTitleModal
          mode={monthModal.mode}
          monthIndex={monthModal.index}
          initialName={
            monthModal.mode === 'edit'
              ? extractMonthCustomName(form.months[monthModal.index]?.title)
              : ''
          }
          onCancel={() => setMonthModal(null)}
          onSave={handleSaveMonthModal}
        />
      )}
      {copyDialog && (
        <ConfirmDialog
          title="نسخ هذا الأسبوع لباقي الشهر؟"
          action="تأكيد النسخ"
          onConfirm={copyWeek}
          onCancel={() => setCopyDialog(false)}
        >
          سيتم استبدال تدريبات ووجبات الأسابيع الثلاثة الأخرى في هذا الشهر بنفس
          محتوى الأسبوع الحالي.
        </ConfirmDialog>
      )}
      {monthDeleteDialog && (
        <ConfirmDialog
          title={`حذف ${displayMonthTitle}؟`}
          action="تأكيد حذف الشهر"
          destructive
          onConfirm={removeMonth}
          onCancel={() => setMonthDeleteDialog(false)}
        >
          سيتم حذف جميع الأسابيع الأربعة (28 يوماً من التدريبات والوجبات) داخل
          هذا الشهر من المسودة الحالية.
        </ConfirmDialog>
      )}
    </div>
  );
}

function ExercisePrescription({
  index,
  total,
  item,
  options,
  searchExercises,
  onChange,
  onMoveUp,
  onMoveDown,
  onRemove,
}) {
  const p = item.prescription;
  const fields = [
    ['setCount', 'المجموعات', 1, 100],
    ...(p.mode === 'REPS'
      ? [
          ['repsMin', 'أدنى تكرار', 1, 1000],
          ['repsMax', 'أقصى تكرار', 1, 1000],
        ]
      : [['durationSeconds', 'المدة (ثانية)', 1, 86400]]),
    ['restSeconds', 'الراحة (ثانية)', 0, 3600],
  ];
  return (
    <div className="repeatable-card">
      <div className="repeatable-card-head">
        <span className="repeatable-card-title">تمرين {index + 1}</span>
        <div className="card-head-actions">
          <button
            type="button"
            className="reorder-btn"
            title="نقل التمرين لأعلى"
            aria-label={`نقل التمرين ${index + 1} لأعلى`}
            disabled={index === 0}
            onClick={onMoveUp}
          >
            <ArrowUp size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="reorder-btn"
            title="نقل التمرين لأسفل"
            aria-label={`نقل التمرين ${index + 1} لأسفل`}
            disabled={index >= total - 1}
            onClick={onMoveDown}
          >
            <ArrowDown size={14} aria-hidden="true" />
          </button>
          <button
            className="remove-icon-btn"
            title={`إزالة التمرين ${index + 1}`}
            aria-label={`إزالة التمرين ${index + 1}`}
            type="button"
            onClick={onRemove}
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="repeatable-fields exercise-select-row">
        <Field label="اسم التمرين">
          <VersionSelect
            value={item.exerciseRevisionId}
            items={options}
            loadOptions={searchExercises}
            onChange={(value) =>
              onChange((entry) => {
                entry.exerciseRevisionId = value;
              })
            }
          />
        </Field>
        <Field label="نظام القياس">
          <CustomSelect
            value={p.mode}
            onChange={(value) =>
              onChange((entry) => {
                const { setCount, restSeconds } = entry.prescription;
                entry.prescription =
                  value === 'REPS'
                    ? {
                        mode: 'REPS',
                        setCount,
                        repsMin: 8,
                        repsMax: 12,
                        restSeconds,
                      }
                    : {
                        mode: 'DURATION',
                        setCount,
                        durationSeconds: 30,
                        restSeconds,
                      };
              })
            }
            options={[
              { value: 'REPS', label: 'تكرارات' },
              { value: 'DURATION', label: 'زمن بالثواني' },
            ]}
          />
        </Field>
      </div>
      <div className="repeatable-fields prescription-numbers">
        {fields.map(([name, label, min, max]) => (
          <Field label={label} key={name}>
            <input
              type="number"
              min={min}
              max={max}
              value={p[name]}
              onChange={(event) =>
                onChange((entry) => {
                  entry.prescription[name] = Number(event.target.value);
                })
              }
            />
          </Field>
        ))}
      </div>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { Boxes, CheckCircle2, Info, Plus, Trash2, X } from 'lucide-react';
import { fetchPage } from './api';
import { makeAutoSlug } from './program';
import {
  ButtonContent,
  ConfirmDialog,
  ErrorNotice,
  Field,
  VersionSelect,
} from './ui';

let modalRowSeq = 0;
const nextRowKey = () => `fs-row-${++modalRowSeq}`;

const emptyMember = () => ({
  _uid: nextRowKey(),
  foodVersionId: '',
  portionGPerUnit: 100,
  displayPortion: '100 g',
});

const mapFoodOption = (food) => ({
  value: food.version_id,
  label: food.content?.title || food.slug,
  status: food.status,
});

function dedupeOptions(list) {
  const map = new Map();
  for (const opt of list) {
    if (opt?.value && !map.has(opt.value)) map.set(opt.value, opt);
  }
  return [...map.values()];
}

function formatAlternativesLabel(count) {
  if (count === 0) return 'فارغ — يمكنك إضافة الأطعمة لاحقاً من مكتبة الأطعمة';
  if (count === 1) return 'بديل واحد — أضف طعاماً ثانياً لتفعيل التبديل';
  if (count === 2) return 'بديلان — التبديل مفعّل للمتدربين';
  if (count <= 10) return `${count} بدائل — التبديل مفعّل للمتدربين`;
  return `${count} بديلاً — التبديل مفعّل للمتدربين`;
}

export function FoodSectionDialog({
  api,
  sectionId = null,
  onClose,
  onSaved,
  onDeleted,
}) {
  const isEditing = Boolean(sectionId);
  const dialogRef = useRef(null);
  const backdropDownRef = useRef(false);
  const [title, setTitle] = useState('');
  const [members, setMembers] = useState([]);
  const [foodOptions, setFoodOptions] = useState([]);
  const [loading, setLoading] = useState(isEditing);
  const [loadError, setLoadError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);

  const busy = saving || deleting;

  useEffect(() => {
    const node = dialogRef.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    if (isEditing) setLoading(true);
    setLoadError(null);

    Promise.all([
      isEditing
        ? api(`/admin/food-sections/${sectionId}`, {
            signal: controller.signal,
          })
        : Promise.resolve(null),
      fetchPage(api, '/admin/foods', {
        limit: 20,
        offset: 0,
        extra: { includeArchived: 'false', preferPublished: 'true' },
        signal: controller.signal,
      }).catch(() => ({ items: [] })),
    ])
      .then(async ([sectionData, recentFoods]) => {
        if (!active) return;
        const version = sectionData?.versions?.[0];
        const loadedMembers =
          version?.members?.map((m) => ({
            _uid: m.id || nextRowKey(),
            foodVersionId: m.food_version_id,
            portionGPerUnit: Number(m.portion_g_per_unit),
            displayPortion: m.display_portion || '100 g',
          })) || [];

        const usedFoodIds = [
          ...new Set(loadedMembers.map((m) => m.foodVersionId).filter(Boolean)),
        ];
        const selectedFoods = usedFoodIds.length
          ? await fetchPage(api, '/admin/foods', {
              limit: 100,
              offset: 0,
              extra: { ids: usedFoodIds.join(',') },
              signal: controller.signal,
            }).catch(() => ({ items: [] }))
          : { items: [] };

        if (!active) return;
        if (sectionData) {
          setTitle(version?.title || sectionData.title || '');
          setMembers(loadedMembers);
        }
        setFoodOptions(
          dedupeOptions([
            ...(selectedFoods.items || []).map(mapFoodOption),
            ...(recentFoods.items || []).map(mapFoodOption),
          ]),
        );
      })
      .catch((reason) => {
        if (!active || reason?.name === 'AbortError') return;
        setLoadError(reason);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [api, isEditing, sectionId, reloadTick]);

  const searchFoods = useCallback(
    async (search) => {
      const res = await fetchPage(api, '/admin/foods', {
        limit: 20,
        offset: 0,
        search,
        extra: { includeArchived: 'false', preferPublished: 'true' },
      });
      const mapped = (res.items || []).map(mapFoodOption);
      setFoodOptions((prev) => dedupeOptions([...prev, ...mapped]));
      return mapped;
    },
    [api],
  );

  function setMember(index, patch) {
    setMembers((prev) =>
      prev.map((member, idx) =>
        idx === index ? { ...member, ...patch } : member,
      ),
    );
    setError(null);
  }

  function addMember() {
    setMembers((prev) => [...prev, emptyMember()]);
    setError(null);
  }

  function removeMember(index) {
    setMembers((prev) => prev.filter((_, idx) => idx !== index));
    setError(null);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (busy || loading) return;
    setError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError(new Error('يرجى إدخال اسم قسم التبادل الغذائي.'));
      return;
    }
    if (
      members.some(
        (m) =>
          !m.foodVersionId ||
          Number(m.portionGPerUnit) <= 0 ||
          !String(m.displayPortion || '').trim(),
      )
    ) {
      setError(
        new Error(
          'اختر الطعام وكمية الجرامات لكل وحدة والوصف الظاهر لكل بديل.',
        ),
      );
      return;
    }
    const foodIds = members.map((m) => m.foodVersionId);
    if (new Set(foodIds).size !== foodIds.length) {
      setError(
        new Error('لا يمكن تكرار نفس الطعام أكثر من مرة داخل نفس القسم.'),
      );
      return;
    }

    const body = {
      ...(isEditing
        ? {}
        : { slug: makeAutoSlug('food-sections', trimmedTitle) }),
      title: trimmedTitle,
      members: members.map((m) => ({
        foodVersionId: m.foodVersionId,
        portionGPerUnit: Number(m.portionGPerUnit),
        displayPortion: String(m.displayPortion).trim(),
      })),
    };

    setSaving(true);
    try {
      await api(
        isEditing
          ? `/admin/food-sections/${sectionId}`
          : '/admin/food-sections',
        {
          method: isEditing ? 'PATCH' : 'POST',
          body,
        },
      );
      onSaved(
        isEditing
          ? `تم حفظ تعديلات قسم «${trimmedTitle}».`
          : `تم إنشاء قسم التبادل الغذائي «${trimmedTitle}» وأصبح متاحاً فوراً في مكتبة الأطعمة.`,
      );
    } catch (reason) {
      setError(reason);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteConfirmed() {
    if (!isEditing || busy) return;
    setConfirmDelete(false);
    setDeleting(true);
    setError(null);
    try {
      const fresh = await api(`/admin/food-sections/${sectionId}`);
      const versionsToDelete = fresh.versions || [];
      const blocked = versionsToDelete.find((v) => !v.can_delete);
      if (blocked) {
        const refTitles = (blocked.referenced_by || [])
          .map((r) => r.title)
          .filter(Boolean);
        const reasonMsg =
          blocked.active_enrollment_count > 0
            ? `لا يمكن حذف قسم التبادل الغذائي هذا لأنه مستخدم حالياً لدى ${blocked.active_enrollment_count} متدرب نشط.`
            : refTitles.length > 0
              ? `لا يمكن حذف قسم التبادل الغذائي هذا لأنه مستخدم حالياً داخل: ${refTitles.join('، ')}.`
              : 'لا يمكن حذف قسم التبادل الغذائي هذا لأنه مستخدم حالياً داخل عناصر نشطة.';
        throw new Error(reasonMsg);
      }
      let lastRes = null;
      for (const v of versionsToDelete) {
        lastRes = await api(
          `/admin/food-sections/${sectionId}/versions/${v.id}`,
          {
            method: 'DELETE',
            body: {},
          },
        );
      }
      onDeleted?.(
        lastRes?.deletionMode === 'SOFT'
          ? 'تمت إزالة قسم التبادل الغذائي وإخفاؤه من اللوحة مع الاحتفاظ بالسجل التاريخي للمتدربين السابقين.'
          : 'تم حذف قسم التبادل الغذائي نهائياً.',
      );
    } catch (reason) {
      setError(reason);
    } finally {
      setDeleting(false);
    }
  }

  const memberStatusTone =
    members.length >= 2 ? 'ready' : members.length === 1 ? 'warn' : 'muted';

  return (
    <>
      <dialog
        ref={dialogRef}
        className="confirm modal-wide food-section-dialog"
        onCancel={(event) => {
          event.preventDefault();
          if (!busy && !confirmDelete) onClose();
        }}
        onMouseDown={(event) => {
          backdropDownRef.current = event.target === dialogRef.current;
        }}
        onClick={(event) => {
          if (
            backdropDownRef.current &&
            event.target === dialogRef.current &&
            !busy &&
            !confirmDelete
          ) {
            onClose();
          }
          backdropDownRef.current = false;
        }}
      >
        <form
          onSubmit={handleSubmit}
          className="food-section-dialog-form"
          noValidate
        >
          <div className="modal-head food-section-dialog-head">
            <div className="food-section-dialog-title-group">
              <span className="food-section-dialog-icon" aria-hidden="true">
                <Boxes size={20} />
              </span>
              <div>
                <h2>
                  {isEditing
                    ? 'تعديل قسم التبادل الغذائي'
                    : 'إضافة قسم تبادل غذائي جديد'}
                </h2>
                <p className="inline-help">
                  {isEditing
                    ? 'عدّل اسم القسم أو الأطعمة البديلة؛ تنعكس التغييرات مباشرةً في مكتبة الأطعمة والوجبات.'
                    : 'سيظهر القسم فوراً في «مكتبة الأطعمة»؛ يمكنك حفظه فارغاً أو إضافة بدائل الآن.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="إغلاق النافذة"
              disabled={busy}
              onClick={onClose}
            >
              <X size={19} />
            </button>
          </div>

          {loading ? (
            <div className="food-section-dialog-loading" role="status">
              <span className="spinner" />
              <span>جارٍ تحميل بيانات القسم…</span>
            </div>
          ) : loadError ? (
            <div className="food-section-dialog-error">
              <ErrorNotice error={loadError} />
              <div className="actions">
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => setReloadTick((v) => v + 1)}
                >
                  إعادة المحاولة
                </button>
              </div>
            </div>
          ) : (
            <>
              <ErrorNotice error={error} />

              <Field
                label="اسم قسم التبادل الغذائي"
                hint="يظهر هذا الاسم في تبويبات وقائمة الأقسام داخل مكتبة الأطعمة ومكتبة الوجبات."
                full
              >
                <input
                  dir="auto"
                  name="title"
                  maxLength={120}
                  placeholder="مثال: بدائل البروتين النباتي أو الصلصات الصحية"
                  value={title}
                  disabled={busy}
                  onChange={(event) => {
                    setTitle(event.target.value);
                    setError(null);
                  }}
                  autoFocus={!isEditing}
                />
              </Field>

              <div className="food-section-members-box">
                <div className="food-section-members-head">
                  <div className="food-section-members-title">
                    <h3>بدائل التبادل الغذائي</h3>
                    <span
                      className={`food-section-status-pill is-${memberStatusTone}`}
                    >
                      {members.length >= 2 ? (
                        <CheckCircle2 size={13} aria-hidden="true" />
                      ) : (
                        <Info size={13} aria-hidden="true" />
                      )}
                      <span>{formatAlternativesLabel(members.length)}</span>
                    </span>
                  </div>
                  <button
                    type="button"
                    className="button secondary compact"
                    disabled={busy}
                    onClick={addMember}
                  >
                    <Plus size={15} aria-hidden="true" />
                    <span>إضافة بديل</span>
                  </button>
                </div>

                {members.length === 0 ? (
                  <div className="food-section-members-empty">
                    <p>
                      لا توجد أطعمة داخل هذا القسم حالياً. يمكنك حفظ القسم كما
                      هو ثم إضافة الأطعمة له مباشرةً من{' '}
                      <strong>مكتبة الأطعمة</strong>، أو إضافة بدائل الآن من
                      الزر أعلاه.
                    </p>
                  </div>
                ) : (
                  <div className="repeatable-list food-section-members-list">
                    {members.map((member, index) => (
                      <div
                        className="repeatable-card"
                        key={member._uid || index}
                      >
                        <div className="repeatable-card-head">
                          <span className="repeatable-card-title">
                            بديل {index + 1}
                          </span>
                          <button
                            className="remove-btn"
                            type="button"
                            disabled={busy}
                            aria-label={`إزالة البديل ${index + 1}`}
                            onClick={() => removeMember(index)}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            <span>إزالة</span>
                          </button>
                        </div>
                        <div className="repeatable-fields exchange-member-fields">
                          <Field label="الطعام">
                            <VersionSelect
                              value={member.foodVersionId}
                              items={foodOptions}
                              loadOptions={searchFoods}
                              disabled={busy}
                              onChange={(foodVersionId) =>
                                setMember(index, { foodVersionId })
                              }
                            />
                          </Field>
                          <Field label="جرام لكل وحدة">
                            <input
                              type="number"
                              min="1"
                              step="any"
                              disabled={busy}
                              value={member.portionGPerUnit}
                              onChange={(e) =>
                                setMember(index, {
                                  portionGPerUnit: Number(e.target.value),
                                })
                              }
                            />
                          </Field>
                          <Field label="وصف الحصة الظاهر">
                            <input
                              disabled={busy}
                              value={member.displayPortion}
                              placeholder="مثال: 100 g"
                              onChange={(e) =>
                                setMember(index, {
                                  displayPortion: e.target.value,
                                })
                              }
                            />
                          </Field>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="food-section-dialog-footer">
                {isEditing ? (
                  <button
                    type="button"
                    className="button ghost-danger"
                    disabled={busy}
                    onClick={() => setConfirmDelete(true)}
                  >
                    <ButtonContent busy={deleting}>
                      <Trash2 size={15} aria-hidden="true" />
                      <span>حذف القسم</span>
                    </ButtonContent>
                  </button>
                ) : (
                  <span />
                )}
                <div className="actions">
                  <button
                    type="button"
                    className="button secondary"
                    disabled={busy}
                    onClick={onClose}
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="button primary"
                    disabled={busy}
                  >
                    <ButtonContent busy={saving}>
                      <span>{isEditing ? 'حفظ التعديلات' : 'إنشاء القسم'}</span>
                    </ButtonContent>
                  </button>
                </div>
              </div>
            </>
          )}
        </form>
      </dialog>

      {confirmDelete && (
        <ConfirmDialog
          title="حذف قسم التبادل الغذائي نهائياً؟"
          action="تأكيد الحذف"
          destructive
          onCancel={() => setConfirmDelete(false)}
          onConfirm={handleDeleteConfirmed}
        >
          سيتم حذف قسم التبادل الغذائي هذا. لن يتم الحذف إذا كان مستخدماً حالياً
          داخل أي وجبة أو لدى متدرب نشط.
        </ConfirmDialog>
      )}
    </>
  );
}

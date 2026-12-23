import { useEffect, useRef, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { makeAutoSlug, splitList } from './program';
import { ButtonContent, ConfirmDialog, ErrorNotice, Field } from './ui';
import { TagChoiceGroup } from './VideosStudio';

export function IngredientEditorDialog({
  api,
  item,
  allergenOptions = [],
  onClose,
  onSaved,
  onDeleted,
}) {
  const isEditing = Boolean(item?.id);
  const dialogRef = useRef(null);
  const [title, setTitle] = useState(item?.title || '');
  const [allergenCodes, setAllergenCodes] = useState(() =>
    (item?.allergen_codes || []).map((c) => String(c).toUpperCase()),
  );
  const [dietaryTagsText, setDietaryTagsText] = useState(() =>
    (item?.dietary_tags || []).join(', '),
  );
  const [loadingDetail, setLoadingDetail] = useState(Boolean(item?.id));
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const node = dialogRef.current;
    node?.showModal();
    return () => {
      if (node?.open) node.close();
    };
  }, []);

  useEffect(() => {
    if (!item?.id) return;
    let active = true;
    setLoadingDetail(true);
    api(`/admin/ingredients/${item.id}`)
      .then((detail) => {
        if (!active || !detail) return;
        setTitle(detail.title || '');
        setAllergenCodes(
          (detail.allergen_codes || []).map((c) => String(c).toUpperCase()),
        );
        setDietaryTagsText((detail.dietary_tags || []).join(', '));
      })
      .catch((reason) => {
        if (!active) return;
        setError(reason);
      })
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [api, item?.id]);

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError(new Error('يرجى إدخال اسم المكوّن.'));
      return;
    }
    setSaving(true);
    setError(null);
    const content = {
      title: trimmedTitle,
      allergenCodes: [...new Set(allergenCodes.map((c) => c.toUpperCase()))],
      dietaryTags: splitList(dietaryTagsText),
    };
    try {
      let saved;
      if (isEditing) {
        saved = await api(`/admin/ingredients/${item.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ content }),
        });
      } else {
        saved = await api('/admin/ingredients', {
          method: 'POST',
          body: JSON.stringify({
            slug: makeAutoSlug('ingredient', trimmedTitle),
            content,
          }),
        });
      }
      onSaved(saved, isEditing);
    } catch (reason) {
      setError(reason);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setConfirmDelete(false);
    setSaving(true);
    setError(null);
    try {
      await api(`/admin/ingredients/${item.id}`, { method: 'DELETE' });
      onDeleted(item.id);
    } catch (reason) {
      setError(reason);
    } finally {
      setSaving(false);
    }
  }

  const busy = saving || loadingDetail;

  return (
    <>
      <dialog
        ref={dialogRef}
        className="confirm modal-wide allergen-dialog"
        onCancel={(event) => {
          event.preventDefault();
          if (!saving) onClose();
        }}
      >
        <form
          onSubmit={handleSubmit}
          className="allergen-dialog-form"
          noValidate
        >
          <div className="modal-head">
            <div>
              <h2>{isEditing ? 'تعديل المكوّن' : 'إضافة مكوّن جديد'}</h2>
              <p className="inline-help">
                {isEditing
                  ? 'عدّل اسم المكوّن أو مسببات الحساسية أو الوسوم الغذائية المرتبطة به.'
                  : 'أضف مكوّناً غذائياً جديداً ليظهر فوراً في محرر الأطعمة ومسببات الحساسية.'}
              </p>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="إغلاق النافذة"
              disabled={saving}
              onClick={onClose}
            >
              <X size={19} />
            </button>
          </div>

          <ErrorNotice error={error} />

          <div className="field-grid">
            <Field
              label="اسم المكوّن"
              hint="الاسم الظاهر في الأطعمة وقائمة مسببات الحساسية (مثال: Wheat أو Egg)."
              full
            >
              <input
                dir="auto"
                name="title"
                maxLength={120}
                placeholder="مثال: Chicken breast"
                value={title}
                disabled={busy}
                onChange={(event) => setTitle(event.target.value)}
                autoFocus
              />
            </Field>

            {allergenOptions.length > 0 ? (
              <TagChoiceGroup
                legend="مسببات الحساسية"
                options={allergenOptions.map((opt) => ({
                  code: String(opt.code).toUpperCase(),
                  label: opt.label || opt.code,
                }))}
                selected={allergenCodes}
                onChange={(nextCodes) => setAllergenCodes(nextCodes)}
                hint="اختر من قائمة مسببات الحساسية المعتمدة في النظام."
              />
            ) : (
              <Field
                label="رموز مسببات الحساسية"
                hint="افصل بينها بفاصلة (مثل: MILK, EGG, WHEAT, PEANUT, FISH)."
                full
              >
                <input
                  dir="ltr"
                  name="allergenCodes"
                  value={allergenCodes.join(', ')}
                  disabled={busy}
                  onChange={(event) =>
                    setAllergenCodes(
                      splitList(event.target.value).map((c) => c.toUpperCase()),
                    )
                  }
                />
              </Field>
            )}

            <Field
              label="الوسوم الغذائية"
              hint="وسوم اختيارية مفصولة بفاصلة (مثل: high_protein, dairy)."
              full
            >
              <input
                dir="ltr"
                name="dietaryTags"
                value={dietaryTagsText}
                disabled={busy}
                onChange={(event) => setDietaryTagsText(event.target.value)}
              />
            </Field>
          </div>

          <div
            className="actions allergen-dialog-actions"
            style={{ justifyContent: isEditing ? 'space-between' : 'flex-end' }}
          >
            {isEditing && (
              <button
                type="button"
                className="button danger-soft"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={15} aria-hidden="true" />
                <span>حذف المكوّن</span>
              </button>
            )}
            <div className="actions">
              <button
                type="button"
                className="button secondary"
                disabled={saving}
                onClick={onClose}
              >
                إلغاء
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                <ButtonContent busy={saving}>
                  <span>{isEditing ? 'حفظ التعديلات' : 'إضافة المكوّن'}</span>
                </ButtonContent>
              </button>
            </div>
          </div>
        </form>
      </dialog>

      {confirmDelete && (
        <ConfirmDialog
          title="حذف هذا المكوّن نهائياً؟"
          action="تأكيد الحذف"
          destructive
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => void handleDelete()}
        >
          سيتم حذف هذا المكوّن نهائياً من قاعدة البيانات. لن يتم الحذف إذا كان
          المكوّن مستخدماً حالياً داخل أي طعام.
        </ConfirmDialog>
      )}
    </>
  );
}

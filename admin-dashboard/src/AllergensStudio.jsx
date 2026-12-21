import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wheat,
  X,
} from 'lucide-react';
import { fetchPage } from './api';
import { ButtonContent, ConfirmDialog, ErrorNotice, Field, Notice } from './ui';

function hashLabelHex(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function deriveAllergenCode(label) {
  const trimmed = String(label || '').trim();
  const isAsciiOnly = /^[\x20-\x7e]+$/.test(trimmed);
  if (isAsciiOnly) {
    const latin = trimmed
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .replace(/_+/g, '_');
    if (/^[A-Z][A-Z0-9_]{1,49}$/.test(latin)) {
      return latin;
    }
    if (/^[A-Z0-9_]+$/.test(latin) && latin.length > 0) {
      return `ALLERGEN_${latin}`.slice(0, 50);
    }
  }
  const normalized = trimmed.toLowerCase().replace(/\s+/g, ' ');
  return `ALLERGEN_${hashLabelHex(normalized)}`;
}

function formatIngredientsCount(count) {
  const n = Number(count) || 0;
  if (n === 0) return 'لا توجد مكونات مرتبطة';
  if (n === 1) return 'مكوّن واحد';
  if (n === 2) return 'مكوّنان';
  if (n <= 10) return `${n} مكونات`;
  return `${n} مكوّناً`;
}

function IngredientMultiSelect({
  ingredients,
  initialLinkedIngredients = [],
  allergenLabelsByCode,
  loading,
  selectedIds,
  onChange,
  currentAllergenCode,
  disabled = false,
}) {
  const [search, setSearch] = useState('');
  const [onlySelected, setOnlySelected] = useState(false);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const byId = useMemo(() => {
    const map = new Map();
    for (const item of initialLinkedIngredients) map.set(item.id, item);
    for (const item of ingredients) map.set(item.id, item);
    return map;
  }, [ingredients, initialLinkedIngredients]);

  const selectedItems = useMemo(
    () => selectedIds.map((id) => byId.get(id)).filter(Boolean),
    [selectedIds, byId],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ingredients.filter((item) => {
      if (onlySelected && !selectedSet.has(item.id)) return false;
      if (!q) return true;
      return (
        String(item.title || '')
          .toLowerCase()
          .includes(q) ||
        String(item.slug || '')
          .toLowerCase()
          .includes(q)
      );
    });
  }, [ingredients, search, onlySelected, selectedSet]);

  function toggle(id) {
    if (disabled) return;
    if (selectedSet.has(id)) {
      onChange(selectedIds.filter((item) => item !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  }

  function clearAll() {
    if (disabled || selectedIds.length === 0) return;
    onChange([]);
  }

  return (
    <div className="ing-multiselect">
      <div className="ing-multiselect-head">
        <div className="ing-multiselect-title-wrap">
          <span className="ing-multiselect-title">
            <Wheat size={15} aria-hidden="true" />
            <span>المكونات المرتبطة بهذا المسبب (اختياري)</span>
          </span>
          <span className="ing-multiselect-counter">
            {selectedIds.length > 0
              ? `محدد: ${formatIngredientsCount(selectedIds.length)}`
              : 'لم يتم تحديد مكونات'}
          </span>
        </div>
        {selectedIds.length > 0 && (
          <button
            type="button"
            className="text-button"
            disabled={disabled}
            onClick={clearAll}
          >
            مسح التحديد
          </button>
        )}
      </div>

      <p className="inline-help ing-multiselect-help">
        اختر المكونات الغذائية التي تحتوي على هذا المسبب. سيتم تحديث ربط
        الحساسية تلقائياً في صفحة المكونات وفحص وجبات المتدربين.
      </p>

      {selectedItems.length > 0 && (
        <div className="ing-selected-tray" aria-label="المكونات المحددة حالياً">
          {selectedItems.map((item) => (
            <span key={item.id} className="ing-selected-chip">
              <span dir="auto">{item.title}</span>
              <button
                type="button"
                className="ing-chip-remove"
                aria-label={`إزالة ${item.title}`}
                disabled={disabled}
                onClick={() => toggle(item.id)}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="ing-multiselect-box">
        <div className="ing-multiselect-toolbar">
          <div className="ing-multiselect-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              dir="auto"
              value={search}
              disabled={disabled}
              placeholder="ابحث عن مكوّن بالاسم أو المعرّف…"
              onChange={(event) => setSearch(event.target.value)}
            />
            {search && (
              <button
                type="button"
                className="ing-search-clear"
                aria-label="مسح البحث"
                onClick={() => setSearch('')}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>
          <div
            className="ing-multiselect-filter"
            role="group"
            aria-label="تصفية قائمة المكونات"
          >
            <button
              type="button"
              className={!onlySelected ? 'is-active' : ''}
              onClick={() => setOnlySelected(false)}
            >
              الكل ({ingredients.length})
            </button>
            <button
              type="button"
              className={onlySelected ? 'is-active' : ''}
              onClick={() => setOnlySelected(true)}
            >
              المحددة ({selectedIds.length})
            </button>
          </div>
        </div>

        <div
          className="ing-multiselect-list"
          role="listbox"
          aria-multiselectable="true"
          aria-label="قائمة المكونات الغذائية"
        >
          {loading ? (
            <div className="ing-multiselect-empty" role="status">
              <span className="spinner" /> جارٍ تحميل المكونات…
            </div>
          ) : filtered.length === 0 ? (
            <div className="ing-multiselect-empty">
              {ingredients.length === 0
                ? 'لا توجد مكونات غذائية نشطة في النظام حالياً.'
                : onlySelected
                  ? 'لم يتم تحديد أي مكوّنات بعد.'
                  : 'لا توجد مكونات مطابقة لكلمة البحث.'}
            </div>
          ) : (
            filtered.map((item) => {
              const checked = selectedSet.has(item.id);
              const otherAllergens = (item.allergen_codes || []).filter(
                (code) => code !== currentAllergenCode,
              );
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={checked}
                  disabled={disabled}
                  className={`ing-option${checked ? ' is-selected' : ''}`}
                  onClick={() => toggle(item.id)}
                >
                  <span
                    className={`ing-checkbox${checked ? ' is-checked' : ''}`}
                    aria-hidden="true"
                  >
                    {checked && <Check size={13} strokeWidth={2.8} />}
                  </span>
                  <span className="ing-option-body">
                    <span className="ing-option-main">
                      <strong dir="auto">{item.title}</strong>
                      <code className="ing-option-slug" dir="ltr">
                        {item.slug}
                      </code>
                    </span>
                    {otherAllergens.length > 0 && (
                      <span className="ing-option-meta">
                        {otherAllergens.slice(0, 3).map((code) => (
                          <span
                            key={code}
                            className="ing-allergen-mini"
                            dir="auto"
                          >
                            {allergenLabelsByCode?.get(code) || code}
                          </span>
                        ))}
                        {otherAllergens.length > 3 && (
                          <span className="ing-allergen-mini">
                            +{otherAllergens.length - 3}
                          </span>
                        )}
                      </span>
                    )}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

function AllergenEditorDialog({
  api,
  item,
  defaultOrder,
  ingredients,
  ingredientsLoading,
  allergenLabelsByCode,
  onClose,
  onSaved,
}) {
  const isEditing = Boolean(item);
  const dialogRef = useRef(null);
  const [label, setLabel] = useState(item?.label || '');
  const [displayOrder, setDisplayOrder] = useState(
    String(item?.display_order ?? defaultOrder),
  );
  const [selectedIngredientIds, setSelectedIngredientIds] = useState(
    () => item?.ingredient_ids || [],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const node = dialogRef.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    setError(null);

    const trimmedLabel = label.trim();
    const parsedOrder = Number(displayOrder);

    if (!trimmedLabel) {
      setError(new Error('يرجى إدخال اسم مسبب الحساسية.'));
      return;
    }
    if (
      !Number.isInteger(parsedOrder) ||
      parsedOrder < 0 ||
      parsedOrder > 100000
    ) {
      setError(new Error('ترتيب العرض يجب أن يكون رقماً صحيحاً (0 أو أكثر).'));
      return;
    }

    setSaving(true);
    try {
      let saved;
      if (isEditing) {
        saved = await api(
          `/admin/lookups/allergens/${encodeURIComponent(item.code)}`,
          {
            method: 'PATCH',
            body: {
              label: trimmedLabel,
              display_order: parsedOrder,
              ingredient_ids: selectedIngredientIds,
            },
          },
        );
      } else {
        saved = await api('/admin/lookups/allergens', {
          method: 'POST',
          body: {
            code: deriveAllergenCode(trimmedLabel),
            label: trimmedLabel,
            display_order: parsedOrder,
            ingredient_ids: selectedIngredientIds,
          },
        });
      }
      onSaved(saved, isEditing);
    } catch (reason) {
      setError(reason);
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="confirm modal-wide allergen-dialog"
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onClose();
      }}
    >
      <form onSubmit={handleSubmit} className="allergen-dialog-form" noValidate>
        <div className="modal-head">
          <div>
            <h2>
              {isEditing ? 'تعديل مسبب الحساسية' : 'إضافة مسبب حساسية جديد'}
            </h2>
            <p className="inline-help">
              {isEditing
                ? 'عدّل اسم مسبب الحساسية أو الترتيب أو المكونات المرتبطة به.'
                : 'أضف مسبب حساسية جديداً ليظهر للمتدربين وفي مكتبة المكونات فوراً.'}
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

        <div className="field-grid allergen-form-grid">
          <Field
            label="اسم مسبب الحساسية"
            hint="الاسم الظاهر للمتدربين وفي لوحة التحكم (مثل: Gluten أو Sesame)."
          >
            <input
              dir="auto"
              name="label"
              maxLength={100}
              placeholder="مثال: Gluten"
              value={label}
              disabled={saving}
              onChange={(event) => setLabel(event.target.value)}
              autoFocus
            />
          </Field>

          <Field
            label="ترتيب العرض"
            hint="رقم أصغر يظهر أولاً في قائمة الاختيارات بالتطبيق."
          >
            <input
              type="number"
              min="0"
              max="100000"
              step="1"
              name="displayOrder"
              value={displayOrder}
              disabled={saving}
              onChange={(event) => setDisplayOrder(event.target.value)}
            />
          </Field>
        </div>

        <IngredientMultiSelect
          ingredients={ingredients}
          initialLinkedIngredients={item?.ingredients || []}
          allergenLabelsByCode={allergenLabelsByCode}
          loading={ingredientsLoading}
          selectedIds={selectedIngredientIds}
          onChange={setSelectedIngredientIds}
          currentAllergenCode={isEditing ? item.code : ''}
          disabled={saving}
        />

        <div className="actions allergen-dialog-actions">
          <button
            type="button"
            className="button secondary"
            disabled={saving}
            onClick={onClose}
          >
            إلغاء
          </button>
          <button type="submit" className="button primary" disabled={saving}>
            <ButtonContent busy={saving}>
              <span>{isEditing ? 'حفظ التعديلات' : 'إضافة مسبب الحساسية'}</span>
            </ButtonContent>
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function AllergensStudio({ api, realtimeTick = 0 }) {
  const [items, setItems] = useState([]);
  const [ingredients, setIngredients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [ingredientsLoading, setIngredientsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [editorState, setEditorState] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busyCode, setBusyCode] = useState('');
  const loadedOnceRef = useRef(false);

  const loadAllergens = useCallback(
    async (signal) => {
      if (!loadedOnceRef.current) setLoading(true);
      setError(null);
      try {
        const res = await api('/admin/lookups/allergens', { signal });
        loadedOnceRef.current = true;
        setItems(Array.isArray(res?.items) ? res.items : []);
      } catch (reason) {
        if (reason?.name === 'AbortError') return;
        setError(reason);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [api],
  );

  const loadAllIngredients = useCallback(
    async (signal) => {
      setIngredientsLoading(true);
      try {
        const all = [];
        let offset = 0;
        const limit = 100;
        let total = Infinity;
        while (offset < total) {
          const page = await fetchPage(api, '/admin/ingredients', {
            limit,
            offset,
            status: 'PUBLISHED',
            signal,
          });
          all.push(...page.items);
          total = page.total;
          if (page.items.length < limit) break;
          offset += limit;
        }
        all.sort((a, b) =>
          String(a.title || a.slug).localeCompare(String(b.title || b.slug)),
        );
        if (!signal?.aborted) setIngredients(all);
      } catch (reason) {
        if (reason?.name === 'AbortError') return;
      } finally {
        if (!signal?.aborted) setIngredientsLoading(false);
      }
    },
    [api],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadAllergens(controller.signal);
    void loadAllIngredients(controller.signal);
    return () => controller.abort();
  }, [loadAllergens, loadAllIngredients, realtimeTick]);

  const allergenLabelsByCode = useMemo(
    () => new Map(items.map((item) => [item.code, item.label])),
    [items],
  );

  const stats = useMemo(() => {
    let totalLinks = 0;
    let maxOrder = 0;
    for (const item of items) {
      totalLinks += Number(item.ingredient_count || 0);
      if (Number(item.display_order) > maxOrder) {
        maxOrder = Number(item.display_order);
      }
    }
    return { totalCount: items.length, totalLinks, maxOrder };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (!q) return true;
      const inLabel = String(item.label || '')
        .toLowerCase()
        .includes(q);
      const inCode = String(item.code || '')
        .toLowerCase()
        .includes(q);
      const inIngredients = (item.ingredients || []).some(
        (ing) =>
          String(ing.title || '')
            .toLowerCase()
            .includes(q) ||
          String(ing.slug || '')
            .toLowerCase()
            .includes(q),
      );
      return inLabel || inCode || inIngredients;
    });
  }, [items, search]);

  async function handleDeleteConfirmed() {
    if (!deleting) return;
    const target = deleting;
    setDeleting(null);
    setBusyCode(target.code);
    setError(null);
    setNotice('');
    try {
      await api(`/admin/lookups/allergens/${encodeURIComponent(target.code)}`, {
        method: 'DELETE',
      });
      setNotice(`تم حذف مسبب الحساسية «${target.label}» نهائياً.`);
      await loadAllergens();
      await loadAllIngredients();
    } catch (reason) {
      setError(reason);
    } finally {
      setBusyCode('');
    }
  }

  function handleSaved(saved, wasEditing) {
    setEditorState(null);
    setNotice(
      wasEditing
        ? `تم تحديث «${saved.label}» ومزامنة مكوناته المرتبطة بنجاح.`
        : `تمت إضافة مسبب الحساسية «${saved.label}» بنجاح.`,
    );
    void loadAllergens();
    void loadAllIngredients();
  }

  return (
    <div className="allergens-page">
      <header className="page-heading">
        <div>
          <h1>مسببات الحساسية</h1>
          <p>
            إدارة قائمة مسببات الحساسية المتاحة للمتدربين وربطها مباشرةً
            بالمكونات الغذائية لفحص أمان الوجبات تلقائياً.
          </p>
        </div>
        <button
          type="button"
          className="button primary"
          onClick={() => setEditorState({ mode: 'create', item: null })}
        >
          <Plus size={16} aria-hidden="true" />
          <span>إضافة مسبب حساسية</span>
        </button>
      </header>

      <div className="allergen-kpi-grid" aria-label="ملخص مسببات الحساسية">
        <div className="allergen-kpi-card">
          <div className="allergen-kpi-icon is-active">
            <ShieldCheck size={18} aria-hidden="true" />
          </div>
          <div>
            <div className="allergen-kpi-value">{stats.totalCount}</div>
            <div className="allergen-kpi-label">إجمالي مسببات الحساسية</div>
          </div>
        </div>
        <div className="allergen-kpi-card">
          <div className="allergen-kpi-icon is-accent">
            <Wheat size={18} aria-hidden="true" />
          </div>
          <div>
            <div className="allergen-kpi-value">{stats.totalLinks}</div>
            <div className="allergen-kpi-label">إجمالي روابط المكونات</div>
          </div>
        </div>
      </div>

      <ErrorNotice error={error} />
      <Notice text={notice} />

      <div className="list-controls">
        <div className="search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            dir="auto"
            value={search}
            placeholder="ابحث بالاسم أو المكوّن المرتبط…"
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>

      {loading ? (
        <div className="loading-list" role="status">
          <span className="spinner" /> جارٍ تحميل مسببات الحساسية…
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="empty-state">
          <ShieldAlert size={28} aria-hidden="true" />
          <h3>لا توجد نتائج مطابقة</h3>
          <p>
            {items.length === 0
              ? 'ابدأ بإضافة أول مسبب حساسية لربطه بالمكونات الغذائية.'
              : 'جرّب تعديل كلمة البحث.'}
          </p>
        </div>
      ) : (
        <div className="allergen-table-wrap">
          <table className="allergen-table">
            <thead>
              <tr>
                <th>مسبب الحساسية</th>
                <th>المكونات المرتبطة</th>
                <th>الترتيب</th>
                <th>الإجراءات</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map((item) => {
                const linked = item.ingredients || [];
                const isBusy = busyCode === item.code;
                return (
                  <tr key={item.code}>
                    <td>
                      <strong className="allergen-title" dir="auto">
                        {item.label}
                      </strong>
                    </td>
                    <td>
                      {linked.length > 0 ? (
                        <div className="allergen-ing-pills">
                          {linked.slice(0, 3).map((ing) => (
                            <span
                              key={ing.id}
                              className="allergen-ing-pill"
                              dir="auto"
                            >
                              {ing.title}
                            </span>
                          ))}
                          {linked.length > 3 && (
                            <span className="allergen-ing-more">
                              +{linked.length - 3} أخرى
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="allergen-unlinked">
                          غير مرتبط بمكونات
                        </span>
                      )}
                    </td>
                    <td>
                      <span className="allergen-order-badge">
                        #{item.display_order}
                      </span>
                    </td>
                    <td>
                      <div className="allergen-row-actions">
                        <button
                          type="button"
                          className="button secondary compact"
                          disabled={isBusy}
                          onClick={() => setEditorState({ mode: 'edit', item })}
                        >
                          <Pencil size={14} aria-hidden="true" />
                          <span>تعديل</span>
                        </button>
                        <button
                          type="button"
                          className="button secondary compact allergen-deactivate-btn"
                          disabled={isBusy || stats.totalCount <= 1}
                          title={
                            stats.totalCount <= 1
                              ? 'يجب الإبقاء على مسبب حساسية واحد على الأقل'
                              : 'حذف مسبب الحساسية'
                          }
                          onClick={() => setDeleting(item)}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          <span>حذف</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editorState && (
        <AllergenEditorDialog
          api={api}
          item={editorState.item}
          defaultOrder={stats.maxOrder + 1}
          ingredients={ingredients}
          ingredientsLoading={ingredientsLoading}
          allergenLabelsByCode={allergenLabelsByCode}
          onClose={() => setEditorState(null)}
          onSaved={handleSaved}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title={`حذف «${deleting.label}» نهائياً؟`}
          action="تأكيد الحذف"
          destructive
          busy={busyCode === deleting.code}
          onCancel={() => setDeleting(null)}
          onConfirm={handleDeleteConfirmed}
        >
          <p>
            سيتم حذف مسبب الحساسية «{deleting.label}» نهائياً من قاعدة البيانات.
            إذا كان مرتبطاً بمكونات أو مسجّلاً في ملفات متدربين فسيُمنع الحذف
            حفاظاً على سلامة البيانات.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

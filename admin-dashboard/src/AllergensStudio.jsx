import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Wheat,
  X,
} from 'lucide-react';
import { fetchPage } from './api';
import { ButtonContent, ConfirmDialog, ErrorNotice, Field, Notice } from './ui';

const CODE_REGEX = /^[A-Z][A-Z0-9_]{1,49}$/;

function suggestAllergenCode(label) {
  const cleaned = String(label || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
  if (!cleaned) return '';
  return /^[A-Z]/.test(cleaned) ? cleaned.slice(0, 50) : '';
}

function normalizeCodeInput(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^A-Z0-9_]/g, '')
    .slice(0, 50);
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
              const verified = item.verification_status === 'VERIFIED';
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
                    <span className="ing-option-meta">
                      <span
                        className={`ing-verify-pill ${verified ? 'is-verified' : 'is-unverified'}`}
                      >
                        {verified ? 'موثّق' : 'غير موثّق'}
                      </span>
                      {otherAllergens.slice(0, 3).map((code) => (
                        <span
                          key={code}
                          className="ing-allergen-mini"
                          dir="ltr"
                        >
                          {code}
                        </span>
                      ))}
                      {otherAllergens.length > 3 && (
                        <span className="ing-allergen-mini">
                          +{otherAllergens.length - 3}
                        </span>
                      )}
                    </span>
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
  onClose,
  onSaved,
}) {
  const isEditing = Boolean(item);
  const dialogRef = useRef(null);
  const [label, setLabel] = useState(item?.label || '');
  const [code, setCode] = useState(item?.code || '');
  const [codeTouched, setCodeTouched] = useState(isEditing);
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

  function handleLabelChange(event) {
    const nextLabel = event.target.value;
    setLabel(nextLabel);
    if (!isEditing && !codeTouched) {
      setCode(suggestAllergenCode(nextLabel));
    }
  }

  function handleCodeChange(event) {
    setCodeTouched(true);
    setCode(normalizeCodeInput(event.target.value));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    setError(null);

    const trimmedLabel = label.trim();
    const normalizedCode = normalizeCodeInput(code);
    const parsedOrder = Number(displayOrder);

    if (!trimmedLabel) {
      setError(new Error('يرجى إدخال اسم مسبب الحساسية.'));
      return;
    }
    if (!isEditing && !CODE_REGEX.test(normalizedCode)) {
      setError(
        new Error(
          'الكود المرجعي يجب أن يبدأ بحرف إنجليزي كبير ويتكون من 2 إلى 50 حرفاً (A-Z و 0-9 و _ فقط).',
        ),
      );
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
            code: normalizedCode,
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
                ? 'عدّل اسم العرض أو الترتيب أو المكونات المرتبطة بهذا المسبب.'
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
              onChange={handleLabelChange}
              autoFocus
            />
          </Field>

          <Field
            label="الكود المرجعي (Code)"
            hint={
              isEditing
                ? 'ثابت بعد الإنشاء لضمان عدم كسر فحص الحساسية للمتدربين.'
                : 'يُستخدم داخلياً في المطابقة (أحرف إنجليزية كبيرة وشرطة سفلية مثل TREE_NUT).'
            }
          >
            <input
              dir="ltr"
              name="code"
              maxLength={50}
              placeholder="GLUTEN"
              value={code}
              disabled={saving || isEditing}
              onChange={handleCodeChange}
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
          loading={ingredientsLoading}
          selectedIds={selectedIngredientIds}
          onChange={setSelectedIngredientIds}
          currentAllergenCode={isEditing ? item.code : normalizeCodeInput(code)}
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
            <ButtonContent
              loading={saving}
              label={isEditing ? 'حفظ التعديلات' : 'إضافة مسبب الحساسية'}
              loadingLabel="جارٍ الحفظ…"
            />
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
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [editorState, setEditorState] = useState(null);
  const [deactivating, setDeactivating] = useState(null);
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

  const stats = useMemo(() => {
    let activeCount = 0;
    let inactiveCount = 0;
    let totalLinks = 0;
    let maxOrder = 0;
    for (const item of items) {
      if (item.active) activeCount += 1;
      else inactiveCount += 1;
      totalLinks += Number(item.ingredient_count || 0);
      if (Number(item.display_order) > maxOrder) {
        maxOrder = Number(item.display_order);
      }
    }
    return { activeCount, inactiveCount, totalLinks, maxOrder };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter === 'ACTIVE' && !item.active) return false;
      if (statusFilter === 'INACTIVE' && item.active) return false;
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
  }, [items, search, statusFilter]);

  async function handleDeactivateConfirmed() {
    if (!deactivating) return;
    const target = deactivating;
    setDeactivating(null);
    setBusyCode(target.code);
    setError(null);
    setNotice('');
    try {
      await api(`/admin/lookups/allergens/${encodeURIComponent(target.code)}`, {
        method: 'DELETE',
      });
      setNotice(
        `تم تعطيل «${target.label}» (${target.code}). لن يظهر في الاختيارات الجديدة مع الحفاظ على حماية المستخدمين المسجّلين سابقاً.`,
      );
      await loadAllergens();
    } catch (reason) {
      setError(reason);
    } finally {
      setBusyCode('');
    }
  }

  async function handleReactivate(target) {
    setBusyCode(target.code);
    setError(null);
    setNotice('');
    try {
      await api(`/admin/lookups/allergens/${encodeURIComponent(target.code)}`, {
        method: 'PATCH',
        body: { active: true },
      });
      setNotice(`تمت إعادة تفعيل «${target.label}» (${target.code}) بنجاح.`);
      await loadAllergens();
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
        ? `تم تحديث «${saved.label}» (${saved.code}) ومزامنة مكوناته المرتبطة بنجاح.`
        : `تمت إضافة مسبب الحساسية «${saved.label}» (${saved.code}) بنجاح.`,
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
            <div className="allergen-kpi-value">{stats.activeCount}</div>
            <div className="allergen-kpi-label">مسببات نشطة</div>
          </div>
        </div>
        <div className="allergen-kpi-card">
          <div className="allergen-kpi-icon is-muted">
            <ShieldOff size={18} aria-hidden="true" />
          </div>
          <div>
            <div className="allergen-kpi-value">{stats.inactiveCount}</div>
            <div className="allergen-kpi-label">معطّلة (محفوظة للسجلات)</div>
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
            placeholder="ابحث بالاسم أو الكود أو المكوّن المرتبط…"
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div
          className="allergen-status-tabs"
          role="tablist"
          aria-label="تصفية حسب الحالة"
        >
          {[
            { key: 'ALL', label: `الكل (${items.length})` },
            { key: 'ACTIVE', label: `نشط (${stats.activeCount})` },
            { key: 'INACTIVE', label: `معطّل (${stats.inactiveCount})` },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.key}
              className={statusFilter === tab.key ? 'is-active' : ''}
              onClick={() => setStatusFilter(tab.key)}
            >
              {tab.label}
            </button>
          ))}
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
              : 'جرّب تعديل كلمة البحث أو تغيير تصفية الحالة.'}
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
                <th>الحالة</th>
                <th>الإجراءات</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map((item) => {
                const linked = item.ingredients || [];
                const isBusy = busyCode === item.code;
                return (
                  <tr
                    key={item.code}
                    className={item.active ? '' : 'is-inactive'}
                  >
                    <td>
                      <div className="allergen-name-cell">
                        <strong dir="auto">{item.label}</strong>
                        <code className="allergen-code-pill" dir="ltr">
                          {item.code}
                        </code>
                      </div>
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
                      <span
                        className={`allergen-state-badge ${item.active ? 'is-active' : 'is-inactive'}`}
                      >
                        {item.active ? 'نشط' : 'معطّل'}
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
                        {item.active ? (
                          <button
                            type="button"
                            className="button secondary compact allergen-deactivate-btn"
                            disabled={isBusy || stats.activeCount <= 1}
                            title={
                              stats.activeCount <= 1
                                ? 'يجب الإبقاء على مسبب حساسية نشط واحد على الأقل'
                                : 'تعطيل مسبب الحساسية'
                            }
                            onClick={() => setDeactivating(item)}
                          >
                            <ShieldOff size={14} aria-hidden="true" />
                            <span>تعطيل</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="button primary compact"
                            disabled={isBusy}
                            onClick={() => handleReactivate(item)}
                          >
                            <RotateCcw size={14} aria-hidden="true" />
                            <span>إعادة تفعيل</span>
                          </button>
                        )}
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
          onClose={() => setEditorState(null)}
          onSaved={handleSaved}
        />
      )}

      {deactivating && (
        <ConfirmDialog
          title={`تعطيل «${deactivating.label}»؟`}
          action="تأكيد التعطيل"
          destructive
          busy={busyCode === deactivating.code}
          onCancel={() => setDeactivating(null)}
          onConfirm={handleDeactivateConfirmed}
        >
          <p>
            سيتم إخفاء مسبب الحساسية (<code dir="ltr">{deactivating.code}</code>
            ) من قائمة الاختيارات الجديدة للمتدربين والمكونات، مع الحفاظ الكامل
            على حماية المتدربين المسجّلين عليه سابقاً. يمكنك إعادة تفعيله في أي
            وقت.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

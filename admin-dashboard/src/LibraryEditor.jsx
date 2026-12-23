import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Film, Play, Plus, Trash2, Upload, X } from 'lucide-react';
import { fetchPage, listAll } from './api';
import { compressImageFile, formatBytes } from './imageCompress';
import {
  GYM_EQUIPMENT_OPTIONS,
  MUSCLE_GROUP_OPTIONS,
  formatDuration,
  makeAutoSlug,
  splitList,
} from './program';
import {
  ConfirmDialog,
  CustomSelect,
  ErrorNotice,
  Field,
  Notice,
  Status,
  VersionSelect,
} from './ui';
import {
  TagChoiceGroup,
  VideoPickerModal,
  VideoPreviewModal,
  VideoUploadModal,
} from './VideosStudio';
import {
  OutdatedReferencesBanner,
  VersionDeleteDialog,
  formatOldVersionsAr,
} from './VersionDeleteDialog';

let clientRowSeq = 0;
const nextRowKey = () => `row-${++clientRowSeq}`;

const emptyMealItem = () => ({
  _uid: nextRowKey(),
  memberId: '',
  exchangeUnits: 1,
});
const emptyFoodIngredient = () => ({
  _uid: nextRowKey(),
  ingredientId: '',
  quantityG: 100,
});
const emptySectionMember = () => ({
  _uid: nextRowKey(),
  foodVersionId: '',
  portionGPerUnit: 100,
  displayPortion: '100 g',
});
const toLines = (text) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

function contentForm(kind, item) {
  if (kind === 'meal-sections') {
    return {
      slug: item?.slug || '',
      title: item?.title || '',
    };
  }
  if (kind === 'ingredients') {
    return {
      slug: item?.slug || '',
      title: item?.title || '',
      dietaryTags: (item?.dietary_tags || []).join(', '),
      allergenCodes: (item?.allergen_codes || []).join(', '),
    };
  }
  const version = item?.versions?.[0];
  if (kind === 'food-sections') {
    return {
      slug: item?.slug || '',
      title: version?.title || '',
      members: version?.members?.map((m) => ({
        _uid: m.id || nextRowKey(),
        foodVersionId: m.food_version_id,
        portionGPerUnit: Number(m.portion_g_per_unit),
        displayPortion: m.display_portion || '100 g',
      })) || [emptySectionMember(), emptySectionMember()],
    };
  }
  if (kind === 'exercises') {
    const content = version?.content;
    return {
      slug: item?.slug || '',
      title: content?.title || '',
      description: content?.description || '',
      instructions: content?.instructions?.join('\n') || '',
      muscleGroups: Array.isArray(content?.muscleGroups)
        ? content.muscleGroups.map((code) => String(code).toUpperCase())
        : [],
      equipment: Array.isArray(content?.equipment)
        ? content.equipment.map((code) => String(code).toUpperCase())
        : [],
      sourceTitle: content?.source?.title || 'Motion Gym Exercise Library',
      sourceReference:
        content?.source?.reference || 'https://motionkw.tech/library/exercises',
      sourceLicense:
        content?.source?.licenseNotes ||
        'Motion-authored gym exercise instructions.',
      mediaId: content?.mediaId || '',
    };
  }
  if (kind === 'foods') {
    const content = version?.content;
    return {
      slug: item?.slug || '',
      title: content?.title || '',
      description: content?.description || '',
      preparation: content?.preparation || '',
      preparationState: content?.preparationState || 'COOKED',
      prepMinutes: content?.prepMinutes ?? 0,
      energyKcal100g: item ? (content?.energyKcal100g ?? '') : 100,
      proteinG100g: item ? (content?.proteinG100g ?? '') : 10,
      carbohydrateG100g: item ? (content?.carbohydrateG100g ?? '') : 10,
      fatG100g: item ? (content?.fatG100g ?? '') : 2,
      fiberG100g: item ? (content?.fiberG100g ?? '') : 1,
      sourceTitle: content?.nutrientSource?.title || 'USDA FoodData Central',
      sourceReference:
        content?.nutrientSource?.reference || 'https://fdc.nal.usda.gov/',
      sourceLicense:
        content?.nutrientSource?.licenseNotes || 'Public domain CC0 1.0',
      mediaId: content?.mediaId || '',
      ingredients: content?.ingredients?.map((i, idx) => ({
        _uid: `${i.ingredientId || 'ing'}-${idx}`,
        ingredientId: i.ingredientId,
        quantityG: Number(i.quantityG),
      })) || [emptyFoodIngredient()],
    };
  }
  return {
    slug: item?.slug || '',
    title: version?.title || '',
    sectionId: version?.section_id || '',
    items: version?.items.map((mealItem) => ({
      _uid: mealItem.id || nextRowKey(),
      memberId: mealItem.default_exchange_member_id,
      exchangeUnits: Number(mealItem.exchange_units),
    })) || [emptyMealItem()],
  };
}

function payload(kind, form, creating) {
  if (!form.title.trim()) throw new Error('يرجى إدخال الاسم / العنوان.');
  const autoSlug = form.slug?.trim() || makeAutoSlug(kind, form.title);
  const slug = creating ? { slug: autoSlug } : {};
  if (kind === 'meal-sections') {
    return {
      slug: autoSlug,
      title: form.title.trim(),
    };
  }
  if (kind === 'ingredients') {
    return {
      ...slug,
      content: {
        title: form.title.trim(),
        description: null,
        dietaryTags: splitList(form.dietaryTags),
        allergenCodes: splitList(form.allergenCodes).map((c) =>
          c.toUpperCase(),
        ),
      },
    };
  }
  if (kind === 'food-sections') {
    if (
      !form.members.length ||
      form.members.some(
        (m) =>
          !m.foodVersionId ||
          Number(m.portionGPerUnit) <= 0 ||
          !m.displayPortion.trim(),
      )
    ) {
      throw new Error(
        'اختر الطعام وكمية الجرامات لكل وحدة والوصف الظاهر لكل بديل.',
      );
    }
    return {
      ...slug,
      title: form.title.trim(),
      members: form.members.map((m) => ({
        foodVersionId: m.foodVersionId,
        portionGPerUnit: Number(m.portionGPerUnit),
        displayPortion: m.displayPortion.trim(),
      })),
    };
  }
  if (kind === 'exercises') {
    const instructions = toLines(form.instructions);
    const muscleGroups = Array.isArray(form.muscleGroups)
      ? form.muscleGroups.filter(Boolean)
      : splitList(form.muscleGroups);
    const equipment = Array.isArray(form.equipment)
      ? form.equipment.filter(Boolean)
      : splitList(form.equipment);
    if (
      !form.description.trim() ||
      !instructions.length ||
      !muscleGroups.length
    ) {
      throw new Error(
        'يرجى إدخال الوصف وخطوات الأداء واختيار مجموعة عضلية واحدة على الأقل.',
      );
    }
    return {
      ...slug,
      content: {
        title: form.title,
        description: form.description,
        instructions,
        muscleGroups,
        equipment,
        source: {
          title: form.sourceTitle?.trim() || 'Motion Gym Exercise Library',
          reference:
            form.sourceReference?.trim() ||
            'https://motionkw.tech/library/exercises',
          licenseNotes:
            form.sourceLicense?.trim() ||
            'Motion-authored gym exercise instructions.',
        },
        mediaId: form.mediaId || null,
      },
    };
  }
  if (kind === 'foods') {
    if (
      !form.preparation.trim() ||
      !form.ingredients.length ||
      form.ingredients.some((i) => !i.ingredientId || i.quantityG <= 0)
    ) {
      throw new Error(
        'يرجى إدخال طريقة التحضير ومكوّن واحد صالح على الأقل مع الكمية.',
      );
    }
    const numOrNull = (val) =>
      val === '' || val === null || val === undefined ? null : Number(val);
    return {
      ...slug,
      content: {
        title: form.title,
        ...(form.description?.trim()
          ? { description: form.description.trim() }
          : {}),
        preparation: form.preparation,
        preparationState: form.preparationState,
        prepMinutes: Number(form.prepMinutes) || 0,
        energyKcal100g: numOrNull(form.energyKcal100g),
        proteinG100g: numOrNull(form.proteinG100g),
        carbohydrateG100g: numOrNull(form.carbohydrateG100g),
        fatG100g: numOrNull(form.fatG100g),
        fiberG100g: numOrNull(form.fiberG100g),
        nutrientSource: {
          title: form.sourceTitle?.trim() || 'Motion Nutrition Library',
          reference:
            form.sourceReference?.trim() ||
            'https://motionkw.tech/library/foods',
          licenseNotes:
            form.sourceLicense?.trim() ||
            'Motion-authored food nutrition reference.',
        },
        mediaId: form.mediaId || null,
        ingredients: form.ingredients.map((i) => ({
          ingredientId: i.ingredientId,
          quantityG: Number(i.quantityG),
        })),
      },
    };
  }
  if (
    !form.sectionId ||
    !form.items.length ||
    form.items.some((item) => !item.memberId || item.exchangeUnits <= 0)
  ) {
    throw new Error('اختر قسم الوجبة وأضف طعاماً وكمية لكل عنصر.');
  }
  return {
    ...slug,
    title: form.title,
    sectionId: form.sectionId,
    items: form.items.map((item, position) => ({
      memberId: item.memberId,
      exchangeUnits: Number(item.exchangeUnits),
      position,
    })),
  };
}

function dedupeOptions(list) {
  const map = new Map();
  for (const opt of list) {
    if (opt?.value && !map.has(opt.value)) map.set(opt.value, opt);
  }
  return [...map.values()];
}

const mapFoodOption = (f) => ({
  value: f.version_id,
  label: `${f.content?.title || f.slug} (v${f.version})`,
  status: f.status,
});

const mapIngredientOption = (i) => ({
  value: i.id,
  label: i.title,
});

const mapExchangeMemberOption = (m) => {
  const foodVer = m.food_version ? ` v${m.food_version}` : '';
  const groupVer = m.group_version ? ` v${m.group_version}` : '';
  const archivedTag = m.group_archived || m.food_archived ? ' (مؤرشف)' : '';
  return {
    value: m.id,
    label: `${m.food_title}${foodVer} · ${m.group_title}${groupVer}${archivedTag}`,
    status: m.status,
  };
};

function mapMediaOption(file) {
  const kindLabel =
    file.mime === 'video/mp4'
      ? 'فيديو'
      : file.mime === 'image/webp'
        ? 'صورة WebP'
        : 'صورة';
  const sizePart = file.size ? ` · ${formatBytes(file.size)}` : '';
  return {
    value: file.id,
    label: `${kindLabel}${sizePart} · ${file.id.slice(0, 8)}`,
  };
}

async function loadMediaOptions(api, kindFilter) {
  const path = kindFilter
    ? `/admin/media?kind=${encodeURIComponent(kindFilter)}&includeArchived=false`
    : '/admin/media?includeArchived=false';
  const files = await listAll(api, path);
  return files
    .filter((file) => !file.library_archived && file.status === 'READY')
    .map(mapMediaOption);
}

async function getOptions(api, kind, loadedItem) {
  if (kind === 'meal-sections') {
    return {};
  }
  if (kind === 'ingredients') {
    const allergensRes = await api('/references/allergens').catch(() => ({
      items: [],
    }));
    return { allergens: allergensRes?.items || [] };
  }
  if (kind === 'food-sections') {
    const usedFoodIds = [
      ...new Set(
        (loadedItem?.versions?.[0]?.members || [])
          .map((m) => m.food_version_id)
          .filter(Boolean),
      ),
    ];
    const [recent, selected] = await Promise.all([
      fetchPage(api, '/admin/foods', {
        limit: 20,
        offset: 0,
        extra: { includeArchived: 'false', preferPublished: 'true' },
      }),
      usedFoodIds.length
        ? fetchPage(api, '/admin/foods', {
            limit: 100,
            offset: 0,
            extra: { ids: usedFoodIds.join(',') },
          })
        : Promise.resolve({ items: [] }),
    ]);
    return {
      foods: dedupeOptions([
        ...selected.items.map(mapFoodOption),
        ...recent.items.filter((f) => !f.archived).map(mapFoodOption),
      ]),
    };
  }
  if (kind === 'exercises') {
    const mediaId = loadedItem?.versions?.[0]?.content?.mediaId;
    const selectedVideo = mediaId
      ? await api(`/admin/media/${mediaId}`).catch(() => null)
      : null;
    return { selectedVideo };
  }
  if (kind === 'foods') {
    const usedIngIds = [
      ...new Set(
        (loadedItem?.versions?.[0]?.content?.ingredients || [])
          .map((i) => i.ingredientId)
          .filter(Boolean),
      ),
    ];
    const [recent, selected, media] = await Promise.all([
      fetchPage(api, '/admin/ingredients', {
        limit: 20,
        offset: 0,
        extra: { includeArchived: 'false' },
      }),
      usedIngIds.length
        ? fetchPage(api, '/admin/ingredients', {
            limit: 100,
            offset: 0,
            extra: { ids: usedIngIds.join(',') },
          })
        : Promise.resolve({ items: [] }),
      loadMediaOptions(api, 'image'),
    ]);
    return {
      ingredients: dedupeOptions([
        ...selected.items.map(mapIngredientOption),
        ...recent.items.filter((i) => !i.archived).map(mapIngredientOption),
      ]),
      media,
    };
  }
  const usedSectionId = loadedItem?.versions?.[0]?.section_id;
  const usedMemberIds = [
    ...new Set(
      (loadedItem?.versions?.[0]?.items || [])
        .map((item) => item.default_exchange_member_id)
        .filter(Boolean),
    ),
  ];
  const [recentSections, selectedSections, recentMembers, selectedMembers] =
    await Promise.all([
      fetchPage(api, '/admin/meal-sections', {
        limit: 20,
        offset: 0,
        extra: { includeArchived: 'false' },
      }),
      usedSectionId
        ? fetchPage(api, '/admin/meal-sections', {
            limit: 5,
            offset: 0,
            extra: { ids: usedSectionId },
          })
        : Promise.resolve({ items: [] }),
      fetchPage(api, '/admin/food-exchange-members', {
        limit: 20,
        offset: 0,
      }),
      usedMemberIds.length
        ? fetchPage(api, '/admin/food-exchange-members', {
            limit: 100,
            offset: 0,
            extra: { ids: usedMemberIds.join(',') },
          })
        : Promise.resolve({ items: [] }),
    ]);
  const sectionMap = new Map();
  for (const s of [
    ...selectedSections.items,
    ...recentSections.items.filter((s) => !s.archived),
  ]) {
    if (!sectionMap.has(s.id)) sectionMap.set(s.id, s);
  }
  return {
    sections: [...sectionMap.values()],
    members: dedupeOptions([
      ...selectedMembers.items.map(mapExchangeMemberOption),
      ...recentMembers.items.map(mapExchangeMemberOption),
    ]),
  };
}

const NO_ARCHIVE_KINDS = new Set([
  'ingredients',
  'foods',
  'food-sections',
  'meal-sections',
  'meals',
  'exercises',
]);

export function LibraryEditor({
  section,
  id,
  api,
  onBack,
  onDirty,
  onCreated,
}) {
  const { key: kind, label, singular } = section;
  const base = `/admin/${kind}`;
  const isUnversioned = kind === 'meal-sections' || kind === 'ingredients';
  const hideVersionUi = isUnversioned || kind === 'exercises';
  const isAutoPublished = kind === 'foods' || kind === 'exercises';
  const supportsArchive = !NO_ARCHIVE_KINDS.has(kind);
  const [item, setItem] = useState(null);
  const [form, setForm] = useState(() => contentForm(kind, null));
  const [initial, setInitial] = useState('');
  const [options, setOptions] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState('');
  const [verify, setVerify] = useState(null);
  const [busyAction, setBusyAction] = useState(null);
  const [reload, setReload] = useState(0);
  const dirty = Boolean(options && JSON.stringify(form) !== initial);
  const version = item?.versions?.[0];

  const searchFoods = useCallback(
    async (search) => {
      const res = await fetchPage(api, '/admin/foods', {
        limit: 20,
        offset: 0,
        search,
        extra: { includeArchived: 'false', preferPublished: 'true' },
      });
      const mapped = res.items.map(mapFoodOption);
      setOptions((prev) =>
        prev
          ? {
              ...prev,
              foods: dedupeOptions([...(prev.foods || []), ...mapped]),
            }
          : prev,
      );
      return mapped;
    },
    [api],
  );

  const searchIngredients = useCallback(
    async (search) => {
      const res = await fetchPage(api, '/admin/ingredients', {
        limit: 20,
        offset: 0,
        search,
        extra: { includeArchived: 'false' },
      });
      const mapped = res.items.map(mapIngredientOption);
      setOptions((prev) =>
        prev
          ? {
              ...prev,
              ingredients: dedupeOptions([
                ...(prev.ingredients || []),
                ...mapped,
              ]),
            }
          : prev,
      );
      return mapped;
    },
    [api],
  );

  const searchMealSections = useCallback(
    async (search) => {
      const res = await fetchPage(api, '/admin/meal-sections', {
        limit: 20,
        offset: 0,
        search,
        extra: { includeArchived: 'false' },
      });
      setOptions((prev) => {
        if (!prev) return prev;
        const map = new Map((prev.sections || []).map((s) => [s.id, s]));
        for (const s of res.items) {
          if (!map.has(s.id)) map.set(s.id, s);
        }
        return { ...prev, sections: [...map.values()] };
      });
      return res.items.map((s) => ({ value: s.id, label: s.title }));
    },
    [api],
  );

  const searchExchangeMembers = useCallback(
    async (search) => {
      const res = await fetchPage(api, '/admin/food-exchange-members', {
        limit: 20,
        offset: 0,
        search,
      });
      const mapped = res.items.map(mapExchangeMemberOption);
      setOptions((prev) =>
        prev
          ? {
              ...prev,
              members: dedupeOptions([...(prev.members || []), ...mapped]),
            }
          : prev,
      );
      return mapped;
    },
    [api],
  );

  const uploadLibraryImage = useCallback(
    async (file) => {
      const prepared = await compressImageFile(file, {
        maxDimension: 1920,
        quality: 0.88,
      });
      const intent = await api('/admin/media/upload-intents', {
        method: 'POST',
        body: { mime: prepared.mime, size: prepared.size },
      });
      let finalized;
      try {
        const uploadRes = await fetch(intent.uploadUrl, {
          method: intent.method || 'PUT',
          headers: { 'Content-Type': prepared.mime },
          body: prepared.blob,
        });
        if (!uploadRes.ok) {
          throw new Error('فشل رفع الصورة إلى مساحة التخزين السحابي.');
        }
        finalized = await api(`/admin/media/${intent.id}/finalize`, {
          method: 'POST',
          body: {},
        });
      } catch (err) {
        await api(`/admin/media/${intent.id}`, {
          method: 'DELETE',
          body: {},
        }).catch(() => undefined);
        throw err;
      }
      const option = mapMediaOption({
        id: finalized.id,
        mime: finalized.mime || prepared.mime,
        size: finalized.size ?? prepared.size,
      });
      setOptions((prev) =>
        prev
          ? { ...prev, media: dedupeOptions([option, ...(prev.media || [])]) }
          : prev,
      );
      return {
        id: finalized.id,
        originalSize: file.size,
        finalSize: finalized.size ?? prepared.size,
      };
    },
    [api],
  );

  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  useEffect(() => {
    let active = true;
    (id ? api(`${base}/${id}`) : Promise.resolve(null))
      .then(async (data) => {
        const available = await getOptions(api, kind, data);
        if (!active) return;
        const next = contentForm(kind, data);
        setItem(data);
        setForm(next);
        setOptions(available);
        setInitial(JSON.stringify(next));
      })
      .catch((reason) => {
        if (active) setLoadError(reason);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, base, kind, api, reload]);

  function update(changes) {
    setForm((previous) => ({ ...previous, ...changes }));
    setError(null);
    setSuccess('');
  }

  function change(event) {
    const { name, value } = event.target;
    update({ [name]: value });
  }

  async function perform(action) {
    setError(null);
    setSuccess('');
    setVerify(null);
    setSaving(true);
    try {
      if (action === 'archive') {
        await api(`${base}/${item.id}`, { method: 'DELETE' });
        onDirty(false);
        onBack(`تمت أرشفة ${singular}.`);
        return;
      }
      if (action === 'delete-direct') {
        const res = await api(`${base}/${item.id}`, { method: 'DELETE' });
        onDirty(false);
        onBack(
          res?.deletionMode === 'SOFT'
            ? `تمت إزالة ${singular} وإخفاؤه من اللوحة مع الاحتفاظ بالسجل التاريخي.`
            : `تم حذف ${singular} نهائياً.`,
        );
        return;
      }
      if (action === 'delete-exercise') {
        setBusyAction('delete');
        const fresh = await api(`${base}/${item.id}`);
        const versionsToDelete = fresh.versions || [];
        const blocked = versionsToDelete.find((v) => !v.can_delete);
        if (blocked) {
          const refTitles = (blocked.referenced_by || [])
            .map((r) => r.title)
            .filter(Boolean);
          const reasonMsg =
            blocked.active_enrollment_count > 0
              ? `لا يمكن حذف هذا التمرين لأنه مستخدم حالياً في برامج ${blocked.active_enrollment_count} متدرب نشط.`
              : refTitles.length > 0
                ? `لا يمكن حذف هذا التمرين لأنه مستخدم داخل: ${refTitles.join('، ')}.`
                : 'لا يمكن حذف هذا التمرين لأنه مستخدم حالياً داخل برنامج تدريبي.';
          throw new Error(reasonMsg);
        }
        let lastRes = null;
        for (const v of versionsToDelete) {
          lastRes = await api(`${base}/${item.id}/versions/${v.id}`, {
            method: 'DELETE',
            body: {},
          });
        }
        onDirty(false);
        onBack(
          lastRes?.deletionMode === 'SOFT'
            ? `تمت إزالة ${singular} وإخفاؤه من اللوحة مع الاحتفاظ بالسجل التاريخي للمتدربين السابقين.`
            : `تم حذف ${singular} نهائياً من قاعدة البيانات.`,
        );
        return;
      }
      let itemId = item?.id;
      const wasNew = !itemId;
      setBusyAction(action);
      if (action === 'publish')
        await api(`${base}/${itemId}/publish`, { method: 'POST', body: {} });
      else {
        const body = payload(kind, form, !itemId);
        const result = await api(itemId ? `${base}/${itemId}` : base, {
          method: itemId ? 'PATCH' : 'POST',
          body,
        });
        itemId ||=
          kind === 'exercises'
            ? result.exercise_id
            : kind === 'foods'
              ? result.food_id
              : result.group_id || result.id;
      }
      const result = await api(`${base}/${itemId}`);
      const next = contentForm(kind, result);
      setItem(result);
      setForm(next);
      setInitial(JSON.stringify(next));
      if (wasNew && itemId) {
        onCreated?.(itemId);
        if (typeof window !== 'undefined') {
          const curPath = window.location.pathname;
          if (curPath.endsWith(`/${kind}/new`)) {
            window.history.replaceState(
              null,
              '',
              curPath.replace(/\/new$/, `/${encodeURIComponent(itemId)}`),
            );
          }
        }
      }
      setSuccess(
        action === 'publish'
          ? `تم نشر ${singular} بنجاح.`
          : isUnversioned || isAutoPublished
            ? `تم حفظ ${singular} بنجاح.`
            : 'تم حفظ المسودة.',
      );
    } catch (reason) {
      setError(reason);
    } finally {
      setSaving(false);
      setBusyAction(null);
    }
  }

  async function openDeleteDialog() {
    setVerify('delete');
    if (!item?.id) return;
    try {
      const fresh = await api(`${base}/${item.id}`);
      setItem(fresh);
    } catch {
      // Keep cached versions if background refresh fails
    }
  }

  async function archiveBeforeDelete() {
    if (!item?.id) return;
    setError(null);
    setSuccess('');
    setSaving(true);
    setBusyAction('archive');
    try {
      await api(`${base}/${item.id}`, { method: 'DELETE', body: {} });
      const fresh = await api(`${base}/${item.id}`);
      const next = contentForm(kind, fresh);
      setItem(fresh);
      setForm(next);
      setInitial(JSON.stringify(next));
      onDirty(false);
      setSuccess(
        `تمت أرشفة ${singular} بنجاح. يمكنك الآن حذف الإصدارات غير المرتبطة بعناصر أو متدربين نشطين.`,
      );
    } catch (reason) {
      setVerify(null);
      setError(reason);
    } finally {
      setSaving(false);
      setBusyAction(null);
    }
  }

  async function deleteSelectedVersion(versionId) {
    if (!item?.id || !versionId) return;
    const deletingCurrent = versionId === version?.id;
    setError(null);
    setSuccess('');
    setSaving(true);
    setBusyAction('delete');
    try {
      const result = await api(`${base}/${item.id}/versions/${versionId}`, {
        method: 'DELETE',
        body: {},
      });
      setVerify(null);
      if (result.deletedItem) {
        onDirty(false);
        onBack(
          result.deletionMode === 'SOFT'
            ? `تمت إزالة ${singular} وإخفاؤه من اللوحة مع الاحتفاظ بالسجل التاريخي للمتدربين السابقين.`
            : `تم حذف الإصدار الأخير و${singular} نهائياً من قاعدة البيانات.`,
        );
        return;
      }
      const fresh = await api(`${base}/${item.id}`);
      setItem(fresh);
      if (deletingCurrent || !dirty) {
        const next = contentForm(kind, fresh);
        const freshOpts = await getOptions(api, kind, fresh).catch(() => null);
        if (freshOpts) setOptions(freshOpts);
        setForm(next);
        setInitial(JSON.stringify(next));
      }
      setSuccess(
        result.deletionMode === 'SOFT'
          ? `تمت إزالة الإصدار ${result.version} وإخفاؤه مع الاحتفاظ بالسجل التاريخي.`
          : `تم حذف الإصدار ${result.version} نهائياً من قاعدة البيانات.`,
      );
    } catch (reason) {
      setError(reason);
      setVerify(null);
      if (item?.id) {
        api(`${base}/${item.id}`)
          .then((fresh) => setItem(fresh))
          .catch(() => {});
      }
    } finally {
      setSaving(false);
      setBusyAction(null);
    }
  }

  const supersededCount = (item?.versions || []).filter(
    (entry) => entry.is_superseded,
  ).length;
  const cleanableOldCount = (item?.versions || []).filter(
    (entry) => entry.is_superseded && entry.can_delete,
  ).length;

  if (loading)
    return (
      <div className="loading-list" role="status">
        <span className="spinner" /> جارٍ فتح المحرر…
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

  const isFeminine = singular === 'وجبة';
  const newItemTitle = isFeminine
    ? `إضافة ${singular} جديدة`
    : `إضافة ${singular} جديد`;
  const demonstrative =
    singular === 'وجبة'
      ? 'هذه الوجبة'
      : singular === 'قسم وجبات'
        ? 'قسم الوجبات هذا'
        : singular === 'قسم تبادل غذائي'
          ? 'قسم التبادل الغذائي هذا'
          : `هذا ال${singular}`;
  const isReadOnly = saving || Boolean(item?.archived);

  return (
    <>
      <button type="button" className="back-link" onClick={() => onBack()}>
        <ArrowRight size={17} /> العودة إلى {label}
      </button>
      <header className="page-heading editor-heading">
        <div>
          <div className="editor-title-row">
            <h1>{item ? form.title : newItemTitle}</h1>
            {item && !hideVersionUi && (
              <div className="editor-meta-line">
                {(!isAutoPublished ||
                  item.archived ||
                  version?.status === 'DRAFT') && (
                  <Status
                    value={item.archived ? 'ARCHIVED' : version?.status}
                  />
                )}
                {version && (
                  <span className="version">الإصدار {version.version}</span>
                )}
                {supersededCount > 0 && (
                  <span
                    className="version-chip is-old"
                    title="افتح نافذة الحذف لمراجعة الإصدارات القديمة وتنظيف غير المستخدم منها"
                  >
                    {formatOldVersionsAr(supersededCount)}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="actions">
          {item && !hideVersionUi && (
            <button
              type="button"
              className="button ghost-danger"
              disabled={saving}
              onClick={() => void openDeleteDialog()}
            >
              <Trash2 size={16} aria-hidden="true" />
              <span>
                {cleanableOldCount > 0 ? `حذف (${cleanableOldCount})` : 'حذف'}
              </span>
            </button>
          )}
          {item && hideVersionUi && (
            <button
              type="button"
              className="button ghost-danger"
              disabled={saving}
              onClick={() =>
                setVerify(
                  kind === 'exercises' ? 'delete-exercise' : 'delete-direct',
                )
              }
            >
              <Trash2 size={16} aria-hidden="true" />
              <span>حذف</span>
            </button>
          )}
          {item && !item.archived && supportsArchive && (
            <button
              type="button"
              className="button secondary"
              disabled={saving}
              onClick={() => setVerify('archive')}
            >
              أرشفة
            </button>
          )}
          {!item?.archived && (
            <button
              type="button"
              className={`button ${!isAutoPublished && version?.status === 'DRAFT' && !dirty ? 'secondary' : 'primary'}`}
              disabled={saving || Boolean(item && !dirty)}
              onClick={() => perform('save')}
            >
              {saving && busyAction === 'save'
                ? 'جارٍ الحفظ…'
                : isUnversioned || isAutoPublished
                  ? 'حفظ'
                  : 'حفظ المسودة'}
            </button>
          )}
          {!hideVersionUi && version?.status === 'DRAFT' && !item.archived && (
            <button
              type="button"
              className="button primary"
              disabled={saving || dirty}
              onClick={() => setVerify('publish')}
            >
              نشر
            </button>
          )}
        </div>
      </header>
      <ErrorNotice error={error} />
      <Notice text={success} />
      {!hideVersionUi && (
        <OutdatedReferencesBanner items={item?.outdated_references} />
      )}
      {!hideVersionUi && version?.status === 'PUBLISHED' && !item.archived && (
        <p className="inline-help">
          {isAutoPublished
            ? 'حفظ أي تعديل ينشئ إصداراً جديداً منشوراً تلقائياً مع الإبقاء على الإصدار السابق للمتدربين الحاليين.'
            : 'حفظ أي تعديل ينشئ مسودة إصدار جديد مع الإبقاء على الإصدار المنشور الحالي.'}
        </p>
      )}
      {!hideVersionUi && dirty && version?.status === 'DRAFT' && (
        <p className="inline-help">احفظ التعديلات أولاً قبل النشر.</p>
      )}
      <section className="editor-panel">
        <div className="editor-body field-grid">
          <Field label="الاسم / العنوان" full>
            <input
              dir="auto"
              name="title"
              value={form.title}
              disabled={isReadOnly}
              onChange={change}
            />
          </Field>
          {kind === 'exercises' ? (
            <ExerciseFields
              api={api}
              form={form}
              change={change}
              update={update}
              readOnly={isReadOnly}
              initialVideo={options?.selectedVideo || null}
            />
          ) : (
            <fieldset
              className="unframed full field-grid"
              disabled={isReadOnly}
            >
              {kind === 'foods' ? (
                <FoodFields
                  form={form}
                  change={change}
                  update={update}
                  options={options}
                  searchIngredients={searchIngredients}
                  onUploadImage={uploadLibraryImage}
                />
              ) : kind === 'food-sections' ? (
                <FoodSectionFields
                  form={form}
                  update={update}
                  options={options}
                  searchFoods={searchFoods}
                />
              ) : kind === 'ingredients' ? (
                <IngredientFields
                  form={form}
                  change={change}
                  update={update}
                  allergenOptions={options?.allergens || []}
                />
              ) : kind === 'meal-sections' ? null : (
                <MealFields
                  form={form}
                  update={update}
                  options={options}
                  searchMealSections={searchMealSections}
                  searchExchangeMembers={searchExchangeMembers}
                />
              )}
            </fieldset>
          )}
        </div>
      </section>
      {verify === 'delete' && item && !hideVersionUi ? (
        <VersionDeleteDialog
          entityLabel={singular}
          archived={Boolean(item.archived)}
          currentVersionId={version?.id}
          versions={item.versions || []}
          busy={saving}
          busyAction={busyAction}
          onCancel={() => setVerify(null)}
          onArchive={
            supportsArchive ? () => void archiveBeforeDelete() : undefined
          }
          onConfirmVersion={(versionId) =>
            void deleteSelectedVersion(versionId)
          }
        />
      ) : (
        verify && (
          <ConfirmDialog
            title={
              verify === 'delete-direct' || verify === 'delete-exercise'
                ? `حذف ${demonstrative} نهائياً؟`
                : verify === 'archive'
                  ? `أرشفة ${demonstrative}؟`
                  : `نشر ${demonstrative}؟`
            }
            action={
              verify === 'delete-direct' || verify === 'delete-exercise'
                ? 'تأكيد الحذف'
                : verify === 'archive'
                  ? 'تأكيد الأرشفة'
                  : 'تأكيد النشر'
            }
            destructive={
              verify === 'archive' ||
              verify === 'delete-direct' ||
              verify === 'delete-exercise'
            }
            onCancel={() => setVerify(null)}
            onConfirm={() => perform(verify)}
          >
            {verify === 'delete-exercise'
              ? 'سيتم حذف هذا التمرين نهائياً من مكتبة التمارين. لن يتم الحذف إذا كان التمرين مستخدماً حالياً داخل أي برنامج تدريبي أو لدى متدرب نشط.'
              : verify === 'delete-direct'
                ? kind === 'ingredients'
                  ? 'سيتم حذف هذا المكوّن نهائياً من قاعدة البيانات. لن يتم الحذف إذا كان المكوّن مستخدماً حالياً داخل أي طعام.'
                  : 'سيتم حذف قسم الوجبات هذا من النظام. لن يتم الحذف إذا كان القسم مستخدماً حالياً داخل أي وجبة.'
                : verify === 'archive'
                  ? 'سيُزال هذا العنصر من المحتوى المتاح للاستخدام الجديد مع الاحتفاظ بنسخه السابقة.'
                  : 'سيصبح هذا الإصدار متاحاً للاستخدام داخل البرامج والوجبات بعد التحقق من بياناته.'}
          </ConfirmDialog>
        )
      )}
    </>
  );
}

function IngredientFields({ form, change, update, allergenOptions = [] }) {
  const selectedCodes = splitList(form.allergenCodes).map((c) =>
    c.toUpperCase(),
  );

  return (
    <>
      {allergenOptions.length > 0 ? (
        <TagChoiceGroup
          legend="مسببات الحساسية"
          options={allergenOptions.map((item) => ({
            code: String(item.code).toUpperCase(),
            label: item.label || item.code,
          }))}
          selected={selectedCodes}
          onChange={(nextCodes) =>
            update({ allergenCodes: nextCodes.join(', ') })
          }
          hint="اختر من قائمة مسببات الحساسية المعتمدة في النظام."
        />
      ) : (
        <Field
          label="رموز مسببات الحساسية"
          hint="افصل بينها بفاصلة (مثل: MILK, EGG, WHEAT, PEANUT, FISH)."
        >
          <input
            dir="ltr"
            name="allergenCodes"
            value={form.allergenCodes}
            onChange={change}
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
          value={form.dietaryTags}
          onChange={change}
        />
      </Field>
    </>
  );
}

function FoodSectionFields({ form, update, options, searchFoods }) {
  function setMember(i, patch) {
    update({
      members: form.members.map((member, idx) =>
        idx === i ? { ...member, ...patch } : member,
      ),
    });
  }
  return (
    <div className="full schedule-section">
      <div className="section-heading">
        <div>
          <h2>بدائل التبادل الغذائي</h2>
          <p>
            أضف طعامين على الأقل ليتمكن المتدرب من التبديل بينهما مع الحفاظ على
            السعرات والماكروز.
          </p>
        </div>
      </div>
      <div className="repeatable-list">
        {form.members.map((member, i) => (
          <div className="repeatable-card" key={member._uid || i}>
            <div className="repeatable-card-head">
              <span className="repeatable-card-title">بديل {i + 1}</span>
              <button
                className="remove-btn"
                type="button"
                aria-label={`إزالة البديل ${i + 1}`}
                onClick={() =>
                  update({
                    members: form.members.filter((_, idx) => idx !== i),
                  })
                }
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>إزالة</span>
              </button>
            </div>
            <div className="repeatable-fields exchange-member-fields">
              <Field label="إصدار الطعام">
                <VersionSelect
                  value={member.foodVersionId}
                  items={options.foods}
                  loadOptions={searchFoods}
                  onChange={(foodVersionId) => setMember(i, { foodVersionId })}
                />
              </Field>
              <Field label="جرام لكل وحدة">
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={member.portionGPerUnit}
                  onChange={(e) =>
                    setMember(i, { portionGPerUnit: Number(e.target.value) })
                  }
                />
              </Field>
              <Field label="وصف الحصة الظاهر">
                <input
                  value={member.displayPortion}
                  onChange={(e) =>
                    setMember(i, { displayPortion: e.target.value })
                  }
                />
              </Field>
            </div>
          </div>
        ))}
      </div>
      <div className="section-actions">
        <button
          className="button secondary compact"
          type="button"
          onClick={() =>
            update({ members: [...form.members, emptySectionMember()] })
          }
        >
          <Plus size={16} aria-hidden="true" />
          <span>إضافة بديل</span>
        </button>
      </div>
    </div>
  );
}

function MediaPickerField({ value, items, onChange, onUploadImage }) {
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [stats, setStats] = useState(null);

  async function handleFileChange(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !onUploadImage) return;
    setUploadError('');
    setStats(null);
    setUploading(true);
    try {
      const result = await onUploadImage(file);
      onChange(result.id);
      setStats({
        originalSize: result.originalSize,
        finalSize: result.finalSize,
      });
    } catch (reason) {
      setUploadError(reason?.message || 'تعذر رفع الصورة.');
    } finally {
      setUploading(false);
    }
  }

  const savedPercent =
    stats && stats.originalSize > 0
      ? Math.max(
          0,
          Math.round(
            ((stats.originalSize - stats.finalSize) / stats.originalSize) * 100,
          ),
        )
      : 0;

  return (
    <Field
      label="الوسائط (صورة / فيديو)"
      hint="يتم ضغط الصور تلقائياً إلى WebP بجودة بصرية عالية قبل التخزين لتسريع التحميل."
      full
    >
      <div className="media-picker">
        <VersionSelect
          value={value}
          items={items}
          onChange={onChange}
          allowClear
          clearLabel="بدون صورة"
        />
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={handleFileChange}
        />
        <button
          type="button"
          className="button secondary compact media-upload-btn"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
        >
          <Upload size={15} aria-hidden="true" />
          <span>{uploading ? 'جارٍ الضغط والرفع…' : 'رفع صورة مضغوطة'}</span>
        </button>
      </div>
      {stats && (
        <small className="media-upload-stats" role="status">
          تم الضغط والرفع بنجاح:{' '}
          <bdi dir="ltr">
            {formatBytes(stats.originalSize)} → {formatBytes(stats.finalSize)}
          </bdi>
          {savedPercent > 0 ? ` (توفير ${savedPercent}%)` : ''}
        </small>
      )}
      {uploadError && (
        <small className="media-upload-error" role="alert">
          {uploadError}
        </small>
      )}
    </Field>
  );
}

function ExerciseFields({
  api,
  form,
  change,
  update,
  readOnly = false,
  initialVideo,
}) {
  const [selectedVideo, setSelectedVideo] = useState(initialVideo);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    setSelectedVideo(initialVideo);
  }, [initialVideo]);

  useEffect(() => {
    if (!form.mediaId) {
      setSelectedVideo(null);
      return;
    }
    if (selectedVideo?.id === form.mediaId) return;
    let alive = true;
    api(`/admin/media/${form.mediaId}`)
      .then((asset) => {
        if (alive) setSelectedVideo(asset);
      })
      .catch(() => {
        if (alive) setSelectedVideo(null);
      });
    return () => {
      alive = false;
    };
  }, [api, form.mediaId, selectedVideo?.id]);

  function attachVideo(video) {
    setSelectedVideo(video);
    update({ mediaId: video.id });
    setPickerOpen(false);
    setUploadOpen(false);
  }

  const thumbUrl =
    selectedVideo?.thumbnail_url || selectedVideo?.thumbnailUrl || '';

  return (
    <>
      <fieldset className="unframed full field-grid" disabled={readOnly}>
        <Field label="الوصف" full>
          <textarea
            dir="auto"
            name="description"
            rows="3"
            value={form.description}
            onChange={change}
          />
        </Field>
        <Field label="خطوات الأداء" hint="اكتب كل خطوة في سطر مستقل." full>
          <textarea
            dir="auto"
            name="instructions"
            rows="4"
            value={form.instructions}
            onChange={change}
          />
        </Field>
      </fieldset>

      <div className="full exercise-video-box">
        <div className="exercise-video-head">
          <div>
            <h3>فيديو التمرين التوضيحي</h3>
            <p className="inline-help">
              اربط هذا التمرين بمقطع فيديو (MP4) من مكتبة الفيديوهات أو ارفع
              فيديو جديداً مباشرة ليظهر للمتدربين.
            </p>
          </div>
          {!readOnly && (
            <div className="actions">
              <button
                type="button"
                className="button secondary compact"
                onClick={() => setPickerOpen(true)}
              >
                <Film size={15} aria-hidden="true" />
                <span>
                  {form.mediaId
                    ? 'تغيير من المكتبة'
                    : 'اختيار من مكتبة الفيديوهات'}
                </span>
              </button>
              <button
                type="button"
                className="button primary compact"
                onClick={() => setUploadOpen(true)}
              >
                <Upload size={15} aria-hidden="true" />
                <span>رفع فيديو جديد</span>
              </button>
            </div>
          )}
        </div>

        {form.mediaId ? (
          <div className="exercise-video-linked">
            <div className="exercise-video-thumb">
              {thumbUrl ? (
                <img
                  src={thumbUrl}
                  alt={selectedVideo?.title || 'صورة مصغّرة للفيديو'}
                />
              ) : (
                <div className="video-thumb-placeholder">
                  <Film size={24} aria-hidden="true" />
                </div>
              )}
              {selectedVideo?.duration_seconds ? (
                <span className="video-duration-badge">
                  {formatDuration(selectedVideo.duration_seconds)}
                </span>
              ) : null}
            </div>
            <div className="exercise-video-info">
              <strong>
                {selectedVideo?.title ||
                  `فيديو مرتبط (${form.mediaId.slice(0, 8)})`}
              </strong>
              {selectedVideo?.description && (
                <p className="video-card-desc">{selectedVideo.description}</p>
              )}
              <div className="video-preview-submeta">
                {selectedVideo?.duration_seconds ? (
                  <span>
                    المدة: {formatDuration(selectedVideo.duration_seconds)}
                  </span>
                ) : null}
                {selectedVideo?.width && selectedVideo?.height ? (
                  <span dir="ltr">
                    {selectedVideo.width}×{selectedVideo.height}
                  </span>
                ) : null}
                {selectedVideo?.size ? (
                  <span dir="ltr">{formatBytes(selectedVideo.size)}</span>
                ) : null}
              </div>
              <div className="actions">
                <button
                  type="button"
                  className="button secondary compact"
                  onClick={() => setPreviewOpen(true)}
                >
                  <Play size={14} aria-hidden="true" />
                  <span>معاينة الفيديو</span>
                </button>
                {!readOnly && (
                  <button
                    type="button"
                    className="remove-btn"
                    onClick={() => {
                      setSelectedVideo(null);
                      update({ mediaId: '' });
                    }}
                  >
                    <X size={14} aria-hidden="true" />
                    <span>إزالة الربط</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="exercise-video-empty">
            <Film size={22} aria-hidden="true" />
            <span>
              لم يتم ربط فيديو توضيحي بهذا التمرين بعد — اختر من مكتبة
              الفيديوهات أو ارفع مقطعاً قصيراً (10–30 ثانية).
            </span>
          </div>
        )}
      </div>

      <fieldset className="unframed full field-grid" disabled={readOnly}>
        <TagChoiceGroup
          legend="المجموعات العضلية المستهدفة"
          options={MUSCLE_GROUP_OPTIONS}
          selected={form.muscleGroups}
          onChange={(muscleGroups) => update({ muscleGroups })}
          hint="اختر مجموعة عضلية واحدة على الأقل يستهدفها هذا التمرين."
        />

        <TagChoiceGroup
          legend="أجهزة ومعدات الجيم"
          options={GYM_EQUIPMENT_OPTIONS}
          selected={form.equipment}
          onChange={(equipment) => update({ equipment })}
          hint="حدد الأجهزة أو الأوزان المستخدمة داخل الجيم فقط."
        />

        <details className="advanced-box">
          <summary>إعدادات متقدمة لمصدر التمرين (اختياري)</summary>
          <div className="advanced-box-grid">
            <Field label="اسم المصدر">
              <input
                name="sourceTitle"
                value={form.sourceTitle}
                onChange={change}
              />
            </Field>
            <Field label="رابط / مرجع المصدر">
              <input
                dir="ltr"
                name="sourceReference"
                value={form.sourceReference}
                onChange={change}
              />
            </Field>
            <Field label="ملاحظات الترخيص" full>
              <input
                name="sourceLicense"
                value={form.sourceLicense}
                onChange={change}
              />
            </Field>
          </div>
        </details>
      </fieldset>

      {pickerOpen && (
        <VideoPickerModal
          api={api}
          selectedId={form.mediaId}
          exerciseMuscles={form.muscleGroups}
          exerciseEquipment={form.equipment}
          onSelect={attachVideo}
          onClose={() => setPickerOpen(false)}
        />
      )}

      {uploadOpen && (
        <VideoUploadModal
          api={api}
          onClose={() => setUploadOpen(false)}
          onSaved={attachVideo}
        />
      )}

      {previewOpen && form.mediaId && (
        <VideoPreviewModal
          api={api}
          videoId={form.mediaId}
          initialVideo={selectedVideo}
          onClose={() => setPreviewOpen(false)}
        />
      )}
    </>
  );
}

function FoodFields({
  form,
  change,
  update,
  options,
  searchIngredients,
  onUploadImage,
}) {
  function setIngredient(i, patch) {
    update({
      ingredients: form.ingredients.map((item, idx) =>
        idx === i ? { ...item, ...patch } : item,
      ),
    });
  }
  return (
    <>
      <Field label="وصف مختصر (اختياري)" full>
        <textarea
          dir="auto"
          name="description"
          rows="2"
          maxLength="1000"
          placeholder="مثال: صدر دجاج مشوي خالٍ من الجلد — مصدر بروتين صافي"
          value={form.description}
          onChange={change}
        />
      </Field>
      <Field label="طريقة التحضير" full>
        <textarea
          dir="auto"
          name="preparation"
          rows="2"
          value={form.preparation}
          onChange={change}
        />
      </Field>
      <Field label="حالة التحضير">
        <CustomSelect
          value={form.preparationState}
          onChange={(preparationState) => update({ preparationState })}
          options={[
            { value: 'RAW', label: 'نيء (RAW)' },
            { value: 'COOKED', label: 'مطبوخ (COOKED)' },
            { value: 'READY_TO_EAT', label: 'جاهز للأكل (READY_TO_EAT)' },
          ]}
        />
      </Field>
      <Field label="زمن التحضير (بالدقائق)">
        <input
          type="number"
          min="0"
          max="10080"
          step="1"
          name="prepMinutes"
          value={form.prepMinutes}
          onChange={change}
        />
      </Field>
      <Field label="السعرات الحرارية (لكل 100 جم)">
        <input
          type="number"
          min="0"
          max="10000"
          step="any"
          name="energyKcal100g"
          value={form.energyKcal100g ?? ''}
          onChange={change}
        />
      </Field>
      <Field label="البروتين (جم / 100 جم)">
        <input
          type="number"
          min="0"
          max="10000"
          step="any"
          name="proteinG100g"
          value={form.proteinG100g ?? ''}
          onChange={change}
        />
      </Field>
      <Field label="الكربوهيدرات (جم / 100 جم)">
        <input
          type="number"
          min="0"
          max="10000"
          step="any"
          name="carbohydrateG100g"
          value={form.carbohydrateG100g ?? ''}
          onChange={change}
        />
      </Field>
      <Field label="الدهون (جم / 100 جم)">
        <input
          type="number"
          min="0"
          max="10000"
          step="any"
          name="fatG100g"
          value={form.fatG100g ?? ''}
          onChange={change}
        />
      </Field>
      <Field label="الألياف (جم / 100 جم)">
        <input
          type="number"
          min="0"
          max="10000"
          step="any"
          name="fiberG100g"
          value={form.fiberG100g ?? ''}
          onChange={change}
        />
      </Field>
      <details className="advanced-box">
        <summary>إعدادات متقدمة لمصدر البيانات الغذائية (اختياري)</summary>
        <div className="advanced-box-grid">
          <Field label="مصدر البيانات الغذائية">
            <input
              name="sourceTitle"
              value={form.sourceTitle}
              onChange={change}
            />
          </Field>
          <Field label="رابط المصدر">
            <input
              dir="ltr"
              name="sourceReference"
              value={form.sourceReference}
              onChange={change}
            />
          </Field>
          <Field label="الترخيص" full>
            <input
              name="sourceLicense"
              value={form.sourceLicense}
              onChange={change}
            />
          </Field>
          <MediaPickerField
            value={form.mediaId}
            items={options.media}
            onChange={(mediaId) => update({ mediaId })}
            onUploadImage={onUploadImage}
          />
        </div>
      </details>
      <div className="full schedule-section">
        <div className="section-heading">
          <div>
            <h2>المكونات المرتبطة</h2>
            <p>
              اربط الطعام بالمكونات لتفعيل فحص الحساسية والأطعمة غير المفضلة
              تلقائياً.
            </p>
          </div>
        </div>
        <div className="repeatable-list">
          {form.ingredients.map((item, i) => (
            <div className="repeatable-card" key={item._uid || i}>
              <div className="repeatable-card-head">
                <span className="repeatable-card-title">مكوّن {i + 1}</span>
                <button
                  className="remove-btn"
                  type="button"
                  aria-label={`إزالة المكوّن ${i + 1}`}
                  onClick={() =>
                    update({
                      ingredients: form.ingredients.filter(
                        (_, idx) => idx !== i,
                      ),
                    })
                  }
                >
                  <Trash2 size={14} aria-hidden="true" />
                  <span>إزالة</span>
                </button>
              </div>
              <div className="repeatable-fields ingredient-row-fields">
                <Field label="المكوّن">
                  <VersionSelect
                    value={item.ingredientId}
                    items={options.ingredients}
                    loadOptions={searchIngredients}
                    onChange={(ingredientId) =>
                      setIngredient(i, { ingredientId })
                    }
                  />
                </Field>
                <Field label="الكمية (جم)">
                  <input
                    type="number"
                    min="0.1"
                    step="any"
                    value={item.quantityG}
                    onChange={(e) =>
                      setIngredient(i, { quantityG: Number(e.target.value) })
                    }
                  />
                </Field>
              </div>
            </div>
          ))}
        </div>
        <div className="section-actions">
          <button
            className="button secondary compact"
            type="button"
            onClick={() =>
              update({
                ingredients: [...form.ingredients, emptyFoodIngredient()],
              })
            }
          >
            <Plus size={16} aria-hidden="true" />
            <span>إضافة مكوّن</span>
          </button>
        </div>
      </div>
    </>
  );
}

function MealFields({
  form,
  update,
  options,
  searchMealSections,
  searchExchangeMembers,
}) {
  function setItem(i, patch) {
    update({
      items: form.items.map((item, index) =>
        index === i ? { ...item, ...patch } : item,
      ),
    });
  }

  const sectionOptions = [
    ...(form.sectionId &&
    !options.sections.some(({ id }) => id === form.sectionId)
      ? [{ value: form.sectionId, label: 'قسم غير متاح' }]
      : []),
    ...options.sections.map((section) => ({
      value: section.id,
      label: section.title,
    })),
  ];

  return (
    <>
      <Field label="قسم الوجبة" full>
        <CustomSelect
          value={form.sectionId}
          onChange={(sectionId) => update({ sectionId })}
          placeholder="اختر قسم الوجبة…"
          options={sectionOptions}
          loadOptions={searchMealSections}
        />
      </Field>
      <div className="full schedule-section">
        <div className="section-heading">
          <div>
            <h2>عناصر الوجبة</h2>
            <p>اختر الأطعمة من أقسام التبادل الغذائي وحدد عدد وحدات الحصة.</p>
          </div>
        </div>
        <div className="repeatable-list">
          {form.items.map((item, i) => (
            <div className="repeatable-card" key={item._uid || i}>
              <div className="repeatable-card-head">
                <span className="repeatable-card-title">عنصر {i + 1}</span>
                <button
                  className="remove-btn"
                  type="button"
                  aria-label={`إزالة العنصر ${i + 1}`}
                  onClick={() =>
                    update({
                      items: form.items.filter((_, index) => index !== i),
                    })
                  }
                >
                  <Trash2 size={14} aria-hidden="true" />
                  <span>إزالة</span>
                </button>
              </div>
              <div className="repeatable-fields ingredient-row-fields">
                <Field label="الطعام">
                  <VersionSelect
                    value={item.memberId}
                    items={options.members}
                    loadOptions={searchExchangeMembers}
                    onChange={(memberId) => setItem(i, { memberId })}
                  />
                </Field>
                <Field label="وحدات التبادل">
                  <input
                    type="number"
                    min="0.01"
                    max="10000"
                    step="any"
                    value={item.exchangeUnits}
                    onChange={(event) =>
                      setItem(i, { exchangeUnits: Number(event.target.value) })
                    }
                  />
                </Field>
              </div>
            </div>
          ))}
        </div>
        <div className="section-actions">
          <button
            className="button secondary compact"
            type="button"
            disabled={form.items.length >= 100}
            onClick={() => update({ items: [...form.items, emptyMealItem()] })}
          >
            <Plus size={16} aria-hidden="true" />
            <span>إضافة عنصر غذائي</span>
          </button>
        </div>
      </div>
    </>
  );
}

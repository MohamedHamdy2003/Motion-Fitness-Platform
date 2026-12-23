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
  VersionSelect,
} from './ui';
import {
  TagChoiceGroup,
  VideoPickerModal,
  VideoPreviewModal,
  VideoUploadModal,
} from './VideosStudio';

let clientRowSeq = 0;
const nextRowKey = () => `row-${++clientRowSeq}`;

const emptyMealItem = () => ({
  _uid: nextRowKey(),
  memberId: '',
  exchangeUnits: 1,
});
const emptySectionMember = () => ({
  _uid: nextRowKey(),
  foodVersionId: '',
  portionGPerUnit: 100,
  displayPortion: '100 g',
});
const emptyFoodExchangeMember = () => ({
  _uid: nextRowKey(),
  groupId: '',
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
  const version = item?.versions?.[0];
  if (kind === 'food-sections') {
    return {
      slug: item?.slug || '',
      title: version?.title || '',
      members:
        version?.members?.map((m) => ({
          _uid: m.id || nextRowKey(),
          foodVersionId: m.food_version_id,
          portionGPerUnit: Number(m.portion_g_per_unit),
          displayPortion: m.display_portion || '100 g',
        })) || [],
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
      exchangeMembers: item
        ? (item.exchange_groups || []).map((g) => ({
            _uid: g.member_id || g.group_id || nextRowKey(),
            groupId: g.group_id,
            portionGPerUnit: Number(g.portion_g_per_unit ?? 100),
            displayPortion: g.display_portion || '100 g',
          }))
        : [emptyFoodExchangeMember()],
      energyKcal100g: item ? (content?.energyKcal100g ?? '') : 100,
      proteinG100g: item ? (content?.proteinG100g ?? '') : 10,
      carbohydrateG100g: item ? (content?.carbohydrateG100g ?? '') : 10,
      fatG100g: item ? (content?.fatG100g ?? '') : 2,
      fiberG100g: item ? (content?.fiberG100g ?? '') : 1,
      allergenCodes: Array.isArray(item?.allergen_codes)
        ? item.allergen_codes.map((c) => String(c).toUpperCase())
        : [],
      dietaryTags: (item?.dietary_tags || []).join(', '),
      sourceTitle: content?.nutrientSource?.title || 'USDA FoodData Central',
      sourceReference:
        content?.nutrientSource?.reference || 'https://fdc.nal.usda.gov/',
      sourceLicense:
        content?.nutrientSource?.licenseNotes || 'Public domain CC0 1.0',
    };
  }
  return {
    slug: item?.slug || '',
    title: version?.title || '',
    sectionId: version?.section_id || '',
    preparationSteps: Array.isArray(version?.preparation_steps)
      ? version.preparation_steps.join('\n')
      : '',
    mediaId: version?.media_id || '',
    imageUrl: version?.image_url || '',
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
  if (kind === 'food-sections') {
    if (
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
    const foodIds = form.members.map((m) => m.foodVersionId);
    if (new Set(foodIds).size !== foodIds.length) {
      throw new Error('لا يمكن تكرار نفس الطعام أكثر من مرة داخل نفس القسم.');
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
    const exchangeMembers = Array.isArray(form.exchangeMembers)
      ? form.exchangeMembers
      : [];
    if (!exchangeMembers.length) {
      throw new Error(
        'يرجى اختيار قسم تبادل غذائي واحد على الأقل لهذا الطعام.',
      );
    }
    if (
      exchangeMembers.some(
        (entry) =>
          !entry.groupId ||
          Number(entry.portionGPerUnit) <= 0 ||
          !String(entry.displayPortion || '').trim(),
      )
    ) {
      throw new Error(
        'اختر قسم التبادل الغذائي وكمية الجرامات لكل وحدة والوصف الظاهر لكل صف.',
      );
    }
    const groupIds = exchangeMembers.map((entry) => entry.groupId);
    if (new Set(groupIds).size !== groupIds.length) {
      throw new Error(
        'لا يمكن تكرار نفس قسم التبادل الغذائي أكثر من مرة لنفس الطعام.',
      );
    }
    const numOrNull = (val) =>
      val === '' || val === null || val === undefined ? null : Number(val);
    const allergenCodes = Array.isArray(form.allergenCodes)
      ? form.allergenCodes
          .map((c) => String(c).trim().toUpperCase())
          .filter(Boolean)
      : splitList(form.allergenCodes).map((c) => c.toUpperCase());
    return {
      ...slug,
      content: {
        title: form.title.trim(),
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
        allergenCodes,
        dietaryTags: splitList(form.dietaryTags),
        exchangeMembers: exchangeMembers.map((entry) => ({
          groupId: entry.groupId,
          portionGPerUnit: Number(entry.portionGPerUnit),
          displayPortion: String(entry.displayPortion).trim(),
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
    title: form.title.trim(),
    sectionId: form.sectionId,
    preparationSteps: toLines(form.preparationSteps || ''),
    mediaId: form.mediaId || null,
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
  label: f.content?.title || f.slug,
  status: f.status,
});

const mapExchangeMemberOption = (m) => {
  const archivedTag = m.group_archived || m.food_archived ? ' (مؤرشف)' : '';
  return {
    value: m.id,
    label: `${m.food_title} · ${m.group_title}${archivedTag}`,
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
    const [allergensRes, sectionsPage] = await Promise.all([
      api('/references/allergens').catch(() => ({ items: [] })),
      fetchPage(api, '/admin/food-sections', {
        limit: 100,
        offset: 0,
        extra: { includeArchived: 'false' },
      }).catch(() => ({ items: [] })),
    ]);
    const sectionMap = new Map();
    for (const s of sectionsPage?.items || []) {
      if (s?.id && !sectionMap.has(s.id)) {
        sectionMap.set(s.id, {
          id: s.id,
          slug: s.slug,
          title: s.title || s.slug,
        });
      }
    }
    for (const linked of loadedItem?.exchange_groups || []) {
      if (linked?.group_id && !sectionMap.has(linked.group_id)) {
        sectionMap.set(linked.group_id, {
          id: linked.group_id,
          slug: linked.slug,
          title: linked.title || linked.slug,
        });
      }
    }
    return {
      allergens: allergensRes?.items || [],
      foodSections: [...sectionMap.values()],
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
  const [
    recentSections,
    selectedSections,
    recentMembers,
    selectedMembers,
    media,
  ] = await Promise.all([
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
    loadMediaOptions(api, 'image'),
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
    media,
  };
}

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
  const isDirectEntity = kind === 'meal-sections';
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
  const reasonPrefix = isFeminine ? 'لأنها مستخدمة' : 'لأنه مستخدم';

  const dirty = Boolean(options && JSON.stringify(form) !== initial);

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
      if (action === 'delete-library') {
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
              ? `لا يمكن حذف ${demonstrative} ${reasonPrefix} حالياً لدى ${blocked.active_enrollment_count} متدرب نشط.`
              : refTitles.length > 0
                ? `لا يمكن حذف ${demonstrative} ${reasonPrefix} داخل: ${refTitles.join('، ')}.`
                : `لا يمكن حذف ${demonstrative} ${reasonPrefix} حالياً داخل عناصر نشطة.`;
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
      const fresh = await api(`${base}/${itemId}`);
      const next = contentForm(kind, fresh);
      setItem(fresh);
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
      setSuccess(`تم حفظ ${singular} وتطبيقه بنجاح.`);
    } catch (reason) {
      setError(reason);
    } finally {
      setSaving(false);
      setBusyAction(null);
    }
  }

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
          </div>
        </div>
        <div className="actions">
          {item && (
            <button
              type="button"
              className="button ghost-danger"
              disabled={saving}
              onClick={() =>
                setVerify(isDirectEntity ? 'delete-direct' : 'delete-library')
              }
            >
              <Trash2 size={16} aria-hidden="true" />
              <span>حذف</span>
            </button>
          )}
          {!item?.archived && (
            <button
              type="button"
              className="button primary"
              disabled={saving || Boolean(item && !dirty)}
              onClick={() => perform('save')}
            >
              {saving && busyAction === 'save' ? 'جارٍ الحفظ…' : 'حفظ'}
            </button>
          )}
        </div>
      </header>
      <ErrorNotice error={error} />
      <Notice text={success} />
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
                  allergenOptions={options?.allergens || []}
                  foodSectionOptions={options?.foodSections || []}
                />
              ) : kind === 'food-sections' ? (
                <FoodSectionFields
                  form={form}
                  update={update}
                  options={options}
                  searchFoods={searchFoods}
                />
              ) : kind === 'meal-sections' ? null : (
                <MealFields
                  api={api}
                  form={form}
                  change={change}
                  update={update}
                  options={options}
                  searchMealSections={searchMealSections}
                  searchExchangeMembers={searchExchangeMembers}
                  onUploadImage={uploadLibraryImage}
                />
              )}
            </fieldset>
          )}
        </div>
      </section>
      {verify && (
        <ConfirmDialog
          title={`حذف ${demonstrative} نهائياً؟`}
          action="تأكيد الحذف"
          destructive
          onCancel={() => setVerify(null)}
          onConfirm={() => perform(verify)}
        >
          {kind === 'exercises'
            ? 'سيتم حذف هذا التمرين من مكتبة التمارين. لن يتم الحذف إذا كان التمرين مستخدماً حالياً داخل أي برنامج تدريبي أو لدى متدرب نشط.'
            : kind === 'meals'
              ? 'سيتم حذف هذه الوجبة من مكتبة الوجبات. لن يتم الحذف إذا كانت الوجبة مستخدمة حالياً داخل أي برنامج تدريبي أو لدى متدرب نشط.'
              : kind === 'food-sections'
                ? 'سيتم حذف قسم التبادل الغذائي هذا. لن يتم الحذف إذا كان مستخدماً حالياً داخل أي وجبة أو لدى متدرب نشط.'
                : kind === 'foods'
                  ? 'سيتم حذف هذا الطعام من مكتبة الأطعمة. لن يتم الحذف إذا كان مستخدماً حالياً داخل أي قسم تبادل غذائي أو لدى متدرب نشط.'
                  : 'سيتم حذف قسم الوجبات هذا من النظام. لن يتم الحذف إذا كان القسم مستخدماً حالياً داخل أي وجبة.'}
        </ConfirmDialog>
      )}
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
            يمكنك حفظ القسم فارغاً وإضافة الأطعمة لاحقاً من هنا أو مباشرةً من
            «مكتبة الأطعمة». يتفعّل التبديل للمتدربين تلقائياً بمجرد وجود
            طعامَين على الأقل.
          </p>
        </div>
      </div>
      {form.members.length < 2 && (
        <p className="inline-help">
          ملاحظة: أضف طعامَين على الأقل لتفعيل التبديل بين البدائل للمتدربين.
        </p>
      )}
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
              <Field label="الطعام">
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

function MediaPickerField({
  api,
  value,
  items,
  onChange,
  onUploadImage,
  label = 'الوسائط (صورة / فيديو)',
  previewUrl = '',
}) {
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [stats, setStats] = useState(null);
  const [localPreview, setLocalPreview] = useState(null);
  const [fetchedPreview, setFetchedPreview] = useState(null);

  useEffect(() => {
    return () => {
      if (localPreview?.url) URL.revokeObjectURL(localPreview.url);
    };
  }, [localPreview]);

  useEffect(() => {
    if (!value || !api) {
      setFetchedPreview(null);
      return;
    }
    if (localPreview?.mediaId === value || previewUrl) {
      return;
    }
    let active = true;
    api(`/admin/media/${value}`)
      .then((asset) => {
        if (active && asset?.downloadUrl) {
          setFetchedPreview({ mediaId: value, url: asset.downloadUrl });
        }
      })
      .catch(() => {
        if (active) setFetchedPreview(null);
      });
    return () => {
      active = false;
    };
  }, [api, value, localPreview?.mediaId, previewUrl]);

  async function handleFileChange(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !onUploadImage) return;
    setUploadError('');
    setStats(null);
    setUploading(true);
    try {
      const result = await onUploadImage(file);
      const nextUrl = URL.createObjectURL(file);
      setLocalPreview((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return { mediaId: result.id, url: nextUrl };
      });
      setFetchedPreview(null);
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

  const activePreview = !value
    ? ''
    : localPreview?.mediaId === value
      ? localPreview.url
      : previewUrl ||
        (fetchedPreview?.mediaId === value ? fetchedPreview.url : '');

  return (
    <Field
      label={label}
      hint="اختياري — يتم ضغط الصور تلقائياً إلى WebP بجودة بصرية عالية قبل التخزين لتسريع التحميل."
      full
    >
      <div className="media-picker">
        <VersionSelect
          value={value}
          items={items}
          onChange={(nextId) => {
            setLocalPreview((prev) => {
              if (prev?.url) URL.revokeObjectURL(prev.url);
              return null;
            });
            setFetchedPreview(null);
            onChange(nextId);
          }}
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
      {activePreview && (
        <div className="meal-image-preview">
          <img src={activePreview} alt="معاينة صورة الوجبة" />
        </div>
      )}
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
  allergenOptions = [],
  foodSectionOptions = [],
}) {
  const selectedAllergens = Array.isArray(form.allergenCodes)
    ? form.allergenCodes.map((c) => String(c).toUpperCase())
    : splitList(form.allergenCodes).map((c) => c.toUpperCase());
  const exchangeMembers = Array.isArray(form.exchangeMembers)
    ? form.exchangeMembers
    : [];

  function setExchangeMember(i, patch) {
    update({
      exchangeMembers: exchangeMembers.map((entry, idx) =>
        idx === i ? { ...entry, ...patch } : entry,
      ),
    });
  }

  return (
    <>
      <div className="full schedule-section">
        <div className="section-heading">
          <div>
            <h2>أقسام التبادل الغذائي والحصة المكافئة</h2>
            <p>
              اختر قسماً أو أكثر من «أقسام التبادل الغذائي» ليظهر هذا الطعام
              تلقائياً ضمنه ويكون متاحاً للوجبات وللتبديل عند المتدربين. لإضافة
              قسم جديد، أنشئه من «أقسام التبادل الغذائي» وسيظهر هنا فوراً.
            </p>
          </div>
        </div>
        {foodSectionOptions.length === 0 ? (
          <p className="inline-help">
            لا توجد أقسام تبادل غذائي نشطة حالياً. أنشئ قسماً من صفحة «أقسام
            التبادل الغذائي» أولاً ليظهر هنا.
          </p>
        ) : null}
        <div className="repeatable-list">
          {exchangeMembers.map((entry, i) => {
            const usedElsewhere = new Set(
              exchangeMembers
                .filter((_, idx) => idx !== i)
                .map((m) => m.groupId)
                .filter(Boolean),
            );
            const selectOptions = foodSectionOptions.map((sec) => ({
              value: sec.id,
              label: sec.title,
              disabled: usedElsewhere.has(sec.id),
            }));
            return (
              <div className="repeatable-card" key={entry._uid || i}>
                <div className="repeatable-card-head">
                  <span className="repeatable-card-title">قسم {i + 1}</span>
                  {exchangeMembers.length > 1 && (
                    <button
                      className="remove-btn"
                      type="button"
                      aria-label={`إزالة القسم ${i + 1}`}
                      onClick={() =>
                        update({
                          exchangeMembers: exchangeMembers.filter(
                            (_, idx) => idx !== i,
                          ),
                        })
                      }
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>إزالة</span>
                    </button>
                  )}
                </div>
                <div className="repeatable-fields exchange-member-fields">
                  <Field label="قسم التبادل الغذائي">
                    <CustomSelect
                      value={entry.groupId}
                      onChange={(groupId) => setExchangeMember(i, { groupId })}
                      placeholder="اختر قسم التبادل الغذائي…"
                      options={selectOptions}
                    />
                  </Field>
                  <Field label="جرام لكل وحدة">
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={entry.portionGPerUnit}
                      onChange={(e) =>
                        setExchangeMember(i, {
                          portionGPerUnit: Number(e.target.value),
                        })
                      }
                    />
                  </Field>
                  <Field label="وصف الحصة الظاهر">
                    <input
                      value={entry.displayPortion}
                      placeholder="مثال: 100 g أو 2 بيضة"
                      onChange={(e) =>
                        setExchangeMember(i, { displayPortion: e.target.value })
                      }
                    />
                  </Field>
                </div>
              </div>
            );
          })}
        </div>
        <div className="section-actions">
          <button
            className="button secondary compact"
            type="button"
            disabled={
              foodSectionOptions.length > 0 &&
              exchangeMembers.length >= foodSectionOptions.length
            }
            onClick={() =>
              update({
                exchangeMembers: [
                  ...exchangeMembers,
                  emptyFoodExchangeMember(),
                ],
              })
            }
          >
            <Plus size={16} aria-hidden="true" />
            <span>
              {exchangeMembers.length > 0
                ? 'إضافة إلى قسم آخر'
                : 'إضافة قسم تبادل غذائي'}
            </span>
          </button>
        </div>
      </div>
      <Field
        label="السعرات الحرارية (لكل 100 جم)"
        hint="القيم لكل 100 جم تطابق حالة الطعام كما يُوزن ويُقدّم (مثل: أرز مطبوخ أو شوفان جاف)."
      >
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
      {allergenOptions.length > 0 ? (
        <TagChoiceGroup
          legend="مسببات الحساسية المرتبطة بهذا الطعام (اختياري)"
          options={allergenOptions.map((item) => ({
            code: String(item.code).toUpperCase(),
            label: item.label || item.code,
          }))}
          selected={selectedAllergens}
          onChange={(allergenCodes) => update({ allergenCodes })}
          hint="يُستخدم هذا الربط تلقائياً لتنبيه المتدربين ذوي الحساسية واستبعاد الطعام عند التبديل."
        />
      ) : (
        <Field
          label="رموز مسببات الحساسية (اختياري)"
          hint="افصل بينها بفاصلة (مثل: MILK, EGG, WHEAT, PEANUT, FISH)."
          full
        >
          <input
            dir="ltr"
            value={selectedAllergens.join(', ')}
            onChange={(e) =>
              update({
                allergenCodes: splitList(e.target.value).map((c) =>
                  c.toUpperCase(),
                ),
              })
            }
          />
        </Field>
      )}
      <Field
        label="وسوم غذائية إضافية (اختياري)"
        hint="وسوم اختيارية مفصولة بفاصلة (مثل: high_protein, gluten_free)."
        full
      >
        <input
          dir="ltr"
          name="dietaryTags"
          value={form.dietaryTags}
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
        </div>
      </details>
    </>
  );
}

function MealFields({
  api,
  form,
  change,
  update,
  options,
  searchMealSections,
  searchExchangeMembers,
  onUploadImage,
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
      <MediaPickerField
        api={api}
        label="صورة الوجبة (اختيارية)"
        value={form.mediaId}
        items={options.media || []}
        previewUrl={form.imageUrl || ''}
        onChange={(mediaId) => update({ mediaId, imageUrl: '' })}
        onUploadImage={onUploadImage}
      />
      <Field
        label="خطوات تحضير الوجبة"
        hint="اكتب كل خطوة في سطر مستقل لتظهر للمتدرب كخطوات تحضير مرقّمة وواضحة."
        full
      >
        <textarea
          dir="auto"
          name="preparationSteps"
          rows="5"
          placeholder={
            'مثال:\nتبّل صدور الدجاج واشوِها حتى تنضج تماماً.\nسخّن الأرز البني المطبوخ واطبخ البروكلي على البخار 5 دقائق.\nقدّم الوجبة دافئة مع رشة ليمون.'
          }
          value={form.preparationSteps}
          onChange={change}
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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  Clock,
  Film,
  ImagePlus,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatBytes } from './imageCompress';
import {
  GYM_EQUIPMENT_OPTIONS,
  MUSCLE_GROUP_OPTIONS,
  formatDuration,
  gymEquipmentLabel,
  muscleGroupLabel,
} from './program';
import {
  ConfirmDialog,
  CustomSelect,
  ErrorNotice,
  Field,
  Notice,
  PaginationBar,
  Status,
} from './ui';
import {
  MAX_VIDEO_UPLOAD_BYTES,
  RECOMMENDED_MAX_DURATION_SECONDS,
  defaultTitleFromFilename,
  inspectVideoFile,
  isMp4File,
  uploadLibraryImageAsset,
  uploadLibraryVideo,
} from './videoUtils';

const VIDEOS_PAGE_SIZE = 12;

function useDialogLifecycle(onClose) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (!node.open) node.showModal();
    return () => {
      if (node.open) node.close();
    };
  }, []);

  const handleCancel = useCallback(
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      onClose?.();
    },
    [onClose],
  );

  const handleBackdropClick = useCallback(
    (event) => {
      if (event.target === ref.current) {
        onClose?.();
      }
    },
    [onClose],
  );

  return { ref, handleCancel, handleBackdropClick };
}

export function TagChoiceGroup({ legend, options, selected, onChange, hint }) {
  const normalizedSelected = useMemo(
    () => selected.map((code) => String(code || '').toUpperCase()),
    [selected],
  );
  const extraCodes = useMemo(
    () =>
      normalizedSelected.filter(
        (code) => code && !options.some((opt) => opt.code === code),
      ),
    [normalizedSelected, options],
  );
  const allOptions = useMemo(
    () => [...options, ...extraCodes.map((code) => ({ code, label: code }))],
    [options, extraCodes],
  );

  function toggle(code, checked) {
    if (checked) {
      onChange([...new Set([...normalizedSelected, code])]);
    } else {
      onChange(normalizedSelected.filter((item) => item !== code));
    }
  }

  return (
    <fieldset className="choice-group full">
      <legend>{legend}</legend>
      {allOptions.map(({ code, label }) => (
        <label key={code}>
          <input
            type="checkbox"
            checked={normalizedSelected.includes(code)}
            onChange={(event) => toggle(code, event.target.checked)}
          />
          <span>{label}</span>
        </label>
      ))}
      {hint && <small className="choice-group-hint">{hint}</small>}
    </fieldset>
  );
}

export function VideoPreviewModal({ api, videoId, initialVideo, onClose }) {
  const { ref, handleCancel, handleBackdropClick } =
    useDialogLifecycle(onClose);
  const [data, setData] = useState(initialVideo || null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    api(`/admin/media/${videoId}`)
      .then((res) => {
        if (alive) setData(res);
      })
      .catch((reason) => {
        if (alive) setError(reason);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [api, videoId]);

  const title = data?.title || initialVideo?.title || 'معاينة الفيديو التوضيحي';
  const poster =
    data?.thumbnail_url ||
    data?.thumbnailUrl ||
    initialVideo?.thumbnail_url ||
    '';
  const muscles = data?.muscle_groups || initialVideo?.muscle_groups || [];
  const equipment = data?.equipment || initialVideo?.equipment || [];
  const duration = data?.duration_seconds ?? initialVideo?.duration_seconds;
  const width = data?.width ?? initialVideo?.width;
  const height = data?.height ?? initialVideo?.height;
  const size = data?.size ?? initialVideo?.size;

  return createPortal(
    <dialog
      ref={ref}
      className="confirm modal-wide video-modal"
      onCancel={handleCancel}
      onClick={handleBackdropClick}
    >
      <div className="modal-head">
        <div>
          <h2>{title}</h2>
          <div className="video-preview-submeta">
            {duration ? (
              <span>
                <Clock size={13} aria-hidden="true" />{' '}
                {formatDuration(duration)}
              </span>
            ) : null}
            {width && height ? (
              <span dir="ltr">
                {width}×{height}
              </span>
            ) : null}
            {size ? <span dir="ltr">{formatBytes(size)}</span> : null}
          </div>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="إغلاق المعاينة"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>

      <ErrorNotice error={error} />

      <div className="video-player-frame">
        {loading ? (
          <div className="video-player-loading" role="status">
            <span className="spinner" />
            <span>جارٍ تحميل رابط التشغيل الآمن…</span>
          </div>
        ) : data?.downloadUrl ? (
          <video
            className="video-player"
            controls
            playsInline
            autoPlay
            poster={poster || undefined}
            src={data.downloadUrl}
          />
        ) : (
          <div className="video-player-loading">
            <Film size={28} aria-hidden="true" />
            <span>تعذر تشغيل الفيديو أو أن الملف غير جاهز بعد.</span>
          </div>
        )}
      </div>

      {data?.description && (
        <p className="video-preview-desc">{data.description}</p>
      )}

      {(muscles.length > 0 || equipment.length > 0) && (
        <div className="video-meta-pills">
          {muscles.map((code) => (
            <span key={`m-${code}`} className="video-pill is-muscle">
              {muscleGroupLabel(code)}
            </span>
          ))}
          {equipment.map((code) => (
            <span key={`e-${code}`} className="video-pill is-equipment">
              {gymEquipmentLabel(code)}
            </span>
          ))}
        </div>
      )}

      <div className="actions">
        <button type="button" className="button secondary" onClick={onClose}>
          إغلاق
        </button>
      </div>
    </dialog>,
    document.body,
  );
}

export function VideoUploadModal({ api, video = null, onClose, onSaved }) {
  const isEditing = Boolean(video);
  const { ref, handleCancel, handleBackdropClick } = useDialogLifecycle(() => {
    if (!submitting) onClose?.();
  });
  const fileInputRef = useRef(null);
  const thumbInputRef = useRef(null);

  const [file, setFile] = useState(null);
  const [inspecting, setInspecting] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const [title, setTitle] = useState(video?.title || '');
  const [description, setDescription] = useState(video?.description || '');
  const [muscleGroups, setMuscleGroups] = useState(video?.muscle_groups || []);
  const [equipment, setEquipment] = useState(video?.equipment || []);
  const [durationSeconds, setDurationSeconds] = useState(
    video?.duration_seconds ?? null,
  );
  const [dimensions, setDimensions] = useState({
    width: video?.width ?? null,
    height: video?.height ?? null,
  });

  const [thumbnailBlob, setThumbnailBlob] = useState(null);
  const [existingThumbnailUrl, setExistingThumbnailUrl] = useState(
    video?.thumbnail_url || '',
  );
  const [removeExistingThumbnail, setRemoveExistingThumbnail] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [stage, setStage] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);

  const localThumbUrl = useMemo(
    () => (thumbnailBlob ? URL.createObjectURL(thumbnailBlob) : ''),
    [thumbnailBlob],
  );
  useEffect(() => {
    return () => {
      if (localThumbUrl) URL.revokeObjectURL(localThumbUrl);
    };
  }, [localThumbUrl]);

  const activeThumbPreview =
    localThumbUrl || (removeExistingThumbnail ? '' : existingThumbnailUrl);

  async function selectVideoFile(candidate) {
    if (!candidate) return;
    setError(null);
    if (!isMp4File(candidate)) {
      setError(new Error('يرجى اختيار ملف فيديو بصيغة MP4 فقط.'));
      return;
    }
    if (candidate.size > MAX_VIDEO_UPLOAD_BYTES) {
      setError(
        new Error('حجم الفيديو يتجاوز الحد الأقصى المسموح به (50 ميجابايت).'),
      );
      return;
    }
    setFile(candidate);
    if (!title.trim()) {
      setTitle(defaultTitleFromFilename(candidate.name));
    }
    setInspecting(true);
    try {
      const info = await inspectVideoFile(candidate);
      setDurationSeconds(info.durationSeconds);
      setDimensions({ width: info.width, height: info.height });
      if (info.thumbnailBlob) {
        setThumbnailBlob(info.thumbnailBlob);
        setRemoveExistingThumbnail(false);
      }
    } finally {
      setInspecting(false);
    }
  }

  function handleThumbFileChange(event) {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (!picked) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(picked.type)) {
      setError(
        new Error(
          'صيغة الصورة المصغّرة غير مدعومة. استخدم JPEG أو PNG أو WebP.',
        ),
      );
      return;
    }
    setError(null);
    setThumbnailBlob(picked);
    setRemoveExistingThumbnail(false);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError(new Error('يرجى إدخال عنوان الفيديو.'));
      return;
    }
    if (!isEditing && !file) {
      setError(new Error('يرجى اختيار ملف فيديو MP4 لرفعه.'));
      return;
    }

    setSubmitting(true);
    setProgress(0);
    try {
      if (isEditing) {
        let nextThumbId;
        if (thumbnailBlob) {
          setStage('thumbnail');
          const uploadedThumb = await uploadLibraryImageAsset(
            api,
            thumbnailBlob,
            { maxDimension: 960, quality: 0.84 },
          );
          nextThumbId = uploadedThumb.id;
        } else if (removeExistingThumbnail) {
          nextThumbId = null;
        }
        setStage('save');
        const updated = await api(`/admin/media/${video.id}`, {
          method: 'PATCH',
          body: {
            title: cleanTitle,
            description: description.trim() ? description.trim() : null,
            muscleGroups,
            equipment,
            ...(nextThumbId !== undefined
              ? { thumbnailMediaId: nextThumbId }
              : {}),
          },
        });
        onSaved?.(updated);
      } else {
        const created = await uploadLibraryVideo(api, {
          file,
          title: cleanTitle,
          description,
          muscleGroups,
          equipment,
          durationSeconds,
          width: dimensions.width,
          height: dimensions.height,
          thumbnailBlob,
          onStage: setStage,
          onProgress: setProgress,
        });
        onSaved?.(created);
      }
    } catch (reason) {
      setError(reason);
    } finally {
      setSubmitting(false);
      setStage('');
    }
  }

  const stageLabel =
    stage === 'thumbnail'
      ? 'جارٍ ضغط ورفع الصورة المصغّرة…'
      : stage === 'intent'
        ? 'جارٍ تجهيز رابط الرفع الآمن…'
        : stage === 'upload'
          ? `جارٍ رفع الفيديو (${progress}%)…`
          : stage === 'finalize'
            ? 'جارٍ التحقق من ملف الفيديو واعتماده…'
            : stage === 'save'
              ? 'جارٍ حفظ بيانات الفيديو…'
              : '';

  const exceedsRecommendedDuration =
    durationSeconds !== null &&
    durationSeconds > RECOMMENDED_MAX_DURATION_SECONDS;

  return createPortal(
    <dialog
      ref={ref}
      className="confirm modal-wide video-modal"
      onCancel={handleCancel}
      onClick={(event) => {
        if (!submitting) handleBackdropClick(event);
      }}
    >
      <div className="modal-head">
        <div>
          <h2>
            {isEditing ? 'تعديل بيانات الفيديو' : 'رفع فيديو تمرين جديد (MP4)'}
          </h2>
          <p className="inline-help">
            {isEditing
              ? 'عدّل العنوان والوصف والمجموعات العضلية والأجهزة أو استبدل الصورة المصغّرة.'
              : 'ارفع مقطعاً قصيراً يوضح أداء التمرين داخل الجيم (MP4 حتى 50 ميجابايت) ليصبح متاحاً للربط بالتمارين.'}
          </p>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="إغلاق النافذة"
          disabled={submitting}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>

      <ErrorNotice error={error} />

      <form className="video-upload-form" onSubmit={handleSubmit}>
        <fieldset className="unframed" disabled={submitting}>
          {!isEditing && (
            <div
              className={
                'video-dropzone' +
                (dragActive ? ' is-drag' : '') +
                (file ? ' has-file' : '')
              }
              onDragOver={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragActive(false);
                const dropped = event.dataTransfer.files?.[0];
                if (dropped) void selectVideoFile(dropped);
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,.mp4"
                hidden
                onChange={(event) => {
                  const picked = event.target.files?.[0];
                  event.target.value = '';
                  if (picked) void selectVideoFile(picked);
                }}
              />
              {file ? (
                <div className="video-dropzone-selected">
                  <div className="video-dropzone-file-info">
                    <Film size={22} aria-hidden="true" />
                    <div>
                      <strong dir="ltr">{file.name}</strong>
                      <div className="video-dropzone-meta">
                        <span dir="ltr">{formatBytes(file.size)}</span>
                        {inspecting ? (
                          <span>جارٍ قراءة تفاصيل الفيديو…</span>
                        ) : (
                          <>
                            {durationSeconds ? (
                              <span>
                                المدة: {formatDuration(durationSeconds)}
                              </span>
                            ) : null}
                            {dimensions.width && dimensions.height ? (
                              <span dir="ltr">
                                {dimensions.width}×{dimensions.height}
                              </span>
                            ) : null}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="button secondary compact"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    تغيير الملف
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="video-dropzone-trigger"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={24} aria-hidden="true" />
                  <strong>اسحب ملف الفيديو هنا أو اضغط للاختيار</strong>
                  <span>
                    صيغة MP4 فقط · الحد الأقصى 50 ميجابايت · يُنصح بـ 10 إلى 30
                    ثانية
                  </span>
                </button>
              )}
            </div>
          )}

          {exceedsRecommendedDuration && (
            <div className="video-advisory" role="status">
              <AlertTriangle size={17} aria-hidden="true" />
              <span>
                مدة الفيديو ({formatDuration(durationSeconds)}) تتجاوز 30 ثانية
                — يُنصح بأن تكون فيديوهات التمارين قصيرة بين 10 و30 ثانية لتسريع
                التحميل للمتدربين، ويمكنك المتابعة بالرفع إذا رغبت.
              </span>
            </div>
          )}

          <div className="video-thumb-editor">
            <div className="video-thumb-preview">
              {activeThumbPreview ? (
                <img src={activeThumbPreview} alt="الصورة المصغّرة للفيديو" />
              ) : (
                <div className="video-thumb-placeholder">
                  <Film size={24} aria-hidden="true" />
                  <span>بدون صورة مصغّرة</span>
                </div>
              )}
            </div>
            <div className="video-thumb-controls">
              <strong>الصورة المصغّرة للفيديو</strong>
              <p className="inline-help">
                {!isEditing
                  ? 'يتم التقاط صورة مصغّرة تلقائياً من الفيديو، ويمكنك استبدالها بصورة مخصصة.'
                  : 'يمكنك رفع صورة مصغّرة جديدة (تُضغط تلقائياً إلى WebP) أو إزالتها.'}
              </p>
              <div className="actions">
                <input
                  ref={thumbInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  hidden
                  onChange={handleThumbFileChange}
                />
                <button
                  type="button"
                  className="button secondary compact"
                  onClick={() => thumbInputRef.current?.click()}
                >
                  <ImagePlus size={15} aria-hidden="true" />
                  <span>
                    {activeThumbPreview
                      ? 'تغيير الصورة المصغّرة'
                      : 'رفع صورة مصغّرة'}
                  </span>
                </button>
                {activeThumbPreview && (
                  <button
                    type="button"
                    className="button ghost-danger compact"
                    onClick={() => {
                      setThumbnailBlob(null);
                      setExistingThumbnailUrl('');
                      setRemoveExistingThumbnail(true);
                    }}
                  >
                    إزالة الصورة
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="field-grid">
            <Field label="عنوان الفيديو" full>
              <input
                maxLength="160"
                required
                placeholder="مثال: Barbell Bench Press — زاوية جانبية"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </Field>
            <Field
              label="وصف الفيديو (اختياري)"
              hint="ملاحظات مختصرة حول زاوية التصوير أو النقاط الفنية الظاهرة في الفيديو."
              full
            >
              <textarea
                rows="2"
                maxLength="2000"
                placeholder="مثال: عرض واضح لحركة البار ومسار الكوعين مع ثبات الكتفين على البنش."
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </Field>
            <TagChoiceGroup
              legend="المجموعات العضلية المستهدفة"
              options={MUSCLE_GROUP_OPTIONS}
              selected={muscleGroups}
              onChange={setMuscleGroups}
            />
            <TagChoiceGroup
              legend="الجهاز / المعدة في الجيم"
              options={GYM_EQUIPMENT_OPTIONS}
              selected={equipment}
              onChange={setEquipment}
            />
          </div>
        </fieldset>

        {submitting && (
          <div
            className="video-upload-progress"
            role="status"
            aria-live="polite"
          >
            <div className="video-upload-progress-head">
              <span>{stageLabel || 'جارٍ التنفيذ…'}</span>
              {stage === 'upload' && (
                <span className="numeric">{progress}%</span>
              )}
            </div>
            <div className="video-progress-track">
              <div
                className="video-progress-fill"
                style={{
                  width:
                    stage === 'upload'
                      ? `${progress}%`
                      : stage === 'finalize' || stage === 'save'
                        ? '96%'
                        : '22%',
                }}
              />
            </div>
          </div>
        )}

        <div className="actions">
          <button
            type="button"
            className="button secondary"
            disabled={submitting}
            onClick={onClose}
          >
            إلغاء
          </button>
          <button
            type="submit"
            className="button primary"
            disabled={submitting || inspecting}
          >
            {submitting
              ? 'جارٍ التنفيذ…'
              : isEditing
                ? 'حفظ التعديلات'
                : 'رفع وحفظ في المكتبة'}
          </button>
        </div>
      </form>
    </dialog>,
    document.body,
  );
}

export function VideoPickerModal({ api, selectedId, onSelect, onClose }) {
  const { ref, handleCancel, handleBackdropClick } =
    useDialogLifecycle(onClose);
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [muscleFilter, setMuscleFilter] = useState('');
  const [equipmentFilter, setEquipmentFilter] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [previewVideo, setPreviewVideo] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        kind: 'video',
        includeArchived: 'false',
        limit: '100',
        offset: '0',
      });
      if (search) qs.set('search', search);
      if (muscleFilter) qs.set('muscleGroup', muscleFilter);
      if (equipmentFilter) qs.set('equipment', equipmentFilter);
      const list = await api(`/admin/media?${qs.toString()}`);
      setVideos(
        Array.isArray(list)
          ? list.filter((item) => item.status === 'READY')
          : [],
      );
    } catch (reason) {
      setError(reason);
    } finally {
      setLoading(false);
    }
  }, [api, search, muscleFilter, equipmentFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  return createPortal(
    <dialog
      ref={ref}
      className="confirm modal-xl video-modal"
      onCancel={handleCancel}
      onClick={handleBackdropClick}
    >
      <div className="modal-head">
        <div>
          <h2>اختيار فيديو من مكتبة الفيديوهات</h2>
          <p className="inline-help">
            ابحث في مكتبة الفيديوهات حسب العنوان أو العضلة أو الجهاز، أو ارفع
            فيديو جديداً لربطه مباشرة بالتمرين.
          </p>
        </div>
        <div className="actions">
          <button
            type="button"
            className="button primary compact"
            onClick={() => setUploadOpen(true)}
          >
            <Plus size={15} aria-hidden="true" />
            <span>رفع فيديو جديد</span>
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="إغلاق نافذة الاختيار"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
      </div>

      <div className="video-filters">
        <label className="search video-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            placeholder="بحث بعنوان أو وصف الفيديو…"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </label>
        <div className="video-filter-select">
          <CustomSelect
            ariaLabel="تصفية حسب العضلة"
            value={muscleFilter}
            onChange={setMuscleFilter}
            options={[
              { value: '', label: 'كل المجموعات العضلية' },
              ...MUSCLE_GROUP_OPTIONS.map((item) => ({
                value: item.code,
                label: item.label,
              })),
            ]}
          />
        </div>
        <div className="video-filter-select">
          <CustomSelect
            ariaLabel="تصفية حسب الجهاز"
            value={equipmentFilter}
            onChange={setEquipmentFilter}
            options={[
              { value: '', label: 'كل أجهزة الجيم' },
              ...GYM_EQUIPMENT_OPTIONS.map((item) => ({
                value: item.code,
                label: item.label,
              })),
            ]}
          />
        </div>
      </div>

      <ErrorNotice error={error} onRetry={load} />

      {loading ? (
        <div className="loading-list" role="status">
          <span className="spinner" /> جارٍ تحميل مكتبة الفيديوهات…
        </div>
      ) : videos.length === 0 ? (
        <div className="empty-state video-empty">
          <Film size={32} aria-hidden="true" />
          <p>لا توجد فيديوهات مطابقة حالياً في المكتبة.</p>
          <button
            type="button"
            className="button primary compact"
            onClick={() => setUploadOpen(true)}
          >
            <Plus size={15} aria-hidden="true" />
            <span>رفع أول فيديو للمكتبة</span>
          </button>
        </div>
      ) : (
        <div className="video-picker-grid">
          {videos.map((video) => {
            const isSelected = video.id === selectedId;
            return (
              <article
                key={video.id}
                className={
                  'video-card is-picker' + (isSelected ? ' is-selected' : '')
                }
              >
                <div className="video-thumb">
                  {video.thumbnail_url ? (
                    <img
                      src={video.thumbnail_url}
                      alt={video.title || 'صورة مصغّرة للفيديو'}
                      loading="lazy"
                    />
                  ) : (
                    <div className="video-thumb-placeholder">
                      <Film size={28} aria-hidden="true" />
                    </div>
                  )}
                  <button
                    type="button"
                    className="video-play-overlay"
                    aria-label={`معاينة ${video.title || 'الفيديو'}`}
                    onClick={() => setPreviewVideo(video)}
                  >
                    <Play size={18} aria-hidden="true" />
                  </button>
                  {video.duration_seconds ? (
                    <span className="video-duration-badge">
                      {formatDuration(video.duration_seconds)}
                    </span>
                  ) : null}
                  {isSelected && (
                    <span className="video-selected-badge">
                      <Check size={13} aria-hidden="true" /> مُختار
                    </span>
                  )}
                </div>
                <div className="video-card-body">
                  <strong className="video-card-title">
                    {video.title || `فيديو ${video.id.slice(0, 8)}`}
                  </strong>
                  {video.description && (
                    <p className="video-card-desc">{video.description}</p>
                  )}
                  <div className="video-meta-pills">
                    {(video.muscle_groups || []).slice(0, 3).map((code) => (
                      <span key={code} className="video-pill is-muscle">
                        {muscleGroupLabel(code)}
                      </span>
                    ))}
                    {(video.equipment || []).slice(0, 2).map((code) => (
                      <span key={code} className="video-pill is-equipment">
                        {gymEquipmentLabel(code)}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="video-card-actions">
                  <button
                    type="button"
                    className={
                      'button compact ' + (isSelected ? 'secondary' : 'primary')
                    }
                    onClick={() => onSelect(video)}
                  >
                    <Check size={14} aria-hidden="true" />
                    <span>
                      {isSelected ? 'مُختار حالياً' : 'اختيار الفيديو'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="button secondary compact"
                    onClick={() => setPreviewVideo(video)}
                  >
                    <Play size={14} aria-hidden="true" />
                    <span>معاينة</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="actions">
        <button type="button" className="button secondary" onClick={onClose}>
          إغلاق
        </button>
      </div>

      {uploadOpen && (
        <VideoUploadModal
          api={api}
          onClose={() => setUploadOpen(false)}
          onSaved={(created) => {
            setUploadOpen(false);
            onSelect(created);
          }}
        />
      )}

      {previewVideo && (
        <VideoPreviewModal
          api={api}
          videoId={previewVideo.id}
          initialVideo={previewVideo}
          onClose={() => setPreviewVideo(null)}
        />
      )}
    </dialog>,
    document.body,
  );
}

export function VideosStudio({ api, realtimeTick = 0 }) {
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [muscleFilter, setMuscleFilter] = useState('');
  const [equipmentFilter, setEquipmentFilter] = useState('');
  const [page, setPage] = useState(0);

  const [uploadModalVideo, setUploadModalVideo] = useState(undefined);
  const [previewVideo, setPreviewVideo] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadVideos = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) setFetching(true);
      else setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({
          kind: 'video',
          includeArchived: 'false',
          limit: '100',
          offset: '0',
        });
        if (search) qs.set('search', search);
        if (muscleFilter) qs.set('muscleGroup', muscleFilter);
        if (equipmentFilter) qs.set('equipment', equipmentFilter);
        const list = await api(`/admin/media?${qs.toString()}`);
        setVideos(Array.isArray(list) ? list : []);
      } catch (reason) {
        setError(reason);
      } finally {
        setLoading(false);
        setFetching(false);
      }
    },
    [api, search, muscleFilter, equipmentFilter],
  );

  useEffect(() => {
    void loadVideos();
  }, [loadVideos]);

  useEffect(() => {
    if (realtimeTick > 0) void loadVideos({ silent: true });
  }, [realtimeTick, loadVideos]);

  const pagedVideos = useMemo(() => {
    const start = page * VIDEOS_PAGE_SIZE;
    return videos.slice(start, start + VIDEOS_PAGE_SIZE);
  }, [videos, page]);

  const hasFilters = Boolean(search || muscleFilter || equipmentFilter);

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    setNotice('');
    try {
      await api(`/admin/media/${deleteTarget.id}`, {
        method: 'DELETE',
        body: {},
      });
      setDeleteTarget(null);
      setNotice('تم حذف الفيديو من المكتبة بنجاح.');
      await loadVideos({ silent: true });
    } catch (reason) {
      setDeleteTarget(null);
      setError(reason);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="videos-studio" aria-label="مكتبة الفيديوهات">
      <header className="page-heading">
        <div>
          <h1>مكتبة الفيديوهات</h1>
          <p>
            ارفع الفيديوهات التوضيحية للتمارين (MP4 حتى 50 ميجابايت) مع العنوان
            والوصف والعضلات والأجهزة والصورة المصغّرة، ثم اخترها مباشرة أثناء
            إنشاء أو تعديل أي تمرين.
          </p>
        </div>
        <div className="actions">
          <button
            type="button"
            className="button secondary"
            disabled={fetching}
            onClick={() => loadVideos({ silent: true })}
          >
            <RefreshCw
              size={16}
              className={fetching ? 'spin' : undefined}
              aria-hidden="true"
            />
            <span>تحديث</span>
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => setUploadModalVideo(null)}
          >
            <Plus size={18} aria-hidden="true" />
            <span>رفع فيديو جديد</span>
          </button>
        </div>
      </header>

      <ErrorNotice error={error} onRetry={() => loadVideos()} />
      <Notice text={notice} />

      <div className="video-toolbar">
        <div className="video-filters">
          <label className="search video-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              placeholder="بحث بعنوان أو وصف الفيديو…"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </label>
          <div className="video-filter-select">
            <CustomSelect
              ariaLabel="تصفية حسب المجموعة العضلية"
              value={muscleFilter}
              onChange={(value) => {
                setMuscleFilter(value);
                setPage(0);
              }}
              options={[
                { value: '', label: 'كل المجموعات العضلية' },
                ...MUSCLE_GROUP_OPTIONS.map((item) => ({
                  value: item.code,
                  label: item.label,
                })),
              ]}
            />
          </div>
          <div className="video-filter-select">
            <CustomSelect
              ariaLabel="تصفية حسب جهاز الجيم"
              value={equipmentFilter}
              onChange={(value) => {
                setEquipmentFilter(value);
                setPage(0);
              }}
              options={[
                { value: '', label: 'كل أجهزة الجيم' },
                ...GYM_EQUIPMENT_OPTIONS.map((item) => ({
                  value: item.code,
                  label: item.label,
                })),
              ]}
            />
          </div>
          {hasFilters && (
            <button
              type="button"
              className="button secondary compact"
              onClick={() => {
                setSearchInput('');
                setSearch('');
                setMuscleFilter('');
                setEquipmentFilter('');
                setPage(0);
              }}
            >
              مسح الفلاتر
            </button>
          )}
        </div>
        <div className="video-count-summary numeric">
          إجمالي الفيديوهات: <strong>{videos.length}</strong>
        </div>
      </div>

      {loading ? (
        <div className="loading-list" role="status">
          <span className="spinner" /> جارٍ تحميل مكتبة الفيديوهات…
        </div>
      ) : videos.length === 0 ? (
        <div className="empty-state video-empty">
          <Film size={36} aria-hidden="true" />
          <h3>
            {hasFilters
              ? 'لا توجد فيديوهات مطابقة لنتائج البحث'
              : 'مكتبة الفيديوهات فارغة حالياً'}
          </h3>
          <p>
            {hasFilters
              ? 'جرّب تعديل كلمات البحث أو إزالة فلاتر العضلات والأجهزة.'
              : 'ابدأ برفع مقاطع قصيرة (10–30 ثانية) توضّح الأداء الصحيح لتمارين الجيم.'}
          </p>
          {!hasFilters && (
            <button
              type="button"
              className="button primary"
              onClick={() => setUploadModalVideo(null)}
            >
              <Upload size={17} aria-hidden="true" />
              <span>رفع أول فيديو للمكتبة</span>
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="video-grid">
            {pagedVideos.map((video) => {
              const inUse = Number(video.usage_count || 0) > 0;
              return (
                <article key={video.id} className="video-card">
                  <div className="video-thumb">
                    {video.thumbnail_url ? (
                      <img
                        src={video.thumbnail_url}
                        alt={video.title || 'صورة مصغّرة للفيديو'}
                        loading="lazy"
                      />
                    ) : (
                      <div className="video-thumb-placeholder">
                        <Film size={30} aria-hidden="true" />
                      </div>
                    )}
                    {video.status === 'READY' && (
                      <button
                        type="button"
                        className="video-play-overlay"
                        aria-label={`تشغيل ${video.title || 'الفيديو'}`}
                        onClick={() => setPreviewVideo(video)}
                      >
                        <Play size={20} aria-hidden="true" />
                      </button>
                    )}
                    {video.duration_seconds ? (
                      <span className="video-duration-badge">
                        {formatDuration(video.duration_seconds)}
                      </span>
                    ) : null}
                    {video.width && video.height ? (
                      <span className="video-res-badge" dir="ltr">
                        {video.width}×{video.height}
                      </span>
                    ) : null}
                  </div>

                  <div className="video-card-body">
                    <div className="video-card-head">
                      <h3 className="video-card-title">
                        {video.title || `فيديو ${video.id.slice(0, 8)}`}
                      </h3>
                      {video.status !== 'READY' && (
                        <Status
                          value="DRAFT"
                          customLabel={
                            video.status === 'PENDING'
                              ? 'قيد الرفع'
                              : video.status
                          }
                        />
                      )}
                    </div>
                    {video.description && (
                      <p className="video-card-desc">{video.description}</p>
                    )}
                    {(video.muscle_groups?.length > 0 ||
                      video.equipment?.length > 0) && (
                      <div className="video-meta-pills">
                        {(video.muscle_groups || []).map((code) => (
                          <span
                            key={`m-${code}`}
                            className="video-pill is-muscle"
                          >
                            {muscleGroupLabel(code)}
                          </span>
                        ))}
                        {(video.equipment || []).map((code) => (
                          <span
                            key={`e-${code}`}
                            className="video-pill is-equipment"
                          >
                            {gymEquipmentLabel(code)}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="video-card-stats">
                      <span dir="ltr">{formatBytes(video.size)}</span>
                      <span>
                        {inUse
                          ? `مرتبط بـ ${video.usage_count} إصدار تمرين`
                          : 'غير مرتبط بتمرين بعد'}
                      </span>
                    </div>
                  </div>

                  <div className="video-card-actions">
                    <button
                      type="button"
                      className="button secondary compact"
                      disabled={video.status !== 'READY'}
                      onClick={() => setPreviewVideo(video)}
                    >
                      <Play size={14} aria-hidden="true" />
                      <span>معاينة</span>
                    </button>
                    <button
                      type="button"
                      className="button secondary compact"
                      onClick={() => setUploadModalVideo(video)}
                    >
                      <Pencil size={14} aria-hidden="true" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      className="remove-btn"
                      disabled={inUse || deleting}
                      title={
                        inUse
                          ? 'لا يمكن حذف الفيديو لأنه مرتبط بتمارين حالية'
                          : 'حذف الفيديو من المكتبة'
                      }
                      aria-label={`حذف ${video.title || 'الفيديو'}`}
                      onClick={() => setDeleteTarget(video)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>حذف</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {videos.length > VIDEOS_PAGE_SIZE && (
            <PaginationBar
              page={page}
              pageSize={VIDEOS_PAGE_SIZE}
              total={videos.length}
              visibleCount={pagedVideos.length}
              onPageChange={setPage}
            />
          )}
        </>
      )}

      {uploadModalVideo !== undefined && (
        <VideoUploadModal
          api={api}
          video={uploadModalVideo}
          onClose={() => setUploadModalVideo(undefined)}
          onSaved={() => {
            const wasEdit = Boolean(uploadModalVideo);
            setUploadModalVideo(undefined);
            setNotice(
              wasEdit
                ? 'تم تحديث بيانات الفيديو بنجاح.'
                : 'تم رفع الفيديو وحفظه في المكتبة بنجاح.',
            );
            void loadVideos({ silent: true });
          }}
        />
      )}

      {previewVideo && (
        <VideoPreviewModal
          api={api}
          videoId={previewVideo.id}
          initialVideo={previewVideo}
          onClose={() => setPreviewVideo(null)}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="حذف الفيديو من المكتبة؟"
          action={deleting ? 'جارٍ الحذف…' : 'تأكيد الحذف'}
          destructive
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        >
          سيُزال الفيديو «{deleteTarget.title || deleteTarget.id.slice(0, 8)}»
          من مكتبة الفيديوهات المتاحة للربط بالتمارين.
        </ConfirmDialog>
      )}
    </section>
  );
}

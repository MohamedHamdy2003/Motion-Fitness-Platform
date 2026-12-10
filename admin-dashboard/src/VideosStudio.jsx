import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Film,
  FolderUp,
  ImagePlus,
  Link2,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { fetchPage } from './api';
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
const PICKER_PAGE_SIZE = 18;
const MAX_BATCH_FILES = 30;

function computeVideoMatchScore(
  video,
  exerciseMuscles = [],
  exerciseEquipment = [],
) {
  const mSet = new Set(
    exerciseMuscles.map((c) => String(c || '').toUpperCase()),
  );
  const eSet = new Set(
    exerciseEquipment.map((c) => String(c || '').toUpperCase()),
  );
  if (!mSet.size && !eSet.size) return 0;
  let score = 0;
  for (const m of video.muscle_groups || []) {
    if (mSet.has(String(m).toUpperCase())) score += 2;
  }
  for (const e of video.equipment || []) {
    if (eSet.has(String(e).toUpperCase())) score += 1;
  }
  return score;
}

function formatLinkedExercises(list) {
  if (!Array.isArray(list) || !list.length) return '';
  const visible = list
    .slice(0, 2)
    .map(
      (item) => `${item.title || item.slug}${item.archived ? ' (مؤرشف)' : ''}`,
    );
  const rest = list.length - visible.length;
  return rest > 0 ? `${visible.join('، ')} (+${rest})` : visible.join('، ');
}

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
  const linkedExercises =
    data?.used_by_exercises || initialVideo?.used_by_exercises || [];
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

      {linkedExercises.length > 0 && (
        <div className="video-linked-box">
          <span className="video-linked-label">
            <Link2 size={14} aria-hidden="true" />
            <span>
              التمارين المرتبطة بهذا الفيديو ({linkedExercises.length}):
            </span>
          </span>
          <div className="video-meta-pills">
            {linkedExercises.map((ex) => (
              <span key={ex.id} className="video-pill is-linked">
                {ex.title || ex.slug}
              </span>
            ))}
          </div>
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
  const inspectSeqRef = useRef(0);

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
    const seq = ++inspectSeqRef.current;
    setFile(candidate);
    if (!title.trim()) {
      setTitle(defaultTitleFromFilename(candidate.name));
    }
    setInspecting(true);
    try {
      const info = await inspectVideoFile(candidate);
      if (seq !== inspectSeqRef.current) return;
      setDurationSeconds(info.durationSeconds);
      setDimensions({ width: info.width, height: info.height });
      if (info.thumbnailBlob) {
        setThumbnailBlob(info.thumbnailBlob);
        setRemoveExistingThumbnail(false);
      }
    } finally {
      if (seq === inspectSeqRef.current) setInspecting(false);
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
        const previousThumbId = video?.thumbnail_media_id || null;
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
        if (
          previousThumbId &&
          nextThumbId !== undefined &&
          previousThumbId !== nextThumbId
        ) {
          await api(`/admin/media/${previousThumbId}`, {
            method: 'DELETE',
            body: {},
          }).catch(() => undefined);
        }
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

export function VideoBatchUploadModal({ api, onClose, onCompleted }) {
  const [running, setRunning] = useState(false);
  const { ref, handleCancel, handleBackdropClick } = useDialogLifecycle(() => {
    if (!running) onClose?.();
  });
  const fileInputRef = useRef(null);
  const itemsRef = useRef([]);
  const [items, setItems] = useState([]);
  const [dragActive, setDragActive] = useState(false);
  const [sharedMuscles, setSharedMuscles] = useState([]);
  const [sharedEquipment, setSharedEquipment] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    return () => {
      for (const entry of itemsRef.current) {
        if (entry.thumbUrl) URL.revokeObjectURL(entry.thumbUrl);
      }
    };
  }, []);

  async function inspectQueueEntries(entries) {
    const concurrency = 3;
    let cursor = 0;
    async function worker() {
      while (cursor < entries.length) {
        const entry = entries[cursor++];
        if (entry.status === 'invalid') continue;
        const info = await inspectVideoFile(entry.file);
        const thumbUrl = info.thumbnailBlob
          ? URL.createObjectURL(info.thumbnailBlob)
          : '';
        setItems((prev) => {
          const stillExists = prev.some((it) => it.key === entry.key);
          if (!stillExists) {
            if (thumbUrl) URL.revokeObjectURL(thumbUrl);
            return prev;
          }
          return prev.map((it) =>
            it.key === entry.key
              ? {
                  ...it,
                  inspecting: false,
                  durationSeconds: info.durationSeconds,
                  width: info.width,
                  height: info.height,
                  thumbnailBlob: info.thumbnailBlob,
                  thumbUrl,
                }
              : it,
          );
        });
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(concurrency, entries.length) }, worker),
    );
  }

  function addFiles(fileList) {
    const incoming = [...(fileList || [])];
    if (!incoming.length) return;
    setError(null);
    const remainingSlots = Math.max(0, MAX_BATCH_FILES - items.length);
    if (remainingSlots === 0) {
      setError(
        new Error(`الحد الأقصى للدفعة الواحدة هو ${MAX_BATCH_FILES} فيديو.`),
      );
      return;
    }
    const accepted = incoming.slice(0, remainingSlots);
    if (incoming.length > remainingSlots) {
      setError(
        new Error(
          `تمت إضافة أول ${remainingSlots} ملف فقط (الحد الأقصى ${MAX_BATCH_FILES} فيديو في الدفعة).`,
        ),
      );
    }

    const created = accepted.map((file, idx) => {
      let invalidReason = '';
      if (!isMp4File(file)) {
        invalidReason = 'صيغة غير مدعومة (MP4 فقط)';
      } else if (!file.size || file.size > MAX_VIDEO_UPLOAD_BYTES) {
        invalidReason = 'الحجم يتجاوز الحد الأقصى (50 ميجابايت)';
      }
      return {
        key: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        title: defaultTitleFromFilename(file.name) || 'فيديو تمرين',
        description: '',
        muscleGroups: [...sharedMuscles],
        equipment: [...sharedEquipment],
        durationSeconds: null,
        width: null,
        height: null,
        thumbnailBlob: null,
        thumbUrl: '',
        inspecting: !invalidReason,
        status: invalidReason ? 'invalid' : 'pending',
        stage: '',
        progress: 0,
        errorMessage: invalidReason,
      };
    });

    setItems((prev) => [...prev, ...created]);
    void inspectQueueEntries(created);
  }

  function updateItem(key, patch) {
    setItems((prev) =>
      prev.map((it) => (it.key === key ? { ...it, ...patch } : it)),
    );
  }

  function removeItem(key) {
    setItems((prev) => {
      const target = prev.find((it) => it.key === key);
      if (target?.thumbUrl) URL.revokeObjectURL(target.thumbUrl);
      return prev.filter((it) => it.key !== key);
    });
  }

  function applySharedTagsToAll() {
    setItems((prev) =>
      prev.map((it) =>
        it.status === 'pending' || it.status === 'error'
          ? {
              ...it,
              muscleGroups: [...sharedMuscles],
              equipment: [...sharedEquipment],
            }
          : it,
      ),
    );
  }

  async function startBatchUpload() {
    const queue = items.filter(
      (it) => it.status === 'pending' || it.status === 'error',
    );
    if (!queue.length) return;
    setError(null);
    setRunning(true);
    let succeeded = 0;

    for (const entry of queue) {
      updateItem(entry.key, {
        status: 'uploading',
        stage: 'thumbnail',
        progress: 0,
        errorMessage: '',
      });
      try {
        await uploadLibraryVideo(api, {
          file: entry.file,
          title:
            entry.title.trim() ||
            defaultTitleFromFilename(entry.file.name) ||
            'فيديو تمرين',
          description: entry.description,
          muscleGroups: entry.muscleGroups,
          equipment: entry.equipment,
          durationSeconds: entry.durationSeconds,
          width: entry.width,
          height: entry.height,
          thumbnailBlob: entry.thumbnailBlob,
          onStage: (stage) => updateItem(entry.key, { stage }),
          onProgress: (progress) => updateItem(entry.key, { progress }),
        });
        succeeded += 1;
        updateItem(entry.key, {
          status: 'done',
          stage: 'done',
          progress: 100,
        });
      } catch (reason) {
        updateItem(entry.key, {
          status: 'error',
          stage: '',
          errorMessage: reason?.message || 'فشل رفع الفيديو.',
        });
      }
    }

    setRunning(false);
    if (succeeded > 0) {
      onCompleted?.(succeeded);
    }
  }

  const readyCount = items.filter(
    (it) => it.status === 'pending' || it.status === 'error',
  ).length;
  const doneCount = items.filter((it) => it.status === 'done').length;
  const inspectingAny = items.some((it) => it.inspecting);

  return createPortal(
    <dialog
      ref={ref}
      className="confirm modal-xl video-modal"
      onCancel={handleCancel}
      onClick={(event) => {
        if (!running) handleBackdropClick(event);
      }}
    >
      <div className="modal-head">
        <div>
          <h2>رفع مجموعة فيديوهات دفعة واحدة</h2>
          <p className="inline-help">
            اسحب حتى {MAX_BATCH_FILES} ملف فيديو (MP4) معاً؛ يُقرأ كل فيديو
            وتُلتقط صورته المصغّرة ويُقترح عنوانه تلقائياً، ثم يُرفع بالتتابع.
          </p>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="إغلاق نافذة الرفع الجماعي"
          disabled={running}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>

      <ErrorNotice error={error} />

      <div className="video-upload-form">
        <div
          className={'video-dropzone' + (dragActive ? ' is-drag' : '')}
          onDragOver={(event) => {
            event.preventDefault();
            if (!running) setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragActive(false);
            if (!running) addFiles(event.dataTransfer.files);
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="video/mp4,.mp4"
            hidden
            disabled={running}
            onChange={(event) => {
              addFiles(event.target.files);
              event.target.value = '';
            }}
          />
          <button
            type="button"
            className="video-dropzone-trigger"
            disabled={running}
            onClick={() => fileInputRef.current?.click()}
          >
            <FolderUp size={24} aria-hidden="true" />
            <strong>
              {items.length > 0
                ? `إضافة المزيد من ملفات MP4 (${items.length} / ${MAX_BATCH_FILES})`
                : 'اسحب ملفات الفيديوهات هنا أو اضغط لاختيار عدة ملفات'}
            </strong>
            <span>
              MP4 فقط · حتى 50 ميجابايت لكل فيديو · يُنصح بـ 10–30 ثانية
            </span>
          </button>
        </div>

        {items.length > 0 && (
          <>
            <details className="advanced-box batch-shared-box">
              <summary>
                تطبيق عضلات وأجهزة مشتركة على جميع الفيديوهات الجاهزة (اختياري)
              </summary>
              <div className="batch-shared-body">
                <TagChoiceGroup
                  legend="المجموعات العضلية المشتركة"
                  options={MUSCLE_GROUP_OPTIONS}
                  selected={sharedMuscles}
                  onChange={setSharedMuscles}
                />
                <TagChoiceGroup
                  legend="أجهزة الجيم المشتركة"
                  options={GYM_EQUIPMENT_OPTIONS}
                  selected={sharedEquipment}
                  onChange={setSharedEquipment}
                />
                <div className="actions">
                  <button
                    type="button"
                    className="button secondary compact"
                    disabled={running || readyCount === 0}
                    onClick={applySharedTagsToAll}
                  >
                    تطبيق على {readyCount} فيديو جاهز
                  </button>
                </div>
              </div>
            </details>

            <div className="batch-summary-bar">
              <span>
                إجمالي القائمة:{' '}
                <strong className="numeric">{items.length}</strong> · تم رفعها:{' '}
                <strong className="numeric">{doneCount}</strong> · متبقي للرفع:{' '}
                <strong className="numeric">{readyCount}</strong>
              </span>
            </div>

            <div className="batch-video-list">
              {items.map((entry) => {
                const locked =
                  running ||
                  entry.status === 'done' ||
                  entry.status === 'invalid';
                const exceedsDuration =
                  entry.durationSeconds !== null &&
                  entry.durationSeconds > RECOMMENDED_MAX_DURATION_SECONDS;
                return (
                  <div
                    key={entry.key}
                    className={`batch-video-item is-${entry.status}`}
                  >
                    <div className="batch-video-thumb">
                      {entry.thumbUrl ? (
                        <img src={entry.thumbUrl} alt={entry.title} />
                      ) : (
                        <div className="video-thumb-placeholder">
                          <Film size={20} aria-hidden="true" />
                        </div>
                      )}
                      {entry.durationSeconds ? (
                        <span className="video-duration-badge">
                          {formatDuration(entry.durationSeconds)}
                        </span>
                      ) : null}
                    </div>

                    <div className="batch-video-fields">
                      <div className="batch-video-top">
                        <input
                          type="text"
                          maxLength="160"
                          placeholder="عنوان الفيديو"
                          disabled={locked}
                          value={entry.title}
                          onChange={(event) =>
                            updateItem(entry.key, { title: event.target.value })
                          }
                        />
                        <div className="batch-video-status">
                          {entry.status === 'done' ? (
                            <span className="batch-pill is-done">
                              <CheckCircle2 size={14} aria-hidden="true" />
                              تم الرفع
                            </span>
                          ) : entry.status === 'uploading' ? (
                            <span className="batch-pill is-uploading">
                              {entry.stage === 'upload'
                                ? `جارٍ الرفع ${entry.progress}%`
                                : entry.stage === 'thumbnail'
                                  ? 'رفع الصورة…'
                                  : 'اعتماد…'}
                            </span>
                          ) : entry.status === 'error' ||
                            entry.status === 'invalid' ? (
                            <span className="batch-pill is-error">
                              {entry.errorMessage || 'تعذر الرفع'}
                            </span>
                          ) : entry.inspecting ? (
                            <span className="batch-pill">قراءة الملف…</span>
                          ) : (
                            <span className="batch-pill">جاهز</span>
                          )}
                          {!running && entry.status !== 'done' && (
                            <button
                              type="button"
                              className="icon-button"
                              aria-label={`إزالة ${entry.title}`}
                              onClick={() => removeItem(entry.key)}
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="batch-video-meta">
                        <span dir="ltr">{formatBytes(entry.file.size)}</span>
                        {entry.width && entry.height && (
                          <span dir="ltr">
                            {entry.width}×{entry.height}
                          </span>
                        )}
                        {exceedsDuration && (
                          <span className="batch-warn-tag">
                            <AlertTriangle size={12} aria-hidden="true" />
                            أطول من 30 ثانية
                          </span>
                        )}
                      </div>

                      {entry.status !== 'invalid' && (
                        <input
                          type="text"
                          maxLength="2000"
                          placeholder="وصف مختصر (اختياري)…"
                          disabled={locked}
                          value={entry.description}
                          onChange={(event) =>
                            updateItem(entry.key, {
                              description: event.target.value,
                            })
                          }
                        />
                      )}

                      {entry.status !== 'invalid' && (
                        <details className="batch-tags-details">
                          <summary>
                            العضلات والأجهزة (
                            {entry.muscleGroups.length + entry.equipment.length}{' '}
                            محدد)
                          </summary>
                          <fieldset className="unframed" disabled={locked}>
                            <div className="batch-tags-body">
                              <TagChoiceGroup
                                legend="العضلات"
                                options={MUSCLE_GROUP_OPTIONS}
                                selected={entry.muscleGroups}
                                onChange={(muscleGroups) =>
                                  updateItem(entry.key, { muscleGroups })
                                }
                              />
                              <TagChoiceGroup
                                legend="أجهزة الجيم"
                                options={GYM_EQUIPMENT_OPTIONS}
                                selected={entry.equipment}
                                onChange={(equipment) =>
                                  updateItem(entry.key, { equipment })
                                }
                              />
                            </div>
                          </fieldset>
                        </details>
                      )}

                      {entry.status === 'uploading' && (
                        <div className="video-progress-track">
                          <div
                            className="video-progress-fill"
                            style={{
                              width:
                                entry.stage === 'upload'
                                  ? `${entry.progress}%`
                                  : entry.stage === 'finalize'
                                    ? '96%'
                                    : '20%',
                            }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        <div className="actions">
          <button
            type="button"
            className="button secondary"
            disabled={running}
            onClick={onClose}
          >
            {doneCount > 0 && readyCount === 0 ? 'إغلاق' : 'إلغاء'}
          </button>
          <button
            type="button"
            className="button primary"
            disabled={running || inspectingAny || readyCount === 0}
            onClick={startBatchUpload}
          >
            <Upload size={16} aria-hidden="true" />
            <span>
              {running
                ? `جارٍ الرفع (${doneCount} / ${items.length})…`
                : `بدء رفع ${readyCount} فيديو`}
            </span>
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}

export function VideoPickerModal({
  api,
  selectedId,
  exerciseMuscles = [],
  exerciseEquipment = [],
  onSelect,
  onClose,
}) {
  const { ref, handleCancel, handleBackdropClick } =
    useDialogLifecycle(onClose);
  const [videos, setVideos] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [muscleFilter, setMuscleFilter] = useState('');
  const [equipmentFilter, setEquipmentFilter] = useState('');
  const [matchingOnly, setMatchingOnly] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [previewVideo, setPreviewVideo] = useState(null);

  const hasExerciseContext =
    exerciseMuscles.length > 0 || exerciseEquipment.length > 0;

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const pickerSeqRef = useRef(0);
  const [fetchedCount, setFetchedCount] = useState(0);
  const load = useCallback(
    async ({ offset = 0, append = false } = {}) => {
      const seq = ++pickerSeqRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await fetchPage(api, '/admin/media', {
          limit: PICKER_PAGE_SIZE,
          offset,
          search,
          extra: {
            kind: 'video',
            includeArchived: 'false',
            paginated: 'true',
            ...(muscleFilter ? { muscleGroup: muscleFilter } : {}),
            ...(equipmentFilter ? { equipment: equipmentFilter } : {}),
          },
        });
        if (pickerSeqRef.current !== seq) return;
        const ready = res.items.filter((item) => item.status === 'READY');
        setTotal(res.total);
        setFetchedCount(offset + res.items.length);
        setVideos((prev) => {
          if (!append) return ready;
          const seen = new Set(prev.map((item) => item.id));
          return [...prev, ...ready.filter((item) => !seen.has(item.id))];
        });
      } catch (reason) {
        if (pickerSeqRef.current !== seq) return;
        setError(reason);
      } finally {
        if (pickerSeqRef.current === seq) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [api, search, muscleFilter, equipmentFilter],
  );

  useEffect(() => {
    void load({ offset: 0, append: false });
  }, [load]);

  const rankedVideos = useMemo(() => {
    const scored = videos.map((video) => ({
      video,
      score: computeVideoMatchScore(video, exerciseMuscles, exerciseEquipment),
    }));
    if (hasExerciseContext) {
      scored.sort((a, b) => b.score - a.score);
    }
    if (matchingOnly && hasExerciseContext) {
      return scored.filter((entry) => entry.score > 0);
    }
    return scored;
  }, [
    videos,
    exerciseMuscles,
    exerciseEquipment,
    hasExerciseContext,
    matchingOnly,
  ]);

  const matchedCount = useMemo(
    () =>
      videos.filter(
        (video) =>
          computeVideoMatchScore(video, exerciseMuscles, exerciseEquipment) > 0,
      ).length,
    [videos, exerciseMuscles, exerciseEquipment],
  );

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
        {hasExerciseContext && matchedCount > 0 && (
          <button
            type="button"
            className={
              'button compact ' + (matchingOnly ? 'primary' : 'secondary')
            }
            aria-pressed={matchingOnly}
            onClick={() => setMatchingOnly((prev) => !prev)}
          >
            <Sparkles size={14} aria-hidden="true" />
            <span>مطابق للتمرين فقط ({matchedCount})</span>
          </button>
        )}
      </div>

      <ErrorNotice
        error={error}
        onRetry={() => load({ offset: 0, append: false })}
      />

      {loading ? (
        <div className="loading-list" role="status">
          <span className="spinner" /> جارٍ تحميل مكتبة الفيديوهات…
        </div>
      ) : rankedVideos.length === 0 ? (
        <div className="empty-state video-empty">
          <Film size={32} aria-hidden="true" />
          <p>لا توجد فيديوهات مطابقة حالياً في المكتبة.</p>
          <div className="actions">
            {matchingOnly && (
              <button
                type="button"
                className="button secondary compact"
                onClick={() => setMatchingOnly(false)}
              >
                عرض جميع الفيديوهات
              </button>
            )}
            <button
              type="button"
              className="button primary compact"
              onClick={() => setUploadOpen(true)}
            >
              <Plus size={15} aria-hidden="true" />
              <span>رفع فيديو للمكتبة</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="video-picker-grid">
            {rankedVideos.map(({ video, score }) => {
              const isSelected = video.id === selectedId;
              const isSuggested = hasExerciseContext && score > 0;
              return (
                <article
                  key={video.id}
                  className={
                    'video-card is-picker' +
                    (isSelected ? ' is-selected' : '') +
                    (isSuggested ? ' is-suggested' : '')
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
                    {isSelected ? (
                      <span className="video-selected-badge">
                        <Check size={13} aria-hidden="true" /> مُختار
                      </span>
                    ) : isSuggested ? (
                      <span className="video-match-badge">
                        <Sparkles size={12} aria-hidden="true" /> مطابق للتمرين
                      </span>
                    ) : null}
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
                        'button compact ' +
                        (isSelected ? 'secondary' : 'primary')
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
          {fetchedCount < total && (
            <div className="video-picker-more">
              <button
                type="button"
                className="button secondary compact"
                disabled={loadingMore}
                onClick={() =>
                  void load({ offset: fetchedCount, append: true })
                }
              >
                {loadingMore
                  ? 'جارٍ تحميل المزيد…'
                  : `عرض المزيد (${videos.length} جاهز)`}
              </button>
            </div>
          )}
        </>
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
  const [total, setTotal] = useState(0);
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
  const [batchUploadOpen, setBatchUploadOpen] = useState(false);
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

  const videosReqSeqRef = useRef(0);
  const loadVideosRef = useRef(null);
  const loadVideos = useCallback(
    async ({ silent = false, pageOverride } = {}) => {
      const seq = ++videosReqSeqRef.current;
      const targetPage = pageOverride ?? page;
      if (silent) setFetching(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await fetchPage(api, '/admin/media', {
          limit: VIDEOS_PAGE_SIZE,
          offset: targetPage * VIDEOS_PAGE_SIZE,
          search,
          extra: {
            kind: 'video',
            includeArchived: 'false',
            paginated: 'true',
            ...(muscleFilter ? { muscleGroup: muscleFilter } : {}),
            ...(equipmentFilter ? { equipment: equipmentFilter } : {}),
          },
        });
        if (videosReqSeqRef.current !== seq) return;
        setVideos(res.items);
        setTotal(res.total);
      } catch (reason) {
        if (videosReqSeqRef.current !== seq) return;
        setError(reason);
      } finally {
        if (videosReqSeqRef.current === seq) {
          setLoading(false);
          setFetching(false);
        }
      }
    },
    [api, page, search, muscleFilter, equipmentFilter],
  );
  loadVideosRef.current = loadVideos;

  useEffect(() => {
    void loadVideos();
  }, [loadVideos]);

  useEffect(() => {
    if (realtimeTick > 0) void loadVideosRef.current?.({ silent: true });
  }, [realtimeTick]);

  const hasFilters = Boolean(search || muscleFilter || equipmentFilter);

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setError(null);
    setNotice('');
    try {
      await api(`/admin/media/${deleteTarget.id}`, {
        method: 'DELETE',
        body: {},
      });
      const wasLastOnPage = videos.length === 1 && page > 0;
      setDeleteTarget(null);
      setNotice('تم حذف الفيديو من المكتبة بنجاح.');
      if (wasLastOnPage) {
        setPage((prev) => Math.max(0, prev - 1));
      } else {
        await loadVideos({ silent: true });
      }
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
            ارفع الفيديوهات التوضيحية للتمارين (MP4 حتى 50 ميجابايت) بشكل فردي
            أو جماعي، مع العنوان والوصف والعضلات والأجهزة والصورة المصغّرة، ثم
            اخترها مباشرة أثناء إنشاء أو تعديل أي تمرين.
          </p>
        </div>
        <div className="actions">
          <button
            type="button"
            className="button secondary"
            onClick={() => setBatchUploadOpen(true)}
          >
            <FolderUp size={17} aria-hidden="true" />
            <span>رفع مجموعة فيديوهات</span>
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
          إجمالي الفيديوهات: <strong>{total}</strong>
        </div>
      </div>

      {loading ? (
        <div className="loading-list" role="status">
          <span className="spinner" /> جارٍ تحميل مكتبة الفيديوهات…
        </div>
      ) : !error && videos.length === 0 ? (
        <div className="empty-state video-empty">
          <Film size={36} aria-hidden="true" />
          <h3>
            {page > 0 && total > 0
              ? 'لا توجد فيديوهات في هذه الصفحة'
              : hasFilters
                ? 'لا توجد فيديوهات مطابقة لنتائج البحث'
                : 'مكتبة الفيديوهات فارغة حالياً'}
          </h3>
          <p>
            {page > 0 && total > 0
              ? 'تغيّر عدد النتائج المعروضة. يمكنك العودة إلى الصفحة الأولى.'
              : hasFilters
                ? 'جرّب تعديل كلمات البحث أو إزالة فلاتر العضلات والأجهزة.'
                : 'ابدأ برفع مقاطع قصيرة (10–30 ثانية) توضّح الأداء الصحيح لتمارين الجيم.'}
          </p>
          {page > 0 && total > 0 ? (
            <button
              type="button"
              className="button secondary"
              onClick={() => setPage(0)}
            >
              العودة للصفحة الأولى
            </button>
          ) : (
            !hasFilters && (
              <div className="actions">
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => setBatchUploadOpen(true)}
                >
                  <FolderUp size={17} aria-hidden="true" />
                  <span>رفع مجموعة فيديوهات</span>
                </button>
                <button
                  type="button"
                  className="button primary"
                  onClick={() => setUploadModalVideo(null)}
                >
                  <Upload size={17} aria-hidden="true" />
                  <span>رفع أول فيديو للمكتبة</span>
                </button>
              </div>
            )
          )}
        </div>
      ) : (
        <>
          <div className="video-grid">
            {videos.map((video) => {
              const inUse = Number(video.usage_count || 0) > 0;
              const linkedNames = formatLinkedExercises(
                video.used_by_exercises,
              );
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
                      <span
                        className="video-usage-label"
                        title={linkedNames || undefined}
                      >
                        {linkedNames
                          ? `مرتبط بـ: ${linkedNames}`
                          : inUse
                            ? `مرتبط بـ ${video.usage_count} عنصر`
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
                          ? `لا يمكن حذف الفيديو لأنه مرتبط بـ ${linkedNames || 'تمارين حالية'}`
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

          {total > VIDEOS_PAGE_SIZE && (
            <PaginationBar
              page={page}
              pageSize={VIDEOS_PAGE_SIZE}
              total={total}
              visibleCount={videos.length}
              disabled={fetching}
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

      {batchUploadOpen && (
        <VideoBatchUploadModal
          api={api}
          onClose={() => setBatchUploadOpen(false)}
          onCompleted={(count) => {
            setNotice(`تم رفع ${count} فيديو بنجاح إلى مكتبة الفيديوهات.`);
            if (page !== 0) setPage(0);
            else void loadVideos({ silent: true, pageOverride: 0 });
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
          busy={deleting}
          onCancel={() => {
            if (!deleting) setDeleteTarget(null);
          }}
          onConfirm={confirmDelete}
        >
          سيُزال الفيديو «{deleteTarget.title || deleteTarget.id.slice(0, 8)}»
          من مكتبة الفيديوهات المتاحة للربط بالتمارين.
        </ConfirmDialog>
      )}
    </section>
  );
}

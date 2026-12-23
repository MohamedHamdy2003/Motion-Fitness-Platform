import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ArrowUpCircle, Link2, X } from 'lucide-react';
import { Status } from './ui';

const REF_KIND_LABEL = {
  'food-section': 'قسم التبادل',
  meal: 'الوجبة',
  program: 'البرنامج',
  exercise: 'التمرين',
  food: 'الطعام',
};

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

export function formatIsoDayAr(isoDate) {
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

export function formatRemainingDaysAr(days) {
  const n = Number(days);
  if (!Number.isFinite(n) || n <= 0) return 'اليوم';
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان';
  if (n <= 10) return `${n} أيام`;
  return `${n} يوماً`;
}

export function formatActiveTraineesAr(count) {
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

export function formatOldVersionsAr(count) {
  const n = Number(count);
  if (n === 1) return 'إصدار قديم واحد';
  if (n === 2) return 'إصداران قديمان';
  if (n <= 10) return `${n} إصدارات قديمة`;
  return `${n} إصداراً قديماً`;
}

export function VersionCell({ item }) {
  const superseded = Number(item?.superseded_version_count || 0);
  const supersededActive = Number(item?.superseded_active_enrollments || 0);
  const autoCleanupDate = item?.superseded_auto_cleanup_on || null;
  const outdated = Number(item?.outdated_ref_count || 0);
  return (
    <div className="version-cell">
      <span className="version-num">v{item?.version ?? 1}</span>
      {superseded > 0 && supersededActive > 0 && autoCleanupDate ? (
        <span
          className="version-chip is-old"
          title={`يوجد ${formatActiveTraineesAr(supersededActive)} على إصدار سابق — سيُزال تلقائياً في الخلفية بتاريخ ${formatIsoDayAr(autoCleanupDate)}`}
        >
          سابق ({supersededActive}) · يُحذف {formatIsoDayAr(autoCleanupDate)}
        </span>
      ) : (
        superseded > 0 && (
          <span
            className="version-chip is-old"
            title={`يوجد ${formatOldVersionsAr(superseded)} قيد التنظيف التلقائي أو المراجعة`}
          >
            {superseded} قديم
          </span>
        )
      )}
      {outdated > 0 && (
        <span
          className="version-chip is-update"
          title={`يستخدم ${outdated} عنصر صدرت له إصدارات أحدث`}
        >
          تحديث متاح ({outdated})
        </span>
      )}
    </div>
  );
}

function formatBareEntity(label) {
  const clean = String(label || 'عنصر').trim();
  if (clean.startsWith('الـ')) return clean.slice(3).trim();
  if (clean.startsWith('ال') && clean.length > 3) return clean.slice(2).trim();
  return clean;
}

function formatDefiniteEntity(label) {
  const clean = String(label || 'العنصر').trim();
  if (clean.startsWith('الـ')) return `ال${clean.slice(3).trim()}`;
  if (clean.startsWith('ال')) return clean;
  return `ال${clean}`;
}

function formatRefCountAr(count) {
  const n = Number(count);
  if (n === 1) return 'عنصر واحد';
  if (n === 2) return 'عنصرين';
  if (n <= 10) return `${n} عناصر`;
  return `${n} عنصراً`;
}

export function OutdatedReferencesBanner({ items }) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const needsSectionFirst = items.some((ref) =>
    Boolean(ref.requiresSectionUpdate),
  );
  const hasDirectUpgrades = items.some((ref) => !ref.requiresSectionUpdate);
  return (
    <div className="outdated-refs-banner" role="status">
      <ArrowUpCircle size={17} aria-hidden="true" />
      <div className="outdated-refs-body">
        <strong>
          يتوفر إصدار أحدث لـ {formatRefCountAr(items.length)} هنا
        </strong>
        <p>
          النسخ القديمة تبقى محمية للمتدربين الحاليين.{' '}
          {needsSectionFirst && !hasDirectUpgrades
            ? 'لتحديث هذه الأطعمة داخل الوجبة، حدّث وانشر «قسم التبادل الغذائي» الخاص بها أولاً ثم أعد اختيارها هنا:'
            : needsSectionFirst
              ? 'يمكنك تحديث الأقسام أدناه مباشرةً، أما الأطعمة المعلّمة فتتطلب تحديث قسم التبادل الغذائي الخاص بها أولاً:'
              : 'يمكنك تحديث الاختيارات أدناه لحفظ إصدار جديد ثم حذف الإصدارات القديمة بعد انتهاء استخدامها:'}
        </p>
        <div className="outdated-refs-list">
          {items.map((ref) => (
            <span
              key={`${ref.kind}-${ref.id}-${ref.currentVersion}`}
              className="outdated-ref-chip"
            >
              {REF_KIND_LABEL[ref.kind] || ref.kind}: {ref.title}{' '}
              <bdi dir="ltr">
                (v{ref.currentVersion} → v{ref.latestVersion})
              </bdi>
              {ref.requiresSectionUpdate ? ' — حدّث قسم التبادل أولاً' : ''}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function VersionDeleteDialog({
  entityLabel = 'العنصر',
  archived = false,
  currentVersionId,
  versions = [],
  busy = false,
  busyAction = null,
  onCancel,
  onArchive,
  onConfirmVersion,
}) {
  const dialogRef = useRef(null);
  const definiteLabel = formatDefiniteEntity(entityLabel);
  const bareLabel = formatBareEntity(entityLabel);
  const isArchiving = busy && busyAction === 'archive';
  const isDeleting = busy && busyAction !== 'archive';

  const isLockedEntry = (entry) => {
    if (typeof entry.can_delete === 'boolean') return !entry.can_delete;
    return (
      Boolean(entry.requires_archive) ||
      Number(entry.active_enrollment_count || 0) > 0 ||
      Number(entry.referenced_by_count || 0) > 0
    );
  };

  const deletable = versions.filter((entry) => !isLockedEntry(entry));
  const deletableKey = deletable.map((entry) => entry.id).join(',');
  const needsArchiveCount = versions.filter((entry) =>
    Boolean(entry.requires_archive),
  ).length;
  const activeBlockedCount = versions.filter(
    (entry) => Number(entry.active_enrollment_count || 0) > 0,
  ).length;
  const bothBlockedCount = versions.filter(
    (entry) =>
      Number(entry.active_enrollment_count || 0) > 0 &&
      Number(entry.referenced_by_count || 0) > 0,
  ).length;
  const refBlockedCount = versions.filter(
    (entry) =>
      Number(entry.active_enrollment_count || 0) === 0 &&
      Number(entry.referenced_by_count || 0) > 0,
  ).length;

  const defaultTarget =
    deletable.length > 0 ? deletable[deletable.length - 1].id : '';
  const [selectedId, setSelectedId] = useState(defaultTarget);

  useEffect(() => {
    const allowedIds = new Set(deletableKey ? deletableKey.split(',') : []);
    setSelectedId((current) =>
      allowedIds.has(current) ? current : defaultTarget,
    );
  }, [archived, defaultTarget, deletableKey]);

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
              ? `حذف ${definiteLabel}؟`
              : `إدارة وحذف إصدارات ${definiteLabel}`}
          </h2>
          <p>
            {!archived && needsArchiveCount > 0 && isOnlyVersion
              ? `يجب أرشفة ${definiteLabel} المنشور أولاً قبل حذف إصداره النشط.`
              : isOnlyVersion
                ? `يحتوي ${definiteLabel} على إصدار واحد فقط.`
                : !onArchive && needsArchiveCount === 0
                  ? 'يمكنك حذف أي إصدار غير مرتبط بعناصر أو متدربين نشطين مباشرةً.'
                  : 'يمكنك حذف الإصدارات القديمة غير المستخدمة مباشرةً مع الإبقاء على الإصدار النشط للمتدربين.'}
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
        aria-label={`إصدارات ${definiteLabel}`}
      >
        {versions.map((entry) => {
          const totalEnrollments = Number(entry.enrollment_count || 0);
          const activeEnrollments = Number(entry.active_enrollment_count || 0);
          const refs = Array.isArray(entry.referenced_by)
            ? entry.referenced_by
            : [];
          const refCount = Number(entry.referenced_by_count ?? refs.length);
          const requiresArchive = Boolean(entry.requires_archive);
          const locked = isLockedEntry(entry);
          const checked = !locked && selectedId === entry.id;
          const dateLabel = formatVersionDate(entry.created_at);
          const titleLabel = entry.title || entry.content?.title || '';
          const endDateLabel = formatIsoDayAr(entry.latest_enrollment_ends_on);
          const unlockDateLabel = formatIsoDayAr(entry.earliest_deletable_on);
          const daysRemaining =
            entry.days_remaining === null || entry.days_remaining === undefined
              ? null
              : Number(entry.days_remaining);
          const isSoft = entry.deletion_mode === 'SOFT';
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
                name="delete-entity-version"
                value={entry.id}
                disabled={locked || busy}
                checked={checked}
                onChange={() => setSelectedId(entry.id)}
              />
              <div className="version-delete-body">
                <div className="version-delete-head">
                  <strong>الإصدار {entry.version}</strong>
                  <Status value={entry.status} />
                  {entry.is_live_published && (
                    <span className="version-lock-pill is-live">
                      الأحدث (النشط)
                    </span>
                  )}
                  {entry.is_superseded && (
                    <span className="version-lock-pill is-old">إصدار قديم</span>
                  )}
                  {entry.id === currentVersionId &&
                    !entry.is_live_published && (
                      <span className="version">المعروض حالياً</span>
                    )}
                  {requiresArchive && (
                    <span className="version-lock-pill is-archive">
                      يتطلب الأرشفة أولاً
                    </span>
                  )}
                </div>
                <div className="version-delete-meta">
                  {titleLabel && <span>{titleLabel}</span>}
                  {dateLabel && <span>{dateLabel}</span>}
                  {activeEnrollments > 0 ? (
                    <span>
                      {formatActiveTraineesAr(activeEnrollments)}
                      {refCount > 0
                        ? ` · ومرتبط بـ ${formatRefCountAr(refCount)}`
                        : ''}
                    </span>
                  ) : refCount > 0 ? (
                    <span>
                      مرتبط بـ {formatRefCountAr(refCount)} (لا يوجد متدربون
                      نشطون)
                    </span>
                  ) : isSoft ? (
                    <span>
                      {totalEnrollments > 0
                        ? `انتهت جميع التسجيلات (${formatTotalTraineesAr(totalEnrollments)}) — إزالة آمنة مع حفظ السجل`
                        : 'مرتبط بسجل سابق — إزالة آمنة من اللوحة'}
                    </span>
                  ) : (
                    <span className="version-ready-text">
                      غير مستخدم — قابل للحذف النهائي من قاعدة البيانات
                    </span>
                  )}
                </div>

                {refCount > 0 && (
                  <div className="version-delete-refs" role="note">
                    <Link2 size={14} aria-hidden="true" />
                    <span>
                      <strong>مستخدم في:</strong>{' '}
                      {refs
                        .map(
                          (ref) =>
                            `${REF_KIND_LABEL[ref.kind] || ref.kind} «${ref.title}» (v${ref.version})`,
                        )
                        .join('، ')}
                      {refCount > refs.length
                        ? `، و${refCount - refs.length} أخرى`
                        : ''}
                      {
                        ' — حدّثها للإصدار الأحدث أو احذف إصداراتها القديمة قبل الحذف.'
                      }
                    </span>
                  </div>
                )}

                {activeEnrollments > 0 && (
                  <div className="version-delete-countdown" role="note">
                    <AlertTriangle size={14} aria-hidden="true" />
                    <span>
                      {endDateLabel && daysRemaining !== null
                        ? daysRemaining <= 1
                          ? `ينتهي تسجيل أحدث متدرب اليوم (${endDateLabel})${unlockDateLabel ? (entry.is_superseded ? ` — سيُزال هذا الإصدار تلقائياً في الخلفية بتاريخ ${unlockDateLabel}` : ` — يُتاح فك القيد بدءاً من ${unlockDateLabel}`) : ''}.`
                          : `متبقٍّ ${formatRemainingDaysAr(daysRemaining)} حتى ينتهي تسجيل أحدث متدرب (${endDateLabel})${unlockDateLabel ? (entry.is_superseded ? ` — سيُزال هذا الإصدار تلقائياً في الخلفية بتاريخ ${unlockDateLabel}` : ` — يُتاح فك القيد في ${unlockDateLabel}`) : ''}.`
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
          ? !archived && needsArchiveCount > 0
            ? `أرشف ${definiteLabel} أولاً لإيقاف استخدامه في العناصر الجديدة، ثم يمكنك حذفه مباشرةً إذا لم يكن مرتبطاً بعناصر أو متدربين نشطين.`
            : bothBlockedCount > 0
              ? 'لا يمكن الحذف حالياً لوجود متدربين نشطين وعناصر مرتبطة بهذا الإصدار. سيتاح الحذف بعد انتهاء تسجيل أحدث متدرب وتحديث أو حذف العناصر المرتبطة أعلاه.'
              : activeBlockedCount > 0
                ? 'لا يمكن الحذف حالياً لوجود متدربين نشطين يستخدمون هذا الإصدار. سيتاح الحذف فور انتهاء تسجيل أحدث متدرب في التاريخ الموضح أعلاه.'
                : refBlockedCount > 0
                  ? 'لا يوجد متدربون نشطون، لكن الإصدار ما زال مرتبطاً بعناصر غير محذوفة. حدّث تلك العناصر للإصدار الأحدث أو احذف إصداراتها القديمة ثم أعد المحاولة.'
                  : 'لا توجد إصدارات قابلة للحذف حالياً.'
          : selectedIsSoft
            ? isOnlyVersion
              ? `انتهت جميع التسجيلات المرتبطة بهذا (${bareLabel}). عند التأكيد سيُزال ويختفي من لوحة التحكم تماماً مع الاحتفاظ بالسجل التاريخي للمتدربين السابقين.`
              : 'انتهت جميع التسجيلات المرتبطة بهذا الإصدار. عند التأكيد سيُزال ويختفي من اللوحة مع حفظ السجل التاريخي وبقاء باقي الإصدارات.'
            : isOnlyVersion
              ? `تنبيه: هذا هو الإصدار الوحيد وغير مرتبط بأي عنصر أو متدرب، وحذفه سيزيل ${definiteLabel} نهائياً من قاعدة البيانات ولا يمكن التراجع عنه.`
              : 'تنبيه: سيُحذف الإصدار المحدد نهائياً من قاعدة البيانات ولا يمكن التراجع عنه، بينما تبقى باقي الإصدارات محفوظة.'}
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
        {!archived && needsArchiveCount > 0 && onArchive && (
          <button
            type="button"
            className={
              deletable.length === 0 ? 'button primary' : 'button secondary'
            }
            disabled={busy}
            onClick={onArchive}
          >
            {isArchiving ? 'جارٍ الأرشفة…' : `أرشفة ${definiteLabel} أولاً`}
          </button>
        )}
        {deletable.length > 0 && (
          <button
            type="button"
            className="button danger"
            disabled={busy || !selectedVersion}
            onClick={() => onConfirmVersion(selectedVersion.id)}
          >
            {isDeleting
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

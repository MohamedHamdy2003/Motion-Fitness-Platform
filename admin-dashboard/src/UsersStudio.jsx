import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  CheckCircle2,
  Layers3,
  PauseCircle,
  PlayCircle,
  Search,
  Target,
  Trash2,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import { fetchPage } from './api';
import { readableCode } from './program';
import {
  ConfirmDialog,
  ErrorNotice,
  Notice,
  PaginationBar,
  Status,
} from './ui';
import './analytics.css';

const PAGE_SIZE = 10;

const RANGE_OPTIONS = [
  { days: 7, label: '7 أيام' },
  { days: 30, label: '30 يوماً' },
  { days: 90, label: '90 يوماً' },
];

function formatNumber(val) {
  return new Intl.NumberFormat('en-US').format(Number(val) || 0);
}

function pctOf(part, whole) {
  const w = Number(whole) || 0;
  if (w <= 0) return 0;
  return Math.min(100, Math.round(((Number(part) || 0) / w) * 100));
}

function statusMeta(status) {
  if (status === 'ACTIVE') return { tone: 'PUBLISHED', label: 'نشط' };
  if (status === 'SUSPENDED') return { tone: 'DRAFT', label: 'موقوف' };
  return { tone: 'ARCHIVED', label: 'قيد الحذف' };
}

export function UsersStudio({ api, onNavigate, realtimeTick = 0 }) {
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [days, setDays] = useState(30);
  const [summary, setSummary] = useState({
    total: 0,
    active: 0,
    suspended: 0,
    onboarded: 0,
  });
  const [analytics, setAnalytics] = useState({
    periodDays: 30,
    verified: 0,
    newSignups: 0,
    activeEnrollments: 0,
    publishedPrograms: 0,
    pushEnabledUsers: 0,
    engagedUsers: 0,
    completedWorkouts: 0,
    completedMeals: 0,
    checkIns: 0,
    byGoal: [],
    byLevel: [],
    topPrograms: [],
  });
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [reload, setReload] = useState(0);
  const hasLoadedRef = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 240);
    return () => clearTimeout(timer);
  }, [search]);

  const loadUsers = useCallback(
    async (signal) => {
      if (hasLoadedRef.current) setFetching(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await fetchPage(api, '/admin/users', {
          limit: PAGE_SIZE,
          offset: page * PAGE_SIZE,
          search: debouncedSearch,
          status: statusFilter || undefined,
          extra: { days },
          signal,
        });
        hasLoadedRef.current = true;
        setUsers(res.items || []);
        setTotal(res.total ?? 0);
        if (res.summary) setSummary(res.summary);
        if (res.analytics) setAnalytics(res.analytics);
      } catch (reason) {
        if (reason?.name === 'AbortError') return;
        setError(reason);
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
          setFetching(false);
        }
      }
    },
    [api, page, debouncedSearch, statusFilter, days],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadUsers(controller.signal);
    return () => controller.abort();
  }, [loadUsers, reload, realtimeTick]);

  async function toggleStatus(user) {
    const nextStatus = user.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    setBusyId(user.id);
    setError(null);
    setNotice('');
    try {
      await api(`/admin/users/${user.id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setNotice(
        nextStatus === 'SUSPENDED'
          ? `تم إيقاف حساب ${user.email || user.name || 'المتدرب'} وسحب جلساته النشطة.`
          : `تمت إعادة تفعيل حساب ${user.email || user.name || 'المتدرب'} بنجاح.`,
      );
      setReload((n) => n + 1);
    } catch (reason) {
      setError(reason);
    } finally {
      setBusyId('');
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setBusyId(target.id);
    setError(null);
    setNotice('');
    try {
      await api(`/admin/users/${target.id}`, { method: 'DELETE' });
      setNotice(
        `تم حذف حساب ${target.email || target.name || 'المتدرب'} نهائياً.`,
      );
      if (users.length === 1 && page > 0) setPage((p) => p - 1);
      else setReload((n) => n + 1);
    } catch (reason) {
      setError(reason);
    } finally {
      setBusyId('');
    }
  }

  const verifiedPct = pctOf(analytics.verified, summary.total);
  const onboardingPct = pctOf(summary.onboarded, summary.total);
  const enrollmentPct = pctOf(analytics.activeEnrollments, summary.onboarded);
  const engagementPct = pctOf(analytics.engagedUsers, summary.active);
  const pushPct = pctOf(analytics.pushEnabledUsers, summary.active);

  const funnelRows = [
    {
      key: 'total',
      label: 'إجمالي المسجّلين',
      sub: `+${formatNumber(analytics.newSignups)} متدرب جديد خلال آخر ${days} يوماً`,
      value: summary.total,
      pct: summary.total > 0 ? 100 : 0,
    },
    {
      key: 'verified',
      label: 'مفعّلو البريد الإلكتروني',
      sub: `${verifiedPct}% من المسجّلين أكملوا التفعيل`,
      value: analytics.verified,
      pct: verifiedPct,
    },
    {
      key: 'onboarded',
      label: 'مكتملو ملف التعريف (Onboarding)',
      sub: `${onboardingPct}% جاهزون للمطابقة الذكية`,
      value: summary.onboarded,
      pct: onboardingPct,
    },
    {
      key: 'enrolled',
      label: 'مشتركون حالياً في برامج تدريبية',
      sub: `${enrollmentPct}% من مكتملـي التعريف · ${formatNumber(analytics.publishedPrograms)} برنامج منشور`,
      value: analytics.activeEnrollments,
      pct: pctOf(analytics.activeEnrollments, summary.total),
    },
    {
      key: 'engaged',
      label: `متفاعلون فعلياً (${days} يوماً)`,
      sub: `${formatNumber(analytics.completedWorkouts)} تمرين · ${formatNumber(analytics.completedMeals)} وجبة · ${formatNumber(analytics.checkIns)} متابعة وزن`,
      value: analytics.engagedUsers,
      pct: pctOf(analytics.engagedUsers, summary.total),
    },
  ];

  const maxGoalCount = Math.max(
    1,
    ...(analytics.byGoal || []).map((g) => Number(g.count) || 0),
  );
  const maxProgramSubs = Math.max(
    1,
    ...(analytics.topPrograms || []).map(
      (p) => Number(p.activeSubscribers) || 0,
    ),
  );

  return (
    <div className="rst-users-page">
      <header className="rst-hero">
        <div className="rst-hero-brand">
          <h1 className="rst-hero-title">المتدربون والتحليلات</h1>
          <p className="rst-hero-sub">
            تحليلات النمو والتحويل والالتزام بالبرامج، مع إدارة حسابات المتدربين
            المسجّلين (حسابات الإدارة محمية ولا تظهر هنا).
          </p>
        </div>

        <div className="rst-controls">
          <div
            className="rst-seg"
            role="group"
            aria-label="الفترة الزمنية لتحليلات المتدربين"
          >
            {RANGE_OPTIONS.map((option) => (
              <button
                key={option.days}
                type="button"
                className={days === option.days ? 'active' : ''}
                aria-pressed={days === option.days}
                onClick={() => setDays(option.days)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <ErrorNotice error={error} onRetry={() => setReload((n) => n + 1)} />
      <Notice text={notice} />

      <section className="rst-kpi-grid" aria-label="ملخص تحليلات المتدربين">
        <article className="rst-kpi">
          <div className="rst-kpi-top">
            <span className="rst-kpi-label">
              <span className="rst-kpi-ico is-blue" aria-hidden="true">
                <Users size={17} />
              </span>
              إجمالي المتدربين
            </span>
            {analytics.newSignups > 0 && (
              <span className="rst-delta is-good numeric">
                +{formatNumber(analytics.newSignups)} جديد
              </span>
            )}
          </div>
          <div className="rst-kpi-val numeric" dir="ltr">
            {formatNumber(summary.total)}
          </div>
          <div className="rst-kpi-foot numeric">
            مفعّلو البريد: {formatNumber(analytics.verified)} ({verifiedPct}%)
          </div>
        </article>

        <article className="rst-kpi">
          <div className="rst-kpi-top">
            <span className="rst-kpi-label">
              <span className="rst-kpi-ico is-emerald" aria-hidden="true">
                <UserCheck size={17} />
              </span>
              الحسابات النشطة
            </span>
            {summary.suspended > 0 && (
              <span className="rst-delta is-bad numeric">
                {formatNumber(summary.suspended)} موقوف
              </span>
            )}
          </div>
          <div className="rst-kpi-val numeric" dir="ltr">
            {formatNumber(summary.active)}
          </div>
          <div className="rst-kpi-foot numeric">
            {summary.suspended > 0
              ? `${formatNumber(summary.suspended)} حساب موقوف حالياً`
              : 'لا توجد حسابات موقوفة حالياً'}
          </div>
        </article>

        <article className="rst-kpi">
          <div className="rst-kpi-top">
            <span className="rst-kpi-label">
              <span className="rst-kpi-ico is-orange" aria-hidden="true">
                <CheckCircle2 size={17} />
              </span>
              مكتملو ملف التعريف
            </span>
            <span
              className={
                'rst-delta numeric ' +
                (onboardingPct >= 60 ? 'is-good' : 'is-flat')
              }
            >
              {onboardingPct}%
            </span>
          </div>
          <div className="rst-kpi-val numeric" dir="ltr">
            {formatNumber(summary.onboarded)}
          </div>
          <div className="rst-kpi-foot numeric">
            نسبة إكمال Onboarding من إجمالي المسجّلين
          </div>
        </article>

        <button
          type="button"
          className="rst-kpi"
          onClick={() => onNavigate?.({ section: 'programs' })}
        >
          <div className="rst-kpi-top">
            <span className="rst-kpi-label">
              <span className="rst-kpi-ico is-emerald" aria-hidden="true">
                <Layers3 size={17} />
              </span>
              الاشتراكات النشطة بالبرامج
            </span>
            <span className="rst-delta is-good numeric">
              {enrollmentPct}% تحويل
            </span>
          </div>
          <div className="rst-kpi-val numeric" dir="ltr">
            {formatNumber(analytics.activeEnrollments)}
          </div>
          <div className="rst-kpi-foot numeric">
            البرامج التدريبية المنشورة:{' '}
            {formatNumber(analytics.publishedPrograms)} ←
          </div>
        </button>

        <article className="rst-kpi">
          <div className="rst-kpi-top">
            <span className="rst-kpi-label">
              <span className="rst-kpi-ico is-blue" aria-hidden="true">
                <Activity size={17} />
              </span>
              المتدربون المتفاعلون ({days} يوماً)
            </span>
            <span
              className={
                'rst-delta numeric ' +
                (engagementPct >= 40 ? 'is-good' : 'is-flat')
              }
            >
              {engagementPct}%
            </span>
          </div>
          <div className="rst-kpi-val numeric" dir="ltr">
            {formatNumber(analytics.engagedUsers)}
          </div>
          <div className="rst-kpi-foot numeric">
            {formatNumber(analytics.completedWorkouts)} تمرين ·{' '}
            {formatNumber(analytics.completedMeals)} وجبة ·{' '}
            {formatNumber(analytics.checkIns)} متابعة وزن
          </div>
        </article>

        <article className="rst-kpi">
          <div className="rst-kpi-top">
            <span className="rst-kpi-label">
              <span className="rst-kpi-ico is-gold" aria-hidden="true">
                <Bell size={17} />
              </span>
              جاهزية الإشعارات الفورية
            </span>
            <span className="rst-delta is-flat numeric">{pushPct}%</span>
          </div>
          <div className="rst-kpi-val numeric" dir="ltr">
            {formatNumber(analytics.pushEnabledUsers)}
          </div>
          <div className="rst-kpi-foot numeric">
            متدرب لديهم جهاز مسجّل لإشعارات FCM
          </div>
        </article>
      </section>

      <div className="rst-grid-tables">
        <section className="panel rst-card">
          <div className="rst-card-head">
            <div>
              <h2>
                <TrendingUp size={17} className="heading-icon" />
                قمع التحويل والالتزام
              </h2>
              <p className="rst-card-sub">
                تتبع انتقال المتدربين من التسجيل حتى الاشتراك والالتزام الفعلي
              </p>
            </div>
          </div>

          <ol className="rst-rank-list">
            {funnelRows.map((row, idx) => (
              <li key={row.key} className="rst-rank-row">
                <span
                  className={
                    'rst-rank-num numeric' + (idx === 0 ? ' is-top' : '')
                  }
                >
                  {idx + 1}
                </span>
                <div className="rst-rank-main">
                  <span className="rst-rank-title">{row.label}</span>
                  <span className="rst-rank-sub">{row.sub}</span>
                  <div className="rst-share-bar" aria-hidden="true">
                    <span
                      style={{
                        width: `${row.value > 0 ? Math.max(6, row.pct) : 0}%`,
                      }}
                    />
                  </div>
                </div>
                <div className="rst-rank-end numeric" dir="ltr">
                  <strong>{formatNumber(row.value)}</strong>
                  <small>{row.pct}%</small>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="panel rst-card">
          <div className="rst-card-head">
            <div>
              <h2>
                <Target size={17} className="heading-icon" />
                الأهداف التدريبية وأكثر البرامج طلباً
              </h2>
              <p className="rst-card-sub">
                توزيع أهداف المتدربين والبرامج الأعلى اشتراكاً لتوجيه المحتوى
              </p>
            </div>
          </div>

          <div className="rst-split-stack">
            <div>
              <h3 className="rst-subhead">توزيع أهداف المتدربين</h3>
              {(analytics.byGoal || []).length === 0 ? (
                <p className="rst-empty-inline">
                  لا توجد أهداف مسجّلة للمتدربين بعد.
                </p>
              ) : (
                <ol className="rst-rank-list">
                  {analytics.byGoal.map((goal, idx) => {
                    const pct = Math.max(
                      8,
                      Math.round((Number(goal.count) / maxGoalCount) * 100),
                    );
                    return (
                      <li key={goal.code} className="rst-rank-row">
                        <span
                          className={
                            'rst-rank-num numeric' +
                            (idx === 0 ? ' is-top' : '')
                          }
                        >
                          {idx + 1}
                        </span>
                        <div className="rst-rank-main">
                          <span className="rst-rank-title">
                            {readableCode(goal.code)}
                          </span>
                          <div className="rst-share-bar" aria-hidden="true">
                            <span style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                        <div className="rst-rank-end numeric" dir="ltr">
                          <strong>{formatNumber(goal.count)}</strong>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>

            <div>
              <h3 className="rst-subhead">أكثر البرامج اشتراكاً حالياً</h3>
              {(analytics.topPrograms || []).length === 0 ? (
                <p className="rst-empty-inline">
                  لا توجد اشتراكات نشطة في البرامج حتى الآن.
                </p>
              ) : (
                <ol className="rst-rank-list">
                  {analytics.topPrograms.map((prog, idx) => {
                    const pct = Math.max(
                      8,
                      Math.round(
                        (Number(prog.activeSubscribers) / maxProgramSubs) * 100,
                      ),
                    );
                    return (
                      <li key={prog.programId} className="rst-rank-row">
                        <span
                          className={
                            'rst-rank-num numeric' +
                            (idx === 0 ? ' is-top' : '')
                          }
                        >
                          {idx + 1}
                        </span>
                        <div className="rst-rank-main">
                          <span className="rst-rank-title">{prog.title}</span>
                          <div className="rst-share-bar" aria-hidden="true">
                            <span
                              style={{
                                width: `${pct}%`,
                                background: 'var(--chart-accent)',
                              }}
                            />
                          </div>
                        </div>
                        <div className="rst-rank-end numeric" dir="ltr">
                          <strong>
                            {formatNumber(prog.activeSubscribers)}
                          </strong>
                          <small>مشترك</small>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </div>
        </section>
      </div>

      <section className="listing" aria-label="سجل المتدربين">
        <div className="list-controls">
          <div
            className="filter-tabs"
            role="group"
            aria-label="تصفية المتدربين"
          >
            {[
              ['', 'الكل'],
              ['ACTIVE', 'نشط'],
              ['SUSPENDED', 'موقوف'],
              ['DELETION_PENDING', 'قيد الحذف'],
            ].map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={statusFilter === val}
                onClick={() => {
                  setStatusFilter(val);
                  setPage(0);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="search">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              aria-label="بحث في المتدربين"
              placeholder="ابحث بالاسم أو البريد الإلكتروني…"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
            />
          </label>
        </div>

        {loading ? (
          <div className="loading-list" role="status">
            <span className="spinner" /> جارٍ تحميل قائمة المتدربين…
          </div>
        ) : error && users.length === 0 ? null : users.length === 0 ? (
          <div className="empty-state">
            <Users size={24} aria-hidden="true" />
            <h2>
              {page > 0 && total > 0
                ? 'لا يوجد متدربون في هذه الصفحة'
                : 'لا يوجد متدربون مطابقون'}
            </h2>
            <p>
              {page > 0 && total > 0
                ? 'تغيّر عدد النتائج المعروضة. يمكنك العودة إلى الصفحة الأولى.'
                : search || statusFilter
                  ? 'جرّب تعديل كلمة البحث أو تغيير تصفية الحالة.'
                  : 'لم يسجّل أي متدرب في التطبيق بعد.'}
            </p>
            {page > 0 && total > 0 && (
              <button
                type="button"
                className="button secondary"
                onClick={() => setPage(0)}
              >
                العودة للصفحة الأولى
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="table-wrap" data-fetching={fetching || undefined}>
              <table>
                <thead>
                  <tr>
                    <th>المتدرب</th>
                    <th>الحالة</th>
                    <th>الهدف والمستوى</th>
                    <th>البرنامج النشط</th>
                    <th>الالتزام</th>
                    <th>تاريخ التسجيل</th>
                    <th>إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => {
                    const badge = statusMeta(user.status);
                    const isBusy = busyId === user.id;
                    return (
                      <tr key={user.id}>
                        <td>
                          <strong>{user.name || 'متدرب بدون اسم'}</strong>
                          <div className="muted-meta" dir="ltr">
                            {user.email || '—'}
                          </div>
                        </td>
                        <td>
                          <Status
                            value={badge.tone}
                            customLabel={badge.label}
                          />
                          {!user.verified && (
                            <div className="muted-meta">غير مفعّل البريد</div>
                          )}
                        </td>
                        <td>
                          <div>
                            {!user.onboardedAt
                              ? 'لم يُكمل التعريف'
                              : user.primaryGoal
                                ? readableCode(user.primaryGoal)
                                : '—'}
                          </div>
                          {user.fitnessLevel && (
                            <div className="muted-meta">
                              {readableCode(user.fitnessLevel)}
                            </div>
                          )}
                        </td>
                        <td>
                          {user.activeProgramTitle ? (
                            <strong>{user.activeProgramTitle}</strong>
                          ) : (
                            <span className="muted-meta">
                              لا يوجد اشتراك نشط
                            </span>
                          )}
                        </td>
                        <td className="numeric">
                          {user.completedWorkouts} تمرين · {user.completedMeals}{' '}
                          وجبة
                        </td>
                        <td className="numeric">
                          {new Date(user.createdAt).toLocaleDateString('ar-EG')}
                        </td>
                        <td>
                          <div className="actions">
                            {user.status !== 'DELETION_PENDING' && (
                              <button
                                type="button"
                                className="button secondary compact"
                                disabled={isBusy}
                                onClick={() => void toggleStatus(user)}
                              >
                                {user.status === 'ACTIVE' ? (
                                  <>
                                    <PauseCircle size={14} aria-hidden="true" />
                                    إيقاف
                                  </>
                                ) : (
                                  <>
                                    <PlayCircle size={14} aria-hidden="true" />
                                    تفعيل
                                  </>
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              className="button danger compact"
                              disabled={isBusy}
                              onClick={() => setDeleteTarget(user)}
                            >
                              <Trash2 size={14} aria-hidden="true" />
                              حذف
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={page}
              pageSize={PAGE_SIZE}
              total={total}
              visibleCount={users.length}
              disabled={fetching}
              onPageChange={(nextPage) => setPage(nextPage)}
            />
          </>
        )}
      </section>

      {deleteTarget && (
        <ConfirmDialog
          title="حذف حساب المتدرب نهائياً؟"
          action="تأكيد الحذف"
          destructive
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void confirmDelete()}
        >
          <p>
            سيتم حذف حساب «{deleteTarget.email || deleteTarget.name}» وجميع
            بياناته وتمارينه المسجّلة نهائياً ولا يمكن التراجع عن ذلك.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

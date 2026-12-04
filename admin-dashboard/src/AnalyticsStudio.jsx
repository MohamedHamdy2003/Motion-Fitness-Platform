import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Database,
  DollarSign,
  HardDrive,
  KeyRound,
  Mail,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  AGENT_LABELS,
  MotionAgentDonut,
  MotionLatencyBarChart,
  MotionTrendChart,
} from './AnalyticsCharts';
import { ErrorNotice, PaginationBar, Status } from './ui';
import './analytics.css';

const CALLS_PAGE_SIZE = 10;
const HOSTINGER_RENEWAL_WARNING_DAYS = 5;

const RANGE_OPTIONS = [
  { days: 7, label: '7 أيام' },
  { days: 30, label: '30 يوماً' },
  { days: 90, label: '90 يوماً' },
];

function formatUptime(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days}ي ${hours}س ${mins}د`;
  if (hours > 0) return `${hours}س ${mins}د`;
  return `${mins}د ${s % 60}ث`;
}

function formatNumber(val) {
  return new Intl.NumberFormat('en-US').format(Number(val) || 0);
}

function formatUsd(val) {
  const num = Number(val) || 0;
  return num < 0.01 && num > 0 ? `$${num.toFixed(6)}` : `$${num.toFixed(4)}`;
}

function integrationStatusMeta(value) {
  const upper = String(value || '').toUpperCase();
  if (upper === 'UP')
    return {
      tone: 'PUBLISHED',
      pill: 'is-green',
      dot: 'is-green',
      label: 'يعمل',
    };
  if (upper === 'CONNECTED')
    return {
      tone: 'PUBLISHED',
      pill: 'is-green',
      dot: 'is-green',
      label: 'متصل',
    };
  if (upper === 'SUCCEEDED')
    return {
      tone: 'PUBLISHED',
      pill: 'is-green',
      dot: 'is-green',
      label: 'ناجح',
    };
  if (upper === 'APPROVED')
    return {
      tone: 'PUBLISHED',
      pill: 'is-green',
      dot: 'is-green',
      label: 'مُفعّل',
    };
  if (upper.startsWith('CONFIGURED'))
    return {
      tone: 'PUBLISHED',
      pill: 'is-green',
      dot: 'is-green',
      label: 'مُفعّل',
    };
  if (upper === 'DEGRADED')
    return { tone: 'DRAFT', pill: 'is-amber', dot: 'is-amber', label: 'تحذير' };
  if (upper === 'LOCAL_CAPTURE')
    return {
      tone: 'DRAFT',
      pill: 'is-amber',
      dot: 'is-amber',
      label: 'وضع محلي',
    };
  if (upper === 'NOT_CONFIGURED' || upper === 'NOT_APPROVED')
    return {
      tone: 'DRAFT',
      pill: 'is-amber',
      dot: 'is-amber',
      label: 'غير مُفعّل',
    };
  if (upper === 'FAILED')
    return { tone: 'ARCHIVED', pill: 'is-red', dot: 'is-red', label: 'فشل' };
  return { tone: 'ARCHIVED', pill: 'is-red', dot: 'is-red', label: 'متوقف' };
}

function formatRenewalBadge(renewal) {
  if (
    !renewal ||
    renewal.daysRemaining === null ||
    renewal.daysRemaining === undefined
  ) {
    return {
      pill: '',
      label: 'حدّد موعد التجديد',
      title:
        'أضف HOSTINGER_API_TOKEN أو HOSTINGER_BILLING_DAY أو HOSTINGER_RENEWAL_DATE في ملف .env.hostinger لإظهار العد التنازلي تلقائياً.',
    };
  }
  const d = Number(renewal.daysRemaining);
  const dateSuffix = renewal.nextRenewalDate
    ? ` (${renewal.nextRenewalDate})`
    : '';
  const autoText =
    renewal.autoRenew === true
      ? ' · تجديد تلقائي مفعّل'
      : renewal.autoRenew === false
        ? ' · تجديد يدوي'
        : '';
  const title = `موعد التجديد القادم${dateSuffix}${autoText}`;

  if (d < 0) {
    return {
      pill: 'is-red',
      label: `متأخر ${Math.abs(d)} ${Math.abs(d) === 1 ? 'يوم' : 'أيام'}`,
      title,
    };
  }
  if (d === 0) {
    return { pill: 'is-red', label: 'التجديد اليوم', title };
  }
  if (d === 1) {
    return { pill: 'is-red', label: 'التجديد غداً', title };
  }
  if (d === 2) {
    return { pill: 'is-amber', label: 'التجديد بعد يومين', title };
  }
  if (d <= HOSTINGER_RENEWAL_WARNING_DAYS) {
    return { pill: 'is-amber', label: `التجديد بعد ${d} أيام`, title };
  }
  return {
    pill: 'is-green',
    label: `التجديد بعد ${d} ${d <= 10 ? 'أيام' : 'يوماً'}`,
    title,
  };
}

function AnalyticsSkeleton() {
  return (
    <div
      className="rst-analytics"
      aria-label="جارٍ تحميل مؤشرات صحة النظام"
      aria-busy="true"
      role="status"
    >
      <div className="rst-sk-grid rst-sk-grid-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="rst-sk-card" />
        ))}
      </div>
      <div className="rst-grid-primary">
        <div className="rst-sk-chart" />
        <div className="rst-sk-chart" />
      </div>
    </div>
  );
}

export function AnalyticsStudio({ api, onNavigate, realtimeTick = 0 }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [callsPage, setCallsPage] = useState(0);
  const [callsSearch, setCallsSearch] = useState('');
  const [reload, setReload] = useState(0);

  const lastLoadedDaysRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    const silent =
      lastLoadedDaysRef.current === days && realtimeTick > 0 && reload === 0;
    if (!silent) setLoading(true);
    setError(null);
    void api(`/admin/analytics/overview?days=${days}`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        lastLoadedDaysRef.current = days;
        setData(res);
      })
      .catch((reason) => {
        if (controller.signal.aborted || reason?.name === 'AbortError') return;
        if (!silent) setError(reason);
      })
      .finally(() => {
        if (!controller.signal.aborted && !silent) setLoading(false);
      });
    return () => controller.abort();
  }, [api, days, realtimeTick, reload]);

  const summary = data?.geminiUsage?.summary;
  const uptime = data?.uptime;
  const hostinger = uptime?.hostinger;
  const dailySeries = data?.geminiUsage?.dailySeries || [];
  const byOperation = data?.geminiUsage?.byOperation || [];
  const recentCalls = data?.geminiUsage?.recentCalls || [];
  const recentChecks = uptime?.recentChecks || [];

  const totalTokensForBar = Math.max(
    1,
    (summary?.totalInputTokens || 0) + (summary?.totalOutputTokens || 0),
  );
  const inputPct = Math.round(
    ((summary?.totalInputTokens || 0) / totalTokensForBar) * 100,
  );
  const outputPct = Math.max(0, 100 - inputPct);

  const maxOpTokens = Math.max(
    1,
    ...byOperation.map((row) => Number(row.totalTokens) || 0),
  );

  const renewalBadge = formatRenewalBadge(hostinger?.renewal);
  const renewalDays =
    hostinger?.renewal?.daysRemaining !== null &&
    hostinger?.renewal?.daysRemaining !== undefined
      ? Number(hostinger.renewal.daysRemaining)
      : null;
  const renewalWarning =
    renewalDays !== null && renewalDays <= HOSTINGER_RENEWAL_WARNING_DAYS
      ? {
          tone: renewalDays <= 1 ? 'is-danger' : 'is-warning',
          text:
            renewalDays < 0
              ? `تحذير: تأخر تجديد اشتراك Hostinger (${renewalBadge.label})`
              : renewalDays === 0
                ? 'تحذير: اليوم هو موعد تجديد اشتراك Hostinger'
                : renewalDays === 1
                  ? 'تحذير: غداً موعد تجديد اشتراك Hostinger'
                  : `تحذير: اقترب موعد تجديد اشتراك Hostinger (${renewalBadge.label})`,
          title: renewalBadge.title,
        }
      : null;

  const liveAlerts = [];
  if (uptime) {
    if (!uptime.liveStatus.database.ok) {
      liveAlerts.push({
        key: 'db-down',
        tone: 'is-danger',
        text: 'تنبيه عاجل: تعذر الاتصال بقاعدة البيانات PostgreSQL',
      });
    }
    if (uptime.liveStatus.aiService.status === 'DOWN') {
      liveAlerts.push({
        key: 'ai-down',
        tone: 'is-danger',
        text: 'خدمة الذكاء الاصطناعي لا تستجيب حالياً',
      });
    } else if (uptime.liveStatus.aiService.status === 'NOT_CONFIGURED') {
      liveAlerts.push({
        key: 'ai-unconfigured',
        tone: 'is-warning',
        text: 'خدمة الذكاء الاصطناعي بانتظار استكمال إعداد المتغيرات',
      });
    }
    if (hostinger?.storageStatus === 'DOWN') {
      liveAlerts.push({
        key: 'storage-down',
        tone: 'is-danger',
        text: 'خدمة تخزين الوسائط على Hostinger لا تستجيب حالياً',
      });
    }
    if (summary?.latestCallFailed) {
      liveAlerts.push({
        key: 'ai-failures',
        tone: 'is-warning',
        text: `فشل آخر استدعاء للذكاء الاصطناعي (${formatNumber(summary.failedLast24h || 1)} فشل خلال آخر 24 ساعة)`,
      });
    }
  }

  const serviceSummaryRows = uptime
    ? [
        {
          key: 'hostinger',
          name: 'استضافة Hostinger VPS',
          status: hostinger?.status || uptime.integrations.hostinger || 'UP',
          detail:
            hostinger?.renewal?.daysRemaining != null
              ? renewalBadge.label
              : `تشغيل ${formatUptime(hostinger?.vpsUptimeSeconds ?? uptime.apiUptimeSeconds)}`,
        },
        {
          key: 'database',
          name: 'قاعدة البيانات PostgreSQL',
          status: uptime.integrations.database,
          detail: `${uptime.liveStatus.database.latencyMs}ms · توافر ${uptime.availability24h.databaseUptimePct}%`,
        },
        {
          key: 'ai',
          name: 'وكلاء الذكاء الاصطناعي',
          status: uptime.integrations.geminiAi,
          detail:
            uptime.liveStatus.aiService.status === 'UP'
              ? `${uptime.liveStatus.aiService.latencyMs}ms`
              : integrationStatusMeta(uptime.integrations.geminiAi).label,
        },
        {
          key: 'storage',
          name: 'تخزين الوسائط (RustFS)',
          status: hostinger?.storageStatus || uptime.integrations.s3Storage,
          detail:
            hostinger?.storageLatencyMs != null
              ? `${hostinger.storageLatencyMs}ms`
              : integrationStatusMeta(
                  hostinger?.storageStatus || uptime.integrations.s3Storage,
                ).label,
        },
        {
          key: 'email',
          name: 'البريد الإلكتروني (OTP)',
          status: uptime.integrations.email,
          detail: uptime.integrations.email,
        },
        {
          key: 'fcm',
          name: 'الإشعارات الفورية (FCM)',
          status: uptime.integrations.fcmPush || 'NOT_CONFIGURED',
          detail: integrationStatusMeta(
            uptime.integrations.fcmPush || 'NOT_CONFIGURED',
          ).label,
        },
        {
          key: 'oauth',
          name: 'مصادقة Google و Apple',
          status:
            uptime.integrations.googleOAuth === 'CONFIGURED' ||
            uptime.integrations.appleOAuth === 'CONFIGURED'
              ? 'CONFIGURED'
              : 'NOT_CONFIGURED',
          detail: `G: ${uptime.integrations.googleOAuth === 'CONFIGURED' ? 'مُفعّل' : '—'} · A: ${uptime.integrations.appleOAuth === 'CONFIGURED' ? 'مُفعّل' : '—'}`,
        },
      ]
    : [];

  const primaryTone = liveAlerts.some((a) => a.tone === 'is-danger')
    ? 'is-danger'
    : liveAlerts.length > 0
      ? 'is-warning'
      : 'is-ok';

  return (
    <div className="rst-analytics" data-refreshing={loading && Boolean(data)}>
      <section className="rst-hero" aria-label="عنوان صحة النظام">
        <div className="rst-hero-brand">
          <h1 className="rst-hero-title">صحة النظام</h1>
          <p className="rst-hero-sub">
            متابعة استهلاك التوكنز والتكلفة التقديرية لوكلاء الذكاء الاصطناعي،
            زمن تشغيل الخادم، وجاهزية تكاملات الخدمات الخارجية.
          </p>
        </div>
      </section>

      <ErrorNotice error={error} onRetry={() => setReload((n) => n + 1)} />

      {loading && !data && <AnalyticsSkeleton />}

      {data && summary && uptime && (
        <>
          <section
            className="rst-status-bar"
            aria-label="حالة الخدمات والفترة الزمنية"
          >
            <div className="rst-status-start">
              <div className="rst-status-hover-wrap" tabIndex={0}>
                <div
                  className={`rst-alert-pill rst-status-trigger ${primaryTone}`}
                  role="status"
                >
                  {liveAlerts.length > 0 ? (
                    <AlertTriangle size={15} aria-hidden="true" />
                  ) : (
                    <CheckCircle2 size={15} aria-hidden="true" />
                  )}
                  <span>
                    {liveAlerts.length === 0
                      ? 'النظام وجميع الخدمات تعمل بسلاسة'
                      : liveAlerts.length === 1
                        ? liveAlerts[0].text
                        : `${liveAlerts.length} تنبيهات نشطة تتطلب المتابعة`}
                  </span>
                  <ChevronDown
                    size={14}
                    className="rst-status-chevron"
                    aria-hidden="true"
                  />
                </div>

                <div
                  className="rst-health-popover"
                  role="region"
                  aria-label="ملخص حالة الخدمات الحية"
                >
                  <div className="rst-health-popover-head">
                    <strong>ملخص حالة الخدمات</strong>
                    <span className="rst-health-popover-live">فحص حي</span>
                  </div>
                  <ul className="rst-health-popover-list">
                    {serviceSummaryRows.map((svc) => {
                      const meta = integrationStatusMeta(svc.status);
                      return (
                        <li key={svc.key} className="rst-health-popover-row">
                          <span className="rst-health-popover-name">
                            <span
                              className={`rst-svc-dot ${meta.dot}`}
                              aria-hidden="true"
                            />
                            {svc.name}
                          </span>
                          <span className="rst-health-popover-meta numeric">
                            <span
                              className="rst-health-popover-detail"
                              dir="ltr"
                            >
                              {svc.detail}
                            </span>
                            <span className={`rst-pill ${meta.pill}`}>
                              {meta.label}
                            </span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  {liveAlerts.length > 1 && (
                    <div className="rst-health-popover-alerts">
                      {liveAlerts.map((alert) => (
                        <div
                          key={alert.key}
                          className="rst-health-popover-alert"
                        >
                          <AlertTriangle size={12} aria-hidden="true" />
                          <span>{alert.text}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {renewalWarning && (
                <div
                  className={`rst-alert-pill ${renewalWarning.tone}`}
                  role="alert"
                  title={renewalWarning.title}
                >
                  <CalendarClock size={15} aria-hidden="true" />
                  <span>{renewalWarning.text}</span>
                </div>
              )}
            </div>

            <div className="rst-controls">
              <div
                className="rst-seg"
                role="group"
                aria-label="الفترة الزمنية لصحة النظام"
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
          </section>

          <section
            className="rst-kpi-grid rst-kpi-grid-4"
            aria-label="المؤشرات التشغيلية لصحة النظام"
          >
            <article className="rst-kpi">
              <div className="rst-kpi-top">
                <span className="rst-kpi-label">
                  <span className="rst-kpi-ico is-emerald" aria-hidden="true">
                    <Server size={17} />
                  </span>
                  مدة تشغيل الخادم
                </span>
                <span className="rst-delta is-good numeric">
                  توافر {uptime.availability24h.databaseUptimePct}%
                </span>
              </div>
              <div className="rst-kpi-val">
                {formatUptime(uptime.apiUptimeSeconds)}
              </div>
              <div className="rst-kpi-foot numeric">
                استجابة القاعدة:{' '}
                <bdi>{uptime.availability24h.avgDatabaseLatencyMs}ms</bdi> ·
                الذاكرة: <bdi>{uptime.memoryRssMb} MB</bdi>
              </div>
            </article>

            <article className="rst-kpi">
              <div className="rst-kpi-top">
                <span className="rst-kpi-label">
                  <span className="rst-kpi-ico is-blue" aria-hidden="true">
                    <Sparkles size={17} />
                  </span>
                  استدعاءات الذكاء الاصطناعي
                </span>
                <span
                  className={
                    'rst-delta numeric ' +
                    (summary.successRate >= 95
                      ? 'is-good'
                      : summary.successRate >= 80
                        ? 'is-flat'
                        : 'is-bad')
                  }
                >
                  نجاح {summary.successRate}%
                </span>
              </div>
              <div className="rst-kpi-val numeric" dir="ltr">
                {formatNumber(summary.totalRequests)}
              </div>
              <div className="rst-kpi-foot numeric">
                متوسط <bdi>{summary.avgLatencyMs}ms</bdi> · P95:{' '}
                <bdi>{summary.p95LatencyMs ?? summary.avgLatencyMs}ms</bdi> ·
                فشل: {formatNumber(summary.failedRequests)}
              </div>
            </article>

            <article className="rst-kpi">
              <div className="rst-kpi-top">
                <span className="rst-kpi-label">
                  <span className="rst-kpi-ico is-orange" aria-hidden="true">
                    <Cpu size={17} />
                  </span>
                  إجمالي التوكنز المستهلكة
                </span>
              </div>
              <div className="rst-kpi-val numeric" dir="ltr">
                {formatNumber(summary.totalTokens)}
              </div>
              <div className="rst-bar" aria-hidden="true">
                <span
                  style={{
                    width: `${inputPct}%`,
                    background: 'var(--chart-line)',
                  }}
                />
                <span
                  style={{
                    width: `${outputPct}%`,
                    background: 'var(--chart-accent)',
                  }}
                />
              </div>
              <div className="rst-kpi-foot numeric">
                إدخال: <bdi>{formatNumber(summary.totalInputTokens)}</bdi> ·
                إخراج: <bdi>{formatNumber(summary.totalOutputTokens)}</bdi>
              </div>
            </article>

            <article className="rst-kpi">
              <div className="rst-kpi-top">
                <span className="rst-kpi-label">
                  <span className="rst-kpi-ico is-gold" aria-hidden="true">
                    <DollarSign size={17} />
                  </span>
                  التكلفة التقديرية
                </span>
                {summary.projectedMonthlyCostUsd > 0 && (
                  <span className="rst-delta is-flat numeric" dir="ltr">
                    ~{formatUsd(summary.projectedMonthlyCostUsd)}/شهر
                  </span>
                )}
              </div>
              <div className="rst-kpi-val numeric" dir="ltr">
                {formatUsd(summary.estimatedCostUsd)}
              </div>
              <div className="rst-kpi-foot" dir="ltr">
                {uptime.liveStatus.aiService.model || 'google/gemini-2.5-flash'}
              </div>
            </article>
          </section>

          <div className="rst-grid-primary">
            <MotionTrendChart series={dailySeries} />
            <MotionAgentDonut operations={byOperation} />
          </div>

          <div className="rst-grid-secondary">
            <MotionLatencyBarChart checks={recentChecks} />

            <section className="panel rst-card">
              <div className="rst-card-head">
                <div>
                  <h2>
                    <ShieldCheck size={17} className="heading-icon" />
                    حالة التكاملات والخدمات الحية
                  </h2>
                  <p className="rst-card-sub">
                    جاهزية الاستضافة وقاعدة البيانات والذكاء الاصطناعي والخدمات
                    الخارجية
                  </p>
                </div>
              </div>

              <div className="rst-menu-rows">
                <div className="rst-menu-row rst-hostinger-row">
                  <span className="rst-menu-title">
                    <HardDrive size={16} aria-hidden="true" />
                    <span>
                      استضافة Hostinger VPS
                      <span className="rst-menu-sub">
                        تخزين RustFS:{' '}
                        {
                          integrationStatusMeta(
                            hostinger?.storageStatus ||
                              uptime.integrations.s3Storage,
                          ).label
                        }
                        {hostinger?.cpuCount
                          ? ` · ${hostinger.cpuCount} vCPU / ${hostinger.totalMemoryGb} GB`
                          : ''}
                      </span>
                    </span>
                  </span>
                  <span className="rst-pills numeric">
                    <span
                      className={`rst-pill rst-renewal-pill ${renewalBadge.pill}`}
                      title={renewalBadge.title}
                    >
                      <CalendarClock size={12} aria-hidden="true" />
                      {renewalBadge.label}
                    </span>
                    <span
                      className={`rst-pill ${integrationStatusMeta(hostinger?.status || 'UP').pill}`}
                    >
                      {integrationStatusMeta(hostinger?.status || 'UP').label}
                    </span>
                  </span>
                </div>

                {[
                  {
                    title: 'قاعدة البيانات PostgreSQL',
                    Icon: Database,
                    meta: `${uptime.liveStatus.database.latencyMs}ms · توافر ${uptime.availability24h.databaseUptimePct}%`,
                    status: uptime.integrations.database,
                  },
                  {
                    title: 'وكلاء الذكاء الاصطناعي',
                    Icon: Sparkles,
                    meta:
                      uptime.liveStatus.aiService.status === 'UP'
                        ? `${uptime.liveStatus.aiService.latencyMs}ms`
                        : 'تحقق من الإعداد',
                    status: uptime.integrations.geminiAi,
                  },
                  {
                    title: 'البريد الإلكتروني (OTP)',
                    Icon: Mail,
                    meta: uptime.integrations.email,
                    status: uptime.integrations.email,
                  },
                  {
                    title: 'الإشعارات الفورية (FCM)',
                    Icon: Bell,
                    meta:
                      uptime.integrations.fcmPush === 'CONFIGURED'
                        ? 'HTTP v1'
                        : 'غير مُعدّ',
                    status: uptime.integrations.fcmPush || 'NOT_CONFIGURED',
                  },
                  {
                    title: 'مصادقة Google و Apple',
                    Icon: KeyRound,
                    meta: `G: ${uptime.integrations.googleOAuth === 'CONFIGURED' ? 'مُفعّل' : '—'} · A: ${uptime.integrations.appleOAuth === 'CONFIGURED' ? 'مُفعّل' : '—'}`,
                    status:
                      uptime.integrations.googleOAuth === 'CONFIGURED' ||
                      uptime.integrations.appleOAuth === 'CONFIGURED'
                        ? 'CONFIGURED'
                        : 'NOT_CONFIGURED',
                  },
                ].map((row) => {
                  const badge = integrationStatusMeta(row.status);
                  return (
                    <div className="rst-menu-row" key={row.title}>
                      <span className="rst-menu-title">
                        <row.Icon size={16} aria-hidden="true" />
                        {row.title}
                      </span>
                      <span className="rst-pills numeric">
                        <span className="rst-pill" dir="ltr">
                          {row.meta}
                        </span>
                        <span className={`rst-pill ${badge.pill}`}>
                          {badge.label}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="rst-quick">
                <button
                  type="button"
                  className="button primary"
                  onClick={() => onNavigate?.({ section: 'matching' })}
                >
                  إدارة قواعد المطابقة الذكية
                </button>
              </div>
            </section>
          </div>

          <section className="panel rst-card">
            <div className="rst-card-head">
              <div>
                <h2>أداء وكلاء الذكاء الاصطناعي</h2>
                <p className="rst-card-sub">
                  ترتيب الوكلاء حسب استهلاك التوكنز وزمن الاستجابة ومعدل الأخطاء
                  لتوجيه قرارات التحسين والتكلفة
                </p>
              </div>
            </div>

            {byOperation.length === 0 ? (
              <div className="rst-chart-empty">
                <p>لا توجد استدعاءات مسجلة للوكلاء خلال هذه الفترة.</p>
              </div>
            ) : (
              <ol className="rst-rank-list">
                {byOperation.map((row, idx) => {
                  const pct = Math.max(
                    8,
                    Math.round(
                      ((Number(row.totalTokens) || 0) / maxOpTokens) * 100,
                    ),
                  );
                  return (
                    <li key={row.operation} className="rst-rank-row">
                      <span
                        className={
                          'rst-rank-num numeric' + (idx === 0 ? ' is-top' : '')
                        }
                      >
                        {idx + 1}
                      </span>
                      <div className="rst-rank-main">
                        <span className="rst-rank-title">
                          {AGENT_LABELS[row.operation] || row.operation}
                        </span>
                        <span className="rst-rank-sub numeric">
                          <span>{formatNumber(row.requests)} استدعاء</span>
                          <span>
                            متوسط <bdi>{row.avgLatencyMs}ms</bdi>
                          </span>
                          {row.failed > 0 && (
                            <span className="rst-pill is-red">
                              {row.failed} فشل
                            </span>
                          )}
                        </span>
                        <div className="rst-share-bar" aria-hidden="true">
                          <span
                            style={{
                              width: `${pct}%`,
                              background:
                                idx === 0
                                  ? 'var(--chart-accent)'
                                  : 'var(--chart-line)',
                            }}
                          />
                        </div>
                      </div>
                      <div className="rst-rank-end numeric" dir="ltr">
                        <strong>{formatNumber(row.totalTokens)}</strong>
                        <small>{formatUsd(row.estimatedCostUsd)}</small>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          <section className="panel rst-card">
            <div className="rst-card-head">
              <div>
                <h2>سجل أحدث استدعاءات الذكاء الاصطناعي</h2>
                <p className="rst-card-sub">
                  آخر {recentCalls.length} استدعاءً للموديل بالتوكنز وزمن
                  الاستجابة (بيانات تشغيلية فقط دون أي بيانات شخصية للمتدربين)
                </p>
              </div>
              <label
                className="search"
                style={{ minWidth: 220, maxWidth: 300 }}
              >
                <Search size={16} aria-hidden="true" />
                <input
                  type="search"
                  aria-label="بحث في سجل استدعاءات الذكاء الاصطناعي"
                  placeholder="ابحث بالوكيل أو الموديل أو الحالة…"
                  value={callsSearch}
                  onChange={(e) => {
                    setCallsSearch(e.target.value);
                    setCallsPage(0);
                  }}
                />
              </label>
            </div>

            {(() => {
              const q = callsSearch.trim().toLowerCase();
              const filteredCalls = q
                ? recentCalls.filter((call) =>
                    [
                      AGENT_LABELS[call.operation] || call.operation,
                      call.model,
                      call.status,
                      call.failureCode || '',
                    ].some((v) => String(v).toLowerCase().includes(q)),
                  )
                : recentCalls;
              const lastCallPage = Math.max(
                0,
                Math.ceil(filteredCalls.length / CALLS_PAGE_SIZE) - 1,
              );
              const safeCallPage = Math.min(callsPage, lastCallPage);
              const pagedCalls = filteredCalls.slice(
                safeCallPage * CALLS_PAGE_SIZE,
                (safeCallPage + 1) * CALLS_PAGE_SIZE,
              );

              if (filteredCalls.length === 0) {
                return (
                  <div className="rst-chart-empty">
                    <p>
                      {q
                        ? 'لا توجد استدعاءات مطابقة لبحثك.'
                        : 'لا توجد استدعاءات حديثة مسجلة بعد.'}
                    </p>
                  </div>
                );
              }
              return (
                <>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>التوقيت</th>
                          <th>الوكيل</th>
                          <th>الموديل</th>
                          <th>الحالة</th>
                          <th>التوكنز (إدخال / إخراج)</th>
                          <th>الزمن</th>
                          <th>التكلفة</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedCalls.map((call) => {
                          const badge = integrationStatusMeta(call.status);
                          return (
                            <tr key={call.id}>
                              <td dir="ltr">
                                {new Date(call.createdAt).toLocaleString(
                                  'ar-EG',
                                )}
                              </td>
                              <td>
                                <strong>
                                  {AGENT_LABELS[call.operation] ||
                                    call.operation}
                                </strong>
                              </td>
                              <td dir="ltr">
                                <code>{call.model}</code>
                              </td>
                              <td>
                                <Status
                                  value={badge.tone}
                                  customLabel={badge.label}
                                />
                                {call.failureCode && (
                                  <div className="muted-meta" dir="ltr">
                                    {call.failureCode}
                                  </div>
                                )}
                              </td>
                              <td className="numeric" dir="ltr">
                                {formatNumber(call.totalTokens)} (
                                {formatNumber(call.inputTokens)} /{' '}
                                {formatNumber(call.outputTokens)})
                              </td>
                              <td className="numeric" dir="ltr">
                                {call.latencyMs}ms
                              </td>
                              <td className="numeric" dir="ltr">
                                {formatUsd(call.estimatedCostUsd)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <PaginationBar
                    page={safeCallPage}
                    pageSize={CALLS_PAGE_SIZE}
                    total={filteredCalls.length}
                    visibleCount={pagedCalls.length}
                    onPageChange={(next) => setCallsPage(next)}
                  />
                </>
              );
            })()}
          </section>
        </>
      )}
    </div>
  );
}

import '@fontsource/ibm-plex-sans-arabic/arabic-400.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-500.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-600.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-700.css';
import '@fontsource/ibm-plex-sans-arabic/latin-400.css';
import '@fontsource/ibm-plex-sans-arabic/latin-500.css';
import '@fontsource/ibm-plex-sans-arabic/latin-600.css';
import '@fontsource/ibm-plex-sans-arabic/latin-700.css';
import './tokens.css';
import './styles.css';

import { createRoot } from 'react-dom/client';
import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Activity,
  Apple,
  ArrowLeft,
  Boxes,
  Dumbbell,
  Film,
  KeyRound,
  Layers3,
  Maximize2,
  Menu,
  Minimize2,
  Plus,
  ShieldAlert,
  Sparkles,
  Users,
  Utensils,
  Wheat,
  X,
} from 'lucide-react';
import {
  fetchPage,
  hasStoredSession,
  login,
  requestPasswordReset,
  resetPassword,
  restoreSession,
  verifyResetCode,
} from './api';
import { LogoutConfirmation } from './LogoutConfirmation';
import { Presence } from './presence';
import { gymEquipmentLabel, muscleGroupLabel, readableCode } from './program';
import { useAdminRealtime } from './realtime';
import {
  Brand,
  ButtonContent,
  ContentList,
  ErrorNotice,
  Field,
  Notice,
  SideNav,
} from './ui';
import { VersionCell } from './VersionDeleteDialog';

const CHUNK_RELOAD_KEY = 'motion.admin.chunk_reload_at';

function isChunkLoadError(error) {
  const msg = String(error?.message || error || '');
  return (
    error?.name === 'ChunkLoadError' ||
    /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk .* failed|Unable to preload CSS/i.test(
      msg,
    )
  );
}

function reloadOnceForNewDeploy() {
  try {
    const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
    if (Date.now() - last < 30_000) return false;
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {
    // Proceed with reload even if sessionStorage is unavailable.
  }
  window.location.reload();
  return true;
}

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadOnceForNewDeploy()) {
      event.preventDefault();
    }
  });
}

function lazyWithReload(factory) {
  return lazy(() =>
    factory().catch((error) => {
      if (isChunkLoadError(error) && reloadOnceForNewDeploy()) {
        return new Promise(() => {});
      }
      throw error;
    }),
  );
}

const AllergensStudio = lazyWithReload(() =>
  import('./AllergensStudio').then((m) => ({ default: m.AllergensStudio })),
);
const AnalyticsStudio = lazyWithReload(() =>
  import('./AnalyticsStudio').then((m) => ({ default: m.AnalyticsStudio })),
);
const IngredientEditorDialog = lazyWithReload(() =>
  import('./IngredientEditorDialog').then((m) => ({
    default: m.IngredientEditorDialog,
  })),
);
const LibraryEditor = lazyWithReload(() =>
  import('./LibraryEditor').then((m) => ({ default: m.LibraryEditor })),
);
const MatchingStudio = lazyWithReload(() =>
  import('./MatchingStudio').then((m) => ({ default: m.MatchingStudio })),
);
const ProgramEditor = lazyWithReload(() =>
  import('./ProgramEditor').then((m) => ({ default: m.ProgramEditor })),
);
const UsersStudio = lazyWithReload(() =>
  import('./UsersStudio').then((m) => ({ default: m.UsersStudio })),
);
const VideosStudio = lazyWithReload(() =>
  import('./VideosStudio').then((m) => ({ default: m.VideosStudio })),
);

const sections = [
  {
    key: 'analytics',
    label: 'صحة النظام',
    singular: 'تقرير',
    Icon: Activity,
    intro:
      'متابعة استهلاك التوكنز والتكلفة التقديرية لوكلاء الذكاء الاصطناعي، زمن تشغيل الخادم، وجاهزية تكاملات الخدمات الخارجية.',
  },
  {
    key: 'users',
    label: 'المتدربون',
    singular: 'متدرب',
    Icon: Users,
    intro:
      'تحليلات المتدربين والأهداف والبرامج الأكثر طلباً، وإدارة حسابات المتدربين المسجّلين.',
  },
  {
    key: 'programs',
    label: 'البرامج التدريبية',
    singular: 'برنامج',
    Icon: Layers3,
    intro: 'إنشاء ونشر البرامج التدريبية المزدوجة مع جداول التغذية اليومية.',
  },
  {
    key: 'exercises',
    label: 'مكتبة التمارين',
    singular: 'تمرين',
    Icon: Dumbbell,
    intro:
      'إدارة تمارين الجيم، خطوات الأداء، العضلات، الأجهزة، وربط الفيديوهات التوضيحية.',
  },
  {
    key: 'videos',
    label: 'مكتبة الفيديوهات',
    singular: 'فيديو',
    Icon: Film,
    intro:
      'رفع وإدارة الفيديوهات التوضيحية للتمارين (MP4) مع العناوين والأوصاف والعضلات والأجهزة.',
  },
  {
    key: 'meals',
    label: 'الوجبات',
    singular: 'وجبة',
    Icon: Utensils,
    intro: 'تجهيز الوجبات المشتركة من مجموعات التبادل الغذائي والكميات.',
  },
  {
    key: 'food-sections',
    label: 'أقسام التبادل الغذائي',
    singular: 'قسم تبادل غذائي',
    Icon: Boxes,
    intro:
      'إدارة مجموعات البدائل الغذائية لضبط السعرات والماكروز تلقائياً عند التبديل.',
  },
  {
    key: 'foods',
    label: 'الأطعمة',
    singular: 'طعام',
    Icon: Apple,
    intro: 'إدارة القيم الغذائية لكل 100 جم وربط الأطعمة بالمكونات.',
  },
  {
    key: 'ingredients',
    label: 'المكونات',
    singular: 'مكوّن',
    Icon: Wheat,
    intro:
      'إدارة المكونات الغذائية ومسببات الحساسية لفحص أمان الوجبات تلقائياً.',
  },
  {
    key: 'allergens',
    label: 'مسببات الحساسية',
    singular: 'مسبب حساسية',
    Icon: ShieldAlert,
    intro:
      'إدارة مسببات الحساسية المتاحة للمتدربين وربطها مباشرةً بالمكونات الغذائية.',
  },
  {
    key: 'matching',
    label: 'قواعد المطابقة والمحاكي',
    singular: 'قاعدة مطابقة',
    Icon: Sparkles,
    intro:
      'ضبط قواعد المطابقة ومراجعتها بالذكاء الاصطناعي واختبار اختيار البرامج عبر المحاكي التفاعلي.',
  },
];

function formatCountAr(count, one, two, few, many) {
  const n = Number(count) || 0;
  if (n === 1) return `1 ${one}`;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${n} ${few}`;
  return `${n} ${many}`;
}

const columns = {
  programs: [
    {
      label: 'الهدف الأساسي',
      value: (item) => readableCode(item.primary_goal) || '—',
    },
    {
      label: 'أيام التدريب',
      value: (item) =>
        `${formatCountAr(item.training_days_per_week, 'يوم', 'يومان', 'أيام', 'يوماً')} / أسبوع`,
    },
    {
      label: 'المدة',
      value: (item) =>
        formatCountAr(
          (item.month_count || 0) * 4,
          'أسبوع',
          'أسبوعان',
          'أسابيع',
          'أسبوعاً',
        ),
    },
    { label: 'الإصدار', value: (item) => <VersionCell item={item} /> },
  ],
  exercises: [
    {
      label: 'المجموعات العضلية',
      value: (item) =>
        item.content?.muscleGroups?.map(muscleGroupLabel).join('، ') || '—',
    },
    {
      label: 'أجهزة الجيم',
      value: (item) =>
        item.content?.equipment?.map(gymEquipmentLabel).join('، ') || '—',
    },
    {
      label: 'الفيديو',
      value: (item) => (item.content?.mediaId ? 'مرتبط بفيديو' : 'بدون فيديو'),
    },
  ],
  meals: [{ label: 'الإصدار', value: (item) => <VersionCell item={item} /> }],
  'food-sections': [
    {
      label: 'عدد البدائل',
      value: (item) =>
        formatCountAr(
          item.member_count ?? 0,
          'طعام',
          'طعامان',
          'أطعمة',
          'طعاماً',
        ),
    },
    { label: 'الإصدار', value: (item) => <VersionCell item={item} /> },
  ],
  foods: [
    {
      label: 'السعرات',
      value: (item) =>
        item.content?.energyKcal100g != null
          ? `${item.content.energyKcal100g} سعرة / 100جم`
          : '—',
    },
    {
      label: 'البروتين',
      value: (item) =>
        item.content?.proteinG100g != null
          ? `${item.content.proteinG100g} جم`
          : '—',
    },
    { label: 'الإصدار', value: (item) => <VersionCell item={item} /> },
  ],
  ingredients: [
    {
      label: 'مسببات الحساسية',
      value: (item) =>
        (item.allergen_labels?.length
          ? item.allergen_labels
          : item.allergen_codes || []
        ).join('، ') || 'لا يوجد',
    },
  ],
};

const studioOnlySections = new Set([
  'analytics',
  'users',
  'videos',
  'allergens',
  'matching',
]);

function formatTodayCairo() {
  return new Intl.DateTimeFormat('ar-EG', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Africa/Cairo',
  }).format(new Date());
}

function parseRouteString(raw) {
  const clean = String(raw || '')
    .replace(/^\/+|\/+$/g, '')
    .trim();
  if (!clean) return { section: 'analytics' };
  const [sectionKey, target] = clean.split('/');
  if (!sections.some((entry) => entry.key === sectionKey)) {
    return { section: 'analytics' };
  }
  if (!target || studioOnlySections.has(sectionKey)) {
    return { section: sectionKey };
  }
  if (target === 'new') return { section: sectionKey, new: true };
  try {
    return { section: sectionKey, id: decodeURIComponent(target) };
  } catch {
    return { section: sectionKey };
  }
}

function buildRoutePath(next) {
  let path = `/${next.section}`;
  if (!studioOnlySections.has(next.section)) {
    if (next.new) path += '/new';
    else if (next.id) path += `/${encodeURIComponent(next.id)}`;
  }
  return path;
}

function readRouteFromLocation() {
  const pathRaw = window.location.pathname.replace(/^\/+|\/+$/g, '').trim();
  if (pathRaw) return parseRouteString(pathRaw);
  const hashRaw = window.location.hash.replace(/^#\/?/, '').trim();
  if (hashRaw) return parseRouteString(hashRaw);
  return { section: 'analytics' };
}

function writeRouteToHistory(next, { replace = false } = {}) {
  const target = buildRoutePath(next);
  const current = `${window.location.pathname}${window.location.hash}`;
  if (current === target) return;
  if (replace) {
    window.history.replaceState(null, '', target);
  } else {
    window.history.pushState(null, '', target);
  }
}

function clearRoutePath() {
  if (window.location.pathname !== '/' || window.location.hash) {
    window.history.replaceState(null, '', '/');
  }
}

const THEME_STORAGE_KEY = 'motion.admin.theme.v2';

function normalizeTheme(value) {
  return value === 'dark' ? 'dark' : 'lime';
}

function readInitialTheme() {
  try {
    return normalizeTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'lime';
  }
}

function applyTheme(theme) {
  const safe = normalizeTheme(theme);
  document.documentElement.dataset.theme = safe;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', safe === 'dark' ? '#0f1019' : '#f6f8f7');
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, safe);
  } catch {
    // Ignore storage failures in restricted browser modes.
  }
}

function App() {
  const [theme, setTheme] = useState(() => readInitialTheme());
  const [session, setSession] = useState(null);
  const [restoring, setRestoring] = useState(() => hasStoredSession());
  const [restoreError, setRestoreError] = useState(null);
  const [restoreRetry, setRestoreRetry] = useState(0);
  const [route, setRoute] = useState(() => readRouteFromLocation());
  const [signedOut, setSignedOut] = useState('');
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [compactNavigation, setCompactNavigation] = useState(
    () => window.matchMedia('(max-width: 960px)').matches,
  );
  const dirty = useRef(false);
  const routeRef = useRef(route);
  const [routeFocus, setRouteFocus] = useState(0);
  const mainRef = useRef(null);
  const sidebarRef = useRef(null);
  const logoutTriggerRef = useRef(null);
  const menuTriggerRef = useRef(null);
  const { status: rtStatus, revisions } = useAdminRealtime(session);

  useEffect(() => {
    routeRef.current = route;
  }, [route]);

  const setDirty = useCallback((value) => {
    dirty.current = value;
  }, []);

  const handleExpired = useCallback(() => {
    setDirty(false);
    setSession(null);
    setRoute({ section: 'analytics' });
    setMobileOpen(false);
    setLogoutOpen(false);
    clearRoutePath();
    setSignedOut('انتهت صلاحية الجلسة. يرجى تسجيل الدخول مجدداً.');
  }, [setDirty]);

  const selectTheme = useCallback((nextTheme) => {
    setTheme(normalizeTheme(nextTheme));
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    function syncTheme(event) {
      if (event.key !== THEME_STORAGE_KEY) return;
      setTheme(normalizeTheme(event.newValue));
    }
    window.addEventListener('storage', syncTheme);
    return () => window.removeEventListener('storage', syncTheme);
  }, []);

  useEffect(() => {
    if (!hasStoredSession()) {
      clearRoutePath();
      setRestoring(false);
      setRestoreError(null);
      return;
    }
    let alive = true;
    setRestoring(true);
    setRestoreError(null);
    restoreSession(handleExpired)
      .then((active) => {
        if (!alive) {
          active?.detach?.();
          return;
        }
        if (active) {
          setSession(active);
          writeRouteToHistory(routeRef.current, { replace: true });
        } else {
          clearRoutePath();
        }
      })
      .catch((reason) => {
        if (alive) setRestoreError(reason);
      })
      .finally(() => {
        if (alive) setRestoring(false);
      });
    return () => {
      alive = false;
    };
  }, [handleExpired, restoreRetry]);

  useEffect(() => {
    if (!session) return;
    function onPopState() {
      if (
        dirty.current &&
        !window.confirm('هل تريد المغادرة بدون حفظ التعديلات؟')
      ) {
        writeRouteToHistory(routeRef.current);
        return;
      }
      const next = readRouteFromLocation();
      setNotice('');
      setMobileOpen(false);
      setRoute(next);
      writeRouteToHistory(next, { replace: true });
      window.scrollTo(0, 0);
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [session]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 960px)');
    const update = () => {
      setCompactNavigation(media.matches);
      setMobileOpen(false);
    };
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sidebarRef.current?.querySelector('button:not([disabled])')?.focus();
    const onEscape = (event) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onEscape);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', onEscape);
      previous?.focus?.();
    };
  }, [mobileOpen]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () =>
      document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    function preventDataLoss(event) {
      if (!dirty.current) return;
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', preventDataLoss);
    return () => window.removeEventListener('beforeunload', preventDataLoss);
  }, []);

  useEffect(() => {
    if (routeFocus > 0) mainRef.current?.focus();
  }, [routeFocus]);

  useEffect(() => {
    const activeSection = sections.find((entry) => entry.key === route.section);
    document.title = session
      ? `Motion - الإدارة - ${activeSection?.label || 'لوحة التحكم'}`
      : 'Motion - الإدارة - تسجيل الدخول';
  }, [route.section, session]);

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      void document.documentElement
        .requestFullscreen?.()
        .catch(() => undefined);
    } else {
      void document.exitFullscreen?.().catch(() => undefined);
    }
  }

  function canLeave() {
    return (
      !dirty.current || window.confirm('هل تريد المغادرة بدون حفظ التعديلات؟')
    );
  }

  function navigate(next, message) {
    if (
      next.section === route.section &&
      next.id === route.id &&
      next.new === route.new
    ) {
      setMobileOpen(false);
      return;
    }
    if (!canLeave()) return;
    setNotice(message || '');
    setRoute(next);
    setMobileOpen(false);
    writeRouteToHistory(next);
    setRouteFocus((value) => value + 1);
    window.scrollTo(0, 0);
  }

  async function confirmLogOut() {
    await session.signOut();
    setLogoutOpen(false);
    setDirty(false);
    setSession(null);
    setRoute({ section: 'analytics' });
    clearRoutePath();
    setNotice('');
    setSignedOut('تم تسجيل الخروج بنجاح.');
  }

  function forceLocalLogOut() {
    session?.destroy?.();
    setLogoutOpen(false);
    setDirty(false);
    setSession(null);
    setRoute({ section: 'analytics' });
    clearRoutePath();
    setNotice('');
    setSignedOut('تم إنهاء الجلسة محلياً من هذا المتصفح.');
  }

  if (restoring)
    return (
      <main className="session-restore" role="status" aria-live="polite">
        <div className="session-restore-card">
          <Brand />
          <span className="spinner" aria-hidden="true" />
          <p>جارٍ استعادة الجلسة…</p>
        </div>
      </main>
    );

  if (!session && restoreError)
    return (
      <main className="session-restore" role="alert">
        <div className="session-restore-card">
          <Brand />
          <ErrorNotice error={restoreError} />
          <div className="actions">
            <button
              type="button"
              className="button primary"
              onClick={() => setRestoreRetry((n) => n + 1)}
            >
              إعادة المحاولة
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                try {
                  window.localStorage.removeItem('motion.admin.session.v1');
                } catch {
                  // ignore storage errors
                }
                setRestoreError(null);
                clearRoutePath();
              }}
            >
              تسجيل الدخول مجدداً
            </button>
          </div>
        </div>
      </main>
    );

  if (!session)
    return (
      <SignIn
        notice={signedOut}
        onSignIn={(active) => {
          setSignedOut('');
          setSession(active);
          writeRouteToHistory(route, { replace: true });
        }}
        onExpired={handleExpired}
      />
    );

  const section =
    sections.find((entry) => entry.key === route.section) || sections[0];
  const navigatingEditor = route.id || route.new;
  const onBack = (message) => navigate({ section: section.key }, message);

  return (
    <div
      className="app-shell"
      data-sidebar-collapsed={collapsed}
      data-fullscreen={fullscreen || undefined}
    >
      <a className="skip-link" href="#main" inert={mobileOpen}>
        تخطّي إلى المحتوى الرئيسي
      </a>

      <div className="mobile-top" inert={mobileOpen}>
        <Brand />
        <button
          ref={menuTriggerRef}
          type="button"
          className="icon-button"
          aria-label="فتح القائمة"
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen(true)}
        >
          <Menu size={20} />
        </button>
      </div>

      <Presence>
        {mobileOpen && (
          <button
            type="button"
            className="nav-backdrop"
            aria-label="إغلاق القائمة"
            onClick={() => setMobileOpen(false)}
          />
        )}
      </Presence>

      <SideNav
        sidebarRef={sidebarRef}
        sections={sections}
        section={section.key}
        onNavigate={navigate}
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed((value) => !value)}
        mobileOpen={mobileOpen}
        compactNavigation={compactNavigation}
        onCloseMobile={() => setMobileOpen(false)}
        logoutTriggerRef={logoutTriggerRef}
        theme={theme}
        onSelectTheme={selectTheme}
        onRequestSignOut={() => {
          if (!canLeave()) return;
          setMobileOpen(false);
          setLogoutOpen(true);
        }}
      />

      {logoutOpen && (
        <LogoutConfirmation
          appName="بوابة إدارة Motion"
          confirm={confirmLogOut}
          forceLocal={forceLocalLogOut}
          closed={() => {
            setLogoutOpen(false);
            requestAnimationFrame(() => {
              (compactNavigation
                ? menuTriggerRef.current
                : logoutTriggerRef.current
              )?.focus();
            });
          }}
        />
      )}

      {passwordOpen && (
        <ChangePasswordDialog
          api={session.api}
          onClose={() => setPasswordOpen(false)}
          onChanged={(message, requiresLogin) => {
            setPasswordOpen(false);
            if (requiresLogin) {
              session?.destroy?.();
              setDirty(false);
              setSession(null);
              setRoute({ section: 'analytics' });
              clearRoutePath();
              setNotice('');
              setSignedOut(message);
            } else {
              setNotice(message);
            }
          }}
        />
      )}

      <main
        className="workspace"
        id="main"
        ref={mainRef}
        tabIndex="-1"
        inert={mobileOpen}
      >
        <header className="topbar">
          <div className="topbar-start">
            <button
              type="button"
              className="fullscreen-toggle"
              aria-label={fullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
              aria-pressed={fullscreen}
              title={
                fullscreen
                  ? 'إنهاء ملء الشاشة (Esc)'
                  : 'عرض الصفحة بارتفاع كامل'
              }
              onClick={toggleFullscreen}
            >
              {fullscreen ? (
                <Minimize2 size={15} aria-hidden="true" />
              ) : (
                <Maximize2 size={15} aria-hidden="true" />
              )}
            </button>
            <span>بوابة إدارة Motion</span>
            <span className="topbar-crumb" aria-hidden="true">
              /
            </span>
            <span className="topbar-crumb">{section.label}</span>
          </div>
          <div className="topbar-meta">
            <span
              className={
                'rt-pill ' +
                (rtStatus === 'connected'
                  ? 'is-connected'
                  : rtStatus === 'disconnected'
                    ? 'is-offline'
                    : 'is-reconnecting')
              }
              role="status"
            >
              <span className="rt-dot" aria-hidden="true" />
              {rtStatus === 'connected'
                ? 'متصل لحظياً'
                : rtStatus === 'disconnected'
                  ? 'غير متصل'
                  : 'جارٍ الاتصال…'}
            </span>
            <span>{formatTodayCairo()}</span>
            <button
              type="button"
              className="button secondary compact"
              title="تغيير كلمة المرور"
              onClick={() => setPasswordOpen(true)}
            >
              <KeyRound size={14} aria-hidden="true" />
              <span>كلمة المرور</span>
            </button>
          </div>
        </header>

        <div
          className="workspace-body"
          key={`${section.key}-${route.id || (route.new ? 'new' : 'list')}`}
          data-route={section.key}
        >
          <Notice text={notice} />
          <WorkspaceErrorBoundary
            resetKey={`${section.key}-${route.id || (route.new ? 'new' : 'list')}`}
          >
            <Suspense
              fallback={
                <div className="loading-list" role="status">
                  <span className="spinner" /> جارٍ تحميل الصفحة…
                </div>
              }
            >
              {section.key === 'analytics' ? (
                <AnalyticsStudio
                  api={session.api}
                  realtimeTick={revisions.analytics || 0}
                />
              ) : section.key === 'users' ? (
                <UsersStudio
                  api={session.api}
                  onNavigate={navigate}
                  realtimeTick={
                    (revisions.users || 0) + (revisions.analytics || 0)
                  }
                />
              ) : section.key === 'videos' ? (
                <VideosStudio
                  api={session.api}
                  realtimeTick={revisions.videos || 0}
                />
              ) : section.key === 'allergens' ? (
                <AllergensStudio
                  api={session.api}
                  realtimeTick={revisions.allergens || 0}
                />
              ) : section.key === 'matching' ? (
                <MatchingStudio
                  api={session.api}
                  onDirty={setDirty}
                  realtimeTick={revisions.matching || 0}
                />
              ) : navigatingEditor ? (
                section.key === 'programs' ? (
                  <ProgramEditor
                    id={route.id}
                    api={session.api}
                    onBack={onBack}
                    onDirty={setDirty}
                    onCreated={(createdId) => {
                      routeRef.current = { section: 'programs', id: createdId };
                    }}
                  />
                ) : (
                  <LibraryEditor
                    section={section}
                    id={route.id}
                    api={session.api}
                    onBack={onBack}
                    onDirty={setDirty}
                    onCreated={(createdId) => {
                      routeRef.current = {
                        section: section.key,
                        id: createdId,
                      };
                    }}
                  />
                )
              ) : (
                <LibraryPage
                  section={section}
                  api={session.api}
                  realtimeTick={revisions[section.key] || 0}
                  onOpen={(id) => navigate({ section: section.key, id })}
                  onCreate={() => navigate({ section: section.key, new: true })}
                  onNotice={setNotice}
                />
              )}
            </Suspense>
          </WorkspaceErrorBoundary>
        </div>

        <footer className="main-footer">
          <span>Motion · بوابة الإدارة التشغيلية</span>
          <span dir="ltr">{session.email}</span>
        </footer>
      </main>
    </div>
  );
}

class WorkspaceErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, isChunkError: false };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, isChunkError: isChunkLoadError(error) };
  }
  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, isChunkError: false });
    }
  }
  render() {
    if (this.state.hasError) {
      if (this.state.isChunkError) {
        return (
          <div className="empty-state" role="alert">
            <h3>تم تحديث لوحة التحكم بنسخة جديدة</h3>
            <p>حدّث الصفحة لتحميل أحدث ملفات البوابة ومتابعة العمل بسلاسة.</p>
            <button
              type="button"
              className="button primary"
              onClick={() => window.location.reload()}
            >
              تحديث الصفحة الآن
            </button>
          </div>
        );
      }
      return (
        <div className="empty-state" role="alert">
          <h3>حدث خطأ غير متوقع في عرض هذه الصفحة</h3>
          <p>يمكنك إعادة المحاولة أو الانتقال إلى قسم آخر.</p>
          <button
            type="button"
            className="button primary"
            onClick={() =>
              this.setState({ hasError: false, isChunkError: false })
            }
          >
            إعادة المحاولة
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function ChangePasswordDialog({ api, onClose, onChanged }) {
  const dialogRef = useRef(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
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
    if (newPassword !== confirmPassword) {
      setError(new Error('كلمتا المرور الجديدتان غير متطابقتين.'));
      return;
    }
    if (
      newPassword.length < 8 ||
      !/\d/.test(newPassword) ||
      !/[^A-Za-z0-9]/.test(newPassword)
    ) {
      setError(
        new Error(
          'يجب أن تحتوي كلمة المرور الجديدة على 8 أحرف على الأقل وتتضمن رقماً ورمزاً واحداً على الأقل.',
        ),
      );
      return;
    }
    setSaving(true);
    try {
      const res = await api('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword, confirmPassword },
      });
      const requiresLogin = res?.requiresLogin !== false;
      onChanged(
        requiresLogin
          ? 'تم تغيير كلمة المرور بنجاح وإلغاء جميع الجلسات. يرجى تسجيل الدخول مجدداً بكلمة المرور الجديدة.'
          : 'تم تغيير كلمة المرور بنجاح.',
        requiresLogin,
      );
    } catch (reason) {
      setError(reason);
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="confirm"
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onClose();
      }}
    >
      <div className="modal-head">
        <div>
          <h2>تغيير كلمة المرور</h2>
          <p className="inline-help">
            يجب أن تحتوي كلمة المرور الجديدة على 8 أحرف على الأقل وتتضمن رقماً
            ورمزاً (مثل @ أو #). سيتم إنهاء جميع الجلسات النشطة بعد الحفظ.
          </p>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="إغلاق"
          disabled={saving}
          onClick={onClose}
        >
          <X size={19} />
        </button>
      </div>
      <ErrorNotice error={error} />
      <form onSubmit={handleSubmit} className="form-stack panel-spaced-sm">
        <Field label="كلمة المرور الحالية">
          <input
            type="password"
            dir="ltr"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
        </Field>
        <Field label="كلمة المرور الجديدة">
          <input
            type="password"
            dir="ltr"
            minLength="8"
            maxLength="128"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
        </Field>
        <Field label="تأكيد كلمة المرور الجديدة">
          <input
            type="password"
            dir="ltr"
            minLength="8"
            maxLength="128"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />
        </Field>
        <div className="actions">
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
              <span>حفظ كلمة المرور</span>
            </ButtonContent>
          </button>
        </div>
      </form>
    </dialog>
  );
}

function SignIn({ onSignIn, onExpired, notice }) {
  const [mode, setMode] = useState('login');
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localNotice, setLocalNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  async function submit(event) {
    event.preventDefault();
    if (submitting) return;
    const data = new FormData(event.currentTarget);
    setError(null);
    setLocalNotice('');
    setSubmitting(true);
    try {
      onSignIn(
        await login(
          String(data.get('email') || '').trim(),
          String(data.get('password') || ''),
          onExpired,
        ),
      );
    } catch (reason) {
      setError(reason);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestReset(event) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await requestPasswordReset(resetEmail.trim());
      setLocalNotice(
        'إذا كان البريد مسجّلاً، فقد أُرسل رمز تحقق مكوّن من 6 أرقام.',
      );
      setMode('verify');
    } catch (reason) {
      setError(reason);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyReset(event) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await verifyResetCode(resetEmail.trim(), resetCode.trim());
      setResetToken(res.resetToken || res.token || '');
      setLocalNotice('تم التحقق من الرمز. أدخل كلمة المرور الجديدة الآن.');
      setMode('reset');
    } catch (reason) {
      setError(reason);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCompleteReset(event) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    if (newPassword !== confirmPassword) {
      setError(new Error('كلمتا المرور الجديدتان غير متطابقتين.'));
      return;
    }
    setSubmitting(true);
    try {
      await resetPassword({
        token: resetToken,
        newPassword,
        confirmPassword,
      });
      setResetCode('');
      setResetToken('');
      setNewPassword('');
      setConfirmPassword('');
      setLocalNotice(
        'تم تحديث كلمة المرور بنجاح. يمكنك تسجيل الدخول بكلمة المرور الجديدة.',
      );
      setMode('login');
    } catch (reason) {
      setError(reason);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-layout">
      <header className="auth-header">
        <Brand />
      </header>
      <section className="auth-card">
        <div className="auth-form">
          {mode === 'login' ? (
            <>
              <h1>أهلًا بعودتك</h1>
              <p className="auth-subtitle">
                سجّل دخولك لإدارة منصة Motion والبرامج التدريبية.
              </p>
              <Notice text={!error ? localNotice || notice : ''} />
              <ErrorNotice error={error} />
              <form onSubmit={submit}>
                <fieldset disabled={submitting}>
                  <div className="form-stack">
                    <Field label="البريد الإلكتروني">
                      <input
                        type="email"
                        name="email"
                        dir="ltr"
                        placeholder="admin@motion.app"
                        autoComplete="username"
                        required
                      />
                    </Field>
                    <Field label="كلمة المرور">
                      <input
                        type="password"
                        name="password"
                        dir="ltr"
                        placeholder="••••••••"
                        autoComplete="current-password"
                        required
                      />
                    </Field>
                  </div>
                  <button
                    className="button primary auth-submit"
                    type="submit"
                    disabled={submitting}
                  >
                    <ButtonContent busy={submitting}>
                      <span>تسجيل الدخول</span>
                      <ArrowLeft size={18} aria-hidden="true" />
                    </ButtonContent>
                  </button>
                </fieldset>
              </form>
              <div
                className="actions"
                style={{ justifyContent: 'center', marginTop: 12 }}
              >
                <button
                  type="button"
                  className="back-link"
                  onClick={() => {
                    setError(null);
                    setLocalNotice('');
                    setMode('forgot');
                  }}
                >
                  نسيت كلمة المرور؟
                </button>
              </div>
            </>
          ) : mode === 'forgot' ? (
            <>
              <h1>استعادة كلمة المرور</h1>
              <p className="auth-subtitle">
                أدخل بريد حساب الإدارة لإرسال رمز التحقق المكون من 6 أرقام.
              </p>
              <Notice text={!error ? localNotice : ''} />
              <ErrorNotice error={error} />
              <form onSubmit={handleRequestReset}>
                <fieldset disabled={submitting}>
                  <div className="form-stack">
                    <Field label="البريد الإلكتروني">
                      <input
                        type="email"
                        dir="ltr"
                        placeholder="admin@motion.app"
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        required
                      />
                    </Field>
                  </div>
                  <button
                    className="button primary auth-submit"
                    type="submit"
                    disabled={submitting}
                  >
                    <ButtonContent busy={submitting}>
                      <span>إرسال رمز التحقق</span>
                    </ButtonContent>
                  </button>
                </fieldset>
              </form>
              <div
                className="actions"
                style={{ justifyContent: 'center', marginTop: 12 }}
              >
                <button
                  type="button"
                  className="back-link"
                  onClick={() => {
                    setError(null);
                    setMode('login');
                  }}
                >
                  العودة لتسجيل الدخول
                </button>
              </div>
            </>
          ) : mode === 'verify' ? (
            <>
              <h1>تأكيد رمز الاستعادة</h1>
              <p className="auth-subtitle">
                أدخل الرمز المكون من 6 أرقام المُرسل إلى بريدك الإلكتروني.
              </p>
              <Notice text={!error ? localNotice : ''} />
              <ErrorNotice error={error} />
              <form onSubmit={handleVerifyReset}>
                <fieldset disabled={submitting}>
                  <div className="form-stack">
                    <Field label="رمز التحقق (6 أرقام)">
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="\d{6}"
                        maxLength="6"
                        dir="ltr"
                        placeholder="123456"
                        value={resetCode}
                        onChange={(e) => setResetCode(e.target.value)}
                        required
                      />
                    </Field>
                  </div>
                  <button
                    className="button primary auth-submit"
                    type="submit"
                    disabled={submitting}
                  >
                    <ButtonContent busy={submitting}>
                      <span>تأكيد الرمز</span>
                    </ButtonContent>
                  </button>
                </fieldset>
              </form>
              <div
                className="actions"
                style={{ justifyContent: 'center', marginTop: 12 }}
              >
                <button
                  type="button"
                  className="back-link"
                  onClick={() => {
                    setError(null);
                    setMode('forgot');
                  }}
                >
                  تغيير البريد أو إعادة الإرسال
                </button>
              </div>
            </>
          ) : (
            <>
              <h1>تعيين كلمة مرور جديدة</h1>
              <p className="auth-subtitle">
                أدخل كلمة مرور قوية جديدة لا تقل عن 8 أحرف وتتضمن رقماً ورمزاً
                واحداً على الأقل.
              </p>
              <Notice text={!error ? localNotice : ''} />
              <ErrorNotice error={error} />
              <form onSubmit={handleCompleteReset}>
                <fieldset disabled={submitting}>
                  <div className="form-stack">
                    <Field label="كلمة المرور الجديدة">
                      <input
                        type="password"
                        dir="ltr"
                        minLength="8"
                        maxLength="128"
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        required
                      />
                    </Field>
                    <Field label="تأكيد كلمة المرور الجديدة">
                      <input
                        type="password"
                        dir="ltr"
                        minLength="8"
                        maxLength="128"
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        required
                      />
                    </Field>
                  </div>
                  <button
                    className="button primary auth-submit"
                    type="submit"
                    disabled={submitting}
                  >
                    <ButtonContent busy={submitting}>
                      <span>حفظ كلمة المرور الجديدة</span>
                    </ButtonContent>
                  </button>
                </fieldset>
              </form>
            </>
          )}
          <div className="auth-foot">وصول محصور بحساب مدير النظام المعتمد</div>
        </div>
      </section>
    </main>
  );
}

const LIBRARY_PAGE_SIZE = 10;

function LibraryPage({
  section,
  api,
  realtimeTick = 0,
  onCreate,
  onOpen,
  onNotice,
}) {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState(null);
  const [page, setPage] = useState(0);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [videoFilter, setVideoFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState(null);
  const [reload, setReload] = useState(0);
  const [ingredientModal, setIngredientModal] = useState(null);
  const [allergenOptions, setAllergenOptions] = useState([]);
  const loadedOnce = useRef(false);

  useEffect(() => {
    if (section.key !== 'ingredients') return;
    let active = true;
    api('/references/allergens')
      .then((res) => {
        if (active) setAllergenOptions(res.items || []);
      })
      .catch(() => {
        if (active) setAllergenOptions([]);
      });
    return () => {
      active = false;
    };
  }, [api, section.key, realtimeTick]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(0);
    }, 280);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    if (!loadedOnce.current) setLoading(true);
    else setFetching(true);
    setError(null);

    fetchPage(api, `/admin/${section.key}`, {
      limit: LIBRARY_PAGE_SIZE,
      offset: page * LIBRARY_PAGE_SIZE,
      search,
      status: filter,
      extra: {
        ...(!filter && section.key !== 'programs'
          ? { includeArchived: 'false' }
          : {}),
        ...(section.key === 'exercises' && videoFilter
          ? { hasVideo: videoFilter }
          : {}),
      },
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        const nextItems = (res.items || []).map((item) => ({
          ...item,
          title: item.title || item.content?.title || item.slug,
          status: item.archived ? 'ARCHIVED' : item.status || 'PUBLISHED',
        }));
        loadedOnce.current = true;
        setItems(nextItems);
        setTotal(typeof res.total === 'number' ? res.total : nextItems.length);
        setSummary(res.summary || null);
      })
      .catch((reason) => {
        if (controller.signal.aborted || reason?.name === 'AbortError') return;
        setError(reason);
      })
      .finally(() => {
        if (controller.signal.aborted) return;
        setLoading(false);
        setFetching(false);
      });

    return () => controller.abort();
  }, [
    section.key,
    api,
    page,
    search,
    filter,
    videoFilter,
    reload,
    realtimeTick,
  ]);

  const statusFilters =
    section.key === 'ingredients' ||
    section.key === 'foods' ||
    section.key === 'exercises'
      ? []
      : section.key === 'food-sections' || section.key === 'meals'
        ? ['DRAFT', 'PUBLISHED']
        : ['DRAFT', 'PUBLISHED', 'ARCHIVED'];

  const exerciseCoveragePercent =
    section.key === 'exercises' && summary?.totalActive > 0
      ? Math.round((summary.withVideo / summary.totalActive) * 100)
      : 0;

  return (
    <>
      <header className="page-heading">
        <div>
          <h1>{section.label}</h1>
          <p>{section.intro}</p>
        </div>
        <button
          className="button primary"
          type="button"
          onClick={() =>
            section.key === 'ingredients'
              ? setIngredientModal({ mode: 'create', item: null })
              : onCreate()
          }
        >
          <Plus size={18} /> إضافة {section.singular}
        </button>
      </header>
      {section.key === 'exercises' && summary && (
        <section
          className="exercise-coverage-bar"
          aria-label="تغطية الفيديوهات للتمارين"
        >
          <div className="exercise-coverage-info">
            <Film size={18} aria-hidden="true" />
            <div>
              <strong>
                تغطية الفيديوهات التوضيحية:{' '}
                <span className="numeric">
                  {summary.withVideo} / {summary.totalActive}
                </span>{' '}
                تمرين ({exerciseCoveragePercent}%)
              </strong>
              <small>
                {summary.withoutVideo > 0
                  ? `متبقي ${summary.withoutVideo} تمرين بدون فيديو توضيحي.`
                  : 'جميع تمارين الجيم النشطة مرتبطة بفيديوهات توضيحية!'}
              </small>
            </div>
          </div>
          <div className="exercise-coverage-track" aria-hidden="true">
            <div
              className="exercise-coverage-fill"
              style={{ width: `${exerciseCoveragePercent}%` }}
            />
          </div>
        </section>
      )}
      <ContentList
        label={section.label}
        singular={section.singular}
        items={items}
        total={total}
        page={page}
        pageSize={LIBRARY_PAGE_SIZE}
        onPageChange={setPage}
        search={searchInput}
        onSearchChange={setSearchInput}
        filter={filter}
        onFilterChange={(nextFilter) => {
          setFilter(nextFilter);
          setPage(0);
        }}
        extraControls={
          section.key === 'exercises' ? (
            <div
              className="filter-tabs"
              role="group"
              aria-label="تصفية حسب ارتباط الفيديو"
            >
              {[
                ['', 'كل الفيديوهات'],
                [
                  'true',
                  summary
                    ? `مرتبط بفيديو (${summary.withVideo})`
                    : 'مرتبط بفيديو',
                ],
                [
                  'false',
                  summary
                    ? `بدون فيديو (${summary.withoutVideo})`
                    : 'بدون فيديو',
                ],
              ].map(([val, text]) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={videoFilter === val}
                  onClick={() => {
                    setVideoFilter(val);
                    setPage(0);
                  }}
                >
                  {text}
                </button>
              ))}
            </div>
          ) : null
        }
        hasExtraFilter={section.key === 'exercises' && Boolean(videoFilter)}
        columns={columns[section.key]}
        isLoading={loading}
        isFetching={fetching}
        onCreate={() =>
          section.key === 'ingredients'
            ? setIngredientModal({ mode: 'create', item: null })
            : onCreate()
        }
        onOpen={(id) => {
          if (section.key === 'ingredients') {
            const found = items.find((entry) => entry.id === id) || { id };
            setIngredientModal({ mode: 'edit', item: found });
            return;
          }
          onOpen(id);
        }}
        error={error}
        onRetry={() => {
          setError(null);
          setLoading(true);
          setReload((value) => value + 1);
        }}
        statusFilters={statusFilters}
        showStatus={statusFilters.length > 0}
      />
      {section.key === 'ingredients' && ingredientModal && (
        <Suspense fallback={null}>
          <IngredientEditorDialog
            api={api}
            item={ingredientModal.item}
            allergenOptions={allergenOptions}
            onClose={() => setIngredientModal(null)}
            onSaved={(_saved, wasEditing) => {
              setIngredientModal(null);
              setReload((value) => value + 1);
              onNotice?.(
                wasEditing
                  ? 'تم تحديث بيانات المكوّن بنجاح.'
                  : 'تمت إضافة المكوّن بنجاح.',
              );
            }}
            onDeleted={() => {
              setIngredientModal(null);
              setReload((value) => value + 1);
              onNotice?.('تم حذف المكوّن نهائياً من النظام.');
            }}
          />
        </Suspense>
      )}
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);

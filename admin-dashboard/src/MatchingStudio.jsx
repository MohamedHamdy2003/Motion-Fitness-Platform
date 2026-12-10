import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Play,
  RotateCcw,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { getCachedReference, listAll } from './api';
import { readableCode } from './program';
import {
  ButtonContent,
  CustomSelect,
  ErrorNotice,
  Field,
  Notice,
  Status,
} from './ui';

const DEFAULT_INSTRUCTIONS =
  'Compare all eligible candidate programs against the user profile and BMI context. When multiple candidates share the same primaryGoal, trainingDaysPerWeek, and supportedLevels, prefer candidates whose idealLevel, description, intendedAudience, and approvedHints best align with the user fitnessLevel, current weight vs target weight delta, and training focus.';

const DEFAULT_MODEL = 'google/gemini-3.5-flash-lite';

const MATCHING_CODE_LABELS = {
  GOAL_MATCH: 'تطابق الهدف الأساسي',
  LEVEL_MATCH: 'تطابق مستوى اللياقة',
  SCHEDULE_MATCH: 'تطابق أيام التدريب الأسبوعية',
  EXACT_ELIGIBILITY_MATCH: 'تطابق كامل مع شروط البرنامج',
  HINT_ALIGNMENT: 'توافق مع تلميح البرنامج',
  RULE_PREFERENCE: 'أولوية حسب قواعد المطابقة',
  SINGLE_ELIGIBLE_CANDIDATE: 'البرنامج الوحيد المؤهل',
  AI_MATCHING_NOT_CONFIGURED:
    'خدمة المطابقة بالذكاء الاصطناعي غير مُعدّة حالياً',
  AI_MATCHING_UNAVAILABLE: 'تعذر الوصول إلى خدمة المطابقة الذكية مؤقتاً',
  MATCHING_INVALID_OUTPUT: 'أرجع محرك الذكاء الاصطناعي مخرجات غير صالحة',
  MATCHING_CONTEXT_TOO_LARGE: 'سياق المطابقة يتجاوز الحد المسموح به',
  NO_ELIGIBLE_PROGRAMS: 'لا توجد برامج منشورة مطابقة لبيانات المتدرب',
  NO_ACTIVE_RULESET: 'لا توجد قواعد مطابقة منشورة ونشطة حالياً',
};

function matchingCodeLabel(code) {
  const key = String(code || '')
    .trim()
    .toUpperCase();
  return MATCHING_CODE_LABELS[key] || code;
}

function generateInstructionVersion() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `gemini-matching-${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
}

function simulationStatusMeta(status) {
  if (status === 'MATCH')
    return { tone: 'PUBLISHED', label: 'تم اختيار البرنامج' };
  if (status === 'NO_MATCH')
    return { tone: 'DRAFT', label: 'لا يوجد برنامج مطابق' };
  if (status === 'STALE')
    return { tone: 'DRAFT', label: 'تغيّرت البيانات أثناء المحاكاة' };
  if (status === 'TIMEOUT')
    return { tone: 'DRAFT', label: 'انتهت مهلة الانتظار' };
  if (status === 'FAILED') return { tone: 'ARCHIVED', label: 'فشلت المحاكاة' };
  return { tone: 'INFO', label: 'قيد المعالجة…' };
}

export function MatchingStudio({ api, onDirty, realtimeTick = 0 }) {
  const [activeRuleset, setActiveRuleset] = useState(null);
  const [instructions, setInstructions] = useState(DEFAULT_INSTRUCTIONS);
  const [options, setOptions] = useState({
    goals: [],
    levels: [],
    genders: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [simProfile, setSimProfile] = useState({
    primaryGoal: 'FAT_LOSS',
    fitnessLevel: 'BEGINNER',
    trainingDaysPerWeek: 3,
    gender: 'MALE',
    age: 26,
    heightCm: 178,
    weightKg: 88,
    targetWeightKg: 76,
  });
  const [simulating, setSimulating] = useState(false);
  const [rewriting, setRewriting] = useState(false);
  const [rewritePreview, setRewritePreview] = useState(null);
  const simAbortRef = useRef(null);
  const rewriteAbortRef = useRef(null);
  const loadedRulesetIdRef = useRef(null);
  const isDirtyRef = useRef(false);

  useEffect(() => {
    return () => {
      simAbortRef.current?.abort();
      rewriteAbortRef.current?.abort();
    };
  }, []);
  const [simResult, setSimResult] = useState(null);
  const [reload, setReload] = useState(0);

  const isDirty =
    !loading &&
    instructions.trim() !==
      (activeRuleset?.instructions ?? DEFAULT_INSTRUCTIONS).trim();

  useEffect(() => {
    isDirtyRef.current = isDirty;
    onDirty?.(isDirty);
    return () => onDirty?.(false);
  }, [isDirty, onDirty]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      listAll(api, '/admin/matching/rulesets'),
      getCachedReference(api, '/references/primary-goals'),
      getCachedReference(api, '/references/fitness-levels'),
      getCachedReference(api, '/references/genders'),
    ])
      .then(([loadedRulesets, goals, levels, genders]) => {
        if (!alive) return;
        const current =
          loadedRulesets.find((r) => r.active) || loadedRulesets[0] || null;
        setActiveRuleset(current);
        if (
          current?.instructions &&
          loadedRulesetIdRef.current !== current.id &&
          (!isDirtyRef.current || loadedRulesetIdRef.current === null)
        ) {
          loadedRulesetIdRef.current = current.id;
          setInstructions(current.instructions);
        } else if (current?.id && loadedRulesetIdRef.current === null) {
          loadedRulesetIdRef.current = current.id;
        }
        setOptions({
          goals: goals.items || [],
          levels: levels.items || [],
          genders: genders.items || [],
        });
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
  }, [api, reload, realtimeTick]);

  async function handleSaveAndActivate(event) {
    event.preventDefault();
    const trimmed = instructions.trim();
    if (trimmed.length < 20) {
      setError(new Error('يرجى كتابة قواعد مطابقة لا تقل عن 20 حرفاً.'));
      return;
    }
    setError(null);
    setNotice('');
    setSaving(true);
    try {
      const created = await api('/admin/matching/rulesets', {
        method: 'POST',
        body: {
          instructionVersion: generateInstructionVersion(),
          model: activeRuleset?.model || DEFAULT_MODEL,
          instructions: trimmed,
        },
      });
      await api(`/admin/matching/rulesets/${created.id}/publish`, {
        method: 'POST',
        body: {
          qualityApproved: true,
          evaluationReference: 'admin-portal-active-instructions',
        },
      });
      loadedRulesetIdRef.current = created.id;
      setNotice('تم حفظ وتفعيل قواعد المطابقة بنجاح.');
      setRewritePreview(null);
      setReload((v) => v + 1);
    } catch (reason) {
      setError(reason);
    } finally {
      setSaving(false);
    }
  }

  async function handleRewriteRules() {
    const trimmed = instructions.trim();
    if (trimmed.length < 5) {
      setError(
        new Error('يرجى كتابة مسودة لقواعد المطابقة أولاً (5 أحرف على الأقل).'),
      );
      return;
    }
    setError(null);
    setNotice('');
    rewriteAbortRef.current?.abort();
    const controller = new AbortController();
    rewriteAbortRef.current = controller;
    setRewriting(true);
    try {
      const preview = await api('/admin/matching/rulesets/rewrite', {
        method: 'POST',
        signal: controller.signal,
        body: { instructions: trimmed },
      });
      if (!controller.signal.aborted) {
        setRewritePreview(preview);
      }
    } catch (reason) {
      if (reason?.name === 'AbortError' || controller.signal.aborted) return;
      setError(reason);
    } finally {
      if (!controller.signal.aborted) setRewriting(false);
    }
  }

  function applyRewrittenRules() {
    if (!rewritePreview?.rewrittenInstructions) return;
    setInstructions(rewritePreview.rewrittenInstructions);
    setRewritePreview(null);
    setNotice(
      'تم نقل القواعد المنسّقة إلى المحرر. راجعها ثم اضغط «حفظ وتفعيل القواعد» وجرّبها في المحاكي.',
    );
  }

  async function handleSimulate(event) {
    event.preventDefault();
    if (!activeRuleset?.id) {
      setError(
        new Error('يرجى حفظ وتفعيل قواعد المطابقة أولاً قبل تشغيل المحاكاة.'),
      );
      return;
    }
    setError(null);
    setNotice('');
    simAbortRef.current?.abort();
    const controller = new AbortController();
    simAbortRef.current = controller;
    setSimulating(true);
    setSimResult(null);
    try {
      const run = await api(
        `/admin/matching/rulesets/${activeRuleset.id}/simulate`,
        {
          method: 'POST',
          signal: controller.signal,
          body: {
            ...simProfile,
            trainingDaysPerWeek: Number(simProfile.trainingDaysPerWeek),
            age: Number(simProfile.age),
            heightCm: Number(simProfile.heightCm),
            weightKg: Number(simProfile.weightKg),
            targetWeightKg: Number(simProfile.targetWeightKg),
          },
        },
      );
      let detail = await api(`/admin/matching/runs/${run.runId}`, {
        signal: controller.signal,
      });
      for (let i = 0; i < 16; i++) {
        if (controller.signal.aborted) return;
        if (detail.status !== 'PENDING' && detail.status !== 'PROCESSING') {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
        if (controller.signal.aborted) return;
        detail = await api(`/admin/matching/runs/${run.runId}`, {
          signal: controller.signal,
        });
      }
      if (detail.status === 'PENDING' || detail.status === 'PROCESSING') {
        detail = { ...detail, status: 'TIMEOUT' };
      }
      if (!controller.signal.aborted) setSimResult(detail);
    } catch (reason) {
      if (reason?.name === 'AbortError' || controller.signal.aborted) return;
      setError(reason);
    } finally {
      if (!controller.signal.aborted) setSimulating(false);
    }
  }

  if (loading) {
    return (
      <div className="loading-list" role="status">
        <span className="spinner" /> جارٍ تحميل قواعد المطابقة والمحاكي…
      </div>
    );
  }

  return (
    <>
      <header className="page-heading">
        <div>
          <h1>قواعد المطابقة والمحاكي</h1>
          <p>
            تعديل ومراجعة قواعد اختيار البرامج النشطة وتجربة المطابقة على ملفات
            افتراضية دون التأثير على أي متدرب حقيقي.
          </p>
        </div>
      </header>
      <ErrorNotice error={error} />
      <Notice text={notice} />

      <div className="matching-stack">
        <section className="editor-panel">
          <div className="editor-body">
            <div className="section-heading">
              <div>
                <h2>قواعد المطابقة</h2>
                <p>
                  التوجيهات التي يعتمد عليها الذكاء الاصطناعي للمفاضلة بين
                  البرامج المؤهلة لكل متدرب جديد.
                </p>
              </div>
              {activeRuleset ? (
                <Status
                  value={activeRuleset.active ? 'PUBLISHED' : 'DRAFT'}
                  customLabel={activeRuleset.active ? 'مفعّلة الآن' : 'مسودة'}
                />
              ) : (
                <Status value="DRAFT" customLabel="غير مفعّلة بعد" />
              )}
            </div>

            <form onSubmit={handleSaveAndActivate}>
              <Field
                hint="يمكنك كتابة القواعد بالعربية أو الإنجليزية ثم الضغط على «مراجعة وصياغة بالذكاء الاصطناعي» لتنظيمها وكشف أي تعارضات قبل الحفظ."
                full
              >
                <textarea
                  aria-label="قواعد المطابقة"
                  dir="auto"
                  rows="9"
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  required
                />
              </Field>
              <div className="actions panel-spaced-sm">
                <button
                  type="submit"
                  className="button primary"
                  disabled={
                    saving ||
                    rewriting ||
                    (!isDirty && Boolean(activeRuleset?.active))
                  }
                >
                  <ButtonContent busy={saving}>
                    <CheckCircle2 size={17} aria-hidden="true" />
                    <span>حفظ وتفعيل القواعد</span>
                  </ButtonContent>
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={
                    rewriting || saving || instructions.trim().length < 5
                  }
                  onClick={() => void handleRewriteRules()}
                >
                  <ButtonContent busy={rewriting}>
                    <Wand2 size={16} aria-hidden="true" />
                    <span>مراجعة وصياغة بالذكاء الاصطناعي</span>
                  </ButtonContent>
                </button>
                {isDirty && activeRuleset?.instructions && (
                  <button
                    type="button"
                    className="button secondary"
                    disabled={saving || rewriting}
                    onClick={() => {
                      setInstructions(activeRuleset.instructions);
                      setRewritePreview(null);
                      setNotice('تم التراجع واستعادة قواعد المطابقة المفعّلة.');
                    }}
                  >
                    <RotateCcw size={15} aria-hidden="true" />
                    <span>التراجع للقواعد المفعّلة</span>
                  </button>
                )}
              </div>
            </form>

            {rewritePreview && (
              <div
                className="rules-rewrite-preview schedule-section"
                role="region"
                aria-label="معاينة مراجعة وإعادة صياغة قواعد المطابقة"
              >
                <div className="candidate-header">
                  <h3>
                    <Wand2 size={16} className="heading-icon" />
                    معاينة الصياغة المقترحة بالذكاء الاصطناعي
                  </h3>
                  <Status
                    value={
                      rewritePreview.conflicts?.length > 0
                        ? 'DRAFT'
                        : 'PUBLISHED'
                    }
                    customLabel={
                      rewritePreview.conflicts?.length > 0
                        ? `تم كشف ${rewritePreview.conflicts.length} ${rewritePreview.conflicts.length === 1 ? 'تعارض' : 'تعارضات'}`
                        : 'متوافقة مع قيود النظام'
                    }
                  />
                </div>

                {rewritePreview.conflicts?.length > 0 && (
                  <div className="rewrite-conflicts" role="alert">
                    <div className="rewrite-subhead is-warning">
                      <AlertTriangle size={15} aria-hidden="true" />
                      <span>
                        تعارضات وملاحظات تم اكتشافها وتصحيحها تلقائياً
                      </span>
                    </div>
                    <ul className="rewrite-conflict-list">
                      {rewritePreview.conflicts.map((conflict, idx) => (
                        <li key={idx} className="rewrite-conflict-item">
                          <div className="rewrite-conflict-excerpt">
                            «{conflict.originalExcerpt}»
                          </div>
                          <div className="rewrite-conflict-detail">
                            <strong>السبب:</strong> {conflict.reason}
                          </div>
                          <div className="rewrite-conflict-detail">
                            <strong>التصحيح:</strong> {conflict.resolution}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="rewrite-sections">
                  <div className="rewrite-subhead">
                    القواعد المقسّمة والمنسّقة للموديل (قاعدة في كل سطر)
                  </div>
                  <div className="rewrite-section-cards">
                    {(rewritePreview.sections || []).map((section, sIdx) => (
                      <div
                        key={sIdx}
                        className="rewrite-section-card"
                        dir="ltr"
                      >
                        <div className="rewrite-section-title">
                          [{section.title}]
                        </div>
                        <ol className="rewrite-rule-list">
                          {(section.rules || []).map((rule, rIdx) => (
                            <li key={rIdx}>{rule}</li>
                          ))}
                        </ol>
                      </div>
                    ))}
                  </div>
                </div>

                {rewritePreview.improvements?.length > 0 && (
                  <div className="rewrite-improvements">
                    <div className="rewrite-subhead">التحسينات المطبّقة</div>
                    <ul>
                      {rewritePreview.improvements.map((item, idx) => (
                        <li key={idx}>
                          <Check size={14} aria-hidden="true" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="actions panel-spaced-sm">
                  <button
                    type="button"
                    className="button primary"
                    onClick={applyRewrittenRules}
                  >
                    <Check size={16} aria-hidden="true" />
                    <span>اعتماد الصياغة في المحرر</span>
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => setRewritePreview(null)}
                  >
                    <X size={16} aria-hidden="true" />
                    <span>تجاهل المعاينة</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        <hr className="matching-divider" aria-hidden="true" />

        <section className="editor-panel">
          <div className="editor-body">
            <div className="section-heading">
              <div>
                <h2>
                  <Sparkles size={17} className="heading-icon" />
                  محاكي المطابقة التفاعلي
                </h2>
                <p>
                  اختبر ترشيح البرامج واختيار الذكاء الاصطناعي الفعلي باستخدام
                  قواعد المطابقة المفعّلة حالياً.
                </p>
              </div>
            </div>
            {isDirty && (
              <div className="sim-dirty-notice" role="status">
                <AlertTriangle size={15} aria-hidden="true" />
                <span>
                  لديك تعديلات غير محفوظة في «قواعد المطابقة» — المحاكي يختبر
                  القواعد المفعّلة حالياً فقط. اضغط «حفظ وتفعيل القواعد» أعلاه
                  أولاً لاختبار التعديلات الجديدة.
                </span>
              </div>
            )}
            <form onSubmit={handleSimulate}>
              <div className="field-grid sim-field-grid">
                <Field label="الهدف الأساسي">
                  <CustomSelect
                    value={simProfile.primaryGoal}
                    onChange={(value) =>
                      setSimProfile({
                        ...simProfile,
                        primaryGoal: value,
                      })
                    }
                    options={options.goals.map((g) => ({
                      value: g.code,
                      label: `${readableCode(g.code)} (${g.label})`,
                    }))}
                  />
                </Field>
                <Field label="مستوى اللياقة">
                  <CustomSelect
                    value={simProfile.fitnessLevel}
                    onChange={(value) =>
                      setSimProfile({
                        ...simProfile,
                        fitnessLevel: value,
                      })
                    }
                    options={options.levels.map((l) => ({
                      value: l.code,
                      label: readableCode(l.code),
                    }))}
                  />
                </Field>
                <Field label="أيام التدريب أسبوعياً">
                  <CustomSelect
                    value={String(simProfile.trainingDaysPerWeek)}
                    onChange={(value) =>
                      setSimProfile({
                        ...simProfile,
                        trainingDaysPerWeek: Number(value),
                      })
                    }
                    options={[2, 3, 4, 5, 6].map((d) => ({
                      value: String(d),
                      label: `${d} أيام / أسبوع`,
                    }))}
                  />
                </Field>
                <Field label="النوع">
                  <CustomSelect
                    value={simProfile.gender}
                    onChange={(value) =>
                      setSimProfile({ ...simProfile, gender: value })
                    }
                    options={options.genders.map((g) => ({
                      value: g.code,
                      label: readableCode(g.code),
                    }))}
                  />
                </Field>
                <Field label="العمر">
                  <input
                    type="number"
                    min="18"
                    max="100"
                    value={simProfile.age}
                    onChange={(e) =>
                      setSimProfile({
                        ...simProfile,
                        age: Number(e.target.value),
                      })
                    }
                  />
                </Field>
                <Field label="الطول (سم)">
                  <input
                    type="number"
                    min="100"
                    max="250"
                    value={simProfile.heightCm}
                    onChange={(e) =>
                      setSimProfile({
                        ...simProfile,
                        heightCm: Number(e.target.value),
                      })
                    }
                  />
                </Field>
                <Field label="الوزن الحالي (كجم)">
                  <input
                    type="number"
                    min="30"
                    max="300"
                    value={simProfile.weightKg}
                    onChange={(e) =>
                      setSimProfile({
                        ...simProfile,
                        weightKg: Number(e.target.value),
                      })
                    }
                  />
                </Field>
                <Field label="الوزن المستهدف (كجم)">
                  <input
                    type="number"
                    min="30"
                    max="300"
                    value={simProfile.targetWeightKg}
                    onChange={(e) =>
                      setSimProfile({
                        ...simProfile,
                        targetWeightKg: Number(e.target.value),
                      })
                    }
                  />
                </Field>
              </div>
              <div className="actions panel-spaced-sm">
                <button
                  type="submit"
                  className="button primary"
                  disabled={!activeRuleset?.id || simulating}
                >
                  <ButtonContent busy={simulating}>
                    <Play size={16} aria-hidden="true" />
                    <span>تشغيل المحاكاة</span>
                  </ButtonContent>
                </button>
              </div>
            </form>

            {simResult &&
              (() => {
                const badge = simulationStatusMeta(simResult.status);
                return (
                  <div className="sim-result schedule-section">
                    <div className="candidate-header">
                      <h3>نتيجة المحاكاة</h3>
                      <Status value={badge.tone} customLabel={badge.label} />
                    </div>
                    <p className="inline-help">
                      مؤشر كتلة الجسم (BMI):{' '}
                      <strong dir="ltr">
                        {simResult.metrics_snapshot?.bmi}
                      </strong>{' '}
                      · البرامج المرشحة:{' '}
                      <strong>{simResult.candidates?.length || 0}</strong>
                    </p>
                    {simResult.candidates?.length > 0 && (
                      <div className="candidate-cards">
                        {simResult.candidates.map((c) => {
                          const isSelected =
                            simResult.decision?.selectedProgramVersionId ===
                            c.id;
                          return (
                            <div
                              key={c.id}
                              className={`exercise-row ${isSelected ? 'selected-candidate' : ''}`}
                            >
                              <div className="candidate-header">
                                <strong>{c.title}</strong>
                                {isSelected && (
                                  <span className="status published">
                                    اختيار الذكاء الاصطناعي
                                  </span>
                                )}
                              </div>
                              <p className="inline-help">{c.description}</p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {simResult.decision?.reasonCodes?.length > 0 && (
                      <p className="inline-help">
                        أسباب الاختيار:{' '}
                        <span>
                          {simResult.decision.reasonCodes
                            .map(matchingCodeLabel)
                            .join(' · ')}
                        </span>
                      </p>
                    )}
                    {simResult.failure_code && (
                      <p className="inline-help">
                        سبب التعذر:{' '}
                        <strong>
                          {matchingCodeLabel(simResult.failure_code)}
                        </strong>
                      </p>
                    )}
                  </div>
                );
              })()}
          </div>
        </section>
      </div>
    </>
  );
}

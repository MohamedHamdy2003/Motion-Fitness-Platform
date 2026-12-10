import { describe, it, expect, vi } from 'vitest';
const generate = vi.hoisted(() => vi.fn());
vi.mock('@mastra/core/mastra', () => ({
  Mastra: class {
    constructor(private options: any) {}
    getAgent() {
      return this.options.agents.aiRewriter;
    }
  },
}));
vi.mock('@mastra/core/agent', () => ({
  Agent: class {
    generate = generate;
  },
}));
import { rewrite, inputSchema } from '../src/agents/ai-rewriter';
import { extractTokenUsage } from '../src/agents/usage';
describe('private injury and program-hints rewriter', () => {
  it('returns validated structured output with versions for injury descriptions', async () => {
    generate.mockResolvedValue({
      object: { description: 'My left knee hurts occasionally.' },
    });
    expect(
      await rewrite('fixture/model', {
        mode: 'INJURY_DESCRIPTION',
        body_area_code: 'KNEE',
        side: 'LEFT',
        description: 'left knee hurts sometimes',
      }),
    ).toEqual({
      description: 'My left knee hurts occasionally.',
      modelVersion: 'fixture/model',
      instructionVersion: 'injury-rewrite-v1',
    });
  });

  it('extracts structured program hints with conflicts and improvements in PROGRAM_HINTS mode', async () => {
    generate.mockResolvedValueOnce({
      object: {
        summary:
          'Three-day full-body gym fat loss template with joint-friendly movements.',
        intendedAudience:
          'Beginner and intermediate gym trainees seeking steady fat loss',
        suitabilityNotes: [
          'Joint-friendly lower body gym progressions',
          'Balanced 3-day gym schedule',
        ],
        ambiguities: [],
        unsupportedClaims: ['يضمن خسارة 10 كجم خلال شهر'],
        conflicts: [
          {
            originalExcerpt: 'يضمن خسارة 10 كجم خلال شهر',
            reason: 'لا يجوز تضمين وعود مضمونة لخسارة الوزن أو نتائج طبية.',
            resolution:
              'تمت إزالة الوعد المضمون واستبداله بوصف واقعي لفقدان الدهون التدريجي.',
          },
        ],
        improvements: [
          'تنظيم التلميح إلى ملخص وفئة مستهدفة ونقاط ملاءمة واضحة للمطابق الذكي.',
        ],
      },
    });
    const result = await rewrite('google/gemini-2.5-flash', {
      mode: 'PROGRAM_HINTS',
      title: 'Fat Loss Foundation 3D',
      description: 'Three days of gym metabolic resistance training.',
      primaryGoal: 'FAT_LOSS',
      supportedLevels: ['BEGINNER', 'INTERMEDIATE'],
      trainingDaysPerWeek: 3,
      intendedAudience: 'Beginner and intermediate gym trainees',
      originalText:
        'ممتاز للمبتدئين 3 أيام في الجيم ويضمن خسارة 10 كجم خلال شهر.',
    });
    expect(result).toEqual({
      structuredHints: {
        summary:
          'Three-day full-body gym fat loss template with joint-friendly movements.',
        intendedAudience:
          'Beginner and intermediate gym trainees seeking steady fat loss',
        suitabilityNotes: [
          'Joint-friendly lower body gym progressions',
          'Balanced 3-day gym schedule',
        ],
        ambiguities: [],
        unsupportedClaims: ['يضمن خسارة 10 كجم خلال شهر'],
      },
      rewrittenText:
        '[Summary]\n' +
        'Three-day full-body gym fat loss template with joint-friendly movements.\n\n' +
        '[Intended Audience]\n' +
        'Beginner and intermediate gym trainees seeking steady fat loss\n\n' +
        '[Suitability Notes]\n' +
        '1. Joint-friendly lower body gym progressions\n' +
        '2. Balanced 3-day gym schedule',
      conflicts: [
        {
          originalExcerpt: 'يضمن خسارة 10 كجم خلال شهر',
          reason: 'لا يجوز تضمين وعود مضمونة لخسارة الوزن أو نتائج طبية.',
          resolution:
            'تمت إزالة الوعد المضمون واستبداله بوصف واقعي لفقدان الدهون التدريجي.',
        },
      ],
      improvements: [
        'تنظيم التلميح إلى ملخص وفئة مستهدفة ونقاط ملاءمة واضحة للمطابق الذكي.',
      ],
      modelVersion: 'google/gemini-2.5-flash',
      instructionVersion: 'program-hints-rewrite-v1',
    });
  });

  it('structures matching rules into clean sections and reports conflicts in MATCHING_RULES mode', async () => {
    generate.mockResolvedValueOnce({
      object: {
        sections: [
          {
            title: 'Tie-Breaking Priority',
            rules: [
              'Prefer candidates whose idealLevel matches the user fitnessLevel.',
              'Align candidate description and approvedHints with the gap between weightKg and targetWeightKg.',
            ],
          },
          {
            title: 'BMI Context',
            rules: [
              'Use elevated metrics.bmi only as soft context to prefer joint-friendly candidates without excluding any user.',
            ],
          },
        ],
        conflicts: [
          {
            originalExcerpt: 'استبعد أي شخص BMI فوق 35',
            reason:
              'مؤشر كتلة الجسم BMI معلومة سياقية فقط ولا يجوز استخدامه للاستبعاد.',
            resolution:
              'تمت إعادة صياغته كتفضيل مرن للبرامج اللطيفة على المفاصل دون استبعاد.',
          },
        ],
        improvements: [
          'تقسيم التعليمات إلى أقسام واضحة وقاعدة واحدة محددة في كل سطر.',
        ],
      },
    });
    const result = await rewrite('google/gemini-2.5-flash', {
      mode: 'MATCHING_RULES',
      instructions:
        'استبعد أي شخص BMI فوق 35 وفضّل البرامج القريبة من مستوى المتدرب وهدفه.',
    });
    expect(result).toEqual({
      rewrittenInstructions:
        '[Tie-Breaking Priority]\n' +
        '1. Prefer candidates whose idealLevel matches the user fitnessLevel.\n' +
        '2. Align candidate description and approvedHints with the gap between weightKg and targetWeightKg.\n\n' +
        '[BMI Context]\n' +
        '1. Use elevated metrics.bmi only as soft context to prefer joint-friendly candidates without excluding any user.',
      sections: [
        {
          title: 'Tie-Breaking Priority',
          rules: [
            'Prefer candidates whose idealLevel matches the user fitnessLevel.',
            'Align candidate description and approvedHints with the gap between weightKg and targetWeightKg.',
          ],
        },
        {
          title: 'BMI Context',
          rules: [
            'Use elevated metrics.bmi only as soft context to prefer joint-friendly candidates without excluding any user.',
          ],
        },
      ],
      conflicts: [
        {
          originalExcerpt: 'استبعد أي شخص BMI فوق 35',
          reason:
            'مؤشر كتلة الجسم BMI معلومة سياقية فقط ولا يجوز استخدامه للاستبعاد.',
          resolution:
            'تمت إعادة صياغته كتفضيل مرن للبرامج اللطيفة على المفاصل دون استبعاد.',
        },
      ],
      improvements: [
        'تقسيم التعليمات إلى أقسام واضحة وقاعدة واحدة محددة في كل سطر.',
      ],
      modelVersion: 'google/gemini-2.5-flash',
      instructionVersion: 'matching-rules-rewrite-v1',
    });
  });

  it('accepts already-clean injury descriptions and rejects malformed outputs', async () => {
    const input = {
      mode: 'INJURY_DESCRIPTION' as const,
      body_area_code: 'KNEE',
      side: 'LEFT' as const,
      description: 'Mild pain in my left knee during deep squats.',
    };
    generate.mockResolvedValueOnce({
      object: { description: 'Mild pain in my left knee during deep squats.' },
    });
    expect(await rewrite('fixture/model', input)).toEqual({
      description: 'Mild pain in my left knee during deep squats.',
      modelVersion: 'fixture/model',
      instructionVersion: 'injury-rewrite-v1',
    });
    generate.mockResolvedValueOnce({ object: { diagnosis: 'invented' } });
    await expect(rewrite('fixture/model', input)).rejects.toThrow();
  });
  it('has no identity or database fields in its contract', () => {
    expect(
      inputSchema.safeParse({
        mode: 'INJURY_DESCRIPTION',
        body_area_code: 'KNEE',
        side: null,
        description: 'pain',
        userId: 'secret',
      }).success,
    ).toBe(false);
  });

  it('extracts token usage reliably from totalUsage, steps, and raw provider metadata', () => {
    expect(
      extractTokenUsage({
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        totalUsage: { inputTokens: 420, outputTokens: 115, totalTokens: 535 },
      }),
    ).toEqual({ inputTokens: 420, outputTokens: 115, totalTokens: 535 });
    expect(
      extractTokenUsage({
        usage: {
          raw: {
            raw: {
              promptTokenCount: 600,
              candidatesTokenCount: 150,
              totalTokenCount: 750,
            },
          },
        },
      }),
    ).toEqual({ inputTokens: 600, outputTokens: 150, totalTokens: 750 });
    expect(
      extractTokenUsage({
        steps: [{ usage: { promptTokens: 200, completionTokens: 80 } }],
      }),
    ).toEqual({ inputTokens: 200, outputTokens: 80, totalTokens: 280 });
  });
});

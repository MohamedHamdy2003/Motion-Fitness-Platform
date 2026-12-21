import { describe, expect, it } from 'vitest';
import {
  SEEDED_FAQ_ENTRIES,
  SEEDED_LEGAL_DOCUMENTS,
} from '../../src/infrastructure/database/seeds/support-content';

describe('App Store & Google Play compliant legal documents and FAQ', () => {
  it('provides complete bilingual FAQ coverage including safety, privacy, and account deletion', () => {
    expect(SEEDED_FAQ_ENTRIES.length).toBeGreaterThanOrEqual(8);
    const ids = new Set(SEEDED_FAQ_ENTRIES.map((entry) => entry.id));
    expect(ids.size).toBe(SEEDED_FAQ_ENTRIES.length);

    for (const faq of SEEDED_FAQ_ENTRIES) {
      expect(faq.questionAr.trim().length).toBeGreaterThan(10);
      expect(faq.answerAr.trim().length).toBeGreaterThan(40);
      expect(faq.questionEn.trim().length).toBeGreaterThan(10);
      expect(faq.answerEn.trim().length).toBeGreaterThan(40);
      expect(faq.answerAr.length).toBeLessThanOrEqual(5000);
      expect(faq.answerEn.length).toBeLessThanOrEqual(5000);
    }
  });

  it('includes mandatory Apple App Store and Google Play disclosures in Terms and Privacy Policy (EN & AR)', () => {
    expect(SEEDED_LEGAL_DOCUMENTS).toHaveLength(4);

    const termsEn = SEEDED_LEGAL_DOCUMENTS.find(
      (d) => d.type === 'TERMS' && d.locale === 'en',
    )!;
    const privacyEn = SEEDED_LEGAL_DOCUMENTS.find(
      (d) => d.type === 'PRIVACY' && d.locale === 'en',
    )!;
    const termsAr = SEEDED_LEGAL_DOCUMENTS.find(
      (d) => d.type === 'TERMS' && d.locale === 'ar',
    )!;
    const privacyAr = SEEDED_LEGAL_DOCUMENTS.find(
      (d) => d.type === 'PRIVACY' && d.locale === 'ar',
    )!;

    for (const doc of [termsEn, privacyEn, termsAr, privacyAr]) {
      expect(doc).toBeDefined();
      expect(doc.version).toBe('1.0.0');
      expect(doc.content.length).toBeGreaterThan(2000);
      expect(doc.content.length).toBeLessThanOrEqual(50000);
      expect(doc.content).toContain('support@motionkw.tech');
      expect(doc.content).toContain('18');
    }

    // English store compliance checks
    expect(termsEn.content).toMatch(/NOT a medical device/i);
    expect(termsEn.content).toMatch(/does not automatically cancel/i);
    expect(termsEn.content).toMatch(/7-Day Free Trial/i);
    expect(termsEn.content).toMatch(/automatically renews/i);
    expect(termsEn.content).not.toMatch(/12-week/i);
    expect(privacyEn.content).toMatch(/NEVER sell/i);
    expect(privacyEn.content).toMatch(/Google Gemini/i);
    expect(privacyEn.content).toMatch(/RevenueCat/i);
    expect(privacyEn.content).toMatch(/Delete Account/i);
    expect(privacyEn.content).toMatch(/30 days/i);
    expect(privacyEn.content).not.toMatch(/12-week/i);
    expect(privacyEn.content).not.toMatch(/severity/i);

    // Arabic store compliance checks
    expect(termsAr.content).toContain('ليس جهازاً طبياً');
    expect(termsAr.content).toContain('لا يلغي تلقائياً');
    expect(termsAr.content).toContain('7 أيام');
    expect(termsAr.content).toContain('يتجدد الاشتراك تلقائياً');
    expect(termsAr.content).not.toContain('12 أسبوعاً');
    expect(privacyAr.content).toContain('لا نبيع');
    expect(privacyAr.content).toContain('Google Gemini');
    expect(privacyAr.content).toContain('RevenueCat');
    expect(privacyAr.content).toContain('حذف الحساب');
    expect(privacyAr.content).toContain('30 يوماً');
    expect(privacyAr.content).not.toContain('12 أسبوعاً');
    expect(privacyAr.content).not.toContain('درجة الشدة');

    for (const faq of SEEDED_FAQ_ENTRIES) {
      expect(faq.answerEn).not.toMatch(/12-week/i);
      expect(faq.answerEn).not.toMatch(/unverified ingredients/i);
      expect(faq.answerAr).not.toContain('12 أسبوعاً');
      expect(faq.answerAr).not.toContain('غير الموثّقة');
    }
  });
});

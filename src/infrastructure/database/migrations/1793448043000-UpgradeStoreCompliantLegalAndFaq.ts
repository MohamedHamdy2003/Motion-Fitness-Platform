import { MigrationInterface, QueryRunner } from 'typeorm';
import {
  SEEDED_FAQ_ENTRIES,
  SEEDED_LEGAL_DOCUMENTS,
} from '../seeds/support-content';

const NEW_FAQ_IDS = [
  '81000000-0000-4000-8000-000000000005',
  '81000000-0000-4000-8000-000000000006',
  '81000000-0000-4000-8000-000000000007',
  '81000000-0000-4000-8000-000000000008',
];

export class UpgradeStoreCompliantLegalAndFaq1793448043000 implements MigrationInterface {
  name = 'UpgradeStoreCompliantLegalAndFaq1793448043000';

  async up(q: QueryRunner): Promise<void> {
    for (const faq of SEEDED_FAQ_ENTRIES) {
      await q.query(
        `INSERT INTO faq_entries(id,category,question_ar,answer_ar,question_en,answer_en,display_order,active)
         VALUES($1,$2,$3,$4,$5,$6,$7,true)
         ON CONFLICT(id) DO UPDATE
           SET category = EXCLUDED.category,
               question_ar = EXCLUDED.question_ar,
               answer_ar = EXCLUDED.answer_ar,
               question_en = EXCLUDED.question_en,
               answer_en = EXCLUDED.answer_en,
               display_order = EXCLUDED.display_order,
               active = true`,
        [
          faq.id,
          faq.category,
          faq.questionAr,
          faq.answerAr,
          faq.questionEn,
          faq.answerEn,
          faq.displayOrder,
        ],
      );
    }

    for (const doc of SEEDED_LEGAL_DOCUMENTS) {
      await q.query(
        `INSERT INTO legal_documents(id,type,version,locale,title,content,active)
         VALUES($1,$2,$3,$4,$5,$6,true)
         ON CONFLICT(type,version,locale) DO UPDATE
           SET title = EXCLUDED.title,
               content = EXCLUDED.content`,
        [doc.id, doc.type, doc.version, doc.locale, doc.title, doc.content],
      );
    }
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DELETE FROM faq_entries WHERE id = ANY($1::uuid[])`, [
      NEW_FAQ_IDS,
    ]);
  }
}

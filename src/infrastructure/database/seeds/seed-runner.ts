import { query } from '../query';
import { DataSource } from 'typeorm';
import { SEEDED_FAQ_ENTRIES, SEEDED_LEGAL_DOCUMENTS } from './support-content';
export async function seedLookups(db: DataSource) {
  await db.transaction(async (m) => {
    for (const [code, label, order] of [
      ['FAT_LOSS', 'Lose Weight', 1],
      ['STRENGTH_HYPERTROPHY', 'Build Muscle', 2],
      ['GET_FIT_TONED', 'Get Fit & Toned', 3],
      ['IMPROVE_ENDURANCE', 'Improve Endurance', 4],
    ] as const)
      await query(
        m,
        `INSERT INTO primary_goals(code,label,display_order) VALUES($1,$2,$3) ON CONFLICT(code) DO NOTHING`,
        [code, label, order],
      );
    for (const [code, label, order] of [
      ['BEGINNER', 'Beginner', 1],
      ['INTERMEDIATE', 'Intermediate', 2],
      ['ADVANCED', 'Advanced', 3],
    ] as const)
      await query(
        m,
        `INSERT INTO fitness_levels(code,label,display_order) VALUES($1,$2,$3) ON CONFLICT(code) DO NOTHING`,
        [code, label, order],
      );
    for (const [gender, label, order] of [
      ['MALE', 'Male', 2],
      ['FEMALE', 'Female', 1],
    ] as const)
      await query(
        m,
        `INSERT INTO genders(code,label,display_order) VALUES($1,$2,$3) ON CONFLICT(code) DO NOTHING`,
        [gender, label, order],
      );
    for (const [role, label, order] of [
      ['USER', 'User', 1],
      ['ADMIN', 'Admin', 2],
    ] as const)
      await query(
        m,
        `INSERT INTO roles(code,label,display_order) VALUES($1,$2,$3) ON CONFLICT(code) DO NOTHING`,
        [role, label, order],
      );
    for (const [order, code] of [
      'HEAD',
      'NECK',
      'SHOULDER',
      'UPPER_ARM',
      'ELBOW',
      'FOREARM',
      'WRIST',
      'HAND',
      'CHEST',
      'UPPER_BACK',
      'LOWER_BACK',
      'ABDOMEN',
      'HIP',
      'THIGH',
      'KNEE',
      'LOWER_LEG',
      'ANKLE',
      'FOOT',
    ].entries()) {
      const label = code
        .split('_')
        .map((part) => part[0] + part.slice(1).toLowerCase())
        .join(' ');
      await query(
        m,
        `INSERT INTO body_areas_injuries(code,label,display_order) VALUES($1,$2,$3) ON CONFLICT(code) DO NOTHING`,
        [code, label, order + 1],
      );
    }
    for (const [order, [code, label]] of [
      ['MILK', 'Milk'],
      ['EGG', 'Egg'],
      ['PEANUT', 'Peanut'],
      ['TREE_NUT', 'Tree nut'],
      ['SOY', 'Soy'],
      ['WHEAT', 'Wheat'],
      ['FISH', 'Fish'],
      ['CRUSTACEAN', 'Crustacean shellfish'],
      ['SESAME', 'Sesame'],
    ].entries())
      await query(
        m,
        `INSERT INTO allergens(code,label,display_order) VALUES($1,$2,$3) ON CONFLICT(code) DO NOTHING`,
        [code, label, order + 1],
      );

    for (const faq of SEEDED_FAQ_ENTRIES)
      await query(
        m,
        `INSERT INTO faq_entries(id,category,question_ar,answer_ar,question_en,answer_en,display_order,active)
         VALUES($1,$2,$3,$4,$5,$6,$7,true)
         ON CONFLICT(id) DO UPDATE
           SET question_ar = CASE WHEN faq_entries.question_ar = faq_entries.question_en THEN EXCLUDED.question_ar ELSE faq_entries.question_ar END,
               answer_ar = CASE WHEN faq_entries.answer_ar = faq_entries.answer_en THEN EXCLUDED.answer_ar ELSE faq_entries.answer_ar END`,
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

    for (const doc of SEEDED_LEGAL_DOCUMENTS)
      await query(
        m,
        `INSERT INTO legal_documents(id,type,version,locale,title,content,active)
         SELECT $1,$2,$3,$4,$5,$6,
                NOT EXISTS (
                  SELECT 1 FROM legal_documents ld
                  WHERE ld.type=$2 AND ld.locale=$4 AND ld.active
                )
         ON CONFLICT(type,version,locale) DO NOTHING`,
        [doc.id, doc.type, doc.version, doc.locale, doc.title, doc.content],
      );
  });
}
export async function seedContent(db: DataSource) {
  await db.transaction(async (m) => {
    const [r] = await query(
      m,
      `SELECT count(*)::integer AS count FROM roles WHERE code='USER'`,
    );
    if (r.count !== 1) throw new Error('Lookup stage required');
    // Content catalogs are imported separately through the versioned content seeder.
  });
}

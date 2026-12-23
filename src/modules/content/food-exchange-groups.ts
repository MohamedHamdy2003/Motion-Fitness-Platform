import { createHash } from 'node:crypto';
import { EntityManager } from 'typeorm';
import { query } from '../../infrastructure/database/query';

function stableUuid(value: string): string {
  const hex = createHash('sha256').update(value).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export type CanonicalFoodExchangeGroupSlug =
  | 'protein-options'
  | 'dairy-protein-options'
  | 'carbohydrate-options'
  | 'fruit-options'
  | 'vegetable-options'
  | 'healthy-fat-options';

export interface CanonicalExchangeMemberSpec {
  readonly foodSlug: string;
  readonly portionGPerUnit: number;
  readonly displayPortion: string;
}

export interface CanonicalExchangeGroupSpec {
  readonly slug: CanonicalFoodExchangeGroupSlug;
  readonly title: string;
  readonly members: readonly CanonicalExchangeMemberSpec[];
}

export const FRUIT_EXCHANGE_FOOD_SLUGS = new Set<string>([
  'banana-raw',
  'blueberries-raw',
  'apple-raw',
  'medjool-dates',
  'honey-raw',
]);

export const DAIRY_EXCHANGE_FOOD_SLUGS = new Set<string>([
  'plain-nonfat-greek-yogurt',
  'cottage-cheese-lowfat',
  'whey-protein-isolate',
]);

/**
 * Six evidence-based food exchange groups aligned with the unified food library
 * (keeping legumes inside starchy carbs, splitting fruits & quick carbs, and
 * providing dedicated dairy & breakfast proteins with milk-free safe swaps).
 */
export const SIX_CANONICAL_FOOD_EXCHANGE_GROUPS: readonly CanonicalExchangeGroupSpec[] =
  [
    {
      slug: 'protein-options',
      title: 'Main Protein Options',
      members: [
        {
          foodSlug: 'chicken-breast-roasted',
          portionGPerUnit: 100,
          displayPortion: '100 g',
        },
        {
          foodSlug: 'turkey-breast-roasted',
          portionGPerUnit: 100,
          displayPortion: '100 g cooked',
        },
        {
          foodSlug: 'lean-ground-beef-cooked',
          portionGPerUnit: 100,
          displayPortion: '100 g cooked',
        },
        {
          foodSlug: 'wild-atlantic-salmon-cooked',
          portionGPerUnit: 100,
          displayPortion: '100 g',
        },
        {
          foodSlug: 'canned-light-tuna',
          portionGPerUnit: 125,
          displayPortion: '125 g drained',
        },
        {
          foodSlug: 'hard-boiled-egg',
          portionGPerUnit: 200,
          displayPortion: '2 large eggs (about 100 g edible each)',
        },
        {
          foodSlug: 'egg-whites-cooked',
          portionGPerUnit: 150,
          displayPortion: '150 g (~4 egg whites)',
        },
        {
          foodSlug: 'firm-tofu',
          portionGPerUnit: 200,
          displayPortion: '200 g',
        },
      ],
    },
    {
      slug: 'dairy-protein-options',
      title: 'Dairy & Breakfast Protein Options',
      members: [
        {
          foodSlug: 'plain-nonfat-greek-yogurt',
          portionGPerUnit: 200,
          displayPortion: '200 g',
        },
        {
          foodSlug: 'cottage-cheese-lowfat',
          portionGPerUnit: 150,
          displayPortion: '150 g bowl',
        },
        {
          foodSlug: 'whey-protein-isolate',
          portionGPerUnit: 30,
          displayPortion: '30 g (1 scoop)',
        },
        // Milk-free breakfast/snack-friendly proteins so dairy-allergic trainees always have safe swaps
        {
          foodSlug: 'egg-whites-cooked',
          portionGPerUnit: 150,
          displayPortion: '150 g (~4 egg whites)',
        },
        {
          foodSlug: 'firm-tofu',
          portionGPerUnit: 200,
          displayPortion: '200 g',
        },
      ],
    },
    {
      slug: 'carbohydrate-options',
      title: 'Starchy Carbs, Grains & Legumes',
      members: [
        {
          foodSlug: 'brown-rice-cooked',
          portionGPerUnit: 150,
          displayPortion: '150 g cooked',
        },
        {
          foodSlug: 'basmati-rice-cooked',
          portionGPerUnit: 150,
          displayPortion: '150 g cooked',
        },
        {
          foodSlug: 'quinoa-cooked',
          portionGPerUnit: 150,
          displayPortion: '150 g cooked',
        },
        {
          foodSlug: 'rolled-oats-dry',
          portionGPerUnit: 45,
          displayPortion: '45 g dry',
        },
        {
          foodSlug: 'whole-wheat-bread',
          portionGPerUnit: 60,
          displayPortion: '60 g (2 slices)',
        },
        {
          foodSlug: 'sweet-potato-baked',
          portionGPerUnit: 200,
          displayPortion: '200 g baked flesh',
        },
        {
          foodSlug: 'potato-baked',
          portionGPerUnit: 200,
          displayPortion: '200 g baked flesh and skin',
        },
        {
          foodSlug: 'lentils-cooked',
          portionGPerUnit: 150,
          displayPortion: '150 g cooked',
        },
        {
          foodSlug: 'black-beans-cooked',
          portionGPerUnit: 150,
          displayPortion: '150 g cooked',
        },
      ],
    },
    {
      slug: 'fruit-options',
      title: 'Fruits & Quick Carbs',
      members: [
        {
          foodSlug: 'banana-raw',
          portionGPerUnit: 180,
          displayPortion: '180 g peeled',
        },
        {
          foodSlug: 'blueberries-raw',
          portionGPerUnit: 100,
          displayPortion: '100 g fresh',
        },
        {
          foodSlug: 'apple-raw',
          portionGPerUnit: 150,
          displayPortion: '150 g (1 medium)',
        },
        {
          foodSlug: 'medjool-dates',
          portionGPerUnit: 48,
          displayPortion: '48 g (2 Medjool dates)',
        },
        {
          foodSlug: 'honey-raw',
          portionGPerUnit: 21,
          displayPortion: '21 g (1 tbsp)',
        },
      ],
    },
    {
      slug: 'vegetable-options',
      title: 'Vegetable & Greens Options',
      members: [
        {
          foodSlug: 'broccoli-cooked',
          portionGPerUnit: 100,
          displayPortion: '100 g cooked',
        },
        {
          foodSlug: 'spinach-cooked',
          portionGPerUnit: 100,
          displayPortion: '100 g cooked',
        },
        {
          foodSlug: 'carrots-cooked',
          portionGPerUnit: 100,
          displayPortion: '100 g cooked',
        },
        {
          foodSlug: 'mixed-greens-raw',
          portionGPerUnit: 100,
          displayPortion: '100 g fresh',
        },
      ],
    },
    {
      slug: 'healthy-fat-options',
      title: 'Healthy Fat Options',
      members: [
        {
          foodSlug: 'almonds-raw',
          portionGPerUnit: 20,
          displayPortion: '20 g (~16 almonds)',
        },
        {
          foodSlug: 'peanut-butter-smooth',
          portionGPerUnit: 20,
          displayPortion: '20 g (~1 tbsp)',
        },
        {
          foodSlug: 'avocado-raw',
          portionGPerUnit: 70,
          displayPortion: '70 g (half medium)',
        },
        {
          foodSlug: 'olive-oil-extra-virgin',
          portionGPerUnit: 10,
          displayPortion: '10 g (~1 tbsp)',
        },
      ],
    },
  ] as const;

export function resolveCanonicalExchangeGroupSlug(
  foodSlug: string,
  legacyGroupSlug: string,
): CanonicalFoodExchangeGroupSlug {
  if (FRUIT_EXCHANGE_FOOD_SLUGS.has(foodSlug)) return 'fruit-options';
  if (DAIRY_EXCHANGE_FOOD_SLUGS.has(foodSlug)) return 'dairy-protein-options';
  return legacyGroupSlug as CanonicalFoodExchangeGroupSlug;
}

/**
 * Idempotently ensures the 6 canonical food exchange groups exist, re-points
 * fruit/quick-carb and dairy/shake meal items (and untouched pending scheduled
 * meal items) to their dedicated exchange groups, and removes the moved foods
 * from carbohydrate-options / protein-options cleanly without breaking history.
 */
export async function syncSixCanonicalFoodExchangeGroups(
  runner:
    | EntityManager
    | { query: (sql: string, params?: unknown[]) => Promise<unknown> },
): Promise<void> {
  const exec = (sql: string, params?: unknown[]) =>
    query(runner as EntityManager, sql, params);

  const foodRows = (await exec(
    `SELECT f.slug, fv.id AS version_id
     FROM foods f
     JOIN LATERAL (
       SELECT id FROM food_versions
       WHERE food_id = f.id AND deleted_at IS NULL AND status = 'PUBLISHED'
       ORDER BY version DESC LIMIT 1
     ) fv ON true
     WHERE f.deleted_at IS NULL AND NOT f.archived`,
  )) as Array<{ slug: string; version_id: string }>;

  const foodVersionBySlug = new Map<string, string>(
    foodRows.map((row) => [row.slug, row.version_id]),
  );

  // Skip cleanly on an unseeded database (fresh DB during initial migration run).
  if (
    !foodVersionBySlug.has('banana-raw') ||
    !foodVersionBySlug.has('plain-nonfat-greek-yogurt')
  ) {
    return;
  }

  const ensureGroupAndMembers = async (
    spec: CanonicalExchangeGroupSpec,
  ): Promise<Map<string, string>> => {
    const presentMembers = spec.members.filter((m) =>
      foodVersionBySlug.has(m.foodSlug),
    );
    if (presentMembers.length < 2) {
      return new Map();
    }

    let [group] = (await exec(
      `SELECT id FROM food_exchange_groups WHERE slug = $1 AND deleted_at IS NULL LIMIT 1`,
      [spec.slug],
    )) as Array<{ id: string }>;

    if (!group) {
      const groupId = stableUuid(`motion-curated-food-group:${spec.slug}`);
      await exec(
        `INSERT INTO food_exchange_groups(id, slug) VALUES($1, $2) ON CONFLICT (id) DO NOTHING`,
        [groupId, spec.slug],
      );
      group = { id: groupId };
    }

    let [version] = (await exec(
      `SELECT id, version, title, status
       FROM food_exchange_group_versions
       WHERE group_id = $1 AND deleted_at IS NULL
       ORDER BY version DESC LIMIT 1`,
      [group.id],
    )) as Array<{
      id: string;
      version: number;
      title: string;
      status: string;
    }>;

    if (!version) {
      const versionId = stableUuid(
        `motion-curated-food-group-ver:${spec.slug}:v1`,
      );
      await exec(
        `INSERT INTO food_exchange_group_versions(id, group_id, version, title, status)
         VALUES($1, $2, 1, $3, 'PUBLISHED')
         ON CONFLICT (id) DO NOTHING`,
        [versionId, group.id, spec.title],
      );
      version = {
        id: versionId,
        version: 1,
        title: spec.title,
        status: 'PUBLISHED',
      };
    } else if (version.title !== spec.title || version.status !== 'PUBLISHED') {
      await exec(
        `UPDATE food_exchange_group_versions
         SET title = $2, status = 'PUBLISHED'
         WHERE id = $1`,
        [version.id, spec.title],
      );
    }

    const memberIdByFoodSlug = new Map<string, string>();
    for (const member of presentMembers) {
      const foodVersionId = foodVersionBySlug.get(member.foodSlug)!;
      const [existing] = (await exec(
        `SELECT id, deleted_at
         FROM food_exchange_members
         WHERE group_version_id = $1 AND food_version_id = $2
         ORDER BY (deleted_at IS NULL) DESC, id
         LIMIT 1`,
        [version.id, foodVersionId],
      )) as Array<{ id: string; deleted_at: string | null }>;

      if (existing) {
        if (existing.deleted_at !== null) {
          await exec(
            `UPDATE food_exchange_members
             SET portion_g_per_unit = $2, display_portion = $3, deleted_at = NULL
             WHERE id = $1`,
            [existing.id, member.portionGPerUnit, member.displayPortion],
          );
        }
        memberIdByFoodSlug.set(member.foodSlug, existing.id);
      } else {
        const memberId = stableUuid(
          `motion-curated-member:${spec.slug}:v${version.version}:${member.foodSlug}`,
        );
        await exec(
          `INSERT INTO food_exchange_members(id, group_version_id, food_version_id, portion_g_per_unit, display_portion)
           VALUES($1, $2, $3, $4, $5)
           ON CONFLICT DO NOTHING`,
          [
            memberId,
            version.id,
            foodVersionId,
            member.portionGPerUnit,
            member.displayPortion,
          ],
        );
        const [inserted] = (await exec(
          `SELECT id FROM food_exchange_members
           WHERE group_version_id = $1 AND food_version_id = $2 AND deleted_at IS NULL
           LIMIT 1`,
          [version.id, foodVersionId],
        )) as Array<{ id: string }>;
        if (inserted?.id) {
          memberIdByFoodSlug.set(member.foodSlug, inserted.id);
        }
      }
    }

    return memberIdByFoodSlug;
  };

  // 1. Ensure all 6 groups have clean titles & required active members
  const memberMaps = new Map<
    CanonicalFoodExchangeGroupSlug,
    Map<string, string>
  >();
  for (const spec of SIX_CANONICAL_FOOD_EXCHANGE_GROUPS) {
    memberMaps.set(spec.slug, await ensureGroupAndMembers(spec));
  }

  // 2. Re-point meal_items (and untouched pending scheduled_meal_items) from old
  //    carbohydrate-options -> fruit-options and protein-options -> dairy-protein-options,
  //    then cleanly remove the moved members from the source exchange groups.
  const migrations: Array<{
    fromGroupSlug: CanonicalFoodExchangeGroupSlug;
    toGroupSlug: CanonicalFoodExchangeGroupSlug;
    movedSlugs: Set<string>;
  }> = [
    {
      fromGroupSlug: 'carbohydrate-options',
      toGroupSlug: 'fruit-options',
      movedSlugs: FRUIT_EXCHANGE_FOOD_SLUGS,
    },
    {
      fromGroupSlug: 'protein-options',
      toGroupSlug: 'dairy-protein-options',
      movedSlugs: DAIRY_EXCHANGE_FOOD_SLUGS,
    },
  ];

  for (const move of migrations) {
    const targetMembers = memberMaps.get(move.toGroupSlug);
    if (!targetMembers || targetMembers.size < 2) continue;

    const oldMembers = (await exec(
      `SELECT fem.id AS old_member_id,
              fem.group_version_id,
              f.slug AS food_slug
       FROM food_exchange_members fem
       JOIN food_exchange_group_versions gv ON gv.id = fem.group_version_id
       JOIN food_exchange_groups g ON g.id = gv.group_id
       JOIN food_versions fv ON fv.id = fem.food_version_id
       JOIN foods f ON f.id = fv.food_id
       WHERE g.slug = $1
         AND g.deleted_at IS NULL
         AND gv.deleted_at IS NULL
         AND f.slug = ANY($2::text[])`,
      [move.fromGroupSlug, [...move.movedSlugs]],
    )) as Array<{
      old_member_id: string;
      group_version_id: string;
      food_slug: string;
    }>;

    for (const row of oldMembers) {
      const newMemberId = targetMembers.get(row.food_slug);
      if (!newMemberId || newMemberId === row.old_member_id) continue;

      // Re-point active meal template items
      await exec(
        `UPDATE meal_items mi
         SET default_exchange_member_id = $2
         FROM meal_versions mv
         WHERE mi.meal_version_id = mv.id
           AND mv.deleted_at IS NULL
           AND mi.default_exchange_member_id = $1`,
        [row.old_member_id, newMemberId],
      );

      // Re-point untouched pending scheduled_meal_items (preserving any completed or substituted history)
      await exec(
        `UPDATE scheduled_meal_items smi
         SET original_exchange_member_id = $2,
             selected_exchange_member_id = $2,
             version = smi.version + 1
         FROM scheduled_meals sm
         WHERE smi.scheduled_meal_id = sm.id
           AND smi.status = 'PENDING'
           AND sm.status = 'PENDING'
           AND smi.original_exchange_member_id = $1
           AND smi.selected_exchange_member_id = $1
           AND NOT EXISTS (
             SELECT 1 FROM meal_item_substitutions mis
             WHERE mis.scheduled_meal_item_id = smi.id
           )`,
        [row.old_member_id, newMemberId],
      );

      // Remove from source group version (only if source group still has >= 2 other active members)
      const [otherActive] = (await exec(
        `SELECT count(*)::int AS count
         FROM food_exchange_members
         WHERE group_version_id = $1
           AND id <> $2
           AND deleted_at IS NULL`,
        [row.group_version_id, row.old_member_id],
      )) as Array<{ count: number }>;

      if (Number(otherActive?.count ?? 0) < 2) continue;

      const [hasRef] = (await exec(
        `SELECT (
           EXISTS (SELECT 1 FROM meal_items WHERE default_exchange_member_id = $1)
           OR EXISTS (SELECT 1 FROM scheduled_meal_items WHERE original_exchange_member_id = $1 OR selected_exchange_member_id = $1)
           OR EXISTS (SELECT 1 FROM meal_item_substitutions WHERE from_member_id = $1 OR to_member_id = $1)
         ) AS used`,
        [row.old_member_id],
      )) as Array<{ used: boolean }>;

      if (hasRef?.used) {
        await exec(
          `UPDATE food_exchange_members
           SET deleted_at = now()
           WHERE id = $1 AND deleted_at IS NULL`,
          [row.old_member_id],
        );
      } else {
        await exec(`DELETE FROM food_exchange_members WHERE id = $1`, [
          row.old_member_id,
        ]);
      }
    }
  }
}

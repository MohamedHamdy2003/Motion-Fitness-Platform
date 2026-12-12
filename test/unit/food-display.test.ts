import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { foodDisplay } from '../../src/modules/content/food-display';

describe('reference food labels', () => {
  it('maps legacy USDA taxonomy titles to clean names and 1-line descriptions', () => {
    const original =
      'Fish, tuna, light, canned in water, without salt, drained solids';
    expect(foodDisplay(original)).toEqual({
      name: 'Canned Light Tuna',
      description:
        'Light tuna packed in water without added salt, drained and ready to eat.',
    });
  });

  it('keeps custom names intact and accepts a separate description', () => {
    expect(foodDisplay('Rice, special blend', 'Details')).toEqual({
      name: 'Rice, special blend',
      description: 'Details',
    });
    expect(foodDisplay('Apple')).toEqual({ name: 'Apple', description: null });
  });

  it('ships clean titles, single-line descriptions, and concise preparations in nutrition seed', () => {
    const seedPath = resolve(
      process.cwd(),
      'src/infrastructure/database/seeds/data/nutrition-library.v1.json',
    );
    const data = JSON.parse(readFileSync(seedPath, 'utf8')) as {
      ingredients: Array<{
        slug: string;
        content: { title: string; description?: string };
      }>;
      foods: Array<{
        slug: string;
        content: {
          title: string;
          description?: string;
          preparation: string;
        };
      }>;
    };

    expect(data.ingredients).toHaveLength(17);
    expect(data.foods).toHaveLength(17);

    for (const ingredient of data.ingredients) {
      expect(ingredient.content.title).not.toContain(',');
      expect(ingredient.content.title.length).toBeLessThanOrEqual(40);
      expect(ingredient.content.description).toBeTruthy();
      expect(ingredient.content.description).not.toContain('\n');
      expect(ingredient.content.description!.length).toBeLessThanOrEqual(110);
    }

    for (const food of data.foods) {
      expect(food.content.title).not.toContain(',');
      expect(food.content.title.length).toBeLessThanOrEqual(40);
      expect(food.content.description).toBeTruthy();
      expect(food.content.description).not.toContain('\n');
      expect(food.content.description!.length).toBeLessThanOrEqual(110);
      expect(food.content.preparation).not.toBe(food.content.title);
      expect(food.content.preparation).not.toContain('USDA');
      expect(food.content.preparation.length).toBeLessThanOrEqual(110);
    }
  });
});

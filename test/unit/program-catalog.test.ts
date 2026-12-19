import { describe, expect, it } from 'vitest';
import { PROGRAM_CATALOG_SPECS } from '../../src/infrastructure/database/seeds/program-catalog';

describe('seeded program catalog metadata', () => {
  it('uses short, realistic 2-3 word program titles and clean descriptions', () => {
    expect(PROGRAM_CATALOG_SPECS).toHaveLength(13);
    const titles = new Set<string>();
    for (const program of PROGRAM_CATALOG_SPECS) {
      const words = program.title.trim().split(/\s+/);
      expect(words.length).toBeGreaterThanOrEqual(2);
      expect(words.length).toBeLessThanOrEqual(3);
      expect(program.title.length).toBeLessThanOrEqual(24);
      expect(program.title).not.toMatch(/[—–()/,&]/);
      expect(titles.has(program.title)).toBe(false);
      titles.add(program.title);

      expect(program.description.trim().length).toBeGreaterThanOrEqual(80);
      expect(program.description.trim().length).toBeLessThanOrEqual(240);
      expect(program.description).not.toContain('\n');
    }
  });
});

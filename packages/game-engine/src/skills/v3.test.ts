import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RANDOM_PRIMARY_SKILL_TABLE_2025 as table } from './random-skill-table-2025';
import { getSkillEffect } from './skill-registry';

const rows = readFileSync(new URL('./v3.md', import.meta.url), 'utf8')
  .split(/\r?\n/)
  .filter(line => line.startsWith('| '))
  .slice(1)
  .map(line => line.split('|').slice(1, -1).map(cell => cell.trim()));

describe('GAME-RULES-00 · V3', () => {
  it('couvre chaque compétence une seule fois dans sa catégorie', () => {
    expect(Object.keys(table).sort()).toEqual(['A', 'G', 'K', 'M', 'P', 'S']);
    expect(new Set(rows.map(row => row[1])).size).toBe(72);
    expect(rows).toHaveLength(72);
    for (const [category, skills] of Object.entries(table)) {
      expect(skills).toHaveLength(12);
      expect(rows.filter(row => row[0] === category).map(row => row[1]).sort())
        .toEqual([...skills].sort());
    }
    console.table(rows.reduce<Record<string, number>>((counts, row) => {
      const status = row[3];
      counts[status] = (counts[status] ?? 0) + 1;
      return counts;
    }, {}));
  });

  for (const row of rows) {
    const [, slug, name, status, scenario, file, title] = row;
    it(slug, () => {
      expect(row).toHaveLength(7);
      expect(name).toBeTruthy();
      expect(scenario.length).toBeGreaterThan(10);
      expect(getSkillEffect(slug)?.slug).toBe(slug);
      expect(['absent', 'incertain', 'repéré', 'validé']).toContain(status);
      if (status === 'validé') {
        expect(file).toMatch(/^(?:[\w-]+\/)*[\w.-]+\.test\.ts$/);
        expect(title).toContain(slug);
        const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
        const titles = Array.from(source.matchAll(/^\s*(?:it|test)\(\s*(['"])(.+?)\1\s*,/gm), m => m[2]);
        expect(titles.filter(value => value === title)).toHaveLength(1);
      }
    });
  }
});

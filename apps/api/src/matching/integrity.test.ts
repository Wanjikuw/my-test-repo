import { describe, expect, it } from 'vitest';
import {
  assessCorpus,
  CorpusUnavailableError,
  MIN_INGREDIENTS,
  MIN_RISK_TAGGED,
  SENTINELS,
} from './integrity';
import type { IngredientRecord, SensitivityRule } from './matcher';

const record = (id: string, inciName: string, tagged = false): IngredientRecord => ({
  id,
  inciName,
  aliases: [],
  regulatoryStatus: 'none',
  sourceCitation: 'test',
  riskTags: tagged ? [{ riskCategory: 'fragrance_allergen', sourceCitation: 'test' }] : [],
});

const RULES: SensitivityRule[] = [
  { skinType: 'sensitive', riskCategory: 'fragrance_allergen', interactionNote: 'note' },
];

function completeCorpus(): IngredientRecord[] {
  const records = [...SENTINELS.identity, ...SENTINELS.curated].map((name, i) =>
    record(`s${i}`, name, SENTINELS.curated.includes(name)),
  );
  for (let i = 0; i < MIN_INGREDIENTS; i++) {
    records.push(record(`f${i}`, `Filler Ingredient ${i}`, i < MIN_RISK_TAGGED));
  }
  return records;
}

describe('assessCorpus', () => {
  it('passes a complete corpus', () => {
    const health = assessCorpus(completeCorpus(), RULES);
    expect(health).toMatchObject({ ok: true, missingSentinels: [], problems: [] });
  });

  // The production failure this exists for: ten rows, and every label came back unrecognised.
  it('refuses a corpus of a handful of rows, and says what to run', () => {
    const health = assessCorpus([record('1', 'Linalool', true)], RULES);
    expect(health.ok).toBe(false);
    expect(health.ingredients).toBe(1);
    expect(health.problems.join(' ')).toMatch(/seed:identity/);
    expect(health.problems.join(' ')).toMatch(/seed:curated/);
  });

  it('refuses a large corpus that is missing the common ingredients', () => {
    const records = completeCorpus().filter((r) => r.inciName !== 'Glycerin');
    const health = assessCorpus(records, RULES);
    expect(health.ok).toBe(false);
    expect(health.missingSentinels).toEqual(['Glycerin']);
  });

  it('refuses a corpus without the curated allergens', () => {
    const records = completeCorpus().map((r) => ({ ...r, riskTags: [] }));
    expect(assessCorpus(records, RULES).problems.join(' ')).toMatch(/seed:curated/);
  });

  it('refuses a corpus without skin-type rules', () => {
    expect(assessCorpus(completeCorpus(), []).problems.join(' ')).toMatch(/seed:skin-types/);
  });

  it('resolves sentinels the way a label would, so an alias counts', () => {
    const records = completeCorpus().filter((r) => r.inciName !== 'Water');
    const aqua = records.find((r) => r.inciName === 'Aqua');
    if (aqua) aqua.aliases = ['Water'];
    expect(assessCorpus(records, RULES).ok).toBe(true);
  });
});

describe('CorpusUnavailableError', () => {
  it('is a 503 whose message may be shown, and never claims a verdict', () => {
    const error = new CorpusUnavailableError(assessCorpus([], RULES));
    expect(error.statusCode).toBe(503);
    expect(error.expose).toBe(true);
    expect(error.message).toMatch(/cannot be checked reliably/);
    expect(error.message).toMatch(/Nothing has been marked as safe or unsafe/);
  });
});

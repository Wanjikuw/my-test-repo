import { afterEach, describe, it, expect, vi } from 'vitest';
import { collateRecords, type JoinedRow } from './context';
import { MIN_INGREDIENTS, MIN_RISK_TAGGED, SENTINELS } from './integrity';

const ing = (id: string, inciName: string) => ({
  id,
  inciName,
  aliases: [],
  regulatoryStatus: 'none' as const,
  sourceCitation: 'identity',
});

describe('collateRecords', () => {
  it('collapses repeated join rows into one record per ingredient', () => {
    const rows: JoinedRow[] = [
      {
        ingredients: ing('a', 'Cocoa Butter'),
        ingredient_risk_tags: { riskCategory: 'comedogenic', sourceCitation: 'PMID 1' },
      },
      {
        ingredients: ing('a', 'Cocoa Butter'),
        ingredient_risk_tags: { riskCategory: 'common_irritant', sourceCitation: 'PMID 2' },
      },
    ];

    const records = collateRecords(rows);
    expect(records).toHaveLength(1);
    expect(records[0]?.riskTags.map((t) => t.riskCategory)).toEqual([
      'comedogenic',
      'common_irritant',
    ]);
  });

  // A left join produces a null tag for untagged ingredients. Dropping those would make
  // a known-but-unremarkable ingredient look identical to one we have never heard of.
  it('keeps an ingredient that carries no risk tag', () => {
    const rows: JoinedRow[] = [{ ingredients: ing('b', 'Squalane'), ingredient_risk_tags: null }];

    const records = collateRecords(rows);
    expect(records).toHaveLength(1);
    expect(records[0]?.riskTags).toEqual([]);
  });

  it('preserves each ingredient separately', () => {
    const rows: JoinedRow[] = [
      { ingredients: ing('a', 'One'), ingredient_risk_tags: null },
      { ingredients: ing('b', 'Two'), ingredient_risk_tags: null },
    ];
    expect(collateRecords(rows).map((r) => r.inciName)).toEqual(['One', 'Two']);
  });

  it('returns nothing for no rows', () => {
    expect(collateRecords([])).toEqual([]);
  });
});

/**
 * A stand-in for drizzle's two reads: the ingredients join, then the rules. `reads` counts
 * full-table reads, which is the cost the retry window exists to bound.
 */
function fakeDatabase(rows: () => JoinedRow[]) {
  const state = { reads: 0 };
  const rules = [
    { skinType: 'sensitive', riskCategory: 'fragrance_allergen', interactionNote: 'n' },
  ];
  const db = {
    select: () => ({
      from: () => ({
        leftJoin: async () => {
          state.reads++;
          return rows();
        },
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve(rules).then(resolve, reject),
      }),
    }),
  };
  return { db, state };
}

function completeRows(): JoinedRow[] {
  const names = [
    ...SENTINELS.identity,
    ...SENTINELS.curated,
    ...Array.from({ length: MIN_INGREDIENTS }, (_, i) => `Filler Ingredient ${i}`),
  ];
  return names.map((name, i): JoinedRow => ({
    ingredients: ing(`r${i}`, name),
    // Every curated sentinel, and enough others to clear the risk-tagged floor.
    ingredient_risk_tags:
      SENTINELS.curated.includes(name) || i < MIN_RISK_TAGGED + SENTINELS.identity.length
        ? { riskCategory: 'fragrance_allergen', sourceCitation: 'test' }
        : null,
  }));
}

describe('loadMatchingContext', () => {
  afterEach(() => {
    vi.doUnmock('../db/client');
    vi.resetModules();
  });

  async function freshLoader(rows: () => JoinedRow[]) {
    vi.resetModules();
    const fake = fakeDatabase(rows);
    vi.doMock('../db/client', () => ({ db: fake.db }));
    const context = await import('./context');
    const integrity = await import('./integrity');
    return { ...context, ...integrity, state: fake.state };
  }

  it('refuses an incomplete corpus, waits before reading again, then recovers by itself', async () => {
    let rows: JoinedRow[] = [{ ingredients: ing('a', 'Linalool'), ingredient_risk_tags: null }];
    const loader = await freshLoader(() => rows);
    let now = 1_000_000;
    const clock = () => now;

    const first = await loader.loadMatchingContext(clock).catch((e: unknown) => e);
    expect(first).toBeInstanceOf(loader.CorpusUnavailableError);
    expect((first as InstanceType<typeof loader.CorpusUnavailableError>).health.ingredients).toBe(
      1,
    );
    expect(loader.state.reads).toBe(1);

    // Within the window: refused again without another full-table read.
    await expect(loader.loadMatchingContext(clock)).rejects.toBeInstanceOf(
      loader.CorpusUnavailableError,
    );
    expect(loader.state.reads).toBe(1);

    // The corpus is reseeded; once the window passes the server picks it up, no redeploy.
    rows = completeRows();
    now += loader.RETRY_AFTER_MS + 1;
    const context = await loader.loadMatchingContext(clock);
    expect(context.health?.ok).toBe(true);
    expect(loader.state.reads).toBe(2);

    // And a healthy corpus is kept.
    await loader.loadMatchingContext(clock);
    expect(loader.state.reads).toBe(2);
  });
});

import { eq } from 'drizzle-orm';
import { ingredients, ingredientRiskTags, skinTypeSensitivity } from '../db/schema';
import { assessCorpus, CorpusUnavailableError, type CorpusHealth } from './integrity';
import {
  buildIngredientIndex,
  type IngredientIndex,
  type IngredientRecord,
  type SensitivityRule,
} from './matcher';

/**
 * The ingredient index is expensive to build relative to using it — hundreds of
 * milliseconds at a full-glossary corpus, against sub-millisecond lookups — so it is
 * built once and reused. Rebuilding per request would dominate response time and would
 * scale with the corpus, which is exactly the wrong direction.
 */
export interface MatchingContext {
  index: IngredientIndex;
  /**
   * The same corpus the index was built from, kept so the lookup routes can serve exactly
   * what the matcher can resolve. Two sources would eventually disagree, and a search
   * result the analyser cannot match is worse than no search at all.
   *
   * Sorted by `inciName`. At glossary scale this is several thousand comparisons, which is
   * worth paying once per load rather than on every unfiltered listing request.
   */
  records: IngredientRecord[];
  rules: SensitivityRule[];
  loadedAt: Date;
  /** Set by the database loader. Contexts built by hand, in tests, carry none. */
  health?: CorpusHealth;
}

/** Shape drizzle returns for the ingredients-to-tags left join. */
export interface JoinedRow {
  ingredients: {
    id: string;
    inciName: string;
    aliases: string[];
    regulatoryStatus: IngredientRecord['regulatoryStatus'];
    sourceCitation: string;
  };
  ingredient_risk_tags: {
    riskCategory: IngredientRecord['riskTags'][number]['riskCategory'];
    sourceCitation: string;
  } | null;
}

/**
 * Collapses the join back into one record per ingredient. A left join is used so an
 * ingredient with no risk tag still appears — dropping those would make an untagged
 * ingredient indistinguishable from one we have never heard of.
 */
export function collateRecords(rows: JoinedRow[]): IngredientRecord[] {
  const byId = new Map<string, IngredientRecord>();

  for (const row of rows) {
    const i = row.ingredients;
    let record = byId.get(i.id);
    if (!record) {
      record = {
        id: i.id,
        inciName: i.inciName,
        aliases: i.aliases,
        regulatoryStatus: i.regulatoryStatus,
        sourceCitation: i.sourceCitation,
        riskTags: [],
      };
      byId.set(i.id, record);
    }

    const tag = row.ingredient_risk_tags;
    if (tag) {
      record.riskTags.push({
        riskCategory: tag.riskCategory,
        sourceCitation: tag.sourceCitation,
      });
    }
  }

  return [...byId.values()];
}

let cached: MatchingContext | null = null;
let inflight: Promise<MatchingContext> | null = null;
let lastFailure: { error: unknown; at: number } | null = null;

/**
 * How long a failed or incomplete load is remembered before the database is read again.
 * Short enough that reseeding the corpus fixes a running server within a minute, without a
 * redeploy; long enough that a broken corpus does not cost a full-table read per request.
 */
export const RETRY_AFTER_MS = 30_000;

/**
 * Reads the whole corpus and assesses it, without refusing an incomplete one. For the seed
 * and measurement tools, which must work on exactly the empty or partial corpus the server
 * refuses to answer from. The server uses `loadMatchingContext`.
 */
export async function readCorpus(): Promise<MatchingContext & { health: CorpusHealth }> {
  // Imported here rather than at the top: db/client throws without DATABASE_URL, which would
  // make this whole module unimportable, and with it every test of collateRecords, on any
  // machine that has no database configured, CI included.
  const { db } = await import('../db/client');
  const rows = await db
    .select()
    .from(ingredients)
    .leftJoin(ingredientRiskTags, eq(ingredientRiskTags.ingredientId, ingredients.id));

  const records = collateRecords(rows as JoinedRow[]);
  const rules = (await db.select().from(skinTypeSensitivity)) as SensitivityRule[];

  // Sorted here, once. It gives the unfiltered listing its order for free, and it settles
  // which record wins when two sources derive the same key by name instead of by whichever
  // row Postgres happened to return first.
  records.sort((a, b) => a.inciName.localeCompare(b.inciName));

  const index = buildIngredientIndex(records);
  const health = assessCorpus(records, rules, index);
  return { index, records, rules, loadedAt: new Date(), health };
}

async function refresh(): Promise<MatchingContext> {
  const context = await readCorpus();
  if (!context.health.ok) throw new CorpusUnavailableError(context.health);
  return context;
}

/**
 * Returns the cached context, loading it on first use.
 *
 * Concurrent callers share one in-flight load. Without that, a cold start under load
 * would fire a separate full-table read per request.
 *
 * Only a healthy corpus is cached. A failed or incomplete load is rethrown to every caller
 * for `RETRY_AFTER_MS` and then tried again, so the server recovers on its own once the
 * database is reachable and seeded.
 */
export function loadMatchingContext(now: () => number = Date.now): Promise<MatchingContext> {
  if (cached) return Promise.resolve(cached);
  if (lastFailure && now() - lastFailure.at < RETRY_AFTER_MS) {
    return Promise.reject(lastFailure.error);
  }

  inflight ??= refresh()
    .then((context) => {
      cached = context;
      lastFailure = null;
      return context;
    })
    .catch((error: unknown) => {
      lastFailure = { error, at: now() };
      throw error;
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

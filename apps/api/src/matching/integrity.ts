import {
  buildIngredientIndex,
  lookup,
  type IngredientIndex,
  type IngredientRecord,
  type SensitivityRule,
} from './matcher';

/**
 * Whether a loaded corpus is fit to answer with.
 *
 * Every name the matcher cannot resolve is reported as "not recognised", which is the
 * honest answer when the corpus is complete and the name is unusual. When the corpus itself
 * is missing rows, the same answer is a lie told about every ingredient on every label, and
 * nothing on the screen would say so. So the corpus is checked once per load, and an
 * incomplete one is refused rather than served.
 */

/**
 * A complete corpus holds thousands of identities (the EU Glossary alone is about 7,600,
 * CosIng about 28,000). Well below that, something has gone wrong with the data, not with
 * a label.
 */
export const MIN_INGREDIENTS = 1_000;
/** The curated Annex III list carries about 90 tagged entries; fewer means it was not seeded. */
export const MIN_RISK_TAGGED = 50;

/**
 * Names that must resolve, chosen because they are on nearly every real label or are core
 * regulated allergens. Each group names the seed that supplies it, so a failure says which
 * command to run.
 */
export const SENTINELS: Readonly<Record<'identity' | 'curated', readonly string[]>> = {
  identity: [
    'Aqua',
    'Water',
    'Glycerin',
    'Sodium Laureth Sulfate',
    'Cetearyl Alcohol',
    'Dimethicone',
    'Citric Acid',
    'Phenoxyethanol',
    'Tocopherol',
  ],
  curated: ['Linalool', 'Limonene', 'Geraniol', 'Coumarin', 'Methylisothiazolinone'],
};

export interface CorpusHealth {
  ok: boolean;
  ingredients: number;
  riskTagged: number;
  rules: number;
  missingSentinels: string[];
  /** Plain sentences, each naming what is wrong and what restores it. */
  problems: string[];
}

/**
 * Thrown instead of answering from an incomplete corpus. `expose` lets the error handler
 * show this one 5xx message to the caller: unlike an internal fault, it is something the
 * person needs to read, because the alternative is a result that looks real and is not.
 */
export class CorpusUnavailableError extends Error {
  readonly statusCode = 503;
  readonly expose = true;

  constructor(readonly health: CorpusHealth) {
    super(
      'The ingredient reference data is not fully loaded, so this label cannot be checked reliably. Nothing has been marked as safe or unsafe. Try again in a few minutes.',
    );
    this.name = 'CorpusUnavailableError';
  }
}

export function assessCorpus(
  records: readonly IngredientRecord[],
  rules: readonly SensitivityRule[],
  index: IngredientIndex = buildIngredientIndex([...records]),
): CorpusHealth {
  const riskTagged = records.filter((r) => r.riskTags.length > 0).length;
  const missing = (names: readonly string[]) => names.filter((n) => !lookup(index, n));
  const missingIdentity = missing(SENTINELS.identity);
  const missingCurated = missing(SENTINELS.curated);
  const problems: string[] = [];

  if (records.length < MIN_INGREDIENTS) {
    problems.push(
      `Only ${records.length} ingredients are loaded; a complete corpus has thousands. Run seed:identity with the CosIng or EU Glossary CSV.`,
    );
  }
  if (missingIdentity.length > 0) {
    problems.push(
      `Common ingredients are missing (${missingIdentity.join(', ')}). Run seed:identity with the CosIng or EU Glossary CSV.`,
    );
  }
  if (riskTagged < MIN_RISK_TAGGED || missingCurated.length > 0) {
    problems.push(
      `The curated allergen list is incomplete (${riskTagged} tagged${missingCurated.length > 0 ? `; missing ${missingCurated.join(', ')}` : ''}). Run seed:curated.`,
    );
  }
  if (rules.length === 0) {
    problems.push('No skin-type rules are loaded. Run seed:skin-types.');
  }

  return {
    ok: problems.length === 0,
    ingredients: records.length,
    riskTagged,
    rules: rules.length,
    missingSentinels: [...missingIdentity, ...missingCurated],
    problems,
  };
}

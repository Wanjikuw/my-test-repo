/**
 * Seeds identity-only ingredients from the EU Glossary of Common Ingredient Names
 * (Commission Decision 96/335/EC).
 *
 * These rows carry no risk tag and `regulatory_status = none`. That is the whole point:
 * the corpus previously held nothing but risk-bearing and prohibited substances, so an
 * ordinary label's water and emollients were indistinguishable from substances we have
 * never heard of, and rule 7 reported both the same way. A recognised-and-unremarkable
 * ingredient is a different fact from an unrecognised one, and the dataset could not say
 * so until now.
 *
 * The Glossary establishes identity only and predates Regulation (EC) No 1223/2009, so it
 * is never a source for risk or for restriction status — Section 2d of the rubric measures
 * exactly how unusable its own `Restriction` column is. Nothing here ever writes a tag.
 *
 * A curated row always wins. Any Glossary name that already resolves against the seeded
 * corpus is skipped before insert, and the upsert is scoped so it can only ever rewrite a
 * row that is already attributed to the Glossary. A bulk identity import must not be able
 * to overwrite a cited Annex entry.
 *
 * Usage: tsx src/db/seed/seed-identity-baseline.ts --glossary <csv> [--dry-run]
 */
import { readFileSync } from 'node:fs';
import { inArray, sql } from 'drizzle-orm';
import { ingredients } from '../schema';
import { headerIndex, parseCsv } from './lib/csv';
import { buildIngredientIndex, lookup, type IngredientRecord } from '../../matching/matcher';
import { normaliseInciName } from '../../matching/normalise';

export const GLOSSARY_CITATION =
  'EU Glossary of Common Ingredient Names (Commission Decision 96/335/EC) — identity only; establishes that the name denotes a known cosmetic ingredient, and nothing about its risk';

export const COSING_CITATION =
  'European Commission CosIng database, Ingredients/Fragrance Inventory — identity only; establishes that the name denotes a known cosmetic ingredient, and nothing about its risk';

/** Rows this script owns and may rewrite. Anything else is a cited entry it must not touch. */
export const IDENTITY_CITATIONS: readonly string[] = [GLOSSARY_CITATION, COSING_CITATION];

/** The CosIng export carries its own reference-number column; the Glossary extract does not. */
export function detectIdentitySource(csv: string): 'cosing' | 'glossary' {
  return /COSING Ref No/i.test(csv.slice(0, 5_000)) ? 'cosing' : 'glossary';
}

const CHUNK_SIZE = 500;

function chunk<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  return batches;
}

export interface GlossaryIdentity {
  inciName: string;
  /** Other names the Glossary itself gives for the same row. Never invented here. */
  aliases: string[];
}

/**
 * The Glossary is typeset in two narrow columns, so long names are broken across a line
 * with a hyphen and the break survives into the CSV: `ACANTHOPANAX SENTI- COSUS EXTRACT`.
 * Seeding that verbatim stores a name no label will ever print. `validate-identity.ts`
 * applies the same fold, which is what let it corroborate 59 of 62 entries by CAS.
 *
 * Only a hyphen followed by whitespace is joined. A hyphen inside a name — `PEG-8`,
 * `C12-15 ALKYL BENZOATE` — has no space after it and is left alone.
 */
export function repairColumnBreaks(raw: string): string {
  return raw.replace(/-\s+/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Distinct INCI names from the Glossary, deduplicated on the matcher's own key so two
 * spellings of one name cannot become two ingredients.
 *
 * Aliases come from the row's own `INN name` and `Ph. Eur. Name` columns. This is the
 * whole reason a label reading `Water` can now be resolved: row L421 is
 * `AQUA | INN name: water | Ph. Eur. Name: aqua`, so the synonym is stated by the source
 * and nothing has to be asserted about it. `water` alone appears on 1,011 of 1,299 real
 * labels, and every one of them used to come back unrecognised.
 *
 * Names are stored as the source prints them, in capitals. The document writes them in
 * title case in its description column for only 1,475 of 7,662 rows, and title-casing the
 * rest mechanically would turn PEG, PVP, EDTA and every other INCI acronym into a word
 * that is simply wrong. An ugly name is recoverable at render time; a wrong one is not.
 */
/**
 * Names that differ between the EU INCI list and what labels print: the EU uses `Aqua` and
 * `Parfum`, US and many African-market labels print `Water` and `Fragrance` or `Perfume`, and
 * French labels add `Eau`. The Glossary extract happened to carry `water` as AQUA's INN name;
 * CosIng does not, so the pairing is stated here rather than left to the source.
 */
export const REGIONAL_INCI_SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  AQUA: ['Water', 'Eau'],
  PARFUM: ['Fragrance', 'Perfume'],
};

export function readGlossaryIdentities(csv: string): GlossaryIdentity[] {
  const rows = parseCsv(csv.replace(/^\uFEFF/, ''));
  if (rows.length === 0) throw new Error('glossary CSV is empty');
  // The CosIng export opens with a few lines of title and date before its header; the
  // Glossary extract does not. Either way the header is the first row naming the column.
  const headerAt = rows
    .slice(0, 50)
    .findIndex((row) => row.some((cell) => cell.trim() === 'INCI name'));
  const header = rows[headerAt];
  if (headerAt === -1 || !header) throw new Error('glossary CSV has no "INCI name" column');
  const index = headerIndex(header);
  const iName = index.get('INCI name');
  if (iName === undefined) throw new Error('glossary CSV has no "INCI name" column');
  const synonymColumns = ['INN name', 'Ph. Eur. Name']
    .map((column) => index.get(column))
    .filter((i): i is number => i !== undefined);

  const byKey = new Map<string, GlossaryIdentity>();
  for (let r = headerAt + 1; r < rows.length; r++) {
    const name = repairColumnBreaks(rows[r]?.[iName] ?? '');
    if (!name || name.length < 2) continue;
    const key = normaliseInciName(name);
    if (!key || byKey.has(key)) continue;

    const aliasKeys = new Set([key]);
    const aliases: string[] = [];
    const candidates = [
      ...synonymColumns.map((column) => repairColumnBreaks(rows[r]?.[column] ?? '')),
      ...(REGIONAL_INCI_SYNONYMS[name.toUpperCase()] ?? []),
    ];
    for (const synonym of candidates) {
      if (synonym.length < 2) continue;
      const synonymKey = normaliseInciName(synonym);
      if (!synonymKey || aliasKeys.has(synonymKey)) continue;
      aliasKeys.add(synonymKey);
      aliases.push(synonym);
    }

    byKey.set(key, { inciName: name, aliases });
  }
  return [...byKey.values()];
}

/**
 * Glossary rows the seeded corpus already resolves, which must keep their citation.
 *
 * Aliases are filtered as well as names. An alias generates an `exact` key just as a
 * primary name does, so an unfiltered synonym could take a cited Annex entry's key and
 * the winner would come down to insertion order.
 */
export function partitionAgainstCorpus(
  identities: GlossaryIdentity[],
  records: IngredientRecord[],
): { fresh: GlossaryIdentity[]; alreadyKnown: GlossaryIdentity[] } {
  const index = buildIngredientIndex(records);
  const fresh: GlossaryIdentity[] = [];
  const alreadyKnown: GlossaryIdentity[] = [];
  for (const identity of identities) {
    if (lookup(index, identity.inciName)) {
      alreadyKnown.push(identity);
      continue;
    }
    fresh.push({
      inciName: identity.inciName,
      aliases: identity.aliases.filter((alias) => !lookup(index, alias)),
    });
  }
  return { fresh, alreadyKnown };
}

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i === -1 ? undefined : process.argv[i + 1];
}

async function main() {
  const glossaryPath = arg('--glossary');
  const dryRun = process.argv.includes('--dry-run');
  if (!glossaryPath) {
    console.error('Usage: tsx seed-identity-baseline.ts --glossary <csv> [--dry-run]');
    process.exit(1);
  }

  const csv = readFileSync(glossaryPath, 'utf-8');
  const source = detectIdentitySource(csv);
  const citation = source === 'cosing' ? COSING_CITATION : GLOSSARY_CITATION;
  const identities = readGlossaryIdentities(csv);
  console.log(`Source: ${source === 'cosing' ? 'CosIng' : 'EU Glossary'}`);
  console.log(`Identities in the file: ${identities.length}`);

  const { readCorpus } = await import('../../matching/context');
  const context = await readCorpus();

  // Partitioned against the cited corpus only. Measuring against everything would count
  // this script's own previous output as "already known", and a re-run could then never
  // carry a correction — the same defect the curated seeder had with onConflictDoNothing.
  const cited = context.records.filter((r) => !IDENTITY_CITATIONS.includes(r.sourceCitation));
  const { fresh, alreadyKnown } = partitionAgainstCorpus(identities, cited);

  console.log(`Already resolvable, left untouched: ${alreadyKnown.length}`);
  console.log(`New identity rows to write        : ${fresh.length}`);
  console.log(
    `Synonyms carried from the source   : ${fresh.reduce((n, i) => n + i.aliases.length, 0)}`,
  );

  if (dryRun) {
    console.log('Dry run — nothing written.');
    return;
  }

  const { db } = await import('../client');
  let written = 0;
  for (const batch of chunk(fresh, CHUNK_SIZE)) {
    const rows = await db
      .insert(ingredients)
      .values(
        batch.map((identity) => ({
          inciName: identity.inciName,
          aliases: identity.aliases,
          regulatoryStatus: 'none' as const,
          sourceCitation: citation,
        })),
      )
      .onConflictDoUpdate({
        target: ingredients.inciName,
        set: { aliases: sql`excluded.aliases`, sourceCitation: sql`excluded.source_citation` },
        // Only a row already attributed to an identity source may be rewritten by this script.
        setWhere: inArray(ingredients.sourceCitation, [...IDENTITY_CITATIONS]),
      })
      .returning({ id: ingredients.id });
    written += rows.length;
  }

  console.log(`Done. ${written} identity rows written, 0 risk tags — by design.`);

  // The point of seeding is a corpus the server will answer from, so that is what is checked.
  const after = await readCorpus();
  console.log(
    `Corpus now: ${after.health.ingredients} ingredients, ${after.health.riskTagged} risk-tagged, ${after.health.rules} skin-type rules.`,
  );
  if (!after.health.ok) {
    for (const problem of after.health.problems) console.error(`NOT READY: ${problem}`);
    process.exit(1);
  }
  console.log('Corpus check passed: the API will answer from this data.');
}

if (require.main === module) {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

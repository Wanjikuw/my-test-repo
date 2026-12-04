/**
 * Reports whether the database holds a corpus the API will answer from, and why not.
 * Exits non-zero when it does not, so it can gate a deploy or a restore.
 *
 * Usage: tsx src/db/seed/check-corpus.ts
 */
import { readCorpus } from '../../matching/context';
import { SENTINELS } from '../../matching/integrity';
import { lookup } from '../../matching/matcher';

async function main() {
  const { health, index } = await readCorpus();

  console.log(`ingredients        : ${health.ingredients}`);
  console.log(`risk-tagged        : ${health.riskTagged}`);
  console.log(`skin-type rules    : ${health.rules}`);
  console.log('');
  for (const name of [...SENTINELS.identity, ...SENTINELS.curated]) {
    const hit = lookup(index, name);
    console.log(
      `  ${hit ? 'found  ' : 'MISSING'}  ${name}${hit ? `  ->  ${hit.record.inciName}` : ''}`,
    );
  }
  console.log('');

  if (!health.ok) {
    for (const problem of health.problems) console.error(`NOT READY: ${problem}`);
    process.exit(1);
  }
  console.log('READY: the API will answer from this corpus.');
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

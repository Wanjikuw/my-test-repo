import Fastify from 'fastify';
import { describe, it, expect } from 'vitest';
import { healthRoutes } from './health';
import { assessCorpus, CorpusUnavailableError } from '../matching/integrity';
import type { MatchingContext } from '../matching/context';
import { buildIngredientIndex } from '../matching/matcher';

describe('GET /health', () => {
  it('returns status ok', async () => {
    const app = Fastify();
    await app.register(healthRoutes);

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.status).toBe('ok');
  });
});

describe('GET /ready', () => {
  const tinyContext = (): MatchingContext => {
    const records = [
      {
        id: '1',
        inciName: 'Linalool',
        aliases: [],
        regulatoryStatus: 'restricted' as const,
        sourceCitation: 'Annex III',
        riskTags: [],
      },
    ];
    return { index: buildIngredientIndex(records), records, rules: [], loadedAt: new Date(0) };
  };

  const ready = async (loadContext: () => Promise<MatchingContext>) => {
    const app = Fastify({ logger: false });
    await app.register(healthRoutes, { loadContext });
    return app.inject({ method: 'GET', url: '/ready' });
  };

  it('reports a corpus too small to answer from, with what to run', async () => {
    const response = await ready(async () => tinyContext());
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ status: 'not-ready', corpus: { ingredients: 1 } });
    expect(response.json().problems.join(' ')).toMatch(/seed:identity/);
  });

  it('reports what the loader refused', async () => {
    const health = assessCorpus([], []);
    const response = await ready(async () => {
      throw new CorpusUnavailableError(health);
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ status: 'not-ready', corpus: { ingredients: 0 } });
  });

  it('says the database could not be reached, without its error', async () => {
    const response = await ready(async () => {
      throw new Error('connect ECONNREFUSED postgres://user:secret@db');
    });
    expect(response.statusCode).toBe(503);
    expect(response.body).not.toContain('secret');
    expect(response.json().problems).toEqual(['The ingredient database could not be reached.']);
  });

  it('is ready when the loader vouches for the corpus', async () => {
    const context = tinyContext();
    context.health = { ...assessCorpus([], []), ok: true, ingredients: 9000, problems: [] };
    const response = await ready(async () => context);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ready', corpus: { ingredients: 9000 } });
  });
});

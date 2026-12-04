import type { FastifyInstance } from 'fastify';
import { assessCorpus, CorpusUnavailableError } from '../matching/integrity';
import { loadContextLazily, type LoadContext } from './support';

export interface HealthRouteOptions {
  loadContext?: LoadContext;
}

export async function healthRoutes(app: FastifyInstance, options: HealthRouteOptions = {}) {
  const loadContext = options.loadContext ?? loadContextLazily;

  // Open to everyone: Render's probe, an uptime monitor and the web app's wake-up ping have no
  // account to sign in with. Liveness only: it touches no database, so it answers while the
  // corpus is still loading.
  app.get('/health', { config: { public: true } }, async () => {
    return {
      status: 'ok',
      service: 'allergy-checker-api',
      timestamp: new Date().toISOString(),
    };
  });

  // Readiness: whether an analysis would be answered from a complete corpus. Counts only,
  // no ingredient data, so it is safe to leave open; it is how a deploy or a reseed is
  // confirmed from outside.
  app.get('/ready', { config: { public: true } }, async (request, reply) => {
    try {
      const context = await loadContext();
      const health = context.health ?? assessCorpus(context.records, context.rules, context.index);
      const corpus = {
        ingredients: health.ingredients,
        riskTagged: health.riskTagged,
        rules: health.rules,
        loadedAt: context.loadedAt.toISOString(),
      };
      if (!health.ok) {
        return reply.code(503).send({ status: 'not-ready', corpus, problems: health.problems });
      }
      return { status: 'ready', corpus };
    } catch (error) {
      if (error instanceof CorpusUnavailableError) {
        const { ingredients, riskTagged, rules, problems } = error.health;
        return reply
          .code(503)
          .send({ status: 'not-ready', corpus: { ingredients, riskTagged, rules }, problems });
      }
      request.log.error({ err: error }, 'readiness check could not load the corpus');
      return reply
        .code(503)
        .send({ status: 'not-ready', problems: ['The ingredient database could not be reached.'] });
    }
  });
}

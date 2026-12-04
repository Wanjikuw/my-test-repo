import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { config as loadEnvFile } from 'dotenv';
import { healthRoutes } from './routes/health';
import { analyzeRoutes } from './routes/analyze';
import { ingredientRoutes } from './routes/ingredients';
import { productRoutes } from './routes/product';
import { ocrRoutes } from './routes/ocr';
import { loadContextLazily, type LoadContext } from './routes/support';
import { captureServerError, initObservability } from './observability';
import { resolveAuth } from './auth/config';
import { registerAuth } from './auth/guard';
import { resolveUserLimit } from './auth/user-limit';
import type { TokenVerifier } from './auth/verify';

export interface RateLimitSettings {
  max: number;
  timeWindow: string | number;
}

export interface ServerOptions {
  logger?: boolean;
  /** Overrides the env-derived limit. `false` disables it, for tests that need volume. */
  rateLimit?: RateLimitSettings | false;
  /** Overrides the database-backed corpus, so the whole server can be exercised without one. */
  loadContext?: LoadContext;
  /** Stands in for the network on the barcode route, so tests never call Open Beauty Facts. */
  fetch?: typeof fetch;
  /** Stands in for OCR_SPACE_API_KEY on the online-reader route. */
  ocrApiKey?: string;
  /**
   * Overrides the env-derived sign-in check. `false` leaves every route open, which is for
   * tests; a function enforces sign-in with it, so a test can do so without a Supabase project.
   */
  auth?: TokenVerifier | false;
}

/**
 * Reflecting whatever origin asks is a development convenience. In production it would
 * let any website call this API with the user's credentials the moment auth exists, so an
 * unset allowlist is treated as a configuration error rather than as a permissive default.
 */
export function resolveCorsOrigin(env: NodeJS.ProcessEnv = process.env): string[] | boolean {
  const configured = env.CORS_ORIGIN?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (configured && configured.length > 0) return configured;

  if (env.NODE_ENV === 'production') {
    throw new Error(
      'CORS_ORIGIN must be set in production. Refusing to start rather than reflect any origin.',
    );
  }

  return true;
}

export function resolveRateLimit(env: NodeJS.ProcessEnv = process.env): RateLimitSettings {
  const configured = Number(env.RATE_LIMIT_MAX);
  return {
    max: Number.isFinite(configured) && configured > 0 ? configured : 100,
    timeWindow: env.RATE_LIMIT_WINDOW ?? '1 minute',
  };
}

/**
 * Behind Render's load balancer every request arrives from the same address, so without
 * this the rate limiter buckets the entire internet together and one busy caller locks
 * out everyone. It stays off by default because trusting forwarding headers when nothing
 * sets them lets a caller spoof their own address.
 */
export function resolveTrustProxy(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.TRUST_PROXY === 'true';
}

export async function buildServer(options: ServerOptions = {}): Promise<FastifyInstance> {
  const server = Fastify({
    logger: options.logger ?? true,
    trustProxy: resolveTrustProxy(),
  });

  const limits = options.rateLimit ?? resolveRateLimit();
  if (limits !== false) {
    await server.register(rateLimit, {
      max: limits.max,
      timeWindow: limits.timeWindow,
      // Render probes health every few seconds; a throttled probe would look like an outage.
      allowList: (request) => request.url === '/health',
    });
  }

  // The error body is the one thing a client always sees, so it never carries a stack or
  // a driver message. Anything the framework did not classify is assumed to be ours and
  // is reported as a bare 500; the detail goes to the log, and to Sentry and the alert
  // webhook when configured, keyed by request id.
  server.setErrorHandler((error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
    const statusCode = error.statusCode ?? 500;
    request.log.error({ err: error, requestId: request.id }, 'request failed');

    if (statusCode >= 500) {
      captureServerError(error, {
        requestId: request.id,
        method: request.method,
        url: request.url,
        statusCode,
      });
      // Only an error that marks itself as safe to show gets its message through.
      const exposed = 'expose' in error && error.expose === true;
      reply
        .status(statusCode)
        .send({ error: exposed ? error.message : 'Internal Server Error', requestId: request.id });
      return;
    }

    reply.status(statusCode).send({ error: error.message, requestId: request.id });
  });

  // maxAge lets a browser reuse a preflight for ten minutes instead of the five seconds it
  // assumes when the header is absent.
  await server.register(cors, { origin: resolveCorsOrigin(), maxAge: 600 });

  const verifier = options.auth === undefined ? resolveAuth() : options.auth || null;
  registerAuth(server, verifier, options.rateLimit === false ? false : resolveUserLimit());
  if (!verifier && process.env.NODE_ENV === 'production') {
    server.log.warn('AUTH_REQUIRED=false: this API answers callers who have not signed in.');
  }

  const routeOptions = options.loadContext ? { loadContext: options.loadContext } : {};
  await server.register(healthRoutes, routeOptions);
  await server.register(analyzeRoutes, routeOptions);
  await server.register(ingredientRoutes, routeOptions);
  await server.register(productRoutes, { fetch: options.fetch });
  await server.register(ocrRoutes, { fetch: options.fetch, apiKey: options.ocrApiKey });

  return server;
}

async function main() {
  // Read before anything consults process.env. Deployed machines ship no .env file, so
  // there this is a no-op and the platform's secrets are what is read. Quiet because dotenv 17
  // and later print a line on every call, even when there is no file to read.
  loadEnvFile({ path: ['.env', '../../.env'], quiet: true });
  initObservability();
  const server = await buildServer();
  const port = Number(process.env.PORT ?? 3001);
  await server.listen({ port, host: '0.0.0.0' });

  // Build the index now rather than on the first request, so a cold machine answers its
  // first user at warm speed and a bad DATABASE_URL or an unseeded corpus shows up in the
  // boot log, with what to run to fix it.
  loadContextLazily().then(
    (context) => server.log.info({ ingredients: context.records.length }, 'corpus loaded'),
    (err: unknown) => server.log.error({ err }, 'corpus load failed'),
  );
}

// Guarded so importing buildServer in a test does not start a listening server.
if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

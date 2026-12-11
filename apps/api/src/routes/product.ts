import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type {
  ProductResponse,
  ProductSearchItem,
  ProductSearchResponse,
} from '@allergy-checker/shared';
import { parseOrThrow } from './support';

const OBF_BASE = 'https://world.openbeautyfacts.org/api/v2/product';
const OBF_SEARCH = 'https://world.openbeautyfacts.org/cgi/search.pl';
const TIMEOUT_MS = 8_000;
/** Text search is slower upstream than a lookup by barcode. */
const SEARCH_TIMEOUT_MS = 12_000;
/** A product record is a few kilobytes; this stops a misbehaving upstream filling memory. */
const MAX_BODY_CHARS = 200_000;
/** A page of search results carries up to PAGE_SIZE full ingredient lists. */
const MAX_SEARCH_BODY_CHARS = 1_000_000;
export const MAX_INGREDIENT_CHARS = 5_000;
const FIELDS = 'product_name,brands,ingredients_text,ingredients_text_en';
const SEARCH_FIELDS = `code,${FIELDS}`;
export const SEARCH_PAGE_SIZE = 20;
export const MAX_SEARCH_PAGE = 10;
export const MAX_QUERY_CHARS = 100;

/**
 * The same search is often repeated, by one person paging back or by several looking up the
 * same popular product, and every call costs a free community service. Ten minutes is short
 * enough that a list someone has just corrected upstream appears soon.
 */
const SEARCH_CACHE_TTL_MS = 10 * 60_000;
const SEARCH_CACHE_MAX = 200;

const Params = z.object({
  barcode: z.string().regex(/^\d{8,14}$/, 'A barcode is 8 to 14 digits.'),
});

const SearchQuery = z.object({
  q: z
    .string()
    .trim()
    .min(2, 'Type at least two letters of the product or brand.')
    .max(MAX_QUERY_CHARS, `A search is at most ${MAX_QUERY_CHARS} characters.`),
  page: z.coerce.number().int().min(1).max(MAX_SEARCH_PAGE).default(1),
});

export interface ProductRouteOptions {
  fetch?: typeof fetch | undefined;
}

interface ObfProduct {
  code?: unknown;
  product_name?: unknown;
  brands?: unknown;
  ingredients_text?: unknown;
  ingredients_text_en?: unknown;
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;

const ingredientsOf = (product: ObfProduct): string | null =>
  (text(product.ingredients_text_en) ?? text(product.ingredients_text))?.slice(
    0,
    MAX_INGREDIENT_CHARS,
  ) ?? null;

/**
 * Turns one upstream page into results: only products with a usable barcode, each once, and
 * those with an ingredient list first. The upstream's own order is kept within each group,
 * since it ranks by relevance and popularity.
 */
export function toSearchItems(products: unknown): ProductSearchItem[] {
  if (!Array.isArray(products)) return [];
  const seen = new Set<string>();
  const items: ProductSearchItem[] = [];
  for (const raw of products as ObfProduct[]) {
    const barcode = text(raw?.code);
    if (!barcode || !/^\d{8,14}$/.test(barcode) || seen.has(barcode)) continue;
    const name = text(raw.product_name);
    const brand = text(raw.brands);
    if (!name && !brand) continue;
    seen.add(barcode);
    items.push({ barcode, name, brand, ingredientsText: ingredientsOf(raw) });
  }
  return [
    ...items.filter((item) => item.ingredientsText !== null),
    ...items.filter((item) => item.ingredientsText === null),
  ];
}

export async function productRoutes(app: FastifyInstance, options: ProductRouteOptions = {}) {
  const fetchImpl = options.fetch ?? fetch;
  const searchCache = new Map<string, { at: number; value: ProductSearchResponse }>();

  app.get(
    '/products/search',
    // Same budget as the barcode lookup: every miss is a call to a free community service.
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { q, page } = parseOrThrow(SearchQuery, request.query);
      const key = `${q.toLowerCase().replace(/\s+/g, ' ')}\u0000${page}`;
      const hit = searchCache.get(key);
      if (hit && Date.now() - hit.at < SEARCH_CACHE_TTL_MS) return hit.value;

      const params = new URLSearchParams({
        search_terms: q,
        search_simple: '1',
        action: 'process',
        json: '1',
        page: String(page),
        page_size: String(SEARCH_PAGE_SIZE),
        fields: SEARCH_FIELDS,
      });

      let payload: { count?: unknown; products?: unknown } | null;
      try {
        const response = await fetchImpl(`${OBF_SEARCH}?${params.toString()}`, {
          headers: { 'User-Agent': 'Angalia/1.0 (ingredient checker)', Accept: 'application/json' },
          signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
        });
        if (!response.ok) throw new Error(`upstream ${response.status}`);
        const body = await response.text();
        if (body.length > MAX_SEARCH_BODY_CHARS) throw new Error('upstream body too large');
        payload = JSON.parse(body) as typeof payload;
      } catch (error) {
        request.log.warn({ err: error }, 'open beauty facts search failed');
        return reply.code(502).send({ error: 'The product database could not be reached.' });
      }

      const total = typeof payload?.count === 'number' ? payload.count : 0;
      const value: ProductSearchResponse = {
        items: toSearchItems(payload?.products),
        total,
        page,
        pageSize: SEARCH_PAGE_SIZE,
        hasMore: page < MAX_SEARCH_PAGE && page * SEARCH_PAGE_SIZE < total,
      };

      if (searchCache.size >= SEARCH_CACHE_MAX) {
        const oldest = searchCache.keys().next().value;
        if (oldest !== undefined) searchCache.delete(oldest);
      }
      searchCache.set(key, { at: Date.now(), value });
      return value;
    },
  );

  app.get(
    '/product/:barcode',
    // Every call is a request to a free community service, so the budget is low.
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { barcode } = parseOrThrow(Params, request.params);

      let payload: { status?: unknown; product?: ObfProduct } | null;
      try {
        const response = await fetchImpl(`${OBF_BASE}/${barcode}.json?fields=${FIELDS}`, {
          headers: { 'User-Agent': 'Angalia/1.0 (ingredient checker)', Accept: 'application/json' },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (response.status === 404) {
          return reply.code(404).send({ error: 'No product with that barcode was found.' });
        }
        if (!response.ok) throw new Error(`upstream ${response.status}`);
        const body = await response.text();
        if (body.length > MAX_BODY_CHARS) throw new Error('upstream body too large');
        payload = JSON.parse(body) as typeof payload;
      } catch (error) {
        request.log.warn({ err: error }, 'open beauty facts lookup failed');
        return reply.code(502).send({ error: 'The product database could not be reached.' });
      }

      const product = payload?.status === 1 ? payload.product : undefined;
      if (!product) {
        return reply.code(404).send({ error: 'No product with that barcode was found.' });
      }
      const ingredients = text(product.ingredients_text_en) ?? text(product.ingredients_text);
      if (!ingredients) {
        return reply
          .code(404)
          .send({ error: 'That product is listed, but without an ingredient list.' });
      }

      return {
        barcode,
        name: text(product.product_name),
        brand: text(product.brands),
        ingredientsText: ingredients.slice(0, MAX_INGREDIENT_CHARS),
      } satisfies ProductResponse;
    },
  );
}

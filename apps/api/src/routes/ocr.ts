import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parseOrThrow } from './support';

const OCR_SPACE_URL = 'https://api.ocr.space/parse/image';
const TIMEOUT_MS = 25_000;
/** OCR.space's free plan refuses files over 1 MB; base64 adds a third, plus the data-URL prefix. */
export const MAX_IMAGE_CHARS = 1_400_000;
export const MAX_TEXT_CHARS = 5_000;
/** The free key allows 500 requests a day. Stopping short keeps one busy day from using it all. */
const DEFAULT_DAILY_LIMIT = 400;

const Body = z.object({
  image: z
    .string()
    .max(MAX_IMAGE_CHARS, 'That photo is too large.')
    .regex(/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/, 'Send a JPEG or PNG photo.'),
});

export interface OcrRouteOptions {
  fetch?: typeof fetch | undefined;
  /** Overrides OCR_SPACE_API_KEY. Without either, the route answers 503 and sends nothing. */
  apiKey?: string | undefined;
  dailyLimit?: number | undefined;
}

interface OcrSpaceResponse {
  IsErroredOnProcessing?: unknown;
  ParsedResults?: unknown;
}

function parsedText(payload: OcrSpaceResponse): string {
  if (!Array.isArray(payload.ParsedResults)) return '';
  return payload.ParsedResults.map((part: unknown) =>
    part && typeof part === 'object' && 'ParsedText' in part && typeof part.ParsedText === 'string'
      ? part.ParsedText
      : '',
  )
    .join('\n')
    .replace(/\r\n?/g, '\n')
    .trim();
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * A second reader for a label photo, used only when the person has chosen to send it after
 * the on-device reader failed. The key stays here; the browser never sees it. Nothing about the
 * photo or its text is logged or stored.
 */
export async function ocrRoutes(app: FastifyInstance, options: OcrRouteOptions = {}) {
  const fetchImpl = options.fetch ?? fetch;
  const dailyLimit = options.dailyLimit ?? DEFAULT_DAILY_LIMIT;
  let day = today();
  let used = 0;

  app.post(
    '/ocr',
    {
      bodyLimit: MAX_IMAGE_CHARS + 1_000,
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const apiKey = options.apiKey ?? process.env.OCR_SPACE_API_KEY;
      if (!apiKey) {
        return reply.code(503).send({ error: 'The online reader is not available.' });
      }
      const { image } = parseOrThrow(Body, request.body);

      if (day !== today()) {
        day = today();
        used = 0;
      }
      if (used >= dailyLimit) {
        return reply
          .code(429)
          .send({ error: 'The online reader has reached its limit for today. Type the list.' });
      }
      used += 1;

      try {
        const response = await fetchImpl(OCR_SPACE_URL, {
          method: 'POST',
          headers: { apikey: apiKey, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            base64Image: image,
            language: 'eng',
            OCREngine: '2',
            scale: 'true',
            isOverlayRequired: 'false',
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!response.ok) throw new Error(`upstream ${response.status}`);
        const payload = (await response.json()) as OcrSpaceResponse;
        if (payload.IsErroredOnProcessing === true) throw new Error('upstream could not read it');
        return { text: parsedText(payload).slice(0, MAX_TEXT_CHARS) };
      } catch (error) {
        request.log.warn({ err: error }, 'ocr.space request failed');
        return reply.code(502).send({ error: 'The online reader could not read that photo.' });
      }
    },
  );
}

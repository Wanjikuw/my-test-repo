import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { buildServer } from '../index';
import { ocrRoutes, type OcrRouteOptions } from './ocr';

const IMAGE = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
const KEY = 'test-key-123';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function fakeOcrSpace(respond: () => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return respond();
  }) as typeof fetch;
  return { impl, calls };
}

async function app(options: OcrRouteOptions) {
  const server = Fastify({ logger: false });
  await server.register(ocrRoutes, options);
  return server;
}

const post = (server: Awaited<ReturnType<typeof app>>, payload: unknown) =>
  server.inject({ method: 'POST', url: '/ocr', payload: payload as object });

describe('POST /ocr', () => {
  it('returns the text, sends the key as a header and not in the body', async () => {
    const { impl, calls } = fakeOcrSpace(() =>
      json({
        IsErroredOnProcessing: false,
        ParsedResults: [{ ParsedText: 'Aqua, Glycerin\r\n' }, { ParsedText: 'Linalool ' }],
      }),
    );
    const res = await post(await app({ fetch: impl, apiKey: KEY }), { image: IMAGE });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ text: 'Aqua, Glycerin\n\nLinalool' });
    const call = calls[0];
    expect(call?.url).toBe('https://api.ocr.space/parse/image');
    expect((call?.init.headers as Record<string, string>).apikey).toBe(KEY);
    expect(String(call?.init.body)).not.toContain(KEY);
    expect(String(call?.init.body)).toContain('base64Image=data%3Aimage%2Fjpeg');
  });

  it('answers 503 and sends nothing when no key is configured', async () => {
    const { impl, calls } = fakeOcrSpace(() => json({}));
    const previous = process.env.OCR_SPACE_API_KEY;
    delete process.env.OCR_SPACE_API_KEY;
    try {
      const res = await post(await app({ fetch: impl }), { image: IMAGE });
      expect(res.statusCode).toBe(503);
      expect(calls).toHaveLength(0);
    } finally {
      if (previous !== undefined) process.env.OCR_SPACE_API_KEY = previous;
    }
  });

  it('refuses anything that is not a JPEG or PNG data URL', async () => {
    const { impl, calls } = fakeOcrSpace(() => json({}));
    const server = await app({ fetch: impl, apiKey: KEY });
    for (const image of ['hello', 'https://example.com/a.jpg', 'data:text/html;base64,AAAA']) {
      expect((await post(server, { image })).statusCode).toBe(400);
    }
    expect((await post(server, {})).statusCode).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('reports a processing error without repeating what the provider said', async () => {
    const { impl } = fakeOcrSpace(() =>
      json({ IsErroredOnProcessing: true, ErrorMessage: ['Invalid API key abc'] }),
    );
    const res = await post(await app({ fetch: impl, apiKey: KEY }), { image: IMAGE });
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toContain('abc');
  });

  it('answers 502 when the provider is down', async () => {
    const { impl } = fakeOcrSpace(() => json({}, 500));
    const res = await post(await app({ fetch: impl, apiKey: KEY }), { image: IMAGE });
    expect(res.statusCode).toBe(502);
  });

  it('stops at the daily limit so the free key is not used up', async () => {
    const { impl, calls } = fakeOcrSpace(() => json({ ParsedResults: [{ ParsedText: 'Aqua' }] }));
    const server = await app({ fetch: impl, apiKey: KEY, dailyLimit: 2 });
    expect((await post(server, { image: IMAGE })).statusCode).toBe(200);
    expect((await post(server, { image: IMAGE })).statusCode).toBe(200);
    expect((await post(server, { image: IMAGE })).statusCode).toBe(429);
    expect(calls).toHaveLength(2);
  });

  it('needs a signed-in caller on the real server', async () => {
    const server = await buildServer({
      logger: false,
      rateLimit: false,
      auth: async () => ({ id: 'user-1' }),
      ocrApiKey: KEY,
    });
    const res = await server.inject({ method: 'POST', url: '/ocr', payload: { image: IMAGE } });
    expect(res.statusCode).toBe(401);
  });
});

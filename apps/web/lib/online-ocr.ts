/** Matches the API's cap on a photo sent to the online reader (see apps/api/src/routes/ocr.ts). */
export const MAX_ONLINE_IMAGE_CHARS = 1_300_000;

const QUALITIES = [0.85, 0.7, 0.55, 0.4, 0.3] as const;

/**
 * Encodes at the best quality that still fits, trying the highest first. Null means even the
 * lowest was too large, so the caller can say so instead of sending a photo the API will refuse.
 */
export function fitImage(
  encode: (quality: number) => string,
  maxChars: number = MAX_ONLINE_IMAGE_CHARS,
): string | null {
  for (const quality of QUALITIES) {
    const dataUrl = encode(quality);
    if (dataUrl.length <= maxChars) return dataUrl;
  }
  return null;
}

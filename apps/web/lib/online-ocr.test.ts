import { describe, expect, it } from 'vitest';
import { fitImage } from './online-ocr';

describe('fitting a photo for the online reader', () => {
  it('keeps the highest quality that fits', () => {
    const sizes: Record<number, number> = { 0.85: 900, 0.7: 600, 0.55: 400, 0.4: 200, 0.3: 100 };
    expect(fitImage((q) => 'x'.repeat(sizes[q] ?? 0), 650)?.length).toBe(600);
  });

  it('tries the best quality first and stops once it fits', () => {
    const tried: number[] = [];
    fitImage((q) => {
      tried.push(q);
      return 'x';
    }, 10);
    expect(tried).toEqual([0.85]);
  });

  it('gives up with null rather than return something too large', () => {
    expect(fitImage(() => 'x'.repeat(50), 10)).toBeNull();
  });
});

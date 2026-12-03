import { describe, expect, it } from 'vitest';
import { analyseSkinPhoto, faceRegions, MIN_LANDMARKS, type Point, type Rect } from './skin-hint';

const SIZE = 400;

function landmarks(overrides: Record<number, Point> = {}): Point[] {
  const points = Array.from({ length: MIN_LANDMARKS }, () => ({ x: 0.5, y: 0.5 }));
  const base: Record<number, Point> = {
    33: { x: 0.35, y: 0.4 },
    263: { x: 0.65, y: 0.4 },
    1: { x: 0.5, y: 0.55 },
    234: { x: 0.2, y: 0.5 },
    454: { x: 0.8, y: 0.5 },
    10: { x: 0.5, y: 0.1 },
    105: { x: 0.38, y: 0.33 },
    334: { x: 0.62, y: 0.33 },
    168: { x: 0.5, y: 0.42 },
    61: { x: 0.4, y: 0.7 },
    291: { x: 0.6, y: 0.7 },
  };
  for (const [index, point] of Object.entries({ ...base, ...overrides })) {
    points[Number(index)] = point;
  }
  return points;
}

/** Skin with a little texture, so the photo is not read as flat. */
function photo(base: [number, number, number] = [200, 150, 130]) {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      const wobble = (x + y) % 2 === 0 ? 6 : -6;
      data[i] = base[0] + wobble;
      data[i + 1] = base[1] + wobble;
      data[i + 2] = base[2] + wobble;
      data[i + 3] = 255;
    }
  }
  return { data, width: SIZE, height: SIZE };
}

function paint(
  pixels: ReturnType<typeof photo>,
  rect: Rect,
  colour: [number, number, number],
  where: (x: number, y: number) => boolean = () => true,
) {
  for (let y = rect.y0; y < rect.y1; y++) {
    for (let x = rect.x0; x < rect.x1; x++) {
      if (!where(x, y)) continue;
      const i = (y * SIZE + x) * 4;
      pixels.data[i] = colour[0];
      pixels.data[i + 1] = colour[1];
      pixels.data[i + 2] = colour[2];
    }
  }
}

const SHINE: [number, number, number] = [255, 240, 235];
const stripes = (x: number) => x % 4 === 0;

function regionsOf(pixels: ReturnType<typeof photo>) {
  const found = faceRegions(landmarks(), pixels);
  if (!found.ok) throw new Error(found.reason);
  return found.regions;
}

describe('analyseSkinPhoto', () => {
  it('asks for a retake when no face was found', () => {
    expect(analyseSkinPhoto([], photo())).toMatchObject({ status: 'retake' });
  });

  it('asks for a retake when the face is tilted', () => {
    const tilted = landmarks({ 263: { x: 0.65, y: 0.6 } });
    expect(analyseSkinPhoto(tilted, photo())).toMatchObject({ status: 'retake' });
  });

  it('asks for a retake when the face is turned', () => {
    const turned = landmarks({ 1: { x: 0.3, y: 0.55 } });
    expect(analyseSkinPhoto(turned, photo())).toMatchObject({ status: 'retake' });
  });

  it('asks for a retake when the photo is too dark', () => {
    expect(analyseSkinPhoto(landmarks(), photo([30, 22, 18]))).toMatchObject({
      status: 'retake',
    });
  });

  it('narrows to normal or dry when nothing shines', () => {
    expect(analyseSkinPhoto(landmarks(), photo())).toMatchObject({
      status: 'ok',
      skinType: null,
      candidates: ['normal', 'dry'],
      rednessSeen: false,
    });
  });

  it('reads a little shine as normal, leaning combination', () => {
    const pixels = photo();
    const r = regionsOf(pixels);
    // Every 20th column: about 5% of the forehead and nose, between slight and clear.
    paint(pixels, r.forehead, SHINE, (x) => x % 20 === 0);
    paint(pixels, r.nose, SHINE, (x) => x % 20 === 0);
    expect(analyseSkinPhoto(landmarks(), pixels)).toMatchObject({
      status: 'ok',
      skinType: null,
      candidates: ['normal', 'combination'],
    });
  });

  it('suggests combination when only the forehead and nose shine', () => {
    const pixels = photo();
    const r = regionsOf(pixels);
    paint(pixels, r.forehead, SHINE, stripes);
    paint(pixels, r.nose, SHINE, stripes);
    expect(analyseSkinPhoto(landmarks(), pixels)).toMatchObject({
      status: 'ok',
      skinType: 'combination',
      candidates: ['combination'],
    });
  });

  it('suggests oily when the cheeks shine too', () => {
    const pixels = photo();
    const r = regionsOf(pixels);
    for (const rect of [r.forehead, r.nose, r.cheekA, r.cheekB]) {
      paint(pixels, rect, SHINE, stripes);
    }
    expect(analyseSkinPhoto(landmarks(), pixels)).toMatchObject({
      status: 'ok',
      skinType: 'oily',
    });
  });

  it('notes redness in the cheeks without changing the skin type', () => {
    const pixels = photo();
    const r = regionsOf(pixels);
    paint(pixels, r.cheekA, [230, 120, 110]);
    paint(pixels, r.cheekB, [230, 120, 110]);
    expect(analyseSkinPhoto(landmarks(), pixels)).toMatchObject({
      status: 'ok',
      skinType: null,
      rednessSeen: true,
    });
  });
});

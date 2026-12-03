/**
 * An experimental, on-device hint about skin from one photograph: how shiny the forehead and
 * nose are against the cheeks, and whether the cheeks are redder than the rest of the face.
 *
 * It is a heuristic, not a trained or validated model. Shine and redness look different
 * across skin tones and in different light, so every threshold below is a starting value that
 * has not been tuned on a range of faces. The result is therefore only ever offered as a hint
 * the person must confirm, and it never tries to tell dry skin from normal skin, or to say what
 * causes a redness. The quiz stays the authority on skin type.
 *
 * Pure: it reads landmarks and pixels and touches no browser API, so it can be tested.
 */

export interface Point {
  /** Normalised to the image, 0 to 1, as MediaPipe reports them. */
  x: number;
  y: number;
}

export interface Pixels {
  /** RGBA, row by row, as `ImageData` holds them. */
  data: ArrayLike<number>;
  width: number;
  height: number;
}

export interface Rect {
  /** Whole pixels. The right and bottom edges are exclusive. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface FaceRegions {
  forehead: Rect;
  nose: Rect;
  cheekA: Rect;
  cheekB: Rect;
}

export type PhotoSkinType = 'oily' | 'combination' | 'normal' | 'dry';

export type SkinHint =
  | { status: 'retake'; reason: string }
  | {
      status: 'ok';
      /** Set only when the shine is clear enough to point to one type on its own. */
      skinType: 'oily' | 'combination' | null;
      /** The types this photo is consistent with, most likely first. Never empty. */
      candidates: PhotoSkinType[];
      rednessSeen: boolean;
      summary: string;
      tZoneShine: number;
      cheekShine: number;
      cheekRedness: number;
    };

/** MediaPipe face mesh landmarks used to place the regions. */
const LM = {
  foreheadTop: 10,
  browA: 105,
  browB: 334,
  bridge: 168,
  noseTip: 1,
  eyeA: 33,
  eyeB: 263,
  edgeA: 234,
  edgeB: 454,
  mouthA: 61,
  mouthB: 291,
} as const;

export const MIN_LANDMARKS = 468;
/** A face turned or tilted more than this puts the regions on the wrong skin. */
const MAX_ROLL_DEGREES = 12;
const YAW_RATIO_RANGE = [0.75, 1.33] as const;
const MIN_REGION_PIXELS = 400;
const MAX_SAMPLES_PER_REGION = 2500;

/** Mean brightness outside this range means the photo is too dark or washed out to judge. */
const LUMA_RANGE = [50, 210] as const;
const MIN_LUMA_SPREAD = 5;
/** A pixel counts as shine when it is this much above the face's mean brightness. */
const SHINE_SIGMAS = 1.5;
const MIN_SHINE_MARGIN = 25;
export const SHINE_HIGH = 0.12;
/** Below SHINE_HIGH but above this is "a little shine": usual for normal skin. */
export const SHINE_SLIGHT = 0.03;
/** How much redder than the forehead and nose a pixel has to be to count as red. */
const REDNESS_MARGIN = 0.06;
export const REDNESS_HIGH = 0.3;
const REDNESS_SLIGHT = 0.12;

const retake = (reason: string): { status: 'retake'; reason: string } => ({
  status: 'retake',
  reason,
});

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function toRect(xa: number, ya: number, xb: number, yb: number, pixels: Pixels): Rect | null {
  const rect = {
    x0: Math.max(0, Math.floor(Math.min(xa, xb))),
    y0: Math.max(0, Math.floor(Math.min(ya, yb))),
    x1: Math.min(pixels.width, Math.ceil(Math.max(xa, xb))),
    y1: Math.min(pixels.height, Math.ceil(Math.max(ya, yb))),
  };
  return (rect.x1 - rect.x0) * (rect.y1 - rect.y0) >= MIN_REGION_PIXELS ? rect : null;
}

/**
 * The forehead, the nose bridge and the two cheeks, placed from a few landmarks that stay put
 * as expressions change. Refuses a face that is turned or tilted, rather than sampling the
 * wrong place.
 */
export function faceRegions(
  points: readonly Point[],
  pixels: Pixels,
): { ok: true; regions: FaceRegions } | { ok: false; reason: string } {
  if (points.length < MIN_LANDMARKS) return { ok: false, reason: 'No face was found.' };
  const p = (index: number) => {
    const point = points[index];
    return { x: (point?.x ?? 0) * pixels.width, y: (point?.y ?? 0) * pixels.height };
  };

  const eyeA = p(LM.eyeA);
  const eyeB = p(LM.eyeB);
  const roll = Math.abs((Math.atan2(eyeB.y - eyeA.y, eyeB.x - eyeA.x) * 180) / Math.PI);
  if (roll > MAX_ROLL_DEGREES) {
    return { ok: false, reason: 'Hold the camera level, so the eyes are on one line.' };
  }

  const tip = p(LM.noseTip);
  const edgeA = p(LM.edgeA);
  const edgeB = p(LM.edgeB);
  const towardsB = Math.abs(edgeB.x - tip.x);
  const ratio = towardsB === 0 ? 0 : Math.abs(tip.x - edgeA.x) / towardsB;
  if (ratio < YAW_RATIO_RANGE[0] || ratio > YAW_RATIO_RANGE[1]) {
    return { ok: false, reason: 'Face the camera straight on, not turned to one side.' };
  }

  const eyeDistance = Math.hypot(eyeB.x - eyeA.x, eyeB.y - eyeA.y);
  const top = p(LM.foreheadTop);
  const browA = p(LM.browA);
  const browB = p(LM.browB);
  const browY = (browA.y + browB.y) / 2;
  if (top.y >= browY - 4)
    return { ok: false, reason: 'Show the whole forehead, hair pulled back.' };

  const bridge = p(LM.bridge);
  const noseX = (bridge.x + tip.x) / 2;
  const noseHalf = 0.1 * eyeDistance;
  const eyeY = (eyeA.y + eyeB.y) / 2;
  const mouthY = (p(LM.mouthA).y + p(LM.mouthB).y) / 2;
  const cheekTop = lerp(eyeY, mouthY, 0.3);
  const cheekBottom = lerp(eyeY, mouthY, 0.8);

  const forehead = toRect(
    browA.x,
    lerp(top.y, browY, 0.2),
    browB.x,
    lerp(top.y, browY, 0.85),
    pixels,
  );
  const nose = toRect(
    noseX - noseHalf,
    lerp(bridge.y, tip.y, 0.1),
    noseX + noseHalf,
    lerp(bridge.y, tip.y, 0.9),
    pixels,
  );
  const cheekA = toRect(
    lerp(edgeA.x, tip.x, 0.25),
    cheekTop,
    lerp(edgeA.x, tip.x, 0.6),
    cheekBottom,
    pixels,
  );
  const cheekB = toRect(
    lerp(edgeB.x, tip.x, 0.25),
    cheekTop,
    lerp(edgeB.x, tip.x, 0.6),
    cheekBottom,
    pixels,
  );
  if (!forehead || !nose || !cheekA || !cheekB) {
    return { ok: false, reason: 'The face is too small in the photo. Move closer.' };
  }
  return { ok: true, regions: { forehead, nose, cheekA, cheekB } };
}

interface Samples {
  luma: number[];
  chroma: number[];
  red: number[];
}

/** A grid of pixels from the region, thin enough that a large photo costs the same as a small one. */
function sample(pixels: Pixels, rect: Rect): Samples {
  const area = (rect.x1 - rect.x0) * (rect.y1 - rect.y0);
  const step = Math.max(1, Math.floor(Math.sqrt(area / MAX_SAMPLES_PER_REGION)));
  const out: Samples = { luma: [], chroma: [], red: [] };
  for (let y = rect.y0; y < rect.y1; y += step) {
    for (let x = rect.x0; x < rect.x1; x += step) {
      const i = (y * pixels.width + x) * 4;
      const r = pixels.data[i] ?? 0;
      const g = pixels.data[i + 1] ?? 0;
      const b = pixels.data[i + 2] ?? 0;
      out.luma.push((r * 77 + g * 150 + b * 29) >> 8);
      out.chroma.push(Math.max(r, g, b) - Math.min(r, g, b));
      out.red.push((r - g) / (r + g + 1));
    }
  }
  return out;
}

const mean = (values: readonly number[]) =>
  values.length === 0 ? 0 : values.reduce((sum, v) => sum + v, 0) / values.length;

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

const share = (values: readonly number[], test: (value: number, index: number) => boolean) =>
  values.length === 0 ? 0 : values.filter(test).length / values.length;

/** Reads one photograph's regions into a hint, or says why it cannot. */
export function analyseSkinPhoto(points: readonly Point[], pixels: Pixels): SkinHint {
  const found = faceRegions(points, pixels);
  if (!found.ok) return retake(found.reason);
  const { forehead, nose, cheekA, cheekB } = found.regions;

  const [foreheadS, noseS, cheekAS, cheekBS] = [forehead, nose, cheekA, cheekB].map((rect) =>
    sample(pixels, rect),
  ) as [Samples, Samples, Samples, Samples];
  const everything = [foreheadS, noseS, cheekAS, cheekBS];

  const allLuma = everything.flatMap((s) => s.luma);
  const lumaMean = mean(allLuma);
  const spread = Math.sqrt(mean(allLuma.map((v) => (v - lumaMean) ** 2)));
  if (lumaMean < LUMA_RANGE[0]) return retake('The photo is too dark. Face a window or a lamp.');
  if (lumaMean > LUMA_RANGE[1]) return retake('The photo is too bright. Move out of direct light.');
  if (spread < MIN_LUMA_SPREAD) return retake('The photo is too blurred or flat to read.');

  const shineAbove = lumaMean + Math.max(SHINE_SIGMAS * spread, MIN_SHINE_MARGIN);
  const chromaLimit = median(everything.flatMap((s) => s.chroma));
  const shineShare = (s: Samples) =>
    share(s.luma, (luma, i) => luma > shineAbove && (s.chroma[i] ?? 0) <= chromaLimit);

  const tZoneShine = (shineShare(foreheadS) + shineShare(noseS)) / 2;
  const cheekShine = (shineShare(cheekAS) + shineShare(cheekBS)) / 2;

  // The person's own forehead and nose are the reference, so a naturally warm skin tone does
  // not read as red; only the cheeks standing out from it does.
  const redAbove = median([...foreheadS.red, ...noseS.red]) + REDNESS_MARGIN;
  const cheekRedness =
    (share(cheekAS.red, (v) => v > redAbove) + share(cheekBS.red, (v) => v > redAbove)) / 2;
  const rednessSeen = cheekRedness >= REDNESS_HIGH;

  let skinType: 'oily' | 'combination' | null = null;
  let candidates: PhotoSkinType[];
  let summary: string;
  if (tZoneShine >= SHINE_HIGH && cheekShine >= SHINE_HIGH) {
    skinType = 'oily';
    candidates = ['oily'];
    summary = 'The forehead, nose and cheeks all look shiny, which points to oily skin.';
  } else if (tZoneShine >= SHINE_HIGH) {
    skinType = 'combination';
    candidates = ['combination'];
    summary =
      'The forehead and nose look shiny and the cheeks do not, which points to combination skin.';
  } else if (Math.max(tZoneShine, cheekShine) >= SHINE_SLIGHT) {
    candidates = ['normal', 'combination'];
    summary =
      'A little shine was seen. That is usual for normal skin; if the forehead and nose get noticeably shiny later in the day, combination is more likely.';
  } else {
    candidates = ['normal', 'dry'];
    summary =
      'No shine was seen, so the skin is not oily at the moment. A photo cannot tell normal from dry: if your skin feels tight or flaky after washing, choose dry.';
  }

  return {
    status: 'ok',
    skinType,
    candidates,
    rednessSeen,
    summary,
    tZoneShine,
    cheekShine,
    cheekRedness,
  };
}

export type Level = 'none' | 'slight' | 'clear';

/** A measured share in words, for the readout on the result. */
export function shineLevel(share: number): Level {
  if (share >= SHINE_HIGH) return 'clear';
  return share >= SHINE_SLIGHT ? 'slight' : 'none';
}

export function rednessLevel(share: number): Level {
  if (share >= REDNESS_HIGH) return 'clear';
  return share >= REDNESS_SLIGHT ? 'slight' : 'none';
}

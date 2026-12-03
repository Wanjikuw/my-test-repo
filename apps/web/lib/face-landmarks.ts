/**
 * The on-device face landmark reader, loaded when somebody reaches the camera check.
 * The runtime and model are served from this site (see scripts/copy-mediapipe-assets.mjs),
 * and the photograph is processed in the browser and goes nowhere.
 */
import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import type { Point } from './skin-hint';

const BASE = '/mediapipe';

let landmarker: Promise<FaceLandmarker> | null = null;

function load(): Promise<FaceLandmarker> {
  if (!landmarker) {
    landmarker = (async () => {
      const { FaceLandmarker: Reader, FilesetResolver } = await import('@mediapipe/tasks-vision');
      const fileset = await FilesetResolver.forVisionTasks(`${BASE}/wasm`);
      return Reader.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${BASE}/face_landmarker.task`, delegate: 'CPU' },
        runningMode: 'IMAGE',
        numFaces: 1,
      });
    })().catch((error: unknown) => {
      // Let the next attempt start afresh instead of replaying a cached failure.
      landmarker = null;
      throw error;
    });
  }
  return landmarker;
}

/** Starts loading the reader in the background, so it is ready by the time a photo is taken. */
export function preloadFaceReader(): void {
  load().catch(() => undefined);
}

/** The 478 landmarks of the one face in the image, or null when there is no face. */
export async function detectFace(image: HTMLCanvasElement): Promise<Point[] | null> {
  const reader = await load();
  const result = reader.detect(image);
  const face = result.faceLandmarks[0];
  return face ? face.map(({ x, y }) => ({ x, y })) : null;
}

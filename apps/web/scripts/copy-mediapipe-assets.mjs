/**
 * Copies the face landmark reader into public/mediapipe, so the browser loads it from this
 * site and not from a third-party CDN: the WebAssembly runtime from @mediapipe/tasks-vision,
 * and the face landmarker model (Apache-2.0, about 3.7 MB).
 *
 * The runtime is a hard requirement, like the OCR engine. The model comes from Google's
 * public bucket and is kept between builds once it has been fetched. If it cannot be fetched
 * the build carries on: the photo hint is an optional extra, and the page tells the person
 * the reader could not load rather than failing the whole deployment.
 *
 * Run before `next dev` and `next build`.
 */
/* global fetch, AbortSignal */
import { Buffer } from 'node:buffer';
import {
  cpSync,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'mediapipe');
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const MODEL_FILE = join(OUT, 'face_landmarker.task');
const MIN_MODEL_BYTES = 1_000_000;

/** The folder of an installed package, found by walking up from a file inside it. */
function packageRoot(entry, name) {
  let dir = dirname(entry);
  for (;;) {
    const manifest = join(dir, 'package.json');
    if (existsSync(manifest) && require(manifest).name === name) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`Could not find the root of ${name}.`);
    dir = parent;
  }
}

const root = packageRoot(require.resolve('@mediapipe/tasks-vision'), '@mediapipe/tasks-vision');
const wasm = join(root, 'wasm');
if (!existsSync(wasm)) throw new Error(`MediaPipe runtime missing: ${wasm}`);

const keepModel = existsSync(MODEL_FILE) && statSync(MODEL_FILE).size >= MIN_MODEL_BYTES;
rmSync(join(OUT, 'wasm'), { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(wasm, join(OUT, 'wasm'), { recursive: true });
process.stdout.write('copied the MediaPipe runtime to public/mediapipe/wasm\n');

if (keepModel) {
  process.stdout.write('face landmarker model already present\n');
} else {
  try {
    const response = await fetch(MODEL_URL, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < MIN_MODEL_BYTES) throw new Error('the download was too small');
    const partial = `${MODEL_FILE}.part`;
    writeFileSync(partial, bytes);
    renameSync(partial, MODEL_FILE);
    process.stdout.write(
      `fetched the face landmarker model (${Math.round(bytes.length / 1024)} KB)\n`,
    );
  } catch (error) {
    process.stdout.write(
      `warning: could not fetch the face landmarker model (${error instanceof Error ? error.message : error}). The photo hint will be unavailable.\n`,
    );
  }
}

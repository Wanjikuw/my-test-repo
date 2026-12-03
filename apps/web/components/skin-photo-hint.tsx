'use client';

import { useEffect, useRef, useState } from 'react';
import { detectFace } from '../lib/face-landmarks';
import { fileToCanvas, scaleToCanvas } from '../lib/image';
import { useProfile } from '../lib/profile';
import { analyseSkinPhoto, type SkinHint } from '../lib/skin-hint';

const PHOTO_LONG_SIDE = 640;

type State =
  | { phase: 'idle' }
  | { phase: 'working' }
  | { phase: 'failed'; message: string }
  | { phase: 'done'; hint: SkinHint };

/**
 * An experimental skin hint from one photograph. The photo is read in this browser and is
 * not sent or kept. It only ever suggests: the skin type changes when the person presses the
 * button, and redness only adds a patch-test reminder. The quiz remains the better guide.
 */
export function SkinPhotoHint({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<State>({ phase: 'idle' });
  const [camera, setCamera] = useState<MediaStream | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const setSkinType = useProfile((profile) => profile.setSkinType);

  // Whatever way the camera closes, release it so the indicator light goes off.
  useEffect(() => {
    const element = video.current;
    if (camera && element) {
      element.srcObject = camera;
      void element.play().catch(() => undefined);
    }
    return () => camera?.getTracks().forEach((track) => track.stop());
  }, [camera]);

  async function analyse(canvas: HTMLCanvasElement) {
    setState({ phase: 'working' });
    try {
      const points = await detectFace(canvas);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('This browser cannot read the photo.');
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      setState({ phase: 'done', hint: analyseSkinPhoto(points ?? [], pixels) });
    } catch {
      setState({
        phase: 'failed',
        message: 'The photo reader could not start on this device. Use the questions instead.',
      });
    }
  }

  async function read(file: File) {
    try {
      await analyse(await fileToCanvas(file, PHOTO_LONG_SIDE));
    } catch {
      setState({ phase: 'failed', message: 'That photo could not be opened. Try another.' });
    } finally {
      if (input.current) input.current.value = '';
    }
  }

  async function openCamera() {
    setState({ phase: 'idle' });
    try {
      setCamera(
        await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        }),
      );
    } catch {
      setState({
        phase: 'failed',
        message: 'The camera could not be opened. Allow camera access, or choose a photo instead.',
      });
    }
  }

  function takePhoto() {
    const element = video.current;
    if (!element || element.videoWidth === 0) return;
    const canvas = scaleToCanvas(element, element.videoWidth, element.videoHeight, PHOTO_LONG_SIDE);
    setCamera(null);
    void analyse(canvas);
  }

  const hint = state.phase === 'done' ? state.hint : null;
  const suggested = hint?.status === 'ok' ? hint.skinType : null;

  function use(type: 'oily' | 'combination') {
    setSkinType(type);
    onClose();
  }

  return (
    <section
      aria-label="Skin hint from a photo"
      className="rounded-md border border-line bg-surface p-5 sm:p-6"
    >
      <p className="text-xs font-medium tracking-widest text-muted uppercase">Experimental</p>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        Take or choose one clear, front-facing photo in even daylight, with your forehead showing
        and no make-up. It looks for shine on the forehead, nose and cheeks, and for redness on the
        cheeks. The photo is read on this device and is not sent anywhere or kept.
      </p>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        This is a rough guide, not a test. Light, camera and skin tone all change what it sees, and
        it cannot tell dry skin from normal skin or find an allergy.
      </p>

      {camera ? (
        <div className="mt-4">
          <video
            ref={video}
            playsInline
            muted
            aria-label="Camera preview"
            className="w-full max-w-sm -scale-x-100 rounded-md bg-ink"
          />
          <div className="mt-3 flex gap-3">
            <button
              type="button"
              onClick={takePhoto}
              className="rounded-md bg-ink px-5 py-2.5 text-sm text-shell"
            >
              Take photo
            </button>
            <button
              type="button"
              onClick={() => setCamera(null)}
              className="text-sm text-muted underline underline-offset-4 hover:text-ink"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <button
            type="button"
            onClick={() => void openCamera()}
            disabled={state.phase === 'working'}
            className="rounded-md bg-ink px-5 py-2.5 text-sm text-shell disabled:opacity-40"
          >
            Use the camera
          </button>
          <input
            ref={input}
            type="file"
            accept="image/*"
            aria-label="Or choose a photo of your face"
            disabled={state.phase === 'working'}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void read(file);
            }}
            className="block w-full text-sm"
          />
        </div>
      )}
      <div aria-live="polite" className="mt-4">
        {state.phase === 'working' && <p className="text-sm text-muted">Looking at the photo…</p>}
        {state.phase === 'failed' && <p className="text-sm text-avoid">{state.message}</p>}
        {hint?.status === 'retake' && (
          <p className="text-sm">{hint.reason} Then choose a new photo.</p>
        )}
        {hint?.status === 'ok' && (
          <div>
            <p className="text-sm font-medium">{hint.summary}</p>
            {hint.rednessSeen && (
              <p className="mt-2 text-sm leading-relaxed text-muted">
                The cheeks look redder than the rest of your face. A photo cannot say why, so
                patch-test new products first, and see a doctor if the redness is lasting or sore.
              </p>
            )}
            {suggested && (
              <button
                type="button"
                onClick={() => use(suggested)}
                className="mt-3 rounded-md bg-ink px-5 py-2.5 text-sm text-shell"
              >
                Use {suggested}
              </button>
            )}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onClose}
        className="mt-5 text-sm text-muted underline underline-offset-4 hover:text-ink"
      >
        Close
      </button>
    </section>
  );
}

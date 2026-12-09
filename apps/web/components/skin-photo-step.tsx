'use client';

import { useEffect, useRef, useState } from 'react';
import { detectFace, preloadFaceReader } from '../lib/face-landmarks';
import { fileToCanvas, scaleToCanvas } from '../lib/image';
import { analyseSkinPhoto, type SkinHint } from '../lib/skin-hint';
import { Explained } from './glossary-term';

/**
 * Long side of the frame that is analysed. Large enough that the nose region of a face at
 * arm's length on a landscape webcam still clears the minimum sample size, small enough to
 * keep detection quick on a phone.
 */
const PHOTO_LONG_SIDE = 960;

type Status =
  { kind: 'idle' } | { kind: 'starting' } | { kind: 'working' } | { kind: 'message'; text: string };

const button =
  'inline-flex min-h-11 w-full items-center justify-center rounded-md px-5 py-2.5 text-sm disabled:opacity-40 sm:w-auto';
const primary = `${button} bg-ink text-shell`;
const secondary = `${button} border border-line hover:border-muted`;

/**
 * The optional camera check in "Find my skin type". Takes one photo, live or chosen, reads it
 * in this browser, and hands back what it saw. The photo is never sent or kept, and the camera
 * is released as soon as the frame is taken, the step is left, or the component goes away.
 */
export function SkinPhotoStep({
  onResult,
  onSkip,
}: {
  /** Called only with a readable photo; one that needs retaking keeps the person here. */
  onResult: (hint: SkinHint) => void;
  onSkip: () => void;
}) {
  const [camera, setCamera] = useState<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const video = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const mounted = useRef(true);
  const busy = status.kind === 'starting' || status.kind === 'working';

  useEffect(() => {
    mounted.current = true;
    preloadFaceReader();
    heading.current?.focus();
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const element = video.current;
    if (camera && element) {
      element.srcObject = camera;
      void element.play().catch(() => undefined);
    }
    return () => {
      camera?.getTracks().forEach((track) => track.stop());
      if (element) element.srcObject = null;
    };
  }, [camera]);

  async function analyse(canvas: HTMLCanvasElement) {
    setStatus({ kind: 'working' });
    try {
      const points = await detectFace(canvas);
      if (!mounted.current) return;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('This browser cannot read the photo.');
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const hint = analyseSkinPhoto(points ?? [], pixels);
      if (hint.status === 'ok') {
        setStatus({ kind: 'idle' });
        onResult(hint);
      } else {
        setStatus({ kind: 'message', text: `${hint.reason} Then take the photo again.` });
      }
    } catch {
      setStatus({
        kind: 'message',
        text: 'The photo reader could not start on this device. You can continue with your answers alone.',
      });
    }
  }

  async function openCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus({
        kind: 'message',
        text: 'This browser cannot open the camera here. Choose a photo instead.',
      });
      return;
    }
    setStatus({ kind: 'starting' });
    setReady(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      // The step was left while the permission prompt was open: release it at once.
      if (!mounted.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      setCamera(stream);
      setStatus({ kind: 'idle' });
    } catch (error) {
      const denied = error instanceof DOMException && error.name === 'NotAllowedError';
      setStatus({
        kind: 'message',
        text: denied
          ? 'Camera access was refused. Allow it in the browser settings, or choose a photo instead.'
          : 'No camera could be opened. Choose a photo instead.',
      });
    }
  }

  function closeCamera() {
    setCamera(null);
    setReady(false);
  }

  function takePhoto() {
    const element = video.current;
    if (!element || element.videoWidth === 0) return;
    const canvas = scaleToCanvas(element, element.videoWidth, element.videoHeight, PHOTO_LONG_SIDE);
    closeCamera();
    void analyse(canvas);
  }

  async function choose(file: File) {
    try {
      await analyse(await fileToCanvas(file, PHOTO_LONG_SIDE));
    } catch {
      setStatus({ kind: 'message', text: 'That photo could not be opened. Try another.' });
    } finally {
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div>
      <p className="text-xs text-muted">Camera check · Optional</p>
      <h3 ref={heading} tabIndex={-1} className="mt-2 font-serif text-xl leading-snug outline-none">
        Add a camera check
      </h3>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        One front-facing photo in even daylight, forehead uncovered, no make-up, and not just after
        washing. It looks for shine on the forehead, nose and cheeks and for redness on the cheeks,
        and is weighed against your answers. The photo is read on this device and is not sent
        anywhere or kept.
      </p>

      {camera ? (
        <div className="mt-4">
          <div className="relative mx-auto w-full max-w-md overflow-hidden rounded-md bg-ink">
            <video
              ref={video}
              autoPlay
              playsInline
              muted
              onLoadedData={() => setReady(true)}
              aria-label="Camera preview"
              className="block max-h-[65svh] w-full -scale-x-100 object-contain"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-1/2 aspect-[3/4] h-[78%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-2 border-shell/70"
            />
          </div>
          <p className="mt-2 text-center text-xs text-muted">
            Fit your face inside the oval and look straight at the camera.
          </p>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <button type="button" onClick={takePhoto} disabled={!ready} className={primary}>
              {ready ? 'Take photo' : 'Starting the camera…'}
            </button>
            <button type="button" onClick={closeCamera} className={secondary}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <button
            type="button"
            onClick={() => void openCamera()}
            disabled={busy}
            className={primary}
          >
            {status.kind === 'starting' ? 'Opening the camera…' : 'Use the camera'}
          </button>
          <label
            className={`${secondary} cursor-pointer has-[:disabled]:cursor-default has-[:disabled]:opacity-40`}
          >
            Choose a photo
            <input
              ref={input}
              type="file"
              accept="image/*"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void choose(file);
              }}
              className="sr-only"
            />
          </label>
        </div>
      )}

      <div aria-live="polite" className="mt-4 min-h-5">
        {status.kind === 'working' && (
          <p className="text-sm text-muted">
            Reading the photo. The first one can take a few seconds.
          </p>
        )}
        {status.kind === 'message' && <p className="text-sm">{status.text}</p>}
      </div>

      <div className="mt-4 border-t border-line pt-4">
        <button
          type="button"
          onClick={() => {
            closeCamera();
            onSkip();
          }}
          disabled={status.kind === 'working'}
          className="text-sm text-muted underline underline-offset-4 hover:text-ink disabled:opacity-40"
        >
          Skip the photo and see my result
        </button>
      </div>

      <p className="mt-4 text-xs leading-relaxed text-muted">
        <Explained text="Experimental. Light, camera and skin tone all change what a photo shows, and it cannot tell dry skin from normal or find an allergy." />
      </p>
    </div>
  );
}

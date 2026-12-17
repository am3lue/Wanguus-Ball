// Camera lifecycle + hand-tracking orchestration.
// Worker + GPU delegate → Worker + CPU delegate → main-thread tracker.
import type { Gesture } from '../engine/constants';
import type {
  TrackerErrorInfo, TrackerSnapshot, TrackerStatus, WorkerResponse,
} from './protocol';
import { GestureStabilizer, rawGesture } from './classifier';
import { OneEuroFilter } from './oneEuro';

export interface TrackerClientOptions {
  onSnapshot: (s: TrackerSnapshot) => void;
  onStatus: (status: TrackerStatus, detail?: string) => void;
  onError: (err: TrackerErrorInfo) => void;
}

// Absolute origin URL on purpose: MediaPipe loads its wasm loader with a
// dynamic import, and Vite's dev client appends `?import` to root-relative
// dynamic imports. That query makes the dev server refuse files in /public
// ("Failed to load url /mediapipe/wasm/vision_wasm_internal.js"). Absolute
// URLs are left untouched in dev and resolve to the same self-hosted files
// in production.
const wasmPath = (): string => `${window.location.origin}/mediapipe/wasm`;
const MODEL_PATH = `${window.location.origin}/mediapipe/hand_landmarker.task`;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function describeCameraError(err: unknown): TrackerErrorInfo {
  const e = err as { name?: string; message?: string };
  const name = e?.name ?? '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return {
      kind: 'permission-denied',
      message:
        "Camera permission was blocked. Allow camera access in your browser's site settings, or play without the camera.",
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return {
      kind: 'no-camera',
      message: 'No camera was found. You can still play with the mouse, touch, or keyboard.',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return {
      kind: 'camera-busy',
      message: 'The camera is busy in another app. Close it there, then try again.',
    };
  }
  return {
    kind: 'unknown',
    message: 'The camera could not be started. You can still play without it.',
  };
}

export class TrackerClient {
  private readonly opts: TrackerClientOptions;
  private worker: Worker | null = null;
  private workerReady: Promise<'worker-gpu' | 'worker-cpu'> | null = null;
  private rejectWorker: ((e: Error) => void) | null = null;
  private resolveWorker: ((b: 'worker-gpu' | 'worker-cpu') => void) | null = null;
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private running = false;
  private busy = false;
  private busySince = 0;
  private rvfcId = 0;
  private rafId = 0;
  private useRvfc = false;
  private lastVideoTime = -1;
  private lastMainDetect = 0;
  private backendLabel = '';
  private suspended = false;
  private snapshot: TrackerSnapshot = {
    gesture: 'NONE', raw: 'NONE', handPresent: false, ux: 0, uy: 0, timestamp: 0, backend: '',
  };

  // main-thread fallback state
  private mainLandmarker: { detectForVideo: (src: TexImageSource, ts: number) => any; close?: () => void } | null = null;
  private mainStabilizer = new GestureStabilizer();
  private mainFx = new OneEuroFilter(2.2, 0.09, 1.0);
  private mainFy = new OneEuroFilter(2.2, 0.09, 1.0);
  private mainLastTs = 0;
  private mainUx = 0;
  private mainUy = 0;

  constructor(opts: TrackerClientOptions) {
    this.opts = opts;
  }

  get current(): TrackerSnapshot {
    return this.snapshot;
  }

  get cameraLabel(): string {
    return this.backendLabel;
  }

  getStream(): MediaStream | null {
    return this.stream;
  }

  /** Pause/resume frame processing without releasing the camera. */
  setSuspended(suspended: boolean): void {
    this.suspended = suspended;
    if (!suspended) {
      this.busy = false;
      this.lastVideoTime = -1;
    }
  }

  /** Must be called from a user gesture (click). */
  async start(): Promise<void> {
    if (this.running) return;
    this.opts.onStatus('requesting-camera');

    if (!window.isSecureContext) {
      this.opts.onError({
        kind: 'insecure-context',
        message:
          'Camera needs a secure HTTPS connection and a modern browser. Play without the camera instead.',
      });
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      this.opts.onError({
        kind: 'unsupported',
        message: 'This browser does not offer camera access. You can still play with mouse, touch, or keyboard.',
      });
      return;
    }

    // Start worker/model loading in parallel with the camera permission prompt.
    this.startWorker();

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, max: 30 },
        },
      });
    } catch (err) {
      this.teardownWorker();
      this.opts.onStatus('error');
      this.opts.onError(describeCameraError(err));
      return;
    }
    this.stream = stream;
    this.opts.onStatus('loading-model');

    // Hidden preview video (kept in the DOM but visually hidden for iOS reliability).
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.setAttribute('aria-hidden', 'true');
    video.style.cssText =
      'position:fixed;left:-10px;top:-10px;width:2px;height:2px;opacity:0;pointer-events:none;';
    video.srcObject = stream;
    document.body.appendChild(video);
    this.video = video;
    try {
      await video.play();
    } catch {
      /* autoplay of a muted stream normally succeeds; frames pump still waits for data */
    }

    // Wait for the worker tracker; if it fails, try the main-thread tracker.
    let ready = false;
    try {
      const pending = this.workerReady;
      if (!pending) throw new Error('tracker worker was not started');
      const backend = await pending;
      this.backendLabel = backend;
      ready = true;
    } catch (err) {
      console.warn('[tracker] worker init failed, trying main thread:', err);
    }

    if (!ready) {
      const ok = await this.initMainThreadTracker();
      if (!ok) {
        this.opts.onStatus('error');
        this.opts.onError({
          kind: 'tracker-failed',
          message:
            'The hand tracker could not start on this device. You can still play with the mouse, touch, or keyboard.',
        });
        return;
      }
      this.backendLabel = 'main-thread';
    }

    if (!this.stream) return; // stopped while loading
    this.opts.onStatus('warming');
    this.running = true;
    this.busy = false;
    this.opts.onStatus('running', this.backendLabel);
    this.scheduleFrames();
  }

  stop(): void {
    this.running = false;
    if (this.rvfcId && this.video && 'cancelVideoFrameCallback' in this.video) {
      (this.video as HTMLVideoElement & { cancelVideoFrameCallback: (id: number) => void }).cancelVideoFrameCallback(this.rvfcId);
    }
    this.rvfcId = 0;
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.teardownWorker();
    if (this.mainLandmarker) {
      try {
        this.mainLandmarker.close?.();
      } catch {
        /* ignore */
      }
      this.mainLandmarker = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video.remove();
      this.video = null;
    }
    this.snapshot = { gesture: 'NONE', raw: 'NONE', handPresent: false, ux: 0, uy: 0, timestamp: 0, backend: '' };
    this.lastVideoTime = -1;
    this.opts.onStatus('stopped');
  }

  // ------------------------------------------------------------- worker path
  private startWorker(): void {
    this.teardownWorker();
    const worker = new Worker(new URL('./tracker.worker.ts', import.meta.url), { type: 'module' });
    this.worker = worker;
    this.workerReady = new Promise<'worker-gpu' | 'worker-cpu'>((resolve, reject) => {
      this.resolveWorker = resolve;
      this.rejectWorker = reject;
    });
    // Avoid unhandled rejection warnings when nobody awaits yet.
    this.workerReady.catch(() => undefined);
    worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      if (msg.type === 'ready') {
        this.resolveWorker?.(msg.backend);
        this.resolveWorker = null;
        this.rejectWorker = null;
      } else if (msg.type === 'init-error') {
        this.rejectWorker?.(new Error(msg.error));
        this.resolveWorker = null;
        this.rejectWorker = null;
      } else if (msg.type === 'result') {
        this.busy = false;
        if (msg.handPresent || this.snapshot.handPresent || msg.gesture !== 'NONE') {
          this.snapshot = {
            gesture: msg.gesture,
            raw: msg.raw,
            handPresent: msg.handPresent,
            ux: msg.ux,
            uy: msg.uy,
            timestamp: msg.timestamp,
            backend: this.backendLabel,
          };
          this.opts.onSnapshot(this.snapshot);
        }
      } else if (msg.type === 'frame-error') {
        this.busy = false;
      }
    };
    worker.onerror = () => {
      this.busy = false;
    };
    worker.postMessage({ type: 'init', wasmPath: wasmPath(), modelPath: MODEL_PATH });
  }

  private teardownWorker(): void {
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.terminate();
      this.worker = null;
    }
    this.rejectWorker = null;
    this.resolveWorker = null;
    this.workerReady = null;
  }

  private scheduleFrames(): void {
    const video = this.video;
    if (!video) return;
    this.useRvfc = typeof (video as HTMLVideoElement & { requestVideoFrameCallback?: unknown }).requestVideoFrameCallback === 'function';
    if (this.useRvfc) {
      const cb = () => {
        if (!this.running) return;
        this.onNewFrame();
        this.rvfcId = (video as HTMLVideoElement & { requestVideoFrameCallback: (cb: () => void) => number }).requestVideoFrameCallback(cb);
      };
      this.rvfcId = (video as HTMLVideoElement & { requestVideoFrameCallback: (cb: () => void) => number }).requestVideoFrameCallback(cb);
    } else {
      const poll = () => {
        if (!this.running) return;
        this.rafId = requestAnimationFrame(poll);
        if (video.readyState >= 2 && video.currentTime !== this.lastVideoTime) {
          this.lastVideoTime = video.currentTime;
          this.onNewFrame();
        }
      };
      this.rafId = requestAnimationFrame(poll);
    }
  }

  private onNewFrame(): void {
    const video = this.video;
    if (!video || video.readyState < 2 || this.suspended) return;
    const now = performance.now();
    if (this.busy && now - this.busySince < 450) return; // latest-frame-wins
    if (this.busy) this.busy = false;

    if (this.worker && this.mainLandmarker === null) {
      this.busy = true;
      this.busySince = now;
      createImageBitmap(video)
        .then((bitmap) => {
          if (!this.worker) {
            bitmap.close();
            this.busy = false;
            return;
          }
          this.worker.postMessage({ type: 'frame', bitmap, timestamp: now }, [bitmap]);
        })
        .catch(() => {
          this.busy = false;
        });
    } else if (this.mainLandmarker) {
      this.runMainThreadDetection(video, now);
    }
  }

  // ------------------------------------------------------------- main-thread fallback
  private async initMainThreadTracker(): Promise<boolean> {
    try {
      const vision = await import('@mediapipe/tasks-vision');
      const fileset = await vision.FilesetResolver.forVisionTasks(wasmPath());
      try {
        this.mainLandmarker = (await vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.4,
          minHandPresenceConfidence: 0.4,
          minTrackingConfidence: 0.4,
        })) as unknown as NonNullable<TrackerClient['mainLandmarker']>;
      } catch {
        this.mainLandmarker = (await vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.4,
          minHandPresenceConfidence: 0.4,
          minTrackingConfidence: 0.4,
        })) as unknown as NonNullable<TrackerClient['mainLandmarker']>;
      }
      return true;
    } catch (err) {
      console.warn('[tracker] main-thread init failed:', err);
      this.mainLandmarker = null;
      return false;
    }
  }

  private runMainThreadDetection(video: HTMLVideoElement, now: number): void {
    if (now - this.lastMainDetect < 33) return; // ~30 fps max on the main thread
    this.lastMainDetect = now;
    const lm = this.mainLandmarker;
    if (!lm) return;
    let ts = now;
    if (ts <= this.mainLastTs) ts = this.mainLastTs + 1;
    this.mainLastTs = ts;
    try {
      const res = lm.detectForVideo(video, ts);
      const norm = res.landmarks && res.landmarks.length > 0 ? res.landmarks[0] : null;
      const world = res.worldLandmarks && res.worldLandmarks.length > 0 ? res.worldLandmarks[0] : null;
      const handPresent = !!(norm && world);
      const raw: Gesture = handPresent ? rawGesture(world) : 'NONE';
      const gesture = this.mainStabilizer.update(handPresent ? raw : null, handPresent, ts);
      if (handPresent && norm) {
        let x: number, y: number;
        if (raw === 'TWO' || gesture === 'TWO') {
          x = (norm[8].x + norm[12].x) / 2;
          y = (norm[8].y + norm[12].y) / 2;
        } else {
          x = norm[0].x;
          y = norm[0].y;
        }
        const tSec = ts / 1000;
        const sx = this.mainFx.filter(x, tSec);
        const sy = this.mainFy.filter(y, tSec);
        const mx = 1 - sx;
        this.mainUx = clamp((mx - 0.5) / 0.32, -1, 1);
        this.mainUy = clamp((0.5 - sy) / 0.28, -1, 1);
      }
      if (handPresent || this.snapshot.handPresent || gesture !== 'NONE') {
        this.snapshot = {
          gesture, raw, handPresent, ux: this.mainUx, uy: this.mainUy, timestamp: ts, backend: 'main-thread',
        };
        this.opts.onSnapshot(this.snapshot);
      }
    } catch (err) {
      console.warn('[tracker] main-thread detect error:', err);
    }
  }
}

/// <reference lib="webworker" />
// Hand-tracking worker: MediaPipe Hand Landmarker (VIDEO mode) → classifier →
// stabiliser → 1€ filtered stir cursor. Video frames never leave the worker.
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { WorkerRequest, WorkerResponse } from './protocol';
import { GestureStabilizer, rawGesture } from './classifier';
import { OneEuroFilter } from './oneEuro';

const ctx = self as unknown as DedicatedWorkerGlobalScope;

// MediaPipe's module-worker loader falls back to `import(url)` for its wasm
// glue script. That script is a classic script that defines a global
// `ModuleFactory`; evaluating it as an ES module leaves `self.ModuleFactory`
// unset ("ModuleFactory not set."). Load it with classic-script semantics
// instead: fetch the text and evaluate it in the worker's global scope. This
// also bypasses Vite's dev rewrite that appends `?import` to dynamic imports
// of files under /public.
(ctx as unknown as { import?: (url: string) => Promise<unknown> }).import = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
  // eslint-disable-next-line no-eval
  (0, eval)(await res.text());
};

let landmarker: HandLandmarker | null = null;
let backend: 'worker-gpu' | 'worker-cpu' = 'worker-gpu';
let stabilizer = new GestureStabilizer();
const fx = new OneEuroFilter(2.2, 0.09, 1.0);
const fy = new OneEuroFilter(2.2, 0.09, 1.0);
let lastTs = 0;
let curUx = 0;
let curUy = 0;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function post(msg: WorkerResponse): void {
  ctx.postMessage(msg);
}

async function createLandmarker(
  wasmPath: string,
  modelPath: string,
  delegate: 'GPU' | 'CPU',
): Promise<HandLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(wasmPath);
  return HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: modelPath, delegate },
    runningMode: 'VIDEO',
    numHands: 1,
    minHandDetectionConfidence: 0.4,
    minHandPresenceConfidence: 0.4,
    minTrackingConfidence: 0.4,
  });
}

async function init(wasmPath: string, modelPath: string): Promise<void> {
  const t0 = performance.now();
  try {
    landmarker = await createLandmarker(wasmPath, modelPath, 'GPU');
    backend = 'worker-gpu';
  } catch (gpuErr) {
    try {
      landmarker = await createLandmarker(wasmPath, modelPath, 'CPU');
      backend = 'worker-cpu';
    } catch (cpuErr) {
      post({
        type: 'init-error',
        error: `GPU: ${String((gpuErr as Error)?.message ?? gpuErr)} | CPU: ${String((cpuErr as Error)?.message ?? cpuErr)}`,
      });
      return;
    }
  }
  post({ type: 'ready', backend, initMs: Math.round(performance.now() - t0) });
}

function onFrame(bitmap: ImageBitmap, timestamp: number): void {
  if (!landmarker) {
    bitmap.close();
    post({ type: 'frame-error', error: 'landmarker not ready' });
    return;
  }
  // VIDEO mode requires strictly increasing timestamps.
  let ts = timestamp;
  if (ts <= lastTs) ts = lastTs + 1;
  lastTs = ts;
  try {
    const res = landmarker.detectForVideo(bitmap, ts);
    const norm = res.landmarks && res.landmarks.length > 0 ? res.landmarks[0] : null;
    const world = res.worldLandmarks && res.worldLandmarks.length > 0 ? res.worldLandmarks[0] : null;
    const handPresent = !!(norm && world);
    const raw = handPresent ? rawGesture(world) : 'NONE';
    const gesture = stabilizer.update(handPresent ? raw : null, handPresent, ts);

    if (handPresent && norm) {
      // Fingertip midpoint of index (8) and middle (12) is the stir cursor;
      // otherwise fall back to the wrist so re-entry is continuous.
      let x: number, y: number;
      if (raw === 'TWO' || gesture === 'TWO') {
        x = (norm[8].x + norm[12].x) / 2;
        y = (norm[8].y + norm[12].y) / 2;
      } else {
        x = norm[0].x;
        y = norm[0].y;
      }
      const tSec = ts / 1000;
      const sx = fx.filter(x, tSec);
      const sy = fy.filter(y, tSec);
      const mx = 1 - sx; // mirror only in mapping; model sees the unmirrored frame
      // Full cursor travel from the middle ~64% of the camera frame, so a
      // comfortable hand sweep reaches every edge of the screen.
      curUx = clamp((mx - 0.5) / 0.32, -1, 1);
      curUy = clamp((0.5 - sy) / 0.28, -1, 1);
    }
    post({ type: 'result', timestamp: ts, handPresent, gesture, raw, ux: curUx, uy: curUy });
  } catch (err) {
    post({ type: 'frame-error', error: String((err as Error)?.message ?? err) });
  } finally {
    bitmap.close();
  }
}

ctx.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  if (msg.type === 'init') {
    void init(msg.wasmPath, msg.modelPath);
  } else if (msg.type === 'frame') {
    onFrame(msg.bitmap, msg.timestamp);
  } else if (msg.type === 'reset') {
    stabilizer = new GestureStabilizer();
    fx.reset();
    fy.reset();
    lastTs = 0;
    curUx = 0;
    curUy = 0;
  }
};

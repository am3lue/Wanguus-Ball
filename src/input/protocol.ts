// Message protocol between the main thread and the hand-tracking worker.
import type { Gesture } from '../engine/constants';

export type WorkerRequest =
  | { type: 'init'; wasmPath: string; modelPath: string }
  | { type: 'frame'; bitmap: ImageBitmap; timestamp: number }
  | { type: 'reset' };

export type WorkerResponse =
  | { type: 'ready'; backend: 'worker-gpu' | 'worker-cpu'; initMs: number }
  | { type: 'init-error'; error: string }
  | { type: 'result'; timestamp: number; handPresent: boolean; gesture: Gesture; raw: Gesture; ux: number; uy: number }
  | { type: 'frame-error'; error: string };

export interface TrackerSnapshot {
  gesture: Gesture;
  raw: Gesture;
  handPresent: boolean;
  ux: number;
  uy: number;
  timestamp: number;
  backend: string;
}

export type TrackerStatus =
  | 'idle'
  | 'requesting-camera'
  | 'loading-model'
  | 'warming'
  | 'running'
  | 'error'
  | 'stopped';

export interface TrackerErrorInfo {
  kind:
    | 'permission-denied'
    | 'no-camera'
    | 'camera-busy'
    | 'insecure-context'
    | 'unsupported'
    | 'tracker-failed'
    | 'unknown';
  message: string;
}

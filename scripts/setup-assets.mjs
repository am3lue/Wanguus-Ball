// Copies the self-hosted MediaPipe WASM runtime and verifies the hand model.
// Usage: npm run assets
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wasmSrc = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const wasmDst = join(root, 'public/mediapipe/wasm');
mkdirSync(wasmDst, { recursive: true });

const files = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_module_internal.js',
  'vision_wasm_module_internal.wasm',
];
for (const f of files) {
  const src = join(wasmSrc, f);
  if (!existsSync(src)) continue;
  copyFileSync(src, join(wasmDst, f));
}

const modelPath = join(root, 'public/mediapipe/hand_landmarker.task');
const MODEL_URL =
  'https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full/resolve/main/hand_landmarker.task';
const MODEL_SHA256 = 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1';

if (!existsSync(modelPath)) {
  console.log('Downloading hand_landmarker.task …');
  execFileSync('curl', ['-L', '--fail', '-o', modelPath, MODEL_URL], { stdio: 'inherit' });
}
const digest = createHash('sha256').update(readFileSync(modelPath)).digest('hex');
if (digest !== MODEL_SHA256) {
  throw new Error(`hand_landmarker.task checksum mismatch: ${digest}`);
}
console.log(`MediaPipe assets ready (${(statSync(modelPath).size / 1e6).toFixed(1)} MB model, checksum ok).`);

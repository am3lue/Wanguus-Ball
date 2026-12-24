// Throttled (10 Hz) telemetry bridge from the engine to React via useSyncExternalStore.
import { useSyncExternalStore } from 'react';
import type { EngineTelemetry } from '../engine/Engine';

const initial: EngineTelemetry = {
  mode: 'REST',
  gesture: 'NONE',
  energy: 0,
  energyPct: 0,
  latched: false,
  burstKind: null,
  flowBlend: 0,
  chaosBlend: 0,
  treeBlend: 0,
  christmas: false,
  fps: 60,
  meanExcitation: 0,
  quality: 0,
  trackerBackend: undefined,
};

class TelemetryStore {
  private value: EngineTelemetry = initial;
  private listeners = new Set<() => void>();

  set = (value: EngineTelemetry): void => {
    this.value = value;
    for (const l of this.listeners) l();
  };

  get = (): EngineTelemetry => this.value;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}

export const telemetryStore = new TelemetryStore();

export function useTelemetry(): EngineTelemetry {
  return useSyncExternalStore(telemetryStore.subscribe, telemetryStore.get, telemetryStore.get);
}

/** Selects only the boolean that flips when the Christmas tree arrives/resets. */
export function useChristmas(): boolean {
  return useSyncExternalStore(
    telemetryStore.subscribe,
    () => telemetryStore.get().christmas,
    () => false,
  );
}

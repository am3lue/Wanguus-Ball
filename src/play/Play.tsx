import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { OrbEngine } from '../engine/Engine';
import type { FallbackEngine } from '../engine/FallbackEngine';
import type { Gesture } from '../engine/constants';
import { TrackerClient } from '../input/TrackerClient';
import type { TrackerErrorInfo, TrackerStatus } from '../input/protocol';
import { useTelemetry } from '../state/telemetry';
import XmasUI from './XmasUI';

type PlayEngine = OrbEngine | FallbackEngine;

interface PlayProps {
  engine: PlayEngine | null;
  engineReady: boolean;
  webglFailed: boolean;
  contextLost: boolean;
  paused: boolean;
  reducedMotion: boolean;
  initialFallback: boolean;
  onTogglePaused: () => void;
  onExit: () => void;
  onHome: () => void;
}

type Stage = 'gate' | 'camera' | 'fallback';

const RING_CIRCUMFERENCE = 2 * Math.PI * 47;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function statusText(status: TrackerStatus): string {
  switch (status) {
    case 'requesting-camera':
      return 'Waiting for camera permission…';
    case 'loading-model':
      return 'Loading hand tracker…';
    case 'warming':
      return 'Warming up…';
    case 'running':
      return 'Camera on · local only';
    case 'error':
      return 'Camera unavailable';
    default:
      return 'Camera off';
  }
}

function promptFor(t: ReturnType<typeof useTelemetry>): string {
  if (t.christmas) {
    if (t.mode === 'CHAOS') return 'Chaos. The tree breaks loose.';
    if (t.mode === 'TREE') return 'The tree is up. Only the horns work now — hold them for chaos.';
  }
  if (t.burstKind === 'BLAST') return 'Release.';
  if (t.burstKind === 'SPREAD') return 'Scatter.';
  if (t.latched) return 'Charged. Open your palm.';
  if (t.mode === 'CHAOS') return 'Chaos. Every ball is on its own.';
  if (t.mode === 'CHARGE') return 'Keep holding — the sphere is charging.';
  if (t.mode === 'FLUID') return 'Move your hand to stir.';
  if (t.mode === 'SETTLE') return 'Settling…';
  return 'Hold a fist to charge, raise two fingers to stir, or throw up your horns.';
}

function stateLabel(t: ReturnType<typeof useTelemetry>): string {
  if (t.christmas) return t.mode === 'CHAOS' ? 'Chaos' : 'Christmas tree';
  if (t.burstKind === 'BLAST') return 'Burst';
  if (t.burstKind === 'SPREAD') return 'Scatter';
  if (t.latched) return 'Charged — latch held';
  if (t.mode === 'CHAOS') return 'Chaos';
  if (t.mode === 'CHARGE') return 'Charging';
  if (t.mode === 'FLUID') return 'Stirring';
  if (t.mode === 'SETTLE') return 'Settling';
  return 'Calm';
}

export default function Play({
  engine,
  engineReady,
  webglFailed,
  contextLost,
  paused,
  reducedMotion,
  initialFallback,
  onTogglePaused,
  onExit,
  onHome,
}: PlayProps) {
  const telemetry = useTelemetry();
  const christmas = telemetry.christmas;
  const [stage, setStageState] = useState<Stage>(initialFallback ? 'fallback' : 'gate');
  const [status, setStatus] = useState<TrackerStatus>(initialFallback ? 'stopped' : 'idle');
  const [error, setError] = useState<TrackerErrorInfo | null>(null);
  const [previewOn, setPreviewOn] = useState(false);
  const [cameraGeneration, setCameraGeneration] = useState(0);

  const stageRef = useRef<Stage>(stage);
  const pausedRef = useRef(paused);
  const trackerRef = useRef<TrackerClient | null>(null);
  const virtualRef = useRef<Gesture | null>(null);
  const palmTimerRef = useRef<number | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const christmasRef = useRef(false);
  christmasRef.current = christmas;

  const applyTelemetryBackend = useCallback(
    (label: string | undefined) => {
      engine?.setTrackerBackend(label);
    },
    [engine],
  );

  const setStage = useCallback((s: Stage) => {
    stageRef.current = s;
    setStageState(s);
  }, []);

  // ------------------------------------------------------------- virtual input
  const setVirtual = useCallback(
    (g: Gesture) => {
      virtualRef.current = g;
      engine?.setGesture(g);
    },
    [engine],
  );

  const releaseVirtual = useCallback(() => {
    virtualRef.current = null;
    const cam = stageRef.current === 'camera' ? trackerRef.current?.current : null;
    engine?.setGesture(cam?.gesture ?? 'NONE');
  }, [engine]);

  const triggerPalm = useCallback(() => {
    if (pausedRef.current || christmasRef.current) return;
    if (virtualRef.current === 'PALM') return;
    virtualRef.current = 'PALM';
    engine?.setGesture('PALM');
    if (palmTimerRef.current) window.clearTimeout(palmTimerRef.current);
    palmTimerRef.current = window.setTimeout(() => {
      palmTimerRef.current = null;
      if (virtualRef.current === 'PALM') releaseVirtual();
    }, 170);
  }, [engine, releaseVirtual]);

  const updateCursorFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      // Match OrbEngine's play mapping: each axis spans the full viewport.
      const reachX = (0.94 * window.innerWidth) / 2;
      const reachY = (0.94 * window.innerHeight) / 2;
      const ux = clamp((clientX - window.innerWidth / 2) / reachX, -1, 1);
      const uy = clamp(-(clientY - window.innerHeight / 2) / reachY, -1, 1);
      engine?.setCursorNormalized(ux, uy);
    },
    [engine],
  );

  // Keep refs in sync.
  useEffect(() => {
    stageRef.current = stage;
  }, [stage]);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  // ------------------------------------------------------------- camera lifecycle
  const startCamera = useCallback(async () => {
    if (!engine) return;
    setError(null);
    setStage('camera');
    setStatus('requesting-camera');
    const tracker = new TrackerClient({
      onSnapshot: (snap) => {
        if (pausedRef.current || virtualRef.current !== null) return;
        engine.setGesture(snap.gesture);
        if (snap.handPresent) engine.setCursorNormalized(snap.ux, snap.uy);
      },
      onStatus: (st, detail) => {
        setStatus(st);
        if (st === 'running') {
          applyTelemetryBackend(detail);
          setCameraGeneration((g) => g + 1);
        }
      },
      onError: (err) => {
        setError(err);
        setStatus('error');
        trackerRef.current?.stop();
        trackerRef.current = null;
        virtualRef.current = null;
        engine.setGesture('NONE');
        setStage('gate');
      },
    });
    trackerRef.current = tracker;
    await tracker.start();
  }, [engine, applyTelemetryBackend, setStage]);

  const chooseFallback = useCallback(() => {
    const t = trackerRef.current;
    trackerRef.current = null;
    if (t) t.stop();
    virtualRef.current = null;
    if (palmTimerRef.current) {
      window.clearTimeout(palmTimerRef.current);
      palmTimerRef.current = null;
    }
    engine?.setGesture('NONE');
    setPreviewOn(false);
    setError(null);
    setStatus('stopped');
    setStage('fallback');
    if (window.location.search !== '?mode=fallback') {
      window.history.replaceState({}, '', '/play?mode=fallback');
    }
  }, [engine, setStage]);

  // Stop the camera when component unmounts.
  useEffect(() => {
    return () => {
      if (palmTimerRef.current) window.clearTimeout(palmTimerRef.current);
      const t = trackerRef.current;
      trackerRef.current = null;
      t?.stop();
      engine?.setGesture('NONE');
    };
  }, [engine]);

  // Pause / resume camera processing.
  useEffect(() => {
    if (stageRef.current === 'camera') trackerRef.current?.setSuspended(paused);
    if (paused) {
      virtualRef.current = null;
      if (palmTimerRef.current) {
        window.clearTimeout(palmTimerRef.current);
        palmTimerRef.current = null;
      }
      engine?.setGesture('NONE');
    } else if (stageRef.current === 'camera') {
      const cam = trackerRef.current?.current;
      engine?.setGesture(cam?.gesture ?? 'NONE');
    }
  }, [paused, engine, stage]);

  // Attach camera preview only when the user explicitly shows it.
  useEffect(() => {
    const v = previewVideoRef.current;
    if (!v) return;
    const stream = stage === 'camera' && status === 'running' ? trackerRef.current?.getStream() ?? null : null;
    if (previewOn && stream) {
      if (v.srcObject !== stream) v.srcObject = stream;
      void v.play().catch(() => undefined);
    } else {
      v.srcObject = null;
    }
  }, [previewOn, status, stage, cameraGeneration]);

  // ------------------------------------------------------------- keyboard
  // Once the charged blast has resolved into the Christmas tree, only the
  // devil-horns chaos gesture remains: the other controls disappear and their
  // shortcuts are ignored. R still resets the whole simulation.
  const resetSphere = useCallback(() => {
    if (!engine) return;
    virtualRef.current = null;
    if (palmTimerRef.current) {
      window.clearTimeout(palmTimerRef.current);
      palmTimerRef.current = null;
    }
    engine.sim.reset();
    engine.setGesture('NONE');
  }, [engine]);

  const onSetFormation = useCallback(
    (f: 'tree' | 'sphere' | null) => {
      if (!engine) return;
      engine.setFormation(f);
    },
    [engine],
  );

  const onSetCameraOrbit = useCallback((angle: number) => {
    if (!engine) return;
    engine.setCameraOrbit(angle);
  }, [engine]);

  const onSetZoom = useCallback((z: number) => {
    if (!engine) return;
    engine.setZoom(z);
  }, [engine]);

  const handleChaos = useCallback((down: boolean) => {
    if (!engine || paused) return;
    engine.setGesture(down ? ('DEVIL' as Gesture) : ('NONE' as Gesture));
  }, [engine, paused]);

  useEffect(() => {
    if (!engine) return;
    const isTyping = (target: EventTarget | null): boolean => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onExit();
        return;
      }
      if (pausedRef.current) return;
      const k = e.key.toLowerCase();
      if (k === 'f') {
        e.preventDefault();
        if (!e.repeat && !christmasRef.current) setVirtual('FIST');
      } else if (k === 'p') {
        e.preventDefault();
        if (!e.repeat && !christmasRef.current) triggerPalm();
      } else if (k === 't') {
        e.preventDefault();
        if (!e.repeat && !christmasRef.current) setVirtual('TWO');
      } else if (k === 'c') {
        e.preventDefault();
        if (!e.repeat) setVirtual('DEVIL');
      } else if (k === 'r') {
        if (e.repeat) return;
        resetSphere();
      } else if (k === ' ' && christmasRef.current) {
        e.preventDefault();
        onTogglePaused();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'f' && virtualRef.current === 'FIST') releaseVirtual();
      else if (k === 't' && virtualRef.current === 'TWO') releaseVirtual();
      else if (k === 'c' && virtualRef.current === 'DEVIL') releaseVirtual();
    };
    const onBlur = () => {
      const v = virtualRef.current;
      if (v === 'FIST' || v === 'TWO' || v === 'DEVIL') releaseVirtual();
    };
    const onPointerMove = (e: PointerEvent) => {
      if (virtualRef.current === 'TWO' && !pausedRef.current) {
        updateCursorFromPointer(e.clientX, e.clientY);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pointermove', onPointerMove);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, [engine, onExit, setVirtual, triggerPalm, releaseVirtual, updateCursorFromPointer, resetSphere]);

  const prompt = useMemo(() => promptFor(telemetry), [telemetry]);
  const stateText = useMemo(() => stateLabel(telemetry), [telemetry]);
  const ringOffset = RING_CIRCUMFERENCE * (1 - clamp(telemetry.energy, 0, 1));

  const starting = stage === 'camera' && status !== 'running';
  const cameraLive = stage === 'camera' && status === 'running';

  const onChargeDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (paused || christmas) return;
    setVirtual('FIST');
  };
  const onChargeUp = () => {
    if (virtualRef.current === 'FIST') releaseVirtual();
  };
  const onStirDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (paused || christmas) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    setVirtual('TWO');
    updateCursorFromPointer(e.clientX, e.clientY);
  };
  const onStirMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (virtualRef.current === 'TWO') updateCursorFromPointer(e.clientX, e.clientY);
  };
  const onStirUp = () => {
    if (virtualRef.current === 'TWO') releaseVirtual();
  };
  const onChaosDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (paused) return;
    setVirtual('DEVIL');
  };
  const onChaosUp = () => {
    if (virtualRef.current === 'DEVIL') releaseVirtual();
  };

  return (
    <div
      className={`play ${webglFailed ? 'no-webgl' : ''} ${cameraLive ? 'is-camera' : 'is-fallback'} ${paused ? 'is-paused' : ''} ${christmas ? 'is-christmas' : ''}`}
      data-stage={stage}
      data-mode={telemetry.mode}
      data-latched={telemetry.latched ? 'true' : 'false'}
      data-christmas={christmas ? 'true' : 'false'}
    >
      {webglFailed && <div className="play-fallback-orb" aria-hidden="true" />}

      <header className="play-bar">
        <button type="button" className="brand brand-btn" onClick={onHome}>
          Wanguu&rsquo;s Ball
        </button>
        <div className="play-bar-right">
          {christmas && (
            <span className="chip chip-xmas" data-testid="xmas-chip">
              <span className="chip-dot" aria-hidden="true" />
              Christmas tree
            </span>
          )}
          {stage === 'camera' && (
            <span className={`chip ${cameraLive ? 'chip-live' : ''}`} data-testid="camera-chip">
              <span className="chip-dot" aria-hidden="true" />
              {cameraLive ? 'Camera on · local only' : statusText(status)}
            </span>
          )}
          {cameraLive && (
            <button
              type="button"
              className="bar-btn bar-btn-optional"
              onClick={() => setPreviewOn((v) => !v)}
              aria-pressed={previewOn}
            >
              {previewOn ? 'Hide preview' : 'Show preview'}
            </button>
          )}
          <button type="button" className="bar-btn" onClick={onTogglePaused} aria-pressed={paused}>
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button type="button" className="bar-btn bar-exit" onClick={onExit}>
            Exit
          </button>
        </div>
      </header>

      {contextLost && (
        <p className="play-banner" role="status">
          Graphics were interrupted. If the sphere does not return, reload the page.
        </p>
      )}
      {webglFailed && (
        <p className="play-banner" role="status">
          This browser could not start the 3D view, so here is a simpler sphere. The gestures and controls still work.
        </p>
      )}

      {/* Energy ring around the orb (removed once the tree takes over) */}
      {!christmas && (
        <svg className="energy-ring" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
          <circle cx="50" cy="50" r="47" className="ring-track" />
          <circle
            cx="50"
            cy="50"
            r="47"
            className={`ring-value ${telemetry.latched ? 'is-full' : ''}`}
            style={{ strokeDasharray: RING_CIRCUMFERENCE, strokeDashoffset: ringOffset }}
          />
        </svg>
      )}

      {/* Energy meter card, or the Christmas mode card after the charged blast */}
      {christmas ? (
        <aside className="hud-card hud-xmas" aria-label="Christmas tree mode">
          <div className="hud-label">Mode</div>
          <div className="hud-xmas-title">Christmas tree</div>
          <div className="hud-state" data-testid="state-label">
            {stateText}
          </div>
        </aside>
      ) : (
        <aside className="hud-card" aria-label="Energy level">
          <div className="hud-label">Energy</div>
          <div className="hud-value">
            <span data-testid="energy-pct">{telemetry.energyPct}</span>
            <span className="hud-pct">%</span>
          </div>
          <div
            className="hud-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={telemetry.energyPct}
            aria-label="Energy"
          >
            <div className="hud-bar-fill" style={{ width: `${telemetry.energyPct}%` }} />
          </div>
          <div className="hud-state" data-testid="state-label">
            {stateText}
          </div>
        </aside>
      )}

      {/* Optional mirrored camera thumbnail (off by default) */}
      <video
        ref={previewVideoRef}
        className={`preview ${previewOn && cameraLive ? 'is-visible' : ''}`}
        muted
        playsInline
        autoPlay
        aria-label="Camera preview"
      />

      {/* Floating transient status (BURST / SETTLE labels etc.) via prompt line below */}

      {stage === 'gate' && (
        <section className="gate-panel card" aria-labelledby="gate-title">
          <p className="eyebrow">{christmas ? 'Christmas tree mode' : 'Before you begin'}</p>
          <h1 id="gate-title" className="gate-title">
            {christmas ? 'Only the horns stir the tree now.' : 'This sphere listens to your hand.'}
          </h1>
          <p className="card-copy">
            {christmas
              ? 'The charged blast turned the sphere into a Christmas tree. From here only devil horns work: hold them up to break the tree into chaos. Your camera is used only in this browser; nothing is recorded or uploaded.'
              : 'Your camera is used only in this browser to follow four gestures: a fist, an open palm, two fingers, and devil horns. Nothing is recorded or uploaded.'}
          </p>
          {error && (
            <p className="gate-error" role="alert">
              {error.message}
            </p>
          )}
          <div className="gate-actions">
            <button type="button" className="btn btn-primary" onClick={() => void startCamera()}>
              {error ? 'Try camera again' : 'Turn on camera'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={chooseFallback}>
              Play without camera
            </button>
          </div>
          <p className="gate-hint">
            {christmas ? (
              <>
                No camera? Hold <kbd>C</kbd> for chaos · <kbd>R</kbd> resets · <kbd>Esc</kbd>{' '}
                leaves.
              </>
            ) : (
              <>
                No camera? Hold <kbd>F</kbd> to charge, press <kbd>P</kbd> to release, hold{' '}
                <kbd>T</kbd> and move to stir, hold <kbd>C</kbd> for chaos.
              </>
            )}
          </p>
        </section>
      )}

      {starting && (
        <section className="gate-panel card" role="status" aria-live="polite">
          <p className="eyebrow">Camera</p>
          <h2 className="gate-title">
            {status === 'requesting-camera'
              ? 'Waiting for camera permission…'
              : status === 'loading-model'
                ? 'Loading the hand tracker…'
                : 'Warming up your hand…'}
          </h2>
          <div className="progress" aria-hidden="true">
            <div className="progress-bar" />
          </div>
          <p className="card-copy">
            The tracker downloads once (about 8 MB) and then stays cached on your device. If your
            browser asks for the camera, choose Allow.
          </p>
          <button type="button" className="btn btn-ghost btn-small" onClick={chooseFallback}>
            Play without camera instead
          </button>
        </section>
      )}

      {stage === 'fallback' && (
        <p className="fallback-note">
          {christmas ? (
            <>
              Playing without the camera. Only <strong>Chaos</strong> remains after the blast —
              hold it to scatter the tree.{' '}
            </>
          ) : (
            <>
              Playing without the camera. Hold <strong>Charge</strong>, tap <strong>Release</strong>,
              press and drag <strong>Stir</strong>, or hold <strong>Chaos</strong>.{' '}
            </>
          )}
          <button type="button" className="link-btn" onClick={() => void startCamera()}>
            Use the camera instead
          </button>
        </p>
      )}

      {paused && (
        <div className="paused-pill" role="status">
          Paused.{' '}
          <button type="button" className="link-btn" onClick={onTogglePaused}>
            Resume motion
          </button>
        </div>
      )}

      <div className="play-bottom">
        <p className="prompt" aria-live="polite" data-testid="prompt">
          {paused ? 'Paused.' : prompt}
        </p>
        {/* Bottom controls: all four outside Christmas; once the tree is up only
             Chaos remains here (matching the pre-existing .controls contract),
             while XmasUI adds the dashboard, mode panel, sound and bottom
             instructions on top of it. */}
        <div className="controls" role="group" aria-label="Touch and pointer controls">
          {!christmas && (
            <>
              <button
                type="button"
                className={`ctrl ${telemetry.gesture === 'FIST' ? 'is-active' : ''}`}
                onPointerDown={onChargeDown}
                onPointerUp={onChargeUp}
                onPointerCancel={onChargeUp}
                onLostPointerCapture={onChargeUp}
                onContextMenu={(e) => e.preventDefault()}
                aria-label="Hold to charge (fist)"
              >
                <span className="ctrl-glyph" aria-hidden="true">✊</span>
                <span>Hold to charge</span>
              </button>
              <button
                type="button"
                className={`ctrl ${telemetry.gesture === 'PALM' ? 'is-active' : ''}`}
                onClick={triggerPalm}
                aria-label="Release (open palm)"
              >
                <span className="ctrl-glyph" aria-hidden="true">✋</span>
                <span>Release</span>
              </button>
              <button
                type="button"
                className={`ctrl ${telemetry.gesture === 'TWO' ? 'is-active' : ''}`}
                onPointerDown={onStirDown}
                onPointerMove={onStirMove}
                onPointerUp={onStirUp}
                onPointerCancel={onStirUp}
                onLostPointerCapture={onStirUp}
                onContextMenu={(e) => e.preventDefault()}
                aria-label="Stir (two fingers): press and drag"
              >
                <span className="ctrl-glyph" aria-hidden="true">✌</span>
                <span>Stir</span>
              </button>
              <button
                type="button"
                className={`ctrl ctrl-chaos ${telemetry.gesture === 'DEVIL' ? 'is-active' : ''}`}
                onPointerDown={onChaosDown}
                onPointerUp={onChaosUp}
                onPointerCancel={onChaosUp}
                onLostPointerCapture={onChaosUp}
                onContextMenu={(e) => e.preventDefault()}
                aria-label="Chaos (devil horns): hold"
              >
                <span className="ctrl-glyph" aria-hidden="true">🤘</span>
                <span>Chaos</span>
              </button>
            </>
          )}
          {christmas && (
            <button
              type="button"
              className={`ctrl ctrl-chaos ${telemetry.gesture === 'DEVIL' ? 'is-active' : ''}`}
              onPointerDown={(e) => {
                e.preventDefault();
                handleChaos(true);
              }}
              onPointerUp={(_e) => handleChaos(false)}
              onPointerCancel={(_e) => handleChaos(false)}
              onContextMenu={(e) => e.preventDefault()}
              aria-label="Chaos (devil horns): hold"
            >
              <span className="ctrl-glyph" aria-hidden="true">🤘</span>
              <span>Chaos</span>
            </button>
          )}
        </div>

        {/* Christmas immersive UI: dashboard, mode panel, sound and bottom
             instructions. XmasUI's own world canvas handles drag/zoom/tap. */}
        {christmas && (
          <XmasUI
            engine={engine}
            engineReady={engineReady}
            paused={paused}
            onTogglePaused={onTogglePaused}
            onSetFormation={onSetFormation}
            onSetCameraOrbit={onSetCameraOrbit}
            onSetZoom={onSetZoom}
            onExit={onExit}
          />
        )}

        <p className="play-hint">
          {christmas ? (
            <>
              Only the horns remain: hold <kbd>C</kbd> for chaos · <kbd>R</kbd> resets ·{' '}
              <kbd>Esc</kbd> leaves · <kbd>Space</kbd> pause
              {reducedMotion ? ' · reduced motion is on' : ''}
            </>
          ) : (
            <>
              Keyboard: hold <kbd>F</kbd> to charge · press <kbd>P</kbd> to release · hold{' '}
              <kbd>T</kbd> and move to stir · hold <kbd>C</kbd> for chaos · <kbd>R</kbd> resets ·{' '}
              <kbd>Esc</kbd> leaves
              {reducedMotion ? ' · reduced motion is on' : ''}
            </>
          )}
        </p>
      </div>
    </div>
  );
}

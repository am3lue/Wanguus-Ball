// Immersive Christmas world UI: Canvas 2D world layer, collection dashboard,
// mode panel, sound controls and achievement toasts. Mounted inside Play when
// christmas.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { OrbEngine } from '../engine/Engine';
import type { FallbackEngine } from '../engine/FallbackEngine';
import type { Gesture } from '../engine/constants';
import { XmasWorld } from '../engine/xmasWorld';
import {
  initAudio, playCollect, playRareDiscovery, playTransform, playClick,
  stopWind, setSoundEnabled,
} from '../engine/xmasSound';
import { useTelemetry } from '../state/telemetry';
import {
  collectionStore,
  type SnowRarity,
} from '../state/collection';

type PlayEngine = OrbEngine | FallbackEngine;

interface XmasUIProps {
  engine: PlayEngine | null;
  engineReady: boolean;
  paused: boolean;
  onTogglePaused: () => void;
  onSetFormation: (f: 'tree' | 'sphere' | null) => void;
  onSetCameraOrbit: (angle: number) => void;
  onSetZoom: (z: number) => void;
  onExit: () => void;
}

const MODES: Array<{
  id: 'tree' | 'sphere' | 'chaos';
  name: string;
  glyph: string;
}> = [
  { id: 'tree', name: 'Tree', glyph: '🎄' },
  { id: 'sphere', name: 'Sphere', glyph: '⭐' },
  { id: 'chaos', name: 'Chaos', glyph: '🤘' },
];

const ACHIEVEMENT_DEFS: Array<{ id: string; name: string }> = [
  { id: 'first-snow', name: 'First Snow' },
  { id: 'snow-lover', name: 'Snow Lover' },
  { id: 'winter-explorer', name: 'Winter Explorer' },
  { id: 'golden-touch', name: 'Golden Touch' },
  { id: 'crystal-keeper', name: 'Crystal Keeper' },
  { id: 'christmas-spirit', name: 'Christmas Spirit' },
  { id: 'collector', name: 'Collector' },
];

const RARE_COLORS: Record<SnowRarity, string> = {
  common: 'var(--ink-muted)',
  uncommon: '#cfe8ff',
  rare: '#ffe066',
  legendary: '#b3e5ff',
};

export default function XmasUI({
  engine,
  engineReady,
  paused,
  onTogglePaused,
  onSetFormation,
  onSetCameraOrbit,
  onSetZoom,
  onExit,
}: XmasUIProps) {
  const telemetry = useTelemetry();
  const christmas = telemetry.christmas;
  const state = collectionStore.get();
  const [achievements, setAchievements] = useState<string[]>([]);
  const [soundOn, setSoundOn] = useState(false);
  const [audioStarted, setAudioStarted] = useState(false);
  const toastTimer = useRef<number | null>(null);
  const dragRef = useRef<{ startX: number; startAngle: number } | null>(null);
  const worldRef = useRef<XmasWorld | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(1);

  // Persisted mute preference.
  useEffect(() => {
    try {
      const stored = localStorage.getItem('wanguu-sound');
      if (stored !== null && !audioStarted) {
        setSoundOn(stored === '1');
      }
    } catch {
      /* ignore */
    }
  }, [audioStarted]);

  // Subscribe to collection store to re-render on collection.
  useEffect(() => {
    const unsub = collectionStore.subscribe(() => {
      setAchievements((prev) => prev); // force re-render on state change
    });
    return unsub;
  }, []);

  // Create the Canvas 2D world once the container is mounted.
  useEffect(() => {
    if (!canvasRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'xmas-world-canvas';
    canvasRef.current.appendChild(canvas);
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    const world = new XmasWorld(canvas);
    world.start();
    worldRef.current = world;
    return () => {
      world.dispose();
      worldRef.current = null;
      canvasRef.current?.removeChild(canvas);
    };
  }, []);

  // Sync engine camera orbit + zoom into the world each frame.
  useEffect(() => {
    if (!engineReady || !engine || !worldRef.current) return;
    const world = worldRef.current;
    const id = requestAnimationFrame(function sync() {
      world.setCamera(engine.getCameraOrbit(), engine.getZoom());
      world.setPhase(telemetry.mode === 'CHAOS' ? 'chaos' : 'tree');
      world.setPaused(paused);
      requestAnimationFrame(sync);
    });
    return () => cancelAnimationFrame(id);
  }, [engineReady, engine, telemetry.mode, paused]);

  // Formation reflects sim state (default 'tree').
  const formation = engineReady ? (engine?.getFormation() ?? 'tree') : 'tree';

  const handleFormation = (f: 'tree' | 'sphere') => {
    playTransform();
    onSetFormation(f);
  };

  const handleChaos = (down: boolean) => {
    if (!engine || paused) return;
    engine.setGesture(down ? ('DEVIL' as Gesture) : ('NONE' as Gesture));
  };

  const toggleSound = () => {
    setSoundOn((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('wanguu-sound', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      setAudioStarted(true);
      if (next) initAudio();
      else stopWind();
      playClick();
      return next;
    });
  };

  // Start audio lazily on the first gesture anywhere in the UI.
  useEffect(() => {
    const onFirstGesture = () => {
      initAudio();
      window.removeEventListener('pointerdown', onFirstGesture, { capture: true });
      window.removeEventListener('keydown', onFirstGesture, { capture: true });
    };
    window.addEventListener('pointerdown', onFirstGesture, { capture: true, passive: true });
    window.addEventListener('keydown', onFirstGesture, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture, { capture: true });
      window.removeEventListener('keydown', onFirstGesture, { capture: true });
    };
  }, []);

  // Drag-to-rotate on the world canvas.
  const onWorldPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const el = e.currentTarget;
      el.setPointerCapture(e.pointerId);
      dragRef.current = {
        startX: e.clientX,
        startAngle: engineReady ? engine?.getCameraOrbit() ?? 0 : 0,
      };
    },
    [engineReady, engine],
  );

  const onWorldPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragRef.current || !engineReady || !engine) return;
      const dx = (e.clientX - dragRef.current.startX) * 0.001;
      const angle = dragRef.current.startAngle + dx;
      onSetCameraOrbit(angle);
      dragRef.current.startX = e.clientX;
      dragRef.current.startAngle = angle;
    },
    [engineReady, engine, onSetCameraOrbit],
  );

  const onWorldPointerUp = useCallback(() => {
    dragRef.current = null;
    if (engineReady) engine?.setGesture('NONE' as Gesture);
  }, [engineReady, engine]);

  const onWorldWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      e.preventDefault();
      if (!engineReady || !engine) return;
      const next = zoomRef.current - e.deltaY * 0.001;
      zoomRef.current = next;
      onSetZoom(next);
    },
    [engineReady, engine, onSetZoom],
  );

  const onWorldClick = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement;
      if (target.closest('button')) return;
      if (!worldRef.current) return;
      const collected = worldRef.current.pointerDown(e.clientX, e.clientY);
      if (collected.length > 0) {
        const rarest = collected.reduce((best, c) => {
          const order: Record<string, number> = { common: 0, uncommon: 1, rare: 2, legendary: 3 };
          return order[c.rarity ?? 'common'] > order[best.rarity ?? 'common'] ? c : best;
        }, collected[0]);
        if (rarest.rarity === 'rare' || rarest.rarity === 'legendary') playRareDiscovery();
        else playCollect(rarest.rarity);
      }
    },
    [],
  );

  // Achievement toasts: show newly unlocked ones.
  useEffect(() => {
    const current = collectionStore.get().achievements;
    const newly = ACHIEVEMENT_DEFS.filter(
      (d) => current[d.id] && !achievements.includes(d.id),
    );
    if (newly.length > 0) {
      setAchievements((prev) => [...prev, ...newly.map((d) => d.id)]);
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      toastTimer.current = window.setTimeout(() => {
        setAchievements((prev) => prev.filter((a) => !newly.map((d) => d.id).includes(a)));
        toastTimer.current = null;
      }, 3500);
    }
  }, [achievements]);

  if (!christmas || !engineReady) return null;

  const modeLabel = formation === 'sphere' ? 'Sphere' : 'Tree';

  return (
    <>
      {/* World canvas container: fills screen, captures drag/zoom/tap. */}
      <div
        ref={canvasRef}
        className="xmas-world-canvas"
        onPointerDown={onWorldPointerDown}
        onPointerMove={onWorldPointerMove}
        onPointerUp={onWorldPointerUp}
        onPointerCancel={onWorldPointerUp}
        onWheel={onWorldWheel}
        onClick={onWorldClick}
        touch-action="none"
      />

      {/* Top navigation */}
      <header className="xmas-nav">
        <a
          className="xmas-brand"
          onClick={(e) => {
            e.preventDefault();
            onExit();
          }}
        >
          Wanguu&rsquo;s Ball
        </a>
        <span className="xmas-env">
          {telemetry.mode === 'CHAOS' ? 'Chaos' : modeLabel} mode
        </span>
        <div className="xmas-nav-right">
          <button
            type="button"
            className="xmas-sound-btn"
            aria-pressed={soundOn}
            onClick={toggleSound}
            title="Sound on / off"
          >
            {soundOn ? '🔊 Sound' : '🔇 Mute'}
          </button>
          <button
            type="button"
            className="bar-btn"
            onClick={onTogglePaused}
            aria-pressed={paused}
          >
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button type="button" className="bar-btn bar-exit" onClick={onExit}>
            Exit
          </button>
        </div>
      </header>

      {/* Collection dashboard (left) */}
      <aside className="xmas-dashboard" aria-label="Collection">
        <div className="xmas-dash-card">
          <div className="xmas-dash-label">Collection</div>
          <div className="xmas-dash-row">
            <span className="xmas-dash-value">{state.snowflakes}</span>
            <span className="xmas-dash-unit">❄ snowflakes</span>
          </div>
          <div className="xmas-dash-row">
            <span className="xmas-dash-value" style={{ color: '#ffe066' }}>
              {state.festiveObjects}
            </span>
            <span className="xmas-dash-unit">festive objects</span>
          </div>
          <div className="xmas-dash-row">
            <span className="xmas-dash-value" style={{ color: '#2ee67a' }}>
              {state.score}
            </span>
            <span className="xmas-dash-unit">score</span>
          </div>
          <div className="xmas-dash-row">
            <span className="xmas-dash-value">{collectionStore.distinctTypes()}</span>
            <span className="xmas-dash-unit">rare types</span>
          </div>
          <div className="xmas-dash-label" style={{ marginTop: 8 }}>
            By rarity
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {(['common', 'uncommon', 'rare', 'legendary'] as SnowRarity[]).map((r) => {
              const n = state.snowflakesByRarity[r];
              if (!n) return null;
              return (
                <span
                  key={r}
                  className="xmas-dash-unit"
                  style={{ color: RARE_COLORS[r] }}
                >
                  {r}: {n}
                </span>
              );
            })}
          </div>
        </div>
      </aside>

      {/* Mode panel (right) */}
      <aside className="xmas-mode-panel" aria-label="Formation mode">
        <div className="xmas-mode-card">
          <div className="xmas-mode-label">Formation</div>
          <div className="xmas-mode-grid">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`xmas-mode-btn ${formation === m.id ? 'is-active' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  if (m.id === 'chaos') handleChaos(true);
                  else handleFormation(m.id);
                }}
                onMouseUp={(e) => {
                  e.preventDefault();
                  if (m.id === 'chaos') handleChaos(false);
                }}
                onPointerDown={(e) => {
                  e.preventDefault();
                  if (m.id === 'chaos') handleChaos(true);
                  else handleFormation(m.id);
                }}
                onPointerUp={(e) => {
                  e.preventDefault();
                  if (m.id === 'chaos') handleChaos(false);
                }}
                onPointerCancel={() => handleChaos(false)}
                onContextMenu={(e) => e.preventDefault()}
              >
                <span className="xmas-mode-glyph" aria-hidden="true">{m.glyph}</span>
                <span className="xmas-mode-name">{m.name}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Achievement toasts */}
      {achievements.map((id) => {
        const def = ACHIEVEMENT_DEFS.find((a) => a.id === id);
        if (!def) return null;
        return (
          <div
            key={id}
            className="xmas-toast is-visible"
            role="status"
            aria-label={`Achievement unlocked: ${def.name}`}
          >
            <span className="xmas-toast-icon" aria-hidden="true">🏆</span>
            Unlocked: <strong>{def.name}</strong>
          </div>
        );
      })}
    </>
  );
}

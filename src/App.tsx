import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { OrbEngine } from './engine/Engine';
import type { View } from './engine/Engine';
import { FallbackEngine } from './engine/FallbackEngine';
import { telemetryStore, useChristmas } from './state/telemetry';
import { usePrefersReducedMotion } from './hooks';
import { mulberry32 } from './engine/fibonacci';
import Landing from './landing/Landing';
import Play from './play/Play';

// Deterministic snowflake field and light string for the Christmas theme.
// Snow is split across three depth layers (far/mid/near) for parallax:
// far flakes are small and slow, near ones large, soft and wind-driven.
const SNOW_LAYERS = [
  { key: 'far', count: 20, size: [1.1, 1.9], duration: [16, 23], drift: [-34, 34], opacity: [0.22, 0.42], seed: 0x51a0f1 },
  { key: 'mid', count: 14, size: [2.1, 3.3], duration: [10, 16], drift: [-58, 58], opacity: [0.45, 0.72], seed: 0x51a0f2 },
  { key: 'near', count: 10, size: [3.7, 5.8], duration: [6.5, 10.5], drift: [-92, 92], opacity: [0.7, 0.94], seed: 0x51a0f3 },
] as const;

const FLAKES: Array<{ style: CSSProperties; className: string }> = SNOW_LAYERS.flatMap((layer) => {
  const rnd = mulberry32(layer.seed);
  return Array.from({ length: layer.count }, (_, i) => {
    const span = 100 / layer.count;
    const left = (i + 0.5) * span + (rnd() - 0.5) * span * 0.62;
    const size = layer.size[0] + rnd() * (layer.size[1] - layer.size[0]);
    const duration = layer.duration[0] + rnd() * (layer.duration[1] - layer.duration[0]);
    const delay = -(rnd() * duration);
    const drift = layer.drift[0] + rnd() * (layer.drift[1] - layer.drift[0]);
    const opacity = layer.opacity[0] + rnd() * (layer.opacity[1] - layer.opacity[0]);
    return {
      className: `snowflake is-${layer.key}`,
      style: {
        left: `${left.toFixed(2)}%`,
        width: `${size.toFixed(2)}px`,
        height: `${size.toFixed(2)}px`,
        opacity: Number(opacity.toFixed(2)),
        animationDuration: `${duration.toFixed(2)}s`,
        animationDelay: `${delay.toFixed(2)}s`,
        '--drift': `${drift.toFixed(1)}px`,
      } as CSSProperties,
    };
  });
});

const XMAS_BULB_COLORS = ['#ff3b30', '#ffd166', '#2ee67a', '#5ce1ff', '#fff2cc', '#ff9f1c'];
// String-lights wire: 1 SVG y-unit = 1 CSS px vertically, sagging between ends.
const xmasWireY = (frac: number): number =>
  3 + Math.sin(Math.PI * frac) * 13.5 + Math.sin(Math.PI * frac * 3 + 0.7) * 1.3;
const XMAS_WIRE_PATH = Array.from({ length: 65 }, (_, i) => {
  const frac = i / 64;
  return `${i === 0 ? 'M' : 'L'}${(frac * 1000).toFixed(1)},${xmasWireY(frac).toFixed(2)}`;
}).join(' ');

const XMAS_BULBS: Array<{ style: CSSProperties; className: string }> = Array.from(
  { length: 18 },
  (_, i) => {
    const frac = (i + 0.5) / 18;
    const color = XMAS_BULB_COLORS[i % XMAS_BULB_COLORS.length];
    return {
      className: 'xmas-bulb',
      style: {
        left: `${(frac * 100).toFixed(2)}%`,
        top: `${(xmasWireY(frac) + 1).toFixed(2)}px`,
        color,
        // Uneven twinkle: every bulb gets its own period, phase and dim floor.
        animationDelay: `-${((i * 1.37 + (i % 5) * 0.41) % 4.8).toFixed(2)}s`,
        animationDuration: `${(2.2 + ((i * 7) % 13) * 0.19).toFixed(2)}s`,
        '--bulb-dim': `${(0.32 + ((i * 5) % 4) * 0.1).toFixed(2)}`,
      } as CSSProperties,
    };
  },
);

function readLocation(): { view: View; fallback: boolean; previewTree: boolean } {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);
  return {
    view: path === '/play' ? 'play' : 'landing',
    fallback: params.get('mode') === 'fallback',
    // Development-only shortcut: shows the finished tree immediately.
    previewTree: import.meta.env.DEV && params.get('preview') === 'tree',
  };
}

export default function App() {
  const initial = useRef(readLocation());
  const [view, setView] = useState<View>(initial.current.view);
  const [initialFallback, setInitialFallback] = useState(initial.current.fallback);
  const [paused, setPaused] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const christmas = useChristmas();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const orbSlotRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<OrbEngine | FallbackEngine | null>(null);
  const [engineReady, setEngineReady] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  // Create the single engine + WebGL context once.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let engine: OrbEngine | FallbackEngine | null = null;
    const telemetryOpts = { onTelemetry: (t: Parameters<typeof telemetryStore.set>[0]) => telemetryStore.set(t) };
    try {
      engine = new OrbEngine(canvas, {
        ...telemetryOpts,
        onContextLost: () => setContextLost(true),
      });
    } catch (err) {
      // No WebGL2: keep the simulation, gestures and energy telemetry alive
      // with a headless engine while CSS paints a simpler static sphere.
      console.warn('[orb] WebGL initialisation failed, using fallback engine:', err);
      setWebglFailed(true);
      engine = new FallbackEngine(telemetryOpts);
    }
    engineRef.current = engine;
    // Debug/E2E handle: lets tests inspect simulation state.
    (window as unknown as { __wanguuEngine?: OrbEngine | FallbackEngine }).__wanguuEngine = engine;
    // Measure the hero slot now (refs are attached before effects run) so the
    // very first frame is already centred and scaled correctly, even on slow
    // devices where the follow-up state render is a beat behind.
    if (view === 'landing' && !webglFailed) {
      const el = orbSlotRef.current;
      if (el) {
        const r = el.getBoundingClientRect();
        engine.setAnchorRect({ x: r.left, y: r.top, width: r.width, height: r.height });
      }
    }
    engine.setReducedMotion(reducedMotion);
    engine.setView(view);
    if (initial.current.previewTree) engine.sim.previewTree();
    engine.start();
    setEngineReady(true);
    return () => {
      engine?.dispose();
      engineRef.current = null;
      setEngineReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engineRef.current?.setView(view);
  }, [view, engineReady]);

  useEffect(() => {
    engineRef.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion, engineReady]);

  useEffect(() => {
    engineRef.current?.setPaused(paused);
  }, [paused, engineReady]);

  // Keep the landing orb anchored to its measured DOM slot (scroll + resize).
  useEffect(() => {
    if (!engineReady || view !== 'landing') return;
    const el = orbSlotRef.current;
    if (!el) return;
    const apply = () => {
      const r = el.getBoundingClientRect();
      engineRef.current?.setAnchorRect({ x: r.left, y: r.top, width: r.width, height: r.height });
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    window.addEventListener('resize', apply);
    window.addEventListener('scroll', apply, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', apply);
      window.removeEventListener('scroll', apply);
    };
  }, [view, engineReady]);

  // Theme the whole document once the charged blast resolves into the tree.
  useEffect(() => {
    const root = document.documentElement;
    if (christmas) root.dataset.xmas = 'on';
    else delete root.dataset.xmas;
    return () => {
      delete root.dataset.xmas;
    };
  }, [christmas]);

  // Browser back/forward.
  useEffect(() => {
    const onPop = () => {
      const loc = readLocation();
      setView(loc.view);
      setPaused(false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to: View, fallback = false) => {
    const url = to === 'play' ? (fallback ? '/play?mode=fallback' : '/play') : '/';
    if (window.location.pathname + window.location.search !== url) {
      window.history.pushState({}, '', url);
    }
    setInitialFallback(fallback);
    setPaused(false);
    setView(to);
    if (to === 'play') window.scrollTo(0, 0);
  }, []);

  return (
    <>
      <canvas
        ref={canvasRef}
        className={`orb-canvas ${view === 'landing' ? 'is-landing' : 'is-play'}`}
        aria-hidden="true"
      />
      {christmas && (
        <>
          <div
            className={`xmas-sky ${view === 'landing' ? 'is-landing' : 'is-play'}`}
            aria-hidden="true"
            data-testid="xmas-sky"
          />
          <div className="snowfall" aria-hidden="true" data-testid="snowfall">
            {FLAKES.map((f, i) => (
              <span key={i} className={f.className} style={f.style} />
            ))}
          </div>
          <div className="xmas-lights" aria-hidden="true" data-testid="xmas-lights">
            <svg className="xmas-wire" viewBox="0 0 1000 24" preserveAspectRatio="none" aria-hidden="true">
              <path d={XMAS_WIRE_PATH} />
            </svg>
            {XMAS_BULBS.map((b, i) => (
              <span key={i} className={b.className} style={b.style} />
            ))}
          </div>
        </>
      )}
      {view === 'landing' ? (
        <Landing
          orbSlotRef={orbSlotRef}
          christmas={christmas}
          webglFailed={webglFailed}
          paused={paused}
          onTogglePaused={() => setPaused((p) => !p)}
          onOpenSphere={() => navigate('play')}
          onPlayWithoutCamera={() => navigate('play', true)}
          onHome={() => navigate('landing')}
        />
      ) : (
        <Play
          engine={engineRef.current}
          engineReady={engineReady}
          webglFailed={webglFailed}
          contextLost={contextLost}
          paused={paused}
          reducedMotion={reducedMotion}
          initialFallback={initialFallback}
          onTogglePaused={() => setPaused((p) => !p)}
          onExit={() => navigate('landing')}
          onHome={() => navigate('landing')}
        />
      )}
    </>
  );
}

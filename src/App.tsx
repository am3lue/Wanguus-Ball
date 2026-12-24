import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { OrbEngine } from './engine/Engine';
import type { View } from './engine/Engine';
import { FallbackEngine } from './engine/FallbackEngine';
import { telemetryStore, useChristmas } from './state/telemetry';
import { usePrefersReducedMotion } from './hooks';
import Landing from './landing/Landing';
import Play from './play/Play';

// Deterministic snowflake field and light string for the Christmas theme.
const XMAS_BULB_COLORS = ['#ff3b30', '#ffd166', '#2ee67a', '#5ce1ff', '#fff2cc', '#ff9f1c'];
const XMAS_BULBS: Array<{ style: CSSProperties; className: string }> = Array.from(
  { length: 18 },
  (_, i) => ({
    className: 'xmas-bulb',
    style: {
      left: `${((i + 0.5) / 18) * 100}%`,
      color: XMAS_BULB_COLORS[i % XMAS_BULB_COLORS.length],
      background: XMAS_BULB_COLORS[i % XMAS_BULB_COLORS.length],
      animationDelay: `${-(i % 6) * 0.38}s`,
      animationDuration: `${2.2 + (i % 4) * 0.35}s`,
    },
  }),
);

const FLAKES: Array<{ style: CSSProperties; className: string }> = Array.from({ length: 44 }, (_, i) => {
  const left = (i * 37.17 + 5) % 100;
  const size = 2 + ((i * 7) % 5) + (i % 3) * 0.4;
  const duration = 8.5 + ((i * 13) % 9);
  const delay = -((i * 11.3) % 12);
  const drift = ((i * 19) % 90) - 45;
  const opacity = 0.35 + ((i * 23) % 45) / 100;
  return {
    className: 'snowflake',
    style: {
      left: `${left}%`,
      width: `${size}px`,
      height: `${size}px`,
      opacity,
      animationDuration: `${duration}s`,
      animationDelay: `${delay}s`,
      '--drift': `${drift}px`,
    } as CSSProperties,
  };
});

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
          <div className="snowfall" aria-hidden="true" data-testid="snowfall">
            {FLAKES.map((f, i) => (
              <span key={i} className={f.className} style={f.style} />
            ))}
          </div>
          <div className="xmas-lights" aria-hidden="true" data-testid="xmas-lights">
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

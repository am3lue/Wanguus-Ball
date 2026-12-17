import { useCallback, useEffect, useRef, useState } from 'react';
import { OrbEngine } from './engine/Engine';
import type { View } from './engine/Engine';
import { FallbackEngine } from './engine/FallbackEngine';
import { telemetryStore } from './state/telemetry';
import { usePrefersReducedMotion } from './hooks';
import Landing from './landing/Landing';
import Play from './play/Play';

function readLocation(): { view: View; fallback: boolean } {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);
  return {
    view: path === '/play' ? 'play' : 'landing',
    fallback: params.get('mode') === 'fallback',
  };
}

export default function App() {
  const initial = useRef(readLocation());
  const [view, setView] = useState<View>(initial.current.view);
  const [initialFallback, setInitialFallback] = useState(initial.current.fallback);
  const [paused, setPaused] = useState(false);
  const reducedMotion = usePrefersReducedMotion();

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
      {view === 'landing' ? (
        <Landing
          orbSlotRef={orbSlotRef}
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

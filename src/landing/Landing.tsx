import { useState } from 'react';
import type { RefObject } from 'react';

interface LandingProps {
  orbSlotRef: RefObject<HTMLDivElement | null>;
  christmas: boolean;
  webglFailed: boolean;
  paused: boolean;
  onTogglePaused: () => void;
  onOpenSphere: () => void;
  onPlayWithoutCamera: () => void;
  onHome: () => void;
}

function FistGlyph() {
  return (
    <svg viewBox="0 0 72 72" className="glyph" aria-hidden="true" focusable="false">
      <rect x="17" y="24" width="38" height="32" rx="10" />
      <path d="M27 24v12M36 24v12M45 24v12" />
      <path d="M17 40c-5 0-8-3-8-7s4-6 8-4" />
      <path d="M22 56c3 4 8 6 14 6s11-2 14-6" />
    </svg>
  );
}

function PalmGlyph() {
  return (
    <svg viewBox="0 0 72 72" className="glyph" aria-hidden="true" focusable="false">
      <path d="M22 36V22a3.5 3.5 0 0 1 7 0v10" />
      <path d="M29 30V16a3.5 3.5 0 0 1 7 0v14" />
      <path d="M36 30V14a3.5 3.5 0 0 1 7 0v16" />
      <path d="M43 31V20a3.5 3.5 0 0 1 7 0v18" />
      <path d="M22 36c-5-3-9-6-12-11-2-4 3-7 6-3l6 8" />
      <path d="M22 36v10c0 9 6 14 15 14 8 0 13-5 13-15V38" />
    </svg>
  );
}

function TwoGlyph() {
  return (
    <svg viewBox="0 0 72 72" className="glyph" aria-hidden="true" focusable="false">
      <path d="M31 56V22a4 4 0 0 1 8 0" transform="rotate(-13 35 40)" />
      <path d="M31 56V22a4 4 0 0 1 8 0" transform="rotate(13 37 40)" />
      <path d="M24 54c-2-5-1-9 1-13l4-6" />
      <path d="M48 54c2-5 1-9-1-13l-4-6" />
      <path d="M25 58h22a5 5 0 0 0 5-5v-4" />
    </svg>
  );
}

function DevilGlyph() {
  return (
    <svg viewBox="0 0 72 72" className="glyph" aria-hidden="true" focusable="false">
      <path d="M24 58V24a4.5 4.5 0 0 1 9 0v20" />
      <path d="M57 58V30a4.5 4.5 0 0 0-9 0v14" />
      <path d="M33 47c4.5-4.5 10.5-4.5 15 0" />
      <path d="M24 50c-4 3-6 7-5 12h24c6 0 11-4 14-10" />
      <path d="M17 44c-4-1-6-5-4-8 3-3 8 0 10 5" />
    </svg>
  );
}

export default function Landing({
  orbSlotRef,
  christmas,
  webglFailed,
  paused,
  onTogglePaused,
  onOpenSphere,
  onPlayWithoutCamera,
  onHome,
}: LandingProps) {
  const [giftOpen, setGiftOpen] = useState(false);

  const scrollTo = (id: string) => (e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: paused ? 'auto' : 'smooth' });
  };

  const openGift = () => {
    setGiftOpen(true);
    // Keep the revealed dedication centred in view after the card grows.
    window.requestAnimationFrame(() => {
      document.getElementById('gift-reveal')?.scrollIntoView({
        behavior: paused ? 'auto' : 'smooth',
        block: 'center',
      });
    });
  };

  return (
    <div className="landing" data-christmas={christmas ? 'true' : 'false'}>
      <header className="nav">
        <a
          className="brand"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onHome();
          }}
        >
          Wanguu&rsquo;s Ball
        </a>
        <nav className="nav-links" aria-label="Primary">
          <a href="#gestures" onClick={scrollTo('gestures')}>
            How it works
          </a>
          <a href="#gift" onClick={scrollTo('gift')}>
            The gift
          </a>
          <button type="button" className="nav-pause" onClick={onTogglePaused} aria-pressed={paused}>
            {paused ? 'Resume motion' : 'Pause motion'}
          </button>
        </nav>
      </header>

      <section className="hero" aria-labelledby="hero-title">
        <p className="eyebrow hero-eyebrow reveal reveal-1">
          {christmas ? 'The tree is up · A Christmas sphere' : 'An interactive sphere of small worlds'}
        </p>
        <h1 id="hero-title" className="hero-title reveal reveal-2">
          Wanguu&rsquo;s <em>Ball</em>
        </h1>
        <p className="subline reveal reveal-3">
          {christmas
            ? 'A thousand small worlds, gathered into a Christmas tree.'
            : 'A thousand small blue worlds, moved by your hand.'}
        </p>
        <div className={`orb-slot ${webglFailed ? 'no-webgl' : ''}`} ref={orbSlotRef} aria-hidden="true">
          {webglFailed && <div className="orb-fallback" />}
        </div>
        <div className="hero-ctas reveal reveal-4">
          <a className="btn btn-primary" href="#gestures" onClick={scrollTo('gestures')}>
            See how it moves
          </a>
          <a className="btn btn-ghost" href="#gift" onClick={scrollTo('gift')}>
            Scroll down
          </a>
        </div>
        <p className="credit reveal reveal-5">
          Created by <span>Anna Paulo Massawe</span>
        </p>
      </section>

      <div className="below">
        <main>
          <section id="gestures" className="section gestures" aria-labelledby="gestures-title">
            <p className="eyebrow">How it works</p>
            <h2 id="gestures-title" className="section-title">
              Four gestures. <em>One living sphere.</em>
            </h2>
            <div className="gesture-grid">
              <article className="gesture">
                <div className="gesture-top">
                  <span className="gesture-num">01</span>
                  <FistGlyph />
                </div>
                <h3>Close your fist</h3>
                <p>The sphere tightens, spins faster, and gathers light. Hold until the ring is full.</p>
              </article>
              <article className="gesture">
                <div className="gesture-top">
                  <span className="gesture-num">02</span>
                  <PalmGlyph />
                </div>
                <h3>Open your palm</h3>
                <p>A charged sphere bursts outward as a flight of swords. A resting one simply scatters.</p>
              </article>
              <article className="gesture">
                <div className="gesture-top">
                  <span className="gesture-num">03</span>
                  <TwoGlyph />
                </div>
                <h3>Raise two fingers</h3>
                <p>Move them and the balls follow like water across the screen, then settle back to blue.</p>
              </article>
              <article className="gesture">
                <div className="gesture-top">
                  <span className="gesture-num">04</span>
                  <DevilGlyph />
                </div>
                <h3>Throw up your horns</h3>
                <p>Total chaos. Every ball breaks loose, roams freely, and flares through a storm of colour.</p>
              </article>
            </div>
            <p className="gesture-note">
              The camera is optional. You can play the same way with a mouse, touch, or keyboard.
            </p>
          </section>

          <section id="gift" className="section gift" aria-labelledby="gift-title">
            <div className={`gift-card ${giftOpen ? 'is-open' : ''}`}>
              <p className="eyebrow gift-eyebrow">Before you go</p>
              <h2 id="gift-title" className="gift-title">
                Some things are better <em>opened slowly.</em>
              </h2>
              <p className="gift-copy">
                This little universe was made with care, as a gift for someone dear. Whenever you are
                ready, the next line is for them.
              </p>
              {!giftOpen ? (
                <button type="button" className="btn btn-primary gift-open-btn" onClick={openGift}>
                  OPEN FOR THE GIFT
                </button>
              ) : (
                <div id="gift-reveal" className="gift-reveal" role="region" aria-live="polite">
                  <p className="gift-kicker">A Christmas present</p>
                  <p className="gift-dedication">For Francis Masanja Manane.</p>
                  <p className="gift-line">A little universe to play with this Christmas.</p>
                  <p className="gift-credit">
                    Created by <span>Anna Paulo Massawe</span>
                  </p>
                  <div className="gift-actions">
                    <button type="button" className="btn btn-primary" onClick={onOpenSphere}>
                      Open the sphere
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={onPlayWithoutCamera}>
                      Play without camera
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </main>

        <footer className="footer">
          <div className="footer-brand">
            <span className="brand">Wanguu&rsquo;s Ball</span>
            <p>Created by Anna Paulo Massawe.</p>
          </div>
          <div className="footer-meta">
            <p>
              The camera, when used, runs only in your browser. Nothing is recorded or uploaded.
            </p>
            <p className="footer-links">
              <button type="button" className="link-btn" onClick={scrollTo('gift')}>
                Open for the gift
              </button>
              <span aria-hidden="true"> · </span>
              <a href="/third-party-notices.txt" target="_blank" rel="noreferrer">
                Third-party notices
              </a>
            </p>
          </div>
        </footer>
      </div>
    </div>
  );
}

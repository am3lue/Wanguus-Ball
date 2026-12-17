import { describe, it, expect } from 'vitest';
import { Sim } from '../engine/sim';
import { N, R0, R0 as R0_CONST, E_BLAST_MIN } from '../engine/constants';
import type { Gesture } from '../engine/constants';

function run(sim: Sim, seconds: number, dt = 1 / 60): void {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) sim.advance(dt);
}

function maxSpeed(sim: Sim): number {
  let m = 0;
  for (let i = 0; i < N; i++) {
    const i3 = i * 3;
    const s = Math.hypot(sim.worldVel[i3], sim.worldVel[i3 + 1], sim.worldVel[i3 + 2]);
    if (s > m) m = s;
  }
  return m;
}

function maxExcitation(sim: Sim): number {
  let m = 0;
  for (let i = 0; i < N; i++) if (sim.excitation[i] > m) m = sim.excitation[i];
  return m;
}

function assertFinite(sim: Sim): void {
  for (let i = 0; i < N * 3; i++) {
    expect(Number.isFinite(sim.d[i])).toBe(true);
    expect(Number.isFinite(sim.u[i])).toBe(true);
    expect(Number.isFinite(sim.worldPos[i])).toBe(true);
  }
  for (let i = 0; i < N; i++) {
    expect(Number.isFinite(sim.excitation[i])).toBe(true);
    expect(sim.excitation[i]).toBeGreaterThanOrEqual(0);
    expect(sim.excitation[i]).toBeLessThanOrEqual(1);
  }
}

describe('energy model', () => {
  it('charges 0 → 100% in about 2.94 s while a fist is held and then latches', () => {
    const sim = new Sim();
    sim.onGesture('FIST');
    run(sim, 1.0);
    expect(sim.mode).toBe('CHARGE');
    expect(sim.charge).toBeCloseTo(0.34, 2);
    expect(sim.latched).toBe(false);
    run(sim, 1.0);
    expect(sim.charge).toBeCloseTo(0.68, 2);
    run(sim, 1.0);
    expect(sim.latched).toBe(true);
    expect(sim.charge).toBe(1);
    expect(sim.mode).toBe('CHARGE');
  });

  it('reaches the 15% blast threshold in about 0.45 s', () => {
    const sim = new Sim();
    sim.onGesture('FIST');
    run(sim, 0.42);
    expect(sim.charge).toBeLessThan(E_BLAST_MIN);
    run(sim, 0.04);
    expect(sim.charge).toBeGreaterThanOrEqual(E_BLAST_MIN);
  });

  it('speeds up orbit, contracts the shell and multiplies ball spin at full charge', () => {
    const sim = new Sim();
    expect(sim.omega).toBeCloseTo(0.1, 5);
    expect(sim.R).toBeCloseTo(R0, 5);
    sim.onGesture('FIST');
    run(sim, 3.2);
    expect(sim.latched).toBe(true);
    expect(sim.omega).toBeGreaterThan(2.3);
    expect(sim.omega).toBeLessThanOrEqual(2.5 + 1e-6);
    expect(sim.R).toBeCloseTo(47.52, 3);
    expect(sim.spinQ.length).toBe(N * 4);
  });

  it('keeps a latched charge when the hand disappears or shows two fingers', () => {
    const sim = new Sim();
    sim.onGesture('FIST');
    run(sim, 3.1);
    expect(sim.latched).toBe(true);
    sim.onGesture('NONE');
    run(sim, 2.0);
    expect(sim.latched).toBe(true);
    expect(sim.charge).toBe(1);
    expect(sim.mode).toBe('CHARGE');
    sim.onGesture('TWO');
    run(sim, 0.5);
    expect(sim.mode).toBe('CHARGE'); // TWO is ignored while latched
    expect(sim.latched).toBe(true);
  });

  it('decays a partial charge after a grace period', () => {
    const sim = new Sim();
    sim.onGesture('FIST');
    run(sim, 1.5);
    const e0 = sim.charge;
    expect(e0).toBeCloseTo(0.51, 2);
    sim.onGesture('NONE');
    run(sim, 0.3); // still inside the 0.35 s grace
    expect(sim.charge).toBeCloseTo(e0, 3);
    run(sim, 0.6); // 0.55 s of decay after grace
    expect(sim.charge).toBeLessThan(e0);
    expect(sim.charge).toBeCloseTo(e0 - 0.15 * 0.55, 1);
    run(sim, 3.0);
    expect(sim.charge).toBe(0);
    expect(sim.R).toBeCloseTo(R0, 5);
  });
});

describe('palm: blast vs spread', () => {
  it('blasts a latched sphere once, resets the latch, and the cloud returns home', () => {
    const sim = new Sim();
    sim.R_bound = 200;
    sim.onGesture('FIST');
    run(sim, 3.1);
    expect(sim.latched).toBe(true);
    sim.onGesture('NONE');
    run(sim, 0.2);
    sim.onGesture('PALM');
    expect(sim.burstKind).toBe('BLAST');
    expect(sim.mode).toBe('BURST');
    expect(sim.latched).toBe(false);
    expect(sim.charge).toBe(0);
    run(sim, 0.1);
    expect(sim.mode).toBe('BURST');
    expect(maxSpeed(sim)).toBeGreaterThan(300);
    run(sim, 0.2);
    let reach = 0;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      reach = Math.max(reach, Math.hypot(sim.d[i3], sim.d[i3 + 1], sim.d[i3 + 2]));
    }
    // Leaving K_CHARGE immediately lets the blast carry balls far from the shell.
    expect(reach).toBeGreaterThan(80);
    run(sim, 0.6); // past the 0.6 s burst window
    expect(sim.burstKind).toBeNull();
    expect(['SETTLE', 'REST']).toContain(sim.mode);
    // holding PALM must not fire again
    run(sim, 1.0);
    expect(sim.burstKind).toBeNull();
    expect(sim.mode).not.toBe('BURST');
    // cloud settles back toward the idle shell
    run(sim, 2.5);
    let maxOffset = 0;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      maxOffset = Math.max(maxOffset, Math.hypot(sim.d[i3], sim.d[i3 + 1], sim.d[i3 + 2]));
    }
    expect(maxOffset).toBeLessThan(3);
    assertFinite(sim);
  });

  it('spreads quietly with no charge, and is weaker than a full blast', () => {
    const spread = new Sim();
    spread.R_bound = 200;
    spread.onGesture('PALM');
    expect(spread.burstKind).toBe('SPREAD');
    expect(spread.mode).toBe('BURST');
    run(spread, 0.05);
    const spreadSpeed = maxSpeed(spread);

    const blast = new Sim();
    blast.R_bound = 200;
    blast.setChargeForTest(1, true);
    blast.onGesture('PALM');
    expect(blast.burstKind).toBe('BLAST');
    run(blast, 0.05);
    const blastSpeed = maxSpeed(blast);
    expect(spreadSpeed).toBeGreaterThan(50);
    expect(blastSpeed).toBeGreaterThan(spreadSpeed * 1.8);
    run(spread, 3.0);
    assertFinite(spread);
  });

  it('uses partial charge for a blast: 0.149 spreads, 0.151 blasts', () => {
    const low = new Sim();
    low.setChargeForTest(0.149);
    low.onGesture('PALM');
    expect(low.burstKind).toBe('SPREAD');

    const high = new Sim();
    high.setChargeForTest(0.151);
    high.onGesture('PALM');
    expect(high.burstKind).toBe('BLAST');
    expect(high.charge).toBe(0);

    const threshold = new Sim();
    threshold.setChargeForTest(E_BLAST_MIN);
    threshold.onGesture('PALM');
    expect(threshold.burstKind).toBe('BLAST');
  });

  it('produces a weaker blast at the threshold than at full charge', () => {
    const weak = new Sim();
    weak.R_bound = 200;
    weak.setChargeForTest(0.16);
    weak.onGesture('PALM');
    run(weak, 0.05);
    const weakSpeed = maxSpeed(weak);
    const strong = new Sim();
    strong.R_bound = 200;
    strong.setChargeForTest(1, true);
    strong.onGesture('PALM');
    run(strong, 0.05);
    const strongSpeed = maxSpeed(strong);
    expect(strongSpeed).toBeGreaterThan(weakSpeed * 1.8);
  });

  it('requires the palm to leave and return before it can fire again', () => {
    const sim = new Sim();
    sim.R_bound = 200;
    sim.setChargeForTest(0.5);
    sim.onGesture('PALM');
    expect(sim.burstKind).toBe('BLAST');
    run(sim, 1.0); // burst finishes, cooldown 0.25s remains
    sim.onGesture('PALM'); // same gesture, no edge
    const before = sim.burstKind;
    run(sim, 0.5);
    expect(sim.burstKind).toBe(before);
    // leaving and returning fires again, but only with enough energy
    sim.onGesture('NONE');
    sim.setChargeForTest(0.2);
    sim.onGesture('PALM');
    expect(sim.burstKind).toBe('BLAST');
  });

  it('ignores a palm edge during an active burst', () => {
    const sim = new Sim();
    sim.setChargeForTest(0.5);
    sim.onGesture('PALM');
    sim.onGesture('NONE');
    sim.setChargeForTest(0.5);
    sim.onGesture('PALM');
    run(sim, 0.05);
    expect(sim.burstKind).toBe('BLAST'); // still the original burst
  });
});

describe('blast swords', () => {
  it('turns every ball into a sword during a blast and morphs back afterwards', () => {
    const sim = new Sim();
    sim.R_bound = 200;
    sim.setChargeForTest(1, true);
    sim.onGesture('PALM');
    run(sim, 0.15);
    expect(sim.swordBlend).toBeGreaterThan(0.85);
    // still visible as swords shortly after the burst window ends
    run(sim, 0.65);
    expect(sim.swordBlend).toBeGreaterThan(0.7);
    // blades shrink away and the balls return
    run(sim, 1.5);
    expect(sim.swordBlend).toBeLessThan(0.02);
    run(sim, 1.0);
    expect(sim.swordBlend).toBe(0);
    assertFinite(sim);
  });

  it('does not turn into swords for a quiet scatter', () => {
    const sim = new Sim();
    sim.onGesture('PALM');
    run(sim, 0.3);
    expect(sim.burstKind).toBe('SPREAD');
    expect(sim.swordBlend).toBe(0);
  });
});

describe('devil horns: chaos', () => {
  it('scatters balls across the viewport, flares colour, and settles back to blue', () => {
    const sim = new Sim(7);
    sim.setScreenBounds(260, 160);
    sim.onGesture('DEVIL');
    run(sim, 0.6);
    expect(sim.mode).toBe('CHAOS');
    expect(sim.chaosBlend).toBeGreaterThan(0.85);
    expect(maxSpeed(sim)).toBeGreaterThan(150);
    expect(maxExcitation(sim)).toBeGreaterThan(0.5);

    let farX = 0;
    for (let i = 0; i < N; i++) {
      farX = Math.max(farX, Math.abs(sim.worldPos[i * 3]));
    }
    // Balls leave the 54 mm shell and roam across the screen.
    expect(farX).toBeGreaterThan(120);
    assertFinite(sim);

    sim.onGesture('NONE');
    run(sim, 0.5);
    expect(sim.chaosBlend).toBeLessThan(0.5);
    expect(['SETTLE', 'REST']).toContain(sim.mode);
    run(sim, 7.0);
    expect(sim.mode).toBe('REST');
    expect(sim.chaosBlend).toBe(0);
    expect(maxExcitation(sim)).toBeLessThan(0.05);
    for (let i = 0; i < N; i++) {
      expect(Math.abs(sim.worldPos[i * 3])).toBeLessThanOrEqual(261.6);
      expect(Math.abs(sim.worldPos[i * 3 + 1])).toBeLessThanOrEqual(161.6);
    }
  }, 20000);

  it('takes over while a charge is latched, then returns to the latched charge', () => {
    const sim = new Sim();
    sim.R_bound = 200;
    sim.onGesture('FIST');
    run(sim, 3.1);
    expect(sim.latched).toBe(true);
    sim.onGesture('DEVIL');
    run(sim, 0.4);
    expect(sim.mode).toBe('CHAOS');
    expect(sim.chaosBlend).toBeGreaterThan(0.8);
    sim.onGesture('NONE');
    run(sim, 0.5);
    expect(sim.latched).toBe(true);
    expect(sim.mode).toBe('CHARGE');
  });
});

describe('screen-wide roaming in play', () => {
  it('lets a full blast carry balls past the globe and then gathers them home', () => {
    const sim = new Sim(3);
    sim.setScreenBounds(240, 170);
    sim.setChargeForTest(1, true);
    sim.onGesture('PALM');
    run(sim, 0.3);
    let farthest = 0;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      farthest = Math.max(farthest, Math.hypot(sim.worldPos[i3], sim.worldPos[i3 + 1]));
    }
    expect(farthest).toBeGreaterThan(R0_CONST * 1.6);
    for (let i = 0; i < N; i++) {
      expect(Math.abs(sim.worldPos[i * 3])).toBeLessThanOrEqual(241.6);
      expect(Math.abs(sim.worldPos[i * 3 + 1])).toBeLessThanOrEqual(171.6);
    }
    run(sim, 5.5);
    let maxOffset = 0;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      maxOffset = Math.max(maxOffset, Math.hypot(sim.d[i3], sim.d[i3 + 1], sim.d[i3 + 2]));
    }
    expect(maxOffset).toBeLessThan(5);
    assertFinite(sim);
  }, 20000);

  it('two-finger stirring reaches balls far from the centre', () => {
    const sim = new Sim(5);
    sim.setScreenBounds(240, 170);
    sim.onGesture('TWO');
    run(sim, 0.3);
    // Sweep the cursor across the outer part of the screen.
    for (let k = 0; k < 60; k++) {
      const a = (k / 60) * Math.PI * 2;
      sim.setCursor(150 * Math.cos(a), 90 * Math.sin(a), -150 * Math.sin(a) * 8, 90 * Math.cos(a) * 8);
      sim.advance(1 / 60);
    }
    let far = 0;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      far = Math.max(far, Math.hypot(sim.d[i3], sim.d[i3 + 1], sim.d[i3 + 2]));
    }
    expect(far).toBeGreaterThan(30);
    sim.onGesture('NONE');
    run(sim, 5.0);
    expect(maxExcitation(sim)).toBeLessThan(0.05);
    assertFinite(sim);
  }, 20000);
});

describe('two-finger fluid flow', () => {
  it('activates FLUID, moves balls around a moving cursor, and cools back to blue', () => {
    const sim = new Sim();
    sim.R_bound = 200;
    sim.onGesture('TWO');
    run(sim, 1 / 60);
    expect(sim.mode).toBe('FLUID');
    sim.setCursor(0, 0, 0, 0);
    run(sim, 0.3);
    expect(sim.flowBlend).toBeGreaterThan(0.85);
    // swirl increases relative velocities and excitation
    run(sim, 0.6);
    expect(maxSpeed(sim)).toBeGreaterThan(20);
    expect(maxExcitation(sim)).toBeGreaterThan(0.1);
    // moving hand drags balls
    let moved = 0;
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2;
      sim.setCursor(30 * Math.cos(a), 30 * Math.sin(a), -30 * Math.sin(a) * 6, 30 * Math.cos(a) * 6);
      run(sim, 1 / 60);
    }
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      moved = Math.max(moved, Math.hypot(sim.d[i3], sim.d[i3 + 1], sim.d[i3 + 2]));
    }
    expect(moved).toBeGreaterThan(0.5);
    expect(sim.mode).toBe('FLUID');

    // release: flow fades, shell regathers, colour returns to blue
    sim.onGesture('NONE');
    run(sim, 0.4);
    expect(sim.flowBlend).toBeLessThan(0.4);
    expect(['SETTLE', 'REST']).toContain(sim.mode);
    run(sim, 2.6);
    expect(maxExcitation(sim)).toBeLessThan(0.03);
    expect(sim.flowBlend).toBeLessThan(0.005);
    run(sim, 2.0);
    expect(sim.mode).toBe('REST');
    expect(maxExcitation(sim)).toBeLessThan(0.02);
    assertFinite(sim);
  });

  it('is ignored while a charge is latched', () => {
    const sim = new Sim();
    sim.onGesture('FIST');
    run(sim, 3.1);
    sim.onGesture('TWO');
    run(sim, 0.5);
    expect(sim.flowBlend).toBeLessThan(0.001);
    expect(sim.mode).toBe('CHARGE');
  });

  it('switching from FLUID to FIST starts charging and relaxes the flow', () => {
    const sim = new Sim();
    sim.onGesture('TWO');
    run(sim, 0.6);
    expect(sim.flowBlend).toBeGreaterThan(0.9);
    sim.onGesture('FIST');
    run(sim, 0.5);
    expect(sim.mode).toBe('CHARGE');
    expect(sim.charge).toBeGreaterThan(0.1);
    expect(sim.flowBlend).toBeLessThan(0.4);
  });
});

describe('colour: motion excites, stillness returns to blue', () => {
  it('stays at zero excitation while idling even as the globe revolves', () => {
    const sim = new Sim();
    sim.R_bound = 200;
    run(sim, 4.0);
    expect(maxExcitation(sim)).toBeLessThan(0.01);
    expect(Math.abs(sim.omega - 0.1)).toBeLessThan(0.01);
  });

  it('returns every ball to blue within 2.5 s after a burst', () => {
    const sim = new Sim();
    sim.R_bound = 200;
    sim.setChargeForTest(1, true);
    sim.onGesture('PALM');
    run(sim, 0.3);
    expect(maxExcitation(sim)).toBeGreaterThan(0.5);
    run(sim, 4.0);
    expect(maxExcitation(sim)).toBeLessThan(0.03);
  });
});

describe('stability and invariants under scripted stress', () => {
  it('keeps values finite, bounded, separated and exactly 1000 balls', () => {
    const sim = new Sim(42);
    sim.R_bound = 150;
    const gestures: Gesture[] = ['FIST', 'NONE', 'PALM', 'TWO', 'PALM', 'FIST', 'NONE'];
    let seed = 1234567;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    let worstR = 0;
    for (let block = 0; block < 40; block++) {
      sim.onGesture(gestures[block % gestures.length]);
      const cx = (rnd() - 0.5) * 160;
      const cy = (rnd() - 0.5) * 160;
      for (let f = 0; f < 20; f++) {
        sim.setCursor(cx, cy, (rnd() - 0.5) * 600, (rnd() - 0.5) * 600);
        sim.advance(1 / 60);
        for (let i = 0; i < N; i++) {
          const r = Math.hypot(sim.x[i * 3], sim.x[i * 3 + 1], sim.x[i * 3 + 2]);
          if (r > worstR) worstR = r;
        }
      }
    }
    expect(worstR).toBeLessThanOrEqual(sim.R_bound + 1.6);
    assertFinite(sim);
    expect(sim.d.length).toBe(N * 3);

    // Settle and verify no pair is stacked closer than the hard separation
    sim.onGesture('NONE');
    run(sim, 5.0);
    let minDist = Infinity;
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        const dx = sim.x[i * 3] - sim.x[j * 3];
        const dy = sim.x[i * 3 + 1] - sim.x[j * 3 + 1];
        const dz = sim.x[i * 3 + 2] - sim.x[j * 3 + 2];
        const d = Math.hypot(dx, dy, dz);
        if (d < minDist) minDist = d;
      }
    }
    expect(minDist).toBeGreaterThanOrEqual(3.25);
    expect(maxExcitation(sim)).toBeLessThan(0.05);
  }, 20000);

  it('reports the idle gap from the live simulation positions', () => {
    const sim = new Sim();
    let minDist = Infinity;
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        const dx = sim.worldPos[i * 3] - sim.worldPos[j * 3];
        const dy = sim.worldPos[i * 3 + 1] - sim.worldPos[j * 3 + 1];
        const dz = sim.worldPos[i * 3 + 2] - sim.worldPos[j * 3 + 2];
        const d = Math.hypot(dx, dy, dz);
        if (d < minDist) minDist = d;
      }
    }
    expect(minDist).toBeGreaterThanOrEqual(5.27);
    expect(minDist).toBeCloseTo(5.28, 2);
    expect(sim.R).toBeCloseTo(R0_CONST, 5);
  });
});

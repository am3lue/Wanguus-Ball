// Wanguu's Ball — shared simulation constants (1 world unit = 1 millimetre)
export const N = 1000;
export const BALL_RADIUS = 1.5; // mm, never exceeded
export const R0 = 54; // mm idle shell radius (108 mm globe)
export const CHARGE_CONTRACTION = 0.12; // shell shrinks 12% at full charge

export const CSS_PX_PER_MM = 96 / 25.4; // 3.779527559…
export const FIT_LANDING = 0.84;
export const FIT_PLAY = 0.72;
export const FIT_PLAY_COMPACT = 0.66;

// Energy model
export const CHARGE_RATE = 0.34; // per second (≈2.94 s to 100%)
export const DECAY_RATE = 0.15; // per second after grace
export const DECAY_GRACE = 0.35; // seconds
export const E_BLAST_MIN = 0.15;

// Fixed step physics
export const PHYS_H = 1 / 120;
export const MAX_SUBSTEPS = 4;
export const V_MAX = 900; // mm/s

// Mode springs
export const K_REST = 36;
export const ZETA_REST = 0.9;
export const K_CHARGE = 400;
export const ZETA_CHARGE = 0.9;
export const K_FLUID = 1.8;
export const ZETA_FLUID = 0.6;
export const K_CHAOS = 1.0;
export const ZETA_CHAOS = 0.5;
export const K_SPREAD = 8;
export const K_TREE = 24;
export const ZETA_TREE = 0.9;
export const K_BLEND_RATE = 1 / 0.35;

// Burst
export const BLAST_DURATION = 0.6;
export const BLAST_FREE_FLIGHT = 0.55;
export const SPREAD_DURATION = 0.45;
export const BLAST_BASE = 180;
export const BLAST_GAIN = 520;
export const BLAST_SWIRL = 70;
export const SPREAD_BASE = 130;
export const SPREAD_GAIN = 70;
export const COOLDOWN_AFTER_BURST = 0.25;

// Orbit
export const ORBIT_IDLE = 0.1; // rev/s
export const ORBIT_MAX = 2.5; // rev/s
export const ORBIT_FLUID = 0.05;
export const ORBIT_CHAOS = 0.45;
export const ORBIT_AXIS_TILT = (18 * Math.PI) / 180;

// Swords: balls turn into blades for a blast, then morph back.
export const SWORD_DURATION = 1.0; // seconds after a blast before blades become balls again

// Colour
export const TAU_RISE = 0.1;
export const TAU_FALL = 0.45;
export const SPEED_FOR_FULL = 320; // mm/s relative to anchor

// Separation / bounds
export const CELL_SIZE = 4.0;
export const SEP_SOFT = 3.6;
export const SEP_HARD = 3.3;
export const K_REP = 60;
export const K_WALL = 80;
export const C_WALL = 14;

// Modes
export type Mode = 'REST' | 'CHARGE' | 'FLUID' | 'CHAOS' | 'BURST' | 'SETTLE' | 'TREE';
export type BurstKind = 'BLAST' | 'SPREAD' | null;
export type Gesture = 'NONE' | 'FIST' | 'PALM' | 'TWO' | 'DEVIL';

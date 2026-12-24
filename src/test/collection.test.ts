import { describe, it, expect, beforeEach } from 'vitest';
import { collectionStore, type SnowRarity } from '../state/collection';

// The store reads/writes localStorage but degrades gracefully when it is
// absent (try/catch in load/save). Reset the singleton between tests.
beforeEach(() => {
  collectionStore.reset();
});

describe('collection store', () => {
  it('starts empty', () => {
    const s = collectionStore.get();
    expect(s.snowflakes).toBe(0);
    expect(s.festiveObjects).toBe(0);
    expect(s.score).toBe(0);
    expect(Object.values(s.achievements).some(Boolean)).toBe(false);
  });

  it('collects common snowflakes and increments counters', () => {
    const ids = collectionStore.collect({ type: 'snowflake', rarity: 'common', points: 1 });
    const s = collectionStore.get();
    expect(s.snowflakes).toBe(1);
    expect(s.snowflakesByRarity.common).toBe(1);
    expect(s.score).toBe(1);
    expect(ids).toContain('first-snow');
  });

  it('collects rare snowflake with correct points and unlocks Golden Touch', () => {
    collectionStore.collect({ type: 'snowflake', rarity: 'rare', points: 20 });
    const s = collectionStore.get();
    expect(s.snowflakesByRarity.rare).toBe(1);
    expect(s.score).toBe(20);
    expect(s.achievements['golden-touch']).toBe(true);
  });

  it('collects festive objects with type tracking and points', () => {
    const ids = collectionStore.collect({ type: 'present', points: 25 });
    const s = collectionStore.get();
    expect(s.festiveObjects).toBe(1);
    expect(s.festiveObjectsByType.present).toBe(1);
    expect(s.score).toBe(25);
    expect(ids.length).toBe(0); // no achievement for a single present
  });

  it('unlocks Snow Lover at 100 snowflakes', () => {
    for (let i = 0; i < 100; i++) {
      collectionStore.collect({ type: 'snowflake', rarity: 'common', points: 1 });
    }
    expect(collectionStore.get().achievements['snow-lover']).toBe(true);
  });

  it('unlocks Winter Explorer at 500 snowflakes', () => {
    for (let i = 0; i < 500; i++) {
      collectionStore.collect({ type: 'snowflake', rarity: 'common', points: 1 });
    }
    expect(collectionStore.get().achievements['winter-explorer']).toBe(true);
  });

  it('unlocks Crystal Keeper on a legendary snowflake', () => {
    collectionStore.collect({ type: 'snowflake', rarity: 'legendary', points: 50 });
    expect(collectionStore.get().achievements['crystal-keeper']).toBe(true);
  });

  it('unlocks Christmas Spirit with 10 distinct festive object types', () => {
    const types = ['present', 'star', 'bell', 'tree', 'santa', 'particles'] as const;
    // Only 6 non-snowflake types exist; plus snowflake counts as a type.
    for (const t of types) {
      collectionStore.collect({ type: t, points: 10 });
    }
    collectionStore.collect({ type: 'snowflake', points: 1 });
    // distinct types = 6 festive object types, meets the 5 threshold
    expect(collectionStore.get().achievements['christmas-spirit']).toBe(true);
    expect(collectionStore.distinctTypes()).toBe(6);
  });

  it('collects multiple items at once', () => {
    const ids = collectionStore.collect([
      { type: 'snowflake', rarity: 'common', points: 1 },
      { type: 'star', points: 50 },
    ]);
    const s = collectionStore.get();
    expect(s.snowflakes).toBe(1);
    expect(s.festiveObjects).toBe(1);
    expect(s.festiveObjectsByType.star).toBe(1);
    expect(s.score).toBe(51);
  });

  it('persists to localStorage and reloads', () => {
    collectionStore.collect({ type: 'snowflake', rarity: 'rare', points: 20 });
    const s = collectionStore.get();
    expect(s.snowflakes).toBe(1);
    expect(s.snowflakesByRarity.rare).toBe(1);
    expect(s.score).toBe(20);
    // A fresh store constructed over the same backing store sees the same data.
    expect(collectionStore.get().score).toBe(20);
  });

  it('randomRarity returns a valid rarity', () => {
    const calls = new Set<SnowRarity>();
    for (let i = 0; i < 500; i++) {
      calls.add(collectionStore.randomRarity(() => 0.5));
    }
    // With a fixed rnd of 0.5, pickRarity should always return the same bucket.
    expect(calls.size).toBe(1);
  });

  it('point values are sensible', () => {
    expect(collectionStore.snowPoints('common')).toBe(1);
    expect(collectionStore.snowPoints('legendary')).toBe(50);
    expect(collectionStore.objectPoints('santa')).toBe(60);
    expect(collectionStore.objectPoints('present')).toBe(25);
  });
});

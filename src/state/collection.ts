// Persistent collection store for the immersive Christmas world.
// Snowflakes, festive objects, score and achievements live in localStorage
// and survive a page refresh. No backend.

export type SnowRarity = 'common' | 'uncommon' | 'rare' | 'legendary';
export type CollectibleType =
  | 'snowflake'
  | 'present'
  | 'star'
  | 'bell'
  | 'tree'
  | 'santa'
  | 'particles';

const STORAGE_KEY = 'wanguu-collection-v1';
const STORAGE_VERSION = 1;

// Point values. Rare items reward exploration.
const SNOW_POINTS: Record<SnowRarity, number> = {
  common: 1,
  uncommon: 5,
  rare: 20,
  legendary: 50,
};
const OBJECT_POINTS: Record<CollectibleType, number> = {
  snowflake: 1,
  present: 25,
  star: 50,
  bell: 30,
  tree: 40,
  santa: 60,
  particles: 15,
};

export interface CollectedItem {
  type: CollectibleType;
  rarity?: SnowRarity;
  points: number;
}

export interface CollectionState {
  snowflakes: number;
  snowflakesByRarity: Record<SnowRarity, number>;
  festiveObjects: number;
  festiveObjectsByType: Record<CollectibleType, number>;
  score: number;
  achievements: Record<string, boolean>;
  version: number;
}

function cloneState(s: CollectionState): CollectionState {
  return {
    snowflakes: s.snowflakes,
    snowflakesByRarity: { ...s.snowflakesByRarity },
    festiveObjects: s.festiveObjects,
    festiveObjectsByType: { ...s.festiveObjectsByType },
    score: s.score,
    achievements: { ...s.achievements },
    version: s.version,
  };
}

const initialState: CollectionState = {
  snowflakes: 0,
  snowflakesByRarity: { common: 0, uncommon: 0, rare: 0, legendary: 0 },
  festiveObjects: 0,
  festiveObjectsByType: {
    snowflake: 0,
    present: 0,
    star: 0,
    bell: 0,
    tree: 0,
    santa: 0,
    particles: 0,
  },
  score: 0,
  achievements: {},
  version: STORAGE_VERSION,
};

// Achievement definitions. Each is checked after every collection.
const ACHIEVEMENTS: Array<{
  id: string;
  name: string;
  check: (s: CollectionState) => boolean;
}> = [
  {
    id: 'first-snow',
    name: 'First Snow',
    check: (s) => s.snowflakes >= 1,
  },
  {
    id: 'snow-lover',
    name: 'Snow Lover',
    check: (s) => s.snowflakes >= 100,
  },
  {
    id: 'winter-explorer',
    name: 'Winter Explorer',
    check: (s) => s.snowflakes >= 500,
  },
  {
    id: 'golden-touch',
    name: 'Golden Touch',
    check: (s) => (s.snowflakesByRarity.rare || 0) >= 1,
  },
  {
    id: 'crystal-keeper',
    name: 'Crystal Keeper',
    check: (s) => (s.snowflakesByRarity.legendary || 0) >= 1,
  },
  {
    id: 'christmas-spirit',
    name: 'Christmas Spirit',
    check: (s) =>
      Object.values(s.festiveObjectsByType).filter((v) => v > 0).length >= 5,
  },
  {
    id: 'collector',
    name: 'Collector',
    check: (s) => s.festiveObjects >= 50,
  },
];

const rarityChance: Record<SnowRarity, number> = {
  common: 0.70,
  uncommon: 0.20,
  rare: 0.08,
  legendary: 0.02,
};

const rarityOrder: SnowRarity[] = ['common', 'uncommon', 'rare', 'legendary'];

function pickRarity(rnd: () => number): SnowRarity {
  let roll = rnd();
  for (const r of rarityOrder) {
    roll -= rarityChance[r];
    if (roll <= 0) return r;
  }
  return 'legendary';
}

class CollectionStore {
  private state: CollectionState;
  private listeners = new Set<() => void>();

  constructor() {
    this.state = this.load();
    this.grantAchievements();
  }

  private load(): CollectionState {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CollectionState>;
        return cloneState({
          ...initialState,
          ...parsed,
          snowflakesByRarity: {
            ...initialState.snowflakesByRarity,
            ...(parsed.snowflakesByRarity || {}),
          },
          festiveObjectsByType: {
            ...initialState.festiveObjectsByType,
            ...(parsed.festiveObjectsByType || {}),
          },
          achievements: parsed.achievements || {},
          version: STORAGE_VERSION,
        });
      }
    } catch {
      // localStorage unavailable, private mode or corrupted: start fresh.
    }
    return { ...initialState };
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // quota exceeded or private mode: silently drop persistence.
    }
  }

  private grantAchievements(): string[] {
    const newly: string[] = [];
    for (const def of ACHIEVEMENTS) {
      if (!this.state.achievements[def.id] && def.check(this.state)) {
        this.state.achievements[def.id] = true;
        newly.push(def.id);
      }
    }
    if (newly.length) this.save();
    return newly;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get(): CollectionState {
    return this.state;
  }

  /** Total distinct festive object types collected (score for Christmas Spirit). */
  distinctTypes(): number {
    return Object.values(this.state.festiveObjectsByType).filter((v) => v > 0).length;
  }

  /** Collect one or more items at once. Returns newly unlocked achievement ids. */
  collect(items: CollectedItem | CollectedItem[]): string[] {
    const list = Array.isArray(items) ? items : [items];
    if (list.length === 0) return [];

    let snowAdded = 0;
    let objAdded = 0;
    let points = 0;

    for (const item of list) {
      points += item.points;
      if (item.type === 'snowflake') {
        snowAdded++;
        const rarity = item.rarity ?? 'common';
        this.state.snowflakesByRarity[rarity] =
          (this.state.snowflakesByRarity[rarity] || 0) + 1;
      } else {
        objAdded++;
        this.state.festiveObjectsByType[item.type] =
          (this.state.festiveObjectsByType[item.type] || 0) + 1;
      }
    }

    this.state.snowflakes += snowAdded;
    this.state.festiveObjects += objAdded;
    this.state.score += points;

    const newly = this.grantAchievements();
    if (newly.length || points > 0) this.save();
    this.listeners.forEach((l) => l());
    return newly;
  }

  /** Spawn a random snowflake rarity (weighted). */
  randomRarity(rnd: () => number): SnowRarity {
    return pickRarity(rnd);
  }

  /** Points for a snowflake of the given rarity. */
  snowPoints(rarity: SnowRarity): number {
    return SNOW_POINTS[rarity];
  }

  /** Points for a festive object of the given type. */
  objectPoints(type: CollectibleType): number {
    return OBJECT_POINTS[type];
  }

  reset(): void {
    this.state = cloneState(initialState);
    this.save();
    this.listeners.forEach((l) => l());
  }
}

export const collectionStore = new CollectionStore();

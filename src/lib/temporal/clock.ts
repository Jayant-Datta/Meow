export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

/**
 * Deterministic frozen clock helper for temporal & memory unit tests.
 */
export function createFrozenClock(instant: Date | string | number): Clock {
  const frozenMs = new Date(instant).getTime();
  return {
    now: () => new Date(frozenMs),
  };
}


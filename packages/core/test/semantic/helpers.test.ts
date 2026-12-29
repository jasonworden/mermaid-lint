import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { superlinearGrowth, timeGrowth } from './helpers.js';

describe('timeGrowth', () => {
  // A clock that only the work moves, so that these tests time nothing.
  let now = 0;
  beforeEach(() => {
    now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const size = (n: number) => n;

  it('measures a linear scan as linear', () => {
    const growth = timeGrowth(size, (n) => (now += n * 1e-5), 2_000);
    expect(growth).toBeCloseTo(8);
  });

  it('is not thrown off by a hiccup longer than a run', () => {
    // 0.02ms a run, and each time the large input's turn comes, the machine
    // is busy for 0.5ms.
    let last = 0;
    const work = (n: number) => {
      if (n > last && last > 0) now += 0.5;
      last = n;
      now += n * 1e-5;
    };
    expect(timeGrowth(size, work, 2_000)).toBeLessThan(superlinearGrowth());
  });

  it('still reports a quadratic scan, and runs a slow one once a turn', () => {
    let runs = 0;
    const work = (n: number) => {
      runs++;
      now += n ** 2 * 1e-6;
    };
    const growth = timeGrowth(size, work, 2_000);
    expect(growth).toBeCloseTo(64);
    expect(growth).toBeGreaterThan(superlinearGrowth());
    expect(runs).toBeLessThan(20);
  });
});

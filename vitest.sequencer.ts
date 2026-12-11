import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { BaseSequencer, type TestSpecification } from 'vitest/node';

// A call that starts a CLI or MCP server process. Each one loads mermaid.js
// (1-2s of CPU on a CI runner), so the count is a good stand-in for how long
// a file takes; the in-process tests take milliseconds.
const SPAWN =
  /\b(?:run|runWithStdin|spawnSync|execFileSync|execFile|execFileAsync)\(/g;

function weight(file: string): number {
  return 1 + (readFileSync(file, 'utf8').match(SPAWN)?.length ?? 0);
}

/**
 * Splits test files across `--shard`s by how many processes they start,
 * rather than vitest's default of an equal number of files per shard by path
 * hash. That default put the two slowest CLI files in the same shard, which
 * then took three times as long as the other.
 *
 * Greedy and deterministic: heaviest file first, each to the lightest shard so
 * far, ties broken by path, so every runner computes the same split.
 */
export class SpawnBalancedSequencer extends BaseSequencer {
  override async shard(
    files: TestSpecification[],
  ): Promise<TestSpecification[]> {
    const { root, shard } = this.ctx.config;
    if (!shard) return files;
    const { index, count } = shard;
    const weighed = files
      .map((spec) => ({
        spec,
        path: relative(root, spec.moduleId),
        weight: weight(spec.moduleId),
      }))
      .sort((a, b) =>
        b.weight !== a.weight
          ? b.weight - a.weight
          : a.path < b.path
            ? -1
            : a.path > b.path
              ? 1
              : 0,
      );
    const loads = new Array<number>(count).fill(0);
    const mine: TestSpecification[] = [];
    for (const { spec, weight: w } of weighed) {
      const lightest = loads.indexOf(Math.min(...loads));
      loads[lightest] += w;
      if (lightest === index - 1) mine.push(spec);
    }
    return mine;
  }
}
